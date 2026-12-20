/**
 * Tests the rebuild request that follows a CMS publish (functions/lib/deployHook.js and the
 * three CMS write endpoints), through the real worker/index.js with an in-memory KV, a real
 * admin login and a stubbed global fetch. Network-free: no request leaves the process.
 * The hook URL is built at run time from the exported prefix and a random id.
 *
 *   node scripts/verify-deploy-hook.mjs
 *
 * Item 7 compares the responses with those of BASELINE_REF (before the hook existed): the
 * `functions/` and `worker/` trees of BASELINE_REF are extracted with `git archive` into a
 * temporary directory outside the repository and that copy of the Worker is called with
 * the same requests and the same initial KV state.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The last commit before the deploy hook existed. Item 7 compares the three CMS write
// endpoints' responses (and the stored KV) with this version; a deliberate change to those
// responses must move this ref on purpose, in the same change.
const BASELINE_REF = 'ff4c66b';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---- watchdog: the whole suite runs in about a second. If nothing is printed for
// STALL_MS (e.g. a hook request without a timeout never settles), fail loudly instead of
// waiting forever. Every console line below restarts the timer. The timer also keeps Node
// alive, which AbortSignal.timeout() timers do not, until process.exit below.
const STALL_MS = 5000;
const watchdog = setTimeout(() => {
  const lastSection = logLines.findLast((l) => l.startsWith('-- ')) ?? '(before the first section)';
  const lastResult = logLines.findLast((l) => /^(PASS|FAIL) {2}/.test(l)) ?? '(none)';
  console.log(`FAIL  watchdog: no progress for ${STALL_MS / 1000} s in "${lastSection}"; the case after "${lastResult}" never finished`);
  process.exit(1);
}, STALL_MS);

// ---- console capture (item 8): every line printed during the suite is kept and checked.
const logLines = [];
for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
  const original = console[level].bind(console);
  console[level] = (...args) => {
    logLines.push(args.map((a) => (a instanceof Error ? `${a.message}\n${a.stack}` : typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
    watchdog.refresh();
    original(...args);
  };
}
const hookLogLines = () => logLines.filter((l) => l.startsWith('deploy-hook:'));

let pass = 0;
let fail = 0;
const ok = (cond, msg) => {
  cond ? pass++ : fail++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`);
};

let deployHook;
try {
  deployHook = await import('../functions/lib/deployHook.js');
} catch (err) {
  ok(false, `functions/lib/deployHook.js can be imported (${err.code ?? err.message})`);
  console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
  process.exit(1);
}
const { DEPLOY_HOOK_PREFIX, DEPLOY_HOOK_TIMEOUT_MS, requestRebuild } = deployHook;
const { default: worker } = await import('../worker/index.js');
const { handleCmsPublishPost } = await import('../functions/api/cms/handlers.js');

const HOOK_ID = crypto.randomUUID().replaceAll('-', '');
const HOOK_URL = `${DEPLOY_HOOK_PREFIX}${HOOK_ID}`;
const PREFIX_HOST = new URL(DEPLOY_HOOK_PREFIX).host;
const PREFIX_PATH = new URL(DEPLOY_HOOK_PREFIX).pathname;

// ---- global fetch stub: records every outgoing request; follows redirects like the real
// fetch unless redirect is 'manual' or 'error'.
const calls = [];
let hookBehavior = async () => new Response('{"success":true}', { status: 200 });
async function stubFetch(input, init = {}) {
  const url = input instanceof Request ? input.url : String(input);
  calls.push({ url, init });
  const response = await hookBehavior(url, init);
  const location = response.headers.get('location');
  if (response.status >= 300 && response.status < 400 && location && !['manual', 'error'].includes(init.redirect)) {
    return stubFetch(new URL(location, url).href, init);
  }
  return response;
}
globalThis.fetch = stubFetch;

function deferred() {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
const hang = (_url, init) =>
  new Promise((_, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal.reason));
  });

// ---- environment
const snapshot = JSON.parse(fs.readFileSync(path.join(root, 'public', 'cms', 'published.json'), 'utf8'));
const clone = (v) => JSON.parse(JSON.stringify(v));
const JWT_SECRET = 'test-deploy-hook-jwt-secret-not-a-real-one';
const BOOTSTRAP_EMAIL = 'deploy-hook.test@example.test';
const BOOTSTRAP_PASSWORD = 'deploy-hook-test-only-pass-1';

function makeEnv({ kvState = null, hookUrl, kv = 'ok' } = {}) {
  const store = new Map();
  if (adminUsersRecord) store.set('admin:users:v1', adminUsersRecord);
  if (kvState) store.set('cms:state', JSON.stringify(kvState));
  let kvGone = false;
  const kvBinding = {
    get: async (k) => {
      const value = store.get(k) ?? null;
      // 'vanish-after-auth': the binding disappears once the session has been checked, so
      // writeCmsState takes its "CMS_KV missing" branch after a successful authentication.
      if (kv === 'vanish-after-auth' && k === 'admin:users:v1') kvGone = true;
      if (kv === 'vanish-after-state-read' && k === 'cms:state') kvGone = true;
      if (kv === 'state-get-throws' && k === 'cms:state') throw new Error('KV get failed (test)');
      return value;
    },
    put: async (k, v) => {
      if (kv === 'put-throws' && k === 'cms:state') throw new Error('KV put failed (test)');
      store.set(k, v);
    },
  };
  const env = {
    ADMIN_JWT_SECRET: JWT_SECRET,
    ADMIN_BOOTSTRAP_EMAIL: BOOTSTRAP_EMAIL,
    ADMIN_BOOTSTRAP_PASSWORD: BOOTSTRAP_PASSWORD,
    ASSETS: {
      fetch: async (req) => {
        const url = new URL(req instanceof Request ? req.url : String(req));
        if (url.pathname === '/cms/published.json') {
          return new Response(JSON.stringify(snapshot), { status: 200, headers: { 'content-type': 'application/json' } });
        }
        return new Response('<!doctype html><title>shell</title>', { status: 200, headers: { 'content-type': 'text/html' } });
      },
    },
  };
  if (kv !== 'missing') {
    Object.defineProperty(env, 'CMS_KV', { enumerable: true, get: () => (kvGone ? undefined : kvBinding) });
  }
  if (hookUrl !== undefined) env.DEPLOY_HOOK_URL = hookUrl;
  return { env, store };
}

function makeCtx() {
  const pending = [];
  return {
    pending,
    waitUntil(promise) {
      pending.push(promise);
    },
    passThroughOnException() {},
  };
}

const allResponseTexts = [];
async function call(w, env, method, p, { token, body, rawBody, ctx } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  const reqBody = rawBody !== undefined ? rawBody : body === undefined ? undefined : JSON.stringify(body);
  const res = await w.fetch(new Request(`https://ravezeto.test${p}`, { method, headers, body: reqBody }), env, ctx);
  const text = await res.text();
  allResponseTexts.push(text, JSON.stringify([...res.headers]));
  return { status: res.status, headers: [...res.headers].sort(), text };
}

/** Waits for background work handed to waitUntil, then returns the hook outcomes. */
const settle = (ctx) => Promise.all(ctx.pending);

