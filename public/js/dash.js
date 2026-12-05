"use strict";
/* Main dashboard, in this order: this month (predicted and actual earning and expense),
   the 12-month plan, BDApps, other earning, then cash, spending and loans.
   BDApps and the Agency are parts of the picture, not the whole of it. */

let rng = 30;

const fmtK = (v) =>
	(v < 0 ? "−" : "") +
	(Math.abs(v) >= 1000
		? (Math.abs(v) / 1000).toFixed(Math.abs(v) >= 100000 ? 0 : 1) + "k"
		: f(Math.abs(v)));
const tile = (l, v, s, ratio, bad) =>
	`<div><small>${l}</small><div class="n ${v < 0 ? "neg" : ""}">${bdt(v)}</div>${ratio == null ? "" : `<div class=bar><i class="${bad ? "bad" : ""}" style="width:${Math.min(100, Math.max(0, ratio * 100))}%"></i></div>`}<small>${s}</small></div>`;
const monthTitle = (m) =>
	new Date(m + "-15T00:00:00").toLocaleDateString("en-GB", {
		month: "long",
		year: "numeric",
	});
const sh = (title, sub, btn) =>
	`<div class=sh><div><h2>${title}</h2>${sub ? "<small>" + sub + "</small>" : ""}</div>${btn || ""}</div>`;

// A line of the month table. kind 'in': below plan is bad. kind 'out': above plan is bad.
const dRow = (label, p, a, kind, cls = "") => {
	const d = a - p,
		bad = kind === "in" ? d < 0 : d > 0;
	return `<tr class="${cls}"><td>${label}<td>${f(p)}<td>${f(a)}<td class="${d && bad ? "neg" : ""}">${d > 0 ? "+" : d < 0 ? "−" : ""}${f(Math.abs(d))}</tr>`;
};

function dash() {
	if (!D.daily.length && !D.led.length) {
		return `<div class=c><h3>Start here</h3><p>Nothing is recorded yet. Add your first earning or expense, or bring in your Excel file.</p>
<button onclick="go('other')">Add earning</button> <button class=g onclick="go('exp')">Add expense</button> <button class=g onclick="goBd('daily')">Enter app revenue</button> <button class=g onclick="go('set')">Import from Excel</button></div>`;
	}
	const cm = mo(today());
	return (
		thisMonth(cm) +
		twelve() +
		sh(
			"BDApps",
			"App revenue, your share and the investors behind the apps.",
			`<button class=g onclick="goBd('over')">Open BDApps</button>`,
		) +
		bdSummary() +
		otherSection(cm) +
		cashSection()
	);
}

// "Predicted X" under a number, with a bar for actual / predicted. For money out, going over turns the bar red.
const pa = (label, p, a, out, extra) =>
	tile(
		label,
		a,
		"Predicted " + bdt(p) + (extra ? " · " + extra : ""),
		p > 0 ? a / p : null,
		out && a > p,
	);

function thisMonth(cm) {
	const v = monthView(cm),
		k = calc();
	const left =
		Math.max(0, v.predExp - v.actExp) + Math.max(0, v.predLoans - v.actLoans); // still to pay this month
	const cash =
		k.cash >= left
			? `Covers the ${bdt(left)} still to pay this month`
			: `Short by ${bdt(left - k.cash)} for what is still to pay`;
	const lead = v.promoLead,
		paidIn = mlabel(nextM(cm, -lead));
	const promoNote =
		v.promoRun || v.promo
			? `<div class=note style="margin-bottom:12px"><b>Promotion.</b> ${v.promoRun ? `${bdt(v.promoRun)} is running this month` + (lead ? `. It was paid in ${paidIn}, so it is in ${mlabel(nextM(cm, -lead), 1)}’s expense, not this month’s.` : " and is paid this month.") : "Nothing is running this month."}${v.promo && lead ? ` Paid this month for ${mlabel(nextM(cm, lead))}: ${bdt(v.promo)} (included in the expense below).` : ""}</div>`
			: "";
	return `${sh(monthTitle(cm), "Predicted comes from the forecast and your budgets. Actual is what you have recorded so far.")}
<div class=stats>${tile("Cash in hand", k.cash, cash)}${pa("Investment return", v.predRet, v.actRet, false, "still to recover " + bdt(k.outstanding))}${pa("Earning from BDApps", v.predApps, v.actApps)}${pa("Earning from other sources", v.predOther, v.actOther)}${pa("Expense", v.predExp, v.actExp, true)}${pa("Loan instalments", v.predLoans, v.actLoans, true)}</div>
<small style="display:block;margin:8px 2px 12px">Investment return is your own money coming back, so it is money in but not earning. Earning is your profit from the apps plus other sources.</small>
${promoNote}
<div class=cols><div class=c><b>Predicted vs actual</b><div class=ch><canvas id=c13></canvas></div></div><div class=c><b>Expense by line</b><div class="ch tall"><canvas id=c14></canvas></div></div></div>`;
}

