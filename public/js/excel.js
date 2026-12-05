"use strict";
/* Excel import and export, JSON backup and restore, baseline freezing. */

// SheetJS is only needed here, so it loads the first time you use import or export.
let xlsxLoading;
const ensureXLSX = () => {
	if (window.XLSX) return Promise.resolve(window.XLSX);
	return (xlsxLoading =
		xlsxLoading ||
		new Promise((ok, no) => {
			const s = document.createElement("script");
			s.src = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js";
			s.onload = () => ok(window.XLSX);
			s.onerror = () =>
				no(
					new Error(
						"Could not load the Excel library. Check your internet connection.",
					),
				);
			document.head.appendChild(s);
		}));
};

// Rows as arrays, always counting columns from A even when a sheet's used range starts further right.
const sheetRows = (X, ws) => {
	const rg = X.utils.decode_range(ws["!ref"] || "A1");
	return X.utils.sheet_to_json(ws, {
		header: 1,
		raw: true,
		defval: null,
		blankrows: true,
		range: { s: { r: 0, c: 0 }, e: rg.e },
	});
};
const serialDate = (s) =>
	new Date(Math.round((s - 25569) * 864e5)).toISOString().slice(0, 10);
const isNum = (v) => typeof v === "number" && Number.isFinite(v);

// Maps one Ledger row of the Excel model to this app's categories.
function mapLedger(cat, me, other) {
	cat = String(cat || "").trim();
	let m;
	if ((m = cat.match(/^Earning: (.+)$/)))
		return { cat: "Earning (received)", party: m[1].trim() };
	if (cat === "A invests (loan-funded)")
		return { cat: "Invest (loan-funded): " + me };
	if (cat === "A invests (own money)") return { cat: "Invest: " + me };
	if (cat === "Other investor invests") return { cat: "Invest: " + other };
	if (cat === "A: return investment received") return { cat: "Return: " + me };
	if (cat === "Other investor: return investment")
		return { cat: "Return: " + other };
	if (cat === "A: profit share received") return { cat: "Profit share: " + me };
	if (cat === "Other investor: profit share")
		return { cat: "Profit share: " + other };
	const OLD = {
		Living: "Living, not itemised",
		Medical: "Medical",
		Agency: "Business (agency, API, dues)",
		Tour: "Travel / tour",
		DPS: "Savings (DPS)",
		Other: "Other",
	};
	if ((m = cat.match(/^Expense: (Living|Medical|Agency|Tour|DPS|Other)$/)))
		return { cat: "Expense: " + OLD[m[1]] };
	if ((m = cat.match(/^Loan repayment: (.+)$/)))
		return { cat: "Loan repayment", party: m[1].trim() };
	if (cat === "New loan" || cat === "Other income") return { cat };
	return { skip: 'unknown category "' + cat + '"' };
}

