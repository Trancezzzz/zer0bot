import { resolve } from 'node:path';
import { defineConfig } from 'electron-vite';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Strict CSP in production. Dev needs inline scripts + websocket for React refresh/HMR.
const PROD_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: zfile:; font-src 'self' data:; connect-src 'self'; frame-src zpreview:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const DEV_CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: zfile:; font-src 'self' data:; connect-src 'self' ws:; frame-src zpreview:; object-src 'none'; base-uri 'none'";

function csp(): Plugin {
  return {
    name: 'zer0bot-csp',
    transformIndexHtml: (html, ctx) => html.replace('%CSP%', ctx.server ? DEV_CSP : PROD_CSP),
  };
}

export default defineConfig({
  main: {
    // Bundle everything except native modules: faster startup, smaller package, and pnpm's
    // nested node_modules can't be resolved from out/main at runtime anyway.
    build: { minify: true, externalizeDeps: false, rollupOptions: { external: ['better-sqlite3', 'node-llama-cpp', 'sqlite-vec'] } },
    // fflate's Node build declares a top-level `require` that collides with electron-vite's require
    // shim once minified (breaks the knowledge worker). We only use its sync API, which the
    // plain ESM build has too.
    resolve: { alias: { fflate: resolve(__dirname, 'node_modules/fflate/esm/browser.js') } },
  },
  preload: {
    // Sandboxed preloads can't require node_modules: bundle everything.
    build: {
      minify: true,
      externalizeDeps: false,
      rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } },
    },
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    // electron-vite 6 / Vite 8 don't minify by default; minified bundles parse much faster at startup.
    build: { minify: true, rollupOptions: { input: resolve(__dirname, 'src/renderer/index.html') } },
    plugins: [react(), tailwindcss(), csp()],
  },
});