// Last month, this month and next month: predicted and actual side by side.
function twelve() {
	const pl = planCalc(),
		li = loanInfo(),
		k = calc(),
		cm = mo(today()),
		ms = [nextM(cm, -1), cm, nextM(cm, 1)];
	const low = Math.min(...pl.months.map((x) => x.run)),
		lastM = mlabel(pl.months[pl.months.length - 1].m);
	const head = pl.ok
		? `Cash covers every month through ${lastM}.`
		: `Cash runs short from ${mlabel(pl.firstNeg)}.`;
	const sub = pl.ok
		? `Lowest balance in the plan: ${bdt(pl.low)}.`
		: `Extra money needed by ${lastM}: ${bdt(-pl.low)}.`;
	const mvs = ms.map((m) => monthView(m)),
		run = ms.map((m) => (pl.months.find((x) => x.m === m) || {}).run);
	// One row: predicted and actual for each of the three months. Next month has no actual yet.
	const row = (label, fn, cls = "") =>
		`<tr class="${cls}"><td>${label}${mvs
			.map((v, i) => {
				const [p, a] = fn(v),
					cur = ms[i] === cm ? " cur" : "";
				return `<td class="${p < 0 ? "neg" : ""}${cur}">${f(p)}<td class="${a < 0 ? "neg" : ""}${cur}">${ms[i] > cm && !a ? "—" : f(a)}`;
			})
			.join("")}</tr>`;
	return `${sh("The plan", "Last month, this month and next month. The whole plan is on the Plan tab.")}
<div class="hero ${pl.ok ? "" : "bad"}"><div class=hd><div><h2>${esc(head)}</h2><small>${esc(sub)}</small></div><button class=g onclick="go('plan')">Open the plan</button></div>
<div class=rw>${pl.months.map((x) => `<div onclick="go('plan')" title="Open the plan" style="cursor:pointer" class="rc ${x.run < 0 ? "neg" : ""} ${x.run === low ? "low" : ""}"><small>${mlabel(x.m, 1)}</small><b>${fmtK(x.run)}</b></div>`).join("")}</div></div>
<div class=stats>${tile("Lowest balance in plan", pl.low, mlabel(pl.months.find((x) => x.run === low).m))}${tile(
		"Loans still owed",
		sum(li, (x) => x.owed),
		"all loans",
	)}${tile(
		"Loan instalments next month",
		sum(li, (x) => x.sch[nextM(cm, 1)] || 0),
		mlabel(nextM(cm, 1)),
	)}${tile("Still to recover", k.outstanding, "investment return, all investors")}</div>
<div class="c w"><table class="plan pa n"><tr><th rowspan=2>${ms.map((m) => `<th colspan=2 class="${m === cm ? "cur" : ""}">${mlabel(m)}${m === cm ? " · now" : ""}`).join("")}</tr>
<tr>${ms.map((m) => `<th class="sub${m === cm ? " cur" : ""}">Predicted<th class="sub${m === cm ? " cur" : ""}">Actual`).join("")}</tr>
${row("Investment return <small>(money in)</small>", (v) => [v.predRet, v.actRet])}${row("Earning from BDApps", (v) => [v.predApps, v.actApps])}${row("Earning from other sources", (v) => [v.predOther, v.actOther])}
${row("Expense", (v) => [v.predExp, v.actExp])}${row("Loan instalments", (v) => [v.predLoans, v.actLoans])}${row("Left over (+) / short (−)", (v) => [v.predLeft, v.actLeft], "tot")}
<tr class=tot><td>Cash balance in the plan${ms.map((m, i) => `<td colspan=2 class="${run[i] < 0 ? "neg" : ""}${m === cm ? " cur" : ""}" style="text-align:center">${run[i] == null ? "" : f(run[i])}`).join("")}</tr></table></div>`;
}