// Reads the Finance_Tracker.xlsx layout. X is the SheetJS library, buf an ArrayBuffer.
function parseWorkbook(X, buf, cfg) {
	const wb = X.read(buf, { type: "array" });
	const rows = (n) => (wb.Sheets[n] ? sheetRows(X, wb.Sheets[n]) : []);
	const me = cfg.me,
		other = "Other investor",
		GROUP = "BDApps";
	const out = {
		apps: [],
		daily: [],
		led: [],
		base: [],
		skipped: [],
		cfg: {},
		warnings: [],
	};

	// Daily: actual revenue and promo spend per app
	const dl = rows("Daily"),
		hi = dl.findIndex(
			(r) => r && r[0] === "Date" && r.includes("Actual total"),
		);
	if (hi < 0)
		throw new Error(
			'Could not find the Daily sheet with its "Actual total" column. Is this the Finance Tracker workbook?',
		);
	const h = dl[hi],
		iF = h.indexOf("Forecast total"),
		iA = h.indexOf("Actual total"),
		n = iF - 3;
	out.apps = h.slice(3, iF).map((x) => String(x).trim());
	const actCol = out.apps.map((_, j) => iA - n + j);
	const promo = [];
	h.forEach((x, j) => {
		const mt =
			typeof x === "string" && x.match(/^(.*?)\s*\n\s*(Web|Push)\s*$/i);
		if (mt) promo.push([j, mt[1].trim(), mt[2].toLowerCase()]);
	});
	for (const r of dl.slice(hi + 1)) {
		if (!r || !isNum(r[0])) continue;
		const d = serialDate(r[0]),
			by = {};
		out.apps.forEach((a, j) => {
			if (isNum(r[actCol[j]])) (by[a] = by[a] || {}).rev = r[actCol[j]];
		});
		for (const [j, a, kind] of promo)
			if (isNum(r[j]) && r[j] > 0) (by[a] = by[a] || {})[kind] = r[j];
		for (const a of Object.keys(by))
			out.daily.push({
				d,
				app: a,
				rev: by[a].rev ?? null,
				web: by[a].web ?? null,
				push: by[a].push ?? null,
			});
	}

	// Baseline: the saved no-new-promotion forecast, used for Predicted vs Actual
	const bs = rows("Baseline"),
		bi = bs.findIndex((r) => r && r[0] === "Date");
	if (bi >= 0) {
		const names = bs[bi]
			.slice(1)
			.map((x) => (x == null ? "" : String(x).trim()));
		for (const r of bs.slice(bi + 1)) {
			if (!r || !isNum(r[0])) continue;
			const d = serialDate(r[0]);
			names.forEach((a, j) => {
				if (a && a !== "Total" && out.apps.includes(a) && isNum(r[j + 1]))
					out.base.push({ d, app: a, rev: r[j + 1] });
			});
		}
	}

	// Ledger
	const lg = rows("Ledger"),
		li = lg.findIndex((r) => r && r[0] === "Date" && r[2] === "Type");
	if (li < 0) throw new Error("Could not find the Ledger sheet.");
	for (const r of lg.slice(li + 1)) {
		if (!r || !isNum(r[0]) || !isNum(r[4]) || !(r[4] > 0)) continue;
		const m = mapLedger(r[3], me, other);
		if (m.skip) {
			out.skipped.push({
				d: serialDate(r[0]),
				type: r[2],
				cat: r[3],
				amt: r[4],
				why: m.skip,
			});
			continue;
		}
		// An expense uses the first Segment you picked in Excel as its category; money for the apps keeps its group.
		const isExp = m.cat.startsWith("Expense: "),
			seg = isExp && typeof r[6] === "string" ? r[6].trim() : "";
		out.led.push({
			d: serialDate(r[0]),
			cat: seg
				? "Expense: " + seg
				: m.cat === "Expense: " + LIVING
					? "Expense: " + (catFromNote(r[5]) || LIVING)
					: m.cat,
			amt: r[4],
			note: r[5] == null ? null : String(r[5]),
			party: m.party || null,
			grp: isExp ? null : GROUP,
		});
	}

	// Setup: assumptions
	const S = rows("Setup");
	const val = (prefix) => {
		const r = S.find(
			(x) =>
				x &&
				typeof x[0] === "string" &&
				x[0].toLowerCase().startsWith(prefix.toLowerCase()) &&
				isNum(x[1]),
		);
		return r ? r[1] : undefined;
	};
	const set = (o, k, v) => {
		if (v !== undefined) o[k] = v;
	};
	const c = out.cfg,
		cost = {},
		g = {
			investors: [me, other],
			partners: [
				[me, 50],
				[other, 50],
			],
		};
	set(g, "lag", val("Payout lag"));
	set(c, "open", val("A's cash in hand"));
	set(g, "share", val("Your share of each app"));
	set(g, "pool", val("Investment-return pool share"));
	set(c, "bd", val("BDApps share of A"));
	set(c, "kw", val("Web promo"));
	set(c, "kp", val("Push promo"));
	set(c, "rebase", val("Re-base each app"));
	set(c, "fmin", val("Lowest allowed"));
	set(c, "fmax", val("Highest allowed"));
	set(c, "promoDelay", val("Days from spend date"));
	set(c, "c", val("Decay age"));
	set(c, "b", val("Decay exponent"));
	const pa = val("A's share of the profit");
	if (pa !== undefined)
		g.partners = [
			[me, +(pa * 100).toFixed(4)],
			[other, +((1 - pa) * 100).toFixed(4)],
		];
	set(cost, "living", val("Living"));
	set(cost, "medical", val("Medical"));
	set(cost, "agency", val("Agency running"));
	set(cost, "dps", val("DPS deposit"));
	set(cost, "other", val("Other monthly expense"));
	set(cost, "tour", val("Tour amount"));
	set(cost, "tourStart", val("Tour: first"));
	set(cost, "tourEvery", val("Tour: repeat"));
	c.cost = cost;
	const ps = S.find(
		(x) => x && typeof x[0] === "string" && x[0].startsWith("Plan start month"),
	);
	if (ps && isNum(ps[1])) {
		c.planStart = serialDate(ps[1]).slice(0, 7);
		c.cashFrom = c.planStart + "-01";
	}
	const lh = S.findIndex(
		(x) => x && x[0] === "Loan" && x[1] === "Principal (BDT)",
	);
	if (lh >= 0) {
		c.loans = [];
		for (const r of S.slice(lh + 1)) {
			if (!r || !r[0] || r[0] === "Total" || !isNum(r[1])) break;
			c.loans.push({
				name: String(r[0]),
				principal: r[1],
				rate: +((r[2] || 0) * 100).toFixed(4),
				months: r[3] || 12,
				first: isNum(r[4]) ? serialDate(r[4]).slice(0, 7) : "",
				before: 0,
			});
		}
	}
	c.groups = { [GROUP]: { ...GDEF, ...g } };
	c.apps = out.apps;
	c.appGroup = Object.fromEntries(out.apps.map((x) => [x, GROUP]));
	return out;
}

