/**
 * Checks the pre-rendered page bodies in dist/ (run with: npm run verify:prerender).
 *
 * Crawlers that do not run JavaScript read dist/<route>/index.html as served. Each
 * checked file must hold the I4 contract (one [data-prerendered] wrapper as the only
 * child of #root, hidden only by the head stylesheet, undone by a noscript rule),
 * exactly one <h1>, a minimum of visible words, resolvable local references and
 * the title of every active training. Thresholds are deliberately generic: an editor
 * shortening a text must not block a deploy. The visible word count is printed.
 *
 * A built-in self-test runs first: the page check must fail on the empty shell and on
 * a page hidden by the `hidden` attribute, and pass on a good page.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isKnownPagePath, normalizePath } from '../functions/lib/routing.js';
import { h1Count, rootChildCount, rootInner, visibleText, visibleWordCount } from './lib/prerender-checks.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');
const MIN_WORDS = 100;
const ROUTES = ['/felnottkepzes']; // pre-rendered routes; grows with each ticket

const HIDE_RULE = '#root>[data-prerendered]{display:none}';
const NOSCRIPT_SHOW = '#root>[data-prerendered]{display:block}';

/** Returns the list of failed-check messages for one page; empty means it passes. */
function checkPage(html, { titles = [], refExists }) {
  const problems = [];
  const fail = (msg) => problems.push(msg);

  const inner = rootInner(html);
  if (!inner?.trimStart().startsWith('<div data-prerendered>')) {
    fail('#root does not start with a plain <div data-prerendered> wrapper');
  } else if (rootChildCount(html) !== 1 || (inner.match(/data-prerendered/g) ?? []).length !== 1) {
    fail('expected exactly one [data-prerendered] wrapper as the only child of #root');
  }
  const head = html.slice(0, html.search(/<body\b/i));
  if (!/<style data-prerender-style>/.test(head) || !head.replace(/\s+/g, '').includes(HIDE_RULE)) {
    fail('head lacks the <style data-prerender-style> hide rule');
  }
  const noscript = head.match(/<noscript>\s*<style>([\s\S]*?)<\/style>\s*<\/noscript>/)?.[1].replace(/\s+/g, '') ?? '';
  if (!noscript.includes(NOSCRIPT_SHOW) || !/\.rev[,{][^}]*opacity:1!important/.test(noscript)) {
    fail('head lacks the <noscript><style> override');
  }

  const h1 = h1Count(html);
  if (h1 !== 1) fail(`expected exactly one <h1>, found ${h1}`);

  const text = visibleText(html);
  const words = visibleWordCount(html);
  if (words < MIN_WORDS) fail(`only ${words} visible words (minimum ${MIN_WORDS})`);

  for (const title of titles) if (!text.includes(title)) fail(`training title missing: ${title}`);

  const refs = [...html.matchAll(/\s(?:src|href)=["'](\/(?!\/)[^"'#?]*)/g)].map((m) => m[1]);
  for (const ref of new Set(refs)) {
    if (!refExists(ref) && !isKnownPagePath(normalizePath(ref))) fail(`unresolved local reference: ${ref}`);
  }
  return { problems, words };
}

let failures = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!cond) failures += 1;
};

// Self-test: the page check must catch what it exists to catch.
const GOOD_BODY = `<h1>Title</h1><p>${'word '.repeat(150)}</p><a href="/rolunk">link</a>`;
const fixture = (wrapperAttrs) => `<!doctype html><html><head>
<style data-prerender-style>${HIDE_RULE}</style>
<noscript><style>${NOSCRIPT_SHOW}.rev,.tagrow .tag{opacity:1!important;transform:none!important}</style></noscript>
</head><body><div id="root"><div data-prerendered${wrapperAttrs}>${GOOD_BODY}</div></div></body></html>`;
const selfOpts = { refExists: () => false };
const shell = fs.existsSync(path.join(distDir, 'index.html'))
  ? fs.readFileSync(path.join(distDir, 'index.html'), 'utf8')
  : '<div id="root"></div>';
ok(checkPage(fixture(''), selfOpts).problems.length === 0, 'self-test: good page passes');
ok(checkPage(shell, selfOpts).problems.length > 0, 'self-test: empty shell fails');
ok(checkPage(fixture(' hidden'), selfOpts).problems.length > 0, 'self-test: wrapper with hidden attribute fails');

// Real files.
let titles = [];
try {
  const entry = await import(pathToFileURL(path.join(root, '.prerender', 'entry-prerender.js')).href);
  titles = entry.getActiveTrainingTitles();
  console.log(`INFO  ${titles.length} active training titles from the render bundle`);
} catch (err) {
  ok(false, `render bundle .prerender/entry-prerender.js unusable: ${err.message}`);
}
const refExists = (ref) => {
  const file = path.join(distDir, ref);
  return file.startsWith(distDir) && fs.existsSync(file) && fs.statSync(file).isFile();
};
for (const route of ROUTES) {
  const file = path.join(distDir, route, 'index.html');
  if (!fs.existsSync(file)) {
    ok(false, `${route}: ${path.relative(root, file)} does not exist`);
    continue;
  }
  const { problems, words } = checkPage(fs.readFileSync(file, 'utf8'), {
    titles: route === '/felnottkepzes' ? titles : [],
    refExists,
  });
  console.log(`INFO  ${route}: ${words} visible words`);
  for (const p of problems) ok(false, `${route}: ${p}`);
  if (!problems.length) ok(true, `${route}: pre-rendered page is sound`);
}

console.log(failures ? `\n${failures} failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
