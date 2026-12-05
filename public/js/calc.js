"use strict";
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
	if (fcCache.d !== D || fcCache.c !== W.cfg)
		fcCache = { d: D, c: W.cfg, v: {} };
	const key = noPromo ? "n" : "p";
	return fcCache.v[key] || (fcCache.v[key] = buildForecast(noPromo));
}

function buildForecast(noPromo) {
	const c = W.cfg,
		C = +c.c,
		B = +c.b,
		N = Math.max(1, +c.rebase || 7),
		lo = +c.fmin || 0.2,
		hi = +c.fmax || 3,
		off = +c.promoDelay || 0;
	const gm = {},
		gdA = {},
		gdF = {},
		fa = {},
		ga = {},
		px = {},
		lastBy = {};
	const baseBy = {};
	D.base.forEach((r) => ((baseBy[r.app] = baseBy[r.app] || {})[r.d] = r.rev));
	const promoAll = D.daily.filter((r) => (r.web || 0) + (r.push || 0) > 0);
	const day = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);
	for (const a of c.apps) {
		const rs = D.daily
			.filter((r) => r.app == a && r.rev != null)
			.sort((x, y) => (x.d < y.d ? -1 : x.d > y.d ? 1 : 0));
		if (!rs.length) continue;
		const actual = new Map(rs.map((r) => [r.d, r.rev]));
		const first = rs[0].d,
			last = rs[rs.length - 1].d,
			B0 = baseBy[a],
			mine = promoAll.filter((r) => r.app == a);
		lastBy[a] = last;
		ga[a] = {};
		px[a] = {};
		for (const r of rs) {
			gm[mo(r.d)] = (gm[mo(r.d)] || 0) + r.rev;
			ga[a][mo(r.d)] = (ga[a][mo(r.d)] || 0) + r.rev;
			gdA[r.d] = (gdA[r.d] || 0) + r.rev;
		}
		// level = the curve before promo boosts; boost = decaying extra revenue from promo spend
		let level,
			boost,
			factor = 1,
			to,
			from;
		if (B0) {
			const bd = Object.keys(B0).sort(),
				bEnd = bd[bd.length - 1];
			level = (t) =>
				B0[t] != null
					? B0[t]
					: t > bEnd
						? B0[bEnd] * Math.pow(1 + day(t, bEnd) / C, -B)
						: 0;
			boost = (t) => {
				let v = 0;
				for (const r of mine)
					if (day(t, r.d) - off >= 0)
						v +=
							(((r.web || 0) * c.kw + (r.push || 0) * c.kp) / 1000) *
							Math.pow(1 + (day(t, r.d) - off) / C, -B);
				return v;
			};
			let num = 0,
				den = 0;
			for (let i = 0, t = last; i < N; i++, t = add(t, -1)) {
				if (actual.has(t)) {
					num += actual.get(t);
					den += level(t) + (noPromo ? 0 : boost(t)); // only days you really entered, like the Excel
				}
			}
			factor = den > 0 && num > 0 ? Math.min(hi, Math.max(lo, num / den)) : 1;
			from = first;
			to = add(last, Math.max(150, bEnd > last ? day(bEnd, last) : 0));
		} else {
			// No baseline: average of the last 7 real days, decaying, plus promo spend entered after the last real day.
			const l7 = rs.slice(-7),
				avg = sum(l7, (r) => r.rev) / l7.length,
				sp = mine.filter((r) => r.d > last);
			level = (t) => avg * Math.pow(1 + day(t, last) / C, -B);
			boost = (t) => {
				let v = 0;
				for (const r of sp)
					if (r.d <= t)
						v +=
							(((r.web || 0) * c.kw + (r.push || 0) * c.kp) / 1000) *
							Math.pow(1 + day(t, r.d) / C, -B);
				return v;
			};
			from = add(last, 1);
			to = add(last, 150);
		}
		fa[a] = {};
		for (let t = from; t <= to; t = add(t, 1)) {
			if (actual.has(t)) continue;
			// Days up to your last real entry that you skipped use the model as it is; later days are scaled by the factor.
			const k = t > last ? factor : 1,
				ex = noPromo ? 0 : boost(t) * k,
				v = level(t) * k + ex;
			gm[mo(t)] = (gm[mo(t)] || 0) + v;
			ga[a][mo(t)] = (ga[a][mo(t)] || 0) + v;
			px[a][mo(t)] = (px[a][mo(t)] || 0) + ex;
			gdF[t] = (gdF[t] || 0) + v;
			fa[a][t] = v;
		}
	}
	return { gm, ga, px, gdA, gdF, fa, lastBy };
}

