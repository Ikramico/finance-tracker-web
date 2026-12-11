// Finance Tracker API: one Express app that runs as a single Vercel function.
import express, { type ErrorRequestHandler, type Request } from 'express';
import './types.js';
import { env } from './env.js';
import { fail, wrap } from './http.js';
import { migrate } from './migrations.js';
import { admin } from './routes/admin.js';
import { agency } from './routes/agency.js';
import { auth } from './routes/auth.js';
import { billing, billingPublic } from './routes/billing.js';
import { cron } from './routes/cron.js';
import { groups } from './routes/groups.js';
import { workspaces } from './routes/workspaces.js';
import { apiHeaders, csrf, signedIn } from './security/guards.js';

export function createApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '4mb', verify: (req, _res, buf) => void ((req as Request).rawBody = buf) }));

  const api = express.Router();
  api.use(apiHeaders);
  api.get('/health', (_req, res) => void res.json({ ok: 1 }));

  // Configuration problems show up in the logs by name instead of as mysterious failures later.
  api.use(wrap(async (_req, res, next) => {
    try {
      void env.secret;
      void env.mfaKey;
    } catch (e) {
      console.error('Server is not configured:', (e as Error).message);
      return fail(res, 500, 'Server is not configured');
    }
    await migrate();
    next();
  }));
  api.use(csrf);

  api.use('/auth', auth);
  api.use('/billing', billingPublic);
  api.use('/cron', cron);
  api.use(signedIn);
  api.use('/billing', billing);
  api.use('/admin', admin);
  api.use(workspaces);
  api.use(groups);
  api.use(agency);
  app.use('/api', api);

  // Malformed JSON and anything that slipped through.
  const onError: ErrorRequestHandler = (err: { status?: number; type?: string }, _req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.type === 'entity.parse.failed') return fail(res, 400, 'Bad request');
    if (err.type === 'entity.too.large') return fail(res, 413, 'Too much data in one request');
    console.error(err);
    fail(res, err.status ?? 500, err.status && err.status < 500 ? 'Bad request' : 'Server error');
  };
  app.use(onError);
  return app;
}
