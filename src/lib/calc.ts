import { W, D, CK, groupNames, grpOf } from './state';
import { f, sum, mo, add, nextM, monthsBetween, monthDays, today } from './core';
import { PAL } from './theme';
import { limits, horizonEnd } from './plan';
import type { DailyRow, Ecat, LedRow, Loan, Partner } from './types';

type NumMap = Record<string, number>;
/** A daily row that has revenue entered. */
type RevRow = DailyRow & { rev: number };
interface Params { C: number; B: number; kw: number; kp: number }
interface AppCtx { a: string; rs: RevRow[]; actual: Map<string, number>; idx: Map<string, number>; B0: NumMap | undefined; bEnd: string; mine: DailyRow[]; first: string; last: string }
interface FitApp { m: number; fitM: number; n: number; err: number; err0: number }
interface Fit { on: boolean; ready: boolean; C: number; B: number; apps: Record<string, FitApp>; n: number; w: number; err: number | null; err0: number | null; why: string; fitC?: number; fitB?: number; errUsed?: number }
interface GRow { m: string; gross: number; earn: number; exp: number; act: boolean; sh: NumMap; pm: number; fm: number; pmE: number; fmE: number }
interface Iv { i: number; r: number; o: number }
interface Built { gm: NumMap; ga: Record<string, NumMap>; px: Record<string, NumMap>; gdA: NumMap; gdF: NumMap; fa: Record<string, NumMap>; lastBy: Record<string, string> }
/* Calculation engine: forecast, earning split, cash, loans and the monthly plan. */

const ledSum = (fn: (r: LedRow) => boolean): number => sum(D.led.filter(fn), (r) => r.amt);
const isMine = (cat: string, base: string): boolean => cat === base + W.cfg.me;
// Cash maths in one place. MONEY IN: other income, loans you took, returns and profit paid to you.
// MONEY OUT: expenses, loan payments and your own money invested. Investments by other people, and investments paid for
// with a loan, never touch your cash (a loan-funded investment is paid back through the loan instalments).
const isIn = (r: LedRow): boolean => /^(Other income|New loan)$/.test(r.cat) || isMine(r.cat, 'Return: ') || isMine(r.cat, 'Profit share: ');
const isOut = (r: LedRow): boolean => /^(Expense|Loan repayment)/.test(r.cat) || isMine(r.cat, 'Invest: ');
// Cash is counted from the cash start date: the one you set, else the first day of the plan start month.
const cashFromDate = (): string => W.cfg.cashFrom || (W.cfg.planStart ? W.cfg.planStart + '-01' : '');
const cashBefore = (m: string): number => {
  const cf = cashFromDate();
  return (+W.cfg.open || 0) + sum(D.led.filter((r) => (!cf || r.d >= cf) && r.d < m + '-01'), (r) => (isIn(r) ? r.amt : isOut(r) ? -r.amt : 0));
};

// Daily revenue forecast per app, same method as the Excel model:
//   model(day) = saved baseline curve + decaying boost from promo spend
//   forecast   = model x factor, where factor = your last N real days / the model for those days
//                (kept between the lowest and highest allowed factor)
// A workspace with no baseline yet falls back to: average of the last 7 real days, decaying.
// With noPromo the promo boost is left out (used when saving a baseline).
let fcCache: { d: unknown; c: unknown; v: Record<string, Built> } = { d: null, c: null, v: {} };
function forecastEngine(noPromo = false): Built {
  if (fcCache.d !== D || fcCache.c !== W.cfg) fcCache = { d: D, c: W.cfg, v: {} };
  const key = noPromo ? 'n' : 'p';
  return fcCache.v[key] || (fcCache.v[key] = buildForecast(noPromo));
}

const dayDiff = (a: string, b: string): number => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);