// Earning per month for every group (the people and percentages behind a set of apps),
// who gets what, investor positions, and your cash.
function calc() {
	return CK.calc || (CK.calc = calcRaw());
}
function calcRaw() {
	const c = W.cfg,
		me = c.me,
		E = forecastEngine();
	const G = {};
	for (const g of groupNames()) {
		const gc = c.groups[g],
			lag = +gc.lag || 0,
			apps = c.apps.filter((a) => c.appGroup[a] === g);
		const gl = (fn) => ledSum((r) => grpOf(r) === g && fn(r));
		const gross = (m) => sum(apps, (a) => (E.ga[a] && E.ga[a][m]) || 0);
		const months = [
			...new Set(apps.flatMap((a) => Object.keys(E.ga[a] || {}))),
		];
		const ms = [...new Set(months.flatMap((k) => [k, nextM(k, lag)]))].sort();
		const iv = {};
		gc.investors.forEach((n) => {
			const i = gl(
					(r) =>
						r.cat === "Invest: " + n || r.cat === "Invest (loan-funded): " + n,
				),
				r = gl((x) => x.cat === "Return: " + n);
			iv[n] = { i, r, o: Math.max(0, i - r) };
		});
		const tot = sum(Object.values(iv), (x) => x.o);
		const partners = gc.partners.length ? gc.partners : [[me, 100]];
		const pp = sum(partners, (p) => +p[1] || 0) || 1;
		const people = [
			...new Set([...gc.investors, ...partners.map((p) => p[0])]),
		];
		const poolOn = gc.investors.length > 0 && tot > 0 ? +gc.pool || 0 : 0; // nothing left to repay: it all goes to profit
		const mp = partners.find((p) => p[0] === me),
			part = (e) => (tot ? (e * poolOn) / tot : 0);
		const rows = ms.map((m) => {
			const exp = gross(nextM(m, -lag)) * gc.share;
			const act = gl((r) => r.cat === "Earning (received)" && mo(r.d) === m),
				earn = act || exp;
			const sh = {};
			people.forEach((n) => (sh[n] = 0));
			gc.investors.forEach((n) => (sh[n] += part(earn) * iv[n].o));
			partners.forEach((p) => (sh[p[0]] += (earn * (1 - poolOn) * p[1]) / pp));
			// Your own share of an earning figure: investment return and profit. pmE/fmE use the expected earning only.
			const mine = (e) => [
				iv[me] ? part(e) * iv[me].o : 0,
				mp ? (e * (1 - poolOn) * mp[1]) / pp : 0,
			];
			const [pm, fm] = mine(earn),
				[pmE, fmE] = mine(exp);
			return {
				m,
				gross: gross(m),
				earn,
				exp,
				act: !!act,
				sh,
				pm,
				fm,
				pmE,
				fmE,
			};
		});
		G[g] = { gc, apps, iv, tot, people, rows };
	}
	const months = [
		...new Set(Object.values(G).flatMap((x) => x.rows.map((r) => r.m))),
	].sort();
	const rows = months.map((m) => {
		const by = {};
		for (const g of Object.keys(G))
			by[g] = G[g].rows.find((r) => r.m === m) || {
				m,
				gross: 0,
				earn: 0,
				exp: 0,
				act: false,
				sh: {},
				pm: 0,
				fm: 0,
				pmE: 0,
				fmE: 0,
			};
		const all = Object.values(by);
		return {
			m,
			by,
			gross: sum(all, (r) => r.gross),
			earn: sum(all, (r) => r.earn),
			act: all.some((r) => r.act),
			pm: sum(all, (r) => r.pm),
			fm: sum(all, (r) => r.fm),
			pmE: sum(all, (r) => r.pmE),
			fmE: sum(all, (r) => r.fmE),
		};
	});
	const cf = (r) => !c.cashFrom || r.d >= c.cashFrom;
	const cin = ledSum(
		(r) =>
			cf(r) &&
			(/^(Other income|New loan)$/.test(r.cat) ||
				isMine(r.cat, "Return: ") ||
				isMine(r.cat, "Profit share: ")),
	);
	const cout = ledSum(
		(r) =>
			cf(r) &&
			(/^(Expense|Loan repayment)/.test(r.cat) || isMine(r.cat, "Invest: ")),
	);
	return {
		rows,
		G,
		cin,
		cout,
		cash: (+c.open || 0) + cin - cout,
		outstanding: sum(Object.values(G), (x) => x.tot),
		...E,
	};
}

