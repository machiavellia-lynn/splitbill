// SplitBill frontend. Everything goes through the API in server.js.
const $ = (id) => document.getElementById(id);
const fmt = (n) => 'NT$' + Number(n).toLocaleString('en-US');
const today = () => new Date().toISOString().slice(0, 10);

let token = localStorage.getItem('sb_token') || null;
let me = null;
let groups = [];
let currentGroup = null;
let editingExpenseId = null;

// only exists inside Electron, null in a normal browser
const EB = window.splitbill || null;
const notifiedGroups = new Set();
function elog(action) {
  if (!EB || !me) return;
  EB.logAppend(`user=${me.studentId} action=${action}${currentGroup ? ' group=' + currentGroup.id : ''}`).catch(() => {});
}

async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!data.success) throw new Error(data.error || ('Request failed: ' + res.status));
  return data.data;
}

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  setTimeout(() => t.classList.add('hidden'), 2600);
}

function showAuthError(msg) {
  const e = $('authError');
  e.textContent = msg;
  e.classList.remove('hidden');
}

$('tabLogin').onclick = () => switchAuthTab('login');
$('tabRegister').onclick = () => switchAuthTab('register');
function switchAuthTab(which) {
  $('tabLogin').classList.toggle('active', which === 'login');
  $('tabRegister').classList.toggle('active', which === 'register');
  $('loginForm').classList.toggle('hidden', which !== 'login');
  $('registerForm').classList.toggle('hidden', which !== 'register');
  $('authError').classList.add('hidden');
}

$('loginForm').onsubmit = async (ev) => {
  ev.preventDefault();
  try {
    const d = await api('POST', '/api/auth/login', { email: $('loginEmail').value.trim(), password: $('loginPassword').value });
    token = d.token;
    localStorage.setItem('sb_token', token);
    await enterApp();
    elog('LOGIN');
  } catch (e) { showAuthError(e.message); }
};

$('registerForm').onsubmit = async (ev) => {
  ev.preventDefault();
  try {
    await api('POST', '/api/auth/register', {
      studentId: $('regStudentId').value.trim(), name: $('regName').value.trim(),
      email: $('regEmail').value.trim(), password: $('regPassword').value,
    });
    toast('Account created — please login.');
    switchAuthTab('login');
    $('loginEmail').value = $('regEmail').value.trim();
  } catch (e) { showAuthError(e.message); }
};

$('logoutBtn').onclick = () => {
  token = null; me = null; groups = []; currentGroup = null;
  localStorage.removeItem('sb_token');
  $('appView').classList.add('hidden');
  $('authView').classList.remove('hidden');
};

$('deleteAccountBtn').onclick = () => {
  openModal('Delete account', `
    <p>This permanently deletes your account, the groups you own, and your records in other groups. It cannot be undone.</p>
    <p class="hint">If you still have an unsettled balance in any group, settle it first — the server will refuse otherwise.</p>
    <label>Enter your password to confirm <input type="password" id="mDelPassword" placeholder="Your password"></label>
    <div class="row gap" style="margin-top:10px">
      <button class="btn danger" id="mConfirmDeleteAccount" style="flex:1">Delete my account</button>
      <button class="btn" id="mCancelDeleteAccount" style="flex:1">Cancel</button>
    </div>`);
  $('mCancelDeleteAccount').onclick = closeModal;
  $('mConfirmDeleteAccount').onclick = async () => {
    try {
      await api('DELETE', '/api/users/me', { password: $('mDelPassword').value });
      elog('DELETE_ACCOUNT');
      closeModal();
      token = null; me = null; groups = []; currentGroup = null;
      localStorage.removeItem('sb_token');
      $('appView').classList.add('hidden');
      $('authView').classList.remove('hidden');
      toast('Your account has been deleted.');
    } catch (e) { alert(e.message); }
  };
};

