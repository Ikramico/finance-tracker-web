import { ui, setUI, type Ui } from './state';
import { toast } from './actions';

export const go = (tab: string): void => {
  setUI({ tab });
  window.scrollTo(0, 0);
};
export const goBd = (bdTab: string): void => {
  setUI({ bdTab, tab: 'bd' });
  window.scrollTo(0, 0);
};
// Open the Expense tab filtered to a category (from a chart click).
export const goExp = (c: string): void => {
  setUI({ xf: { ...ui.xf, m: '', c }, tab: 'exp' });
  window.scrollTo(0, 0);
};
export const openAdd = (kind?: string): void => setUI({ sheet: kind || ({ other: 'earn', exp: 'exp', loans: 'loan' } as Record<string, string>)[ui.tab] || 'exp' });
export const closeAdd = (): void => setUI({ sheet: null });
export const editRow = (key: keyof Ui, id: number | null): void => {
  setUI({ [key]: id });
  window.scrollTo(0, 0);
};

// After saving: close the quick-add sheet (prefix q), clear the row being edited, reset the forms and say so.
export const finish = (p: string, msg: string, clear: Partial<Ui> = {}): void => {
  ui.fk++;
  setUI({ ...(p === 'q' ? { sheet: null } : {}), editX: null, editE: null, editLn: null, editB: null, ...clear });
  toast(msg);
};
