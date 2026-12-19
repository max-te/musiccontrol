import { readFileSync } from 'node:fs';
import { paraglideVitePlugin } from '@inlang/paraglide-js';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { svelteTesting } from '@testing-library/svelte/vite';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const kodiHttp = env.KODI_URL || 'http://localhost:8080';
  const kodiWs = env.KODI_WS_URL || 'ws://localhost:9090';
  // Kodi serves HTTP JSON-RPC on :8080/jsonrpc and WebSocket JSON-RPC on :9090/jsonrpc.
  // In dev both go through Vite so the app is always same-origin; the WS path is /kodi-ws.
  const proxy = {
    '/jsonrpc': { target: kodiHttp, changeOrigin: true },
    '/image': { target: kodiHttp, changeOrigin: true },
    '/kodi-ws': {
      target: kodiWs,
      ws: true,
      rewrite: (path: string) => path.replace(/^\/kodi-ws/, '/jsonrpc'),
    },
  };

  return {
    base: './',
    define: { __APP_VERSION__: JSON.stringify(pkg.version) },
    plugins: [
      paraglideVitePlugin({
        project: './project.inlang',
        outdir: './src/paraglide',
        strategy: ['localStorage', 'preferredLanguage', 'baseLocale'],
        localStorageKey: 'mc.locale',
        // Pin layout and dev flag so build, dev, and vitest share one Paraglide cache.
        outputStructure: 'locale-modules',
        emitTsDeclarations: true,
        isDevelopment: 'import.meta.env.DEV',
      }),
      svelte(),
      // The plugin adds its cleanup file only to the root config, which the projects do not
      // pick up, so setupFiles lists the cleanup file instead.
      svelteTesting({ autoCleanup: false }),
    ],
    server: { host: true, proxy },
    preview: { host: true, proxy },
    test: {
      environment: 'jsdom',
      setupFiles: ['@testing-library/svelte/vitest', './tests/setup.ts'],
      // Files in one worker share modules and the jsdom window, so each test must clean up its own
      // state. A fresh environment per file makes the run about three times slower.
      isolate: false,
      // The projects inherit the options above. Vitest merges arrays, so include stays per project.
      projects: [
        {
          test: {
            name: 'parallel',
            include: [
              'tests/unit/**/*.test.ts',
              'tests/component/**/*.test.ts',
              'tests/integration/**/*.test.ts',
            ],
            exclude: ['**/*.sequential.test.ts'],
            sequence: { groupOrder: 0 },
          },
        },
        {
          // For wall-clock budgets: these files run one at a time, after all parallel files.
          test: {
            name: 'sequential',
            include: ['tests/**/*.sequential.test.ts'],
            fileParallelism: false,
            sequence: { groupOrder: 1 },
          },
        },
      ],
    },
  };
});