async function enterApp() {
  me = await api('GET', '/api/users/me');
  $('authView').classList.add('hidden');
  $('appView').classList.remove('hidden');
  renderProfile();
  if (EB && !$('desktopInfo')) {
    try {
      const info = await EB.systemInfo();
      const div = document.createElement('div');
      div.id = 'desktopInfo';
      div.className = 'hint';
      div.innerHTML = `Desktop client · ${info.platform} ${info.arch} · ${info.cpuCount} CPU · ${Math.round(info.totalMemMB / 1024)} GB RAM · app v${info.appVersion}<br>
        <button class="btn tiny" id="openLogBtn" style="margin-top:6px">Open activity log folder</button>`;
      document.querySelector('.profile').appendChild(div);
      $('openLogBtn').onclick = () => EB.logOpenFolder();
    } catch {}
  }
  await loadGroups();
}

function renderProfile() {
  if (!me) return;
  $('profileName').textContent = me.name;
  $('profileMeta').textContent = `${me.studentId} · ${me.email}`;
  const b = $('profileBalance');
  b.textContent = fmt(me.totalNetBalance);
  b.className = me.totalNetBalance > 0 ? 'pos' : me.totalNetBalance < 0 ? 'neg' : '';
}

$('editNameBtn').onclick = () => {
  openModal('Edit display name', `
    <label>Display name <input type="text" id="mName" value="${escapeHtml(me.name)}"></label>
    <button class="btn primary full" id="mSave">Save</button>`);
  $('mSave').onclick = async () => {
    try {
      me = { ...me, ...(await api('PUT', '/api/users/me', { name: $('mName').value.trim() })) };
      me = await api('GET', '/api/users/me');
      renderProfile(); closeModal(); toast('Name updated.');
    } catch (e) { alert(e.message); }
  };
};

async function loadGroups(selectId) {
  groups = await api('GET', '/api/groups');
  if (EB) EB.cacheSet({ groups, cachedAt: new Date().toISOString() }).catch(() => {});
  const list = $('groupList');
  list.innerHTML = '';
  for (const g of groups) {
    const btn = document.createElement('button');
    btn.className = 'group-item' + (currentGroup && currentGroup.id === g.id ? ' active' : '');
    btn.innerHTML = `<span class="gname">${escapeHtml(g.name)}</span>
      <span class="gbal">${g.memberCount} member(s) · your balance: <b class="${g.myNetBalance > 0 ? 'pos' : g.myNetBalance < 0 ? 'neg' : ''}">${fmt(g.myNetBalance)}</b></span>`;
    btn.onclick = () => selectGroup(g.id);
    list.appendChild(btn);
  }
  if (selectId) await selectGroup(selectId);
  else if (currentGroup) await selectGroup(currentGroup.id, true);
  else if (groups.length) await selectGroup(groups[0].id);
  else { $('noGroup').classList.remove('hidden'); $('groupView').classList.add('hidden'); }
}

async function selectGroup(id, keepTab) {
  currentGroup = await api('GET', '/api/groups/' + id);
  $('noGroup').classList.add('hidden');
  $('groupView').classList.remove('hidden');
  $('gName').textContent = currentGroup.name;
  $('gMeta').textContent = `${currentGroup.type} · currency NT$ (TWD) · ${currentGroup.members.length} member(s)` + (currentGroup.description ? ' · ' + currentGroup.description : '');
  $('gMembers').innerHTML = currentGroup.members.map(m =>
    `<span class="member-chip">${escapeHtml(m.name)}${m.id === me.id ? ' (you)' : ''}</span>`).join('');
  // only the owner sees add member / edit group
  const isOwner = currentGroup.ownerId === me.id;
  $('addMemberBtn').classList.toggle('hidden', !isOwner);
  $('editGroupBtn').classList.toggle('hidden', !isOwner);
  const payerSel = $('fPayer');
  payerSel.innerHTML = '<option value="">All payers</option>' + currentGroup.members.map(m => `<option value="${m.id}">${escapeHtml(m.name)}</option>`).join('');
  document.querySelectorAll('.group-item').forEach((el, i) => el.classList.toggle('active', groups[i] && groups[i].id === id));
  if (!keepTab) switchGroupTab('expenses');
  await refreshCurrentTab();
}

