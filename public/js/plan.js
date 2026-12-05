"use strict";
/* Monthly plan (can the cash cover the loans?) and predicted vs actual. */

let pvaMonth = "";

function plan() {
	const p = planCalc(),
		cm = mo(today());
	// Living is shown as a total, with its own lines indented underneath. The money-out total below counts each line once.
	const names = ecats().map((e) => e.name),
		kids = [
			...LIVING_SUBS.filter((n) => names.includes(n)),
			...(names.includes(LIVING) ? [LIVING] : []),
		];
	const lines = [
		...names.filter((n) => !inLiving(n)),
		...(kids.length ? ["\u0000living", ...kids] : []),
		...(p.months.some((x) => x.exp["No category"]) ? ["No category"] : []),
	];
	const cur = (x) => (x.m === cm ? " cur" : "");
	// Predicted and actual for each month. A month after this one has no actual yet. The balance is the plan: actual where it
	// has happened, forecast after.
	const cell = (v, x, future) =>
		`<td class="${v < 0 ? "neg" : ""}${cur(x)}">${future && !v ? "—" : f(v)}`;
	const row = (label, fn, cls = "", hide) =>
		hide && !p.months.some((x) => fn(x).some((v) => v))
			? ""
			: `<tr class="${cls}"><td>${label}${p.months
					.map((x) => {
						const [a, b] = fn(x);
						return cell(a, x) + cell(b, x, x.m > cm);
					})
					.join("")}</tr>`;
	const sec = (t) =>
		`<tr class=sec><td>${t}${p.months.map((x) => `<td class="${cur(x).trim()}"><td class="${cur(x).trim()}">`).join("")}</tr>`;
	const line = (l) => {
		if (l === "\u0000living")
			return row(
				"<b>Living, total</b>",
				(x) => [x.mv.living.pred, x.mv.living.act],
				"grp",
			);
		const kid = kids.includes(l);
		return row(
			kid
				? "<span class=ind>" + (l === LIVING ? "Not itemised" : l) + "</span>"
				: l,
			(x) => {
				const e = x.mv.lines.find((y) => y.label === l);
				return e ? [e.pred, e.act] : [0, 0];
			},
			kid ? "kid" : "",
		);
	};
	const life = p.months.find((x) => x.mv.promoRun);
	return `<div class="hero ${p.ok ? "" : "bad"}"><h2>${esc(p.verdict)}</h2><small>Predicted is the forecast and your category budgets. Actual is what you recorded. Months up to now use the actual numbers for the balance, later months use the forecast. Investment return is your own money coming back: money in, not earning. Change the start month and number of months in Settings.</small></div>
<div class=c><b>Cash balance by month</b><div class=ch><canvas id=c6></canvas></div><small>Tap a month for its details below.</small></div>
<div class="c w"><b>Monthly plan (BDT)</b><table class="plan pa n"><tr><th rowspan=2>${p.months.map((x) => `<th colspan=2 class="${cur(x).trim()}">${x.m}${x.m === cm ? " · now" : ""}`).join("")}</tr>
<tr>${p.months.map((x) => `<th class="sub${cur(x)}">Predicted<th class="sub${cur(x)}">Actual`).join("")}</tr>
${sec("Money in")}${row("Investment return <small>(not earning)</small>", (x) => [x.mv.predRet, x.mv.actRet])}${row("Earning from BDApps", (x) => [x.mv.predApps, x.mv.actApps])}${row("Earning from other sources", (x) => [x.mv.predOther, x.mv.actOther])}${row("New loan cash kept", (x) => [0, x.mv.actNl], "", 1)}${row("Total money in", (x) => [x.mv.predIn, x.mv.actIn], "tot")}
${sec("Money out")}${lines.map(line).join("")}${row("Promotion paid <small>(for the run " + (life || p.months[0]).mv.promoLead + " month later)</small>", (x) => [x.promoCharge, x.promoCharge])}${row("Promotion running <small>(paid earlier, not counted here)</small>", (x) => [x.mv.promoRun, x.mv.promoRun], "mut", 1)}${row("Loan instalments", (x) => [x.m === cm ? x.loans : x.mv.predLoans, x.mv.actLoans])}${row("Own money invested", (x) => [0, x.mv.actOwn], "", 1)}${row("Total money out", (x) => [x.mv.predExp + x.mv.predLoans, x.mv.actExp + x.mv.actLoans + x.mv.actOwn], "tot")}
${row("Left over (+) / short (−)", (x) => [x.mv.predLeft, x.mv.actLeft], "tot")}
<tr class=tot><td>Cash balance in the plan${p.months.map((x) => `<td colspan=2 class="${x.run < 0 ? "neg" : ""}${cur(x)}" style="text-align:center">${f(x.run)}`).join("")}</tr></table></div>`;
}

