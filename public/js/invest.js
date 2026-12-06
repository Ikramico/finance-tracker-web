let ivG = '', ivMe = false, ivLast = null; // '' = all groups; ivMe = only your own share

// Month by month from the first investment ("month 1"): what went in, what came back, profit, and what is still to recover.
// Months up to your last recorded return, profit or earning use what you recorded. Later months are predicted:
// the app forecasts the revenue, your platform share of it is the earning, the investors' pool takes its share of the earning
// until the money invested is paid back, and everything after that is profit.
function ivModel(groups, me) {
  const k = calc(), cm = mo(today()), you = W.cfg.me, per = [];
  for (const g of groups) {
    const t = k.G[g], gc = t.gc, mine = (cat) => !me || cat.endsWith(': ' + you);
    const L = (re, m) => ledSum((r) => grpOf(r) === g && re.test(r.cat) && mine(r.cat) && mo(r.d) === m);
    const entries = D.led.filter((r) => grpOf(r) === g && /^(Invest|Return|Profit share|Earning \(received\))/.test(r.cat));
    const lastAct = entries.filter((r) => /^(Return|Profit share|Earning \(received\))/.test(r.cat)).map((r) => mo(r.d)).sort().pop() || '';
    const invMonths = entries.filter((r) => /^Invest/.test(r.cat)).map((r) => mo(r.d)).sort();
    const first = invMonths[0] || (t.rows[0] && t.rows[0].m);
    if (!first) continue;
    const revEnd = t.rows.filter((r) => r.earn > 0 || r.gross > 0).map((r) => r.m).sort().pop() || first;
    const end = [revEnd, lastAct, invMonths[invMonths.length - 1]].filter(Boolean).sort().pop();
    const pp = sum(gc.partners.length ? gc.partners : [[you, 100]], (p) => +p[1] || 0) || 1, mp = (gc.partners.length ? gc.partners : [[you, 100]]).find((p) => p[0] === you);
    const myFrac = t.tot && t.iv[you] ? t.iv[you].o / t.tot : 0, myProfit = mp ? (+mp[1] || 0) / pp : 0;
    let out = 0, cI = 0, cR = 0, cP = 0, synced = false;
    const rows = [];
    for (let m = first, n = 1; m <= end; m = nextM(m, 1), n++) {
      const row = t.rows.find((x) => x.m === m) || { gross: 0, earn: 0 }, actual = !!lastAct && m <= lastAct;
      const inv = L(/^Invest/, m);
      let ret, prof;
      if (actual) {
        ret = L(/^Return/, m);
        prof = L(/^Profit share/, m);
        out = Math.max(0, out + (me ? inv : ledSum((r) => grpOf(r) === g && /^Invest/.test(r.cat) && mo(r.d) === m)) - (me ? ret : ledSum((r) => grpOf(r) === g && /^Return/.test(r.cat) && mo(r.d) === m)));
      } else {
        if (!synced) {
          out = me ? Math.max(0, cI - cR) : t.tot; // start the prediction from today's "still to recover"
          synced = true;
        }
        const grpOut = me ? (myFrac ? out / myFrac : 0) : out; // whole-group money still to recover
        const poolOn = gc.investors.length > 0 && grpOut > 0 ? +gc.pool || 0 : 0, pool = Math.min(grpOut + (me ? 0 : inv), row.earn * poolOn), profit = row.earn - pool;
        ret = me ? pool * myFrac : pool;
        prof = me ? profit * myProfit : profit;
        out = Math.max(0, out + inv - ret);
      }
      cI += inv;
      cR += ret;
      cP += prof;
      rows.push({ n, m, gross: row.gross, earn: me ? (row.pm || 0) + (row.fm || 0) || (actual ? ret + prof : 0) : row.earn || (actual ? ret + prof : 0), inv, ret, prof, out, cI, cR, cP, net: cR + cP - cI, actual });
    }
    per.push(rows);
  }
  if (!per.length) return null;
  // add the groups up, month by month
  const ms = [...new Set(per.flat().map((r) => r.m))].sort();
  const rows = ms.map((m, i) => {
    const rs = per.map((p) => p.find((x) => x.m === m)).filter(Boolean), s = (key) => sum(rs, (x) => x[key]);
    // groups that ended earlier keep their last position
    const done = per.map((p) => (p.find((x) => x.m === m) ? null : p[p.length - 1])).filter((x) => x && x.m < m);
    const sd = (key) => sum(done, (x) => x[key]);
    return { n: i + 1, m, gross: s('gross'), earn: s('earn'), inv: s('inv'), ret: s('ret'), prof: s('prof'), out: s('out') + sd('out'), cI: s('cI') + sd('cI'), cR: s('cR') + sd('cR'), cP: s('cP') + sd('cP'), net: s('net') + sd('net'), actual: rs.every((x) => x.actual) };
  });
  const act = rows.filter((r) => r.actual), pred = rows.filter((r) => !r.actual), lastA = act[act.length - 1];
  const hadInv = rows.find((r) => r.cI > 0), repaid = hadInv && rows.find((r) => r.cI > 0 && r.out <= 0.5 && r.m >= hadInv.m), breakEven = rows.find((r) => r.cI > 0 && r.net >= 0);
  return { rows, sum: { inv: lastA ? lastA.cI : 0, ret: lastA ? lastA.cR : 0, prof: lastA ? lastA.cP : 0, out: lastA ? lastA.out : rows.length ? rows[0].out : 0, next3: sum(pred.slice(0, 3), (r) => r.ret + r.prof), next3n: Math.min(3, pred.length), repaid, breakEven, lastA } };
}

