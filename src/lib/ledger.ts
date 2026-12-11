// Pure helpers that read the ledger: expense, earning, loan and BDApps rows.
import { D, W, grpOf, groupNames } from './state';
import { sum, mo, nextM } from './core';
import { horizonEnd } from './plan';
import type { LedRow, Osrc } from './types';
import { groupInvestors, EXP, ecats, CAT_RULES, catFromNote, LIVING, calc, ledSum, otherPred, isIn, isOut } from './calc';

const expRows = (m?: string): LedRow[] => D.led.filter((r) => r.cat.startsWith(EXP) && (!m || mo(r.d) === m));
const catName = (r: LedRow): string => r.cat.slice(EXP.length);


// Pick a category from the note: the same note as an earlier expense, or words like fish, rickshaw, bill (CAT_RULES is in calc.js).
function suggestCat(note: string | null | undefined): string {
  const n = (note || '').trim().toLowerCase(), names = ecats().map((e) => e.name);
  if (!n) return '';
  const prev = expRows().find((r) => (r.note || '').trim().toLowerCase() === n && names.includes(catName(r)));
  if (prev) return catName(prev);
  const hit = CAT_RULES.find(([c, re]) => names.includes(c) && re.test(note || ''));
  return hit ? hit[0] : '';
}

// Entries sitting in "Living, not itemised" whose note points to a category of its own (fish -> Groceries, bill -> Rent & utilities).
const livingStray = () => expRows().filter((r) => catName(r) === LIVING).map((r) => ({ r, to: catFromNote(r.note, ecats().map((e) => e.name)) })).filter((x) => x.to && x.to !== LIVING);

const otherRows = (m?: string): LedRow[] => D.led.filter((r) => r.cat === 'Other income' && (!m || mo(r.d) === m));
const srcOn = (s: Osrc, m: string): boolean => (!s.from_m || s.from_m <= m) && (!s.to_m || s.to_m >= m);
const srcName = (r: LedRow): string => (r.party || '').trim() || 'No source';

// Per source for one month: what you expected and what you recorded.
function otherBySource(m: string) {
  const S = (D.osrc || []).filter((s) => srcOn(s, m)), rows = otherRows(m);
  const names = [...new Set([...S.map((s) => s.name), ...rows.map(srcName)])];
  return names.map((n) => ({ name: n, pred: sum(S.filter((s) => s.name === n), (s) => +s.monthly || 0), act: sum(rows.filter((r) => srcName(r) === n), (r) => r.amt) }));
}

// Predicted and recorded other earning for a list of months.
function otherSeries(ms: string[]) {
  const k = calc();
  return ms.map((m) => {
    const r = k.rows.find((x) => x.m === m);
    return { m, pred: otherPred(m, r ? r.pmE + r.fmE : 0), act: sum(otherRows(m), (x) => x.amt) };
  });
}


// Money in and money out: every entry that moves YOUR cash, by the same rule the cash total uses (see isIn / isOut in calc.js).
const inRows = (m?: string): LedRow[] => D.led.filter((r) => isIn(r) && (!m || mo(r.d) === m));
const outRows = (m?: string): LedRow[] => D.led.filter((r) => isOut(r) && (!m || mo(r.d) === m));
const inLabel = (r: LedRow): string => (r.cat === 'Other income' ? srcName(r) : r.cat === 'New loan' ? 'Loan received' : r.cat.startsWith('Return:') ? 'Return on investment' : 'Profit share');
const outLabel = (r: LedRow): string => (r.cat.startsWith(EXP) ? catName(r) : r.cat === 'Loan repayment' ? 'Loan payment' : 'Invested (my money)');
const loanRows = (): LedRow[] => D.led.filter((r) => r.cat === 'Loan repayment' || r.cat === 'New loan');

const BD_RE = /^(Earning \(received\)|Invest|Return|Profit share)/;
const bdRows = (): LedRow[] => D.led.filter((r) => BD_RE.test(r.cat));
const bdCatList = (g: string): string[] => {
  const c = W.cfg, gc = c.groups[g] || c.groups[groupNames()[0]];
  return ['Earning (received)', ...groupInvestors(g in c.groups ? g : groupNames()[0]).flatMap((n) => ['Invest: ' + n, 'Return: ' + n]), ...(groupInvestors(g in c.groups ? g : groupNames()[0]).includes(c.me) ? ['Invest (loan-funded): ' + c.me] : []), ...gc.partners.map((p) => 'Profit share: ' + p[0])];
};
const bdLabel = (cat: string): string => {
  let m: RegExpMatchArray | null;
  if (cat === 'Earning (received)') return 'Platform paid the earning';
  if ((m = cat.match(/^Invest \(loan-funded\): (.+)$/))) return m[1] + ' invested, borrowed money (not paid from cash)';
  if ((m = cat.match(/^Invest: (.+)$/))) return m[1] === W.cfg.me ? m[1] + ' invested, own money (paid from your cash)' : m[1] + ' invested (their money, not your cash)';
  if ((m = cat.match(/^Return: (.+)$/))) return m[1] + ' got investment back';
  if ((m = cat.match(/^Profit share: (.+)$/))) return m[1] + ' got profit share';
  return cat;
};

