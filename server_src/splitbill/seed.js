// seed for local runs: our five accounts + one example group
// login is studentId@splitbill.tw / yteam1234
const bcrypt = require('bcryptjs');
const { db } = require('./db');

const existing = db.prepare("SELECT id FROM users WHERE studentId='413855643'").get();
if (existing) { console.log('Seed already present, skipping.'); process.exit(0); }

const hash = bcrypt.hashSync('yteam1234', 10);
const mkUser = db.prepare('INSERT INTO users (studentId, name, email, passwordHash) VALUES (?,?,?,?)');
const team = [
  ['413855643', '林神明'],
  ['413855726', '劉霞通'],
  ['413855619', '卓府廣'],
  ['413855569', '吳成光'],
  ['413856229', '王揚鈿'],
].map(([studentId, name]) => ({
  studentId, name,
  id: Number(mkUser.run(studentId, name, `${studentId}@splitbill.tw`, hash).lastInsertRowid),
}));
const [lin, liu, zhuo] = team;

const gid = Number(db.prepare("INSERT INTO groups (name, description, type, ownerId) VALUES ('yteam Dinner','Term project demo group','meal',?)").run(lin.id).lastInsertRowid);
const addMember = db.prepare('INSERT INTO group_members (groupId, userId) VALUES (?,?)');
team.forEach(m => addMember.run(gid, m.id));

function expense(title, amount, payer, category, date) {
  const eid = Number(db.prepare('INSERT INTO expenses (groupId, title, amount, payerId, category, date, splitType, createdBy) VALUES (?,?,?,?,?,?,?,?)')
    .run(gid, title, amount, payer.id, category, date, 'equal', lin.id).lastInsertRowid);
  const base = Math.floor(amount / team.length);
  let rem = amount - base * team.length;
  const ins = db.prepare('INSERT INTO expense_splits (expenseId, userId, share) VALUES (?,?,?)');
  team.forEach(m => ins.run(eid, m.id, base + (rem-- > 0 ? 1 : 0)));
}
expense('Dinner', 1500, lin, 'food', '2026-12-16');
expense('Taxi', 500, liu, 'transport', '2026-12-16');
expense('Drinks', 500, zhuo, 'entertainment', '2026-12-16');

console.log(`Seeded group ${gid} with yteam accounts (password yteam1234):`);
team.forEach(m => console.log(`  ${m.name}  ${m.studentId}@splitbill.tw`));
