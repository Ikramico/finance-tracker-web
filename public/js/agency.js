'use strict';
/* Agency book: shared by the founders. Same rules as the agency Excel:
   Earning, Expense, Investment, Withdrawal and Transfer; expenses a founder pays personally count as
   that founder's investment; a fair-share check against the agreed split; salary tracking. */

let AG = { id: null, name: '', cfg: null, tx: [], emp: [], members: [], mine: false, books: [] };
let agt = 'over', agTxEdit = null, agEmpEdit = null, AGIMP = null;
const agf = { m: '', t: '', q: '' };
const AGTYPES = ['Earning', 'Expense', 'Investment', 'Withdrawal', 'Transfer'];

const normAg = (c) => ({
  founders: [{ name: 'Founder 1', pct: 50 }, { name: 'Founder 2', pct: 50 }], countPersonal: true, openCash: 0, firstMonth: '', reportDate: '',
  ...c,
});

async function loadAgency() {
  const books = await api('GET', '/agency');
  const pick = books.find((b) => W && b.id == W.cfg.agencyId) || books[0];
  AG.books = books;
  if (!pick) {
    Object.assign(AG, { id: null, name: '', cfg: null, tx: [], emp: [], members: [] });
    return;
  }
  const d = await api('GET', `/agency/${pick.id}/data`);
  Object.assign(AG, { id: pick.id, name: pick.name, cfg: normAg(pick.cfg), mine: pick.mine, tx: d.tx, emp: d.emp, members: d.members });
  const patch = {};
  if (W && W.cfg.agencyId !== pick.id) patch.agencyId = pick.id;
  if (W && !AG.cfg.founders.some((x) => x.name === W.cfg.agFounder)) {
    const me = AG.cfg.founders.find((x) => x.name.toLowerCase() === (localStorage.un || ''));
    if (me) patch.agFounder = me.name;
  }
  if (Object.keys(patch).length) await saveCfg(patch);
}

