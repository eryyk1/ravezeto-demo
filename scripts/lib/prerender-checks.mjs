/**
 * Shared pieces for pre-rendered pages (used by scripts/prerender-pages.mjs and
 * scripts/verify-prerender.mjs): the page list, the head rules and the HTML checks.
 * "Visible" text is what a crawler's text extractor keeps: it drops script/style/
 * noscript/template and every subtree flagged hidden, aria-hidden or display:none.
 * No dependencies; a tiny tag tokenizer is enough for React's well-formed output.
 */
import { PRERENDER_ROUTES, prerenderShellPath } from '../../functions/lib/routing.js';

/** The pre-rendered pages: the homepage plus every route the Worker has a head shell for. */
export const PAGE_ROUTES = ['/', ...PRERENDER_ROUTES];

/** File of a page below dist/ (the Worker serves the same path). */
export const pageFile = (route) => {
  const file = prerenderShellPath(route);
  if (!file) throw new Error(`prerender: no shell path for ${route}`);
  return file;
};

/**
 * Hide rule (head) and the noscript override that undoes it and the reveals only JS
 * performs (a JS-added class or toggle): scroll reveals (.rev, .tagrow .tag, the
 * homepage .word-sec text, the Tanácsadás .ch-big headings) and the training
 * descriptions (.g-body, shown only once a .g-card gets .open) and the testimonials of
 * the Referenciák deck (all shown, the active one is otherwise chosen by JS).
 */
export const HIDE_RULE = '#root>[data-prerendered]{display:none}';
export const NOSCRIPT_SHOW = '#root>[data-prerendered]{display:block}';
export const NOSCRIPT_CSS = `
    ${NOSCRIPT_SHOW}
    .rev,.tagrow .tag,.word-sec .big,.word-sec .rest,.word-sec p,.ch-big{opacity:1!important;transform:none!important}
    .g-body{display:block!important}
    .tst-item{display:block!important}
    .tst-item+.tst-item{margin-top:2rem}
  `;
export const HEAD_EXTRA = `  <style data-prerender-style>${HIDE_RULE}</style>
  <noscript><style>${NOSCRIPT_CSS}</style></noscript>
`;

/** The single JSON-LD block of a pre-rendered page; the browser's StructuredDataManager replaces it. */
export const JSON_LD_OPEN = '<script type="application/ld+json" data-managed="structured-data">';

/**
 * JSON-LD <script> element for a data object. Every `<` becomes \u003c, so no string
 * (CMS text included) can end the script element (`</script`) or open a comment (`<!--`).
 */
