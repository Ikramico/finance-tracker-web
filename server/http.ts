import type { NextFunction, Request, RequestHandler, Response } from 'express';

export class HttpError extends Error {
  constructor(
    public status: number,
    public msg: string,
    public code?: string,
  ) {
    super(msg);
  }
}
export const bad = (msg: string, status = 400, code?: string): HttpError => new HttpError(status, msg, code);

export const fail = (res: Response, status: number, e: string, code?: string): void => {
  res.status(status).json(code ? { e, code } : { e });
};

type Handler = (req: Request, res: Response, next: NextFunction) => unknown;
/** Runs an async handler and turns thrown errors into JSON answers. */
export const wrap =
  (fn: Handler): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch((e: unknown) => {
      if (e instanceof HttpError) return fail(res, e.status, e.msg, e.code);
      console.error(e);
      fail(res, 500, 'Server error');
    });
  };

export const norm = (s: unknown): string => String(s ?? '').trim().toLowerCase();
export const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
export const isMonth = (s: unknown): string | null => (typeof s === 'string' && /^\d{4}-\d{2}$/.test(s) ? s : null);
export const isId = (s: unknown): boolean => /^\d+$/.test(String(s));
export const numOrNull = (v: unknown): number | null => (v === '' || v == null || !Number.isFinite(+v) ? null : +v);
export const text = (v: unknown, max = 200): string | null => (v == null || v === '' ? null : String(v).slice(0, max));
export const param = (req: Request, name: string): string => String(req.params[name] ?? '');
