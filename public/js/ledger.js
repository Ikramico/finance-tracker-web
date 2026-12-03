'use strict';
/* Ledger: add, edit, delete and filter entries. An entry can also be recorded in the Agency book. */

let editId = null, lagTouched = false;
const lf = { m: '', c: '', q: '' };

const AGCATS = ['Client Payment', 'Founder Investment', 'Founder Withdrawal', 'Internal Transfer', 'Operational Cost', 'Contractor Payment', 'Salary', 'Tool/Subscription', 'Branding', 'Marketing / Ads', 'Rent & Utilities', 'Other'];
const AGTYPE_CAT = { Expense: 'Operational Cost', Investment: 'Founder Investment', Earning: 'Client Payment' };

// Categories you can pick for entries about a group of apps (investors and partners differ per group).
const catsFor = (g) => {
  const c = W.cfg, gc = c.groups[g] || c.groups[groupNames()[0]];
  return [
    'Other income', 'Expense: Living', 'Expense: Medical', 'Expense: Agency', 'Expense: Tour', 'Expense: DPS', 'Expense: Other',
    'Loan repayment', 'New loan', 'Earning (received)',
    ...gc.investors.flatMap((n) => ['Invest: ' + n, 'Return: ' + n]),
    ...(gc.investors.includes(c.me) ? ['Invest (loan-funded): ' + c.me] : []),
    ...gc.partners.map((p) => 'Profit share: ' + p[0]),
  ];
};

