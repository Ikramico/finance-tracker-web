'use strict';
/* Loans: register, repayment progress and the instalment schedule. */

let editLoan = null; // index in W.cfg.loans, or -1 for a new one
let editLn = null; // loan entry (repayment or borrowing) being edited

function loans() {
  const li = loanInfo(), cm = mo(today());
  const e = editLoan != null && editLoan >= 0 ? W.cfg.loans[editLoan] : null;
  const total = sum(li, (x) => x.total), paid = sum(li, (x) => x.paid), owed = sum(li, (x) => x.owed);
  const months = [...new Set(li.flatMap((x) => Object.keys(x.sch)))].sort();
  const le = editLn && D.led.find((r) => r.id == editLn);
  const kpi = (l, v) => `<div class=c><small>${l}</small><div class=n>${f(v)}</div></div>`;
  return `<div class=g2>${kpi('Total to repay', total)}${kpi('Paid so far', paid)}${kpi('Still owed', owed)}${kpi('Due next month', sum(li, (x) => x.sch[nextM(cm, 1)] || 0))}</div>
<div class=side2><div class=c><b>${le ? 'Edit entry' : 'Record a payment'}</b>${loanForm('l', le)}</div>
<div><div class=c><b>Paid and still owed</b><div class=ch><canvas id=c30></canvas></div></div>
<div class="c w"><b>Payments and borrowing</b>${loanRows().slice(0, 100).map((r) => `<div class=lr><div class=lt><b><span class=pill>${r.cat === 'New loan' ? 'Borrowed' : 'Paid'}</span>${esc(r.party)}${r.note ? ' · ' + esc(r.note) : ''}</b><small>${r.d}</small></div><div class=la>${f(r.amt)}</div><div style=white-space:nowrap><button class=g onclick="editLoanEntry(${r.id})">Edit</button> <button class=d onclick="delL(${r.id})">Delete</button></div></div>`).join('') || '<p>Nothing recorded yet.</p>'}</div></div></div>
<div class="c w"><b>Loan register</b>
<table><tr><th>Loan<th>Borrowed later<th>Total to repay<th>Paid<th>Still owed<th>Repaid<th>Last month<th></tr>${li.map((x, i) => `<tr><td>${esc(x.L.name)}${x.overdue ? ' <span class=neg>overdue ' + f(x.overdue) + '</span>' : ''}<td>${f(x.added)}<td>${f(x.total)}<td>${f(x.paid)}<td>${f(x.owed)}<td style=min-width:110px><div class=bar><i style="width:${Math.min(100, x.pct * 100)}%"></i></div><small>${pct(x.pct)}</small><td>${x.end}<td><button class=g onclick="editLoan=${i};render()">✎</button> <button class=g onclick="delLoan(${i})">×</button></tr>`).join('') || '<tr><td colspan=8>No loans yet. Add one below.</tr>'}</table>
<small>Payments come from what you record above. “Borrowed later” is everything you recorded as borrowed for that loan; it is added to the original amount. Months up to now show what you really paid; later months share the remaining balance evenly.</small></div>
<div class=c><b>${e ? 'Edit loan' : editLoan === -1 ? 'New loan' : 'Add a loan'}</b>
<div class=form>
<label>Loan name<input id=ln1 value="${e ? esc(e.name) : ''}"></label>
<label>Original amount<input id=ln2 type=number step=any value="${e ? e.principal : ''}"></label>
<label>Annual interest % (flat)<input id=ln3 type=number step=any value="${e ? e.rate : 0}"></label>
<label>Months to repay<input id=ln4 type=number value="${e ? e.months : 12}"></label>
<label>First instalment month<input id=ln5 type=month value="${e ? e.first : nextM(cm, 1)}"></label>
<label>Already repaid before you started recording<input id=ln6 type=number step=any value="${e ? e.before || 0 : 0}"></label></div>
<button onclick=saveLoan()>${e ? 'Save loan' : 'Add loan'}</button>${editLoan != null ? ' <button class=g onclick="editLoan=null;render()">Cancel</button>' : ''}</div>
<div class="c w"><b>Instalment schedule</b><table class=n><tr><th>Month${li.map((x) => '<th>' + esc(x.L.name)).join('')}<th>Total</tr>${months.map((m) => `<tr${m == cm ? ' style=font-weight:700' : ''}><td>${m}${m <= cm ? ' <small>paid</small>' : ''}${li.map((x) => '<td>' + f(x.sch[m] || 0)).join('')}<td>${f(sum(li, (x) => x.sch[m] || 0))}</tr>`).join('') || '<tr><td>Nothing scheduled</tr>'}</table></div>`;
}

const saveLoan = run(async () => {
  const L = {
    name: $('ln1').value.trim(), principal: +$('ln2').value, rate: +$('ln3').value || 0,
    months: Math.max(1, +$('ln4').value || 12), first: $('ln5').value, before: +$('ln6').value || 0,
  };
  if (!L.name || !(L.principal > 0)) throw new Error('Loan name and a principal above zero are required.');
  const list = W.cfg.loans.slice();
  if (editLoan != null && editLoan >= 0) list[editLoan] = L;
  else list.push(L);
  await saveCfg({ loans: list });
  editLoan = null;
  render();
});
const delLoan = run(async (i) => {
  if (!confirm('Remove this loan from the register? Your recorded payments are not deleted.')) return;
  await saveCfg({ loans: W.cfg.loans.filter((_, j) => j != i) });
  render();
});