// ---- loans -----------------------------------------------------------------
const loanTotal = (L) =>
	(+L.principal || 0) * (1 + ((+L.rate || 0) / 100) * ((+L.months || 0) / 12));

function loanInfo() {
	return CK.li || (CK.li = loanInfoRaw());
}
function loanInfoRaw() {
	const cm = mo(today());
	return W.cfg.loans.map((L) => {
		const key = String(L.name || "")
			.trim()
			.toLowerCase();
		const mine = D.led.filter(
			(r) =>
				r.cat === "Loan repayment" &&
				String(r.party || "")
					.trim()
					.toLowerCase() === key,
		);
		const added = sum(
			D.led.filter(
				(r) =>
					r.cat === "New loan" &&
					String(r.party || "")
						.trim()
						.toLowerCase() === key,
			),
			(r) => r.amt,
		);
		const total = loanTotal(L) + added,
			before = +L.before || 0;
		const paid = before + sum(mine, (r) => r.amt),
			owed = Math.max(0, total - paid);
		const first = L.first || cm,
			end = nextM(first, Math.max(1, +L.months || 1) - 1);
		// Months up to now show what you really paid. Later months share what is left evenly.
		const sch = {};
		mine.forEach((r) => (sch[mo(r.d)] = (sch[mo(r.d)] || 0) + r.amt));
		const remaining = Math.max(
			0,
			total -
				before -
				sum(
					mine.filter((r) => mo(r.d) <= cm),
					(r) => r.amt,
				),
		);
		const s0 = first > nextM(cm, 1) ? first : nextM(cm, 1),
			cnt = monthsBetween(s0, end) + 1;
		if (remaining > 0 && cnt > 0)
			for (let i = 0, m = s0; i < cnt; i++, m = nextM(m, 1))
				sch[m] = remaining / cnt;
		return {
			L,
			total,
			added,
			paid,
			owed,
			pct: total ? paid / total : 0,
			first,
			end,
			sch,
			overdue: remaining > 0 && cnt <= 0 ? remaining : 0,
			next: cnt > 0 ? remaining / cnt : 0,
		};
	});
}

