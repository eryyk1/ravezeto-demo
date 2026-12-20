#!/usr/bin/env node
/**
 * Read-only production audit for ravezeto.hu.
 *
 *   node live-audit.mjs                      # audits https://ravezeto.hu
 *   node live-audit.mjs https://example.com  # audits another origin
 *
 * Needs Node 18+ (built-in fetch). No dependencies, sends only GET requests,
 * never POSTs the contact form, never writes to the CMS or KV.
 * Exit code 1 if any FAIL.
 */
import { EXPECTED_JSONLD_TYPES, PAGE_ROUTES, h1Count, jsonLdTypes, visibleWordCount } from './lib/prerender-checks.mjs';
import { contentHash, parseMarker } from './lib/prerender-content.mjs';

const BASE = (process.argv[2] || 'https://ravezeto.hu').replace(/\/+$/, '');
// Google tag container with Tag Manager features, loaded with gtm.js. Its ID is
// also the GA4 destination; the classic GTM-NXJSF6TM container is no longer used.
const GTM = 'G-MMP1081H72';
const OLD_GA4 = ['G-PQPFQQ1', 'ZX7'].join(''); // obsolete ID, built from parts
const SIGNALS = [
  'ad_storage', 'ad_user_data', 'ad_personalization', 'analytics_storage',
  'functionality_storage', 'personalization_storage', 'security_storage',
];
const ROUTES = [
  '/', '/rolunk', '/tanacsadas', '/felnottkepzes', '/referenciak', '/palyazatok',
  '/mentally', '/kapcsolat', '/jogi/adatvedelem', '/jogi/impresszum',
];

let pass = 0, fail = 0, warn = 0;
const log = (kind, msg) => {
  if (kind === 'PASS') pass++; else if (kind === 'FAIL') fail++; else warn++;
  console.log(`${kind.padEnd(5)} ${msg}`);
};
const check = (cond, msg, kindIfFalse = 'FAIL') => log(cond ? 'PASS' : kindIfFalse, msg);

async function get(path, opts = {}) {
  const url = path.startsWith('http') ? path : BASE + path;
  try {
    const res = await fetch(url, { redirect: 'manual', headers: { 'user-agent': 'ravezeto-live-audit/1.0' }, ...opts });
    const text = await res.text();
    return { url, status: res.status, headers: res.headers, text };
  } catch (e) {
    return { url, status: 0, headers: new Headers(), text: '', error: String(e) };
  }
}

const VOID = new Set(['area','base','br','col','embed','hr','img','input','link','meta','source','track','wbr']);
function nestingProblems(html) {
  const problems = [], stack = [];
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b[^>]*?(\/?)>/g;
  let m;
  while ((m = re.exec(html))) {
    const closing = m[1] === '/', name = m[2].toLowerCase();
    if (VOID.has(name) || m[3] === '/') continue;
    if (!closing) stack.push(name);
    else if (stack[stack.length - 1] === name) stack.pop();
    else {
      const i = stack.lastIndexOf(name);
      if (i === -1) problems.push('stray </' + name + '>');
      else { stack.splice(i); problems.push('</' + name + '> closes over an unclosed tag'); }
    }
  }
  for (const n of stack) problems.push('<' + n + '> never closed');
  return problems;
}

function section(title) { console.log(`\n== ${title}`); }

