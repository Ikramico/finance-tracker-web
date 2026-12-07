import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { createRequire } from 'node:module';

// `npm run dev` serves the React app and the Express API (api/index.js) together on one port,
// so there is nothing else to start. On Vercel the same file runs as a serverless function.
const apiDev = (mode) => ({
  name: 'finance-api-dev',
  configureServer(server) {
    Object.assign(process.env, loadEnv(mode, process.cwd(), ''));
    const api = createRequire(import.meta.url)('./api/index.js');
    server.middlewares.use((req, res, next) => (req.url.startsWith('/api') ? api(req, res, next) : next()));
  },
});

export default defineConfig(({ mode }) => ({
  plugins: [react(), apiDev(mode)],
  build: { chunkSizeWarningLimit: 900 },
}));
