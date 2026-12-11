// Postgres running inside Node (PGlite). Used by the tests and by the local dev server (DATABASE_URL=pglite:./.data/dev, see vite.config.ts).
// Production never imports this file, so PGlite is not part of the deployed function.
import { mkdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import type { Db, Row } from './db.js';

export function pgliteDb(dataDir?: string): Db {
  if (dataDir) mkdirSync(dataDir, { recursive: true });
  const pg = new PGlite(dataDir);
  return {
    q: async (text, params = []) => (await pg.query(text, params)).rows as Row[],
    batch: (stmts) =>
      pg.transaction(async (tx) => {
        const out: Row[][] = [];
        for (const s of stmts) out.push((await tx.query(s.text, s.params ?? [])).rows as Row[]);
        return out;
      }),
  };
}
