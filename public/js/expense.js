"use strict";
/* Expense: money out. Each entry has one category; the categories (with a monthly budget) are managed here. */

let editX = null; // the expense being edited on this page
const xf = { m: "", c: "", q: "" }; // month shown (blank = this month), category filter, search
const expRows = (m) =>
	D.led.filter((r) => r.cat.startsWith(EXP) && (!m || mo(r.d) === m));
const catName = (r) => r.cat.slice(EXP.length);

// Pick a category from the note: the same note as an earlier expense, or words like fish, rickshaw, bill (CAT_RULES is in calc.js).
function suggestCat(note) {
	const n = (note || "").trim().toLowerCase(),
		names = ecats().map((e) => e.name);
	if (!n) return "";
	const prev = expRows().find(
		(r) =>
			(r.note || "").trim().toLowerCase() === n && names.includes(catName(r)),
	);
	if (prev) return catName(prev);
	const hit = CAT_RULES.find(([c, re]) => names.includes(c) && re.test(note));
	return hit ? hit[0] : "";
}
const setChip = (p, name) => {
	$(p + "_cv").value = name;
	document
		.querySelectorAll("#" + p + "_chips .chip")
		.forEach((b) => b.classList.toggle("on", b.dataset.c === name));
};
const pickCat = (p, btn) => {
	$(p + "_cv").dataset.m = 1; // you chose it, so the note no longer changes it
	setChip(p, btn.dataset.c);
	agAuto(p, btn.dataset.c + " " + $(p + "_n").value);
};
const autoCat = (p) => {
	const cv = $(p + "_cv"),
		s = cv.dataset.m ? "" : suggestCat($(p + "_n").value);
	if (s) setChip(p, s);
	agAuto(p, cv.value + " " + $(p + "_n").value);
};

// The form used on this page (prefix x) and in the + sheet (prefix q).
function expForm(p, e) {
	if (p === "x" && editX && !e) e = D.led.find((r) => r.id == editX);
	const names = ecats().map((x) => x.name),
		cur = e ? catName(e) : "";
	if (cur && !names.includes(cur)) names.push(cur);
	const al = e && D.agl.find((x) => x.src == e.id);
	return `<div class=stack>
<label>Amount<input id=${p}_a type=number step=any inputmode=decimal value="${e ? e.amt : ""}" onkeydown="if(event.key==='Enter')saveExp('${p}')"></label>
<label>What for?<input id=${p}_n value="${e ? esc(e.note) : ""}" placeholder="e.g. fish, rickshaw, electricity bill" oninput="autoCat('${p}')" autocomplete=off></label>
<div><small>Category${e ? "" : " (picked from the note, tap to change)"}</small><div class=chips id=${p}_chips>${names.map((n) => `<button type=button class="chip${n === cur ? " on" : ""}" data-c="${esc(n)}" onclick="pickCat('${p}',this)">${esc(n)}</button>`).join("")}</div><input type=hidden id=${p}_cv value="${esc(cur)}" data-m="${e ? 1 : ""}"></div>
<label>Date<input type=date id=${p}_d value="${e ? e.d : today()}"></label></div>
${AG.id && !(e && e.link) ? agencyBox(p, al) : ""}
<button onclick="saveExp('${p}')">${e ? "Save changes" : "Add expense"}</button>${e && p === "x" ? ' <button class=g onclick="editX=null;render()">Cancel</button>' : ""}`;
}

const saveExp = run(async (p) => {
	const cat = $(p + "_cv").value,
		amt = +$(p + "_a").value,
		d = $(p + "_d").value;
	if (!(amt > 0)) throw new Error("Enter an amount above zero.");
	if (!cat) throw new Error("Pick a category.");
	if (!d) throw new Error("Choose a date.");
	const b = { d, cat: EXP + cat, amt, note: $(p + "_n").value },
		ag = agencyBody(p),
		id = p === "x" ? editX : null;
	if (id) {
		if (ag !== undefined) b.agency = ag;
		await api("PUT", `/ws/${W.id}/led/${id}`, b);
	} else {
		if (ag) b.agency = ag;
		await api("POST", `/ws/${W.id}/led`, b);
	}
	editX = null;
	await Promise.all([load(), loadAgency()]);
	done(p, id ? "Changes saved" : "Expense added");
});
const editExp = (id) => {
	editX = id;
	render();
	window.scrollTo(0, 0);
};

