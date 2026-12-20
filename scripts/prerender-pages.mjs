/**
 * Post-build: write the server-rendered page body into the per-route files that
 * prerender-seo.mjs created (and /_home/index.html for the homepage, built from the
 * head of dist/index.html, which itself stays the empty shell), so crawlers that do
 * not run JavaScript see the content.
 * In a browser the block stays hidden until the app mounts and replaces it
 * (main.tsx uses createRoot().render(), which wipes #root; there is no hydration).
 * The static Organization JSON-LD block inherited from index.html is replaced by the one
 * managed block built from the same content as the page (the browser's
 * StructuredDataManager replaces that block, so a page never ends up with two).
 * The text comes from the published CMS content (live API, else the build snapshot, else
 * the code defaults; see scripts/lib/prerender-content.mjs). The content used is recorded in
 * .prerender/content.json (for verify-prerender.mjs) and as a rav-prerender marker in each head.
 * Hiding is done by a stylesheet rule only, never by attributes: text extractors
 * drop hidden/aria-hidden subtrees, crawlers do not evaluate stylesheets.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { HEAD_EXTRA, PAGE_ROUTES, embedJsonLd, pageFile } from './lib/prerender-checks.mjs';
import { DEFAULT_CONTENT_URL, loadContent, markerTag } from './lib/prerender-content.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');

const { renderPage } = await import(pathToFileURL(path.join(root, '.prerender', 'entry-prerender.js')).href);

const url = process.env.PRERENDER_CONTENT_URL || DEFAULT_CONTENT_URL;
const used = { ...(await loadContent({ url, snapshotFile: path.join(root, 'public', 'cms', 'published.json') })), built: new Date().toISOString() };
const { warnings, ...contentFile } = used;
for (const warning of warnings) console.warn(`prerender-pages: WARNING ${warning}`);
console.log(`prerender-pages: content source=${used.source} hash=${used.hash}`);
fs.writeFileSync(path.join(root, '.prerender', 'content.json'), JSON.stringify(contentFile));
const marker = markerTag(used);

for (const route of PAGE_ROUTES) {
  const rel = pageFile(route);
  const file = path.join(distDir, rel);
  // The homepage has no prerender-seo.mjs copy yet: start from dist/index.html (read only).
  const shell = fs.readFileSync(route === '/' ? path.join(distDir, 'index.html') : file, 'utf8');
  if (!shell.includes('<div id="root"></div>') || !shell.includes('</head>')) {
    throw new Error(`prerender-pages: ${route} shell has no empty #root or </head>`);
  }
  const { html, structuredData } = renderPage(route, used.payload ?? undefined);
  const staticLd = /<script type="application\/ld\+json">[\s\S]*?<\/script>/;
  if (!staticLd.test(shell)) throw new Error(`prerender-pages: ${route} shell has no static JSON-LD block to replace`);
  // Replacer functions: the rendered HTML may contain `$` sequences.
  const out = shell
    .replace(staticLd, () => embedJsonLd(structuredData))
    .replace('</head>', () => `${HEAD_EXTRA}  ${marker}\n</head>`)
    .replace('<div id="root"></div>', () => `<div id="root"><div data-prerendered>${html}</div></div>`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, out);
  console.log(`prerender-pages: ${route} -> ${rel} (${html.length} bytes of HTML)`);
}
