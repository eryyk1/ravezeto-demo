/**
 * Checks the pre-rendered page bodies in dist/ (run with: npm run verify:prerender).
 *
 * Crawlers that do not run JavaScript read the per-route files as served. Each of the
 * 12 pages (list and file paths come from functions/lib/routing.js) must hold the I4
 * contract (one [data-prerendered] wrapper as the only child of #root, hidden only by
 * the head stylesheet, undone by the shared noscript rule), exactly one <h1> that is not
 * the app's not-found heading (taken from a render of a path the app cannot know), a
 * minimum of visible words, at most a small budget of words inside hidden-flagged
 * subtrees (text extractors drop those), resolvable local references, and every
 * /assets/... script and stylesheet reference of dist/index.html (without them the page
 * stays blank with JavaScript). /felnottkepzes must list the title of every active training.
 * Each page holds exactly one JSON-LD block (the managed one) with exactly one
 * Organization node and the node types its content implies (FAQPage, services, and Course /
 * Review / Person only when the content has active trainings / testimonials / team
 * members), counted against the content the renderer used. /referenciak must show the
 * text of every testimonial in its visible text (one .tst-item each, exactly one active
 * when there are any). Its Consent Mode / Google tag head block is byte-identical to
 * dist/index.html. dist/index.html must still have an empty #root (shell for /admin, /jogi
 * and unknown paths). Every page carries one rav-prerender marker (source, content hash,
 * build time) that equals .prerender/content.json, the content file prerender-pages.mjs
 * wrote: the expectations are derived from that same content (the render bundle's store
 * gets it applied first), so an edited or deactivated CMS item cannot fail the build.
 * Thresholds are deliberately generic: an editor shortening a text must not block a
 * deploy. The visible and hidden-flagged word counts are printed.
 *
 * A built-in self-test runs first: the page check must fail on the empty shell, on a
 * page hidden by the `hidden` attribute, on a large hidden-flagged block, on the
 * not-found page and on a page without the app assets; it must not count text inside
 * hidden subtrees as visible (but count text after such a subtree again), and pass on a
 * good page or a small hidden block; JSON-LD embedding must survive a `</script>` payload,
 * and the graph builder must follow the content it is given; the content loader must
 * pick live / snapshot / defaults correctly (fake fetch, no network).
 * A permanent source test renders with a changed payload and checks that the HTML and
 * the JSON-LD follow it (and fall back to the defaults without one).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isKnownPagePath, normalizePath } from '../functions/lib/routing.js';
import { DEFAULTS_HASH, SOURCES, contentHash, loadContent, markerTag, parseMarker } from './lib/prerender-content.mjs';
import {
  EXPECTED_JSONLD_TYPES,
  HIDE_RULE,
  NOSCRIPT_CSS,
  PAGE_ROUTES,
  consentBlock,
  countWords,
  embedJsonLd,
  h1Count,
  h1Text,
  jsonLdBlocks,
  pageFile,
  rootChildCount,
  rootInner,
  splitText,
  visibleText,
} from './lib/prerender-checks.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');
const MIN_WORDS = 100;
// Words that legitimately sit in hidden-flagged subtrees (mobile menu copy, decorative icons, the contact
// form's honeypot label; at most 28 today). More means page text was hidden from text extractors.
const MAX_HIDDEN_WORDS = 40;
const squash = (css) => css.replace(/\s+/g, '');

/** Returns the list of failed-check messages for one page; empty means it passes. */
function checkPage(html, { titles = [], refExists, appRefs = [], notFoundH1 = '' }) {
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

  if (notFoundH1 && h1Text(html) === notFoundH1) fail(`page is the app's not-found page (<h1> "${notFoundH1}")`);

  const { visible: text, hidden: hiddenText } = splitText(html);
  const words = countWords(text);
  const hidden = countWords(hiddenText);
  if (words < MIN_WORDS) fail(`only ${words} visible words (minimum ${MIN_WORDS})`);
  if (hidden > MAX_HIDDEN_WORDS) fail(`${hidden} words inside hidden-flagged subtrees (maximum ${MAX_HIDDEN_WORDS})`);

  for (const title of titles) if (!text.includes(title)) fail(`training title missing: ${title}`);

  const refs = [...html.matchAll(/\s(?:src|href)=["'](\/(?!\/)[^"'#?]*)/g)].map((m) => m[1]);
  for (const ref of new Set(refs)) {
    if (!refExists(ref) && !isKnownPagePath(normalizePath(ref))) fail(`unresolved local reference: ${ref}`);
  }
  for (const ref of appRefs) {
    if (!refs.includes(ref)) fail(`app asset reference missing (page would stay blank with JavaScript): ${ref}`);
  }
  return { problems, words, hidden };
}

/** The /assets/… references (scripts, stylesheets) the app shell loads. */
const appAssetRefs = (html) => [...new Set([...html.matchAll(/\s(?:src|href)=["'](\/assets\/[^"'#?]*)/g)].map((m) => m[1]))];


const nodeTypes = (node) => [node['@type']].flat();
const nodesOf = (graph, type) => graph.filter((n) => nodeTypes(n).includes(type));
const sameList = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Content-derived node types are expected only when the content has such items (all deactivated is a valid publish). */
const CONTENT_ITEMS = { Course: 'trainingTitles', Review: 'testimonials', Person: 'teamNames' };
const requiresType = (type, content) => !(type in CONTENT_ITEMS) || content[CONTENT_ITEMS[type]].length > 0;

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
  for (const type of EXPECTED_JSONLD_TYPES[route] ?? []) {
    if (!nodesOf(graph, type).length && requiresType(type, content)) fail(`${type} node missing`);
  }

  if (route === '/felnottkepzes') {
    const names = nodesOf(graph, 'Course').map((n) => n.name);
    if (!sameList(names, content.trainingTitles)) fail(`Course names differ from the ${content.trainingTitles.length} active training titles`);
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
  if (testimonials.length && active !== 1) problems.push(`expected exactly one active .tst-item, found ${active}`);
  return problems;
}

/** Failed-check messages for the rav-prerender marker of one page (`used` is .prerender/content.json). */
function checkMarker(html, used) {
  const marker = parseMarker(html);
  if (!marker) return ['rav-prerender marker missing, duplicated or malformed'];
  const problems = [];
  if (used && marker.source !== used.source) problems.push(`marker src=${marker.source} differs from content file (${used.source})`);
  if (used && marker.hash !== used.hash) problems.push(`marker hash=${marker.hash} differs from content file (${used.hash})`);
  if (used && marker.built !== used.built) problems.push(`marker built=${marker.built} differs from content file (${used.built})`);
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
const fixture = (body = GOOD_BODY, wrapperAttrs = '', headExtra = '') => `<!doctype html><html><head>
<style data-prerender-style>${HIDE_RULE}</style>
<noscript><style>${NOSCRIPT_CSS}</style></noscript>${headExtra}
</head><body><div id="root"><div data-prerendered${wrapperAttrs}>${body}</div></div></body></html>`;
const selfOpts = { refExists: () => false };
const selfProblems = (html, opts = {}) => checkPage(html, { ...selfOpts, ...opts }).problems;
const failsOnHidden = (html) => selfProblems(html).some((p) => p.includes('hidden-flagged'));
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

// A hidden-flagged list next to enough visible text must not pass; a small hidden block (menu, icons) must.
const hiddenList = `<div hidden><ul>${'<li>training description words</li>'.repeat(50)}</ul></div>`;
ok(failsOnHidden(fixture(`<h1>Title</h1><p>${WORDS(150)}</p>${hiddenList}`)), 'self-test: ~150 words in a hidden subtree next to ~150 visible words fail on the hidden budget');
ok(!failsOnHidden(fixture(`<h1>Title</h1><p>${WORDS(150)}</p><div hidden><p>${WORDS(10)}</p></div>`)), 'self-test: a small hidden block (~10 words) passes');
ok(
  selfProblems(fixture(`<h1>Title</h1><p>${WORDS(150)}</p>${hiddenList}`)).every((p) => !p.includes('visible words')),
  'self-test: hidden words do not count towards the visible words',
);

// Self-test: a page that is the app's not-found page, and a page that lost the app's assets, fail.
ok(selfProblems(fixture('<h1>Nincs <em>ilyen</em> oldal</h1>' + `<p>${WORDS(150)}</p>`), { notFoundH1: 'Nincs ilyen oldal' }).some((p) => p.includes('not-found')), 'self-test: a page with the not-found <h1> fails');
ok(selfProblems(fixture(), { notFoundH1: 'Nincs ilyen oldal' }).length === 0, 'self-test: a page with another <h1> passes the not-found check');
const appScript = '<script type="module" src="/assets/index-test.js"></script>';
const appCss = '<link rel="stylesheet" href="/assets/index-test.css">';
const appOpts = { appRefs: ['/assets/index-test.js', '/assets/index-test.css'], refExists: () => true };
ok(selfProblems(fixture(GOOD_BODY, '', appScript + appCss), appOpts).length === 0, 'self-test: page with the app script and stylesheet passes');
ok(selfProblems(fixture(GOOD_BODY, '', appCss), appOpts).some((p) => p.includes('/assets/index-test.js')), 'self-test: page without the module script fails');
ok(selfProblems(fixture(GOOD_BODY, '', appScript), appOpts).some((p) => p.includes('/assets/index-test.css')), 'self-test: page without the stylesheet fails');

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
const someContent = { trainingTitles: ['T'], testimonials: [{ who: 'W', quotes: ['Q'] }], teamNames: ['N'] };
const missing = (route, content) => checkStructuredData(sdFixture({ '@graph': [orgNode] }), route, content).filter((p) => /^(Course|Review|Person) node missing/.test(p));
ok(missing('/referenciak', noContent).length === 0 && missing('/rolunk', noContent).length === 0 && missing('/felnottkepzes', noContent).length === 0, 'self-test: no Review/Person/Course node is required when the content has no such items');
ok(missing('/referenciak', someContent).length === 1 && missing('/rolunk', someContent).length === 1 && missing('/felnottkepzes', someContent).length === 1, 'self-test: Review/Person/Course nodes are required once the content has such items');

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
ok(checkTestimonials(fixture(), []).length === 0, 'self-test: no testimonials in the content: no .tst-item and no active one expected');
ok(checkTestimonials(deckHtml({ drop: true }), deckT).length > 0, 'self-test: a page missing one testimonial fails');
ok(checkTestimonials(deckHtml({ hideSecond: true }), deckT).length > 0, 'self-test: an inactive testimonial inside a hidden subtree fails');

// Self-test: the marker check.
const markerOf = { source: 'live', hash: 'abcdef0123456789', built: '2026-01-01T00:00:00.000Z' };
const withMarker = (m) => fixture().replace('</head>', `${markerTag(m)}</head>`);
ok(checkMarker(withMarker(markerOf), markerOf).length === 0, 'self-test: page with the matching marker passes');
ok(checkMarker(fixture(), markerOf).length > 0, 'self-test: page without a marker fails');
ok(checkMarker(withMarker({ ...markerOf, hash: 'xyz' }), markerOf).length > 0, 'self-test: malformed marker hash fails');
ok(checkMarker(withMarker({ ...markerOf, hash: '0123456789abcdef' }), markerOf).length > 0, 'self-test: marker hash differing from the content file fails');
ok(checkMarker(withMarker({ ...markerOf, source: 'snapshot' }), markerOf).length > 0, 'self-test: marker src differing from the content file fails');

// Self-test: the content loader, with a fake fetch (no network).
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prerender-loader-'));
  const snapshotFile = path.join(tmp, 'published.json');
  const snapshotPublished = { company: { name: 'snapshot' } };
  fs.writeFileSync(snapshotFile, JSON.stringify({ published: snapshotPublished }));
  const livePublished = { company: { name: 'live' } };
  const reply = (status, body) => async () => ({ ok: status >= 200 && status < 300, status, json: async () => body });
  const boom = async () => {
    throw new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } });
  };
  const sequence = (...fns) => {
    const calls = { n: 0 };
    const fn = (...args) => fns[Math.min(calls.n++, fns.length - 1)](...args);
    fn.calls = calls;
    return fn;
  };
  const load = (fetchImpl) => loadContent({ url: 'http://test.invalid/x', snapshotFile, fetchImpl, timeoutMs: 50 });
  const good = await load(reply(200, { published: livePublished }));
  ok(good.source === 'live' && good.hash === contentHash(livePublished) && good.warnings.length === 0, 'loader: good payload -> live, no warning');
  const down = sequence(boom);
  const downRun = await load(down);
  ok(downRun.source === 'snapshot' && downRun.hash === contentHash(snapshotPublished) && down.calls.n === 2, 'loader: network error twice -> snapshot (2 attempts)');
  ok(downRun.warnings.some((w) => w.includes('ECONNREFUSED')), 'loader: the warning names the failure');
  const http500 = await load(reply(500, { published: livePublished }));
  ok(http500.source === 'snapshot' && http500.warnings.some((w) => w.includes('HTTP 500')), 'loader: HTTP 500 -> snapshot, warning names the status');
  const noPublished = await load(reply(200, { schemaVersion: 1, secret: 'must-not-be-logged' }));
  ok(noPublished.source === 'snapshot' && noPublished.warnings.some((w) => w.includes('invalid shape')), 'loader: JSON without "published" -> snapshot');
  ok(!noPublished.warnings.join(' ').includes('must-not-be-logged'), 'loader: warnings never contain the response body');
  const retry = sequence(boom, reply(200, { published: livePublished }));
  const retryRun = await load(retry);
  ok(retryRun.source === 'live' && retry.calls.n === 2, 'loader: first attempt fails, retry succeeds -> live');
  const hang = await loadContent({ url: 'http://test.invalid/x', snapshotFile, timeoutMs: 20, fetchImpl: (_, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))) });
  ok(hang.source === 'snapshot' && hang.warnings.some((w) => w.includes('timeout')), 'loader: a hanging request times out -> snapshot');
  const missing = await loadContent({ url: 'http://test.invalid/x', snapshotFile: path.join(tmp, 'none.json'), fetchImpl: boom, timeoutMs: 50 });
  ok(missing.source === 'defaults' && missing.payload === null && missing.hash === DEFAULTS_HASH, 'loader: no live content and no snapshot -> defaults (placeholder hash)');
  fs.rmSync(tmp, { recursive: true, force: true });
}

// Real files.
const contentFile = path.join(root, '.prerender', 'content.json');
let used = null;
let entry;
let content = { trainingTitles: [], testimonials: [], teamNames: [] };
try {
  entry = await import(pathToFileURL(path.join(root, '.prerender', 'entry-prerender.js')).href);
  // The pages were rendered with the content recorded in .prerender/content.json: expect the same.
  used = JSON.parse(fs.readFileSync(contentFile, 'utf8'));
  ok(SOURCES.includes(used.source), `content file: source is ${used.source}`);
  ok(
    used.hash === (used.payload ? contentHash(used.payload.published) : DEFAULTS_HASH) && (used.source === 'defaults') === (used.payload === null),
    `content file: hash ${used.hash} matches its payload`,
  );
  entry.applyContent(used.payload ?? undefined);
  content = entry.getRenderedContent();
  console.log(
    `INFO  rendered content: ${content.trainingTitles.length} active trainings, ${content.testimonials.length} testimonials, ${content.teamNames.length} active team members`,
  );
} catch (err) {
  ok(false, `render bundle or .prerender/content.json unusable: ${err.message}`);
}
const titles = content.trainingTitles;

// The app's not-found page: rendered from a path the app cannot know, with the same content.
let notFoundH1 = '';
try {
  const probe = entry.renderPage('/__prerender-not-found-probe__', used?.payload ?? undefined);
  const probeHtml = fixture(probe.html);
  notFoundH1 = h1Text(probeHtml);
  ok(notFoundH1 !== '', 'not-found probe: the render bundle returns a page with an <h1>');
  ok(
    checkPage(probeHtml, { ...selfOpts, notFoundH1 }).problems.some((p) => p.includes('not-found')),
    'self-test: a page built from the not-found probe render fails',
  );
} catch (err) {
  ok(false, `not-found probe could not run: ${err.message}`);
}

// Source test: the pages follow the content they are rendered with (not the code files).
try {
  const base = entry.defaultPublished();
  const [firstGroup, secondGroup] = base.felnottkepzesProgrammes;
  const testPayload = {
    published: {
      ...base,
      footer: { ...base.footer, trainingReg: 'SOURCE-TEST lábléc' },
      company: { ...base.company, trainingReg: 'SOURCE-TEST lábléc' },
      // The merge keeps the programme texts of the code and takes only order/active from the CMS.
      felnottkepzesProgrammes: base.felnottkepzesProgrammes.map((g) => (g.id === firstGroup.id ? { ...g, active: false } : g)),
      felnottkepzesCategories: base.felnottkepzesCategories.map((c, i) => (i === 0 ? { ...c, title: 'SOURCE-TEST kategória' } : c)),
    },
  };
  const droppedTitle = firstGroup.items[0].title;
  const keptTitle = secondGroup.items[0].title;
  const courseNames = (graph) => nodesOf(graph, 'Course').map((n) => n.name);
  const changed = entry.renderPage('/felnottkepzes', testPayload);
  const textOf = (html) => visibleText(`<div id="root">${html}</div>`);
  const changedText = textOf(changed.html);
  ok(changedText.includes('SOURCE-TEST lábléc'), 'source test: changed footer text reaches the HTML');
  ok(changedText.includes('SOURCE-TEST kategória'), 'source test: changed training title reaches the HTML');
  ok(JSON.stringify(changed.structuredData).includes('SOURCE-TEST kategória'), 'source test: changed training title reaches the JSON-LD');
  ok(!changedText.includes(droppedTitle) && changedText.includes(keptTitle), 'source test: a deactivated training group leaves the HTML, the others stay');
  ok(!courseNames(changed.structuredData['@graph']).includes(droppedTitle) && courseNames(changed.structuredData['@graph']).includes(keptTitle), 'source test: a deactivated training group leaves the Course nodes');
  ok(sameList(entry.getRenderedContent().trainingTitles, courseNames(changed.structuredData['@graph'])), 'source test: getRenderedContent() lists what the page and the graph use');
  const plain = entry.renderPage('/felnottkepzes');
  const plainText = textOf(plain.html);
  ok(!plainText.includes('SOURCE-TEST') && plainText.includes(droppedTitle), 'source test: without content the code defaults are rendered again');
  entry.applyContent(used?.payload ?? undefined);
  content = entry.getRenderedContent();
} catch (err) {
  ok(false, `source test could not run: ${err.message}`);
}
const shellConsent = consentBlock(shell);
ok(shellConsent !== null, 'dist/index.html has the Consent Mode / Google tag block');
const appRefs = appAssetRefs(shell);
ok(appRefs.length > 0, `dist/index.html references the app assets (${appRefs.length})`);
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
  const { problems, words, hidden } = checkPage(fs.readFileSync(file, 'utf8'), {
    titles: route === '/felnottkepzes' ? titles : [],
    refExists,
    appRefs,
    notFoundH1,
  });
  console.log(`INFO  ${route}: ${words} visible words, ${hidden} hidden-flagged`);
  const html = fs.readFileSync(file, 'utf8');
  problems.push(...checkMarker(html, used));
  problems.push(...checkStructuredData(html, route, content, shellConsent));
  if (route === '/referenciak') problems.push(...checkTestimonials(html, content.testimonials));
  for (const p of problems) ok(false, `${route}: ${p}`);
  if (!problems.length) ok(true, `${route}: pre-rendered page is sound`);
}

// dist/index.html is the shell for /admin, /jogi and unknown paths: it must stay empty.
ok(fs.existsSync(shellFile) && rootInner(shell)?.trim() === '', 'dist/index.html keeps an empty #root');

console.log(failures ? `\n${failures} failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