// ---- import flow ---------------------------------------------------------
let IMP = null; // parsed file waiting for confirmation

const pickFile = run(async (input) => {
	const file = input.files[0];
	if (!file) return;
	const buf = await file.arrayBuffer();
	if (/\.json$/i.test(file.name)) {
		const j = JSON.parse(new TextDecoder().decode(buf));
		if (!j || !Array.isArray(j.daily) || !Array.isArray(j.led))
			throw new Error("This does not look like a Finance Tracker backup.");
		IMP = {
			json: true,
			daily: j.daily,
			led: j.led,
			base: j.base || [],
			osrc: j.osrc || [],
			ecat: j.ecat || [],
			cfg: j.cfg || {},
			skipped: [],
			warnings: [],
			apps: (j.cfg && j.cfg.apps) || [],
		};
	} else {
		const X = await ensureXLSX();
		IMP = parseWorkbook(X, buf, W.cfg);
	}
	input.value = "";
	render();
});

function importCard() {
	if (!IMP) return "";
	const by = {};
	IMP.led.forEach((r) => {
		const k = r.cat.replace(/: .*/, "");
		by[k] = by[k] || [0, 0];
		by[k][0]++;
		by[k][1] += r.amt;
	});
	return `<div class=c style="border-color:var(--g)"><b>Ready to import</b>
<p>${IMP.daily.length} daily rows, ${IMP.led.length} ledger entries, ${IMP.base.length} baseline forecast rows${IMP.apps.length ? ", apps: " + IMP.apps.map(esc).join(", ") : ""}.</p>
<div class=w><table class=n><tr><th>Ledger type<th>Entries<th>Amount</tr>${Object.entries(
		by,
	)
		.map(([k, v]) => `<tr><td>${esc(k)}<td>${v[0]}<td>${f(v[1])}</tr>`)
		.join("")}</table></div>
${IMP.skipped.length ? `<small>${IMP.skipped.length} rows were left out (${[...new Set(IMP.skipped.map((s) => s.why))].map(esc).join("; ")}).</small><br>` : ""}
${IMP.warnings.map((w) => `<p class=neg>${esc(w)}</p>`).join("")}
<label class=ck><input type=checkbox id=imr checked> Replace everything in this workspace (untick to add to it; ledger entries would double if already imported)</label>
<label class=ck><input type=checkbox id=imc checked> Also apply the settings from the file (apps and their people, shares, costs, loans, plan start)</label>
<button onclick="doImport()">Import now</button> <button class=g onclick="IMP=null;render()">Cancel</button></div>`;
}

