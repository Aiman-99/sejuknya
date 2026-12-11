/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Dev only: Vite does not serve /api, so route POST /api/ai/query and
 * POST /api/ai/extract to the same framework-agnostic handlers the Vercel
 * functions use. Env (incl. AI_API_KEY) is read server-side here and never
 * reaches the browser bundle.
 */
function aiQueryDevApi(): Plugin {
  return {
    name: 'sejuk-ai-query-dev-api',
    apply: 'serve',
    configureServer(server) {
      const env = { ...loadEnv(server.config.mode, process.cwd(), ''), ...process.env };
      type Result = { status: number; body: unknown };
      const route = (path: string, maxChars: number, run: (body: unknown, clientId: string) => Promise<Result>) =>
        server.middlewares.use(path, (req, res) => {
          const send = (status: number, body: unknown) => {
            res.statusCode = status;
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify(body));
          };
          if (req.method !== 'POST') return send(405, { error: 'method_not_allowed', message: 'Use POST.' });
          let raw = '';
          let tooBig = false;
          req.on('data', (c: Buffer) => {
            if (tooBig) return;
            raw += c.toString('utf8');
            if (raw.length > maxChars) {
              tooBig = true;
              send(413, { error: 'too_large', message: 'Request body too large.' });
              req.destroy();
            }
          });
          req.on('end', async () => {
            if (tooBig) return;
            try {
              let body: unknown;
              try {
                body = JSON.parse(raw || '{}');
              } catch {
                return send(400, { error: 'bad_request', message: 'Invalid JSON.' });
              }
              const result = await run(body, req.socket.remoteAddress ?? 'dev');
              send(result.status, result.body);
            } catch (e) {
              server.config.logger.error(`[ai] dev api error: ${e instanceof Error ? e.message : String(e)}`);
              send(500, { error: 'upstream', message: 'Dev API error (see terminal).' });
            }
          });
        });
      const loadDeps = async () =>
        (await server.ssrLoadModule('/src/features/ai/server/deps.ts')) as typeof import('./src/features/ai/server/deps');

      route('/api/ai/query', 50_000, async (body, clientId) => {
        const { createDeps } = await loadDeps();
        const { handle } = (await server.ssrLoadModule('/src/features/ai/server/handler.ts')) as typeof import('./src/features/ai/server/handler');
        const deps = createDeps(env);
        if (!deps) return { status: 503, body: { error: 'not_configured', message: 'Supabase env vars missing.' } };
        return handle(body, deps, { clientId });
      });
      // ~4.5 MB like Vercel's body limit (base64 of a 3 MB file + JSON).
      route('/api/ai/extract', 4_600_000, async (body, clientId) => {
        const { createExtractDeps } = await loadDeps();
        const { handleExtract } = (await server.ssrLoadModule('/src/features/ai/server/extract.ts')) as typeof import('./src/features/ai/server/extract');
        return handleExtract(body, createExtractDeps(env), { clientId });
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), aiQueryDevApi()],
  build: {
    rolldownOptions: {
      output: {
        // Long-lived vendor chunks: they keep their hash across app deploys, so
        // returning phones only re-download the small app chunks. Recharts (and
        // its d3 deps) stays with the lazily loaded dashboard.
        codeSplitting: {
          groups: [
            { name: 'vendor-react', test: /node_modules[\\/](react|react-dom|scheduler|react-router|cookie|set-cookie-parser)[\\/]/, priority: 30 },
            { name: 'vendor-supabase', test: /node_modules[\\/](@supabase|tslib|iceberg-js)[\\/]/, priority: 20 },
            { name: 'vendor-recharts', test: /node_modules[\\/](recharts|d3-[^\\/]+|victory-vendor|internmap|decimal\.js-light|es-toolkit|eventemitter3|immer|redux|@reduxjs|reselect|react-redux|use-sync-external-store|clsx|tiny-invariant)[\\/]/, priority: 10 },
          ],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test-setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'tests/**/*.test.{ts,tsx}'],
    css: false,
    // Form tests with userEvent typing can exceed 5 s when the suite runs in parallel.
    testTimeout: 15_000,
  },
});