function otherSection(cm) {
	const v = monthView(cm),
		by = otherBySource(cm);
	return `${sh("Other earning", "Money that does not come from the apps.", `<button class=g onclick="go('other')">Open Other earning</button>`)}
<div class=stats>${tile("Predicted this month", v.predOther, (D.osrc || []).length ? "from your sources" : "estimate from Settings")}${tile("Recorded this month", v.actOther, "so far")}${tile(
		"Last 3 months",
		sum([1, 2, 3], (i) => sum(otherRows(nextM(cm, -i)), (r) => r.amt)),
		"recorded",
	)}</div>
<div class=split><div class=c><b>Predicted and recorded by month</b><div class=ch><canvas id=c9></canvas></div></div><div class=c><b>Add earning</b>${earnForm("d")}</div></div>
${by.length ? `<div class="c w"><b>${monthTitle(cm)}: by source</b><table class=n><tr><th>Source<th>Predicted<th>Recorded</tr>${by.map((x) => `<tr><td>${esc(x.name)}<td>${f(x.pred)}<td>${f(x.act)}</tr>`).join("")}</table></div>` : ""}`;
}

function cashSection() {
	const li = loanInfo();
	return `${sh("Cash, spending and loans")}
<div class=cols><div class=c><b>Cash in and out</b><div class=ch><canvas id=c5></canvas></div></div><div class=c><b>Spending, last 30 days</b><div class=ch><canvas id=c4></canvas></div></div></div>
<div class="c w" style=margin-top:16px><div class=hd><b>Loans</b><button class=g onclick="go('loans')">Open Loans</button></div>
<table class=n><tr><th>Loan<th>Still owed<th>Repaid<th>Next instalment<th>Last month</tr>${li.map((x) => `<tr><td>${esc(x.L.name)}<td>${f(x.owed)}<td><div class=rg>${ring(x.pct, x.pct >= 1 ? "var(--in)" : "var(--actual)", 1)}<small>${pct(x.pct)}</small></div><td>${f(x.next)}<td>${x.end}</tr>`).join("") || "<tr><td colspan=5>No loans yet</tr>"}</table></div>`;
}