// The forecast model for one app as it stood on day `asOf` (a day you really entered):
//   level(t)  the saved baseline curve (or the average of the last 7 real days), decaying with age
//   boost(t)  extra revenue from promo spend, decaying with age
//   factor    your last N real days / the model for those days, kept between the lowest and highest allowed factor
// P = { C, B, kw, kp }: decay age, decay exponent, extra revenue per 1,000 of web and of push promo.
function appModelAt(ctx: AppCtx, P: Params, asOf: string, noPromo: boolean) {
  const c = W.cfg, N = Math.max(1, +c.rebase || 7), lo = +c.fmin || 0.2, hi = +c.fmax || 3, off = +c.promoDelay || 0;
  const g = (d: number): number => Math.pow(1 + d / P.C, -P.B), { actual, rs, B0, bEnd, mine } = ctx;
  let level: (t: string) => number, boost: (t: string) => number, factor = 1;
  if (B0) {
    level = (t) => (B0[t] != null ? B0[t]! : t > bEnd ? B0[bEnd]! * g(dayDiff(t, bEnd)) : 0);
    boost = (t) => {
      let v = 0;
      for (const r of mine) {
        const d = dayDiff(t, r.d) - off;
        if (d >= 0) v += (((r.web || 0) * P.kw + (r.push || 0) * P.kp) / 1000) * g(d);
      }
      return v;
    };
    let num = 0, den = 0;
    for (let i = 0, t = asOf; i < N; i++, t = add(t, -1)) {
      if (actual.has(t)) {
        num += actual.get(t)!;
        den += level(t) + (noPromo ? 0 : boost(t)); // only days you really entered, like the Excel
      }
    }
    factor = den > 0 && num > 0 ? Math.min(hi, Math.max(lo, num / den)) : 1;
  } else {
    // No baseline: average of the last 7 real days, decaying, plus promo spend entered after that day.
    const i = ctx.idx.get(asOf)!, l7 = rs.slice(Math.max(0, i - 6), i + 1), avg = sum(l7, (r) => r.rev) / l7.length, sp = mine.filter((r) => r.d > asOf);
    level = (t) => avg * g(dayDiff(t, asOf));
    boost = (t) => {
      let v = 0;
      for (const r of sp) if (r.d <= t) v += (((r.web || 0) * P.kw + (r.push || 0) * P.kp) / 1000) * g(dayDiff(t, r.d));
      return v;
    };
  }
  return { level, boost, factor };
}

// Everything the model needs to know about one app's recorded days, promos and baseline.
function appContext(a: string, baseBy: Record<string, NumMap>, promoAll: DailyRow[]): AppCtx | null {
  const rs = D.daily.filter((r): r is RevRow => r.app == a && r.rev != null).sort((x, y) => (x.d < y.d ? -1 : x.d > y.d ? 1 : 0));
  if (!rs.length) return null;
  const B0 = baseBy[a], bd = B0 ? Object.keys(B0).sort() : [];
  return { a, rs, actual: new Map(rs.map((r) => [r.d, r.rev])), idx: new Map(rs.map((r, i) => [r.d, i])), B0, bEnd: bd[bd.length - 1]!, mine: promoAll.filter((r) => r.app == a), first: rs[0]!.d, last: rs[rs.length - 1]!.d };
}

function buildForecast(noPromo: boolean): Built {
  const c = W.cfg, manual: Params = { C: +c.c, B: +c.b, kw: +c.kw, kp: +c.kp };
  const gm: NumMap = {}, gdA: NumMap = {}, gdF: NumMap = {}, fa: Record<string, NumMap> = {}, ga: Record<string, NumMap> = {}, px: Record<string, NumMap> = {}, lastBy: Record<string, string> = {};
  const baseBy: Record<string, NumMap> = {};
  D.base.forEach((r) => ((baseBy[r.app] = baseBy[r.app] || {})[r.d] = r.rev));
  const promoAll = D.daily.filter((r) => (r.web || 0) + (r.push || 0) > 0);
  for (const a of c.apps) {
    const ctx = appContext(a, baseBy, promoAll);
    if (!ctx) continue;
    const { rs, actual, first, last, B0, bEnd } = ctx;
    lastBy[a] = last;
    const gaA: NumMap = (ga[a] = {}), pxA: NumMap = (px[a] = {}), faA: NumMap = (fa[a] = {});
    for (const r of rs) {
      gm[mo(r.d)] = (gm[mo(r.d)] || 0) + r.rev;
      gaA[mo(r.d)] = (gaA[mo(r.d)] || 0) + r.rev;
      gdA[r.d] = (gdA[r.d] || 0) + r.rev;
    }
    // Saved baselines keep your own numbers; otherwise the parameters follow the data (see fitModel).
    const P = noPromo ? manual : modelParams(a), { level, boost, factor } = appModelAt(ctx, P, last, noPromo);
    const from = B0 ? first : add(last, 1), to = add(last, B0 ? Math.max(limits().daysAhead, bEnd > last ? dayDiff(bEnd, last) : 0) : limits().daysAhead);
    for (let t = from; t <= to; t = add(t, 1)) {
      if (actual.has(t)) continue;
      // Days up to your last real entry that you skipped use the model as it is; later days are scaled by the factor.
      const k = t > last ? factor : 1, ex = noPromo ? 0 : boost(t) * k, v = level(t) * k + ex;
      gm[mo(t)] = (gm[mo(t)] || 0) + v;
      gaA[mo(t)] = (gaA[mo(t)] || 0) + v;
      pxA[mo(t)] = (pxA[mo(t)] || 0) + ex;
      gdF[t] = (gdF[t] || 0) + v;
      faA[t] = v;
    }
  }
  return { gm, ga, px, gdA, gdF, fa, lastBy };
}

