/**
 * Post-build: write the server-rendered page body into the per-route files that
 * prerender-seo.mjs created (and /_home/index.html for the homepage, built from the
 * head of dist/index.html, which itself stays the empty shell), so crawlers that do
 * not run JavaScript see the content.
 * In a browser the block stays hidden until the app mounts and replaces it
 * (main.tsx uses createRoot().render(), which wipes #root; there is no hydration).
 * Hiding is done by a stylesheet rule only, never by attributes: text extractors
 * drop hidden/aria-hidden subtrees, crawlers do not evaluate stylesheets.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { HEAD_EXTRA, PAGE_ROUTES, pageFile } from './lib/prerender-checks.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');

const { renderPage } = await import(pathToFileURL(path.join(root, '.prerender', 'entry-prerender.js')).href);

for (const route of PAGE_ROUTES) {
  const rel = pageFile(route);
  const file = path.join(distDir, rel);
  // The homepage has no prerender-seo.mjs copy yet: start from dist/index.html (read only).
  const shell = fs.readFileSync(route === '/' ? path.join(distDir, 'index.html') : file, 'utf8');
  if (!shell.includes('<div id="root"></div>') || !shell.includes('</head>')) {
    throw new Error(`prerender-pages: ${route} shell has no empty #root or </head>`);
  }
  const { html } = renderPage(route);
  // Replacer functions: the rendered HTML may contain `$` sequences.
  const out = shell
    .replace('</head>', () => `${HEAD_EXTRA}</head>`)
    .replace('<div id="root"></div>', () => `<div id="root"><div data-prerendered>${html}</div></div>`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, out);
  console.log(`prerender-pages: ${route} -> ${rel} (${html.length} bytes of HTML)`);
}