// ---- real admin session (login through the Worker, as verify-admin-auth-worker does)
let adminUsersRecord = null;
let token;
{
  const { env, store } = makeEnv();
  const res = await worker.fetch(
    new Request('https://ravezeto.test/api/admin/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: BOOTSTRAP_EMAIL, password: BOOTSTRAP_PASSWORD }),
    }),
    env,
    makeCtx(),
  );
  token = (await res.json()).accessToken;
  adminUsersRecord = store.get('admin:users:v1');
  if (res.status !== 200 || typeof token !== 'string') {
    console.log(`FAIL  admin login for the test session (HTTP ${res.status})`);
    process.exit(1);
  }
}

// ---- states
function oldKvState() {
  const published = clone(snapshot.published);
  published.company = { ...published.company, name: 'KV COMPANY' };
  published.jogiAdatvedelem = {
    heroLead: 'Régi bevezető szöveg a KV-ból, amely elég hosszú ahhoz.',
    bodyHtml: '<div class="lsec"><h2>Régi szöveg</h2><p>' + 'x'.repeat(2500) + '</p></div>',
  };
  published.jogiImpresszum = { bodyHtml: '<div class="lsec"><h2>Régi impresszum</h2><p>' + 'y'.repeat(700) + '</p></div>' };
  return {
    storageVersion: 5,
    draft: clone(published),
    published,
    versions: [],
    activity: [],
    meta: { lastModified: '2026-01-01T00:00:00Z', lastPublished: '2026-01-01T00:00:00Z', hasUnpublishedChanges: false, publishedBuildRef: 'abc1234', defaultsRevision: 16 },
  };
}
function withDraftChange(state) {
  const next = clone(state);
  next.draft.company = { ...next.draft.company, name: 'DRAFT ONLY' };
  next.meta.hasUnpublishedChanges = true;
  return next;
}
function withPublishedChange(state) {
  const next = clone(state);
  next.published.company = { ...next.published.company, name: 'NEWLY PUBLISHED' };
  next.draft.company = { ...next.draft.company, name: 'NEWLY PUBLISHED' };
  return next;
}
const syncedKvState = () => {
  const s = oldKvState();
  s.published.jogiAdatvedelem = clone(snapshot.published.jogiAdatvedelem);
  s.published.jogiImpresszum = clone(snapshot.published.jogiImpresszum);
  s.draft = clone(s.published);
  return s;
};