// ---- self-tuning: the decay and the promo effect follow your data ---------------------------------------------
// The settings (decay age 10.1, exponent 1.1, 25 and 40 per 1,000) are only a starting point. With enough days recorded
// the app replays the last weeks: forecast from an earlier day, compare with what really happened, and keep the decay
// and promo effect that would have been closest. More days recorded = more weight on what the data says.
const FIT = { C: [5, 7, 10.1, 14, 20, 28], B: [0.5, 0.7, 0.9, 1.1, 1.4, 1.8, 2.3], M: [0, 0.5, 1, 1.5, 2, 3], HORIZON: 7, WINDOW: 45, STEP: 3, MIN_TESTS: 40, PRIOR: 30 };
let fitCache: { d: unknown; c: unknown; v: Fit | null } = { d: null, c: null, v: null };
function fitModel(): Fit {
  if (fitCache.d === D && fitCache.c === W.cfg && fitCache.v) return fitCache.v;
  const v = fitModelRaw();
  fitCache = { d: D, c: W.cfg, v };
  return v;
}
function fitModelRaw(): Fit {
  const c = W.cfg, N = Math.max(1, +c.rebase || 7), out: Fit = { on: c.auto !== false, ready: false, C: +c.c, B: +c.b, apps: {}, n: 0, w: 0, err: null, err0: null, why: '' };
  if (!out.on) return { ...out, why: 'Auto-tuning is off in Settings.' };
  const baseBy: Record<string, NumMap> = {};
  D.base.forEach((r) => ((baseBy[r.app] = baseBy[r.app] || {})[r.d] = r.rev));
  const promoAll = D.daily.filter((r) => (r.web || 0) + (r.push || 0) > 0);
  // Test origins: every few days over the last weeks, each forecasting the next few days that you really entered.
  interface Case { T: string; days: RevRow[] }
  interface Test { ctx: AppCtx; cases: Case[]; n: number }
  const tests: Test[] = [];
  for (const a of c.apps) {
    const ctx = appContext(a, baseBy, promoAll);
    if (!ctx || ctx.rs.length < N + 10) continue;
    const origins: string[] = [];
    for (let i = ctx.rs.length - 2; i >= Math.max(N + 3, ctx.rs.length - FIT.WINDOW); i -= FIT.STEP) origins.push(ctx.rs[i]!.d);
    const cases = origins.map((T) => ({ T, days: ctx.rs.filter((r) => r.d > T && dayDiff(r.d, T) <= FIT.HORIZON) })).filter((x) => x.days.length);
    if (cases.length) tests.push({ ctx, cases, n: sum(cases, (x) => x.days.length) });
  }
  out.n = sum(tests, (x) => x.n);
  if (out.n < FIT.MIN_TESTS) return { ...out, why: `Needs more recorded days: ${out.n} of ${FIT.MIN_TESTS} test days so far.` };
  const base = { kw: +c.kw, kp: +c.kp };
  // error (sum of absolute misses) of one app for one setting
  const miss = (t: Test, C: number, B: number, m: number): number => {
    const P: Params = { C, B, kw: base.kw * m, kp: base.kp * m };
    let e = 0;
    for (const cs of t.cases) {
      const M = appModelAt(t.ctx, P, cs.T, false);
      for (const r of cs.days) e += Math.abs((M.level(r.d) + M.boost(r.d)) * M.factor - r.rev);
    }
    return e;
  };
  const total = sum(tests, (t) => sum(t.cases, (x) => sum(x.days, (r) => r.rev))) || 1;
  const Cs = [...new Set([...FIT.C, +c.c])].filter((x) => x > 0), Bs = [...new Set([...FIT.B, +c.b])].filter((x) => x > 0);
  let best: { C: number; B: number; e: number; per: Array<{ m: number; e: number }> } | null = null;
  for (const C of Cs) for (const B of Bs) {
    const per = tests.map((t) => FIT.M.map((m) => ({ m, e: miss(t, C, B, m) })).reduce((x, y) => (y.e < x.e ? y : x)));
    const e = sum(per, (x) => x.e);
    if (!best || e < best.e) best = { C, B, e, per };
  }
  const e0 = sum(tests, (t) => miss(t, +c.c, +c.b, 1));
  out.err0 = e0 / total;
  const bestFit = best as { C: number; B: number; e: number; per: Array<{ m: number; e: number }> };
  out.err = bestFit.e / total;
  // Only move away from your settings when the replay says it would have been clearly closer, and by how much the data allows.
  const w = out.n / (out.n + FIT.PRIOR);
  out.w = w;
  out.ready = bestFit.e < e0 * 0.98;
  if (!out.ready) return { ...out, why: 'Your settings already fit the recorded days as well as anything else tried.' };
  out.C = +c.c + w * (bestFit.C - +c.c);
  out.B = +c.b + w * (bestFit.B - +c.b);
  out.fitC = bestFit.C;
  out.fitB = bestFit.B;
  tests.forEach((t, i) => {
    const m = 1 + w * (bestFit.per[i]!.m - 1);
    out.apps[t.ctx.a] = { m, fitM: bestFit.per[i]!.m, n: t.n, err: miss(t, out.C, out.B, m) / (sum(t.cases, (x) => sum(x.days, (r) => r.rev)) || 1), err0: miss(t, +c.c, +c.b, 1) / (sum(t.cases, (x) => sum(x.days, (r) => r.rev)) || 1) };
  });
  // The error you would see with the blended setting (this is the one that is used).
  out.errUsed = sum(tests, (t) => miss(t, out.C, out.B, out.apps[t.ctx.a].m)) / total;
  return out;
}
// The parameters used for one app: the fitted ones when tuning is on and ready, otherwise your settings.
function modelParams(a: string): Params {
  const c = W.cfg, F = fitModel();
  if (!F.ready) return { C: +c.c, B: +c.b, kw: +c.kw, kp: +c.kp };
  const m = F.apps[a] ? F.apps[a].m : 1;
  return { C: F.C, B: F.B, kw: +c.kw * m, kp: +c.kp * m };
}