$('newGroupBtn').onclick = () => {
  openModal('Create group', `
    <label>Group name <input type="text" id="mGName" placeholder="Trip to Taipei with yteam"></label>
    <label>Description <input type="text" id="mGDesc" placeholder="Optional"></label>
    <label>Occasion type
      <select id="mGType"><option value="meal">Meal</option><option value="trip">Trip</option><option value="dormitory">Dormitory</option><option value="other">Other</option></select>
    </label>
    <p class="hint">Currency is fixed to NT$ (TWD) for every group.</p>
    <button class="btn primary full" id="mSave">Create group</button>`);
  $('mSave').onclick = async () => {
    try {
      const g = await api('POST', '/api/groups', { name: $('mGName').value.trim(), description: $('mGDesc').value.trim(), type: $('mGType').value });
      closeModal(); toast('Group created.');
      currentGroup = null;
      await loadGroups(g.id);
    } catch (e) { alert(e.message); }
  };
};

$('editGroupBtn').onclick = () => {
  if (!currentGroup) return;
  openModal('Edit group', `
    <label>Group name <input type="text" id="mGName" value="${escapeHtml(currentGroup.name)}"></label>
    <label>Description <input type="text" id="mGDesc" value="${escapeHtml(currentGroup.description || '')}"></label>
    <label>Occasion type
      <select id="mGType">
        ${['meal', 'trip', 'dormitory', 'other'].map(t => `<option value="${t}" ${t === currentGroup.type ? 'selected' : ''}>${t}</option>`).join('')}
      </select></label>
    <button class="btn primary full" id="mSave">Save</button>`);
  $('mSave').onclick = async () => {
    try {
      await api('PUT', '/api/groups/' + currentGroup.id, { name: $('mGName').value.trim(), description: $('mGDesc').value.trim(), type: $('mGType').value });
      closeModal(); toast('Group updated.');
      await loadGroups(currentGroup.id);
    } catch (e) { alert(e.message); }
  };
};

$('addMemberBtn').onclick = () => {
  openModal('Add member', `
    <p class="hint">The person must already have a SplitBill account. Add them by the email or student ID they registered with.</p>
    <label>Email or student ID <input type="text" id="mWho" placeholder="friend@gms.tku.edu.tw"></label>
    <button class="btn primary full" id="mSave">Add member</button>`);
  $('mSave').onclick = async () => {
    const who = $('mWho').value.trim();
    const body = who.includes('@') ? { email: who } : { studentId: who };
    try {
      await api('POST', `/api/groups/${currentGroup.id}/members`, body);
      closeModal(); toast('Member added.');
      await loadGroups(currentGroup.id);
    } catch (e) { alert(e.message); }
  };
};

document.querySelectorAll('.gtab').forEach(t => t.onclick = () => switchGroupTab(t.dataset.tab));
function switchGroupTab(tab) {
  document.querySelectorAll('.gtab').forEach(t => t.classList.toggle('active', t.dataset.tab === tab));
  for (const name of ['expenses', 'balances', 'settle', 'summary']) $('tab-' + name).classList.toggle('hidden', name !== tab);
  refreshCurrentTab();
}
function currentTab() {
  return document.querySelector('.gtab.active')?.dataset.tab || 'expenses';
}
async function refreshCurrentTab() {
  if (!currentGroup) return;
  const tab = currentTab();
  if (tab === 'expenses') await loadExpenses();
  if (tab === 'balances') await loadBalances();
  if (tab === 'settle') await loadSettlements();
  if (tab === 'summary') await loadSummary();
  me = await api('GET', '/api/users/me');
  renderProfile();
}