const reset = () => {
  calls.length = 0;
  hookBehavior = async () => new Response('{"success":true}', { status: 200 });
};

console.log('-- 1. publish requests one rebuild in the background');
{
  reset();
  const gate = deferred();
  hookBehavior = () => gate.promise.then(() => new Response('{"success":true}', { status: 200 }));
  const { env } = makeEnv({ kvState: oldKvState(), hookUrl: HOOK_URL });
  const ctx = makeCtx();
  let hookDone = false;
  // The hook answers only after the gate opens; a handler that waited for it would not
  // return within the 1 s limit.
  const responsePromise = call(worker, env, 'POST', '/api/cms/publish', { token, body: { state: withPublishedChange(oldKvState()) }, ctx });
  const r = await Promise.race([responsePromise, new Promise((res) => setTimeout(() => res({ status: 'timed out' }), 1000))]);
  ctx.pending.forEach((p) => p.then(() => (hookDone = true)));
  ok(r.status === 200, `publish -> 200 without waiting for the hook (got ${r.status})`);
  ok(calls.length === 1 && ctx.pending.length === 1 && !hookDone, 'response returned while the hook request is still pending; waitUntil received the promise');
  gate.resolve();
  await responsePromise;
  const outcomes = await settle(ctx);
  ok(outcomes.length === 1 && outcomes[0] === 'requested', 'background promise resolves to "requested"');
  ok(calls.length === 1 && calls[0]?.url === HOOK_URL, 'exactly one request, to the configured hook URL');
  ok(calls[0]?.init.method === 'POST' && calls[0].init.body == null, 'request is a POST with no body');
  ok(calls[0]?.init.redirect === 'manual', 'request does not follow redirects (redirect: manual)');

  reset();
  const gate2 = deferred();
  hookBehavior = () => gate2.promise.then(() => new Response(null, { status: 200 }));
  const e2 = makeEnv({ kvState: oldKvState(), hookUrl: HOOK_URL });
  let handlerDone = false;
  const handlerPromise = handleCmsPublishPost(
    new Request('https://ravezeto.test/api/cms/publish', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ state: oldKvState() }),
    }),
    e2.env,
  ).then((res) => {
    handlerDone = true;
    return res;
  });
  await new Promise((r) => setTimeout(r, 20));
  const waitedWhilePending = !handlerDone && calls.length === 1;
  gate2.resolve();
  const res2 = await handlerPromise;
  ok(waitedWhilePending && res2.status === 200, 'without ctx the handler awaits the hook request before returning');
}

console.log('-- 2. legal sync');
{
  reset();
  const { env } = makeEnv({ kvState: oldKvState(), hookUrl: HOOK_URL });
  const ctx = makeCtx();
  const dry = await call(worker, env, 'POST', '/api/cms/legal', { token, ctx });
  await settle(ctx);
  ok(dry.status === 200 && calls.length === 0, 'dry run -> 200, zero hook requests');

  const ctx2 = makeCtx();
  const applied = await call(worker, env, 'POST', '/api/cms/legal', { token, body: { apply: true }, ctx: ctx2 });
  await settle(ctx2);
  ok(applied.status === 200 && JSON.parse(applied.text).applied === true && calls.length === 1 && calls[0]?.url === HOOK_URL, 'apply with a change -> one hook request');

  reset();
  const ctx3 = makeCtx();
  const again = await call(worker, env, 'POST', '/api/cms/legal', { token, body: { apply: true }, ctx: ctx3 });
  await settle(ctx3);
  ok(again.status === 200 && JSON.parse(again.text).changed === false && calls.length === 0, 'apply with nothing to change -> zero hook requests');
}