// Everyone who invests in a group: the people listed, plus anyone who has an investment or a return recorded in it.
// (An investor missing from the list still has money in the group and must have a share.)
const groupInvestors = (g: string): string[] => {
  const names = new Set((W.cfg.groups[g] || { investors: [] }).investors);
  D.led.forEach((r) => {
    const m = grpOf(r) === g && r.cat.match(/^(?:Invest|Invest \(loan-funded\)|Return): (.+)$/);
    if (m) names.add(m[1]!);
  });
  return [...names];
};

// Earning per month for every group (the people and percentages behind a set of apps),
// who gets what, investor positions, and your cash.
export type Calc = ReturnType<typeof calcRaw>;
function calc(): Calc {
  return (CK.calc as Calc) || (CK.calc = calcRaw());
}
function calcRaw() {
  const c = W.cfg, me = c.me, E = forecastEngine();
  interface GCalc { gc: ReturnType<typeof gcOf>; apps: string[]; iv: Record<string, Iv>; tot: number; people: string[]; partners: Partner[]; pp: number; poolOn: number; rows: GRow[] }
  const gcOf = (g: string) => c.groups[g]!;
  const G: Record<string, GCalc> = {};
  for (const g of groupNames()) {
    const gc = c.groups[g]!, lag = +gc.lag || 0, apps = c.apps.filter((a) => c.appGroup[a] === g);
    const gl = (fn: (r: LedRow) => boolean): number => ledSum((r) => grpOf(r) === g && fn(r));
    const gross = (m: string): number => sum(apps, (a) => (E.ga[a] && E.ga[a]![m]) || 0);
    const months = [...new Set(apps.flatMap((a) => Object.keys(E.ga[a] || {})))];
    const cm0 = mo(today());
    // A group with no apps has no forecast to follow: its predicted return and profit are the average of your last 3 months.
    const runRate = apps.length === 0 && !gc.noPredict;
    const ms = runRate ? [...Array(18)].map((_, i) => nextM(cm0, i - 1)) : [...new Set(months.flatMap((k) => [k, nextM(k, lag)]))].sort();
    let rrRet = 0, rrProf = 0;
    if (runRate) {
      const last3 = [1, 2, 3].map((i) => nextM(cm0, -i));
      const first = D.led.filter((r) => grpOf(r) === g && (r.cat === 'Return: ' + me || r.cat === 'Profit share: ' + me)).map((r) => mo(r.d)).sort()[0];
      const n = first ? last3.filter((m) => m >= first).length : 0;
      if (n) {
        rrRet = sum(last3, (m) => ledSum((r) => grpOf(r) === g && r.cat === 'Return: ' + me && mo(r.d) === m)) / n;
        rrProf = sum(last3, (m) => ledSum((r) => grpOf(r) === g && r.cat === 'Profit share: ' + me && mo(r.d) === m)) / n;
      }
    }
    const invs = groupInvestors(g), iv: Record<string, Iv> = {};
    invs.forEach((n) => {
      const i = gl((r) => r.cat === 'Invest: ' + n || r.cat === 'Invest (loan-funded): ' + n), r = gl((x) => x.cat === 'Return: ' + n);
      iv[n] = { i, r, o: Math.max(0, i - r) };
    });
    const tot = sum(Object.values(iv), (x) => x.o);
    const partners: Partner[] = gc.partners.length ? gc.partners : [[me, 100]];
    const pp = sum(partners, (p) => +p[1] || 0) || 1;
    const people = [...new Set([...invs, ...partners.map((p) => p[0])])];
    const poolOn = invs.length > 0 && tot > 0 ? +gc.pool || 0 : 0; // nothing left to repay: it all goes to profit
    const mp = partners.find((p) => p[0] === me), part = (e: number): number => (tot ? (e * poolOn) / tot : 0);
    const rows: GRow[] = ms.map((m): GRow => {
      if (runRate) return { m, gross: 0, earn: 0, exp: 0, act: false, sh: {}, pm: rrRet, fm: rrProf, pmE: rrRet, fmE: rrProf };
      const exp = gross(nextM(m, -lag)) * gc.share;
      const act = gl((r) => r.cat === 'Earning (received)' && mo(r.d) === m), earn = act || exp;
      const sh: NumMap = {};
      people.forEach((n) => (sh[n] = 0));
      invs.forEach((n) => (sh[n]! += part(earn) * iv[n]!.o));
      partners.forEach((p) => (sh[p[0]]! += (earn * (1 - poolOn) * p[1]) / pp));
      // Your own share of an earning figure: investment return and profit. pmE/fmE use the expected earning only.
      const mine = (e: number): [number, number] => [iv[me] ? part(e) * iv[me]!.o : 0, mp ? (e * (1 - poolOn) * mp[1]) / pp : 0];
      const [pm, fm] = mine(earn), [pmE, fmE] = mine(exp);
      return { m, gross: gross(m), earn, exp, act: !!act, sh, pm, fm, pmE, fmE };
    });
    G[g] = { gc, apps, iv, tot, people, partners, pp, poolOn, rows };
  }
  const months = [...new Set(Object.values(G).flatMap((x) => x.rows.map((r) => r.m)))].sort();
  const rows = months.map((m) => {
    const by: Record<string, GRow> = {};
    for (const g of Object.keys(G)) by[g] = G[g]!.rows.find((r) => r.m === m) || { m, gross: 0, earn: 0, exp: 0, act: false, sh: {}, pm: 0, fm: 0, pmE: 0, fmE: 0 };
    const all = Object.values(by);
    return { m, by, gross: sum(all, (r) => r.gross), earn: sum(all, (r) => r.earn), act: all.some((r) => r.act), pm: sum(all, (r) => r.pm), fm: sum(all, (r) => r.fm), pmE: sum(all, (r) => r.pmE), fmE: sum(all, (r) => r.fmE) };
  });
  const cfd = cashFromDate(), cf = (r: LedRow): boolean => !cfd || r.d >= cfd;
  const cin = ledSum((r) => cf(r) && isIn(r));
  const cout = ledSum((r) => cf(r) && isOut(r));
  // Your own position (the investor named as you) and everyone else's, so nothing of another investor's is shown as yours.
  const mineIv = sum(Object.values(G), (x) => (x.iv[me] ? x.iv[me]!.o : 0)), allIv = sum(Object.values(G), (x) => x.tot);
  const myInv = { i: sum(Object.values(G), (x) => (x.iv[me] ? x.iv[me]!.i : 0)), r: sum(Object.values(G), (x) => (x.iv[me] ? x.iv[me]!.r : 0)), o: mineIv };
  return { rows, G, cin, cout, cash: (+c.open || 0) + cin - cout, outstanding: allIv, myInv, myOut: mineIv, otherOut: allIv - mineIv, ...E };
}