// ---- calculations ----------------------------------------------------------
function agCalc() {
  const c = AG.cfg, F = c.founders, tx = AG.tx, rep = c.reportDate || today(), repM = mo(rep);
  const isP = (r) => r.founder && r.founder !== 'N/A';
  const first = c.firstMonth ? mo(c.firstMonth) : tx.length ? mo(tx.reduce((m, r) => (r.d < m ? r.d : m), tx[0].d)) : mo(today());
  const lastTx = tx.length ? mo(tx.reduce((m, r) => (r.d > m ? r.d : m), tx[0].d)) : first;
  const end = [nextM(first, 11), lastTx].sort().pop();
  const S = (fn) => sum(tx.filter(fn), (r) => r.amt);
  const months = [];
  for (let m = first; m <= end; m = nextM(m, 1)) {
    const x = (fn) => S((r) => mo(r.d) === m && fn(r));
    const rev = x((r) => r.type === 'Earning'), inv = x((r) => r.type === 'Investment'), wd = x((r) => r.type === 'Withdrawal');
    const pers = c.countPersonal ? x((r) => r.type === 'Expense' && isP(r)) : 0, exp = x((r) => r.type === 'Expense');
    const invNet = inv + pers - wd, inflow = rev + invNet;
    const fn = F.map((fd) => ({ name: fd.name, net: contribution(fd.name, (r) => mo(r.d) === m) }));
    months.push({ m, rev, invNet, inflow, exp, tr: x((r) => r.type === 'Transfer'), net: inflow - exp, profit: rev - exp, salary: x((r) => r.type === 'Expense' && r.cat === 'Salary'), fn });
  }
  function contribution(name, scope) {
    const rows = tx.filter(scope), s = (fn) => sum(rows.filter(fn), (r) => r.amt);
    return s((r) => r.type === 'Investment' && r.founder === name) + (c.countPersonal ? s((r) => r.type === 'Expense' && r.founder === name) : 0)
      - s((r) => r.type === 'Withdrawal' && r.founder === name) + s((r) => r.type === 'Transfer' && isP(r) && r.founder !== name) - s((r) => r.type === 'Transfer' && r.founder === name);
  }
  const run = months.filter((m) => m.m <= end);
  let cum = +c.openCash || 0;
  months.forEach((m) => { cum += m.net; m.cash = cum; });
  const cash = (+c.openCash || 0) + sum(run, (m) => m.net);
  const totExp = sum(months, (m) => m.exp), totRev = sum(months, (m) => m.rev);
  const elapsed = Math.max(1, monthsBetween(first, repM) + 1), avgExp = totExp / elapsed;
  const founders = F.map((fd) => {
    const s = S;
    const capital = s((r) => r.type === 'Investment' && r.founder === fd.name), pexp = c.countPersonal ? s((r) => r.type === 'Expense' && r.founder === fd.name) : 0;
    const wd = s((r) => r.type === 'Withdrawal' && r.founder === fd.name);
    const trf = s((r) => r.type === 'Transfer' && isP(r) && r.founder !== fd.name) - s((r) => r.type === 'Transfer' && r.founder === fd.name);
    return { name: fd.name, pct: fd.pct, capital, pexp, wd, trf, net: capital + pexp - wd + trf };
  });
  const totNet = sum(founders, (x) => x.net);
  founders.forEach((x) => { x.fair = (x.pct / 100) * totNet; x.diff = x.net - x.fair; x.share = totNet ? x.net / totNet : 0; });
  // Employees
  const salary = S((r) => r.type === 'Expense' && r.cat === 'Salary');
  const emps = AG.emp.map((e) => {
    const paid = S((r) => r.type === 'Expense' && r.cat === 'Salary' && r.emp === e.name);
    const endD = e.ended && e.ended < rep ? e.ended : rep;
    const months2 = e.started && e.started <= rep ? Math.max(0, (Date.parse(endD) - Date.parse(e.started)) / 864e5 / 30.4375) : 0;
    const status = e.ended && e.ended <= rep ? 'Left' : e.started && e.started <= rep ? 'Active' : 'Not joined';
    const earned = e.monthly != null && months2 > 0 ? e.monthly * months2 : null;
    return { e, paid, status, months: months2, avg: months2 > 0 ? paid / months2 : null, earned, owed: earned != null ? earned - paid : null, share: salary ? paid / salary : 0 };
  });
  // Things worth fixing
  const checks = [];
  const names = new Set(AG.emp.map((e) => e.name));
  tx.forEach((r) => {
    const w = (m) => checks.push(`${r.d} ${r.descr || r.cat || r.type}: ${m}`);
    if (r.type === 'Expense' && r.cat === 'Salary' && !r.emp) w('a salary needs an employee');
    if (r.emp && !names.has(r.emp)) w(`employee "${r.emp}" is not on the Employees list`);
    if (['Investment', 'Withdrawal', 'Transfer'].includes(r.type) && !isP(r)) w(`${r.type.toLowerCase()} needs a founder`);
    if (isP(r) && !F.some((x) => x.name === r.founder)) w(`founder "${r.founder}" is not in the settings`);
  });
  return { months, cash, totExp, totRev, profit: totRev - totExp, avgExp, runway: avgExp > 0 ? cash / avgExp : null, founders, totNet, salary, emps, checks, rep, active: emps.filter((x) => x.status === 'Active').length };
}

// ---- screens ---------------------------------------------------------------
function agency() {
  if (!AG.id) return agStart();
  const tabs = [['over', 'Overview'], ['tx', 'Transactions'], ['emp', 'Employees'], ['fnd', 'Founders'], ['mon', 'Monthly'], ['agset', 'Settings']];
  const body = { over: agOver, tx: agTx, emp: agEmp, fnd: agFnd, mon: agMon, agset: agSet }[agt]();
  return `<div class=pills>${tabs.map(([k, v]) => `<button class="${agt == k ? 'on' : ''}" onclick="agt='${k}';render()">${v}</button>`).join('')}</div>${body}`;
}

function agStart() {
  return `${agImportCard()}<div class=cols><div class=c><b>Bring in your agency Excel</b><p><small>Reads Transactions, Employees and Settings from Total_Agency_Budget_Report_Smart_v2.xlsx and creates the book for you. You see a preview first.</small></p>
<label>Choose the .xlsx file<input type=file accept=".xlsx" onchange="agPickFile(this)" style=height:auto;padding:6px></label></div>
<div class=c><b>Or start an empty book</b>
<div class=form><label>Agency name<input id=an1 value="Agency"></label><label>Founder 1<input id=af1></label><label>Founder 1 share, %<input id=ap1 type=number value=50></label><label>Founder 2<input id=af2></label><label>Founder 2 share, %<input id=ap2 type=number value=50></label></div>
<button onclick=agCreate()>Create the book</button></div></div>`;
}

