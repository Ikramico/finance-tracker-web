import type { Row } from './db.js';

export interface AuthUser {
  id: number;
  u: string;
  /** Public id of the current session (safe to show; it is not the cookie value). */
  pid: string;
  mfa: boolean;
  stepupUntil: number;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
      roles?: string[];
      /** Workspace the caller was allowed into (see routes/access.ts). */
      w?: Row;
      /** Role in that workspace: owner, editor or viewer. */
      role?: string;
      /** Name to stamp on entries in a shared group. */
      uname?: string | null;
      /** Agency book the caller belongs to. */
      ag?: Row;
      /** Raw JSON body, kept for webhook signature checks. */
      rawBody?: Buffer;
    }
  }
}
