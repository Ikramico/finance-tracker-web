'use strict';
/* Apps tab: add apps, and set the people, percentages and investment behind each group of apps. */

function apps() {
  const c = W.cfg, gn = groupNames(), k = calc();
  const pctOf = (g, who) => {
    const p = c.groups[g].partners.find((x) => x[0] === who);
    return p ? p[1] : '';
  };
  const others = (g) => c.groups[g].partners.filter((p) => p[0] !== c.me).map((p) => esc(p[0]) + ' ' + p[1] + '%').join(', ');
  const I = (id, label, v, type = 'text', ph = '') => `<label>${label}<input id=${id} type=${type} ${type === 'number' ? 'step=any' : ''} placeholder="${ph}" value="${esc(v)}"></label>`;
  return `<div class=side2><div class=c><b>Add an app</b>
<div class=stack>${I('an', 'App name', '')}
<label>People behind it<select id=ag onchange=appFormMode()><option value=__new>New people for this app</option>${gn.map((g) => `<option value="${esc(g)}">Same as ${esc(g)}</option>`).join('')}</select></label></div>
<div id=anew><div class=stack>${I('am1', 'My profit %', '', 'number', 'e.g. 50')}${I('ao2', "Other person's profit %", '', 'number', 'Blank = the rest')}${I('ao1', 'Other person name', '', 'text', 'Partner')}</div>
<details><summary>Investment, platform share and payout (all optional)</summary><div class=stack>
${I('am', 'My investment', '', 'number')}${I('at', "Other person's investment", '', 'number')}${I('ad', 'Investment date', today(), 'date')}
${I('asr', 'Platform share of app revenue, %', '', 'number', '37.85')}${I('alg', 'Payout lag, months', '', 'number', '1')}${I('apl', 'Investment-return pool, % of earning', '', 'number', '70 if there is an investment')}</div></details></div><br>
<button onclick=addApp()>Add app</button><p><small>Only the app name and your profit percentage are needed. Everything else can be filled in later.</small></p></div>
<div><div class="c w"><b>Your apps</b>
<table><tr><th>App<th>Group<th>My %<th>Others<th></tr>${c.apps.map((a, i) => {
    const g = c.appGroup[a];
    return `<tr><td>${esc(a)}<td><select onchange="setAppGroup(${i},this.value)">${gn.map((x) => `<option${x == g ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select><td>${pctOf(g, c.me)}<td>${others(g)}<td style=text-align:right><button class=d onclick="delApp(${i})">Remove</button></tr>`;
  }).join('') || '<tr><td colspan=5>No apps yet. Add one on the left.</tr>'}</table>
<small>Apps in the same group share the same people and percentages. Removing an app keeps its history.</small></div>
${gn.map((g, i) => groupCard(g, i, k)).join('')}</div></div>`;
}

function groupCard(g, i, k) {
  const gc = W.cfg.groups[g], list = W.cfg.apps.filter((a) => W.cfg.appGroup[a] === g), t = k.G[g];
  const I = (id, label, v, type = 'number') => `<label>${label}<input id=${id}${i} type=${type} step=any value="${esc(v)}"></label>`;
  return `<div class=c><div class=hd><b>People and percentages: ${esc(g)}</b><small>${list.map(esc).join(', ') || 'no apps'}</small></div>
