import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// `npm run dev` serves the React app and the API together on one port. On Vercel the same API runs as a function.
// With DATABASE_URL=pglite:./.data/dev the API uses a local Postgres (PGlite) instead of Neon, so nothing else is needed.
const apiDev = (mode: string): Plugin => ({
  name: 'finance-api-dev',
  configureServer(server) {
    Object.assign(process.env, loadEnv(mode, process.cwd(), ''));
    type DbModule = { setDb: (d: unknown) => void };
    let local: unknown, wired: unknown;
    const useLocalDb = async (): Promise<void> => {
      const url = process.env.DATABASE_URL ?? '';
      if (!url.startsWith('pglite:')) return;
      const dbm = (await server.ssrLoadModule('/server/db.ts')) as DbModule;
      if (wired === dbm) return; // already wired; edits to server files reload the module, which wires it again
      if (!local) local = ((await server.ssrLoadModule('/server/db-pglite.ts')) as { pgliteDb: (dir?: string) => unknown }).pgliteDb(url.slice('pglite:'.length) || undefined);
      dbm.setDb(local);
      wired = dbm;
    };
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith('/api')) return next();
      try {
        await useLocalDb();
        const m = await server.ssrLoadModule('/api/index.ts');
        (m.default as (a: unknown, b: unknown, c: unknown) => void)(req, res, next);
      } catch (e) {
        server.ssrFixStacktrace(e as Error);
        next(e);
      }
    });
  },
});

export default defineConfig(({ mode }) => ({
  plugins: [react(), apiDev(mode)],
  build: { chunkSizeWarningLimit: 900 },
}));