const agCreate = run(async () => {
  const f1 = $('af1').value.trim(), f2 = $('af2').value.trim();
  if (!f1 || !f2) throw new Error('Enter both founder names.');
  const cfg = { founders: [{ name: f1, pct: +$('ap1').value || 0 }, { name: f2, pct: +$('ap2').value || 0 }], countPersonal: true, openCash: 0 };
  const j = await api('POST', '/agency', { name: $('an1').value, cfg });
  await saveCfg({ agencyId: j.id });
  await loadAgency();
  render();
});

function agOver() {
  const k = agCalc(), c = AG.cfg;
  const stat = (l, v, s, neg) => `<div><small>${l}</small><div class="n ${neg && v < 0 ? 'neg' : ''}">${typeof v === 'number' ? bdt(v) : v}</div><small>${s}</small></div>`;
  const under = k.founders.filter((x) => x.diff < -0.5), over = k.founders.filter((x) => x.diff > 0.5);
  const settle = under.length && over.length ? `${esc(under[0].name)} is under-funded by ${f(-under[0].diff)}. To square up, ${esc(under[0].name)} puts in ${f(-under[0].diff)} more or ${esc(over[0].name)} takes ${f(-under[0].diff)} out.` : 'Both founders are at their agreed share.';
  return `${k.checks.length ? `<div class=note><b>${k.checks.length} thing${k.checks.length > 1 ? 's' : ''} to fix.</b> <small>${k.checks.slice(0, 4).map(esc).join('; ')}${k.checks.length > 4 ? '; and more on the Transactions tab' : ''}</small></div>` : ''}
<div class=stats>${stat('Client revenue', k.totRev, 'all earnings')}${stat('Operating expense', k.totExp, 'excludes founder investment')}${stat('Operating profit', k.profit, 'revenue minus expense', 1)}${stat('Company cash', k.cash, 'includes founder funding', 1)}${stat('Runway', k.runway == null ? 'n/a' : k.runway.toFixed(1) + ' months', 'at ' + f(k.avgExp) + ' a month')}</div>
<div class=stats>${stat('Founder funding', k.totNet, 'net of withdrawals')}${k.founders.map((x) => stat(esc(x.name) + ' net contribution', x.net, 'fair share ' + f(x.fair))).join('')}${stat('Salary paid', k.salary, k.totExp ? 'share of expense ' + pct(k.salary / k.totExp) : '')}${stat('Active employees', k.active + ' of ' + k.emps.length, 'on the team list')}</div>
<div class=split><div class=c><b>Revenue and expense by month</b><div class="ch tall"><canvas id=c9></canvas></div></div><div class=c><b>Expense by category</b><div class="ch tall"><canvas id=c10></canvas></div></div></div>
<div class=c><b>Founder balance</b><p>${settle}</p><small>Agreed split: ${c.founders.map((x) => esc(x.name) + ' ' + x.pct + '%').join(', ')}. See the Founders tab for the working.</small></div>`;
}

function chartsAgency() {
  if (agt !== 'over' || !AG.id) return;
  const k = agCalc(), cat = {};
  AG.tx.filter((r) => r.type === 'Expense').forEach((r) => (cat[r.cat || 'Other'] = (cat[r.cat || 'Other'] || 0) + r.amt));
  mk('c9', 'bar', { labels: k.months.map((m) => m.m), datasets: [
    { label: 'Revenue', data: k.months.map((m) => m.rev), backgroundColor: PAL[0], borderRadius: 4 },
    { label: 'Expense', data: k.months.map((m) => m.exp), backgroundColor: PAL[4], borderRadius: 4 }] });
  mk('c10', 'doughnut', { labels: Object.keys(cat), datasets: [{ data: Object.values(cat), backgroundColor: PAL, borderWidth: 0 }] }, { cutout: '60%' });
}

