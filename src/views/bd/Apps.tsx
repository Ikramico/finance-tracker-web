import { useState } from 'react';
import type { Calc } from '../../lib/calc';
import { bind } from '../../lib/form';
import { W, groupNames } from '../../lib/state';
import { api, run, load, saveCfg, saveGroupCfg, wsOfGroup, toast } from '../../lib/actions';
import SharePanel from './Share';
import { f, today, GDEF } from '../../lib/core';
import { calc, groupInvestors } from '../../lib/calc';

// Apps tab: add apps, and set the people, percentages and investment behind each group of apps.
const L = (s: string): string[] => s.split(',').map((x) => x.trim()).filter(Boolean);
const parsePartners = (s: string): Array<[string, number]> => L(s).map((x): [string, number] => { const [a, p] = x.split(':'); return [a.trim(), +p || 0]; });

const FRESH = { an: '', ag: '__new', am1: '', ao2: '', ao1: '', am: '', at: '', ad: today(), asr: '', alg: '', apl: '' };

const addApp = (s: typeof FRESH) => run(async () => {
  const c = W.cfg, name = s.an.trim(), sel = s.ag;
  if (!name) throw new Error('Enter the app name.');
  if (c.apps.some((a) => a.toLowerCase() === name.toLowerCase())) throw new Error('That app already exists.');
  const groups = { ...c.groups }, posts = [];
  let gname = sel;
  if (sel === '__new') {
    const mine = parseFloat(s.am1);
    if (!Number.isFinite(mine)) throw new Error('Enter your profit percentage.');
    const o2 = parseFloat(s.ao2), other = s.ao1.trim() || 'Partner';
    const oth = Number.isFinite(o2) ? o2 : Math.max(0, 100 - mine);
    const myInv = +s.am || 0, otInv = +s.at || 0;
    const sr = parseFloat(s.asr), lg = parseFloat(s.alg), pl = parseFloat(s.apl);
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
    const d = s.ad || today();
    if (myInv > 0) posts.push({ d, cat: 'Invest: ' + c.me, amt: myInv, note: 'Initial investment: ' + name, grp: gname });
    if (otInv > 0) posts.push({ d, cat: 'Invest: ' + other, amt: otInv, note: 'Initial investment: ' + name, grp: gname });
  }
  if (sel !== '__new' && c.groups[sel].shared) {
    await saveGroupCfg(sel, (g) => { g.apps.push(name); g.appGroup[name] = sel; });
    return;
  }
  await saveCfg({ apps: [...c.apps, name], groups, appGroup: { ...c.appGroup, [name]: gname } });
  for (const p of posts) await api('POST', `/ws/${W.id}/led`, p);
  await load();
});

function AddAppCard() {
  const gn = groupNames(), [s, setS] = useState(FRESH);
  const u = bind(setS);
  const I = (k: keyof typeof s, label: string, type = 'text', ph = '') => <label>{label}<input type={type} step={type === 'number' ? 'any' : undefined} placeholder={ph} value={s[k]} onChange={u(k)} /></label>;
  return (
    <div className="c"><b>Add an app</b>
      <div className="stack">
        {I('an', 'App name')}
        <label>People behind it
          <select value={s.ag} onChange={u('ag')}>
            <option value="__new">New people for this app</option>
            {gn.map((g) => <option key={g} value={g}>Same as {g}</option>)}
          </select>
        </label>
      </div>
      <div style={{ display: s.ag === '__new' ? '' : 'none' }}>
        <div className="stack">
          {I('am1', 'My profit %', 'number', 'e.g. 50')}
          {I('ao2', "Other person's profit %", 'number', 'Blank = the rest')}
          {I('ao1', 'Other person name', 'text', 'Partner')}
        </div>
        <details><summary>Investment, platform share and payout (all optional)</summary>
          <div className="stack">
            {I('am', 'My investment', 'number')}
            {I('at', "Other person's investment", 'number')}
            {I('ad', 'Investment date', 'date')}
            {I('asr', 'Platform share of app revenue, %', 'number', '37.85')}
            {I('alg', 'Payout lag, months', 'number', '1')}
            {I('apl', 'Investment-return pool, % of earning', 'number', '70 if there is an investment')}
          </div>
        </details>
      </div>
      <br />
      <button onClick={async () => { if (await addApp(s)()) setS(FRESH); }}>Add app</button>
      <p><small>Only the app name and your profit percentage are needed. Everything else can be filled in later.</small></p>
    </div>
  );
}

const setAppGroup = (a: string, g: string) => run(async () => {
  if (W.cfg.groups[g].shared) throw new Error('To put an app in a shared group, add it from that group.');
  await saveCfg({ appGroup: { ...W.cfg.appGroup, [a]: g } });
})();
const delApp = (i: number) => run(async () => {
  const a = W.cfg.apps[i];
  if (!confirm(`Remove "${a}" from the app list? Its daily history stays in the database.`)) return;
  const gname = W.cfg.appGroup[a];
  if (W.cfg.groups[gname] && W.cfg.groups[gname].shared) {
    await saveGroupCfg(gname, (g) => { g.apps = (g.apps as string[]).filter((x) => x !== a); delete g.appGroup[a]; });
    return;
  }
  const appGroup = { ...W.cfg.appGroup };
  delete appGroup[a];
  await saveCfg({ apps: W.cfg.apps.filter((_, j) => j !== i), appGroup });
})();