export const embedJsonLd = (data) => `${JSON_LD_OPEN}${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;

/** All JSON-LD script elements of a document as { attrs, body } (body is the raw text). */
export const jsonLdBlocks = (html) =>
  [...html.matchAll(/<script\b([^>]*\btype=["']application\/ld\+json["'][^>]*)>([\s\S]*?)<\/script>/gi)].map((m) => ({
    attrs: m[1],
    body: m[2],
  }));

/** Node types each page's JSON-LD graph must contain (Organization everywhere). */
export const EXPECTED_JSONLD_TYPES = Object.fromEntries(
  PAGE_ROUTES.map((route) => [
    route,
    [
      'Organization',
      ...({
        '/': ['FAQPage'],
        '/palyazatok': ['FAQPage'],
        '/kapcsolat': ['FAQPage'],
        '/tanacsadas': ['FAQPage', 'ItemList'],
        '/felnottkepzes': ['Course', 'ItemList', 'FAQPage'],
        '/referenciak': ['Review'],
        '/rolunk': ['Person'],
      }[route] ?? []),
    ],
  ]),
);

/** The @type values of every node in the page's JSON-LD graphs. */
export const jsonLdTypes = (html) => {
  const types = new Set();
  for (const { body } of jsonLdBlocks(html)) {
    try {
      for (const node of JSON.parse(body)['@graph'] ?? []) [node['@type']].flat().forEach((t) => types.add(t));
    } catch {
      /* unparsable block: no types */
    }
  }
  return types;
};

/** Head part from the Consent Mode comment through the Google tag container end comment. */
export const consentBlock = (html) => {
  const start = html.indexOf('<!-- Google Consent Mode v2');
  const endMark = '<!-- End Google tag container -->';
  const end = html.indexOf(endMark);
  return start < 0 || end < start ? null : html.slice(start, end + endMark.length);
};

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const HIDDEN_ATTR =
  /(\shidden(?=[\s>=/]|$)|aria-hidden=["']true["']|style=["'][^"']*(display:\s*none|visibility:\s*hidden))/i;
const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*?)(\/?)>/g;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (text) =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITIES[e.toLowerCase()] ?? m;
  });

/** Document without comments and script/style/noscript/template elements. */
const stripNonContent = (html) =>
  html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, '');

/** Inner HTML of <div id="root">, or null when the document has none. */
export function rootInner(html) {
  const doc = stripNonContent(html);
  const open = /<div\b[^>]*\bid=["']root["'][^>]*>/i.exec(doc);
  if (!open) return null;
  const start = open.index + open[0].length;
  const re = new RegExp(TAG.source, 'g');
  re.lastIndex = start;
  let depth = 1;
  let m;
  while ((m = re.exec(doc))) {
    const name = m[2].toLowerCase();
    if (m[1] === '/') depth -= 1;
    else if (m[4] !== '/' && !VOID.has(name)) depth += 1;
    if (depth === 0) return doc.slice(start, m.index);
  }
  return doc.slice(start);
}

/**
 * Text of the root content, split by the I5 hidden-subtree rules: `visible` is what a text
 * extractor keeps, `hidden` is the text inside subtrees flagged hidden / aria-hidden / display:none.
 */
export function splitText(html) {
  const inner = rootInner(html);
  if (inner === null) return { visible: '', hidden: '' };
  const re = new RegExp(TAG.source, 'g');
  const out = { visible: '', hidden: '' };
  let last = 0;
  let depth = 0;
  let hiddenAt = -1; // depth of the hidden subtree's children, -1 when none
  let m;
  const keep = (chunk) => {
    out[hiddenAt < 0 ? 'visible' : 'hidden'] += ` ${chunk}`;
  };
  while ((m = re.exec(inner))) {
    keep(inner.slice(last, m.index));
    last = re.lastIndex;
    const closing = m[1] === '/';
    const leaf = m[4] === '/' || VOID.has(m[2].toLowerCase());
    if (closing) {
      depth -= 1;
      if (hiddenAt >= 0 && depth < hiddenAt) hiddenAt = -1;
      continue;
    }
    if (hiddenAt < 0 && !leaf && HIDDEN_ATTR.test(m[3])) hiddenAt = depth + 1;
    if (!leaf) depth += 1;
  }
  keep(inner.slice(last));
  const tidy = (text) => decode(text).replace(/\s+/g, ' ').trim();
  return { visible: tidy(out.visible), hidden: tidy(out.hidden) };
}

/** Text of the root content that survives the I5 hidden-subtree rules. */
export const visibleText = (html) => splitText(html).visible;

export const countWords = (text) => (text ? text.split(' ').length : 0);

export const visibleWordCount = (html) => countWords(splitText(html).visible);

/** Text of the first <h1> in the root content ('' when there is none). */
export function h1Text(html) {
  const m = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(rootInner(html) ?? '');
  return m ? decode(m[1].replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim() : '';
}

/** Number of <h1> elements inside the root content. */
export function h1Count(html) {
  return (rootInner(html)?.match(/<h1\b/gi) ?? []).length;
}

/** Number of element children directly inside <div id="root">. */
export function rootChildCount(html) {
  const re = new RegExp(TAG.source, 'g');
  const inner = rootInner(html) ?? '';
  let depth = 0;
  let count = 0;
  let m;
  while ((m = re.exec(inner))) {
    const leaf = m[4] === '/' || VOID.has(m[2].toLowerCase());
    if (m[1] === '/') depth -= 1;
    else {
      if (depth === 0) count += 1;
      if (!leaf) depth += 1;
    }
  }
  return count;
}
