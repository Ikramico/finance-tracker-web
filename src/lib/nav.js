import { ui, setUI } from './state.js';
import { toast } from './actions.js';

export const go = (tab) => {
  setUI({ tab });
  window.scrollTo(0, 0);
};
export const goBd = (bdTab) => {
  setUI({ bdTab, tab: 'bd' });
  window.scrollTo(0, 0);
};
// Open the Expense tab filtered to a category (from a chart click).
export const goExp = (c) => {
  setUI({ xf: { ...ui.xf, m: '', c }, tab: 'exp' });
  window.scrollTo(0, 0);
};
export const openAdd = (kind) => setUI({ sheet: kind || { other: 'earn', exp: 'exp', loans: 'loan' }[ui.tab] || 'exp' });
export const closeAdd = () => setUI({ sheet: null });
export const editRow = (key, id) => {
  setUI({ [key]: id });
  window.scrollTo(0, 0);
};

// After saving: close the quick-add sheet (prefix q), clear the row being edited, reset the forms and say so.
export const finish = (p, msg, clear = {}) => {
  ui.fk++;
  setUI({ ...(p === 'q' ? { sheet: null } : {}), editX: null, editE: null, editLn: null, editB: null, ...clear });
  toast(msg);
};