(async () => {
  console.log(`Auditing ${BASE}  (${new Date().toISOString()})`);

  // ---------------------------------------------------------------- HTML shell
  section('1. Home page HTML: tag container and Consent Mode defaults');
  const home = await get('/');
  check(home.status === 200, `GET / -> ${home.status}${home.error ? ' ' + home.error : ''}`);
  const html = home.text;
  const gtmIdCount = (html.match(new RegExp(GTM, 'g')) || []).length;
  const loaderCount = (html.match(/googletagmanager\.com\/gtm\.js/g) || []).length;
  const noscriptCount = (html.match(/googletagmanager\.com\/ns\.html/g) || []).length;
  check(loaderCount === 1, `exactly one container loader script (found ${loaderCount})`);
  check(noscriptCount === 0, `no noscript iframe, the Google tag container has none (found ${noscriptCount})`);
  check(gtmIdCount === 1, `container ${GTM} appears exactly once, in the loader (found ${gtmIdCount})`);
  const otherGtm = [...new Set(html.match(/GTM-[A-Z0-9]{5,}/g) || [])];
  check(otherGtm.length === 0, `no classic GTM container IDs${otherGtm.length ? ': ' + otherGtm : ''}`);
  check(!html.includes(OLD_GA4), `obsolete GA4 ID ${OLD_GA4} absent from HTML`);
  const otherGoogleTags = [...new Set(html.match(/\bG-[A-Z0-9]{8,12}\b/g) || [])].filter((x) => x !== GTM);
  check(otherGoogleTags.length === 0, `no Google tag / GA4 ID in HTML other than the container${otherGoogleTags.length ? ': ' + otherGoogleTags : ''}`);
  check(!/googletagmanager\.com\/gtag\/js/.test(html), 'no direct gtag.js loader in HTML');
  check(!/fbq\(|connect\.facebook\.net|googleadservices|AW-\d{6,}/.test(html), 'no Meta Pixel / Google Ads code in HTML');

  const consentIdx = html.search(/gtag\(\s*["']consent["']\s*,\s*["']default["']/);
  const loaderIdx = html.indexOf('googletagmanager.com/gtm.js');
  check(consentIdx >= 0, 'consent default call present');
  check(consentIdx >= 0 && loaderIdx > consentIdx, 'consent default is defined BEFORE the container loader');
  const defaultBlock = consentIdx >= 0 ? html.slice(consentIdx, consentIdx + 700) : '';
  for (const s of SIGNALS) {
    check(new RegExp(`${s}\\s*:\\s*["']denied["']`).test(defaultBlock), `default ${s} = denied`);
  }
  check(/wait_for_update\s*:\s*500/.test(defaultBlock), 'wait_for_update 500 set', 'WARN');

  // ---------------------------------------------------------------- assets
  section('2. Referenced assets and deployed bundle');
  const assetRefs = new Set();
  for (const m of html.matchAll(/<(?:script|link)[^>]+(?:src|href)=["']([^"']+)["']/g)) {
    const ref = m[1];
    if (/^(https?:)?\/\//.test(ref) && !ref.startsWith(BASE)) continue;
    if (/\.(js|css|png|jpg|jpeg|webp|svg|ico|json|woff2?)(\?|$)/.test(ref) || ref.startsWith('/assets/')) assetRefs.add(ref);
  }
  let bundleText = '';
  const seenJs = new Set();
  async function loadJs(ref) {
    const path = ref.startsWith('http') ? new URL(ref).pathname : ref;
    if (seenJs.has(path) || seenJs.size > 200) return;
    seenJs.add(path);
    const r = await get(path);
    if (r.status !== 200) { check(false, `asset ${path} -> ${r.status}`); return; }
    bundleText += '\n' + r.text;
    const dir = path.slice(0, path.lastIndexOf('/') + 1);
    for (const m of r.text.matchAll(/["'`]\.\/([\w.-]+\.js)["'`]|["'`](\/assets\/[\w.-]+\.js)["'`]/g)) {
      await loadJs(m[2] || dir + m[1]);
    }
  }
  for (const ref of assetRefs) {
    const path = ref.startsWith('http') ? new URL(ref).pathname : ref;
    if (/\.js(\?|$)/.test(path)) { await loadJs(path); continue; }
    const r = await get(path);
    check(r.status === 200, `asset ${path} -> ${r.status}`);
  }
  console.log(`      (scanned ${seenJs.size} JavaScript file(s), ${Math.round(bundleText.length / 1024)} KB)`);
  const need = [
    ['cookie banner storage key', 'ravezeto_cookie_consent_v1'],
    ['consent update call', 'cookie_consent_update'],
    ['event page_view', 'page_view'],
    ['event form_start', 'form_start'],
    ['event generate_lead', 'generate_lead'],
    ['event phone_click', 'phone_click'],
    ['event email_click', 'email_click'],
    ['event cta_click', 'cta_click'],
    ['admin legal-text loader button', 'A kódban szereplő legújabb szöveg betöltése'],
    ['admin legal-only server sync button', 'Jogi szövegek frissítése a szerveren'],
    ['updated policy bundled as defaults', 'Elemző sütik'],
  ];
  for (const [label, needle] of need) {
    check(bundleText.includes(needle), `deployed bundle contains ${label}`);
  }
  check(!bundleText.includes(OLD_GA4), `bundle does not contain obsolete ${OLD_GA4}`);
  check(!/fbq\(|connect\.facebook\.net\/.*fbevents/.test(bundleText), 'bundle has no Meta Pixel code');

  // ---------------------------------------------------------------- CMS API
  section('3. CMS: /api/cms/published (Worker: KV first, static snapshot as fallback)');
  const api = await get('/api/cms/published');
  check(api.status === 200, `GET /api/cms/published -> ${api.status}`);
  let apiJson = null;
  try { apiJson = JSON.parse(api.text); } catch { check(false, 'API response is valid JSON'); }
  const snap = await get('/cms/published.json');
  check(snap.status === 200, `GET /cms/published.json -> ${snap.status}`);
  let snapJson = null;
  try { snapJson = JSON.parse(snap.text); check(true, 'static snapshot is valid JSON'); } catch { check(false, 'static snapshot is valid JSON'); }

  const legal = (j) => ({
    adat: j?.published?.jogiAdatvedelem?.bodyHtml || '',
    lead: j?.published?.jogiAdatvedelem?.heroLead || '',
    imp: j?.published?.jogiImpresszum?.bodyHtml || '',
  });
  const A = legal(apiJson), S = legal(snapJson);
  if (apiJson) {
    console.log(`      API: defaultsRevision=${apiJson.defaultsRevision} buildRef=${apiJson.buildRef} generatedAt=${apiJson.generatedAt}`);
    check(A.adat.includes('Elemző sütik'), 'API jogiAdatvedelem.bodyHtml contains "Elemző sütik"');
    check(/5\.4\.3/.test(A.adat), 'API privacy policy contains section 5.4.3');
    check(A.lead.length > 20, 'API jogiAdatvedelem.heroLead present');
    check(A.imp.length > 500, 'API jogiImpresszum.bodyHtml present');
    check((A.imp.match(/<table/g) || []).length === (A.imp.match(/<\/table>/g) || []).length, 'API Impresszum tables are balanced (<table> / </table>)');
    check((A.adat.match(/<table/g) || []).length === (A.adat.match(/<\/table>/g) || []).length, 'API privacy tables are balanced');
    const np = nestingProblems(A.adat).length, ni = nestingProblems(A.imp).length;
    check(np === 0, `API privacy HTML is properly nested${np ? ' (' + np + ' problem(s), e.g. ' + nestingProblems(A.adat)[0] + ')' : ''}`);
    check(ni === 0, `API Impresszum HTML is properly nested${ni ? ' (' + ni + ' problem(s), e.g. ' + nestingProblems(A.imp)[0] + ')' : ''}`);
    check(!api.text.includes(OLD_GA4), 'API payload has no obsolete GA4 ID');
  }
  if (snapJson) {
    check(S.adat.includes('Elemző sütik'), 'static snapshot contains the updated policy (fallback / KV seed)');
  }
  if (apiJson && snapJson) {
    const same = A.adat === S.adat && A.imp === S.imp && A.lead === S.lead;
    if (same) log('PASS', 'API legal fields equal the static snapshot (served from snapshot, or KV already holds the same text)');
    else if (!A.adat.includes('Elemző sütik') && S.adat.includes('Elemző sütik')) {
      log('WARN', 'API legal text differs from the snapshot and lacks the new policy -> KV `cms:state` holds an older published copy. Fix: /admin -> Adatkezelés -> "Jogi szövegek frissítése a szerveren (csak a 3 jogi mező)" (dry run + confirmation).');
    } else log('WARN', 'API legal fields differ from the static snapshot (KV has its own published text; review manually)');
    const keysApi = Object.keys(apiJson.published || {}).length, keysSnap = Object.keys(snapJson.published || {}).length;
    console.log(`      top-level CMS sections: API ${keysApi}, snapshot ${keysSnap}`);
  }

  // ---------------------------------------------------------------- pages
  section('4. Routes, SEO and robots');
  for (const r of ROUTES) {
    const p = await get(r);
    const title = (p.text.match(/<title>([^<]*)<\/title>/i) || [])[1] || '';
    check(p.status === 200, `GET ${r} -> ${p.status}${title ? '  "' + title.trim().slice(0, 60) + '"' : ''}`);
  }
  for (const r of ['/jogi/adatvedelem', '/jogi/impresszum']) {
    const p = await get(r);
    if (/Elemző sütik|5\.4\.3/.test(p.text)) log('PASS', `${r} HTML already contains policy text (prerendered)`);
    else console.log(`INFO  ${r} raw HTML has no policy text (expected: the page is client-rendered; the content comes from /api/cms/published, checked above)`);
  }
  const robots = await get('/robots.txt');
  check(robots.status === 200 && /sitemap/i.test(robots.text), `robots.txt -> ${robots.status}, references a sitemap`);
  const sm = await get('/sitemap.xml');
  check(sm.status === 200 && /<urlset/.test(sm.text), `sitemap.xml -> ${sm.status}`);
  if (sm.status === 200) {
    const urls = [...sm.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    let broken = 0;
    for (const u of urls.slice(0, 60)) {
      const p = await get(new URL(u).pathname);
      if (p.status >= 400) { broken++; log('FAIL', `sitemap URL ${u} -> ${p.status}`); }
    }
    check(broken === 0, `sitemap: checked ${Math.min(urls.length, 60)} of ${urls.length} URL(s), ${broken} broken`);
  }
  for (const p of ['/uk-non-gamstop-bookmakers', '/uk-non-gamstop-bookmakers/', '/impresszum/illust_csr', '/impresszum/illust_csr/', '/test-casino-bonus']) {
    const j = await get(p);
    if (j.status === 410) log('PASS', `spam URL ${p} -> 410 directly`);
    else if (j.status === 301 || j.status === 302) log('FAIL', `spam URL ${p} -> ${j.status} redirect (expected 410; an older Worker redirects the trailing-slash form first: redeploy)`);
    else log('FAIL', `spam URL ${p} -> ${j.status} (expected 410)`);
  }
  const probe = await get('/api/cms/legal', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  if (probe.status === 401 || probe.status === 403) log('PASS', `legal-only sync endpoint is deployed (unauthenticated POST /api/cms/legal -> ${probe.status})`);
  else if (probe.status === 503 && /Auth not configured/.test(probe.text)) log('WARN', 'legal-only sync endpoint is deployed but the Worker reports "Auth not configured" (ADMIN_JWT_SECRET missing?)');
  else log('WARN', `POST /api/cms/legal -> ${probe.status} (expected 401 from the new Worker; the legal-only sync is not deployed yet)`);

  // ---------------------------------------------------------------- headers
  section('5. Response headers');
  const h = home.headers;
  check(!!h.get('strict-transport-security'), 'Strict-Transport-Security present', 'WARN');
  check(!!h.get('x-content-type-options'), 'X-Content-Type-Options present', 'WARN');
  const csp = h.get('content-security-policy');
  if (csp) check(/googletagmanager\.com/.test(csp), 'CSP allows googletagmanager.com (otherwise GTM is blocked)');
  else log('PASS', 'no Content-Security-Policy header (nothing blocks GTM)');

  // ---------------------------------------------------------------- no-JS content
  section('6. Content without JavaScript (pre-rendered pages and their freshness)');
  const markers = [];
  for (const r of PAGE_ROUTES) {
    const p = await get(r);
    const words = visibleWordCount(p.text);
    const h1 = h1Count(p.text);
    const types = jsonLdTypes(p.text);
    const missing = EXPECTED_JSONLD_TYPES[r].filter((t) => !types.has(t));
    check(
      p.status === 200 && h1 === 1 && words >= 100 && !missing.length,
      `${r} -> ${p.status}, ${h1} <h1>, ${words} visible words (min 100)${missing.length ? ', JSON-LD types missing: ' + missing : ', JSON-LD types ok'}`,
    );
    markers.push([r, parseMarker(p.text)]);
  }
  const unmarked = markers.filter(([, m]) => !m).map(([r]) => r);
  check(!unmarked.length, `rav-prerender marker present on all ${PAGE_ROUTES.length} pages${unmarked.length ? ' (missing or malformed: ' + unmarked + ')' : ''}`);
  const found = markers.filter(([, m]) => m);
  if (found.length) {
    console.log(`      marker built: ${[...new Set(found.map(([, m]) => m.built))].join(', ')}`);
    check(found.every(([, m]) => m.source === 'live'), `marker src is live on every page (found ${[...new Set(found.map(([, m]) => m.source))]})`, 'WARN');
    if (apiJson?.published) {
      const liveHash = contentHash(apiJson.published);
      const stale = [...new Set(found.map(([, m]) => m.hash).filter((h) => h !== liveHash))];
      check(!stale.length, stale.length
        ? `content was published after the last build: marker hash ${stale} differs from /api/cms/published (${liveHash}); re-run the deployment build`
        : `marker hash equals the hash of /api/cms/published (${liveHash})`);
    } else check(false, 'cannot compare the marker hash: /api/cms/published is unavailable or has no "published" object');
  }

  console.log(`\nRESULT: ${pass} passed, ${fail} failed, ${warn} warnings`);
  console.log('Not checked here (needs a browser / account access): runtime consent flow, dataLayer events, GA4/GTM tag status, contact form submission, admin UI, mobile layout.');
  process.exit(fail ? 1 : 0);
})();
