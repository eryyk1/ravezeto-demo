/**
 * Checks the pre-rendered page bodies in dist/ (run with: npm run verify:prerender).
 *
 * Crawlers that do not run JavaScript read the per-route files as served. Each of the
 * 12 pages (list and file paths come from functions/lib/routing.js) must hold the I4
 * contract (one [data-prerendered] wrapper as the only child of #root, hidden only by
 * the head stylesheet, undone by the shared noscript rule), exactly one <h1>, a minimum
 * of visible words, and resolvable local references; /felnottkepzes must list the title
 * of every active training. Each page holds exactly one JSON-LD block (the managed one)
 * with exactly one Organization node and the node types its content implies (Course per
 * active training, Review per testimonial, Person per active team member, FAQPage,
 * services), counted against the content the renderer used; /referenciak must show the
 * text of every testimonial (one .tst-item each, exactly one active) in its visible text; its Consent Mode / Google
 * tag head block is byte-identical to dist/index.html. dist/index.html must still have an empty #root (shell for
 * /admin, /jogi and unknown paths). Thresholds are deliberately generic: an editor
 * shortening a text must not block a deploy. The visible word count is printed.
 *
 * A built-in self-test runs first: the page check must fail on the empty shell, on a
 * page hidden by the `hidden` attribute and on text inside hidden subtrees, count text
 * after such a subtree again, and pass on a good page; JSON-LD embedding must survive a
 * `</script>` payload, and the graph builder must follow the content it is given.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isKnownPagePath, normalizePath } from '../functions/lib/routing.js';
import {
  HIDE_RULE,
  NOSCRIPT_CSS,
  PAGE_ROUTES,
  consentBlock,
  embedJsonLd,
  h1Count,
  jsonLdBlocks,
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


const FAQ_ROUTES = new Set(['/', '/palyazatok', '/tanacsadas', '/felnottkepzes', '/kapcsolat']);
const nodeTypes = (node) => [node['@type']].flat();
const nodesOf = (graph, type) => graph.filter((n) => nodeTypes(n).includes(type));
const sameList = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Failed-check messages for the structured data of one page; empty means it passes. */
function checkStructuredData(html, route, content, shellConsent) {
  const problems = [];
  const fail = (msg) => problems.push(msg);
  const blocks = jsonLdBlocks(html);
  if (html.includes('data-prerender="organization"')) fail('leftover data-prerender="organization" block');
  if (blocks.length !== 1) {
    fail(`expected exactly one JSON-LD block, found ${blocks.length}`);
    return problems;
  }
  if (!/data-managed=["']structured-data["']/.test(blocks[0].attrs)) fail('JSON-LD block lacks data-managed="structured-data"');
  let graph;
  try {
    graph = JSON.parse(blocks[0].body)['@graph'];
  } catch (err) {
    fail(`JSON-LD block does not parse: ${err.message}`);
    return problems;
  }
  if (!Array.isArray(graph)) {
    fail('JSON-LD has no @graph array');
    return problems;
  }
  const orgs = nodesOf(graph, 'Organization').length;
  if (orgs !== 1) fail(`expected exactly one Organization node, found ${orgs}`);
  if (FAQ_ROUTES.has(route) && !nodesOf(graph, 'FAQPage').length) fail('FAQPage node missing');

  if (route === '/felnottkepzes') {
    const names = nodesOf(graph, 'Course').map((n) => n.name);
    if (!sameList(names, content.trainingTitles)) fail(`Course names differ from the ${content.trainingTitles.length} active training titles`);
    if (!nodesOf(graph, 'ItemList').length) fail('ItemList node missing');
  }
  if (route === '/referenciak') {
    const bodies = nodesOf(graph, 'Review').map((n) => n.reviewBody);
    if (!sameList(bodies, content.testimonials.map((t) => t.quotes.join(' ')))) {
      fail(`Review nodes (${bodies.length}) differ from the ${content.testimonials.length} testimonials`);
    }
  }
  if (route === '/rolunk') {
    const names = nodesOf(graph, 'Person').map((n) => n.name);
    if (!sameList(names, content.teamNames)) fail(`Person names differ from the ${content.teamNames.length} active team members`);
  }
  if (route === '/tanacsadas') {
    const services = nodesOf(graph, 'ItemList').flatMap((l) => l.itemListElement.map((e) => e.item)).filter((i) => i['@type'] === 'Service');
    if (!services.length) fail('services ItemList with Service items missing');
  }
  if (shellConsent && consentBlock(html) !== shellConsent) fail('Consent Mode / Google tag head block differs from dist/index.html');
  return problems;
}

const normSpace = (text) => text.replace(/\s+/g, ' ').trim();
const tstItems = (html) => [...html.matchAll(/\sclass="([^"]*)"/g)].map((m) => m[1].split(/\s+/)).filter((c) => c.includes('tst-item'));

/** Failed-check messages for the testimonial deck of /referenciak: every testimonial readable, one active. */
function checkTestimonials(html, testimonials) {
  const problems = [];
  const text = visibleText(html);
  for (const t of testimonials) {
    for (const line of [...t.quotes, t.who]) {
      if (!text.includes(normSpace(line))) problems.push(`testimonial text missing from the visible text: ${normSpace(line).slice(0, 48)}…`);
    }
  }
  const items = tstItems(html);
  const reviews = jsonLdBlocks(html).flatMap((b) => {
    try {
      return nodesOf(JSON.parse(b.body)['@graph'] ?? [], 'Review');
    } catch {
      return [];
    }
  });
  if (items.length !== testimonials.length || items.length !== reviews.length) {
    problems.push(`.tst-item elements (${items.length}), testimonials (${testimonials.length}) and Review nodes (${reviews.length}) differ`);
  }
  const active = items.filter((c) => c.includes('on')).length;
  if (active !== 1) problems.push(`expected exactly one active .tst-item, found ${active}`);
  return problems;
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

// Self-test: JSON-LD embedding must survive hostile strings.
const hostile = { text: '</script><script>alert(1)</script><!-- x -->', n: [1, '</SCRIPT>'] };
const embedded = embedJsonLd(hostile);
const [embeddedBlock] = jsonLdBlocks(embedded);
ok(jsonLdBlocks(embedded).length === 1, 'self-test: embedded JSON-LD stays a single script element');
ok(!/<\/script|<!--/i.test(embeddedBlock?.body ?? '<'), 'self-test: embedded JSON-LD text contains no </script or <!--');
ok(JSON.stringify(JSON.parse(embeddedBlock?.body ?? 'null')) === JSON.stringify(hostile), 'self-test: embedded JSON-LD round-trips unchanged');
const sdFixture = (...datas) => `<head>${datas.map(embedJsonLd).join('')}</head>`;
const orgNode = { '@type': ['Organization', 'EducationalOrganization'] };
const noContent = { trainingTitles: [], testimonials: [], teamNames: [] };
ok(checkStructuredData(sdFixture({ '@graph': [orgNode] }), '/kapcsolat', noContent).some((p) => p.includes('FAQPage')), 'self-test: missing FAQPage is caught');
ok(checkStructuredData(sdFixture({ '@graph': [orgNode] }, { '@graph': [orgNode] }), '/x', noContent).length > 0, 'self-test: two JSON-LD blocks fail');
ok(checkStructuredData(sdFixture({ '@graph': [orgNode, orgNode] }), '/x', noContent).length > 0, 'self-test: two Organization nodes fail');
ok(checkStructuredData(sdFixture({ '@graph': [orgNode] }), '/x', noContent).length === 0, 'self-test: one block with one Organization passes');

// Self-test: the testimonial check must catch missing and hidden testimonials.
const deckT = [
  { who: 'Anna, Cég', quotes: ['Első idézet "x" & y.', 'Második bekezdés.'] },
  { who: 'Béla, Másik', quotes: ['Harmadik idézet.'] },
];
const deckHtml = ({ drop = false, hideSecond = false } = {}) => {
  const item = (i, t) =>
    `<div class="tst-item${i === 0 ? ' on' : ''}"${i === 1 && hideSecond ? ' hidden' : ''}><blockquote>${t.quotes.map((q) => `<p>${q.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}</p>`).join('')}</blockquote><div>${t.who}</div></div>`;
  const items = deckT.map((t, i) => (drop && i === 1 ? '' : item(i, t))).join('');
  const review = (t) => ({ '@type': 'Review', reviewBody: t.quotes.join(' ') });
  return fixture(`<h1>Title</h1><p>${WORDS(150)}</p>${items}`).replace('</head>', `${embedJsonLd({ '@graph': [orgNode, ...deckT.map(review)] })}</head>`);
};
ok(checkTestimonials(deckHtml(), deckT).length === 0, 'self-test: page with every testimonial passes');
ok(checkTestimonials(deckHtml({ drop: true }), deckT).length > 0, 'self-test: a page missing one testimonial fails');
ok(checkTestimonials(deckHtml({ hideSecond: true }), deckT).length > 0, 'self-test: an inactive testimonial inside a hidden subtree fails');

// Real files.
let entry;
let content = { trainingTitles: [], testimonials: [], teamNames: [] };
try {
  entry = await import(pathToFileURL(path.join(root, '.prerender', 'entry-prerender.js')).href);
  content = entry.getRenderedContent();
  console.log(
    `INFO  rendered content: ${content.trainingTitles.length} active trainings, ${content.testimonials.length} testimonials, ${content.teamNames.length} active team members`,
  );
} catch (err) {
  ok(false, `render bundle .prerender/entry-prerender.js unusable: ${err.message}`);
}
const titles = content.trainingTitles;

// Source test: the graph follows the content it is given (not the code files).
try {
  const ctx = entry.structuredDataContext();
  const firstGroup = ctx.trainingProgrammes[0];
  const changed = {
    ...ctx,
    trainingProgrammes: [
      { ...firstGroup, items: [{ ...firstGroup.items[0], title: 'SOURCE-TEST képzés' }, ...firstGroup.items.slice(1)] },
      ...ctx.trainingProgrammes.slice(1),
    ],
    testimonials: [{ ...ctx.testimonials[0], quotes: ['SOURCE-TEST idézet'] }, ...ctx.testimonials.slice(1)],
  };
  const graphOf = (route) => entry.resolveStructuredData(route, changed)['@graph'];
  ok(nodesOf(graphOf('/felnottkepzes'), 'Course')[0]?.name === 'SOURCE-TEST képzés', 'source test: changed training title reaches the Course node');
  ok(nodesOf(graphOf('/referenciak'), 'Review')[0]?.reviewBody === 'SOURCE-TEST idézet', 'source test: changed testimonial quote reaches the Review body');
} catch (err) {
  ok(false, `source test could not run: ${err.message}`);
}
const shellConsent = consentBlock(shell);
ok(shellConsent !== null, 'dist/index.html has the Consent Mode / Google tag block');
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
  const html = fs.readFileSync(file, 'utf8');
  problems.push(...checkStructuredData(html, route, content, shellConsent));
  if (route === '/referenciak') problems.push(...checkTestimonials(html, content.testimonials));
  for (const p of problems) ok(false, `${route}: ${p}`);
  if (!problems.length) ok(true, `${route}: pre-rendered page is sound`);
}

// dist/index.html is the shell for /admin, /jogi and unknown paths: it must stay empty.
ok(fs.existsSync(shellFile) && rootInner(shell)?.trim() === '', 'dist/index.html keeps an empty #root');

console.log(failures ? `\n${failures} failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