console.log('-- 3. state save');
{
  const cases = [
    ['published part changed', (s) => withPublishedChange(s), 1],
    ['only the draft changed', (s) => withDraftChange(s), 0],
    ['identical state', (s) => clone(s), 0],
  ];
  for (const [label, next, expected] of cases) {
    reset();
    const { env } = makeEnv({ kvState: oldKvState(), hookUrl: HOOK_URL });
    const ctx = makeCtx();
    const r = await call(worker, env, 'PUT', '/api/cms/state', { token, body: { state: next(oldKvState()) }, ctx });
    await settle(ctx);
    ok(r.status === 200 && calls.length === expected, `state save, ${label} -> 200, ${expected} hook request(s) (got ${calls.length})`);
  }
  reset();
  const { env } = makeEnv({ kvState: null, hookUrl: HOOK_URL });
  const ctx = makeCtx();
  const r = await call(worker, env, 'PUT', '/api/cms/state', { token, body: { state: oldKvState() }, ctx });
  await settle(ctx);
  ok(r.status === 200 && calls.length === 1, 'state save with no previous state and a published part -> one hook request');
  reset();
  const e2 = makeEnv({ kvState: null, hookUrl: HOOK_URL });
  const ctx2 = makeCtx();
  const draftOnly = { ...oldKvState(), published: undefined };
  const r2 = await call(worker, e2.env, 'PUT', '/api/cms/state', { token, body: { state: draftOnly }, ctx: ctx2 });
  await settle(ctx2);
  ok(r2.status === 200 && calls.length === 0, 'state save with no previous state and no published part -> zero hook requests');
  // The stored state cannot be compared: the save still succeeds and a rebuild is requested.
  const stateJson = JSON.stringify(oldKvState());
  for (const [label, kv, stored] of [
    ['cannot be read (KV get throws)', 'state-get-throws', undefined],
    ['is not valid JSON', 'ok', '{not json'],
  ]) {
    reset();
    const e3 = makeEnv({ kvState: oldKvState(), hookUrl: HOOK_URL, kv });
    if (stored !== undefined) e3.store.set('cms:state', stored);
    const ctx3 = makeCtx();
    const r3 = await call(worker, e3.env, 'PUT', '/api/cms/state', { token, body: { state: oldKvState() }, ctx: ctx3 });
    const outcomes = await settle(ctx3);
    const saved = e3.store.get('cms:state') === stateJson;
    ok(r3.status === 200 && saved && calls.length === 1 && outcomes[0] === 'requested', `state save when the stored state ${label} -> 200, saved, one hook request (got ${r3.status}, ${calls.length})`);
  }
}

console.log('-- 4. no request without auth, with an invalid body, or when the KV write fails');
{
  const endpoints = [
    ['POST', '/api/cms/publish', { state: withPublishedChange(oldKvState()) }, 'vanish-after-auth'],
    ['POST', '/api/cms/legal', { apply: true }, 'vanish-after-state-read'],
    ['PUT', '/api/cms/state', { state: withPublishedChange(oldKvState()) }, 'vanish-after-auth'],
  ];
  for (const [method, p, body, vanish] of endpoints) {
    const variants = [
      ['unauthenticated', {}, { body }, 401],
      ['invalid token', {}, { body, token: 'not.a.token' }, 401],
      ['invalid JSON body', {}, { token, rawBody: '{not json' }, 400],
      ['CMS_KV missing (auth fails first)', { kv: 'missing' }, { token, body }, 401],
      ['CMS_KV missing at write time', { kv: vanish }, { token, body }, 503],
    ];
    if (p !== '/api/cms/legal') variants.push(['missing state object', {}, { token, body: { nope: 1 } }, 400]);
    for (const [label, envOpts, opts, expectedStatus] of variants) {
      reset();
      const { env } = makeEnv({ kvState: oldKvState(), hookUrl: HOOK_URL, ...envOpts });
      const ctx = makeCtx();
      const r = await call(worker, env, method, p, { ...opts, ctx });
      await settle(ctx);
      ok(r.status === expectedStatus && calls.length === 0 && ctx.pending.length === 0, `${method} ${p}, ${label} -> ${expectedStatus}, zero hook requests (got ${r.status}, ${calls.length})`);
    }
    reset();
    const { env } = makeEnv({ kvState: oldKvState(), hookUrl: HOOK_URL, kv: 'put-throws' });
    const ctx = makeCtx();
    let threw = false;
    try {
      await call(worker, env, method, p, { token, body, ctx });
    } catch {
      threw = true;
    }
    await settle(ctx);
    ok(threw && calls.length === 0, `${method} ${p}, KV put throws -> error propagates as before, zero hook requests`);
  }
}

