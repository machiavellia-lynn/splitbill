// SplitBill server (yteam). Express API + SQLite, amounts are NT$ integers.

const express = require('express');
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { db } = require('./db');

const PORT = process.env.PORT || 3100;
// HOST=0.0.0.0 lets a phone on the same wifi reach the laptop
const HOST = process.env.HOST || '127.0.0.1';
const JWT_SECRET = process.env.JWT_SECRET || 'splitbill-dev-secret-change-me';

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const ok = (res, data, code = 200) => res.status(code).json({ success: true, data });
const fail = (res, code, msg) => res.status(code).json({ success: false, error: msg });
const isInt = (v) => Number.isInteger(v);

function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return fail(res, 401, 'Missing token');
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    return fail(res, 401, 'Invalid or expired token');
  }
}

function requireMember(req, res, next) {
  const groupId = Number(req.params.groupId);
  const row = db.prepare('SELECT 1 FROM group_members WHERE groupId=? AND userId=?').get(groupId, req.user.id);
  if (!row) return fail(res, 403, 'You are not a member of this group');
  next();
}

const publicUser = (u) => ({ id: u.id, studentId: u.studentId, name: u.name, email: u.email });

app.post('/api/auth/register', (req, res) => {
  const { studentId, name, email, password } = req.body || {};
  if (!studentId || !name || !email || !password) return fail(res, 400, 'studentId, name, email and password are required');
  if (String(password).length < 6) return fail(res, 400, 'Password must be at least 6 characters');
  const exists = db.prepare('SELECT 1 FROM users WHERE email=? OR studentId=?').get(email, studentId);
  if (exists) return fail(res, 400, 'Email or student ID already registered');
  const hash = bcrypt.hashSync(String(password), 10);
  const info = db.prepare('INSERT INTO users (studentId, name, email, passwordHash) VALUES (?,?,?,?)')
    .run(String(studentId), String(name), String(email), hash);
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(info.lastInsertRowid);
  ok(res, publicUser(user), 201);
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE email=?').get(email || '');
  if (!user || !bcrypt.compareSync(String(password || ''), user.passwordHash))
    return fail(res, 401, 'Invalid email or password');
  const token = jwt.sign({ id: user.id, name: user.name, email: user.email }, JWT_SECRET, { expiresIn: '24h' });
  ok(res, { token, user: { id: user.id, name: user.name } });
});

app.get('/api/users/me', auth, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  const groups = db.prepare('SELECT groupId FROM group_members WHERE userId=?').all(req.user.id).map(r => r.groupId);
  let totalNetBalance = 0;
  for (const gid of groups) totalNetBalance += computeBalances(gid).find(b => b.userId === user.id)?.netBalance || 0;
  ok(res, { ...publicUser(user), currency: 'TWD', totalNetBalance, groups });
});

app.put('/api/users/me', auth, (req, res) => {
  const { name } = req.body || {};
  if (!name) return fail(res, 400, 'name is required');
  db.prepare('UPDATE users SET name=? WHERE id=?').run(String(name), req.user.id);
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  ok(res, publicUser(user));
});

// deleting your account is blocked while a balance is still unsettled,
// otherwise people could just delete their way out of a debt
app.delete('/api/users/me', auth, (req, res) => {
  const { password } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  if (!user) return fail(res, 404, 'User not found');
  if (!bcrypt.compareSync(String(password || ''), user.passwordHash))
    return fail(res, 401, 'Password is incorrect');
  const groupIds = db.prepare('SELECT groupId FROM group_members WHERE userId=?').all(user.id).map(r => r.groupId);
  for (const gid of groupIds) {
    const bal = computeBalances(gid).find(b => b.userId === user.id);
    if (bal && bal.netBalance !== 0) {
      const g = db.prepare('SELECT name FROM groups WHERE id=?').get(gid);
      return fail(res, 400, `You still have an unsettled balance of NT$${bal.netBalance} in "${g.name}". Settle it before deleting your account.`);
    }
  }
  db.exec('BEGIN');
  try {
    const owned = db.prepare('SELECT id FROM groups WHERE ownerId=?').all(user.id).map(r => r.id);
    for (const gid of owned) {
      db.prepare('DELETE FROM settlements WHERE groupId=?').run(gid);
      db.prepare('DELETE FROM expense_splits WHERE expenseId IN (SELECT id FROM expenses WHERE groupId=?)').run(gid);
      db.prepare('DELETE FROM expenses WHERE groupId=?').run(gid);
      db.prepare('DELETE FROM group_members WHERE groupId=?').run(gid);
      db.prepare('DELETE FROM groups WHERE id=?').run(gid);
    }
    db.prepare('DELETE FROM settlements WHERE fromUserId=? OR toUserId=?').run(user.id, user.id);
    db.prepare('DELETE FROM expense_splits WHERE userId=? OR expenseId IN (SELECT id FROM expenses WHERE createdBy=? OR payerId=?)').run(user.id, user.id, user.id);
    db.prepare('DELETE FROM expenses WHERE createdBy=? OR payerId=?').run(user.id, user.id);
    db.prepare('DELETE FROM group_members WHERE userId=?').run(user.id);
    db.prepare('DELETE FROM users WHERE id=?').run(user.id);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    return fail(res, 500, 'Could not delete account: ' + e.message);
  }
  ok(res, { deleted: true });
});