// ---- loans -----------------------------------------------------------------
const loanTotal = (L: Loan): number => (+L.principal || 0) * (1 + ((+L.rate || 0) / 100) * ((+L.months || 0) / 12));

type LoanInfo = ReturnType<typeof loanInfoRaw>;
function loanInfo(): LoanInfo {
  return (CK.li as LoanInfo) || (CK.li = loanInfoRaw());
}
function loanInfoRaw() {
  const cm = mo(today());
  return W.cfg.loans.map((L) => {
    const key = String(L.name || '').trim().toLowerCase();
    const mine = D.led.filter((r) => r.cat === 'Loan repayment' && String(r.party || '').trim().toLowerCase() === key);
    const added = sum(D.led.filter((r) => r.cat === 'New loan' && String(r.party || '').trim().toLowerCase() === key), (r) => r.amt);
    const total = loanTotal(L) + added, before = +L.before || 0;
    const paid = before + sum(mine, (r) => r.amt), owed = Math.max(0, total - paid);
    const first = L.first || cm, end = nextM(first, Math.max(1, +L.months || 1) - 1);
    // Months up to now show what you really paid. Later months share what is left evenly.
    const sch: NumMap = {};
    mine.forEach((r) => (sch[mo(r.d)] = (sch[mo(r.d)] || 0) + r.amt));
    // What is left before this month, shared evenly from this month (or the first instalment) to the last month.
    // This month shows the larger of what you paid and its share; the months after it share what is still left.
    const remBefore = Math.max(0, total - before - sum(mine.filter((r) => mo(r.d) < cm), (r) => r.amt));
    const s0 = first > cm ? first : cm, cnt = monthsBetween(s0, end) + 1;
    if (remBefore > 0 && cnt > 0) {
      const share = remBefore / cnt, thisM = s0 === cm ? Math.max(sch[cm] || 0, share) : 0;
      let left = remBefore;
      if (s0 === cm) { sch[cm] = thisM; left -= thisM; }
      const rest = s0 === cm ? cnt - 1 : cnt;
      for (let i = 0, m = s0 === cm ? nextM(cm, 1) : s0; i < rest; i++, m = nextM(m, 1)) sch[m] = left / rest;
    }
    const remaining = remBefore;
    return { L, total, added, paid, owed, pct: total ? paid / total : 0, first, end, sch, overdue: remaining > 0 && cnt <= 0 ? remaining : 0, next: cnt > 0 ? (sch[s0 === cm ? nextM(cm, 1) : s0] || sch[cm] || 0) : 0 };
  });
}