function ivTimeline() {
  const gn = groupNames(), groups = ivG && gn.includes(ivG) ? [ivG] : gn, M = ivModel(groups, ivMe), cm = mo(today());
  ivLast = M;
  const pills = `<div class=pills>${['', ...gn].map((g) => `<button class="${(ivG || '') === g ? 'on' : ''}" onclick="ivG='${g.replace(/'/g, "\\'")}';render()">${g ? esc(g) : 'All groups'}</button>`).join('')}<span class=seg style=margin-left:auto><button class="${ivMe ? '' : 'on'}" onclick="ivMe=false;render()">Whole group</button><button class="${ivMe ? 'on' : ''}" onclick="ivMe=true;render()">My share</button></span></div>`;
  if (!M) return `${pills}<div class=c><b>Investment timeline</b><p>No investment recorded yet. Record money in on the Earning tab, then each month's return and profit appears here with the months after it predicted.</p></div>`;
  const s = M.sum, ml = (r) => (r ? `${mlabel(r.m)}${r.actual ? '' : ' (predicted)'}` : 'not within the forecast'), cls = (r) => (r.actual ? '' : ' class=pred');
  return `${pills}
<div class=stats>${tile('Invested so far', s.inv, 'month 1 to now')}${tile('Returned so far', s.ret, s.inv ? pct(s.ret / s.inv) + ' of what you put in' : '', s.inv ? s.ret / s.inv : null)}${tile('Profit so far', s.prof, 'after the returns')}${tile('Still to recover', s.out, 'investment return still due')}${tile('Next ' + (s.next3n || 3) + ' months', s.next3, 'predicted return + profit')}</div>
<div class=stats><div><small>Investment paid back</small><div class=n style=font-size:19px>${ml(s.repaid)}</div><small>when the returns add up to what was invested</small></div><div><small>Break-even with profit</small><div class=n style=font-size:19px>${ml(s.breakEven)}</div><small>returns + profit − invested reaches 0</small></div></div>
<div class=cols><div class=c><b>Return and profit by month</b><div class=ch><canvas id=c8></canvas></div></div><div class=c><b>Invested vs what came back</b><div class=ch><canvas id=c9></canvas></div></div></div>
<div class="c w"><b>Month by month, from the first investment</b> <small>${ivMe ? 'Your share only' : 'Whole group'}. <span style="color:var(--a);font-style:italic">Amber italics</span> are predicted: revenue from the forecast, your platform share of it as the earning, the investors' pool until the money is paid back, then all profit.</small>
<table class=n><tr><th>Month<th>Date<th>App revenue<th>Earning<th>Invested<th>Returned<th>Profit<th>Still to recover<th>Net position</tr>
${M.rows.map((r) => `<tr${cls(r)}><td>${r.n}<td>${r.m}${r.m === cm ? ' <span class=tag>now</span>' : ''}<td>${f(r.gross)}<td>${f(r.earn)}<td>${f(r.inv)}<td>${f(r.ret)}<td>${f(r.prof)}<td>${f(r.out)}<td class="${r.net < 0 ? 'neg' : ''}">${f(r.net)}</tr>`).join('')}</table>
<small>Net position = everything returned and paid as profit so far − everything invested. The prediction follows the forecast model, which tunes itself as you record more days (see BDApps › Forecast).</small></div>`;
}