app.post('/api/groups', auth, (req, res) => {
  const { name, description = '', type = 'other' } = req.body || {};
  if (!name) return fail(res, 400, 'name is required');
  if (!['meal', 'trip', 'dormitory', 'other'].includes(type)) return fail(res, 400, 'Invalid group type');
  const info = db.prepare('INSERT INTO groups (name, description, type, ownerId) VALUES (?,?,?,?)')
    .run(String(name), String(description), type, req.user.id);
  const gid = Number(info.lastInsertRowid);
  db.prepare('INSERT INTO group_members (groupId, userId) VALUES (?,?)').run(gid, req.user.id);
  ok(res, { id: gid, name, description, type, currency: 'TWD', ownerId: req.user.id }, 201);
});

app.get('/api/groups', auth, (req, res) => {
  const rows = db.prepare(`
    SELECT g.*, (SELECT COUNT(*) FROM group_members gm2 WHERE gm2.groupId=g.id) AS memberCount
    FROM groups g JOIN group_members gm ON gm.groupId=g.id WHERE gm.userId=? ORDER BY g.id`).all(req.user.id);
  const data = rows.map(g => {
    const bal = computeBalances(g.id).find(b => b.userId === req.user.id);
    return { id: g.id, name: g.name, description: g.description, type: g.type, currency: 'TWD', memberCount: g.memberCount, myNetBalance: bal ? bal.netBalance : 0 };
  });
  ok(res, data);
});

app.get('/api/groups/:groupId', auth, requireMember, (req, res) => {
  const g = db.prepare('SELECT * FROM groups WHERE id=?').get(Number(req.params.groupId));
  const members = db.prepare(`
    SELECT u.id, u.studentId, u.name, u.email FROM users u
    JOIN group_members gm ON gm.userId=u.id WHERE gm.groupId=? ORDER BY u.id`).all(g.id);
  ok(res, { id: g.id, name: g.name, description: g.description, type: g.type, currency: 'TWD', ownerId: g.ownerId, members });
});

app.put('/api/groups/:groupId', auth, requireMember, (req, res) => {
  const { name, description, type } = req.body || {};
  const g = db.prepare('SELECT * FROM groups WHERE id=?').get(Number(req.params.groupId));
  if (g.ownerId !== req.user.id) return fail(res, 403, 'Only the group owner can edit this group');
  db.prepare('UPDATE groups SET name=?, description=?, type=? WHERE id=?')
    .run(name ?? g.name, description ?? g.description, type ?? g.type, g.id);
  ok(res, { id: g.id, name: name ?? g.name, currency: 'TWD' });
});

app.post('/api/groups/:groupId/members', auth, requireMember, (req, res) => {
  const gid = Number(req.params.groupId);
  const g = db.prepare('SELECT * FROM groups WHERE id=?').get(gid);
  if (g.ownerId !== req.user.id) return fail(res, 403, 'Only the group owner can add members');
  const { email, studentId } = req.body || {};
  if (!email && !studentId) return fail(res, 400, 'email or studentId is required');
  const user = email
    ? db.prepare('SELECT * FROM users WHERE email=?').get(email)
    : db.prepare('SELECT * FROM users WHERE studentId=?').get(studentId);
  if (!user) return fail(res, 404, 'User not found — they must register first');
  const exists = db.prepare('SELECT 1 FROM group_members WHERE groupId=? AND userId=?').get(gid, user.id);
  if (exists) return fail(res, 400, 'User is already a member');
  db.prepare('INSERT INTO group_members (groupId, userId) VALUES (?,?)').run(gid, user.id);
  ok(res, { groupId: gid, memberId: user.id });
});