// Month by month from the first investment ("month 1"): what went in, what came back, profit, and what is still to recover.
// Months up to your last recorded return, profit or earning use what you recorded. Later months are predicted:
// the app forecasts the revenue, your platform share of it is the earning, the investors' pool takes its share of the earning
// until the money invested is paid back, and everything after that is profit.
export interface IvRow { n: number; m: string; gross: number; earn: number; inv: number; ret: number; prof: number; out: number; cI: number; cR: number; cP: number; net: number; actual: boolean }
type IvNum = Exclude<keyof IvRow, 'm' | 'actual'>;
function ivModel(groups: string[], me: boolean) {
  const k = calc(), you = W.cfg.me, per: IvRow[][] = [];
  for (const g of groups) {
    const t = k.G[g], gc = t.gc, mine = (cat: string): boolean => !me || cat.endsWith(': ' + you);
    const L = (re: RegExp, m: string): number => ledSum((r) => grpOf(r) === g && re.test(r.cat) && mine(r.cat) && mo(r.d) === m);
    const entries = D.led.filter((r) => grpOf(r) === g && /^(Invest|Return|Profit share|Earning \(received\))/.test(r.cat));
    const lastAct = entries.filter((r) => /^(Return|Profit share|Earning \(received\))/.test(r.cat)).map((r) => mo(r.d)).sort().pop() || '';
    const invMonths = entries.filter((r) => /^Invest/.test(r.cat)).map((r) => mo(r.d)).sort();
    const first = invMonths[0] || (t.rows[0] && t.rows[0].m);
    if (!first) continue;
    const revEnd = t.rows.filter((r) => r.earn > 0 || r.gross > 0).map((r) => r.m).sort().pop() || first;
    const hz = horizonEnd(), end0 = [revEnd, lastAct, invMonths[invMonths.length - 1]].filter(Boolean).sort().pop() as string, end = end0 > hz && hz >= (lastAct || first) ? hz : end0;
    const pp = sum(gc.partners.length ? gc.partners : [[you, 100]], (p) => +p[1] || 0) || 1, mp = (gc.partners.length ? gc.partners : [[you, 100]]).find((p) => p[0] === you);
    const myFrac = t.tot && t.iv[you] ? t.iv[you].o / t.tot : 0, myProfit = mp ? (+mp[1] || 0) / pp : 0;
    let out = 0, cI = 0, cR = 0, cP = 0, synced = false;
    const rows: IvRow[] = [];
    for (let m = first, n = 1; m <= end; m = nextM(m, 1), n++) {
      const row = t.rows.find((x) => x.m === m) || { gross: 0, earn: 0, pm: 0, fm: 0 }, actual = !!lastAct && m <= lastAct;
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
    const rs = per.map((p) => p.find((x) => x.m === m)).filter(Boolean), s = (key: IvNum): number => sum(rs, (x) => x![key]);
    // groups that ended earlier keep their last position
    const done = per.map((p) => (p.find((x) => x.m === m) ? null : p[p.length - 1])).filter((x) => x && x.m < m);
    const sd = (key: IvNum): number => sum(done, (x) => x![key]);
    return { n: i + 1, m, gross: s('gross'), earn: s('earn'), inv: s('inv'), ret: s('ret'), prof: s('prof'), out: s('out') + sd('out'), cI: s('cI') + sd('cI'), cR: s('cR') + sd('cR'), cP: s('cP') + sd('cP'), net: s('net') + sd('net'), actual: rs.every((x) => x!.actual) };
  });
  const act = rows.filter((r) => r.actual), pred = rows.filter((r) => !r.actual), lastA = act[act.length - 1];
  const hadInv = rows.find((r) => r.cI > 0), repaid = hadInv && rows.find((r) => r.cI > 0 && r.out <= 0.5 && r.m >= hadInv.m), breakEven = rows.find((r) => r.cI > 0 && r.net >= 0);
  return { rows, sum: { inv: lastA ? lastA.cI : 0, ret: lastA ? lastA.cR : 0, prof: lastA ? lastA.cP : 0, out: lastA ? lastA.out : rows.length ? rows[0].out : 0, next3: sum(pred.slice(0, 3), (r) => r.ret + r.prof), next3n: Math.min(3, pred.length), repaid, breakEven, lastA } };
}


export { inRows, outRows, inLabel, outLabel, expRows, catName, suggestCat, livingStray, otherRows, srcOn, srcName, otherBySource, otherSeries, loanRows, BD_RE, bdRows, bdCatList, bdLabel, ivModel };