// ---- payments and borrowing: ledger rows "Loan repayment" and "New loan", the loan name in "party" ----
const loanRows = () => D.led.filter((r) => r.cat === 'Loan repayment' || r.cat === 'New loan');
const loanOpts = (names, sel, canNew) => names.map((n) => `<option${n === sel ? ' selected' : ''}>${esc(n)}</option>`).join('') + (canNew ? `<option value=__new${sel === '__new' ? ' selected' : ''}>New loan…</option>` : '');

// The form used on this page (prefix l) and in the + sheet (q).
function loanForm(p, e) {
  if (p === 'l' && editLn && !e) e = D.led.find((r) => r.id == editLn);
  const names = W.cfg.loans.map((l) => l.name), type = e ? e.cat : names.length ? 'Loan repayment' : 'New loan';
  const known = e && names.find((n) => n.toLowerCase() === (e.party || '').trim().toLowerCase());
  const sel = e ? known || '__new' : names[0] || '__new';
  return `<div class=stack>
<label>What happened?<select id=${p}_t onchange="loanType('${p}')"><option value="Loan repayment"${type === 'Loan repayment' ? ' selected' : ''}>I paid back</option><option value="New loan"${type === 'New loan' ? ' selected' : ''}>I borrowed</option></select></label>
<label>Loan<select id=${p}_l onchange="loanPick('${p}')">${loanOpts(names, sel, type === 'New loan')}</select></label>
<label id=${p}_lnw style="${sel === '__new' ? '' : 'display:none'}">New loan name<input id=${p}_ln value="${e && !known ? esc(e.party) : ''}"></label>
<label>Amount<input id=${p}_a type=number step=any inputmode=decimal value="${e ? e.amt : ''}" onkeydown="if(event.key==='Enter')saveLoanEntry('${p}')"></label>
<label>Note<input id=${p}_n value="${e ? esc(e.note) : ''}"></label>
<label>Date<input type=date id=${p}_d value="${e ? e.d : today()}"></label></div>
<button onclick="saveLoanEntry('${p}')">${e ? 'Save changes' : 'Save'}</button>${e && p === 'l' ? ' <button class=g onclick="editLn=null;render()">Cancel</button>' : ''}`;
}
const loanType = (p) => {
  const names = W.cfg.loans.map((l) => l.name), isNew = $(p + '_t').value === 'New loan', keep = $(p + '_l').value;
  $(p + '_l').innerHTML = loanOpts(names, names.includes(keep) ? keep : names[0] || '__new', isNew);
  if (!names.length && !isNew) $(p + '_t').value = 'New loan', loanType(p);
  loanPick(p);
};
const loanPick = (p) => {
  $(p + '_lnw').style.display = $(p + '_l').value === '__new' ? '' : 'none';
};
const saveLoanEntry = run(async (p) => {
  const cat = $(p + '_t').value, amt = +$(p + '_a').value, d = $(p + '_d').value, id = p === 'l' ? editLn : null;
  const party = $(p + '_l').value === '__new' ? $(p + '_ln').value.trim() : $(p + '_l').value;
  if (!(amt > 0)) throw new Error('Enter an amount above zero.');
  if (!party) throw new Error(cat === 'New loan' ? 'Type the name of the loan.' : 'There is no loan to pay yet. Choose “I borrowed” and name it, or add it in the register below.');
  // A loan that is not in the register yet is added to it; what you borrowed counts towards what you owe.
  if (cat === 'New loan' && !W.cfg.loans.some((l) => l.name.trim().toLowerCase() === party.toLowerCase()))
    await saveCfg({ loans: [...W.cfg.loans, { name: party, principal: 0, rate: 0, months: 12, first: nextM(mo(today()), 1), before: 0 }] });
  const b = { d, cat, amt, note: $(p + '_n').value, party };
  if (id) await api('PUT', `/ws/${W.id}/led/${id}`, b);
  else await api('POST', `/ws/${W.id}/led`, b);
  editLn = null;
  await load();
  done(p, id ? 'Changes saved' : cat === 'New loan' ? 'Borrowing recorded' : 'Payment recorded');
});
const editLoanEntry = (id) => {
  editLn = id;
  render();
  window.scrollTo(0, 0);
};

function chartsLoans() {
  const li = loanInfo();
  mk('c30', 'bar', { labels: li.map((x) => x.L.name), datasets: [
    { label: 'Paid', data: li.map((x) => x.paid), backgroundColor: PAL[0], borderRadius: 4 },
    { label: 'Still owed', data: li.map((x) => x.owed), backgroundColor: PAL[4], borderRadius: 4 }] }, { indexAxis: 'y', scales: { x: { stacked: true }, y: { stacked: true } } });
}