// ---- expense categories ------------------------------------------------------
// Entries are ledger rows "Expense: <category>". Each category has a budget used for months without entries.
const EXP = 'Expense: ';
const ecats = (): Ecat[] => D.ecat || [];
// "Living, not itemised" is the mother of these categories. Its total is its own entries plus theirs; the money-out totals
// still add each entry once, so nothing is counted twice.
const LIVING = 'Living, not itemised';
const LIVING_SUBS = ['Rent & utilities', 'Groceries', 'Restaurant & snacks', 'Transport'];
const inLiving = (name: string): boolean => name === LIVING || LIVING_SUBS.includes(name);
// Words in a note that point to a category (fish, rickshaw, bill ...). Used by the expense form, the Excel import and
// "move out of Living".
const CAT_RULES: Array<[string, RegExp]> = [
  ['Rent & utilities', /rent|electric|elect|bill|\bgas\b|water|internet|wifi|utilit/i],
  ['Medical', /medic|doctor|pharmac|hospital/i],
  ['Groceries', /grocer|fish|rice|vegetable|veggie|egg|meat|chicken|beef|fruit|milk|bazar|market|swapno|potato|onion/i],
  ['Restaurant & snacks', /snack|\btea\b|coffee|restaurant|lunch|dinner|breakfast|biryani|juice|fuchka|cake|burger|pizza|food/i],
  ['Transport', /transport|rickshaw|\bbus\b|\bcng\b|uber|pathao|fuel|petrol|taxi|train|fare/i],
  ['Shopping', /shopping|cloth|dress|shoe|skincare|cosmetic|product/i],
];
const catFromNote = (note: string | null | undefined, names?: string[]): string => { const hit = CAT_RULES.find(([c, re]) => (!names || names.includes(c)) && re.test(note || '')); return hit ? hit[0] : ''; };
// Chart helpers. Living's lines sit together (its own not-itemised part last) and share one deep violet family;
// every other category takes the next palette colour, skipping the blues.
const LIVING_TONES = ['#2f3aa8', '#4a57f0', '#6573f5', '#7887ff', '#97a3ff'];
const groupLiving = <T extends [string, ...unknown[]]>(ent: T[]): T[] => [...ent.filter((e) => !inLiving(e[0])), ...ent.filter((e) => inLiving(e[0]) && e[0] !== LIVING), ...ent.filter((e) => e[0] === LIVING)];
const catColors = (names: string[]): string[] => {
  const rest = PAL.filter((_, i) => i !== 9 && i !== 10), fam = [...LIVING_SUBS, LIVING];
  let k = 0;
  return names.map((n) => (inLiving(n) ? LIVING_TONES[fam.indexOf(n)]! : rest[k++ % rest.length]!));
};
// Is the budget of category e due in month m? Every N months, counted from its first month (or from the plan start).
function ecatDue(e: Ecat, m: string, ps: string): boolean {
  const n = Math.max(1, +e.every_n || 1);
  if (e.start_m && m < e.start_m) return false;
  return (((monthsBetween(e.start_m || ps, m) % n) + n) % n) === 0;
}
const ecatPred = (e: Ecat, m: string, ps: string): number => (ecatDue(e, m, ps) ? +e.monthly || 0 : 0);

// ---- other earning and one month at a glance --------------------------------
// Promo spend above what the investors pay for is charged to your cash. Promo is paid in advance: the money for
// the days it runs in month M leaves your cash promoLead months earlier (Settings, default 0).
//   paid(m)     = cash you pay in month m (for promo that runs promoLead months later)
//   paid.run(m) = promo that RUNS in month m (the days you entered spend for); it was paid earlier
function promoChargeFn() {
  const c = W.cfg, promoM: NumMap = {};
  D.daily.forEach((r) => (promoM[mo(r.d)] = (promoM[mo(r.d)] || 0) + (r.web || 0) + (r.push || 0)));
  const lead = Math.max(0, Math.round(+c.promoLead || 0)), cmNow = mo(today());
  const first = Object.keys(promoM).filter((k) => promoM[k] > 0).sort()[0] || null;
  const cum = (m: string): number => sum(Object.keys(promoM).filter((x) => x <= m), (x) => promoM[x]!);
  // Promo spend is charged to YOUR cash, except the part covered by investor money you set aside for it (Settings: promo budget
  // paid by investors). Investments in the ledger are NOT used automatically: most of them were spent on what they were
  // invested for (server, earlier promo, ...) and are not left over to pay for the promo typed on Daily.
  const extra = +c.promoBudget || 0, memo: NumMap = {};
  const over = (m: string): number => {
    if (!first || !/^\d{4}-\d{2}$/.test(m) || m < first) return 0; // not a month (like "all"): nothing to charge
    if (memo[m] != null) return memo[m]!;
    let o = 0;
    for (let k = first; k <= m; k = nextM(k, 1)) o = Math.max(o, cum(k) - extra);
    return (memo[m] = o);
  };
  const run = (m: string): number => over(m) - over(nextM(m, -1));
  // Promo of past months is not charged again: if you paid it, it is already in your money out.
  const paid = Object.assign((m: string): number => (m < cmNow ? 0 : run(nextM(m, lead))), { run, lead });
  return paid;
}