<div class=form>${I('gs', 'Platform share of app revenue, %', +(gc.share * 100).toFixed(4))}${I('gl', 'Payout lag, months', gc.lag)}${I('gp', 'Investment-return pool, % of earning', +(gc.pool * 100).toFixed(4))}
${I('gi', 'Investors (comma separated)', gc.investors.join(', '), 'text')}${I('gr', 'Profit partners, name:percent', gc.partners.map((p) => p.join(':')).join(', '), 'text')}</div>
<small>Still to recover: ${f(t.tot)}. The pool pays investors back first, in proportion to what each still has to recover; the rest is split by the profit percentages.</small><br>
<button onclick="saveGroup(${i})">Save</button> ${list.length ? '' : `<button class=g onclick="delGroup(${i})">Delete group</button>`}</div>`;
}

const appFormMode = () => {
  $('anew').style.display = $('ag').value === '__new' ? '' : 'none';
};

const setAppGroup = run(async (i, g) => {
  const a = W.cfg.apps[i];
  await saveCfg({ appGroup: { ...W.cfg.appGroup, [a]: g } });
  render();
});
const delApp = run(async (i) => {
  const a = W.cfg.apps[i];
  if (!confirm(`Remove "${a}" from the app list? Its daily history stays in the database.`)) return;
  const appGroup = { ...W.cfg.appGroup };
  delete appGroup[a];
  await saveCfg({ apps: W.cfg.apps.filter((_, j) => j != i), appGroup });
  render();
});

const addApp = run(async () => {
  const c = W.cfg, name = $('an').value.trim(), sel = $('ag').value;
  if (!name) throw new Error('Enter the app name.');
  if (c.apps.some((a) => a.toLowerCase() === name.toLowerCase())) throw new Error('That app already exists.');
  const groups = { ...c.groups }, posts = [];
  let gname = sel;
  if (sel === '__new') {
    const mine = parseFloat($('am1').value);
    if (!Number.isFinite(mine)) throw new Error('Enter your profit percentage.');
    const o2 = parseFloat($('ao2').value), other = $('ao1').value.trim() || 'Partner';
    const oth = Number.isFinite(o2) ? o2 : Math.max(0, 100 - mine);
    const myInv = +$('am').value || 0, otInv = +$('at').value || 0;
    const sr = parseFloat($('asr').value), lg = parseFloat($('alg').value), pl = parseFloat($('apl').value);
    const investors = [];
    if (myInv > 0) investors.push(c.me);
    if (otInv > 0) investors.push(other);
    gname = name;
    for (let n = 2; groups[gname]; n++) gname = name + ' ' + n;
    groups[gname] = {
      share: Number.isFinite(sr) ? sr / 100 : GDEF.share, lag: Number.isFinite(lg) ? lg : GDEF.lag,
      pool: Number.isFinite(pl) ? pl / 100 : investors.length ? 0.7 : 0,
      investors, partners: oth > 0 ? [[c.me, mine], [other, oth]] : [[c.me, mine]],
    };
    const d = $('ad').value || today();
    if (myInv > 0) posts.push({ d, cat: 'Invest: ' + c.me, amt: myInv, note: 'Initial investment: ' + name, grp: gname });
    if (otInv > 0) posts.push({ d, cat: 'Invest: ' + other, amt: otInv, note: 'Initial investment: ' + name, grp: gname });
  }
  await saveCfg({ apps: [...c.apps, name], groups, appGroup: { ...c.appGroup, [name]: gname } });
  for (const p of posts) await api('POST', `/ws/${W.id}/led`, p);
  await load();
  render();
});

const saveGroup = run(async (i) => {
  const g = groupNames()[i], v = (id) => $(id + i).value, L = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);
  const groups = { ...W.cfg.groups, [g]: {
    share: (+v('gs') || 0) / 100, lag: +v('gl') || 0, pool: (+v('gp') || 0) / 100, investors: L(v('gi')),
    partners: L(v('gr')).map((x) => { const [a, p] = x.split(':'); return [a.trim(), +p || 0]; }),
  } };
  await saveCfg({ groups });
  render();
});
const delGroup = run(async (i) => {
  const g = groupNames()[i];
  if (groupNames().length < 2) throw new Error('Keep at least one group.');
  if (!confirm(`Delete the group "${g}"? Ledger entries tagged with it will count under the first group.`)) return;
  const groups = { ...W.cfg.groups };
  delete groups[g];
  await saveCfg({ groups });
  render();
});
