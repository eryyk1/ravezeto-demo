/**
 * Content the pre-render uses, and the marker that records it in every page's head.
 * Shared by scripts/prerender-pages.mjs (writes), scripts/verify-prerender.mjs (checks)
 * and scripts/live-audit.mjs (compares the served marker with the live CMS content).
 * Only GET requests, no secrets, no dependencies beyond node built-ins.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';

export const DEFAULT_CONTENT_URL = 'https://www.ravezeto.hu/api/cms/published';
/** `hash` of the `defaults` source, which has no payload to hash. */
export const DEFAULTS_HASH = '0'.repeat(16);
export const SOURCES = ['live', 'snapshot', 'defaults'];

/** First 16 hex digits of SHA-256 over JSON.stringify of the `published` object as received. */
export const contentHash = (published) => createHash('sha256').update(JSON.stringify(published)).digest('hex').slice(0, 16);

const hasPublished = (payload) =>
  !!payload && typeof payload.published === 'object' && payload.published !== null && !Array.isArray(payload.published);

/** One GET; { payload } or { reason } (never the response body). */
async function fetchOnce(fetchImpl, url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { headers: { accept: 'application/json' }, signal: controller.signal });
    if (!res.ok) return { reason: `HTTP ${res.status}` };
    let payload;
    try {
      payload = await res.json();
    } catch {
      return { reason: 'invalid shape (response is not JSON)' };
    }
    return hasPublished(payload) ? { payload } : { reason: 'invalid shape (no "published" object)' };
  } catch (err) {
    const timedOut = controller.signal.aborted;
    return { reason: timedOut ? `timeout after ${timeoutMs / 1000} s` : `network error (${err?.cause?.code ?? err?.cause?.errors?.[0]?.code ?? err?.cause?.message ?? err?.name ?? 'unknown'})` };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Source order: (1) live GET (timeout, one retry), (2) the build's public/cms/published.json,
 * (3) code defaults. Returns { source, hash, payload (null for defaults), warnings }.
 */
export async function loadContent({ url, snapshotFile, fetchImpl = fetch, timeoutMs = 10_000 }) {
  const warnings = [];
  let attempt = await fetchOnce(fetchImpl, url, timeoutMs);
  if (!attempt.payload) attempt = await fetchOnce(fetchImpl, url, timeoutMs);
  if (attempt.payload) return { source: 'live', hash: contentHash(attempt.payload.published), payload: attempt.payload, warnings };
  warnings.push(`live content unavailable from ${url}: ${attempt.reason} (after one retry)`);

  try {
    const payload = JSON.parse(fs.readFileSync(snapshotFile, 'utf8'));
    if (hasPublished(payload)) {
      warnings.push('falling back to the build snapshot: the pages may differ from the published CMS text');
      return { source: 'snapshot', hash: contentHash(payload.published), payload, warnings };
    }
    warnings.push(`snapshot ${snapshotFile} has no "published" object`);
  } catch (err) {
    warnings.push(`snapshot ${snapshotFile} unusable: ${err.code ?? err.name}`);
  }
  warnings.push('falling back to the code defaults: the pages may differ from the published CMS text');
  return { source: 'defaults', hash: DEFAULTS_HASH, payload: null, warnings };
}

export const markerTag = ({ source, hash, built }) =>
  `<meta name="rav-prerender" content="src=${source}; hash=${hash}; built=${built}">`;

const MARKER = /<meta name="rav-prerender" content="src=(\w+); hash=([0-9a-f]{16}); built=([^";]+)">/g;
const MARKER_ANY = /<meta\b[^>]*name=["']rav-prerender["']/gi;

/** The marker of a page: { source, hash, built }, or null when there is none or it is malformed. */
export function parseMarker(html) {
  const found = [...html.matchAll(MARKER)];
  if ((html.match(MARKER_ANY) ?? []).length !== 1 || found.length !== 1) return null;
  const [, source, hash, built] = found[0];
  return SOURCES.includes(source) && !Number.isNaN(Date.parse(built)) ? { source, hash, built } : null;
}