const doImport = run(async () => {
	const replace = $("imr").checked,
		useCfg = $("imc").checked;
	if (
		replace &&
		!confirm(
			'This replaces all daily, ledger and baseline data in "' +
				W.name +
				'". Continue?',
		)
	)
		return;
	const CH = 1500,
		steps = Math.max(
			1,
			Math.ceil(
				Math.max(IMP.daily.length, IMP.led.length, IMP.base.length) / CH,
			),
		);
	for (let i = 0; i < steps; i++) {
		const sl = (a) => a.slice(i * CH, (i + 1) * CH);
		await api("POST", `/ws/${W.id}/import`, {
			replace: replace && i === 0,
			daily: sl(IMP.daily),
			led: sl(IMP.led),
			base: sl(IMP.base),
			...(IMP.json && i === 0
				? { osrc: IMP.osrc || [], ecat: IMP.ecat || [] }
				: {}),
		});
	}
	if (useCfg && Object.keys(IMP.cfg).length) {
		const patch = { ...IMP.cfg };
		if (IMP.json) {
			delete patch.agencyId; // the Agency book link belongs to this account
			delete patch.agFounder;
		} else {
			// Excel: the BDApps group and its apps are added to what you already have.
			patch.groups = { ...W.cfg.groups, ...patch.groups };
			patch.apps = [...new Set([...W.cfg.apps, ...patch.apps])];
			patch.appGroup = { ...W.cfg.appGroup, ...patch.appGroup };
		}
		if (patch.cost) patch.cost = { ...W.cfg.cost, ...patch.cost };
		await saveCfg(patch);
		W.cfg = normCfg(W.cfg);
	}
	IMP = null;
	await load();
	tab = "dash";
	render();
});

// ---- export and backup -----------------------------------------------------
const download = (name, blob) => {
	const a = document.createElement("a");
	a.href = URL.createObjectURL(blob);
	a.download = name;
	document.body.appendChild(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
const exportJson = () =>
	download(
		`finance-backup-${today()}.json`,
		new Blob(
			[
				JSON.stringify({
					name: W.name,
					cfg: W.cfg,
					daily: D.daily,
					led: D.led,
					base: D.base,
					osrc: D.osrc,
					ecat: D.ecat,
				}),
			],
			{ type: "application/json" },
		),
	);
const exportXlsx = run(async () => {
	const X = await ensureXLSX(),
		wb = X.utils.book_new(),
		sheet = (n, rows) =>
			X.utils.book_append_sheet(wb, X.utils.json_to_sheet(rows), n);
	sheet(
		"Daily",
		D.daily
			.slice()
			.sort((a, b) => (a.d < b.d ? -1 : 1))
			.map((r) => ({
				Date: r.d,
				App: r.app,
				Revenue: r.rev,
				"Web promo": r.web,
				"Push promo": r.push,
			})),
	);
	sheet(
		"Ledger",
		D.led
			.slice()
			.reverse()
			.map((r) => ({
				Date: r.d,
				Category: r.cat,
				Amount: r.amt,
				Note: r.note,
				Party: r.party,
			})),
	);
	sheet(
		"Loans",
		loanInfo().map((x) => ({
			Loan: x.L.name,
			Principal: x.L.principal,
			"Annual interest %": x.L.rate,
			Months: x.L.months,
			"First instalment": x.first,
			"Total to repay": x.total,
			Paid: x.paid,
			"Still owed": x.owed,
		})),
	);
	sheet(
		"Other earning sources",
		(D.osrc || []).map((s) => ({
			Source: s.name,
			"Expected a month": s.monthly,
			From: s.from_m,
			To: s.to_m,
		})),
	);
	sheet(
		"Expense categories",
		(D.ecat || []).map((e) => ({
			Category: e.name,
			"Budget a month": e.monthly,
			"Every N months": e.every_n,
			"First month": e.start_m,
		})),
	);
	sheet(
		"Baseline",
		D.base
			.slice()
			.sort((a, b) => (a.d < b.d ? -1 : 1))
			.map((r) => ({ Date: r.d, App: r.app, Revenue: r.rev })),
	);
	X.writeFile(wb, `finance-tracker-${today()}.xlsx`);
});

// Saves today's forecast (per app, per day) as the baseline that later Actual numbers are compared with.
const freezeBase = run(async () => {
	const E = forecastEngine(true),
		fa = E.fa,
		rows = [];
	for (const a of Object.keys(fa))
		for (const [d, v] of Object.entries(fa[a]))
			if (d > E.lastBy[a])
				rows.push({ d, app: a, rev: Math.round(v * 100) / 100 });
	if (!rows.length)
		throw new Error(
			"Enter some real daily revenue first, so there is a forecast to save.",
		);
	if (
		!confirm(
			`Save the current forecast without promo boosts (${rows.length} app-days after each app's last real day) as the baseline? Existing baseline values for those days are replaced.`,
		)
	)
		return;
	for (let i = 0; i < rows.length; i += 1500)
		await api("POST", `/ws/${W.id}/import`, { base: rows.slice(i, i + 1500) });
	await load();
	render();
});
