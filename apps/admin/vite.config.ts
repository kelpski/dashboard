import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const SERVER = here('../../server/src/');
const SNAPSHOT = here('./demo/snapshot.sql.gz');

/** Demo: the snapshot's reference time (dates are shifted forward from it) and a version that resets old copies. */
function snapshotInfo() {
  const buf = readFileSync(SNAPSHOT);
  return { version: createHash('sha256').update(buf).digest('hex').slice(0, 12), t0: process.env.DEMO_T0 ?? '2026-12-11T09:16:47Z' };
}

/**
 * Demo build: bundle the real API (server/src) but swap the parts that need Node or the network
 * for in-browser versions (src/demo/backend).
 */
function demoBackend(): Plugin {
  const swap: Record<string, string> = { 'env.ts': 'env.ts', 'db.ts': 'db.ts', 'lib/crypto.ts': 'crypto.ts', 'migrate.ts': 'migrate.ts', 'services/google.ts': 'google.ts' };
  const demo = (f: string) => here(`./src/demo/backend/${f}`);
  return {
    name: 'roomsir-cc-demo-backend',
    enforce: 'pre',
    async resolveId(source, importer, opts) {
      if (!importer?.startsWith(SERVER)) return null;
      if (source === 'hono/cookie') return demo('cookie.ts');
      if (source.startsWith('node:')) return demo('node-stub.ts');
      const r = await this.resolve(source, importer, { ...opts, skipSelf: true });
      const rel = r?.id.startsWith(SERVER) ? r.id.slice(SERVER.length) : null;
      return rel && swap[rel] ? demo(swap[rel]) : null;
    },
  };
}

/** Normal builds: keep the demo runtime (and the bundled API) out entirely. */
function demoOff(): Plugin {
  const dir = here('./src/demo/');
  return {
    name: 'roomsir-cc-demo-off',
    enforce: 'pre',
    async resolveId(source, importer, opts) {
      if (!importer || importer.startsWith(dir) || !source.includes('demo/')) return null;
      const r = await this.resolve(source, importer, { ...opts, skipSelf: true });
      return r?.id.startsWith(dir) ? here('./src/demo/off.ts') : null;
    },
  };
}

/** Copies the snapshot next to the built app (served as /dashboard/demo/snapshot.sql.gz). */
function demoAssets(): Plugin {
  return {
    name: 'roomsir-cc-demo-assets',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'demo/snapshot.sql.gz', source: readFileSync(SNAPSHOT) });
    },
  };
}

export default defineConfig(({ mode }) => {
  const isDemo = mode === 'demo';
  const info = isDemo ? snapshotInfo() : { version: '', t0: '' };
  return {
    base: isDemo ? (process.env.DEMO_BASE ?? '/dashboard/') : '/',
    define: { __DEMO_VERSION__: JSON.stringify(info.version), __DEMO_T0__: JSON.stringify(info.t0) },
    plugins: [react(), ...(isDemo ? [demoBackend(), demoAssets()] : [demoOff()])],
    resolve: { alias: { '@': here('./src') } },
    server: { port: 5174, proxy: { '/api': { target: 'http://localhost:8790', changeOrigin: false } } },
    build: isDemo
      ? { outDir: 'dist-demo', sourcemap: false, assetsInlineLimit: 0, chunkSizeWarningLimit: 4000, target: 'es2022' }
      : {
          sourcemap: false,
          assetsInlineLimit: 0, // keep fonts as files so the CSP needs no data: font source
          rollupOptions: { output: { manualChunks: { react: ['react', 'react-dom', 'react-router-dom', '@tanstack/react-query'], charts: ['recharts'] } } },
        },
    optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  };
});