function compare() {
	const cr = compareCalc().rows.filter((r) => r.hasBase || r.actual);
	if (!D.base.length)
		return `<div class=c><b>Predicted vs actual</b><p>No baseline forecast is saved yet. Import your Excel file (it carries the Baseline sheet), or save today's forecast as the baseline from Settings, and this table will compare it with what really happened.</p></div>`;
	const sel =
		cr.find((r) => r.m == pvaMonth) ||
		cr.filter((r) => r.hasBase).slice(-1)[0] ||
		cr[0];
	const v = (a, b) => (b == null || a == null ? "" : f(a - b));
	return `<div class="c w"><b>Predicted vs actual revenue</b><br><small>Only days where you entered an actual are compared, so a month in progress is fair.</small>
<table class=n><tr><th>Month<th>Days<th>Predicted<th>Actual<th>Variance<th>%<th>Earning predicted<th>Earning received<th>Variance</tr>
${cr.map((r) => `<tr style="cursor:pointer${sel && r.m == sel.m ? ";font-weight:700" : ""}" onclick="pvaMonth='${r.m}';render()"><td>${r.m}<td>${r.days}<td>${f(r.pred)}<td>${f(r.actual)}<td class="${r.actual - r.pred < 0 ? "neg" : ""}">${v(r.actual, r.pred)}<td>${r.pred ? pct((r.actual - r.pred) / r.pred) : ""}<td>${r.ep == null ? "" : f(r.ep)}<td>${r.ea == null ? "" : f(r.ea)}<td>${r.ep == null || r.ea == null ? "" : v(r.ea, r.ep)}</tr>`).join("")}</table></div>
${sel ? `<div class="c w"><b>${sel.m} by app</b> <small>tap a month above to change</small><table class=n><tr><th>App<th>Predicted<th>Actual<th>Variance<th>%</tr>${sel.byApp.map((x) => `<tr><td>${esc(x.a)}<td>${f(x.p)}<td>${f(x.v)}<td class="${x.v - x.p < 0 ? "neg" : ""}">${f(x.v - x.p)}<td>${x.p ? pct((x.v - x.p) / x.p) : ""}</tr>`).join("")}</table></div>` : ""}
<div class=c><b>Predicted vs actual by month</b><div class=ch><canvas id=c8></canvas></div></div>`;
}

function chartsPlan() {
	const p = planCalc();
	mk(
		"c6",
		"bar",
		{
			labels: p.months.map((x) => x.m),
			datasets: [
				{
					label: "Cash balance",
					data: p.months.map((x) => x.run),
					backgroundColor: p.months.map((x) => (x.run < 0 ? PAL[4] : PAL[0])),
					borderRadius: 4,
				},
			],
		},
		{ plugins: { legend: { display: false } } },
	);
}

function chartsPva() {
	const cr = compareCalc().rows.filter((r) => r.pred > 0);
	mk("c8", "bar", {
		labels: cr.map((r) => r.m),
		datasets: [
			{
				label: "Predicted",
				data: cr.map((r) => r.pred),
				backgroundColor: PAL[2],
				borderRadius: 4,
			},
			{
				label: "Actual",
				data: cr.map((r) => r.actual),
				backgroundColor: PAL[9],
				borderRadius: 4,
			},
		],
	});
}