// Click a bar to open the screen behind it.
function chartsMonth() {
	const v = monthView(mo(today())),
		col = [PAL[2], PAL[9]];
	const open = {
		"Investment return": () => goBd("invest"),
		"BDApps earning": () => goBd("over"),
		"Other earning": () => go("other"),
		Expense: () => go("exp"),
		Loans: () => go("loans"),
		"Left over": () => go("plan"),
	};
	mk(
		"c13",
		"bar",
		{
			labels: Object.keys(open),
			datasets: [
				{
					label: "Predicted",
					data: [
						v.predRet,
						v.predApps,
						v.predOther,
						v.predExp,
						v.predLoans,
						v.predLeft,
					],
					backgroundColor: col[0],
					borderRadius: 4,
				},
				{
					label: "Actual",
					data: [
						v.actRet,
						v.actApps,
						v.actOther,
						v.actExp,
						v.actLoans,
						v.actLeft,
					],
					backgroundColor: col[1],
					borderRadius: 4,
				},
			],
		},
		{},
		(p) => open[p.label](),
	);
	// The ten biggest lines (categories, promo, loans), biggest first.
	// Living comes as one total with its own lines right under it (marked with an arrow).
	const kids = v.lines
		.filter((l) => inLiving(l.label) && (l.pred || l.act))
		.sort((a, b) => Math.max(b.pred, b.act) - Math.max(a.pred, a.act))
		.map((l) => [
			"↳ " + (l.label === LIVING ? "Not itemised" : l.label),
			l.pred,
			l.act,
		]);
	const top = [
		...v.lines
			.filter((l) => !inLiving(l.label))
			.map((l) => [l.label, l.pred, l.act]),
		["Living, total", v.living.pred, v.living.act],
		["Promo", v.promo, v.promo],
		["Loan instalments", v.predLoans, v.actLoans],
	]
		.filter((x) => x[1] || x[2])
		.sort((a, b) => Math.max(b[1], b[2]) - Math.max(a[1], a[2]))
		.slice(0, 6);
	const L = top.flatMap((x) => (x[0] === "Living, total" ? [x, ...kids] : [x]));
	mk(
		"c14",
		"bar",
		{
			labels: L.map((x) => x[0]),
			datasets: [
				{
					label: "Predicted",
					data: L.map((x) => x[1]),
					backgroundColor: col[0],
					borderRadius: 4,
				},
				{
					label: "Actual",
					data: L.map((x) => x[2]),
					backgroundColor: col[1],
					borderRadius: 4,
				},
			],
		},
		{ indexAxis: "y", scales: { y: { ticks: { autoSkip: false } } } },
		(p) => {
			if (p.label === "Loan instalments") return go("loans");
			if (p.label === "Promo") return goBd("promo");
			xf.m = "";
			xf.c =
				p.label === "Living, total"
					? "Living"
					: p.label.startsWith("↳ ")
						? p.label.slice(2) === "Not itemised"
							? LIVING
							: p.label.slice(2)
						: p.label;
			go("exp");
		},
	);
}

function chartsDash() {
	chartsMonth();
	chartsBdRevenue();
	chartsOther();
	const t = today(),
		cm = mo(t),
		me = W.cfg.me;
	const isIn = (r) =>
		/^(Other income|New loan)$/.test(r.cat) ||
		r.cat == "Return: " + me ||
		r.cat == "Profit share: " + me;
	const isOut = (r) =>
		/^(Expense|Loan repayment)/.test(r.cat) || r.cat == "Invest: " + me;
	const ms = [...Array(6)].map((_, i) => nextM(cm, i - 5)),
		sm = (fn, m) =>
			sum(
				D.led.filter((r) => fn(r) && mo(r.d) == m),
				(r) => r.amt,
			);
	mk(
		"c5",
		"bar",
		{
			labels: ms,
			datasets: [
				{
					label: "Money in",
					data: ms.map((m) => sm(isIn, m)),
					backgroundColor: PAL[0],
					borderRadius: 4,
				},
				{
					label: "Money out",
					data: ms.map((m) => sm(isOut, m)),
					backgroundColor: PAL[4],
					borderRadius: 4,
				},
			],
		},
		{},
		() => go("plan"),
	);
	const o = {};
	D.led
		.filter((r) => r.d > add(t, -30) && /^(Expense|Loan repayment)/.test(r.cat))
		.forEach((r) => {
			const k = r.cat.replace("Expense: ", "");
			o[k] = (o[k] || 0) + r.amt;
		});
	const oe = groupLiving(Object.entries(o));
	mk(
		"c4",
		"doughnut",
		{
			labels: oe.map((x) => x[0]),
			datasets: [
				{
					data: oe.map((x) => x[1]),
					backgroundColor: catColors(oe.map((x) => x[0])),
					borderWidth: 0,
				},
			],
		},
		{ cutout: "62%" },
		(p) => {
			if (/^Loan repayment/.test(p.label)) return go("loans");
			xf.m = "";
			xf.c = p.label;
			go("exp");
		},
	);
}
