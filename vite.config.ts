import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// @ts-expect-error shared Node ESM helper has no TypeScript declaration
import { readSourceStatus } from './scripts/source-status.mjs';

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'local-source-status',
      configureServer(server) {
        server.middlewares.use('/api/source-status', (_req, res) => {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(readSourceStatus()));
        });
      },
    },
  ],
  base: './',
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
  },
  server: {
    host: '127.0.0.1',
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
  },
});