console.log('-- 5. secret missing or not a Deploy Hook URL');
const badUrls = [
  ['other host', HOOK_URL.replace(PREFIX_HOST, 'api.example.com')],
  ['http:', HOOK_URL.replace('https:', 'http:')],
  ['look-alike host', HOOK_URL.replace(PREFIX_HOST, `${PREFIX_HOST}.evil.example`)],
  ['userinfo trick', `https://${PREFIX_HOST}@evil.example${PREFIX_PATH}${HOOK_ID}`],
  ['credentials on the right host', HOOK_URL.replace(`//${PREFIX_HOST}`, `//user:pw@${PREFIX_HOST}`)],
  ['explicit port', HOOK_URL.replace(PREFIX_HOST, `${PREFIX_HOST}:8443`)],
  ['explicit default port', HOOK_URL.replace(PREFIX_HOST, `${PREFIX_HOST}:443`)],
  ['path traversal out of the prefix', `${DEPLOY_HOOK_PREFIX}../../../../accounts/${HOOK_ID}`],
  ['encoded path traversal', `${DEPLOY_HOOK_PREFIX}%2e%2e/%2e%2e/${HOOK_ID}`],
  ['traversal that lands on the prefix again', `${DEPLOY_HOOK_PREFIX}x/../${HOOK_ID}`],
  ['extra path segment', `${HOOK_URL}/extra`],
  ['trailing slash', `${HOOK_URL}/`],
  ['query string', `${HOOK_URL}?branch=main`],
  ['empty query', `${HOOK_URL}?`],
  ['fragment', `${HOOK_URL}#x`],
  ['empty id', DEPLOY_HOOK_PREFIX],
  ['encoded characters in the id', `${DEPLOY_HOOK_PREFIX}${HOOK_ID}%2Fx`],
  ['backslash trick', `https://${PREFIX_HOST}\\@evil.example${PREFIX_PATH}${HOOK_ID}`],
  ['upper-case host', HOOK_URL.replace(PREFIX_HOST, PREFIX_HOST.toUpperCase())],
  ['embedded newline', HOOK_URL.replace(PREFIX_HOST, PREFIX_HOST.replace('.', '.\n'))],
  ['not a URL', `deploy_hooks ${HOOK_ID}`],
  ['other scheme', HOOK_URL.replace('https:', 'ftp:')],
];
{
  for (const [label, value, expected] of [
    ['secret not set', undefined, 'not-configured'],
    ['secret empty', '', 'not-configured'],
    ['secret only whitespace', '   ', 'not-configured'],
    ...badUrls.map(([l, v]) => [l, v, 'rejected-url']),
  ]) {
    reset();
    const { env } = makeEnv({ kvState: oldKvState(), hookUrl: value });
    const ctx = makeCtx();
    const r = await call(worker, env, 'POST', '/api/cms/publish', { token, body: { state: oldKvState() }, ctx });
    const outcomes = await settle(ctx);
    ok(r.status === 200 && calls.length === 0 && outcomes[0] === expected, `${label} -> publish 200, zero requests, outcome ${expected} (got ${outcomes[0]})`);
  }
  for (const [label, value] of [['number', 42], ['object', { href: HOOK_URL }]]) {
    reset();
    const outcome = await requestRebuild({ DEPLOY_HOOK_URL: value }, stubFetch);
    ok(outcome === 'rejected-url' && calls.length === 0, `non-string secret (${label}) -> rejected-url, zero requests`);
  }
  reset();
  const outcome = await requestRebuild({ DEPLOY_HOOK_URL: ` ${HOOK_URL}\n` }, stubFetch);
  ok(outcome === 'requested' && calls.length === 1 && calls[0]?.url === HOOK_URL, 'surrounding whitespace is trimmed; the trimmed URL is used');
  reset();
  ok((await requestRebuild(undefined, stubFetch)) === 'not-configured' && calls.length === 0, 'missing env -> not-configured');
}

