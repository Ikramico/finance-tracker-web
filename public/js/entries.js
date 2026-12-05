'use strict';
/* Shared by the entry screens (Expense, Earning, Loans, BDApps money): the quick-add sheet, delete,
   and the optional link to the Agency book. */

const AGCATS = ['Client Payment', 'Founder Investment', 'Founder Withdrawal', 'Internal Transfer', 'Operational Cost', 'Contractor Payment', 'Salary', 'Tool/Subscription', 'Branding', 'Marketing / Ads', 'Rent & Utilities', 'Other'];
const AGTYPE_CAT = { Expense: 'Operational Cost', Investment: 'Founder Investment', Earning: 'Client Payment' };

// After saving: close the quick-add sheet (prefix q), redraw and say so.
const done = (p, msg) => {
  if (p === 'q') closeAdd();
  render();
  toast(msg);
};

const delL = run(async (id) => {
  const linked = D.agl.some((x) => x.src == id);
  if (!confirm('Delete this entry?' + (linked ? ' It is also in the Agency book, so that entry is removed too.' : ''))) return;
  await api('DELETE', `/ws/${W.id}/led/${id}`);
  await Promise.all([load(), loadAgency()]);
  render();
  toast('Deleted');
});

// ---- "Also record in the Agency book" -------------------------------------------------
function agencyBox(p, al) {
  const on = !!al;
  return `<div class=note style="margin-top:10px"><label class=ck><input type=checkbox id=${p}_ag ${on ? 'checked' : ''} onchange="this.dataset.t=1;agToggle('${p}')"> Also record in the Agency book</label>
<div id=${p}_agx class=stack style="${on ? '' : 'display:none'}"><label>Agency entry type<select id=${p}_agt onchange="agType('${p}')">${['Expense', 'Investment', 'Earning'].map((t) => `<option value=${t}${al && al.type == t ? ' selected' : ''}>${t === 'Expense' ? 'Expense (I paid it)' : t === 'Investment' ? 'Investment (I put money in)' : 'Earning (client paid)'}</option>`).join('')}</select></label>
<label>Agency category<select id=${p}_agc>${AGCATS.map((x) => `<option${(al ? al.cat : AGTYPE_CAT.Expense) == x ? ' selected' : ''}>${x}</option>`).join('')}</select></label></div></div>`;
}
const agToggle = (p) => {
  $(p + '_agx').style.display = $(p + '_ag').checked ? '' : 'none';
};
const agType = (p) => {
  $(p + '_agc').value = AGTYPE_CAT[$(p + '_agt').value];
};
// Tick the box by itself when the category or note mentions "agency" (until you tick or untick it yourself).
const agAuto = (p, text) => {
  const box = $(p + '_ag');
  if (!box || box.dataset.t) return;
  const hit = /agency/i.test(text);
  if (box.checked !== hit) {
    box.checked = hit;
    agToggle(p);
  }
};
// undefined = no agency box on this form, null = unticked, object = record it
const agencyBody = (p) => {
  const box = $(p + '_ag');
  if (!box) return undefined;
  if (!box.checked) return null;
  const type = $(p + '_agt').value, founder = W.cfg.agFounder;
  if (type !== 'Earning' && !founder) throw new Error('Open the Agency tab > Settings and choose who you are in the Agency book first.');
  return { book: AG.id, type, cat: $(p + '_agc').value, founder };
};

// Client money that you pass straight on to the agency (your cash does not change).
const addG = run(async () => {
  await api('POST', `/ws/${W.id}/led`, { kind: 'agency', d: $('gd').value, party: $('gp').value, amt: $('ga').value, note: $('gn').value, agency: { book: AG.id } });
  await Promise.all([load(), loadAgency()]);
  render();
  toast('Recorded');
});
const passCard = () =>
  AG.id
    ? `<div class=c><b>Client money passed to the agency</b><p><small>The client pays you and you send all of it on. Two linked entries (your cash does not change) and an Earning in the Agency book.</small></p>
<div class=stack><label>Date<input type=date id=gd value=${today()}></label><label>Client<input id=gp></label><label>Amount<input id=ga type=number step=any></label><label>Note<input id=gn></label></div><button onclick=addG()>Record</button></div>`
    : '';

// ---- the + button: add an expense, an earning or a loan entry from any screen --------------
let addKind = 'exp';
const openAdd = (k) => {
  addKind = k || { other: 'earn', exp: 'exp', loans: 'loan' }[tab] || 'exp';
  drawAdd();
};
const closeAdd = () => {
  $('sheet').innerHTML = '';
};
function drawAdd() {
  const forms = { exp: expForm, earn: earnForm, loan: loanForm };
  $('sheet').innerHTML = `<div class=sheetbg onclick="closeAdd()"><div class=sheetc onclick="event.stopPropagation()">
<div class=hd><b class=big>Add</b><button class=g onclick="closeAdd()">Close</button></div>
<div class=tabs2>${[['exp', 'Expense'], ['earn', 'Earning'], ['loan', 'Loan']].map(([k, v]) => `<button class="${addKind == k ? 'on' : ''}" onclick="addKind='${k}';drawAdd()">${v}</button>`).join('')}</div>${forms[addKind]('q')}</div></div>`;
  setTimeout(() => {
    const a = $('q_a');
    if (a) a.focus();
  }, 60);
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeAdd();
});
