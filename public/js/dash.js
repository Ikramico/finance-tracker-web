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
const tile = (l, v, s, ratio) =>
	`<div><small>${l}</small><div class="n ${v < 0 ? "neg" : ""}">${bdt(v)}</div>${ratio == null ? "" : `<div class=bar><i style="width:${Math.min(100, Math.max(0, ratio * 100))}%"></i></div>`}<small>${s}</small></div>`;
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
<button onclick="go('other')">Add other earning</button> <button class=g onclick="go('led')">Add to the ledger</button> <button class=g onclick="goBd('daily')">Enter app revenue</button> <button class=g onclick="go('set')">Import from Excel</button></div>`;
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

function thisMonth(cm) {
	const v = monthView(cm),
		apps = (a, b) => `BDApps ${f(a)} · Other ${f(b)}`;
	const pct0 =
		v.predEarn > 0
			? Math.round((v.actEarn / v.predEarn) * 100) + "% of predicted. "
			: "";
	return `${sh(monthTitle(cm), "Predicted comes from the forecast and your monthly costs. Actual is what you have recorded so far.")}
<div class=stats>${tile("Predicted earning", v.predEarn, apps(v.predApps, v.predOther))}${tile("Actual earning", v.actEarn, pct0 + apps(v.actApps, v.actOther), v.predEarn > 0 ? v.actEarn / v.predEarn : 0)}${tile("Predicted expense", v.predExp, "loan instalments " + f(v.predLoans) + " on top")}${tile("Actual expense", v.actExp, "loans paid " + f(v.actLoans), v.predExp > 0 ? v.actExp / v.predExp : 0)}</div>
<div class=cols><div class=c><b>Predicted vs actual</b><div class=ch><canvas id=c13></canvas></div></div><div class=c><b>Expense by line</b><div class=ch><canvas id=c14></canvas></div></div></div>`;
}

function twelve() {
	const pl = planCalc(),
		k = calc(),
		li = loanInfo(),
		cm = mo(today());
	const low = Math.min(...pl.months.map((x) => x.run)),
		lastM = mlabel(pl.months[pl.months.length - 1].m);
	const head = pl.ok
		? `Cash covers every month through ${lastM}.`
		: `Cash runs short from ${mlabel(pl.firstNeg)}.`;
	const sub = pl.ok
		? `Lowest balance in the plan: ${bdt(pl.low)}.`
		: `Extra money needed by ${lastM}: ${bdt(-pl.low)}.`;
	const row = (label, fn, cls = "", hide) =>
		hide && !pl.months.some((x) => fn(x))
			? ""
			: `<tr class="${cls}"><td>${label}${pl.months.map((x) => '<td class="' + (fn(x) < 0 ? "neg" : "") + '">' + f(fn(x))).join("")}</tr>`;
	return `${sh("The plan, month by month", "Months up to now use what you really recorded.")}
<div class="hero ${pl.ok ? "" : "bad"}"><div class=hd><div><h2>${esc(head)}</h2><small>${esc(sub)}</small></div><button class=g onclick="go('plan')">Open the plan</button></div>
<div class=rw>${pl.months.map((x) => `<div class="rc ${x.run < 0 ? "neg" : ""} ${x.run === low ? "low" : ""}"><small>${mlabel(x.m, 1)}</small><b>${fmtK(x.run)}</b></div>`).join("")}</div></div>
<div class=stats>${tile("Cash balance", k.cash, "your money in minus out")}${tile("Lowest balance in plan", pl.low, mlabel(pl.months.find((x) => x.run === low).m))}${tile(
		"Loans still owed",
		sum(li, (x) => x.owed),
		"all loans",
	)}${tile(
		"Loan instalments next month",
		sum(li, (x) => x.sch[nextM(cm, 1)] || 0),
		mlabel(nextM(cm, 1)),
	)}${tile("Still to recover", k.outstanding, "all investors")}</div>
