'use strict';
/* Other earning: money that does not come from the apps (agency, freelance, a job, anything else).
   Entries are ledger rows with category "Other income" and the source name in the "party" field, so they
   count in cash and in the plan like before. The amount you expect from each source every month is kept
   in the osrc table and is the "predicted" other earning. */

let otM = '';
const otherRows = (m) => D.led.filter((r) => r.cat === 'Other income' && (!m || mo(r.d) === m));
const srcOn = (s, m) => (!s.from_m || s.from_m <= m) && (!s.to_m || s.to_m >= m);
const srcName = (r) => (r.party || '').trim() || 'No source';

// Per source for one month: what you expected and what you recorded.
function otherBySource(m) {
  const S = (D.osrc || []).filter((s) => srcOn(s, m)), rows = otherRows(m);
  const names = [...new Set([...S.map((s) => s.name), ...rows.map(srcName)])];
  return names.map((n) => ({ name: n, pred: sum(S.filter((s) => s.name === n), (s) => +s.monthly || 0), act: sum(rows.filter((r) => srcName(r) === n), (r) => r.amt) }));
}

// Predicted and recorded other earning for a list of months.
function otherSeries(ms) {
  const k = calc();
  return ms.map((m) => {
    const r = k.rows.find((x) => x.m === m);
    return { m, pred: otherPred(m, r ? r.pmE + r.fmE : 0), act: sum(otherRows(m), (x) => x.amt) };
  });
}

const otherForm = () => {
  const names = [...new Set([...(D.osrc || []).map((s) => s.name), ...otherRows().map(srcName).filter((n) => n !== 'No source')])];
  return `<div class=c><b>Add other earning</b>
<div class=stack><label>Date<input type=date id=oa_d value="${today()}"></label>
<label>Source<input id=oa_s list=osl placeholder="e.g. Agency, Freelance, Job" autocomplete=off></label>
<label>Amount<input id=oa_a type=number step=any></label>
<label>Note<input id=oa_n></label></div>
<datalist id=osl>${names.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
<button onclick=saveOther()>Add earning</button></div>`;
};

const saveOther = run(async () => {
  const amt = +$('oa_a').value, d = $('oa_d').value;
  if (!d) throw new Error('Choose a date.');
  if (!(amt > 0)) throw new Error('Enter an amount above zero.');
  await api('POST', `/ws/${W.id}/led`, { d, cat: 'Other income', amt, note: $('oa_n').value, party: $('oa_s').value.trim() });
  await load();
  render();
});

const saveSrc = run(async () => {
  const name = $('os_n').value.trim();
  if (!name) throw new Error('Enter the source name.');
  await api('POST', `/ws/${W.id}/osrc`, { name, monthly: $('os_m').value, from_m: $('os_f').value, to_m: $('os_t').value });
  await load();
  render();
});
const delSrc = run(async (id) => {
  if (!confirm('Remove this source? Earning you already recorded from it stays in the ledger.')) return;
  await api('DELETE', `/ws/${W.id}/osrc/${id}`);
  await load();
  render();
});
const fillSrc = (id) => {
  const s = (D.osrc || []).find((x) => x.id == id);
  if (!s) return;
  $('os_n').value = s.name;
  $('os_m').value = s.monthly ?? '';
  $('os_f').value = s.from_m || '';
  $('os_t').value = s.to_m || '';
  $('os_n').scrollIntoView({ block: 'center' });
};

