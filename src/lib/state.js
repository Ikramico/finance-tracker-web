// The app's shared state. The calculation code reads W (workspace), D (data) and AG (agency book) directly,
// so they are exported as live bindings: change them only through the setters below, then call render().
import { useSyncExternalStore } from 'react';
import { today } from './core.js';

const ls = typeof localStorage !== 'undefined' ? localStorage : {};
export let T = ls.t || null; // sign-in token
export let WS = [];
export let W = null; // the workspace in use
export let D = { daily: [], led: [], base: [], agl: [], osrc: [], ecat: [] };
export let CK = {}; // results of calc() and loanInfo(), kept until the data changes or the screen is drawn again
export let ME = { u: '', plan: 'free', planUntil: null }; // the signed-in account
export let SHARED = []; // shared groups as the server sent them (names as stored, before they are shown with your own name)
export const AG = { id: null, name: '', cfg: null, tx: [], emp: [], members: [], mine: false, books: [] };

export const setT = (v) => { T = v; };
export const setWS = (v) => { WS = v; };
export const setW = (v) => {
  W = v;
  CK = {};
};
export const setD = (v) => {
  D = v;
  CK = {}; // whatever was calculated from the old data is out of date
};
export const setME = (v) => { ME = v; };
export const setShared = (v) => { SHARED = v; };

// Screen state: which tab, which row is being edited, filters. Changing it redraws the app.
export const ui = {
  tab: 'dash', bdTab: 'over', dd: today(), rng: 30,
  fcApp: '', fcDays: 0, ivG: '', ivMe: false, pvaMonth: '', otM: '',
  xf: { m: '', c: '', q: '' }, agt: 'over', agf: { m: '', t: '', q: '' },
  editX: null, editLoan: null, editLn: null, editE: null, editB: null, agTxEdit: null, agEmpEdit: null,
  fk: 0, // changes after a save, so the forms start empty again
  sheet: null, // the + sheet: null, 'exp', 'earn' or 'loan'
  pg: {}, // page of each long list
};

let version = 0;
const subs = new Set();
export function render() {
  CK = {};
  version++;
  subs.forEach((s) => s());
}
export const setUI = (patch) => {
  Object.assign(ui, patch);
  render();
};
export const useStore = () => useSyncExternalStore((cb) => (subs.add(cb), () => subs.delete(cb)), () => version, () => version);

export function logout() {
  T = null;
  W = null;
  SHARED = [];
  ME = { u: '', plan: 'free', planUntil: null };
  delete ls.t;
  render();
}

export const groupNames = () => Object.keys(W.cfg.groups);
export const grpOf = (r) => (r.grp && W.cfg.groups[r.grp] ? r.grp : groupNames()[0]);