console.log('-- 6. hook failure never changes the publish response');
{
  const behaviors = [
    ['hook answers 500', async () => new Response('{"success":false}', { status: 500 })],
    ['hook throws a network error', async (url) => {
      throw new TypeError(`fetch failed: connect ECONNREFUSED ${url}`);
    }],
    ['hook throws synchronously', (url) => {
      throw new Error(`sync failure ${url}`);
    }],
    ['hook never answers', hang],
  ];
  const reference = await (async () => {
    reset();
    const { env } = makeEnv({ kvState: oldKvState(), hookUrl: HOOK_URL });
    const ctx = makeCtx();
    const r = await call(worker, env, 'POST', '/api/cms/publish', { token, body: { state: oldKvState() }, ctx });
    await settle(ctx);
    return normalize(r);
  })();
  for (const [label, behavior] of behaviors) {
    reset();
    hookBehavior = behavior;
    const { env } = makeEnv({ kvState: oldKvState(), hookUrl: HOOK_URL });
    const ctx = makeCtx();
    const r = await call(worker, env, 'POST', '/api/cms/publish', { token, body: { state: oldKvState() }, ctx });
    ok(JSON.stringify(normalize(r)) === JSON.stringify(reference), `${label} -> publish response identical to the successful case`);
    if (behavior !== hang) {
      const outcomes = await settle(ctx);
      ok(outcomes[0] === 'failed', `${label} -> outcome failed`);
    }
  }
  // Default timeout: without the third argument requestRebuild must still bound the request.
  // AbortSignal.timeout is observed (not waited for) to see the duration actually used.
  ok(DEPLOY_HOOK_TIMEOUT_MS === 5000, `DEPLOY_HOOK_TIMEOUT_MS is 5000 (got ${DEPLOY_HOOK_TIMEOUT_MS})`);
  reset();
  const timeoutCalls = [];
  const originalTimeout = AbortSignal.timeout;
  AbortSignal.timeout = (ms) => {
    timeoutCalls.push(ms);
    return originalTimeout.call(AbortSignal, ms);
  };
  let defaultOutcome;
  try {
    defaultOutcome = await requestRebuild({ DEPLOY_HOOK_URL: HOOK_URL }, stubFetch);
  } finally {
    AbortSignal.timeout = originalTimeout;
  }
  const signal = calls[0]?.init.signal;
  ok(
    defaultOutcome === 'requested' && signal instanceof AbortSignal && !signal.aborted && timeoutCalls.length === 1 && timeoutCalls[0] === DEPLOY_HOOK_TIMEOUT_MS,
    `call without a timeout argument passes an AbortSignal.timeout(${DEPLOY_HOOK_TIMEOUT_MS}) signal to fetch (signal: ${signal?.constructor?.name ?? 'none'}, timeouts: ${JSON.stringify(timeoutCalls)})`,
  );

  reset();
  const started = Date.now();
  hookBehavior = hang;
  const timed = await requestRebuild({ DEPLOY_HOOK_URL: HOOK_URL }, stubFetch, 50);
  ok(timed === 'failed' && Date.now() - started < 2000, `timeout (injected 50 ms) -> failed after ${Date.now() - started} ms`);
  const syncThrow = await requestRebuild({ DEPLOY_HOOK_URL: HOOK_URL }, () => {
    throw new Error('sync');
  });
  ok(syncThrow === 'failed', 'fetch implementation throwing synchronously -> failed, requestRebuild does not throw');
  for (const status of [201, 202, 204]) {
    hookBehavior = async () => new Response(null, { status });
    ok((await requestRebuild({ DEPLOY_HOOK_URL: HOOK_URL }, stubFetch)) === 'requested', `hook answers ${status} -> requested`);
  }
  for (const status of [400, 401, 404, 429, 503]) {
    hookBehavior = async () => new Response(null, { status });
    ok((await requestRebuild({ DEPLOY_HOOK_URL: HOOK_URL }, stubFetch)) === 'failed', `hook answers ${status} -> failed`);
  }
}

