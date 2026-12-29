import path from 'node:path';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';
import { loadEnv } from 'vite';

/** There is one .env, at the monorepo root. */
const ENV_DIR = path.resolve(import.meta.dirname, '../..');
const env = { ...loadEnv('production', ENV_DIR, ''), ...process.env };

/** The addresses the pages are built with: where this site is served, and the console it leads to. */
const siteUrl = env.VITE_LANDING_URL || 'http://localhost:3004';
const consoleUrl = env.FRONTEND_URL || 'http://localhost:3000';

export default defineConfig({
  site: siteUrl,
  output: 'static',
  // The stylesheet goes in the page, so the first paint waits for no second request.
  build: { inlineStylesheets: 'always' },
  // React draws the design system's marks while the site is built; no page loads it.
  integrations: [react(), sitemap()],
  vite: {
    define: { __CONSOLE_URL__: JSON.stringify(consoleUrl) },
    plugins: [tailwindcss()],
    // Astro's own `cookie` goes in the build it runs to draw the pages: left out, that
    // build finds the older one at the root of `node_modules` (`node-linker=hoisted`).
    environments: { prerender: { resolve: { noExternal: ['cookie'] } } },
  },
});
