// One small database interface with two drivers: Neon over HTTP in production, PGlite (Postgres in-process) in tests.
// `batch` runs statements that are all known up front as ONE atomic transaction (a change and its audit row, for example).
import { neon } from '@neondatabase/serverless';
import { env } from './env.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;
export interface Stmt {
  text: string;
  params?: unknown[];
}
export interface Db {
  q(text: string, params?: unknown[]): Promise<Row[]>;
  batch(stmts: Stmt[]): Promise<Row[][]>;
}

const neonDb = (url: string): Db => {
  const sql = neon(url);
  return {
    q: (text, params = []) => sql.query(text, params) as Promise<Row[]>,
    batch: (stmts) => sql.transaction((t) => stmts.map((s) => t.query(s.text, s.params ?? []))) as Promise<Row[][]>,
  };
};

let current: Db | undefined;
export const db = (): Db => (current ??= neonDb(env.databaseUrl));
/** Tests and the local dev server replace the driver (see vite.config.ts). */
export const setDb = (d: Db | undefined): void => {
  current = d;
};
export const Q = (text: string, params: unknown[] = []): Promise<Row[]> => db().q(text, params);
export const batch = (stmts: Stmt[]): Promise<Row[][]> => db().batch(stmts);