console.log(`-- 7. responses equal those of ${BASELINE_REF} (before the hook), with the hook configured, not configured and failing`);
/** Removes the parts that differ between runs: timestamps and the legal-sync activity id. */
function scrub(s) {
  return s.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/g, '<time>').replace(/act-legal-[a-z0-9]+/g, 'act-legal-<id>');
}
function normalize(r) {
  return { status: r.status, headers: r.headers, body: scrub(r.text) };
}
function commitExists(ref) {
  try {
    execFileSync('git', ['cat-file', '-e', `${ref}^{commit}`], { cwd: root, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}
if (!commitExists(BASELINE_REF)) {
  ok(false, `baseline commit ${BASELINE_REF} is not reachable in this checkout (shallow clone?); fetch full history to run item 7`);
} else {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rav-deploy-hook-baseline-'));
  try {
    const archive = path.join(tmp, 'baseline.tar');
    execFileSync('git', ['archive', '-o', archive, BASELINE_REF, 'functions', 'worker'], { cwd: root });
    execFileSync('tar', ['-x', '-f', archive, '-C', tmp]);
    fs.writeFileSync(path.join(tmp, 'package.json'), '{"type":"module"}\n');
    const { default: mainWorker } = await import(pathToFileURL(path.join(tmp, 'worker', 'index.js')).href);
    const mainHandlers = fs.readFileSync(path.join(tmp, 'functions', 'api', 'cms', 'handlers.js'), 'utf8');
    ok(!mainHandlers.includes('requestRebuild') && mainWorker !== worker, `baseline is the unchanged ${BASELINE_REF} Worker (extracted to a temp dir outside the repo)`);

    const scenarios = [
      ['publish', 'POST', '/api/cms/publish', oldKvState, { token, body: { state: withPublishedChange(oldKvState()) } }],
      ['publish, unauthenticated', 'POST', '/api/cms/publish', oldKvState, { body: { state: oldKvState() } }],
      ['publish, invalid body', 'POST', '/api/cms/publish', oldKvState, { token, rawBody: '{' }],
      ['legal, dry run', 'POST', '/api/cms/legal', oldKvState, { token }],
      ['legal, apply with change', 'POST', '/api/cms/legal', oldKvState, { token, body: { apply: true } }],
      ['legal, apply without change', 'POST', '/api/cms/legal', syncedKvState, { token, body: { apply: true } }],
      ['legal, unauthenticated', 'POST', '/api/cms/legal', oldKvState, { body: { apply: true } }],
      ['legal, empty KV', 'POST', '/api/cms/legal', () => null, { token, body: { apply: true } }],
      ['state, published changed', 'PUT', '/api/cms/state', oldKvState, { token, body: { state: withPublishedChange(oldKvState()) } }],
      ['state, draft only', 'PUT', '/api/cms/state', oldKvState, { token, body: { state: withDraftChange(oldKvState()) } }],
      ['state, identical', 'PUT', '/api/cms/state', oldKvState, { token, body: { state: oldKvState() } }],
      ['state, unauthenticated', 'PUT', '/api/cms/state', oldKvState, { body: { state: oldKvState() } }],
      ['state, missing state', 'PUT', '/api/cms/state', oldKvState, { token, body: {} }],
    ];
    const hookModes = [
      ['configured', HOOK_URL, async () => new Response(null, { status: 200 })],
      ['not configured', undefined, null],
      ['failing (500)', HOOK_URL, async () => new Response(null, { status: 500 })],
      ['failing (network error)', HOOK_URL, async () => {
        throw new TypeError('fetch failed');
      }],
      ['failing (never answers)', HOOK_URL, hang],
      ['rejected URL', `${HOOK_URL}?x=1`, null],
    ];
    for (const [label, method, p, initial, opts] of scenarios) {
      const base = makeEnv({ kvState: initial() });
      const expected = normalize(await call(mainWorker, base.env, method, p, opts));
      const expectedKv = scrub(base.store.get('cms:state') ?? '');
      const mismatches = [];
      for (const [mode, hookUrl, behavior] of hookModes) {
        reset();
        if (behavior) hookBehavior = behavior;
        const { env, store } = makeEnv({ kvState: initial(), hookUrl });
        const ctx = makeCtx();
        const got = normalize(await call(worker, env, method, p, { ...opts, ctx }));
        if (behavior !== hang) await settle(ctx);
        const gotKv = scrub(store.get('cms:state') ?? '');
        if (JSON.stringify(got) !== JSON.stringify(expected)) mismatches.push(`${mode}: response`);
        if (gotKv !== expectedKv) mismatches.push(`${mode}: KV`);
      }
      ok(mismatches.length === 0, `${label}: status ${expected.status}, headers, body and stored KV equal ${BASELINE_REF} in all ${hookModes.length} hook modes${mismatches.length ? ' — differs: ' + mismatches.join(', ') : ''}`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

console.log('-- 9. redirects are not followed');
{
  for (const status of [301, 302, 307, 308]) {
    reset();
    hookBehavior = async (url) =>
      url.startsWith(DEPLOY_HOOK_PREFIX) ? new Response(null, { status, headers: { location: 'https://evil.example/collect' } }) : new Response(null, { status: 200 });
    const { env } = makeEnv({ kvState: oldKvState(), hookUrl: HOOK_URL });
    const ctx = makeCtx();
    const r = await call(worker, env, 'POST', '/api/cms/publish', { token, body: { state: oldKvState() }, ctx });
    const outcomes = await settle(ctx);
    ok(r.status === 200 && calls.length === 1 && calls[0]?.url === HOOK_URL && outcomes[0] === 'failed', `hook answers ${status} to another host -> one request only, outcome failed`);
  }
}

console.log('-- 11. other routes never request a build (hook configured)');
{
  const routes = [
    ['GET /api/cms/published', 'GET', '/api/cms/published', {}, 200],
    ['GET /', 'GET', '/', {}, 200],
    ['GET /api/cms/state, authenticated', 'GET', '/api/cms/state', { token }, 200],
    ['GET /api/cms/state, unauthenticated', 'GET', '/api/cms/state', {}, 401],
    ['POST /api/admin/login', 'POST', '/api/admin/login', { body: { email: BOOTSTRAP_EMAIL, password: BOOTSTRAP_PASSWORD } }, 200],
    ['unknown path', 'GET', '/no-such-page-xyz', {}, 404],
    ['POST /api/cms/upload, unauthenticated', 'POST', '/api/cms/upload', { body: {} }, 401],
  ];
  for (const [label, method, p, opts, expectedStatus] of routes) {
    reset();
    const { env } = makeEnv({ kvState: oldKvState(), hookUrl: HOOK_URL });
    const ctx = makeCtx();
    const r = await call(worker, env, method, p, { ...opts, ctx });
    await settle(ctx);
    ok(r.status === expectedStatus && calls.length === 0 && ctx.pending.length === 0, `${label} -> ${expectedStatus}, zero hook requests, no waitUntil (got ${r.status}, ${calls.length}, ${ctx.pending.length})`);
  }
}

console.log('-- logging');
{
  const cases = [
    [{}, null, 'not-configured'],
    [{ DEPLOY_HOOK_URL: `${HOOK_URL}/x` }, null, 'rejected-url'],
    [{ DEPLOY_HOOK_URL: HOOK_URL }, async () => new Response(null, { status: 202 }), 'requested'],
    [{ DEPLOY_HOOK_URL: HOOK_URL }, async () => new Response('{"errors":["' + HOOK_ID + '"]}', { status: 500, headers: { 'x-echo': HOOK_URL } }), 'failed'],
    [{ DEPLOY_HOOK_URL: HOOK_URL }, async (url) => {
      throw new Error(`boom ${url}`);
    }, 'failed'],
  ];
  for (const [env, behavior, expected] of cases) {
    reset();
    if (behavior) hookBehavior = behavior;
    const before = logLines.length;
    const outcome = await requestRebuild(env, stubFetch);
    const lines = logLines.slice(before);
    const shapeOk = lines.length === 1 && /^deploy-hook: (requested|not-configured|rejected-url|failed)( status=\d{3})?$/.test(lines[0]) && lines[0].includes(outcome);
    ok(outcome === expected && shapeOk, `${expected}: exactly one log line with the outcome${lines[0]?.includes('status=') ? ' and the HTTP status' : ''} ("${lines.length === 1 ? lines[0] : lines.length + ' lines'}")`);
  }
  ok(hookLogLines().some((l) => / status=500$/.test(l)), 'a failed response logs its HTTP status');
}

// Runs last but one: it checks the console lines and responses of the whole suite.
console.log('-- 8. the URL never appears in logs or responses');
{
  const leakedLogs = logLines.filter((l) => l.includes(HOOK_ID) || l.includes(HOOK_URL));
  ok(hookLogLines().length > 20, `hook log lines were produced during the suite (${hookLogLines().length})`);
  ok(leakedLogs.length === 0, `no captured console line contains the hook URL or id (${logLines.length} lines checked)`);
  ok(allResponseTexts.length > 50 && allResponseTexts.every((t) => !t.includes(HOOK_ID) && !t.includes('deploy_hooks')), `no response body or header contains the hook URL or id (${allResponseTexts.length / 2} responses checked)`);
}

console.log('-- 10. no hook id in the repository');
{
  let out = [];
  try {
    out = execFileSync('git', ['grep', '-n', '-I', 'deploy_hooks/', '--', '.', ':!node_modules', ':!dist', ':!.prerender'], { cwd: root, encoding: 'utf8' }).trim().split('\n').filter(Boolean);
  } catch {
    /* git grep exits 1 when nothing matches */
  }
  const untracked = execFileSync('git', ['ls-files', '--others', '--exclude-standard', '--', 'functions', 'worker', 'scripts', 'docs', 'wrangler.jsonc'], { cwd: root, encoding: 'utf8' }).trim().split('\n').filter(Boolean);
  const untrackedHits = untracked.flatMap((f) =>
    fs.readFileSync(path.join(root, f), 'utf8').split('\n').flatMap((line, i) => (line.includes('deploy_hooks/') ? [`${f}:${i + 1}:${line}`] : [])),
  );
  const hits = [...out, ...untrackedHits];
  const suspicious = hits.filter((h) => /deploy_hooks\/[A-Za-z0-9_-]{8,}/.test(h));
  ok(hits.length > 0 && suspicious.length === 0, `every "deploy_hooks/" occurrence is the prefix or a placeholder (${hits.length} found, none followed by an id-like value)`);
  ok(hits.filter((h) => h.startsWith('functions/') || h.startsWith('worker/')).length === 1, 'the prefix appears exactly once in Worker code (the exported constant)');
}

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