// ---- categories and budgets ------------------------------------------------------------
const saveCat = run(async (id) => {
	const e = ecats().find((x) => x.id == id),
		name = $("ecn" + id).value.trim();
	if (!name) throw new Error("Give the category a name.");
	await api("POST", `/ws/${W.id}/ecat`, {
		id,
		name,
		monthly: +$("ecm" + id).value || 0,
		every_n: Math.max(1, +$("ece" + id).value || 1),
		start_m: e.start_m,
	});
	await load();
	render();
	toast("Saved");
});
const delCat = run(async (id) => {
	const e = ecats().find((x) => x.id == id),
		n = expRows().filter((r) => catName(r) === e.name).length;
	if (
		!confirm(
			`Delete “${e.name}”?` + (n ? ` Its ${n} entries move to Other.` : ""),
		)
	)
		return;
	await api("DELETE", `/ws/${W.id}/ecat/${id}`);
	await load();
	render();
	toast("Deleted");
});
const addCat = run(async () => {
	const name = $("ncn").value.trim();
	if (!name) throw new Error("Give the new category a name.");
	await api("POST", `/ws/${W.id}/ecat`, {
		name,
		monthly: +$("ncm").value || 0,
		every_n: Math.max(1, +$("nce").value || 1),
	});
	await load();
	render();
	toast("Category added");
});

// Entries sitting in "Living, not itemised" whose note points to a category of its own (fish -> Groceries, bill -> Rent & utilities).
const livingStray = () =>
	expRows()
		.filter((r) => catName(r) === LIVING)
		.map((r) => ({
			r,
			to: catFromNote(
				r.note,
				ecats().map((e) => e.name),
			),
		}))
		.filter((x) => x.to && x.to !== LIVING);
const livingNote = () => {
	const n = livingStray().length;
	return n
		? `<div class=note>${n} entr${n > 1 ? "ies are" : "y is"} in “Living, not itemised” but ${n > 1 ? "have" : "has"} a category of its own by the note (like Groceries or Rent & utilities). <button onclick=sortLiving()>Move ${n > 1 ? "them" : "it"}</button></div>`
		: "";
};
const sortLiving = run(async () => {
	const L = livingStray();
	if (!L.length) return;
	if (
		!confirm(
			`Move ${L.length} entries out of "Living, not itemised" into the category their note points to? Amounts, dates and notes stay the same.`,
		)
	)
		return;
	for (const { r, to } of L)
		await api("PUT", `/ws/${W.id}/led/${r.id}`, {
			d: r.d,
			cat: EXP + to,
			amt: r.amt,
			note: r.note,
		});
	await load();
	render();
	toast(L.length + " moved");
});

