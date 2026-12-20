/**
 * Asks Workers Builds to rebuild and redeploy the site through a Deploy Hook, so the
 * pre-rendered (no-JS) pages pick up newly published CMS content (docs/PRERENDER.md).
 *
 * The hook URL is the credential. It comes from the DEPLOY_HOOK_URL secret and is never
 * logged, returned or put in an error. Only an exact Deploy Hook URL is ever requested.
 */
export const DEPLOY_HOOK_PREFIX = 'https://api.cloudflare.com/client/v4/workers/builds/deploy_hooks/';
export const DEPLOY_HOOK_TIMEOUT_MS = 5000;

const HOOK_ID = /^[A-Za-z0-9_-]+$/;
const PREFIX = new URL(DEPLOY_HOOK_PREFIX);

/** The URL to request, or null unless `value` is exactly prefix + one URL-safe id segment. */
function deployHookUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const id = url.pathname.startsWith(PREFIX.pathname) ? url.pathname.slice(PREFIX.pathname.length) : '';
  const valid =
    url.protocol === PREFIX.protocol &&
    url.host === PREFIX.host &&
    url.port === '' &&
    url.username === '' &&
    url.password === '' &&
    url.search === '' &&
    url.hash === '' &&
    HOOK_ID.test(id) &&
    // Nothing may be normalised away (dot segments, default port, case, empty "?" or "#").
    url.href === value &&
    url.href === DEPLOY_HOOK_PREFIX + id;
  return valid ? url.href : null;
}

function log(outcome, status) {
  try {
    const line = Number.isInteger(status) ? `deploy-hook: ${outcome} status=${status}` : `deploy-hook: ${outcome}`;
    (outcome === 'requested' || outcome === 'not-configured' ? console.log : console.warn)(line);
  } catch {
    /* logging must never fail the caller */
  }
}

/**
 * POSTs to the Deploy Hook in env.DEPLOY_HOOK_URL. Never throws.
 * @returns {Promise<'requested' | 'not-configured' | 'rejected-url' | 'failed'>}
 */
export async function requestRebuild(env, fetchImpl = fetch, timeoutMs = DEPLOY_HOOK_TIMEOUT_MS) {
  let result;
  try {
    result = await attemptRebuild(env?.DEPLOY_HOOK_URL, fetchImpl, timeoutMs);
  } catch {
    // Network error, timeout or a throwing fetch: the error may carry the URL, so drop it.
    result = { outcome: 'failed' };
  }
  log(result.outcome, result.status);
  return result.outcome;
}

async function attemptRebuild(raw, fetchImpl, timeoutMs) {
  const value = typeof raw === 'string' ? raw.trim() : raw;
  if (value === undefined || value === null || value === '') return { outcome: 'not-configured' };
  const url = typeof value === 'string' ? deployHookUrl(value) : null;
  if (!url) return { outcome: 'rejected-url' };
  const response = await fetchImpl(url, {
    method: 'POST',
    redirect: 'manual',
    signal: AbortSignal.timeout(timeoutMs),
  });
  const { status } = response;
  return { outcome: status >= 200 && status < 300 ? 'requested' : 'failed', status };
}