// Expected other earning for a month: the sources you set on the Other earning tab.
// With no sources yet it falls back to the old estimate (the apps are bd% of your income, the rest is other).
function otherPred(m: string, appsShare: number): number {
  const S = D.osrc || [];
  if (S.length) return sum(S.filter((s) => (!s.from_m || s.from_m <= m) && (!s.to_m || s.to_m >= m)), (s) => +s.monthly || 0);
  return (appsShare * (1 - W.cfg.bd)) / (W.cfg.bd || 1);
}

// One month at a glance, predicted and actual.
//   Investment return (money back from what you invested) is money in, NOT earning.
//   Earning = your profit from the apps (apps) + other earning (other).
function monthView(m: string) {
  const c = W.cfg, k = calc(), me = c.me, li = loanInfo(), r = k.rows.find((x) => x.m === m);
  const act = (cat: string): number => ledSum((x) => x.cat === cat && mo(x.d) === m);
  const ps = c.planStart || mo(today()), known = new Set(ecats().map((e) => e.name));
  const lines: Array<{ label: string; pred: number; act: number }> = ecats().map((e) => ({ label: e.name, pred: ecatPred(e, m, ps), act: act(EXP + e.name) }));
  const stray = ledSum((x) => x.cat.startsWith(EXP) && !known.has(x.cat.slice(EXP.length)) && mo(x.d) === m);
  if (stray) lines.push({ label: 'No category', pred: 0, act: stray });
  const lg = lines.filter((l) => inLiving(l.label)), living = { pred: sum(lg, (l) => l.pred), act: sum(lg, (l) => l.act) };
  const pc = promoChargeFn(), promo = pc(m), promoRun = pc.run(m);
  const predRet = r ? r.pmE : 0, predApps = r ? r.fmE : 0, actRet = act('Return: ' + me), actApps = act('Profit share: ' + me);
  const predOther = otherPred(m, predRet + predApps), actOther = act('Other income');
  const cmNow = mo(today()), predLoans = sum(li, (x) => (m >= cmNow ? x.sch[m] || 0 : x.first <= m && m <= x.end ? x.total / Math.max(1, +x.L.months || 1) : 0)), actLoans = act('Loan repayment');
  const predExp = sum(lines, (l) => l.pred) + promo, actExp = sum(lines, (l) => l.act) + promo;
  const actNl = act('New loan'), actOwn = act('Invest: ' + me);
  const predEarn = predApps + predOther, actEarn = actApps + actOther;
  const predIn = predRet + predEarn, actIn = actRet + actEarn + actNl;
  return {
    m, lines, living, promo, promoRun, promoLead: pc.lead, predRet, actRet, predApps, actApps, predOther, actOther, predEarn, actEarn,
    predIn, actIn, actNl, actOwn, predExp, actExp, predLoans, actLoans,
    predLeft: predIn - predExp - predLoans, actLeft: actIn - actExp - actLoans - actOwn, platform: r ? r.earn : 0,
  };
}

