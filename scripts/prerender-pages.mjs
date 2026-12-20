/**
 * Post-build: write the server-rendered page body into the per-route files that
 * prerender-seo.mjs created, so crawlers that do not run JavaScript see the content.
 * In a browser the block stays hidden until the app mounts and replaces it
 * (main.tsx uses createRoot().render(), which wipes #root; there is no hydration).
 * Hiding is done by a stylesheet rule only, never by attributes: text extractors
 * drop hidden/aria-hidden subtrees, crawlers do not evaluate stylesheets.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');
const ROUTES = ['/felnottkepzes']; // grows with each ticket

const HEAD_EXTRA = `  <style data-prerender-style>#root>[data-prerendered]{display:none}</style>
  <noscript><style>
    #root>[data-prerendered]{display:block}
    .rev,.tagrow .tag{opacity:1!important;transform:none!important}
  </style></noscript>
`;

const { renderPage } = await import(pathToFileURL(path.join(root, '.prerender', 'entry-prerender.js')).href);

for (const route of ROUTES) {
  const file = path.join(distDir, route, 'index.html');
  const shell = fs.readFileSync(file, 'utf8');
  if (!shell.includes('<div id="root"></div>') || !shell.includes('</head>')) {
    throw new Error(`prerender-pages: ${route} shell has no empty #root or </head>`);
  }
  const { html } = renderPage(route);
  // Replacer functions: the rendered HTML may contain `$` sequences.
  const out = shell
    .replace('</head>', () => `${HEAD_EXTRA}</head>`)
    .replace('<div id="root"></div>', () => `<div id="root"><div data-prerendered>${html}</div></div>`);
  fs.writeFileSync(file, out);
  console.log(`prerender-pages: ${route} (${html.length} bytes of HTML)`);
}
