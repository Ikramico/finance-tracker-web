'use strict';
/* Investments: what each investor put in, got back and still has to recover. */

function invest() {
  const k = calc(), c = W.cfg;
  const names = [...new Set([...c.investors, ...c.partners.map((p) => p[0])])];
  const S = (fn) => ledSum(fn);
  const tot = sum(Object.values(k.iv), (x) => x.o);
  const rows = names.map((n) => {
    const own = S((r) => r.cat == 'Invest: ' + n), loan = S((r) => r.cat == 'Invest (loan-funded): ' + n);
    const ret = S((r) => r.cat == 'Return: ' + n), prof = S((r) => r.cat == 'Profit share: ' + n);
    const o = Math.max(0, own + loan - ret);
    return { n, own, loan, i: own + loan, ret, prof, o, net: ret + prof - own - loan, sh: tot ? o / tot : 0 };
  });
  const T0 = (key) => sum(rows, (r) => r[key]);
  const months = [...new Set(D.led.filter((r) => /^(Invest|Return|Profit share)/.test(r.cat)).map((r) => mo(r.d)))].sort();
  const mv = (m, pre, n) => S((r) => mo(r.d) == m && (r.cat == pre + n || (pre == 'Invest: ' && r.cat == 'Invest (loan-funded): ' + n)));
  return `<div class="c w"><b>Summary to date</b>
<table><tr><th>${''}<th>${rows.map((r) => esc(r.n)).join('<th>')}<th>Total</tr>
${[['Total invested', 'i'], ['   of which loan-funded', 'loan'], ['Return investment received', 'ret'], ['Still to recover', 'o'], ['Profit share received', 'prof'], ['Net position (returns + profit − invested)', 'net']].map(([l, key]) => `<tr><td>${l}${rows.map((r) => '<td class="' + (r[key] < 0 ? 'neg' : '') + '">' + f(r[key])).join('')}<td>${f(T0(key))}</tr>`).join('')}
<tr><td>Share of the outstanding amount${rows.map((r) => '<td>' + pct(r.sh)).join('')}<td>${tot ? '100.0%' : ''}</tr></table>
<small>The investment-return pool is split by each investor's “still to recover” share.</small></div>
<div class=c><b>Invested vs returned by month</b><div class=ch><canvas id=c7></canvas></div></div>
<div class="c w"><b>Month by month</b><table><tr><th>Month${rows.map((r) => `<th>${esc(r.n)}<br>invested<th>${esc(r.n)}<br>returned<th>${esc(r.n)}<br>profit`).join('')}</tr>
${months.map((m) => `<tr><td>${m}${rows.map((r) => `<td>${f(mv(m, 'Invest: ', r.n))}<td>${f(mv(m, 'Return: ', r.n))}<td>${f(mv(m, 'Profit share: ', r.n))}`).join('')}</tr>`).join('') || '<tr><td>No investment entries yet</tr>'}</table></div>`;
}

function chartsInvest() {
  const months = [...new Set(D.led.filter((r) => /^(Invest|Return)/.test(r.cat)).map((r) => mo(r.d)))].sort();
  const sumM = (m, test) => ledSum((r) => mo(r.d) == m && test(r.cat));
  mk('c7', 'bar', { labels: months, datasets: [
    { label: 'Invested', data: months.map((m) => sumM(m, (x) => /^Invest/.test(x))), backgroundColor: PAL[1], borderRadius: 4 },
    { label: 'Returned', data: months.map((m) => sumM(m, (x) => /^Return/.test(x))), backgroundColor: PAL[0], borderRadius: 4 }] });
}