// ---- monthly plan ------------------------------------------------------------
// Money in and out for each plan month. Actual ledger numbers are used where they exist,
// otherwise the forecast. Answers: can the cash cover the loans?
export type PlanModel = ReturnType<typeof planCalc>;
function planCalc() {
  const c = W.cfg, k = calc(), li = loanInfo(), cm = mo(today()), me = c.me;
  const start = c.planStart || cm, N = Math.max(1, Math.min(+c.planMonths || 13, monthsBetween(c.planStart || cm, horizonEnd()) + 1)), known = new Set(ecats().map((e) => e.name));
  const promoCh = promoChargeFn();
  const months: Array<{ m: string; pool: number; prof: number; oi: number; nl: number; moneyIn: number; exp: NumMap; promoCharge: number; expTotal: number; loans: number; own: number; moneyOut: number; left: number; run: number; mv: ReturnType<typeof monthView> }> = [];
  let run = cashBefore(start), low = Infinity, firstNeg: string | null = null;
  for (let i = 0; i < N; i++) {
    const m = nextM(start, i);
    const act = (cat: string, g?: string): number => ledSum((x) => x.cat === cat && mo(x.d) === m && (!g || grpOf(x) === g));
    const has = (cat: string): boolean => D.led.some((x) => x.cat === cat && mo(x.d) === m);
    // Per group: what you really received this month, otherwise the forecast.
    let pool = 0, prof = 0;
    for (const g of Object.keys(k.G)) {
      const r = k.G[g]!.rows.find((x) => x.m === m), pa = act('Return: ' + me, g), fa = act('Profit share: ' + me, g);
      // Past months are what you recorded. This month and later: what you recorded, otherwise the forecast.
      pool += pa > 0 || m < cm ? pa : r ? r.pm : 0;
      prof += fa > 0 || m < cm ? fa : r ? r.fm : 0;
    }
    const oiA = act('Other income'), oi = oiA > 0 || m < cm ? oiA : otherPred(m, pool + prof);
    const nl = act('New loan'), moneyIn = pool + prof + oi + nl;
    const line = (cat: string, fc: number): number => (m < cm ? act(cat) : has(cat) ? act(cat) : fc);
    // One line per expense category: what you recorded, otherwise its budget when it is due.
    const exp: NumMap = {};
    for (const e of ecats()) exp[e.name] = line(EXP + e.name, ecatPred(e, m, start));
    const stray = ledSum((x) => x.cat.startsWith(EXP) && !known.has(x.cat.slice(EXP.length)) && mo(x.d) === m);
    if (stray) exp['No category'] = stray;
    const promoCharge = promoCh(m);
    const expTotal = sum(Object.values(exp), (x) => x) + promoCharge;
    const mv = monthView(m);
    // This month: what you paid so far, or the instalment still due if that is more (cash cannot go below zero).
    const loans = m < cm ? act('Loan repayment') : m === cm ? Math.max(act('Loan repayment'), sum(li, (x) => x.sch[m] || 0)) : sum(li, (x) => x.sch[m] || 0);
    const own = act('Invest: ' + me);
    const moneyOut = expTotal + loans + own, left = moneyIn - moneyOut;
    run += left;
    if (run < low) low = run;
    if (run < 0 && !firstNeg) firstNeg = m;
    months.push({ m, pool, prof, oi, nl, moneyIn, exp, promoCharge, expTotal, loans, own, moneyOut, left, run, mv });
  }
  const last = months[months.length - 1]!.m;
  const verdict = firstNeg
    ? `Not affordable: cash goes negative from ${firstNeg}. Extra money needed by ${last}: ${f(-low)}`
    : `Affordable: cash stays above zero through ${last}. Lowest balance: ${f(low)}`;
  return { months, ok: !firstNeg, verdict, low, firstNeg };
}

// ---- predicted vs actual ---------------------------------------------------
// "Predicted" is the saved baseline forecast (imported, or frozen from Settings).
function compareCalc() {
  const c = W.cfg;
  const bkey = new Map(D.base.map((r) => [r.d + '|' + r.app, r.rev]));
  const days: Record<string, Set<string>> = {}, byGM: NumMap = {};
  D.base.forEach((r) => {
    const g = c.appGroup[r.app], m = mo(r.d);
    (days[g + '|' + m] = days[g + '|' + m] || new Set()).add(r.d);
    byGM[g + '|' + m] = (byGM[g + '|' + m] || 0) + r.rev;
  });
  const full = (g: string, m: string): boolean => !!days[g + '|' + m] && days[g + '|' + m]!.size >= monthDays(m);
  const months = [...new Set([...D.base.map((r) => mo(r.d)), ...D.daily.filter((r) => r.rev != null).map((r) => mo(r.d))])].sort();
  const rows = months.map((m) => {
    const act = D.daily.filter((r): r is RevRow => r.rev != null && mo(r.d) === m);
    const pred = sum(act, (r) => bkey.get(r.d + '|' + r.app) || 0), actual = sum(act, (r) => r.rev);
    const byApp = c.apps.map((a) => {
      const x = act.filter((r) => r.app === a);
      return { a, p: sum(x, (r) => bkey.get(r.d + '|' + a) || 0), v: sum(x, (r) => r.rev) };
    });
    // Earning received: last month's baseline revenue x your platform share, per group.
    let ep = 0, ok = true;
    for (const g of groupNames()) {
      if (!c.apps.some((a) => c.appGroup[a] === g)) continue;
      const src = nextM(m, -(+c.groups[g]!.lag || 0));
      if (full(g, src)) ep += byGM[g + '|' + src]! * c.groups[g]!.share;
      else ok = false;
    }
    const ea = ledSum((r) => r.cat === 'Earning (received)' && mo(r.d) === m);
    return { m, days: new Set(act.map((r) => r.d)).size, pred, actual, byApp, ep: ok ? ep : null, ea: ea || null, hasBase: pred > 0 };
  });
  return { rows };
}

export { groupInvestors, isIn, isOut, cashBefore, cashFromDate, ledSum, isMine, fcCache, forecastEngine, dayDiff, appModelAt, appContext, buildForecast, FIT, fitCache, fitModel, fitModelRaw, modelParams, calc, calcRaw, loanTotal, loanInfo, loanInfoRaw, EXP, ecats, LIVING, LIVING_SUBS, inLiving, CAT_RULES, catFromNote, LIVING_TONES, groupLiving, catColors, ecatDue, ecatPred, promoChargeFn, otherPred, monthView, planCalc, compareCalc };
