'use strict';
/* Earning: money that does not come from the apps (agency, freelance, a job, anything else).
   Entries are ledger rows with category "Other income" and the source name in "party", so they count in cash and the plan.
   The amount you expect from each source every month is kept in the osrc table and is the "predicted" earning. */

let otM = '', editE = null; // month shown in the breakdown, entry being edited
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

// The form used on this page (prefix e), on the dashboard (d) and in the + sheet (q).
function earnForm(p, e) {
  if (p === 'e' && editE && !e) e = D.led.find((r) => r.id == editE);
  const names = [...new Set([...(D.osrc || []).map((s) => s.name), ...otherRows().map(srcName).filter((n) => n !== 'No source')])];
  return `<div class=stack>
<label>Amount<input id=${p}_a type=number step=any inputmode=decimal value="${e ? e.amt : ''}" onkeydown="if(event.key==='Enter')saveEarn('${p}')"></label>
<div><small>Source</small>${names.length ? `<div class=chips>${names.map((n) => `<button type=button class="chip${e && srcName(e) === n ? ' on' : ''}" data-c="${esc(n)}" onclick="pickSrc('${p}',this)">${esc(n)}</button>`).join('')}</div>` : ''}
<input id=${p}_s placeholder="e.g. Agency, Freelance, Job" value="${e && srcName(e) !== 'No source' ? esc(e.party) : ''}" autocomplete=off></div>
<label>Note<input id=${p}_n value="${e ? esc(e.note) : ''}"></label>
<label>Date<input type=date id=${p}_d value="${e ? e.d : today()}"></label></div>
<button onclick="saveEarn('${p}')">${e ? 'Save changes' : 'Add earning'}</button>${e && p === 'e' ? ' <button class=g onclick="editE=null;render()">Cancel</button>' : ''}`;
}
const pickSrc = (p, btn) => {
  $(p + '_s').value = btn.dataset.c;
  btn.parentNode.querySelectorAll('.chip').forEach((b) => b.classList.toggle('on', b === btn));
};

const saveEarn = run(async (p) => {
  const amt = +$(p + '_a').value, d = $(p + '_d').value, id = p === 'e' ? editE : null;
  if (!(amt > 0)) throw new Error('Enter an amount above zero.');
  if (!d) throw new Error('Choose a date.');
  const b = { d, cat: 'Other income', amt, note: $(p + '_n').value, party: $(p + '_s').value.trim() };
  if (id) await api('PUT', `/ws/${W.id}/led/${id}`, b);
  else await api('POST', `/ws/${W.id}/led`, b);
  editE = null;
  await load();
  done(p, id ? 'Changes saved' : 'Earning added');
});
const editEarn = (id) => {
  editE = id;
  render();
  window.scrollTo(0, 0);
};