function validateAndBuildShares(groupId, body) {
  const { amount, splitType, splits } = body;
  if (!isInt(amount) || amount <= 0) return { error: 'amount must be a positive integer (NT$)' };
  if (!Array.isArray(splits) || splits.length === 0) return { error: 'splits must not be empty' };
  const memberIds = new Set(db.prepare('SELECT userId FROM group_members WHERE groupId=?').all(groupId).map(r => r.userId));
  if (splitType === 'equal') {
    const ids = splits.map(Number);
    if (ids.some(id => !memberIds.has(id))) return { error: 'All split members must be group members' };
    const base = Math.floor(amount / ids.length);
    let remainder = amount - base * ids.length;
    const shares = [];
    for (const id of ids) {
      let share = base;
      if (remainder > 0) { share += 1; remainder--; } // leftover dollars, one each
      shares.push({ userId: id, share });
    }
    return { shares };
  }
  if (splitType === 'custom') {
    let sum = 0;
    const shares = [];
    for (const s of splits) {
      if (!memberIds.has(Number(s.userId))) return { error: 'All split members must be group members' };
      if (!isInt(s.amount) || s.amount < 0) return { error: 'Custom split amounts must be non-negative integers' };
      sum += s.amount;
      shares.push({ userId: Number(s.userId), share: s.amount });
    }
    if (sum !== amount) return { error: `Custom split amounts (${sum}) do not add up to the expense total (${amount})` };
    return { shares };
  }
  return { error: 'splitType must be "equal" or "custom"' };
}