function led() {
  const e = editId && D.led.find((r) => r.id == editId), linked = e && e.link, gn = groupNames();
  const g0 = e ? grpOf(e) : gn[0], list = catsFor(g0);
  if (e && !linked && !list.includes(e.cat)) list.push(e.cat);
  const parties = [...new Set([...W.cfg.loans.map((l) => l.name), ...W.cfg.apps, ...D.led.map((r) => r.party).filter(Boolean)])];
  const months = [...new Set(D.led.map((r) => mo(r.d)))].sort().reverse();
  const q = lf.q.trim().toLowerCase();
  const shown = D.led.filter((r) => (!lf.m || mo(r.d) == lf.m) && (!lf.c || r.cat == lf.c) && (!q || (r.note || '').toLowerCase().includes(q) || (r.party || '').toLowerCase().includes(q)));
  const al = e && D.agl.find((x) => x.src == e.id);
  const agOn = !!al;
  return `<div class=side2><div>
<div class=c><b>${e ? 'Edit entry' : 'Add entry'}</b>
<div class=stack>
<label>Date<input type=date id=ld value="${e ? e.d : today()}"></label>
${gn.length > 1 && !linked ? `<label>People behind it<select id=lg onchange=fillCats()>${gn.map((g) => `<option${g == g0 ? ' selected' : ''}>${esc(g)}</option>`).join('')}</select></label>` : ''}
<label>Category${linked ? `<select id=lc disabled><option>${esc(e.cat)}</option></select>` : `<select id=lc onchange=catChanged()>${list.map((x) => `<option${e && e.cat == x ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select>`}</label>
<label>Amount<input id=la type=number step=any value="${e ? e.amt : ''}"></label>
<div id=pw class=stack style=margin:0>${partyHtml(e ? e.cat : list[0], e ? e.party : '')}</div>
<label>Note<input id=ln oninput=autoAg() value="${e ? esc(e.note) : ''}"></label></div>
<datalist id=parties>${parties.map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
${AG.id && !linked ? `<div class=note style="margin-top:0"><label class=ck><input type=checkbox id=lag ${agOn ? 'checked' : ''} onchange="lagTouched=true;agToggle()"> Also record in the Agency book</label>
<div id=lagx class=stack style="${agOn ? '' : 'display:none'}"><label>Agency entry type<select id=lat onchange=agType()>${['Expense', 'Investment', 'Earning'].map((t) => `<option value=${t}${al && al.type == t ? ' selected' : ''}>${t === 'Expense' ? 'Expense (I paid it)' : t === 'Investment' ? 'Investment (I put money in)' : 'Earning (client paid)'}</option>`).join('')}</select></label>
<label>Agency category<select id=lac>${AGCATS.map((x) => `<option${(al ? al.cat : AGTYPE_CAT.Expense) == x ? ' selected' : ''}>${x}</option>`).join('')}</select></label></div></div>` : ''}
<button onclick=saveL()>${e ? 'Save changes' : 'Add entry'}</button>${e ? ' <button class=g onclick="editId=null;render()">Cancel</button>' : ''}
<p><small>For a new loan or a repayment, pick the loan from the list. For a new loan, choose “New loan…” and type its name to add it to the Loans tab. ${AG.id ? 'Typing “agency” in the category, name or note ticks the Agency box for you.' : ''} ${linked ? 'This is half of a client pass-through; both halves change together.' : ''}</small></p></div>
${AG.id ? `<div class=c><b>Client money passed to the agency</b><p><small>The client pays you and you send all of it on. Two linked entries here (your cash does not change) and an Earning in the Agency book.</small></p>
<div class=stack><label>Date<input type=date id=gd value=${today()}></label><label>Client<input id=gp></label><label>Amount<input id=ga type=number step=any></label><label>Note<input id=gn></label></div><button onclick=addG()>Record</button></div>` : ''}
</div>
<div class="c w"><div class=hd><b>Entries</b><span>
<select onchange="lf.m=this.value;render()"><option value="">All months</option>${months.map((m) => `<option${lf.m == m ? ' selected' : ''}>${m}</option>`).join('')}</select>
<select onchange="lf.c=this.value;render()"><option value="">All categories</option>${[...new Set(D.led.map((r) => r.cat))].sort().map((m) => `<option${lf.c == m ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select>
<input placeholder=Search value="${esc(lf.q)}" onchange="lf.q=this.value;render()" style=width:140px></span></div>
<small>${shown.length} entries, total ${f(sum(shown, (r) => r.amt))}${shown.length > 200 ? '. Showing the newest 200.' : ''}</small>
<table><tr><th>Date<th>Category<th style=text-align:right>Amount<th>Note<th></tr>${shown.slice(0, 200).map((r) => `<tr><td class=dt>${r.d}<td>${esc(r.cat)}${r.party ? ' <small>(' + esc(r.party) + ')</small>' : ''}${gn.length > 1 && r.grp ? ' <small>[' + esc(r.grp) + ']</small>' : ''}${D.agl.some((x) => x.src == r.id) ? ' <span class=tag>Agency</span>' : ''}<td style=text-align:right>${f(r.amt)}<td>${esc(r.note)}<td style=white-space:nowrap><button class=g onclick="editL(${r.id})">Edit</button> <button class=d onclick="delL(${r.id})">Delete</button></tr>`).join('')}</table></div></div>`;
}

// The "who" field changes with the category: a loan list for loans, free text otherwise.
function partyHtml(cat, party) {
  const names = W.cfg.loans.map((l) => l.name), p = String(party || '').trim(), known = names.find((n) => n.toLowerCase() === p.toLowerCase());
  const canNew = cat === 'New loan';
  if (cat === 'Loan repayment' && !names.length) return `<label>Loan name<input id=lp value="${esc(party)}"></label><small>No loans yet. Add one on the Loans tab, then pick it here.</small>`;
  if (canNew || cat === 'Loan repayment') {
    const newOn = canNew && ((p && !known) || !names.length);
    return `<label>Loan<select id=lps onchange="loanPick();autoAg()">${names.map((n) => `<option${known === n && !newOn ? ' selected' : ''}>${esc(n)}</option>`).join('')}${canNew ? `<option value=__new${newOn ? ' selected' : ''}>New loan…</option>` : ''}</select></label>
<label id=lnw style="${newOn ? '' : 'display:none'}">New loan name<input id=lp value="${newOn ? esc(p) : ''}"></label>`;
  }
  return `<label>App, client or other<input id=lp list=parties oninput=autoAg() value="${esc(party)}"></label>`;
}
const partyVal = () => {
  const s = $('lps');
  if (s) return s.value === '__new' ? $('lp').value.trim() : s.value;
  return $('lp') ? $('lp').value.trim() : '';
};
const loanPick = () => {
  $('lnw').style.display = $('lps').value === '__new' ? '' : 'none';
};
const catChanged = () => {
  $('pw').innerHTML = partyHtml($('lc').value, partyVal());
  autoAg();
};

// Rebuild the category list when another group is picked.
const fillCats = () => {
  const sel = $('lc'), keep = sel.value;
  sel.innerHTML = catsFor($('lg').value).map((x) => `<option${x == keep ? ' selected' : ''}>${esc(x)}</option>`).join('');
  catChanged();
};
const agToggle = () => {
  $('lagx').style.display = $('lag').checked ? '' : 'none';
};
const agType = () => {
  $('lac').value = AGTYPE_CAT[$('lat').value];
};
// Tick the Agency box automatically when the entry mentions "agency".
const autoAg = () => {
  const box = $('lag');
  if (!box || lagTouched) return;
  const hit = /agency/i.test([$('lc').value, partyVal(), $('ln').value].join(' '));
  if (box.checked !== hit) {
    box.checked = hit;
    agToggle();
  }
};

const editL = (id) => {
  editId = id;
  lagTouched = true;
  render();
  window.scrollTo(0, 0);
};
const agencyBody = () => {
  const box = $('lag');
  if (!box) return undefined;
  if (!box.checked) return null;
  const type = $('lat').value, founder = W.cfg.agFounder;
  if (type !== 'Earning' && !founder) throw new Error('Open the Agency tab > Settings and choose who you are in the Agency book first.');
  return { book: AG.id, type, cat: $('lac').value, founder };
};
const saveL = run(async () => {
  const party = partyVal(), cat = $('lc').value, sel = $('lg');
  if (cat === 'New loan' && $('lps') && $('lps').value === '__new' && !party) throw new Error('Type the name of the new loan.');
  // A new loan that is not on the list yet is added to the Loans tab; its amount counts towards what you owe.
  if (cat === 'New loan' && party && !W.cfg.loans.some((l) => l.name.trim().toLowerCase() === party.toLowerCase()))
    await saveCfg({ loans: [...W.cfg.loans, { name: party, principal: 0, rate: 0, months: 12, first: nextM(mo(today()), 1), before: 0 }] });
  let grp = sel ? sel.value : groupNames()[0];
  if (cat === 'Earning (received)' && W.cfg.appGroup[party]) grp = W.cfg.appGroup[party];
  const b = { d: $('ld').value, cat, amt: $('la').value, note: $('ln').value, party, grp };
  const ag = agencyBody();
  if (editId) {
    if (ag !== undefined) b.agency = ag;
    await api('PUT', `/ws/${W.id}/led/${editId}`, b);
  } else {
    if (ag) b.agency = ag;
    await api('POST', `/ws/${W.id}/led`, b);
  }
  editId = null;
  lagTouched = false;
  await Promise.all([load(), loadAgency()]);
  render();
});
const addG = run(async () => {
  await api('POST', `/ws/${W.id}/led`, { kind: 'agency', d: $('gd').value, party: $('gp').value, amt: $('ga').value, note: $('gn').value, agency: { book: AG.id } });
  await Promise.all([load(), loadAgency()]);
  render();
});
const delL = run(async (id) => {
  if (!confirm('Delete this entry? If it was also recorded in the Agency book, that entry is removed too.')) return;
  await api('DELETE', `/ws/${W.id}/led/${id}`);
  if (editId == id) editId = null;
  await Promise.all([load(), loadAgency()]);
  render();
});