function expense() {
	const cm = mo(today()),
		ps = W.cfg.planStart || cm,
		sel = xf.m || cm,
		cats = ecats();
	const mv = monthView(sel),
		spent = sum(expRows(sel), (r) => r.amt),
		budget = mv.predExp - mv.promo;
	const days = sel === cm ? +today().slice(8) : monthDays(sel);
	const months = [...new Set([cm, ...expRows().map((r) => mo(r.d))])]
		.sort()
		.reverse();
	const q = xf.q.trim().toLowerCase();
	const shown = expRows(xf.m === "all" ? "" : sel).filter(
		(r) =>
			(!xf.c ||
				(xf.c === "Living" ? inLiving(catName(r)) : catName(r) === xf.c)) &&
			(!q || (r.note || "").toLowerCase().includes(q)),
	);
	const e = editX && D.led.find((r) => r.id == editX);
	return `<div class=stats>${tile("Spent in " + mlabel(sel), spent, "recorded expenses")}${tile("Budget for " + mlabel(sel), budget, cats.length ? "sum of category budgets due" : "set budgets below", budget > 0 ? spent / budget : null)}${tile(budget - spent >= 0 ? "Left in budget" : "Over budget", budget - spent, budget ? pct(spent / budget) + " used" : "")}${tile("Per day", days ? spent / days : 0, "average so far")}</div>
${livingNote()}<div class=side2><div><div class=c><b>${e ? "Edit expense" : "Add expense"}</b>${expForm("x", e)}</div>${passCard()}</div>
<div>
<div class=cols><div class=c><div class=hd><b>Where it went</b><select onchange="xf.m=this.value;xf.c='';render()">${months.map((m) => `<option value=${m}${m === sel ? " selected" : ""}>${mlabel(m)}</option>`).join("")}</select></div><div class=ch><canvas id=c20></canvas></div><small>Tap a slice to filter the list.</small></div>
<div class=c><b>Budget and spending</b><div class=ch><canvas id=c21></canvas></div><small>Tap a bar to open that month.</small></div></div>
<div class="c w"><div class=hd><b>Expenses</b><span><select onchange="xf.m=this.value;render()"><option value=all${xf.m === "all" ? " selected" : ""}>All months</option>${months.map((m) => `<option value=${m}${m === sel && xf.m !== "all" ? " selected" : ""}>${mlabel(m)}</option>`).join("")}</select>
<select onchange="xf.c=this.value;render()"><option value="">All categories</option><option value="Living"${xf.c === "Living" ? " selected" : ""}>Living (all lines)</option>${cats.map((x) => `<option${xf.c === x.name ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select>
<input placeholder=Search value="${esc(xf.q)}" onchange="xf.q=this.value;render()" style=width:130px></span></div>
<small>${shown.length} entries, total ${f(sum(shown, (r) => r.amt))}${shown.length > 200 ? ". Showing the newest 200." : ""}</small>
${
	shown
		.slice(0, 200)
		.map(
			(r) =>
				`<div class=lr><div class=lt><b><span class=pill>${esc(catName(r))}</span>${esc(r.note)}</b><small>${r.d}${D.agl.some((x) => x.src == r.id) ? " · in the Agency book" : ""}</small></div><div class=la>${f(r.amt)}</div><div style=white-space:nowrap><button class=g onclick="editExp(${r.id})">Edit</button> <button class=d onclick="delL(${r.id})">Delete</button></div></div>`,
		)
		.join("") || "<p>No expenses for this filter.</p>"
}</div>
<div class="c w"><b>Categories and monthly budgets</b><p><small>The budget is what the plan uses for a month that has no entries in that category. “Every” repeats it every N months (a tour every 3 months). Renaming a category renames its entries; deleting one moves them to Other.</small></p>
<div class=bgt style="color:var(--mute);font-size:12.5px"><span>Category</span><span>Budget a month</span><span>Every (months)</span><span></span></div>
${cats.map((x) => `<div class=bgt><input id=ecn${x.id} value="${esc(x.name)}"><input id=ecm${x.id} type=number step=any value="${x.monthly || 0}"><input id=ece${x.id} type=number min=1 value="${x.every_n || 1}"><span style=white-space:nowrap><button class=g onclick="saveCat(${x.id})">Save</button> <button class=d onclick="delCat(${x.id})">×</button></span></div>`).join("")}
<div class=bgt><input id=ncn placeholder="New category"><input id=ncm type=number step=any placeholder="Budget"><input id=nce type=number min=1 value=1><button onclick=addCat()>Add</button></div>
<small>Total of all budgets: ${f(sum(cats, (x) => x.monthly))} (counting each as if due every month).</small></div>
</div></div>`;
}

function chartsExpense() {
	const cm = mo(today()),
		ps = W.cfg.planStart || cm,
		sel = xf.m && xf.m !== "all" ? xf.m : cm,
		by = {};
	expRows(sel).forEach((r) => (by[catName(r)] = (by[catName(r)] || 0) + r.amt));
	const ent = groupLiving(Object.entries(by).sort((a, b) => b[1] - a[1]));
	mk(
		"c20",
		"doughnut",
		{
			labels: ent.map((x) => x[0]),
			datasets: [
				{
					data: ent.map((x) => x[1]),
					backgroundColor: catColors(ent.map((x) => x[0])),
					borderWidth: 0,
				},
			],
		},
		{ cutout: "62%" },
		(p) => {
			xf.c = xf.c === p.label ? "" : p.label;
			render();
		},
	);
	const ms = [...Array(6)].map((_, i) => nextM(sel, i - 5));
	mk(
		"c21",
		"bar",
		{
			labels: ms,
			datasets: [
				{
					label: "Predicted",
					data: ms.map((m) => sum(ecats(), (e) => ecatPred(e, m, ps))),
					backgroundColor: PAL[2],
					borderRadius: 4,
				},
				{
					label: "Actual",
					data: ms.map((m) => sum(expRows(m), (r) => r.amt)),
					backgroundColor: PAL[4],
					borderRadius: 4,
				},
			],
		},
		{},
		(p) => {
			xf.m = p.label;
			xf.c = "";
			render();
		},
	);
}
