'use strict';
/* Ledger (add, edit, delete, filter) and the Agency pass-through view. */

let editId = null;
const lf = { m: '', c: '', q: '' };

const cats = () => {
  const c = W.cfg;
  return [
    'Other income', 'Expense: Living', 'Expense: Medical', 'Expense: Agency', 'Expense: Tour', 'Expense: DPS', 'Expense: Other',
    'Loan repayment', 'New loan', 'Earning (received)',
    ...c.investors.flatMap((n) => ['Invest: ' + n, 'Return: ' + n]),
    ...(c.investors.includes(c.me) ? ['Invest (loan-funded): ' + c.me] : []),
    ...c.partners.map((p) => 'Profit share: ' + p[0]),
  ];
};

function led() {
  const e = editId && D.led.find((r) => r.id == editId), linked = e && e.link;
  const list = cats();
  if (e && !linked && !list.includes(e.cat)) list.push(e.cat);
  const parties = [...new Set([...W.cfg.loans.map((l) => l.name), ...W.cfg.apps, ...D.led.map((r) => r.party).filter(Boolean)])];
  const months = [...new Set(D.led.map((r) => mo(r.d)))].sort().reverse();
  const q = lf.q.trim().toLowerCase();
  const shown = D.led.filter((r) => (!lf.m || mo(r.d) == lf.m) && (!lf.c || r.cat == lf.c) && (!q || (r.note || '').toLowerCase().includes(q) || (r.party || '').toLowerCase().includes(q)));
  return `<div class=c><b>${e ? 'Edit entry' : 'Add entry'}</b><br>
<input type=date id=ld value="${e ? e.d : today()}"> ${linked ? `<select id=lc disabled><option>${esc(e.cat)}</option></select>` : `<select id=lc>${list.map((x) => `<option${e && e.cat == x ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select>`}
<input id=la type=number step=any placeholder=Amount value="${e ? e.amt : ''}"> <input id=lp list=parties placeholder="App / loan / client" value="${e ? esc(e.party) : ''}"> <input id=ln placeholder=Note value="${e ? esc(e.note) : ''}">
<datalist id=parties>${parties.map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
<button onclick=saveL()>${e ? 'Save changes' : 'Add'}</button>${e ? ' <button class=g onclick="editId=null;render()">Cancel</button>' : ''}
<br><small>Loan repayment: put the loan name in the third box so it counts against that loan. ${linked ? 'This is half of an agency pass-through; both halves change together.' : ''}</small></div>
<div class=c><b>Client money passed to the agency</b><br><small>Client pays you, you send all of it on: saved as two linked entries, your cash does not change.</small><br>
<input type=date id=gd value=${today()}> <input id=gp placeholder="Client name"> <input id=ga type=number step=any placeholder=Amount> <input id=gn placeholder=Note> <button onclick=addG()>Record</button></div>
<div class="c w"><div class=hd><b>Entries</b><span>
<select onchange="lf.m=this.value;render()"><option value="">All months</option>${months.map((m) => `<option${lf.m == m ? ' selected' : ''}>${m}</option>`).join('')}</select>
<select onchange="lf.c=this.value;render()"><option value="">All categories</option>${[...new Set(D.led.map((r) => r.cat))].sort().map((m) => `<option${lf.c == m ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select>
<input placeholder=Search value="${esc(lf.q)}" onchange="lf.q=this.value;render()" style=width:120px></span></div>
<small>${shown.length} entries, total ${f(sum(shown, (r) => r.amt))}${shown.length > 200 ? '. Showing the newest 200.' : ''}</small>
<table><tr><th>Date<th>Category<th>Amount<th>Note<th></tr>${shown.slice(0, 200).map((r) => `<tr><td>${r.d}<td>${esc(r.cat)}${r.party ? ' <small>(' + esc(r.party) + ')</small>' : ''}<td>${f(r.amt)}<td>${esc(r.note)}<td><button class=g onclick="editL(${r.id})">✎</button> <button class=g onclick="delL(${r.id})">×</button></tr>`).join('')}</table></div>`;
}

const editL = (id) => {
  editId = id;
  render();
  window.scrollTo(0, 0);
};
const saveL = run(async () => {
  const b = { d: $('ld').value, cat: $('lc').value, amt: $('la').value, note: $('ln').value, party: $('lp').value };
  if (editId) await api('PUT', `/ws/${W.id}/led/${editId}`, b);
  else await api('POST', `/ws/${W.id}/led`, b);
  editId = null;
  await load();
  render();
});
const addG = run(async () => {
  await api('POST', `/ws/${W.id}/led`, { kind: 'agency', d: $('gd').value, party: $('gp').value, amt: $('ga').value, note: $('gn').value });
  await load();
  render();
});
const delL = run(async (id) => {
  if (!confirm('Delete this entry?')) return;
  await api('DELETE', `/ws/${W.id}/led/${id}`);
  if (editId == id) editId = null;
  await load();
  render();
});

function ag() {
  const L = D.led, S = (c, fn = () => 1) => sum(L.filter((r) => r.cat == c && fn(r)), (r) => r.amt);
  const cl = [...new Set(L.filter((r) => r.cat == 'Client payment (pass-through)').map((r) => r.party || '-'))];
  const a = S('Client payment (pass-through)'), b = S('Sent to agency');
  return `<div class=g2>${[['Client money received', a], ['Sent to agency', b], ['Still held (should be 0)', a - b], ['Agency costs you paid', S('Expense: Agency')]].map(([x, y]) => `<div class=c><small>${x}</small><div class=n>${f(y)}</div></div>`).join('')}</div>
<div class="c w"><b>By client</b><table><tr><th>Client<th>Received<th>Sent to agency</tr>${cl.map((x) => `<tr><td>${esc(x)}<td>${f(S('Client payment (pass-through)', (r) => (r.party || '-') == x))}<td>${f(S('Sent to agency', (r) => (r.party || '-') == x))}</tr>`).join('') || '<tr><td colspan=3>No pass-through entries yet</tr>'}</table></div>`;
}
