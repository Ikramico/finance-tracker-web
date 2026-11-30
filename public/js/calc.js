'use strict';
/* Calculation engine: forecast, earning split, cash, loans and the monthly plan. */

const ledSum = (fn) => sum(D.led.filter(fn), (r) => r.amt);
const isMine = (cat, base) => cat === base + W.cfg.me;

// Daily revenue forecast per app, same method as the Excel model:
//   model(day) = saved baseline curve + decaying boost from promo spend
//   forecast   = model x factor, where factor = your last N real days / the model for those days
//                (kept between the lowest and highest allowed factor)
// A workspace with no baseline yet falls back to: average of the last 7 real days, decaying.
// With noPromo the promo boost is left out (used when saving a baseline).
let fcCache = { d: null, c: null, v: {} };
function forecastEngine(noPromo = false) {
  if (fcCache.d !== D || fcCache.c !== W.cfg) fcCache = { d: D, c: W.cfg, v: {} };
  const key = noPromo ? 'n' : 'p';
  return fcCache.v[key] || (fcCache.v[key] = buildForecast(noPromo));
}

function buildForecast(noPromo) {
  const c = W.cfg, C = +c.c, B = +c.b, N = Math.max(1, +c.rebase || 7), lo = +c.fmin || 0.2, hi = +c.fmax || 3, off = +c.promoDelay || 0;
  const gm = {}, gdA = {}, gdF = {}, fa = {};
  const baseBy = {};
  D.base.forEach((r) => ((baseBy[r.app] = baseBy[r.app] || {})[r.d] = r.rev));
  const promoAll = D.daily.filter((r) => (r.web || 0) + (r.push || 0) > 0);
  const day = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);
  for (const a of c.apps) {
    const rs = D.daily.filter((r) => r.app == a && r.rev != null).sort((x, y) => (x.d < y.d ? -1 : x.d > y.d ? 1 : 0));
    if (!rs.length) continue;
    const actual = new Map(rs.map((r) => [r.d, r.rev]));
    const first = rs[0].d, last = rs[rs.length - 1].d, B0 = baseBy[a], mine = promoAll.filter((r) => r.app == a);
    for (const r of rs) {
      gm[mo(r.d)] = (gm[mo(r.d)] || 0) + r.rev;
      gdA[r.d] = (gdA[r.d] || 0) + r.rev;
    }
    let model, factor = 1, to, from;
    if (B0) {
      const bd = Object.keys(B0).sort(), bEnd = bd[bd.length - 1];
      const level = (t) => (B0[t] != null ? B0[t] : t > bEnd ? B0[bEnd] * Math.pow(1 + day(t, bEnd) / C, -B) : 0);
      const boost = (t) => {
        let v = 0;
        for (const r of mine) if (day(t, r.d) - off >= 0) v += (((r.web || 0) * c.kw + (r.push || 0) * c.kp) / 1000) * Math.pow(1 + (day(t, r.d) - off) / C, -B);
        return v;
      };
      model = (t) => level(t) + (noPromo ? 0 : boost(t));
      let num = 0, den = 0;
      for (let i = 0, t = last; i < N; i++, t = add(t, -1)) {
        if (actual.has(t)) {
          num += actual.get(t);
          den += model(t); // only days you really entered, like the Excel
        }
      }
      factor = den > 0 && num > 0 ? Math.min(hi, Math.max(lo, num / den)) : 1;
      from = first;
      to = add(last, Math.max(150, bEnd > last ? day(bEnd, last) : 0));
    } else {
      // No baseline: average of the last 7 real days, decaying, plus promo spend entered after the last real day.
      const l7 = rs.slice(-7), avg = sum(l7, (r) => r.rev) / l7.length, sp = mine.filter((r) => r.d > last);
      model = (t) => {
        let v = avg * Math.pow(1 + day(t, last) / C, -B);
        if (!noPromo) for (const r of sp) if (r.d <= t) v += (((r.web || 0) * c.kw + (r.push || 0) * c.kp) / 1000) * Math.pow(1 + day(t, r.d) / C, -B);
        return v;
      };
      from = add(last, 1);
      to = add(last, 150);
    }
    fa[a] = {};
    for (let t = from; t <= to; t = add(t, 1)) {
      if (actual.has(t)) continue;
      const v = model(t) * (t > last ? factor : 1);
      gm[mo(t)] = (gm[mo(t)] || 0) + v;
      if (t > last) {
        gdF[t] = (gdF[t] || 0) + v;
        fa[a][t] = v;
      }
    }
  }
  return { gm, gdA, gdF, fa };
}