const saveSrc = run(async () => {
  const name = $('os_n').value.trim();
  if (!name) throw new Error('Enter the source name.');
  await api('POST', `/ws/${W.id}/osrc`, { name, monthly: $('os_m').value, from_m: $('os_f').value, to_m: $('os_t').value });
  await load();
  render();
  toast('Source saved');
});
const delSrc = run(async (id) => {
  if (!confirm('Remove this source? Earning you already recorded from it stays.')) return;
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

// Open the Earning page on a month (from a chart click).
const pickEarnMonth = (p) => {
  otM = p.label;
  if (tab === 'other') render();
  else go('other');
};

function other() {
  const cm = mo(today()), mv = monthView(cm), all = otherRows(), S = D.osrc || [];
  const months = [...new Set([...all.map((r) => mo(r.d)), ...[...Array(12)].map((_, i) => nextM(cm, i))])].sort();
  const ser = otherSeries(months), sel = otM && months.includes(otM) ? otM : cm, by = otherBySource(sel);
  const last3 = sum([1, 2, 3], (i) => sum(otherRows(nextM(cm, -i)), (r) => r.amt)), ytd = sum(all.filter((r) => r.d.slice(0, 4) === cm.slice(0, 4)), (r) => r.amt);
  const dif = (a, p) => `<td class="${a - p < 0 ? 'neg' : ''}">${a - p > 0 ? '+' : a - p < 0 ? '−' : ''}${f(Math.abs(a - p))}`;
  const e = editE && D.led.find((r) => r.id == editE);
  return `<div class=stats>${tile('This month, predicted', mv.predOther, S.length ? 'from your sources' : 'estimate from Settings')}${tile('This month, recorded', mv.actOther, 'so far', mv.predOther > 0 ? mv.actOther / mv.predOther : null)}${tile('Last 3 months', last3, 'recorded')}${tile('This year', ytd, 'recorded')}</div>
<div class=side2><div><div class=c><b>${e ? 'Edit earning' : 'Add earning'}</b>${earnForm('e', e)}</div>
<div class=c><b>Add or change a source</b><p><small>A source is somewhere money comes from every month. Saving a name that exists updates it. The amount counts from “From” to “To”; leave both empty for no limit.</small></p>
<div class=stack><label>Source name<input id=os_n autocomplete=off></label><label>Expected per month<input id=os_m type=number step=any></label><label>From month<input id=os_f type=month></label><label>To month<input id=os_t type=month></label></div>
<button onclick=saveSrc()>Save source</button></div></div>
<div>
<div class=c><div class=hd><b>BDApps earning (your profit)</b><button class=g onclick="goBd('over')">Open BDApps</button></div><div class=g2><div><small>Predicted</small><div class=n>${bdt(mv.predApps)}</div></div><div><small>Received</small><div class=n>${bdt(mv.actApps)}</div></div></div></div>
<div class=c><b>Predicted and recorded by month</b><div class=ch><canvas id=c9></canvas></div><small>Tap a month to see its sources below.</small></div>
<div class="c w"><b>${mlabel(sel)}: by source</b><table class=n><tr><th>Source<th>Predicted<th>Recorded<th>Difference</tr>${by.map((x) => `<tr><td>${esc(x.name)}<td>${f(x.pred)}<td>${f(x.act)}${dif(x.act, x.pred)}</tr>`).join('') || '<tr><td colspan=4>Nothing for this month</tr>'}</table></div>
<div class="c w"><b>Sources</b>${S.length ? S.map((s) => `<div class=lr><div class=lt><b>${esc(s.name)}</b><small>${f(s.monthly)} a month${s.from_m ? ' from ' + s.from_m : ''}${s.to_m ? ' to ' + s.to_m : ''}</small></div><span></span><div style=white-space:nowrap><button class=g onclick="fillSrc(${s.id})">Edit</button> <button class=d onclick="delSrc(${s.id})">Remove</button></div></div>`).join('') : '<p>No sources yet. Add the ones you expect money from every month. Until then the Settings share is used as an estimate.</p>'}</div>
<div class="c w"><b>Recent earning</b>${all.slice(0, 100).map((r) => `<div class=lr><div class=lt><b><span class=pill>${esc(srcName(r))}</span>${esc(r.note)}</b><small>${r.d}</small></div><div class=la>${f(r.amt)}</div><div style=white-space:nowrap><button class=g onclick="editEarn(${r.id})">Edit</button> <button class=d onclick="delL(${r.id})">Delete</button></div></div>`).join('') || '<p>No earning recorded yet.</p>'}</div>
</div></div>`;
}

function chartsOther() {
  const cm = mo(today()), ms = [...Array(12)].map((_, i) => nextM(cm, i - 5)), ser = otherSeries(ms);
  mk('c9', 'bar', { labels: ms, datasets: [
    { label: 'Predicted', data: ser.map((x) => x.pred), backgroundColor: PAL[2], borderRadius: 4 },
    { label: 'Recorded', data: ser.map((x) => x.act), backgroundColor: PAL[0], borderRadius: 4 }] }, {}, pickEarnMonth);
}
