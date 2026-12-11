// The app's shared state. The calculation code reads W (workspace), D (data) and AG (agency book) directly,
// so they are exported as live bindings: change them only through the setters below, then call render().
// Sign-in lives in an HttpOnly cookie that scripts cannot read, so there is no token here.
import { useSyncExternalStore } from 'react';
import { normCfg, today } from './core';
import type { AgCfg, AgEmp, AgTx, Data, Me, SharedGroup, Workspace } from './types';

export const EMPTY_ME: Me = { u: '', plan: 'free', planUntil: null, created: null, mfa: false, roles: [], recoveryLeft: 0, legacyRecovery: false };
const emptyWs = (): Workspace => ({ id: 0, name: '', cfg: normCfg({}), raw: normCfg({}) });
const emptyData = (): Data => ({ daily: [], led: [], base: [], agl: [], osrc: [], ecat: [] });

export interface Agency {
  id: number | null;
  name: string;
  cfg: AgCfg;
  tx: AgTx[];
  emp: AgEmp[];
  members: any[]; // eslint-disable-line @typescript-eslint/no-explicit-any
  mine: boolean;
  books: any[]; // eslint-disable-line @typescript-eslint/no-explicit-any
}

export let SIGNED_IN = false; // true once the server accepted the session cookie
export let WS: Array<{ id: number; name: string; kind?: string }> = [];
export let W: Workspace = emptyWs(); // the workspace in use (id 0 = none loaded yet)
export const hasWorkspace = (): boolean => W.id !== 0;
export let D: Data = emptyData();
export let CK: Record<string, any> = {}; // eslint-disable-line @typescript-eslint/no-explicit-any -- results of calc() and loanInfo(), kept until the data changes or the screen is drawn again
export let ME: Me = EMPTY_ME; // the signed-in account
export let SHARED: SharedGroup[] = []; // shared groups as the server sent them (names as stored, before they are shown with your own name)
export const AG: Agency = { id: null, name: '', cfg: { founders: [], countPersonal: true, openCash: 0, firstMonth: '', reportDate: '' }, tx: [], emp: [], members: [], mine: false, books: [] };

export const setSignedIn = (v: boolean): void => { SIGNED_IN = v; };
export const setWS = (v: typeof WS): void => { WS = v; };
export const setW = (v: Workspace | null): void => {
  W = v ?? emptyWs();
  CK = {};
};
export const setD = (v: Data): void => {
  D = v;
  CK = {}; // whatever was calculated from the old data is out of date
};
export const setME = (v: Me): void => { ME = v; };
export const setShared = (v: SharedGroup[]): void => { SHARED = v; };

export interface Ui {
  tab: string; bdTab: string; adTab: string; dd: string; rng: number;
  fcApp: string; fcDays: number; ivG: string; ivMe: boolean; pvaMonth: string; otM: string;
  xf: { m: string; c: string; q: string }; agt: string; agf: { m: string; t: string; q: string };
  editX: number | null; editLoan: number | null; editLn: number | null; editE: number | null; editB: number | null; agTxEdit: number | null; agEmpEdit: number | null;
  fk: number; sheet: string | null; pg: Record<string, { page: number; size: number; n: number }>;
}
// Screen state: which tab, which row is being edited, filters. Changing it redraws the app.
export const ui: Ui = {
  tab: 'dash', bdTab: 'over', adTab: 'pay', dd: today(), rng: 30,
  fcApp: '', fcDays: 0, ivG: '', ivMe: false, pvaMonth: '', otM: '',
  xf: { m: '', c: '', q: '' }, agt: 'over', agf: { m: '', t: '', q: '' },
  editX: null, editLoan: null, editLn: null, editE: null, editB: null, agTxEdit: null, agEmpEdit: null,
  fk: 0, // changes after a save, so the forms start empty again
  sheet: null, // the + sheet: null, 'exp', 'earn' or 'loan'
  pg: {}, // page of each long list
};

let version = 0;
const subs = new Set<() => void>();
export function render(): void {
  CK = {};
  version++;
  subs.forEach((s) => s());
}
export const setUI = (patch: Partial<Ui>): void => {
  Object.assign(ui, patch);
  render();
};
export const useStore = () => useSyncExternalStore((cb) => (subs.add(cb), () => subs.delete(cb)), () => version, () => version);

export function logout(): void {
  SIGNED_IN = false;
  W = emptyWs();
  D = emptyData();
  SHARED = [];
  WS = [];
  ME = EMPTY_ME;
  AG.id = null;
  render();
}

export const groupNames = (): string[] => Object.keys(W.cfg.groups);
export const grpOf = (r: { grp?: string | null }): string => (r.grp && W.cfg.groups[r.grp] ? r.grp : groupNames()[0]);
