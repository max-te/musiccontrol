/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs';
import { paraglideVitePlugin } from '@inlang/paraglide-js';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { svelteTesting } from '@testing-library/svelte/vite';
import { defineConfig, loadEnv } from 'vite';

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
      }),
      svelte(),
      svelteTesting(),
    ],
    server: { host: true, proxy },
    preview: { host: true, proxy },
    test: {
      environment: 'jsdom',
      setupFiles: ['./tests/setup.ts'],
      include: [
        'tests/unit/**/*.test.ts',
        'tests/component/**/*.test.ts',
        'tests/integration/**/*.test.ts',
      ],
    },
  };
});
