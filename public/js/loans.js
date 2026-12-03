'use strict';
/* Loans: register, repayment progress and the instalment schedule. */

let editLoan = null; // index in W.cfg.loans, or -1 for a new one

function loans() {
  const li = loanInfo(), cm = mo(today());
  const e = editLoan != null && editLoan >= 0 ? W.cfg.loans[editLoan] : null;
  const total = sum(li, (x) => x.total), paid = sum(li, (x) => x.paid), owed = sum(li, (x) => x.owed);
  const months = [...new Set(li.flatMap((x) => Object.keys(x.sch)))].sort();
  const kpi = (l, v) => `<div class=c><small>${l}</small><div class=n>${f(v)}</div></div>`;
  return `<div class=g2>${kpi('Total to repay', total)}${kpi('Paid so far', paid)}${kpi('Still owed', owed)}${kpi('Due next month', sum(li, (x) => x.sch[nextM(cm, 1)] || 0))}</div>
<div class="c w"><b>Loan register</b>
<table><tr><th>Loan<th>Borrowed later<th>Total to repay<th>Paid<th>Still owed<th>Repaid<th>Last month<th></tr>${li.map((x, i) => `<tr><td>${esc(x.L.name)}${x.overdue ? ' <span class=neg>overdue ' + f(x.overdue) + '</span>' : ''}<td>${f(x.added)}<td>${f(x.total)}<td>${f(x.paid)}<td>${f(x.owed)}<td style=min-width:110px><div class=bar><i style="width:${Math.min(100, x.pct * 100)}%"></i></div><small>${pct(x.pct)}</small><td>${x.end}<td><button class=g onclick="editLoan=${i};render()">✎</button> <button class=g onclick="delLoan(${i})">×</button></tr>`).join('') || '<tr><td colspan=8>No loans yet. Add one below.</tr>'}</table>
<small>Repayments come from Ledger entries with category “Loan repayment” for that loan. “Borrowed later” is the sum of “New loan” entries for that loan; it is added to the original amount. Months up to now show what you really paid; later months share the remaining balance evenly.</small></div>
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
  if (!confirm('Remove this loan from the register? Ledger entries are not deleted.')) return;
  await saveCfg({ loans: W.cfg.loans.filter((_, j) => j != i) });
  render();
});