function GroupsCard() {
  const [s, setS] = useState({ n: '', s: '', l: '', p: '', i: '', r: '' });
  const u = bind(setS);
  const I = (k: keyof typeof s, label: string, type = 'text', ph = '') => <label>{label}<input type={type} step={type === 'number' ? 'any' : undefined} placeholder={ph} value={s[k]} onChange={u(k)} /></label>;
  const add = run(async () => {
    const name = s.n.trim();
    if (!name) throw new Error('Give the group a name.');
    if (W.cfg.groups[name]) throw new Error('A group with that name already exists.');
    const sr = parseFloat(s.s), lg = parseFloat(s.l), pl = parseFloat(s.p);
    const investors = L(s.i), partners = parsePartners(s.r);
    if (!partners.length) partners.push([W.cfg.me, 100]);
    await saveCfg({ groups: { ...W.cfg.groups, [name]: {
      share: Number.isFinite(sr) ? sr / 100 : GDEF.share, lag: Number.isFinite(lg) ? lg : GDEF.lag,
      pool: Number.isFinite(pl) ? pl / 100 : investors.length ? 0.7 : 0, investors, partners } } });
    setS({ n: '', s: '', l: '', p: '', i: '', r: '' });
    toast('Group added');
  });
  return (
    <div className="c">
      <div className="hd"><b>Groups</b></div>
      <p><small>A group is the people and percentages behind one or more apps (for example BDApps, or Main). Add a group here, then pick it when you add an app. You can rename a group on its card below.</small></p>
      <div className="form">
        {I('n', 'Group name', 'text', 'e.g. BDApps')}
        {I('s', 'Platform share of app revenue, %', 'number', '37.85')}
        {I('l', 'Payout lag, months', 'number', '1')}
        {I('p', 'Investment-return pool, % of earning', 'number', '70 if there are investors')}
        {I('i', 'Investors (comma separated)', 'text', 'A, Other investor')}
        {I('r', 'Profit partners, name:percent', 'text', 'A:50, Other investor:50')}
      </div>
      <button onClick={add}>Add group</button>
    </div>
  );
}