// Earning per month, who gets what, investor positions and cash.
function calc() {
  const c = W.cfg, me = c.me, lag = +c.lag || 0, E = forecastEngine();
  const ms = [...new Set(Object.keys(E.gm).flatMap((k) => [k, nextM(k, lag)]))].sort();
  const inv = (n) => ledSum((r) => r.cat === 'Invest: ' + n || r.cat === 'Invest (loan-funded): ' + n);
  const iv = {};
  c.investors.forEach((n) => {
    const i = inv(n), r = ledSum((x) => x.cat === 'Return: ' + n);
    iv[n] = { i, r, o: Math.max(0, i - r) };
  });
  const tot = sum(Object.values(iv), (x) => x.o);
  const pp = sum(c.partners, (p) => p[1]) || 1;
  const people = [...new Set([...c.investors, ...c.partners.map((p) => p[0])])];
  const myPartner = (c.partners.find((p) => p[0] === me) || [0, 0])[1];
  const rows = ms.map((m) => {
    const gross = E.gm[m] || 0, exp = (E.gm[nextM(m, -lag)] || 0) * c.share;
    const act = ledSum((r) => r.cat === 'Earning (received)' && mo(r.d) === m), earn = act || exp;
    const sh = {};
    people.forEach((n) => (sh[n] = 0));
    let pm = 0;
    if (c.investors.length) {
      c.investors.forEach((n) => (sh[n] += earn * c.pool * (tot ? iv[n].o / tot : 1 / c.investors.length)));
      if (c.investors.includes(me)) pm = earn * c.pool * (tot ? iv[me].o / tot : 1 / c.investors.length);
    }
    c.partners.forEach((p) => (sh[p[0]] += (earn * (1 - c.pool) * p[1]) / pp));
    return { m, gross, earn, act: !!act, sh, people, pm, fm: (earn * (1 - c.pool) * myPartner) / pp };
  });
  const cf = (r) => !c.cashFrom || r.d >= c.cashFrom;
  const cin = ledSum((r) => cf(r) && (/^(Other income|New loan)$/.test(r.cat) || isMine(r.cat, 'Return: ') || isMine(r.cat, 'Profit share: ')));
  const cout = ledSum((r) => cf(r) && (/^(Expense|Loan repayment)/.test(r.cat) || isMine(r.cat, 'Invest: ')));
  return { rows, iv, cin, cout, cash: (+c.open || 0) + cin - cout, people, ...E };
}

// ---- loans -----------------------------------------------------------------
const loanTotal = (L) => (+L.principal || 0) * (1 + ((+L.rate || 0) / 100) * ((+L.months || 0) / 12));

function loanInfo() {
  const cm = mo(today());
  return W.cfg.loans.map((L) => {
    const key = String(L.name || '').trim().toLowerCase();
    const mine = D.led.filter((r) => r.cat === 'Loan repayment' && String(r.party || '').trim().toLowerCase() === key);
    const total = loanTotal(L), before = +L.before || 0;
    const paid = before + sum(mine, (r) => r.amt), owed = Math.max(0, total - paid);
    const first = L.first || cm, end = nextM(first, Math.max(1, +L.months || 1) - 1);
    // Months up to now show what you really paid. Later months share what is left evenly.
    const sch = {};
    mine.forEach((r) => (sch[mo(r.d)] = (sch[mo(r.d)] || 0) + r.amt));
    const remaining = Math.max(0, total - before - sum(mine.filter((r) => mo(r.d) <= cm), (r) => r.amt));
    const s0 = first > nextM(cm, 1) ? first : nextM(cm, 1), cnt = monthsBetween(s0, end) + 1;
    if (remaining > 0 && cnt > 0) for (let i = 0, m = s0; i < cnt; i++, m = nextM(m, 1)) sch[m] = remaining / cnt;
    return { L, total, paid, owed, pct: total ? paid / total : 0, first, end, sch, overdue: remaining > 0 && cnt <= 0 ? remaining : 0, next: cnt > 0 ? remaining / cnt : 0 };
  });
}