// ---- expense categories ------------------------------------------------------
// Entries are ledger rows "Expense: <category>". Each category has a budget used for months without entries.
const EXP = "Expense: ";
const ecats = () => D.ecat || [];
// "Living, not itemised" is the mother of these categories. Its total is its own entries plus theirs; the money-out totals
// still add each entry once, so nothing is counted twice.
const LIVING = "Living, not itemised";
const LIVING_SUBS = [
	"Rent & utilities",
	"Groceries",
	"Restaurant & snacks",
	"Transport",
];
const inLiving = (name) => name === LIVING || LIVING_SUBS.includes(name);
// Words in a note that point to a category (fish, rickshaw, bill ...). Used by the expense form, the Excel import and
// "move out of Living".
const CAT_RULES = [
	[
		"Rent & utilities",
		/rent|electric|elect|bill|\bgas\b|water|internet|wifi|utilit/i,
	],
	["Medical", /medic|doctor|pharmac|hospital/i],
	[
		"Groceries",
		/grocer|fish|rice|vegetable|veggie|egg|meat|chicken|beef|fruit|milk|bazar|market|swapno|potato|onion/i,
	],
	[
		"Restaurant & snacks",
		/snack|\btea\b|coffee|restaurant|lunch|dinner|breakfast|biryani|juice|fuchka|cake|burger|pizza|food/i,
	],
	[
		"Transport",
		/transport|rickshaw|\bbus\b|\bcng\b|uber|pathao|fuel|petrol|taxi|train|fare/i,
	],
	["Shopping", /shopping|cloth|dress|shoe|skincare|cosmetic|product/i],
];
const catFromNote = (note, names) => {
	const hit = CAT_RULES.find(
		([c, re]) => (!names || names.includes(c)) && re.test(note || ""),
	);
	return hit ? hit[0] : "";
};
// Chart helpers. Living's lines sit together (its own not-itemised part last) and share one deep violet family;
// every other category takes the next palette colour, skipping violet.
const LIVING_TONES = ["#4c35a8", "#6a4bd1", "#7f5be0", "#9570ea", "#a98af0"];
const groupLiving = (ent) => [
	...ent.filter((e) => !inLiving(e[0])),
	...ent.filter((e) => inLiving(e[0]) && e[0] !== LIVING),
	...ent.filter((e) => e[0] === LIVING),
];
const catColors = (names) => {
	const rest = PAL.filter((_, i) => i !== 3),
		fam = [...LIVING_SUBS, LIVING];
	let k = 0;
	return names.map((n) =>
		inLiving(n) ? LIVING_TONES[fam.indexOf(n)] : rest[k++ % rest.length],
	);
};
// Is the budget of category e due in month m? Every N months, counted from its first month (or from the plan start).
function ecatDue(e, m, ps) {
	const n = Math.max(1, +e.every_n || 1);
	if (e.start_m && m < e.start_m) return false;
	return ((monthsBetween(e.start_m || ps, m) % n) + n) % n === 0;
}
const ecatPred = (e, m, ps) => (ecatDue(e, m, ps) ? +e.monthly || 0 : 0);

// ---- other earning and one month at a glance --------------------------------
// Promo spend above what the investors pay for is charged to your cash. Promo is paid in advance: the money for
// the days it runs in month M leaves your cash promoLead months earlier (Settings, default 1).
//   paid(m)     = cash you pay in month m (for promo that runs promoLead months later)
//   paid.run(m) = promo that RUNS in month m (the days you entered spend for); it was paid earlier
function promoChargeFn() {
	const c = W.cfg,
		promoM = {};
	D.daily.forEach(
		(r) =>
			(promoM[mo(r.d)] = (promoM[mo(r.d)] || 0) + (r.web || 0) + (r.push || 0)),
	);
	const lead =
		c.promoLead == null ? 1 : Math.max(0, Math.round(+c.promoLead || 0));
	const first =
		Object.keys(promoM)
			.filter((k) => promoM[k] > 0)
			.sort()[0] || null;
	const cum = (m) =>
		sum(
			Object.keys(promoM).filter((x) => x <= m),
			(x) => promoM[x],
		);
	// Promo is paid for with the money investors put in (loan-funded and other investors, not your own cash) from the first
	// promo month on. Only the promo above that money reaches your cash. This is why the expense no longer jumps by the
	// whole promo bill when the investors have already paid for it.
	const funded = (m) =>
		first
			? ledSum(
					(r) =>
						/^Invest/.test(r.cat) &&
						!isMine(r.cat, "Invest: ") &&
						mo(r.d) >= first &&
						mo(r.d) <= m,
				)
			: 0;
	const extra = +c.promoBudget || 0,
		memo = {};
	const over = (m) => {
		if (!first || m < first) return 0;
		if (memo[m] != null) return memo[m];
		let o = 0;
		for (let k = first; k <= m; k = nextM(k, 1))
			o = Math.max(o, cum(k) - extra - funded(nextM(k, -lead)));
		return (memo[m] = o);
	};
	const run = (m) => over(m) - over(nextM(m, -1));
	const paid = (m) => run(nextM(m, lead));
	paid.run = run;
	paid.lead = lead;
	return paid;
}

// Expected other earning for a month: the sources you set on the Other earning tab.
// With no sources yet it falls back to the old estimate (the apps are bd% of your income, the rest is other).
function otherPred(m, appsShare) {
	const S = D.osrc || [];
	if (S.length)
		return sum(
			S.filter((s) => (!s.from_m || s.from_m <= m) && (!s.to_m || s.to_m >= m)),
			(s) => +s.monthly || 0,
		);
	return (appsShare * (1 - W.cfg.bd)) / (W.cfg.bd || 1);
}