function other() {
  const cm = mo(today()), mv = monthView(cm), all = otherRows(), S = D.osrc || [];
  const months = [...new Set([...all.map((r) => mo(r.d)), ...[...Array(12)].map((_, i) => nextM(cm, i))])].sort();
  const ser = otherSeries(months), sel = otM && months.includes(otM) ? otM : cm, by = otherBySource(sel);
  const last3 = sum([1, 2, 3], (i) => sum(otherRows(nextM(cm, -i)), (r) => r.amt)), ytd = sum(all.filter((r) => r.d.slice(0, 4) === cm.slice(0, 4)), (r) => r.amt);
  const dif = (a, p) => `<td class="${a - p < 0 ? 'neg' : ''}">${a - p > 0 ? '+' : a - p < 0 ? '−' : ''}${f(Math.abs(a - p))}`;
  return `<div class=stats>${tile('This month, predicted', mv.predOther, S.length ? 'from your sources' : 'estimate from Settings')}${tile('This month, recorded', mv.actOther, 'so far')}${tile('Last 3 months', last3, 'recorded')}${tile('This year', ytd, 'recorded')}</div>
<div class=side2><div>${otherForm()}
<div class=c><b>Add or change a source</b><p><small>Saving a name that already exists updates it. The expected amount counts in every month from “From” to “To”; leave them empty for no limit.</small></p>
<div class=stack><label>Source name<input id=os_n autocomplete=off></label><label>Expected per month<input id=os_m type=number step=any></label><label>From month<input id=os_f type=month></label><label>To month<input id=os_t type=month></label></div>
<button onclick=saveSrc()>Save source</button></div></div>
<div>
<div class="c w"><b>Sources</b>${S.length ? `<table class=n><tr><th>Source<th>Expected a month<th>From<th>To<th></tr>${S.map((s) => `<tr><td>${esc(s.name)}<td>${f(s.monthly)}<td>${s.from_m || ''}<td>${s.to_m || ''}<td style=white-space:nowrap><button class=g onclick="fillSrc(${s.id})">Edit</button> <button class=d onclick="delSrc(${s.id})">Remove</button></tr>`).join('')}</table>` : '<p>No sources yet. Add the ones you expect money from every month, and the dashboard can compare predicted with recorded. Until then it uses the share set in Settings as an estimate.</p>'}</div>
<div class=c><b>Predicted and recorded by month</b><div class=ch><canvas id=c9></canvas></div></div>
<div class="c w"><b>Month by month</b> <small>tap a month to see its sources</small><table class=n><tr><th>Month<th>Predicted<th>Recorded<th>Difference</tr>${ser.map((r) => `<tr style="cursor:pointer${r.m == sel ? ';font-weight:700' : ''}" onclick="otM='${r.m}';render()"><td>${r.m}<td>${f(r.pred)}<td>${f(r.act)}${dif(r.act, r.pred)}</tr>`).join('')}</table></div>
<div class="c w"><b>${sel}: by source</b><table class=n><tr><th>Source<th>Predicted<th>Recorded<th>Difference</tr>${by.map((x) => `<tr><td>${esc(x.name)}<td>${f(x.pred)}<td>${f(x.act)}${dif(x.act, x.pred)}</tr>`).join('') || '<tr><td colspan=4>Nothing for this month</tr>'}</table></div>
<div class="c w"><b>Recent entries</b><table><tr><th>Date<th>Source<th style=text-align:right>Amount<th>Note<th></tr>${all.slice(0, 100).map((r) => `<tr><td class=dt>${r.d}<td>${esc(srcName(r))}<td style=text-align:right>${f(r.amt)}<td>${esc(r.note)}<td style=white-space:nowrap><button class=g onclick="editId=${r.id};lagTouched=true;go('led')">Edit</button> <button class=d onclick="delL(${r.id})">Delete</button></tr>`).join('') || '<tr><td colspan=5>No other earning recorded yet</tr>'}</table></div>
</div></div>`;
}

function chartsOther() {
  const cm = mo(today()), ms = [...Array(12)].map((_, i) => nextM(cm, i - 5)), ser = otherSeries(ms);
  mk('c9', 'bar', { labels: ms, datasets: [
    { label: 'Predicted', data: ser.map((x) => x.pred), backgroundColor: PAL[2], borderRadius: 4 },
    { label: 'Recorded', data: ser.map((x) => x.act), backgroundColor: PAL[0], borderRadius: 4 }] });
}