// ---- monthly plan ------------------------------------------------------------
// Money in and out for each plan month. Actual ledger numbers are used where they exist,
// otherwise the forecast. Answers: can the cash cover the loans?
function planCalc() {
  const c = W.cfg, k = calc(), li = loanInfo(), cm = mo(today()), me = c.me, cs = c.cost;
  const start = c.planStart || cm, N = Math.max(1, +c.planMonths || 13);
  const byM = Object.fromEntries(k.rows.map((r) => [r.m, r]));
  const promoM = {};
  D.daily.forEach((r) => (promoM[mo(r.d)] = (promoM[mo(r.d)] || 0) + (r.web || 0) + (r.push || 0)));
  const cumPromo = (m) => sum(Object.keys(promoM).filter((x) => x <= m), (x) => promoM[x]);
  const over = (m) => Math.max(0, cumPromo(m) - (+c.promoBudget || 0));
  const months = [];
  let run = +c.open || 0, low = Infinity, firstNeg = null;
  for (let i = 0; i < N; i++) {
    const m = nextM(start, i), r = byM[m];
    const act = (cat) => ledSum((x) => x.cat === cat && mo(x.d) === m);
    const has = (cat) => D.led.some((x) => x.cat === cat && mo(x.d) === m);
    const poolA = act('Return: ' + me), profA = act('Profit share: ' + me);
    const pool = poolA > 0 ? poolA : r ? r.pm : 0, prof = profA > 0 ? profA : r ? r.fm : 0;
    const oiA = act('Other income'), oi = oiA > 0 ? oiA : ((pool + prof) * (1 - c.bd)) / (c.bd || 1);
    const nl = act('New loan'), moneyIn = pool + prof + oi + nl;
    const line = (cat, fc) => (m < cm ? act(cat) : has(cat) ? act(cat) : fc);
    const n = i + 1, ts = +cs.tourStart || 0, te = Math.max(1, +cs.tourEvery || 1);
    const tourF = ts && n >= ts && (n - ts) % te === 0 ? +cs.tour || 0 : 0;
    const exp = {
      'Living': line('Expense: Living', +cs.living || 0),
      'Medical': line('Expense: Medical', +cs.medical || 0),
      'Agency': line('Expense: Agency', +cs.agency || 0),
      'Tour': line('Expense: Tour', tourF),
      'DPS': line('Expense: DPS', +cs.dps || 0),
      'Other': line('Expense: Other', +cs.other || 0),
    };
    const promoCharge = over(m) - over(nextM(m, -1));
    const expTotal = sum(Object.values(exp), (x) => x) + promoCharge;
    const loans = m <= cm ? act('Loan repayment') : sum(li, (x) => x.sch[m] || 0);
    const own = act('Invest: ' + me);
    const moneyOut = expTotal + loans + own, left = moneyIn - moneyOut;
    run += left;
    if (run < low) low = run;
    if (run < 0 && !firstNeg) firstNeg = m;
    months.push({ m, pool, prof, oi, nl, moneyIn, exp, promoCharge, expTotal, loans, own, moneyOut, left, run });
  }
  const last = months[months.length - 1].m;
  const verdict = firstNeg
    ? `Not affordable: cash goes negative from ${firstNeg}. Extra money needed by ${last}: ${f(-low)}`
    : `Affordable: cash stays above zero through ${last}. Lowest balance: ${f(low)}`;
  return { months, ok: !firstNeg, verdict, low, firstNeg };
}

// ---- predicted vs actual ---------------------------------------------------
// "Predicted" is the saved baseline forecast (imported, or frozen from the Plan tab).
function compareCalc() {
  const c = W.cfg, lag = +c.lag || 0;
  const bkey = new Map(D.base.map((r) => [r.d + '|' + r.app, r.rev]));
  const baseDays = {};
  D.base.forEach((r) => {
    const m = mo(r.d);
    (baseDays[m] = baseDays[m] || new Set()).add(r.d);
  });
  const baseM = {};
  D.base.forEach((r) => (baseM[mo(r.d)] = (baseM[mo(r.d)] || 0) + r.rev));
  const full = (m) => baseDays[m] && baseDays[m].size >= monthDays(m);
  const months = [...new Set([...D.base.map((r) => mo(r.d)), ...D.daily.filter((r) => r.rev != null).map((r) => mo(r.d))])].sort();
  const rows = months.map((m) => {
    const act = D.daily.filter((r) => r.rev != null && mo(r.d) === m);
    const days = new Set(act.map((r) => r.d)).size;
    const pred = sum(act, (r) => bkey.get(r.d + '|' + r.app) || 0);
    const actual = sum(act, (r) => r.rev);
    const byApp = c.apps.map((a) => {
      const x = act.filter((r) => r.app === a);
      const p = sum(x, (r) => bkey.get(r.d + '|' + a) || 0), v = sum(x, (r) => r.rev);
      return { a, p, v };
    });
    // Earning received: predicted from last month's baseline revenue x your share.
    const src = nextM(m, -lag);
    const ep = full(src) ? baseM[src] * c.share : null;
    const ea = ledSum((r) => r.cat === 'Earning (received)' && mo(r.d) === m);
    return { m, days, pred, actual, byApp, ep, ea: ea || null, hasBase: pred > 0 };
  });
  return { rows };
}