// One month at a glance, predicted and actual.
//   Investment return (money back from what you invested) is money in, NOT earning.
//   Earning = your profit from the apps (apps) + other earning (other).
function monthView(m) {
	const c = W.cfg,
		k = calc(),
		me = c.me,
		li = loanInfo(),
		r = k.rows.find((x) => x.m === m);
	const act = (cat) => ledSum((x) => x.cat === cat && mo(x.d) === m);
	const ps = c.planStart || mo(today()),
		known = new Set(ecats().map((e) => e.name));
	const lines = ecats().map((e) => ({
		label: e.name,
		pred: ecatPred(e, m, ps),
		act: act(EXP + e.name),
	}));
	const stray = ledSum(
		(x) =>
			x.cat.startsWith(EXP) &&
			!known.has(x.cat.slice(EXP.length)) &&
			mo(x.d) === m,
	);
	if (stray) lines.push({ label: "No category", pred: 0, act: stray });
	const lg = lines.filter((l) => inLiving(l.label)),
		living = { pred: sum(lg, (l) => l.pred), act: sum(lg, (l) => l.act) };
	const pc = promoChargeFn(),
		promo = pc(m),
		promoRun = pc.run(m);
	const predRet = r ? r.pmE : 0,
		predApps = r ? r.fmE : 0,
		actRet = act("Return: " + me),
		actApps = act("Profit share: " + me);
	const predOther = otherPred(m, predRet + predApps),
		actOther = act("Other income");
	const predLoans = sum(li, (x) =>
			x.first <= m && m <= x.end ? x.total / Math.max(1, +x.L.months || 1) : 0,
		),
		actLoans = act("Loan repayment");
	const predExp = sum(lines, (l) => l.pred) + promo,
		actExp = sum(lines, (l) => l.act) + promo;
	const actNl = act("New loan"),
		actOwn = act("Invest: " + me);
	const predEarn = predApps + predOther,
		actEarn = actApps + actOther;
	const predIn = predRet + predEarn,
		actIn = actRet + actEarn + actNl;
	return {
		m,
		lines,
		living,
		promo,
		promoRun,
		promoLead: pc.lead,
		predRet,
		actRet,
		predApps,
		actApps,
		predOther,
		actOther,
		predEarn,
		actEarn,
		predIn,
		actIn,
		actNl,
		actOwn,
		predExp,
		actExp,
		predLoans,
		actLoans,
		predLeft: predIn - predExp - predLoans,
		actLeft: actIn - actExp - actLoans - actOwn,
		platform: r ? r.earn : 0,
	};
}

