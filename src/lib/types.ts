// Shapes of the data the app stores and calculates with.
export type Num = number | string; // form fields hold text until saved; calculations always convert with +x
export type Partner = [name: string, percent: number];

export interface Group {
  share: number;
  lag: number;
  pool: number;
  investors: string[];
  partners: Partner[];
  /** A group with no apps normally predicts from your last 3 months; set this to turn that off. */
  noPredict?: boolean;
  /** Set by the app for a group shared with other people: the id of the shared workspace, your role and name in it. */
  shared?: number;
  role?: string;
  who?: string;
  owner?: boolean;
  members?: Member[];
}
export interface Cost {
  living: number;
  medical: number;
  agency: number;
  dps: number;
  other: number;
  tour: number;
  tourStart: number;
  tourEvery: number;
}
export interface Loan {
  name: string;
  principal: Num;
  rate: Num;
  months: Num;
  first?: string;
  before: Num;
  note?: string;
}
export interface Cfg {
  me: string;
  apps: string[];
  groups: Record<string, Group>;
  appGroup: Record<string, string>;
  c: number;
  b: number;
  kw: number;
  kp: number;
  auto: boolean;
  rebase: number;
  fmin: number;
  fmax: number;
  promoDelay: number;
  open: number;
  cashFrom: string;
  bd: number;
  planStart: string;
  planMonths: number;
  promoBudget: number;
  promoLead: number;
  cost: Cost;
  loans: Loan[];
  agencyId: number | null;
  agFounder: string;
  /** Set by the app when the forecast settings come from a shared group (its id). */
  paramsFrom?: number;
}

export interface DailyRow {
  d: string;
  app: string;
  rev: number | null;
  web: number | null;
  push: number | null;
  added_by?: string | null;
  ws?: number;
  shared?: boolean;
}
export interface LedRow {
  id: number;
  d: string;
  cat: string;
  amt: number;
  note: string | null;
  party: string | null;
  link: string | null;
  grp: string | null;
  src?: string | null;
  added_by?: string | null;
  ws?: number;
  shared?: boolean;
}
export interface BaseRow {
  d: string;
  app: string;
  rev: number;
  ws?: number;
  shared?: boolean;
}
export interface AgLink {
  src: number;
  type: string;
  cat: string;
  [k: string]: unknown;
}
export interface Osrc {
  id: number;
  name: string;
  monthly: number;
  from_m: string | null;
  to_m: string | null;
}
export interface Ecat {
  id: number;
  name: string;
  monthly: number;
  every_n: number;
  start_m: string | null;
  pos: number;
}
export interface Data {
  daily: DailyRow[];
  led: LedRow[];
  base: BaseRow[];
  agl: AgLink[];
  osrc: Osrc[];
  ecat: Ecat[];
}
export interface Member {
  /** Username, or 'me' for the signed-in person. */
  u: string;
  who: string;
  role: string;
  owner?: boolean;
}
/** A shared group as the server sends it. */
export interface SharedGroup {
  id: number;
  name: string;
  cfg: { groups: Record<string, Group>; apps?: string[]; appGroup?: Record<string, string> };
  role: string;
  who: string;
  mine: boolean;
  members: Member[];
  daily: DailyRow[];
  base: BaseRow[];
  led: LedRow[];
}
export interface Workspace {
  id: number;
  name: string;
  kind?: string;
  cfg: Cfg;
  raw: Cfg;
}

export interface Me {
  u: string;
  plan: string;
  planUntil: number | null;
  created: number | null;
  mfa: boolean;
  roles: string[];
  recoveryLeft: number;
  legacyRecovery: boolean;
}

// ---- Agency book ----
export interface Founder {
  name: string;
  pct: number;
}
export interface AgCfg {
  founders: Founder[];
  countPersonal: boolean;
  openCash: number;
  firstMonth: string;
  reportDate: string;
}
export interface AgTx {
  id?: number;
  d: string;
  type: string;
  cat: string | null;
  descr: string | null;
  founder: string | null;
  amt: number;
  emp: string | null;
  note: string | null;
  src?: number | null;
}
export interface AgEmp {
  id?: number;
  name: string;
  desig: string | null;
  started: string;
  ended: string;
  monthly: number | null;
}