function saveExpense(groupId, req, body, expenseId = null) {
  const { title, amount, payerId, category = 'other', date, splitType = 'equal', note = '' } = body;
  if (!title) return { error: 'title is required' };
  if (!date) return { error: 'date is required' };
  const memberIds = new Set(db.prepare('SELECT userId FROM group_members WHERE groupId=?').all(groupId).map(r => r.userId));
  if (!memberIds.has(Number(payerId))) return { error: 'payerId must be a group member' };
  const v = validateAndBuildShares(groupId, body);
  if (v.error) return { error: v.error };
  let id = expenseId;
  if (id) {
    db.prepare('UPDATE expenses SET title=?, amount=?, payerId=?, category=?, date=?, splitType=?, note=? WHERE id=?')
      .run(String(title), amount, Number(payerId), category, date, splitType, String(note), id);
    db.prepare('DELETE FROM expense_splits WHERE expenseId=?').run(id);
  } else {
    const info = db.prepare('INSERT INTO expenses (groupId, title, amount, payerId, category, date, splitType, note, createdBy) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(groupId, String(title), amount, Number(payerId), category, date, splitType, String(note), req.user.id);
    id = Number(info.lastInsertRowid);
  }
  const ins = db.prepare('INSERT INTO expense_splits (expenseId, userId, share) VALUES (?,?,?)');
  for (const s of v.shares) ins.run(id, s.userId, s.share);
  return { id, shares: v.shares };
}

const expenseRow = (e) => ({
  id: e.id, groupId: e.groupId, title: e.title, amount: e.amount, currency: 'TWD',
  payerId: e.payerId, payerName: e.payerName, category: e.category, date: e.date,
  splitType: e.splitType, note: e.note, createdBy: e.createdBy,
});

app.post('/api/groups/:groupId/expenses', auth, requireMember, (req, res) => {
  const gid = Number(req.params.groupId);
  const r = saveExpense(gid, req, req.body || {});
  if (r.error) return fail(res, 400, r.error);
  ok(res, { id: r.id, groupId: gid, title: req.body.title, amount: req.body.amount, currency: 'TWD', payerId: Number(req.body.payerId), splitType: req.body.splitType || 'equal', shares: r.shares }, 201);
});

app.get('/api/groups/:groupId/expenses', auth, requireMember, (req, res) => {
  const gid = Number(req.params.groupId);
  const { category, payerId, from, to } = req.query;
  let sql = `SELECT e.*, u.name AS payerName FROM expenses e JOIN users u ON u.id=e.payerId WHERE e.groupId=?`;
  const args = [gid];
  if (category) { sql += ' AND e.category=?'; args.push(category); }
  if (payerId) { sql += ' AND e.payerId=?'; args.push(Number(payerId)); }
  if (from) { sql += ' AND e.date>=?'; args.push(from); }
  if (to) { sql += ' AND e.date<=?'; args.push(to); }
  sql += ' ORDER BY e.date DESC, e.id DESC';
  ok(res, db.prepare(sql).all(...args).map(expenseRow));
});

app.get('/api/groups/:groupId/expenses/:expenseId', auth, requireMember, (req, res) => {
  const e = db.prepare('SELECT e.*, u.name AS payerName FROM expenses e JOIN users u ON u.id=e.payerId WHERE e.id=? AND e.groupId=?')
    .get(Number(req.params.expenseId), Number(req.params.groupId));
  if (!e) return fail(res, 404, 'Expense not found');
  const shares = db.prepare('SELECT userId, share FROM expense_splits WHERE expenseId=? ORDER BY userId').all(e.id);
  ok(res, { ...expenseRow(e), shares });
});

app.put('/api/groups/:groupId/expenses/:expenseId', auth, requireMember, (req, res) => {
  const gid = Number(req.params.groupId);
  const eid = Number(req.params.expenseId);
  const existing = db.prepare('SELECT * FROM expenses WHERE id=? AND groupId=?').get(eid, gid);
  if (!existing) return fail(res, 404, 'Expense not found');
  // only whoever created it can change it
  if (existing.createdBy !== req.user.id) return fail(res, 403, 'Only the member who created this expense can edit it');
  const currentShares = db.prepare('SELECT userId, share FROM expense_splits WHERE expenseId=?').all(eid);
  const merged = {
    title: existing.title, amount: existing.amount, payerId: existing.payerId,
    category: existing.category, date: existing.date, splitType: existing.splitType, note: existing.note,
    splits: existing.splitType === 'equal'
      ? currentShares.map(s => s.userId)
      : currentShares.map(s => ({ userId: s.userId, amount: s.share })),
    ...(req.body || {}),
  };
  const r = saveExpense(gid, req, merged, eid);
  if (r.error) return fail(res, 400, r.error);
  ok(res, { id: eid, amount: merged.amount, currency: 'TWD' });
});

app.delete('/api/groups/:groupId/expenses/:expenseId', auth, requireMember, (req, res) => {
  const eid = Number(req.params.expenseId);
  const existing = db.prepare('SELECT * FROM expenses WHERE id=? AND groupId=?').get(eid, Number(req.params.groupId));
  if (!existing) return fail(res, 404, 'Expense not found');
  // same rule for deleting
  if (existing.createdBy !== req.user.id) return fail(res, 403, 'Only the member who created this expense can delete it');
  db.prepare('DELETE FROM expense_splits WHERE expenseId=?').run(eid);
  db.prepare('DELETE FROM expenses WHERE id=?').run(eid);
  ok(res, { deleted: eid });
});

// net balance = paid - share + settlements sent - settlements received
function computeBalances(groupId) {
  const members = db.prepare(`
    SELECT u.id AS userId, u.name FROM users u JOIN group_members gm ON gm.userId=u.id
    WHERE gm.groupId=? ORDER BY u.id`).all(groupId);
  const paid = db.prepare('SELECT payerId AS uid, SUM(amount) AS s FROM expenses WHERE groupId=? GROUP BY payerId').all(groupId);
  const share = db.prepare(`
    SELECT es.userId AS uid, SUM(es.share) AS s FROM expense_splits es
    JOIN expenses e ON e.id=es.expenseId WHERE e.groupId=? GROUP BY es.userId`).all(groupId);
  const settledOut = db.prepare('SELECT fromUserId AS uid, SUM(amount) AS s FROM settlements WHERE groupId=? GROUP BY fromUserId').all(groupId);
  const settledIn = db.prepare('SELECT toUserId AS uid, SUM(amount) AS s FROM settlements WHERE groupId=? GROUP BY toUserId').all(groupId);
  const map = new Map(members.map(m => [m.userId, { userId: m.userId, name: m.name, totalPaid: 0, totalShare: 0, settledOut: 0, settledIn: 0 }]));
  for (const r of paid) if (map.has(r.uid)) map.get(r.uid).totalPaid = r.s;
  for (const r of share) if (map.has(r.uid)) map.get(r.uid).totalShare = r.s;
  for (const r of settledOut) if (map.has(r.uid)) map.get(r.uid).settledOut = r.s;
  for (const r of settledIn) if (map.has(r.uid)) map.get(r.uid).settledIn = r.s;
  return [...map.values()].map(b => ({
    userId: b.userId, name: b.name, totalPaid: b.totalPaid, totalShare: b.totalShare,
    netBalance: b.totalPaid - b.totalShare + b.settledOut - b.settledIn,
  }));
}

// greedy: biggest debtor pays the biggest creditor first, repeat
function simplifyDebts(balances) {
  const creditors = balances.filter(b => b.netBalance > 0).map(b => ({ ...b })).sort((a, b) => b.netBalance - a.netBalance);
  const debtors = balances.filter(b => b.netBalance < 0).map(b => ({ ...b, netBalance: -b.netBalance })).sort((a, b) => b.netBalance - a.netBalance);
  const transfers = [];
  let i = 0, j = 0;
  while (i < debtors.length && j < creditors.length) {
    const amt = Math.min(debtors[i].netBalance, creditors[j].netBalance);
    if (amt > 0) transfers.push({ fromUserId: debtors[i].userId, fromName: debtors[i].name, toUserId: creditors[j].userId, toName: creditors[j].name, amount: amt });
    debtors[i].netBalance -= amt;
    creditors[j].netBalance -= amt;
    if (debtors[i].netBalance === 0) i++;
    if (creditors[j].netBalance === 0) j++;
  }
  return transfers;
}

app.get('/api/groups/:groupId/balances', auth, requireMember, (req, res) => {
  const gid = Number(req.params.groupId);
  const balances = computeBalances(gid);
  const total = db.prepare('SELECT COALESCE(SUM(amount),0) AS s FROM expenses WHERE groupId=?').get(gid).s;
  ok(res, { groupId: gid, currency: 'TWD', total, balances });
});

app.get('/api/groups/:groupId/settlements/suggested', auth, requireMember, (req, res) => {
  const gid = Number(req.params.groupId);
  ok(res, { currency: 'TWD', transfers: simplifyDebts(computeBalances(gid)) });
});

app.post('/api/groups/:groupId/settlements', auth, requireMember, (req, res) => {
  const gid = Number(req.params.groupId);
  const { fromUserId, toUserId, amount, method = 'cash', date, note = '' } = req.body || {};
  if (!isInt(amount) || amount <= 0) return fail(res, 400, 'amount must be a positive integer (NT$)');
  if (!date) return fail(res, 400, 'date is required');
  if (Number(fromUserId) === Number(toUserId)) return fail(res, 400, 'fromUserId and toUserId must differ');
  if (!['cash', 'bank', 'linepay', 'other'].includes(method)) return fail(res, 400, 'Invalid method');
  const memberIds = new Set(db.prepare('SELECT userId FROM group_members WHERE groupId=?').all(gid).map(r => r.userId));
  if (!memberIds.has(Number(fromUserId)) || !memberIds.has(Number(toUserId))) return fail(res, 400, 'Both users must be group members');
  // only the sender or receiver can record a payment
  if (req.user.id !== Number(fromUserId) && req.user.id !== Number(toUserId))
    return fail(res, 403, 'Only the sender or the receiver can record this settlement');
  const info = db.prepare('INSERT INTO settlements (groupId, fromUserId, toUserId, amount, method, date, note) VALUES (?,?,?,?,?,?,?)')
    .run(gid, Number(fromUserId), Number(toUserId), amount, method, date, String(note));
  ok(res, { id: Number(info.lastInsertRowid), groupId: gid, fromUserId: Number(fromUserId), toUserId: Number(toUserId), amount, currency: 'TWD', method, date }, 201);
});

app.get('/api/groups/:groupId/settlements', auth, requireMember, (req, res) => {
  const gid = Number(req.params.groupId);
  const rows = db.prepare(`
    SELECT s.*, fu.name AS fromName, tu.name AS toName FROM settlements s
    JOIN users fu ON fu.id=s.fromUserId JOIN users tu ON tu.id=s.toUserId
    WHERE s.groupId=? ORDER BY s.date DESC, s.id DESC`).all(gid);
  ok(res, rows.map(s => ({ id: s.id, fromUserId: s.fromUserId, fromName: s.fromName, toUserId: s.toUserId, toName: s.toName, amount: s.amount, currency: 'TWD', method: s.method, date: s.date, note: s.note })));
});

app.get('/api/groups/:groupId/summary', auth, requireMember, (req, res) => {
  const gid = Number(req.params.groupId);
  const month = req.query.month;
  let where = 'WHERE groupId=?';
  const args = [gid];
  if (month) { where += " AND substr(date,1,7)=?"; args.push(month); }
  const total = db.prepare(`SELECT COALESCE(SUM(amount),0) AS s FROM expenses ${where}`).get(...args).s;
  const byCategory = {};
  for (const r of db.prepare(`SELECT category, SUM(amount) AS s FROM expenses ${where} GROUP BY category`).all(...args)) byCategory[r.category] = r.s;
  const byMember = {};
  for (const r of db.prepare(`SELECT payerId, SUM(amount) AS s FROM expenses ${where} GROUP BY payerId`).all(...args)) byMember[r.payerId] = r.s;
  ok(res, { groupId: gid, currency: 'TWD', month: month || null, total, byCategory, byMember });
});

app.get('/api/health', (req, res) => ok(res, { app: 'SplitBill', status: 'up' }));

app.listen(PORT, HOST, () => console.log(`SplitBill listening on ${HOST}:${PORT}`));