// ---- monthly plan ------------------------------------------------------------
// Money in and out for each plan month. Actual ledger numbers are used where they exist,
// otherwise the forecast. Answers: can the cash cover the loans?
function planCalc() {
	const c = W.cfg,
		k = calc(),
		li = loanInfo(),
		cm = mo(today()),
		me = c.me;
	const start = c.planStart || cm,
		N = Math.max(1, +c.planMonths || 13),
		known = new Set(ecats().map((e) => e.name));
	const promoCh = promoChargeFn();
	const months = [];
	let run = +c.open || 0,
		low = Infinity,
		firstNeg = null;
	for (let i = 0; i < N; i++) {
		const m = nextM(start, i);
		const act = (cat, g) =>
			ledSum((x) => x.cat === cat && mo(x.d) === m && (!g || grpOf(x) === g));
		const has = (cat) => D.led.some((x) => x.cat === cat && mo(x.d) === m);
		// Per group: what you really received this month, otherwise the forecast.
		let pool = 0,
			prof = 0;
		for (const g of Object.keys(k.G)) {
			const r = k.G[g].rows.find((x) => x.m === m),
				pa = act("Return: " + me, g),
				fa = act("Profit share: " + me, g);
			pool += pa > 0 ? pa : r ? r.pm : 0;
			prof += fa > 0 ? fa : r ? r.fm : 0;
		}
		const oiA = act("Other income"),
			oi = oiA > 0 ? oiA : otherPred(m, pool + prof);
		const nl = act("New loan"),
			moneyIn = pool + prof + oi + nl;
		const line = (cat, fc) => (m < cm ? act(cat) : has(cat) ? act(cat) : fc);
		// One line per expense category: what you recorded, otherwise its budget when it is due.
		const exp = {};
		for (const e of ecats())
			exp[e.name] = line(EXP + e.name, ecatPred(e, m, start));
		const stray = ledSum(
			(x) =>
				x.cat.startsWith(EXP) &&
				!known.has(x.cat.slice(EXP.length)) &&
				mo(x.d) === m,
		);
		if (stray) exp["No category"] = stray;
		const promoCharge = promoCh(m);
		const expTotal = sum(Object.values(exp), (x) => x) + promoCharge;
		const mv = monthView(m);
		// This month: what you paid so far, or the instalment still due if that is more (cash cannot go below zero).
		const loans =
			m < cm
				? act("Loan repayment")
				: m === cm
					? Math.max(act("Loan repayment"), mv.predLoans)
					: sum(li, (x) => x.sch[m] || 0);
		const own = act("Invest: " + me);
		const moneyOut = expTotal + loans + own,
			left = moneyIn - moneyOut;
		run += left;
		if (run < low) low = run;
		if (run < 0 && !firstNeg) firstNeg = m;
		months.push({
			m,
			pool,
			prof,
			oi,
			nl,
			moneyIn,
			exp,
			promoCharge,
			expTotal,
			loans,
			own,
			moneyOut,
			left,
			run,
			mv,
		});
	}
	const last = months[months.length - 1].m;
	const verdict = firstNeg
		? `Not affordable: cash goes negative from ${firstNeg}. Extra money needed by ${last}: ${f(-low)}`
		: `Affordable: cash stays above zero through ${last}. Lowest balance: ${f(low)}`;
	return { months, ok: !firstNeg, verdict, low, firstNeg };
}

// ---- predicted vs actual ---------------------------------------------------
// "Predicted" is the saved baseline forecast (imported, or frozen from Settings).
function compareCalc() {
	const c = W.cfg;
	const bkey = new Map(D.base.map((r) => [r.d + "|" + r.app, r.rev]));
	const days = {},
		byGM = {};
	D.base.forEach((r) => {
		const g = c.appGroup[r.app],
			m = mo(r.d);
		(days[g + "|" + m] = days[g + "|" + m] || new Set()).add(r.d);
		byGM[g + "|" + m] = (byGM[g + "|" + m] || 0) + r.rev;
	});
	const full = (g, m) =>
		days[g + "|" + m] && days[g + "|" + m].size >= monthDays(m);
	const months = [
		...new Set([
			...D.base.map((r) => mo(r.d)),
			...D.daily.filter((r) => r.rev != null).map((r) => mo(r.d)),
		]),
	].sort();
	const rows = months.map((m) => {
		const act = D.daily.filter((r) => r.rev != null && mo(r.d) === m);
		const pred = sum(act, (r) => bkey.get(r.d + "|" + r.app) || 0),
			actual = sum(act, (r) => r.rev);
		const byApp = c.apps.map((a) => {
			const x = act.filter((r) => r.app === a);
			return {
				a,
				p: sum(x, (r) => bkey.get(r.d + "|" + a) || 0),
				v: sum(x, (r) => r.rev),
			};
		});
		// Earning received: last month's baseline revenue x your platform share, per group.
		let ep = 0,
			ok = true;
		for (const g of groupNames()) {
			if (!c.apps.some((a) => c.appGroup[a] === g)) continue;
			const src = nextM(m, -(+c.groups[g].lag || 0));
			if (full(g, src)) ep += byGM[g + "|" + src] * c.groups[g].share;
			else ok = false;
		}
		const ea = ledSum((r) => r.cat === "Earning (received)" && mo(r.d) === m);
		return {
			m,
			days: new Set(act.map((r) => r.d)).size,
			pred,
			actual,
			byApp,
			ep: ok ? ep : null,
			ea: ea || null,
			hasBase: pred > 0,
		};
	});
	return { rows };
}