function GroupCard({ g, k }: { g: string; k: Calc }) {
  const gc = W.cfg.groups[g]!, list = W.cfg.apps.filter((a) => W.cfg.appGroup[a] === g), t = k.G[g]!;
  const invNames = groupInvestors(g), allNames = [...new Set([...invNames, ...gc.partners.map((p) => p[0])])];
  const [s, setS] = useState({ gn: g, gs: +(gc.share * 100).toFixed(4), gl: gc.lag, gp: +(gc.pool * 100).toFixed(4) });
  interface Person { orig: string; name: string; inv: boolean; pct: number | string }
  const [ppl, setPpl] = useState<Person[]>(allNames.map((n) => ({ orig: n, name: n, inv: invNames.includes(n), pct: (gc.partners.find((p) => p[0] === n) || [n, 0])[1] })));
  const setP = (i: number, k: keyof Person, v: string | number | boolean): void => setPpl((all) => all.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const pctSum = ppl.reduce((t, x) => t + (+x.pct || 0), 0);
  const u = bind(setS);
  const I = (key: keyof typeof s, label: string, type = 'number') => <label>{label}<input type={type} step={type === 'number' ? 'any' : undefined} value={s[key]} onChange={u(key)} /></label>;
  const save = run(async () => {
    const name = s.gn.trim() || g;
    if (name !== g && W.cfg.groups[name]) throw new Error('A group with that name already exists.');
    // People whose name was changed: their money entries move to the new name too, so nothing is lost.
    const people = ppl.filter((x) => x.name.trim());
    const renamed = people.filter((x) => x.orig && x.orig !== x.name.trim());
    for (const x of renamed) {
      if (x.orig === W.cfg.me) throw new Error('Your own name is not changed here. Add a new person instead, or keep this one.');
      if (people.some((y) => y !== x && y.name.trim() === x.name.trim())) throw new Error(`There are two people called "${x.name.trim()}".`);
    }
    for (const x of renamed) {
      await api('POST', `/ws/${wsOfGroup(g)}/person-rename`, { from: x.orig, to: x.name.trim(), grp: gc.shared ? '' : g, first: groupNames()[0] === g });
    }
    const val = { share: (+s.gs || 0) / 100, lag: +s.gl || 0, pool: (+s.gp || 0) / 100, investors: ppl.filter((x) => x.inv && x.name.trim()).map((x) => x.name.trim()), partners: ppl.filter((x) => x.name.trim() && +x.pct > 0).map((x) => [x.name.trim(), +x.pct]) };
    if (gc.shared) {
      // The group keeps names as its owner wrote them: your own name goes back to the name you have in the group.
      const back = (n: string): string => (n === W.cfg.me ? gc.who ?? n : n);
      await saveGroupCfg(g, (x) => { x.groups[g] = { ...x.groups[g], ...val, investors: val.investors.map(back), partners: val.partners.map((p) => [back(String(p[0])), p[1]]) }; });
      setPpl((all) => all.map((x) => ({ ...x, orig: x.name.trim() })));
      toast('Saved');
      return;
    }
    // Keep the order of the groups; the first one is the default.
    const groups = Object.fromEntries(Object.entries(W.cfg.groups).map(([key, x]) => (key === g ? [name, val] : [key, x])));
    const appGroup = Object.fromEntries(Object.entries(W.cfg.appGroup).map(([a, x]) => [a, x === g ? name : x]));
    if (name !== g) await api('POST', `/ws/${W.id}/group-rename`, { from: g, to: name }); // money entries follow the new name
    await saveCfg({ groups, appGroup });
    if (name !== g || renamed.length) await load();
    setPpl((all) => all.map((x) => ({ ...x, orig: x.name.trim() })));
    toast('Saved');
  });
  const del = run(async () => {
    if (groupNames().length < 2) throw new Error('Keep at least one group.');
    if (!confirm(`Delete the group "${g}"? Ledger entries tagged with it will count under the first group.`)) return;
    const groups = { ...W.cfg.groups };
    delete groups[g];
    await saveCfg({ groups });
  });
  return (
    <div className="c">
      <div className="hd"><b>People and percentages: {g}</b><small>{list.join(', ') || 'no apps'}</small></div>
      <div className="form">
        {gc.shared ? null : I('gn', 'Group name', 'text')}
        {I('gs', 'Platform share of app revenue, %')}
        {I('gl', 'Payout lag, months')}
        {I('gp', 'Investment-return pool, % of earning')}
      </div>
      <b style={{ fontSize: 13 }}>People and percentages</b> <small>Type a new name (for example Mahir Vai in place of Other investor) and press Save. Their past entries are renamed with them.</small>
      <table><tbody>
        <tr><th>Name</th><th>Invests money</th><th>Profit share, %</th><th></th></tr>
        {ppl.map((x, i) => (
          <tr key={i}>
            <td><input value={x.name} onChange={(e) => setP(i, 'name', e.target.value)} /></td>
            <td><input type="checkbox" checked={x.inv} onChange={(e) => setP(i, 'inv', e.target.checked)} /></td>
            <td><input type="number" step="any" style={{ width: 90 }} value={x.pct} onChange={(e) => setP(i, 'pct', e.target.value)} /></td>
            <td><button className="g" onClick={() => setPpl((all) => all.filter((_, j) => j !== i))}>×</button></td>
          </tr>
        ))}
        <tr><td colSpan={4}><button className="g" onClick={() => setPpl((all) => [...all, { orig: '', name: '', inv: true, pct: 0 }])}>Add a person</button> <small>Profit shares add up to {+pctSum.toFixed(2)}%{Math.abs(pctSum - 100) > 0.01 && pctSum > 0 ? ' (they are scaled to 100%)' : ''}.</small></td></tr>
      </tbody></table>
      <small>Still to recover: {f(t.tot)}. The pool pays investors back first, in proportion to what each still has to recover; the rest is split by the profit percentages.</small><br />
      {gc.shared && !gc.owner ? <small>Only the owner can change these numbers.</small> : <><button onClick={save}>Save</button> {list.length || gc.shared ? null : <button className="g" onClick={del}>Delete group</button>}</>}
      <SharePanel g={g} />
    </div>
  );
}

export default function Apps() {
  const c = W.cfg, gn = groupNames(), k = calc();
  const pctOf = (g: string, who: string): number | string => { const p = c.groups[g]!.partners.find((x) => x[0] === who); return p ? p[1] : ''; };
  const others = (g: string): string => c.groups[g]!.partners.filter((p) => p[0] !== c.me).map((p) => p[0] + ' ' + p[1] + '%').join(', ');
  return (
    <div className="side2">
      <AddAppCard />
      <div>
        <div className="c w"><b>Your apps</b>
          <table><tbody>
            <tr><th>App</th><th>Group</th><th>My %</th><th>Others</th><th></th></tr>
            {c.apps.length ? c.apps.map((a, i) => {
              const g = c.appGroup[a];
              return (
                <tr key={a}>
                  <td>{a}</td>
                  <td>{c.groups[g].shared ? <>{g} <span className="tag">shared</span></> : <select value={g} onChange={(e) => setAppGroup(a, e.target.value)}>{gn.map((x) => <option key={x}>{x}</option>)}</select>}</td>
                  <td>{pctOf(g, c.me)}</td><td>{others(g)}</td>
                  <td style={{ textAlign: 'right' }}>{c.groups[g].shared && !c.groups[g].owner ? null : <button className="d" onClick={() => delApp(i)}>Remove</button>}</td>
                </tr>
              );
            }) : <tr><td colSpan={5}>No apps yet. Add one on the left.</td></tr>}
          </tbody></table>
          <small>Apps in the same group share the same people and percentages. Removing an app keeps its history.</small>
        </div>
        <GroupsCard />
        {gn.map((g) => <GroupCard key={g} g={g} k={k} />)}
      </div>
    </div>
  );
}