// ---- transactions ----------------------------------------------------------
function agTx() {
  const c = AG.cfg, e = agTxEdit && AG.tx.find((r) => r.id == agTxEdit);
  const cats = [...new Set([...AGCATS, ...AG.tx.map((r) => r.cat).filter(Boolean)])];
  const months = [...new Set(AG.tx.map((r) => mo(r.d)))].sort().reverse();
  const q = agf.q.trim().toLowerCase();
  const shown = AG.tx.slice().sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : b.id - a.id)).filter((r) => (!agf.m || mo(r.d) == agf.m) && (!agf.t || r.type == agf.t) && (!q || [r.descr, r.cat, r.emp, r.note, r.founder].join(' ').toLowerCase().includes(q)));
  const v = (k, d = '') => (e ? e[k] ?? d : d);
  const opt = (list, cur) => list.map((x) => `<option${x == cur ? ' selected' : ''}>${esc(x)}</option>`).join('');
  return `<div class=side2><div class=c><b>${e ? 'Edit transaction' : 'Add transaction'}</b>
<div class=stack><label>Date<input type=date id=tx1 value="${e ? e.d : today()}"></label>
<label>Type<select id=tx2>${opt(AGTYPES, v('type', 'Expense'))}</select></label>
<label>Category<select id=tx3>${opt(cats, v('cat', 'Operational Cost'))}</select></label>
<label>Description<input id=tx4 value="${esc(v('descr'))}"></label>
<label>Founder (who invested, paid or received)<select id=tx5>${opt(['N/A', ...c.founders.map((x) => x.name)], v('founder', 'N/A'))}</select></label>
<label>Amount<input id=tx6 type=number step=any value="${v('amt')}"></label>
<label>Employee (for salary)<select id=tx7><option value="">None</option>${AG.emp.map((x) => `<option${x.name == v('emp') ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
<label>Notes<input id=tx8 value="${esc(v('note'))}"></label></div>
<button onclick=agSaveTx()>${e ? 'Save changes' : 'Add transaction'}</button>${e ? ' <button class=g onclick="agTxEdit=null;render()">Cancel</button>' : ''}
<p><small>Transfer: choose the founder who <b>received</b> the money. An expense with a founder named counts as that founder's investment.</small></p></div>
<div class="c w"><div class=hd><b>Transactions</b><span><select onchange="agf.m=this.value;render()"><option value="">All months</option>${months.map((m) => `<option${agf.m == m ? ' selected' : ''}>${m}</option>`).join('')}</select>
<select onchange="agf.t=this.value;render()"><option value="">All types</option>${AGTYPES.map((t) => `<option${agf.t == t ? ' selected' : ''}>${t}</option>`).join('')}</select>
<input placeholder=Search value="${esc(agf.q)}" onchange="agf.q=this.value;render()" style=width:140px></span></div>
<small>${shown.length} transactions, total ${f(sum(shown, (r) => r.amt))}</small>
<table><tr><th>Date<th>Type<th>Category<th>Description<th>Founder<th style=text-align:right>Amount<th></tr>${pagedRows('ag', shown, (r) => `<tr><td class=dt>${r.d.slice(0, 7)}<td>${r.type}<td>${esc(r.cat)}<td>${esc(r.descr)}${r.emp ? ' <small>(' + esc(r.emp) + ')</small>' : ''}<td>${esc(r.founder)}<td style=text-align:right>${f(r.amt)}<td style=white-space:nowrap>${r.src ? '<span class=tag>From ledger</span>' : `<button class=g onclick="agTxEdit=${r.id};render();window.scrollTo(0,0)">Edit</button> <button class=d onclick="agDelTx(${r.id})">Delete</button>`}</tr>`)}</table>${PG.ag.bar}</div></div>`;
}
const agSaveTx = run(async () => {
  const b = { d: $('tx1').value, type: $('tx2').value, cat: $('tx3').value, descr: $('tx4').value, founder: $('tx5').value, amt: $('tx6').value, emp: $('tx7').value, note: $('tx8').value };
  if (agTxEdit) await api('PUT', `/agency/${AG.id}/tx/${agTxEdit}`, b);
  else await api('POST', `/agency/${AG.id}/tx`, b);
  agTxEdit = null;
  await loadAgency();
  render();
});
const agDelTx = run(async (id) => {
  if (!confirm('Delete this transaction?')) return;
  await api('DELETE', `/agency/${AG.id}/tx/${id}`);
  await loadAgency();
  render();
});

// ---- employees -------------------------------------------------------------
function agEmp() {
  const k = agCalc(), e = agEmpEdit && AG.emp.find((x) => x.id == agEmpEdit), v = (key, d = '') => (e ? e[key] ?? d : d);
  const salM = [...new Set(AG.tx.filter((r) => r.type === 'Expense' && r.cat === 'Salary').map((r) => mo(r.d)))].sort();
  const sal = (n, m) => sum(AG.tx.filter((r) => r.type === 'Expense' && r.cat === 'Salary' && r.emp === n && mo(r.d) === m), (r) => r.amt);
  const stColor = { Active: 'var(--g)', Left: 'var(--mute)', 'Not joined': 'var(--a)' };
  return `<div class=side2><div class=c><b>${e ? 'Edit employee' : 'Add employee'}</b>
<div class=stack><label>Name<input id=em1 value="${esc(v('name'))}"></label><label>Designation<input id=em2 value="${esc(v('desig'))}"></label>
<label>Started<input id=em3 type=date value="${v('started')}"></label><label>Ended<input id=em4 type=date value="${v('ended')}"></label>
<label>Agreed monthly salary (optional)<input id=em5 type=number step=any value="${v('monthly')}"></label></div>
<button onclick=agSaveEmp()>${e ? 'Save changes' : 'Add employee'}</button>${e ? ' <button class=g onclick="agEmpEdit=null;render()">Cancel</button>' : ''}</div>
<div><div class="c w"><b>Team</b><table class=n><tr><th>Name<th>Status<th>Started<th>Ended<th>Paid<th>Months<th>Avg a month<th>Agreed<th>Earned to date<th>Outstanding<th>Share<th></tr>
${k.emps.map((x) => `<tr><td>${esc(x.e.name)}<br><small>${esc(x.e.desig)}</small><td style="text-align:right;color:${stColor[x.status]}">${x.status}<td>${x.e.started || ''}<td>${x.e.ended || ''}<td>${f(x.paid)}<td>${x.months.toFixed(2)}<td>${x.avg == null ? '' : f(x.avg)}<td>${x.e.monthly == null ? '' : f(x.e.monthly)}<td>${x.earned == null ? '' : f(x.earned)}<td class="${x.owed < 0 ? 'neg' : ''}">${x.owed == null ? '' : f(x.owed)}<td>${pct(x.share)}<td style=white-space:nowrap><button class=g onclick="agEmpEdit=${x.e.id};render();window.scrollTo(0,0)">Edit</button> <button class=d onclick="agDelEmp(${x.e.id})">Delete</button></tr>`).join('') || '<tr><td colspan=12>No employees yet.</tr>'}</table>
<small>Outstanding is what the agreed salary says you owe so far minus what was paid. A negative number means overpaid.</small></div>
<div class="c w"><b>Salary paid by month</b><table class=n><tr><th>Employee${salM.map((m) => '<th>' + m).join('')}<th>Total</tr>${k.emps.map((x) => `<tr><td>${esc(x.e.name)}${salM.map((m) => '<td>' + (sal(x.e.name, m) ? f(sal(x.e.name, m)) : '')).join('')}<td>${f(x.paid)}</tr>`).join('')}</table></div></div></div>`;
}
const agSaveEmp = run(async () => {
  const b = { name: $('em1').value, desig: $('em2').value, started: $('em3').value, ended: $('em4').value, monthly: $('em5').value };
  if (agEmpEdit) await api('PUT', `/agency/${AG.id}/emp/${agEmpEdit}`, b);
  else await api('POST', `/agency/${AG.id}/emp`, b);
  agEmpEdit = null;
  await loadAgency();
  render();
});
const agDelEmp = run(async (id) => {
  if (!confirm('Delete this employee? Their salary transactions stay.')) return;
  await api('DELETE', `/agency/${AG.id}/emp/${id}`);
  await loadAgency();
  render();
});

// ---- founders and months ---------------------------------------------------
function agFnd() {
  const k = agCalc(), F = k.founders;
  return `<div class="c w"><b>Who has put in what</b><p><small>Net contribution = capital invested + expenses paid personally − withdrawals + transfers received from the other founder − transfers received.</small></p>
<table class=n><tr><th>Founder<th>Agreed share<th>Capital invested<th>Paid personally<th>Withdrawals<th>Transfers (net)<th>Net contribution<th>Actual share<th>Fair share<th>Over (+) / under (−)</tr>
${F.map((x) => `<tr><td>${esc(x.name)}<td>${x.pct}%<td>${f(x.capital)}<td>${f(x.pexp)}<td>${f(x.wd)}<td>${f(x.trf)}<td>${f(x.net)}<td>${pct(x.share)}<td>${f(x.fair)}<td class="${x.diff < 0 ? 'neg' : ''}">${f(x.diff)}</tr>`).join('')}
<tr class=tot><td>Total<td>${sum(F, (x) => x.pct)}%<td>${f(sum(F, (x) => x.capital))}<td>${f(sum(F, (x) => x.pexp))}<td>${f(sum(F, (x) => x.wd))}<td>${f(sum(F, (x) => x.trf))}<td>${f(k.totNet)}<td><td><td></tr></table></div>
<div class="c w"><b>Month by month</b><table class=n><tr><th>Month${F.map((x) => '<th>' + esc(x.name) + '<br>this month').join('')}${F.map((x) => '<th>' + esc(x.name) + '<br>cumulative').join('')}<th>Total cumulative</tr>
${(() => { const cum = F.map(() => 0); return k.months.map((m) => { m.fn.forEach((x, i) => (cum[i] += x.net)); return `<tr><td>${m.m}${m.fn.map((x) => '<td>' + f(x.net)).join('')}${cum.map((x) => '<td>' + f(x)).join('')}<td>${f(sum(cum, (x) => x))}</tr>`; }).join(''); })()}</table></div>`;
}

function agMon() {
  const k = agCalc(), cats = [...new Set(AG.tx.filter((r) => r.type === 'Expense').map((r) => r.cat || 'Other'))].sort();
  const e = (cat, m) => sum(AG.tx.filter((r) => r.type === 'Expense' && (r.cat || 'Other') === cat && mo(r.d) === m), (r) => r.amt);
  return `<div class="c w"><b>Monthly summary (BDT)</b><table class=n><tr><th>Month<th>Revenue<th>Founder investment (net)<th>Total inflow<th>Operating expense<th>Net cash flow<th>Profit<th>Expense ÷ revenue<th>Cash balance</tr>
${k.months.map((m) => `<tr><td>${m.m}<td>${f(m.rev)}<td>${f(m.invNet)}<td>${f(m.inflow)}<td>${f(m.exp)}<td class="${m.net < 0 ? 'neg' : ''}">${f(m.net)}<td class="${m.profit < 0 ? 'neg' : ''}">${f(m.profit)}<td>${m.rev ? pct(m.exp / m.rev) : ''}<td>${f(m.cash)}</tr>`).join('')}
<tr class=tot><td>Total<td>${f(k.totRev)}<td>${f(sum(k.months, (m) => m.invNet))}<td>${f(sum(k.months, (m) => m.inflow))}<td>${f(k.totExp)}<td>${f(sum(k.months, (m) => m.net))}<td>${f(k.profit)}<td><td>${f(k.cash)}</tr></table></div>
<div class="c w"><b>Expense by category</b><table class=n><tr><th>Category${k.months.map((m) => '<th>' + m.m).join('')}<th>Total</tr>${cats.map((c) => `<tr><td>${esc(c)}${k.months.map((m) => '<td>' + (e(c, m.m) ? f(e(c, m.m)) : '')).join('')}<td>${f(sum(k.months, (m) => e(c, m.m)))}</tr>`).join('') || '<tr><td>No expenses yet</tr>'}</table></div>`;
}

// ---- settings, people, import ---------------------------------------------
function agSet() {
  const c = AG.cfg, me = W.cfg.agFounder;
  const I = (id, label, v, type = 'text', hint = '') => `<label>${label}<input id=${id} type=${type} ${type === 'number' ? 'step=any' : ''} value="${esc(v)}">${hint ? '<small>' + hint + '</small>' : ''}</label>`;
  return `${agImportCard()}<div class=cols><form class=c onsubmit="agSaveSet();return false"><b>Agency settings</b>
<div class=form>${I('as0', 'Agency name', AG.name)}${I('as1', 'Founder 1', c.founders[0].name)}${I('as2', 'Founder 1 share, %', c.founders[0].pct, 'number')}${I('as3', 'Founder 2', c.founders[1].name)}${I('as4', 'Founder 2 share, %', c.founders[1].pct, 'number')}
<label>Count expenses a founder paid personally as investment<select id=as5><option value=1${c.countPersonal ? ' selected' : ''}>Yes</option><option value=0${c.countPersonal ? '' : ' selected'}>No</option></select></label>
${I('as6', 'Opening company cash', c.openCash, 'number')}${I('as7', 'First month tracked', (c.firstMonth || '').slice(0, 7), 'month')}${I('as8', 'Report date', c.reportDate, 'date', 'Blank = today. Used for employee months.')}
<label>Who am I<select id=as9><option value="">Choose</option>${c.founders.map((x) => `<option${x.name == me ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select><small>Used when you tick “Also record in the Agency book” on a ledger entry.</small></label></div>
<div class=savebar><button type=submit>Save settings</button></div></form>
<div class=c><b>People with access</b><p><small>Everyone listed here can see and change this book, and nothing else of yours. A founder needs their own account first.</small></p>
<table><tr><th>Username<th></tr>${AG.members.map((m) => `<tr><td>${esc(m.u)}${m.owner ? ' <span class=tag>Owner</span>' : ''}<td style=text-align:right>${AG.mine && !m.owner ? `<button class=d onclick="agRemoveMember('${esc(m.u)}')">Remove</button>` : ''}</tr>`).join('')}</table>
<div class=form><label>Add by username<input id=am1 autocapitalize=off></label></div><button onclick=agAddMember()>Give access</button></div>
<div class=c><b>Data</b><p><small>Importing replaces the transactions and employees in this book (entries that came from a personal ledger stay).</small></p>
<div class=form><label>Import from Excel (.xlsx)<input type=file accept=".xlsx" onchange="agPickFile(this)" style=height:auto;padding:6px></label></div>
<button class=g onclick=agExport()>Download Excel</button> ${AG.mine ? '<button class=d onclick=agDelBook()>Delete this book</button>' : ''}</div></div>`;
}
const agSaveSet = run(async () => {
  const g = (i) => $(i).value, f1 = g('as1').trim(), f2 = g('as3').trim();
  if (!f1 || !f2) throw new Error('Both founders need a name.');
  const cfg = { ...AG.cfg, founders: [{ name: f1, pct: +g('as2') || 0 }, { name: f2, pct: +g('as4') || 0 }], countPersonal: g('as5') === '1', openCash: +g('as6') || 0, firstMonth: g('as7') ? g('as7') + '-01' : '', reportDate: g('as8') };
  await api('PUT', '/agency/' + AG.id, { name: g('as0') || AG.name, cfg });
  await saveCfg({ agFounder: g('as9') });
  await loadAgency();
  render();
});
const agAddMember = run(async () => {
  await api('POST', `/agency/${AG.id}/members`, { u: $('am1').value });
  await loadAgency();
  render();
});
const agRemoveMember = run(async (u) => {
  if (!confirm(`Remove ${u} from this book?`)) return;
  await api('DELETE', `/agency/${AG.id}/members/${encodeURIComponent(u)}`);
  await loadAgency();
  render();
});
const agDelBook = run(async () => {
  if (!confirm('Delete the whole Agency book for everyone? This cannot be undone.')) return;
  await api('DELETE', '/agency/' + AG.id);
  await saveCfg({ agencyId: null });
  await loadAgency();
  agt = 'over';
  render();
});

// Reads the agency Excel layout (Transactions, Employees & Expense, Settings).
function parseAgencyWorkbook(X, buf) {
  const wb = X.read(buf, { type: 'array' });
  const rows = (n) => (wb.Sheets[n] ? sheetRows(X, wb.Sheets[n]) : []);
  const ser = (v) => (typeof v === 'number' && v > 20000 ? serialDate(v) : '');
  const MN = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const out = { tx: [], emp: [], cfg: { founders: [], countPersonal: true, openCash: 0, firstMonth: '' }, skipped: 0 };
  const st = rows('Settings');
  const row = (label) => st.find((r) => r && typeof r[1] === 'string' && r[1].toLowerCase().startsWith(label));
  for (const key of ['founder 1', 'founder 2']) {
    const r = row(key);
    if (r && r[2]) out.cfg.founders.push({ name: String(r[2]).trim(), pct: Math.round((+r[3] || 0) * 10000) / 100 });
  }
  const cp = row('count expenses');
  if (cp) out.cfg.countPersonal = String(cp[2]).toLowerCase() !== 'no';
  const fm = row('first month tracked');
  if (fm) out.cfg.firstMonth = ser(fm[2]);
  const oc = row('opening company cash');
  if (oc && typeof oc[2] === 'number') out.cfg.openCash = oc[2];
  if (out.cfg.founders.length < 2) throw new Error('Could not find the two founders on the Settings sheet.');

  const tr = rows('Transactions'), th = tr.findIndex((r) => r && r[0] === 'Month' && r[1] === 'Year');
  if (th < 0) throw new Error('Could not find the Transactions sheet.');
  for (const r of tr.slice(th + 1)) {
    const mi = MN.indexOf(String(r && r[0]).trim().toLowerCase());
    if (!r || mi < 0 || !r[2] || !(typeof r[6] === 'number' && r[6] > 0)) {
      if (r && (r[2] || r[6])) out.skipped++;
      continue;
    }
    out.tx.push({ d: `${Math.round(r[1])}-${pad(mi + 1)}-01`, type: String(r[2]).trim(), cat: r[3] || null, descr: r[4] || null, founder: r[5] ? String(r[5]).trim() : 'N/A', amt: r[6], emp: r[7] || null, note: r[8] || null });
  }
  const es = rows('Employees & Expense');
  for (const r of es.slice(1)) {
    if (!r || !r[1]) break; // the team list ends at the first empty row
    out.emp.push({ name: String(r[1]).trim(), desig: r[0] || null, started: ser(r[2]), ended: ser(r[3]), monthly: typeof r[8] === 'number' ? r[8] : null });
  }
  return out;
}

const agPickFile = run(async (input) => {
  const file = input.files[0];
  if (!file) return;
  AGIMP = parseAgencyWorkbook(await ensureXLSX(), await file.arrayBuffer());
  input.value = '';
  render();
});
function agImportCard() {
  if (!AGIMP) return '';
  const types = {};
  AGIMP.tx.forEach((r) => (types[r.type] = (types[r.type] || 0) + r.amt));
  return `<div class=c style="border-color:var(--g)"><b>Ready to import</b>
<p>${AGIMP.tx.length} transactions and ${AGIMP.emp.length} employees. Founders: ${AGIMP.cfg.founders.map((x) => esc(x.name) + ' ' + x.pct + '%').join(', ')}.${AGIMP.skipped ? ' ' + AGIMP.skipped + ' incomplete rows were left out.' : ''}</p>
<table class=n><tr><th>Type<th>Amount</tr>${Object.entries(types).map(([k, v]) => `<tr><td>${esc(k)}<td>${f(v)}</tr>`).join('')}</table><br>
<button onclick=agDoImport()>${AG.id ? 'Replace this book with the file' : 'Create the book and import'}</button> <button class=g onclick="AGIMP=null;render()">Cancel</button></div>`;
}
const agDoImport = run(async () => {
  if (AG.id && !confirm('This replaces the transactions and employees in "' + AG.name + '". Continue?')) return;
  let id = AG.id;
  if (!id) {
    id = (await api('POST', '/agency', { name: 'Agency', cfg: AGIMP.cfg })).id;
    await saveCfg({ agencyId: id });
  } else await api('PUT', '/agency/' + id, { name: AG.name, cfg: { ...AG.cfg, ...AGIMP.cfg } });
  const CH = 1500, steps = Math.max(1, Math.ceil(Math.max(AGIMP.tx.length, AGIMP.emp.length) / CH));
  for (let i = 0; i < steps; i++) await api('POST', `/agency/${id}/import`, { replace: i === 0, tx: AGIMP.tx.slice(i * CH, (i + 1) * CH), emp: AGIMP.emp.slice(i * CH, (i + 1) * CH) });
  AGIMP = null;
  await loadAgency();
  agt = 'over';
  render();
});
const agExport = run(async () => {
  const X = await ensureXLSX(), wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, X.utils.json_to_sheet(AG.tx.map((r) => ({ Date: r.d, Type: r.type, Category: r.cat, Description: r.descr, Founder: r.founder, Amount: r.amt, Employee: r.emp, Notes: r.note }))), 'Transactions');
  X.utils.book_append_sheet(wb, X.utils.json_to_sheet(AG.emp.map((e) => ({ Name: e.name, Designation: e.desig, Started: e.started, Ended: e.ended, 'Agreed monthly salary': e.monthly }))), 'Employees');
  X.writeFile(wb, `agency-${today()}.xlsx`);
});
