/**
 * Checks the pre-rendered page bodies in dist/ (run with: npm run verify:prerender).
 *
 * Crawlers that do not run JavaScript read the per-route files as served. Each of the
 * 12 pages (list and file paths come from functions/lib/routing.js) must hold the I4
 * contract (one [data-prerendered] wrapper as the only child of #root, hidden only by
 * the head stylesheet, undone by the shared noscript rule), exactly one <h1>, a minimum
 * of visible words, and resolvable local references; /felnottkepzes must list the title
 * of every active training. dist/index.html must still have an empty #root (shell for
 * /admin, /jogi and unknown paths). Thresholds are deliberately generic: an editor
 * shortening a text must not block a deploy. The visible word count is printed.
 *
 * A built-in self-test runs first: the page check must fail on the empty shell, on a
 * page hidden by the `hidden` attribute and on text inside hidden subtrees, count text
 * after such a subtree again, and pass on a good page.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isKnownPagePath, normalizePath } from '../functions/lib/routing.js';
import {
  HIDE_RULE,
  NOSCRIPT_CSS,
  PAGE_ROUTES,
  h1Count,
  pageFile,
  rootChildCount,
  rootInner,
  visibleText,
  visibleWordCount,
} from './lib/prerender-checks.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');
const MIN_WORDS = 100;
const squash = (css) => css.replace(/\s+/g, '');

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
  if (!/<style data-prerender-style>/.test(head) || !squash(head).includes(HIDE_RULE)) {
    fail('head lacks the <style data-prerender-style> hide rule');
  }
  const noscript = squash(head.match(/<noscript>\s*<style>([\s\S]*?)<\/style>\s*<\/noscript>/)?.[1] ?? '');
  if (noscript !== squash(NOSCRIPT_CSS)) {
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
const WORDS = (n) => 'word '.repeat(n);
const GOOD_BODY = `<h1>Title</h1><p>${WORDS(150)}</p><a href="/rolunk">link</a>`;
const fixture = (body = GOOD_BODY, wrapperAttrs = '') => `<!doctype html><html><head>
<style data-prerender-style>${HIDE_RULE}</style>
<noscript><style>${NOSCRIPT_CSS}</style></noscript>
</head><body><div id="root"><div data-prerendered${wrapperAttrs}>${body}</div></div></body></html>`;
const selfOpts = { refExists: () => false };
const selfProblems = (html) => checkPage(html, selfOpts).problems;
const failsOnWords = (html) => selfProblems(html).some((p) => p.includes('visible words'));
const shellFile = path.join(distDir, 'index.html');
const shell = fs.existsSync(shellFile) ? fs.readFileSync(shellFile, 'utf8') : '<div id="root"></div>';
ok(selfProblems(fixture()).length === 0, 'self-test: good page passes');
ok(selfProblems(shell).length > 0, 'self-test: empty shell fails');
ok(selfProblems(fixture(GOOD_BODY, ' hidden')).length > 0, 'self-test: wrapper with hidden attribute fails');
// Text inside an inner hidden subtree is not counted; text after the subtree is.
for (const attr of ['hidden', 'aria-hidden="true"', 'style="color:red;display:none"', 'style="visibility: hidden"']) {
  const hiddenBlock = `<div ${attr}><section><p>${WORDS(150)}</p></section></div>`;
  ok(failsOnWords(fixture(`<h1>Title</h1>${hiddenBlock}`)), `self-test: text inside a subtree with ${attr} is not counted`);
  ok(
    !failsOnWords(fixture(`<h1>Title</h1>${hiddenBlock}<p>${WORDS(150)}</p>`)),
    `self-test: text after a closed ${attr} subtree is counted again`,
  );
}
ok(
  !failsOnWords(fixture(`<h1>Title</h1><div hidden><br><img src="/a.png"><p>x</p></div><p>${WORDS(150)}</p>`)),
  'self-test: void elements inside a hidden subtree do not break the depth tracking',
);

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
for (const route of PAGE_ROUTES) {
  const file = path.join(distDir, pageFile(route));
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

// dist/index.html is the shell for /admin, /jogi and unknown paths: it must stay empty.
ok(fs.existsSync(shellFile) && rootInner(shell)?.trim() === '', 'dist/index.html keeps an empty #root');

console.log(failures ? `\n${failures} failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