async function loadExpenses() {
  const q = new URLSearchParams();
  if ($('fCategory').value) q.set('category', $('fCategory').value);
  if ($('fPayer').value) q.set('payerId', $('fPayer').value);
  if ($('fFrom').value) q.set('from', $('fFrom').value);
  if ($('fTo').value) q.set('to', $('fTo').value);
  const rows = await api('GET', `/api/groups/${currentGroup.id}/expenses?` + q.toString());
  const tb = $('expenseRows');
  tb.innerHTML = '';
  $('expenseEmpty').classList.toggle('hidden', rows.length > 0);
  for (const e of rows) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${e.date}</td><td><b>${escapeHtml(e.title)}</b>${e.note ? `<br><span class="muted">${escapeHtml(e.note)}</span>` : ''}</td>
      <td>${e.category}</td><td>${escapeHtml(e.payerName || '')}</td><td>${e.splitType}</td>
      <td class="num">${fmt(e.amount)}</td>
      <td class="num">${e.createdBy === me.id
        ? `<button class="btn tiny" data-edit="${e.id}">Edit</button> <button class="btn tiny danger" data-del="${e.id}">Delete</button>`
        : '<span class="muted">—</span>'}</td>`;
    tb.appendChild(tr);
  }
  tb.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => openExpenseModal(Number(b.dataset.edit)));
  tb.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    const row = rows.find(r => r.id === Number(b.dataset.del));
    openModal('Delete expense', `
      <p>Delete <b>${escapeHtml(row ? row.title : 'this expense')}</b> (${row ? fmt(row.amount) : ''})? Balances will be recalculated.</p>
      <div class="row gap" style="margin-top:14px">
        <button class="btn danger" id="mConfirmDelete" style="flex:1">Delete</button>
        <button class="btn" id="mCancelDelete" style="flex:1">Cancel</button>
      </div>`);
    $('mCancelDelete').onclick = closeModal;
    $('mConfirmDelete').onclick = async () => {
      try {
        await api('DELETE', `/api/groups/${currentGroup.id}/expenses/${b.dataset.del}`);
        elog(`DELETE_EXPENSE expense=${b.dataset.del}`);
        closeModal(); toast('Expense deleted.');
        await loadGroups(currentGroup.id);
      } catch (e) { alert(e.message); }
    };
  });
}
$('fApply').onclick = loadExpenses;
$('fClear').onclick = () => { $('fCategory').value = ''; $('fPayer').value = ''; $('fFrom').value = ''; $('fTo').value = ''; loadExpenses(); };
$('addExpenseBtn').onclick = () => openExpenseModal(null);

async function openExpenseModal(expenseId) {
  editingExpenseId = expenseId;
  let e = null;
  if (expenseId) e = await api('GET', `/api/groups/${currentGroup.id}/expenses/${expenseId}`);
  const members = currentGroup.members;
  const shareMap = new Map((e?.shares || []).map(s => [s.userId, s.share]));
  openModal(expenseId ? 'Edit expense' : 'Add expense', `
    <label>Title <input type="text" id="eTitle" value="${e ? escapeHtml(e.title) : ''}" placeholder="Dinner"></label>
    <div class="row gap">
      <label style="flex:1">Amount (NT$) <input type="number" id="eAmount" min="1" step="1" value="${e ? e.amount : ''}" placeholder="1500"></label>
      <label style="flex:1">Date <input type="date" id="eDate" value="${e ? e.date : today()}"></label>
    </div>
    <div class="row gap">
      <label style="flex:1">Paid by
        <select id="ePayer">${members.map(m => `<option value="${m.id}" ${e && e.payerId === m.id ? 'selected' : ''}>${escapeHtml(m.name)}</option>`).join('')}</select></label>
      <label style="flex:1">Category
        <select id="eCategory">${['food', 'transport', 'accommodation', 'entertainment', 'shopping', 'other'].map(c => `<option ${e && e.category === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
    </div>
    <label>Note (optional) <input type="text" id="eNote" value="${e ? escapeHtml(e.note || '') : ''}"></label>
    <div class="radio-row">
      <label><input type="radio" name="splitType" value="equal" ${!e || e.splitType === 'equal' ? 'checked' : ''}> Equal split</label>
      <label><input type="radio" name="splitType" value="custom" ${e && e.splitType === 'custom' ? 'checked' : ''}> Custom amounts</label>
    </div>
    <div class="split-box" id="splitBox">
      ${members.map(m => `
        <div class="split-row">
          <input type="checkbox" class="split-check" data-uid="${m.id}" ${!e || shareMap.has(m.id) ? 'checked' : ''}>
          <span>${escapeHtml(m.name)}</span>
          <input type="number" class="split-amt" data-uid="${m.id}" min="0" step="1" placeholder="NT$"
                 value="${e && e.splitType === 'custom' ? shareMap.get(m.id) ?? '' : ''}" disabled>
        </div>`).join('')}
      <div class="hint" id="splitHint"></div>
    </div>
    <button class="btn primary full" id="eSave">${expenseId ? 'Save changes' : 'Add expense'}</button>`);

  const syncSplitUI = () => {
    const type = document.querySelector('input[name="splitType"]:checked').value;
    document.querySelectorAll('.split-amt').forEach(inp => {
      const checked = document.querySelector(`.split-check[data-uid="${inp.dataset.uid}"]`).checked;
      inp.disabled = type !== 'custom' || !checked;
    });
    updateSplitHint();
  };
  const updateSplitHint = () => {
    const type = document.querySelector('input[name="splitType"]:checked').value;
    const amount = Number($('eAmount').value) || 0;
    const checked = [...document.querySelectorAll('.split-check')].filter(c => c.checked);
    if (type === 'equal') {
      $('splitHint').textContent = checked.length && amount ? `Each of ${checked.length} member(s) pays ${fmt(Math.floor(amount / checked.length))}${amount % checked.length ? ` (first ${amount % checked.length} pay +NT$1 for the remainder)` : ''}.` : '';
    } else {
      const sum = [...document.querySelectorAll('.split-amt')].filter(i => !i.disabled).reduce((s, i) => s + (Number(i.value) || 0), 0);
      $('splitHint').textContent = `Custom total: ${fmt(sum)} / ${fmt(amount)} ${sum === amount && amount > 0 ? '✓ matches' : '— must match the expense total'}`;
    }
  };
  document.querySelectorAll('input[name="splitType"]').forEach(r => r.onchange = syncSplitUI);
  document.querySelectorAll('.split-check').forEach(c => c.onchange = syncSplitUI);
  document.querySelectorAll('.split-amt').forEach(i => i.oninput = updateSplitHint);
  $('eAmount').oninput = updateSplitHint;
  syncSplitUI();

  // in Electron, keep an unfinished expense as a local draft
  if (EB && !expenseId) {
    try {
      const draft = await EB.draftGet();
      if (draft && draft.groupId === currentGroup.id && (draft.title || draft.amount)) {
        $('eTitle').value = draft.title || '';
        $('eAmount').value = draft.amount || '';
        if (draft.date) $('eDate').value = draft.date;
        if (draft.note) $('eNote').value = draft.note;
        syncSplitUI();
        toast('Offline draft restored.');
      }
    } catch {}
    let draftTimer;
    const saveDraft = () => {
      clearTimeout(draftTimer);
      draftTimer = setTimeout(() => {
        EB.draftSet({
          groupId: currentGroup.id, title: $('eTitle').value, amount: $('eAmount').value,
          date: $('eDate').value, note: $('eNote').value,
        }).catch(() => {});
      }, 400);
    };
    ['eTitle', 'eAmount', 'eDate', 'eNote'].forEach(id => $(id).addEventListener('input', saveDraft));
  }

  $('eSave').onclick = async () => {
    const type = document.querySelector('input[name="splitType"]:checked').value;
    const checked = [...document.querySelectorAll('.split-check')].filter(c => c.checked).map(c => Number(c.dataset.uid));
    if (!checked.length) return alert('Select at least one member to split with.');
    const splits = type === 'equal'
      ? checked
      : checked.map(uid => ({ userId: uid, amount: Number(document.querySelector(`.split-amt[data-uid="${uid}"]`).value) || 0 }));
    const body = {
      title: $('eTitle').value.trim(), amount: Number($('eAmount').value), payerId: Number($('ePayer').value),
      category: $('eCategory').value, date: $('eDate').value, note: $('eNote').value.trim(),
      splitType: type, splits,
    };
    try {
      if (editingExpenseId) await api('PUT', `/api/groups/${currentGroup.id}/expenses/${editingExpenseId}`, body);
      else await api('POST', `/api/groups/${currentGroup.id}/expenses`, body);
      elog(`${editingExpenseId ? 'UPDATE_EXPENSE' : 'CREATE_EXPENSE'} expense="${body.title}" amount=${body.amount} currency=TWD payer=${body.payerId} split=${body.splitType}`);
      if (EB && !editingExpenseId) EB.draftSet(null).catch(() => {});
      closeModal(); toast(editingExpenseId ? 'Expense updated.' : 'Expense added.');
      await loadGroups(currentGroup.id);
    } catch (err) { alert(err.message); }
  };
}

async function loadBalances() {
  const d = await api('GET', `/api/groups/${currentGroup.id}/balances`);
  // desktop notification if I still owe money in this group
  if (EB && !notifiedGroups.has(currentGroup.id)) {
    const mine = d.balances.find(b => b.userId === me.id);
    if (mine && mine.netBalance < 0) {
      notifiedGroups.add(currentGroup.id);
      EB.notifyShow({ title: 'SplitBill — unpaid balance', body: `You still owe ${fmt(-mine.netBalance)} in "${currentGroup.name}".` }).catch(() => {});
    }
  }
  $('balTotal').textContent = fmt(d.total);
  $('balanceRows').innerHTML = d.balances.map(b => `
    <tr><td>${escapeHtml(b.name)}${b.userId === me.id ? ' (you)' : ''}</td>
    <td class="num">${fmt(b.totalPaid)}</td><td class="num">${fmt(b.totalShare)}</td>
    <td class="num ${b.netBalance > 0 ? 'pos' : b.netBalance < 0 ? 'neg' : ''}">${b.netBalance > 0 ? '+' : ''}${fmt(b.netBalance).replace('NT$', 'NT$')}</td></tr>`).join('');
  const s = await api('GET', `/api/groups/${currentGroup.id}/settlements/suggested`);
  const box = $('suggestedList');
  if (!s.transfers.length) { box.innerHTML = '<p class="muted">Everyone is settled up. 🎉</p>'; return; }
  box.innerHTML = '';
  for (const t of s.transfers) {
    const div = document.createElement('div');
    div.className = 'transfer';
    div.innerHTML = `<span><b>${escapeHtml(t.fromName)}</b> pays <b>${escapeHtml(t.toName)}</b></span><span><b>${fmt(t.amount)}</b>
      <button class="btn tiny primary">Mark as paid</button></span>`;
    div.querySelector('button').onclick = async () => {
      try {
        await api('POST', `/api/groups/${currentGroup.id}/settlements`, { fromUserId: t.fromUserId, toUserId: t.toUserId, amount: t.amount, method: 'cash', date: today() });
        elog(`RECORD_SETTLEMENT from=${t.fromUserId} to=${t.toUserId} amount=${t.amount} method=cash`);
        toast('Settlement recorded.');
        await loadGroups(currentGroup.id);
      } catch (e) { alert(e.message); }
    };
    box.appendChild(div);
  }
}

async function loadSettlements() {
  const opts = currentGroup.members.map(m => `<option value="${m.id}">${escapeHtml(m.name)}</option>`).join('');
  $('sFrom').innerHTML = opts; $('sTo').innerHTML = opts;
  if (currentGroup.members.length > 1) $('sTo').selectedIndex = 1;
  $('sDate').value = today();
  const rows = await api('GET', `/api/groups/${currentGroup.id}/settlements`);
  $('settlementEmpty').classList.toggle('hidden', rows.length > 0);
  $('settlementRows').innerHTML = rows.map(s => `
    <tr><td>${s.date}</td><td>${escapeHtml(s.fromName)}</td><td>${escapeHtml(s.toName)}</td>
    <td>${{ cash: 'Cash', bank: 'Bank transfer', linepay: 'LINE Pay', other: 'Other' }[s.method] || s.method}</td>
    <td class="num">${fmt(s.amount)}</td></tr>`).join('');
}
$('settleForm').onsubmit = async (ev) => {
  ev.preventDefault();
  try {
    await api('POST', `/api/groups/${currentGroup.id}/settlements`, {
      fromUserId: Number($('sFrom').value), toUserId: Number($('sTo').value),
      amount: Number($('sAmount').value), method: $('sMethod').value, date: $('sDate').value,
    });
    elog(`RECORD_SETTLEMENT from=${$('sFrom').value} to=${$('sTo').value} amount=${$('sAmount').value} method=${$('sMethod').value}`);
    $('sAmount').value = '';
    toast('Settlement recorded.');
    await loadGroups(currentGroup.id);
  } catch (e) { alert(e.message); }
};

async function loadSummary() {
  const month = $('sumMonth').value;
  const d = await api('GET', `/api/groups/${currentGroup.id}/summary` + (month ? `?month=${month}` : ''));
  $('sumTotal').textContent = fmt(d.total);
  const nameOf = (id) => (currentGroup.members.find(m => m.id === Number(id)) || {}).name || ('User ' + id);
  $('sumCategory').innerHTML = Object.entries(d.byCategory).map(([k, v]) => `<tr><td>${k}</td><td class="num">${fmt(v)}</td></tr>`).join('') || '<tr><td class="muted">No data</td></tr>';
  $('sumMember').innerHTML = Object.entries(d.byMember).map(([k, v]) => `<tr><td>${escapeHtml(nameOf(k))}</td><td class="num">${fmt(v)}</td></tr>`).join('') || '<tr><td class="muted">No data</td></tr>';
}
$('sumApply').onclick = loadSummary;
$('sumAll').onclick = () => { $('sumMonth').value = ''; loadSummary(); };

$('exportBtn').onclick = async () => {
  if (!currentGroup) return;
  const expenses = await api('GET', `/api/groups/${currentGroup.id}/expenses`);
  const balances = await api('GET', `/api/groups/${currentGroup.id}/balances`);
  const settlements = await api('GET', `/api/groups/${currentGroup.id}/settlements`);
  let csv = `SplitBill settlement report — ${currentGroup.name} (NT$ / TWD)\n\nExpenses\nDate,Title,Category,Paid by,Split,Amount (NT$)\n`;
  for (const e of expenses) csv += `${e.date},"${e.title.replaceAll('"', '""')}",${e.category},"${(e.payerName || '').replaceAll('"', '""')}",${e.splitType},${e.amount}\n`;
  csv += `\nBalances\nMember,Total paid,Total share,Net balance\n`;
  for (const b of balances.balances) csv += `"${b.name.replaceAll('"', '""')}",${b.totalPaid},${b.totalShare},${b.netBalance}\n`;
  csv += `\nSettlements\nDate,From,To,Method,Amount (NT$)\n`;
  for (const s of settlements) csv += `${s.date},"${s.fromName.replaceAll('"', '""')}","${s.toName.replaceAll('"', '""')}",${s.method},${s.amount}\n`;
  const filename = `splitbill-${currentGroup.name.replaceAll(/\s+/g, '-')}-report.csv`;
  // Electron gets the save dialog, browser just downloads it
  if (EB) {
    const r = await EB.exportSaveReport({ defaultName: filename, content: csv });
    elog(`EXPORT_REPORT file=${r && r.saved ? r.filePath : 'cancelled'}`);
    toast(r && r.saved ? 'Report saved to ' + r.filePath : 'Export cancelled.');
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
  toast('Report downloaded.');
};

function openModal(title, html) {
  $('modalTitle').textContent = title;
  $('modalBody').innerHTML = html;
  $('modalBackdrop').classList.remove('hidden');
}
function closeModal() { $('modalBackdrop').classList.add('hidden'); }
$('modalClose').onclick = closeModal;
$('modalBackdrop').addEventListener('click', (e) => { if (e.target === $('modalBackdrop')) closeModal(); });

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

(async () => {
  if (token) {
    try { await enterApp(); }
    catch { token = null; localStorage.removeItem('sb_token'); }
  }
})();