function invest() {
  const k = calc(), gn = groupNames();
  const S = (g, fn) => ledSum((r) => grpOf(r) === g && fn(r));
  const section = (g) => {
    const t = k.G[g], names = t.people;
    const rows = names.map((n) => {
      const own = S(g, (r) => r.cat == 'Invest: ' + n), loan = S(g, (r) => r.cat == 'Invest (loan-funded): ' + n);
      const ret = S(g, (r) => r.cat == 'Return: ' + n), prof = S(g, (r) => r.cat == 'Profit share: ' + n);
      const o = Math.max(0, own + loan - ret);
      return { n, i: own + loan, loan, ret, prof, o, net: ret + prof - own - loan, sh: t.tot ? o / t.tot : 0 };
    });
    const T0 = (key) => sum(rows, (r) => r[key]);
    const months = [...new Set(D.led.filter((r) => grpOf(r) == g && /^(Invest|Return|Profit share)/.test(r.cat)).map((r) => mo(r.d)))].sort();
    const mv = (m, pre, n) => S(g, (r) => mo(r.d) == m && (r.cat == pre + n || (pre == 'Invest: ' && r.cat == 'Invest (loan-funded): ' + n)));
    return `<div class="c w"><b>${esc(g)}</b> <small>${t.apps.map(esc).join(', ') || 'no apps'}</small>
<table class=n><tr><th>${''}<th>${rows.map((r) => esc(r.n)).join('<th>')}<th>Total</tr>
${[['Total invested', 'i'], ['   of which loan-funded', 'loan'], ['Return investment received', 'ret'], ['Still to recover', 'o'], ['Profit share received', 'prof'], ['Net position (returns + profit − invested)', 'net']].map(([l, key]) => `<tr><td>${l}${rows.map((r) => '<td class="' + (r[key] < 0 ? 'neg' : '') + '">' + f(r[key])).join('')}<td>${f(T0(key))}</tr>`).join('')}
<tr><td>Share of the outstanding amount${rows.map((r) => '<td>' + pct(r.sh)).join('')}<td>${t.tot ? '100.0%' : ''}</tr></table>
<details><summary>Month by month</summary><table class=n><tr><th>Month${rows.map((r) => `<th>${esc(r.n)}<br>invested<th>${esc(r.n)}<br>returned<th>${esc(r.n)}<br>profit`).join('')}</tr>
${months.map((m) => `<tr><td>${m}${rows.map((r) => `<td>${f(mv(m, 'Invest: ', r.n))}<td>${f(mv(m, 'Return: ', r.n))}<td>${f(mv(m, 'Profit share: ', r.n))}`).join('')}</tr>`).join('') || '<tr><td>No investment entries yet</tr>'}</table></details></div>`;
  };
  return `${ivTimeline()}<h2 style=margin-top:22px>By investor</h2>${gn.map(section).join('')}<small>The investment-return pool is split by each investor's “still to recover” share, separately for each group.</small>`;
}

function chartsInvest() {
  const M = ivLast;
  if (!M) return;
  const rs = M.rows, lab = rs.map((r) => r.m), pr = (r) => !r.actual, pick = (fn, want) => rs.map((r) => (pr(r) === want ? fn(r) : null));
  mk('c8', 'bar', { labels: lab, datasets: [
    { label: 'Returned', data: pick((r) => r.ret, false), backgroundColor: PAL[0] },
    { label: 'Profit', data: pick((r) => r.prof, false), backgroundColor: PAL[9] },
    { label: 'Returned (predicted)', data: pick((r) => r.ret, true), backgroundColor: PAL[2] },
    { label: 'Profit (predicted)', data: pick((r) => r.prof, true), backgroundColor: PAL[11] }] }, { scales: { x: { stacked: true }, y: { stacked: true } } });
  const dash = (c) => (pr(rs[c.p1DataIndex]) ? [6, 5] : undefined);
  mk('c9', 'line', { labels: lab, datasets: [
    { label: 'Invested (total)', data: rs.map((r) => r.cI), borderColor: PAL[1], pointRadius: 2, segment: { borderDash: dash } },
    { label: 'Returned + profit (total)', data: rs.map((r) => r.cR + r.cP), borderColor: PAL[0], pointRadius: 2, segment: { borderDash: dash } }] });
}