<div class="c w"><table class="plan n"><tr><th>${pl.months.map((x) => `<th${x.m == cm ? " style=color:var(--m)" : ""}>${x.m}`).join("")}</tr>
${row("BDApps earning (your share)", (x) => x.pool + x.prof)}${row("Other earning", (x) => x.oi)}${row("New loan cash kept", (x) => x.nl, "", 1)}${row("Expenses", (x) => x.expTotal)}${row("Loan instalments", (x) => x.loans)}${row("Own money invested", (x) => x.own, "", 1)}${row("Left over (+) / short (−)", (x) => x.left, "tot")}${row("Cash balance", (x) => x.run, "tot")}</table></div>`;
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
<div class=split><div class=c><b>Predicted and recorded by month</b><div class=ch><canvas id=c9></canvas></div></div>${otherForm()}</div>
${by.length ? `<div class="c w"><b>${monthTitle(cm)}: by source</b><table class=n><tr><th>Source<th>Predicted<th>Recorded</tr>${by.map((x) => `<tr><td>${esc(x.name)}<td>${f(x.pred)}<td>${f(x.act)}</tr>`).join("")}</table></div>` : ""}`;
}

function cashSection() {
	const li = loanInfo();
	return `${sh("Cash, spending and loans")}
<div class=cols><div class=c><b>Cash in and out</b><div class=ch><canvas id=c5></canvas></div></div><div class=c><b>Spending, last 30 days</b><div class=ch><canvas id=c4></canvas></div></div></div>
<div class="c w" style=margin-top:16px><div class=hd><b>Loans</b><button class=g onclick="go('loans')">Open Loans</button></div>
<table class=n><tr><th>Loan<th>Still owed<th>Repaid<th>Next instalment<th>Last month</tr>${li.map((x) => `<tr><td>${esc(x.L.name)}<td>${f(x.owed)}<td style=min-width:110px><div class=bar><i style="width:${Math.min(100, x.pct * 100)}%"></i></div><small>${pct(x.pct)}</small><td>${f(x.next)}<td>${x.end}</tr>`).join("") || "<tr><td colspan=5>No loans yet</tr>"}</table></div>`;
}

function chartsMonth() {
	const v = monthView(mo(today())),
		ax = {
			plugins: {
				tooltip: {
					callbacks: {
						label: (x) =>
							" " + x.dataset.label + ": " + f(x.parsed.x ?? x.parsed.y),
					},
				},
			},
		};
	const col = [PAL[2], PAL[0]];
	const lo = v.predEarn - v.predExp - v.predLoans,
		la = v.actEarn - v.actExp - v.actLoans;
	mk(
		"c13",
		"bar",
		{
			labels: ["BDApps", "Other earning", "Expense", "Loans", "Left over"],
			datasets: [
				{
					label: "Predicted",
					data: [v.predApps, v.predOther, v.predExp, v.predLoans, lo],
					backgroundColor: col[0],
					borderRadius: 4,
				},
				{
					label: "Actual",
					data: [v.actApps, v.actOther, v.actExp, v.actLoans, la],
					backgroundColor: col[1],
					borderRadius: 4,
				},
			],
		},
		ax,
	);
	const L = [
		...v.lines.map((l) => [l.label, l.pred, l.act]),
		["Promo", v.promo, v.promo],
		["Loans", v.predLoans, v.actLoans],
	].filter((x) => x[1] || x[2]);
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
		{ ...ax, indexAxis: "y" },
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
	mk("c5", "bar", {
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
	});
	const o = {};
	D.led
		.filter((r) => r.d > add(t, -30) && /^(Expense|Loan repayment)/.test(r.cat))
		.forEach((r) => {
			const k = r.cat.replace("Expense: ", "");
			o[k] = (o[k] || 0) + r.amt;
		});
	mk(
		"c4",
		"doughnut",
		{
			labels: Object.keys(o),
			datasets: [
				{ data: Object.values(o), backgroundColor: PAL, borderWidth: 0 },
			],
		},
		{ cutout: "62%" },
	);
}
