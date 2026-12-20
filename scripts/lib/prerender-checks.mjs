/**
 * Shared HTML checks for pre-rendered pages (used by scripts/verify-prerender.mjs).
 * "Visible" text is what a crawler's text extractor keeps: it drops script/style/
 * noscript/template and every subtree flagged hidden, aria-hidden or display:none.
 * No dependencies; a tiny tag tokenizer is enough for React's well-formed output.
 */
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const HIDDEN_ATTR =
  /(\shidden(?=[\s>=/])|aria-hidden=["']true["']|style=["'][^"']*(display:\s*none|visibility:\s*hidden))/i;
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

/** Text of the root content that survives the I5 hidden-subtree rules. */
export function visibleText(html) {
  const inner = rootInner(html);
  if (inner === null) return '';
  const re = new RegExp(TAG.source, 'g');
  let text = '';
  let last = 0;
  let depth = 0;
  let hiddenAt = -1; // depth of the hidden subtree's children, -1 when none
  let m;
  const keep = (chunk) => {
    if (hiddenAt < 0) text += ` ${chunk}`;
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
  return decode(text).replace(/\s+/g, ' ').trim();
}

export function visibleWordCount(html) {
  const text = visibleText(html);
  return text ? text.split(' ').length : 0;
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
