/**
 * End-to-end test of the Worker's legal-only sync (POST /api/cms/legal) and of the
 * gone/redirect routing, using the real worker/index.js with an in-memory KV.
 * Nothing touches production. No dependencies.
 *
 *   node scripts/verify-legal-sync.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../worker/index.js';
import { signAdminToken } from '../functions/lib/adminAuth.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const snapshot = JSON.parse(fs.readFileSync(path.join(root, 'public', 'cms', 'published.json'), 'utf8'));
const clone = (v) => JSON.parse(JSON.stringify(v));
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

let pass = 0;
let fail = 0;
const ok = (cond, msg) => {
  cond ? pass++ : fail++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`);
};

const SECRET = 'test-secret-not-a-real-credential';

function makeEnv({ kvState, assetSnapshot = snapshot }) {
  const store = new Map();
  store.set(
    'admin:users:v1',
    JSON.stringify({ version: 1, users: [{ id: 'u1', email: 'admin@example.test', role: 'foadmin', active: true }] }),
  );
  if (kvState) store.set('cms:state', JSON.stringify(kvState));
  const writes = [];
  return {
    store,
    writes,
    env: {
      ADMIN_JWT_SECRET: SECRET,
      CMS_KV: {
        get: async (k) => store.get(k) ?? null,
        put: async (k, v) => {
          writes.push(k);
          store.set(k, v);
        },
      },
      ASSETS: {
        fetch: async (req) => {
          const url = new URL(req instanceof Request ? req.url : String(req));
          if (url.pathname === '/cms/published.json') {
            return new Response(JSON.stringify(assetSnapshot), { status: 200, headers: { 'content-type': 'application/json' } });
          }
          return new Response('<!doctype html><title>shell</title>', { status: 200, headers: { 'content-type': 'text/html' } });
        },
      },
    },
  };
}

/** An "old" production KV state: other content differs from the snapshot, legal text is outdated. */
function makeOldKvState() {
  const published = clone(snapshot.published);
  published.company = { ...published.company, name: 'KV-ONLY COMPANY NAME' };
  published.jogiAdatvedelem = {
    heroLead: 'Régi bevezető szöveg a KV-ból, amely elég hosszú ahhoz.',
    bodyHtml: '<div class="lsec"><h2>Régi szöveg</h2><p>' + 'x'.repeat(2500) + '</p></div>',
  };
  published.jogiImpresszum = { bodyHtml: '<div class="lsec"><h2>Régi impresszum</h2><p>' + 'y'.repeat(700) + '</p></div>' };
  const draft = clone(published);
  // unpublished admin edit in the draft Impresszum: must survive
  draft.jogiImpresszum = { bodyHtml: published.jogiImpresszum.bodyHtml + '<p>FOLYAMATBAN LEVŐ SZERKESZTÉS</p>' };
  // unpublished edit in a completely different section: must survive
  draft.company = { ...draft.company, name: 'DRAFT COMPANY NAME' };
  return {
    storageVersion: 5,
    draft,
    published,
    versions: [{ id: 'ver1', createdAt: '2026-01-01T00:00:00Z', label: 'v1', snapshot: published }],
    activity: [{ id: 'a1', at: '2026-01-01T00:00:00Z', message: 'korábbi', section: 'publish' }],
    meta: {
      lastModified: '2026-01-01T00:00:00Z',
      lastPublished: '2026-01-01T00:00:00Z',
      hasUnpublishedChanges: true,
      publishedBuildRef: 'abc1234',
      defaultsRevision: 16,
    },
  };
}

async function call(env, method, p, { token, body } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await worker.fetch(
    new Request(`https://ravezeto.test${p}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' }),
    env,
  );
  let json = null;
  try {
    json = await res.clone().json();
  } catch {
    /* not JSON */
  }
  return { res, status: res.status, json };
}

const token = await signAdminToken({ sub: 'u1' }, SECRET);
const SNAP_LEGAL = {
  adat: snapshot.published.jogiAdatvedelem.bodyHtml,
  lead: snapshot.published.jogiAdatvedelem.heroLead,
  imp: snapshot.published.jogiImpresszum.bodyHtml,
};

console.log('-- auth');
{
  const { env, store } = makeEnv({ kvState: makeOldKvState() });
  const before = store.get('cms:state');
  const r = await call(env, 'POST', '/api/cms/legal', { body: { apply: true } });
  ok(r.status === 401, 'unauthenticated POST /api/cms/legal -> 401');
  ok(store.get('cms:state') === before, 'KV untouched after the rejected request');
  const g = await call(env, 'GET', '/api/cms/legal', { token });
  ok(g.status !== 200 || g.json === null, 'GET /api/cms/legal is not an API route');
}

console.log('-- dry run (default)');
{
  const { env, store, writes } = makeEnv({ kvState: makeOldKvState() });
  const before = store.get('cms:state');
  const r = await call(env, 'POST', '/api/cms/legal', { token });
  ok(r.status === 200 && r.json.applied === false && r.json.dryRun === true && r.json.changed === true, 'no body -> dry run reporting changes');
  ok(r.json.fields.length === 3 && r.json.fields.every((f) => f.publishedChanged), 'dry run lists the 3 legal fields as changed');
  ok(store.get('cms:state') === before && !writes.includes('cms:state'), 'dry run did not write to KV');
}

console.log('-- apply');
{
  const old = makeOldKvState();
  const { env, store, writes } = makeEnv({ kvState: old });
  const r = await call(env, 'POST', '/api/cms/legal', { token, body: { apply: true } });
  ok(r.status === 200 && r.json.applied === true, 'apply -> 200 applied');
  const after = JSON.parse(store.get('cms:state'));
  ok(
    after.published.jogiAdatvedelem.bodyHtml === SNAP_LEGAL.adat &&
      after.published.jogiAdatvedelem.heroLead === SNAP_LEGAL.lead &&
      after.published.jogiImpresszum.bodyHtml === SNAP_LEGAL.imp,
    'published legal fields now equal the deployed snapshot',
  );
  ok(after.published.jogiAdatvedelem.bodyHtml.includes('Elemző sütik'), 'published privacy policy contains "Elemző sütik"');
  const strip = (c) => {
    const x = clone(c);
    delete x.jogiAdatvedelem;
    delete x.jogiImpresszum;
    return x;
  };
  ok(eq(strip(after.published), strip(old.published)), 'every OTHER published section is byte-identical (incl. KV-only company name)');
  ok(after.published.company.name === 'KV-ONLY COMPANY NAME', 'unrelated published content preserved');
  ok(eq(after.versions, old.versions), 'version history untouched');
  ok(after.meta.defaultsRevision === 16 && after.meta.publishedBuildRef === 'abc1234', 'defaultsRevision (16) and build ref unchanged');
  ok(after.meta.hasUnpublishedChanges === true, 'hasUnpublishedChanges flag not altered');
  ok(after.activity.length === old.activity.length + 1 && after.activity[1].id === 'a1', 'one activity entry added, old ones kept');
  ok(after.draft.company.name === 'DRAFT COMPANY NAME', 'unrelated unpublished draft edit preserved');
  ok(after.draft.jogiAdatvedelem.bodyHtml === SNAP_LEGAL.adat, 'draft privacy policy (unedited) follows the new text');
  ok(after.draft.jogiImpresszum.bodyHtml.includes('FOLYAMATBAN LEVŐ SZERKESZTÉS'), 'draft Impresszum with an unpublished edit is NOT overwritten');
  ok(r.json.fields.find((f) => f.path === 'jogiImpresszum.bodyHtml').draftKept === true, 'response flags the kept draft');
  ok(writes.filter((k) => k === 'cms:state').length === 1, 'exactly one KV write');

  const again = await call(env, 'POST', '/api/cms/legal', { token, body: { apply: true } });
  const after2 = store.get('cms:state');
  ok(again.status === 200 && again.json.changed === false && again.json.applied === false, 'second apply is a no-op (changed:false, applied:false)');
  ok(writes.filter((k) => k === 'cms:state').length === 1, 'second apply wrote nothing to KV (still exactly one write in total)');
  ok(JSON.parse(store.get('cms:state')).published.jogiAdatvedelem.bodyHtml === SNAP_LEGAL.adat, 'new text still in place after the second apply');

  const pub = await call(env, 'GET', '/api/cms/published');
  ok(pub.status === 200 && pub.json.published.jogiAdatvedelem.bodyHtml.includes('Elemző sütik'), 'GET /api/cms/published now serves the updated policy from KV');
  ok(pub.json.published.company.name === 'KV-ONLY COMPANY NAME', 'GET /api/cms/published still serves the KV company name');
}

console.log('-- safety guards');
{
  const bad = clone(snapshot);
  bad.published.jogiImpresszum.bodyHtml = bad.published.jogiImpresszum.bodyHtml.replace('</table>', '');
  const { env, store, writes } = makeEnv({ kvState: makeOldKvState(), assetSnapshot: bad });
  const before = store.get('cms:state');
  const r = await call(env, 'POST', '/api/cms/legal', { token, body: { apply: true } });
  ok(r.status === 422 && Array.isArray(r.json.problems) && r.json.problems.length > 0, 'unbalanced deployed table -> 422 with problems');
  ok(store.get('cms:state') === before && !writes.includes('cms:state'), 'KV untouched when validation fails');

  const noSection = clone(snapshot);
  noSection.published.jogiAdatvedelem.bodyHtml = noSection.published.jogiAdatvedelem.bodyHtml.replace(/Elemző sütik/g, 'Sütik');
  const e2 = makeEnv({ kvState: makeOldKvState(), assetSnapshot: noSection });
  const r2 = await call(e2.env, 'POST', '/api/cms/legal', { token, body: { apply: true } });
  ok(r2.status === 422, 'deployed text without the "Elemző sütik" section -> 422');

  const e3 = makeEnv({ kvState: null });
  const r3 = await call(e3.env, 'POST', '/api/cms/legal', { token, body: { apply: true } });
  ok(r3.status === 409 && !e3.writes.includes('cms:state'), 'empty KV -> 409, nothing written (snapshot is already served)');
}

console.log('-- routing: spam URLs and real routes');
{
  const { env } = makeEnv({ kvState: null });
  for (const p of ['/uk-non-gamstop-bookmakers', '/uk-non-gamstop-bookmakers/', '/impresszum/illust_csr', '/impresszum/illust_csr/', '/best-non-gamstop-casinos-in-typically-the-uk-2025', '/valami-casino-bonus', '/new-gamstop-list']) {
    const r = await call(env, 'GET', p);
    ok(r.status === 410 && !r.res.headers.get('location'), `GET ${p} -> 410 directly (no redirect)`);
  }
  for (const p of ['/', '/rolunk', '/tanacsadas', '/kapcsolat', '/jogi/adatvedelem', '/jogi/impresszum', '/palyazatok', '/mentally', '/admin']) {
    const r = await call(env, 'GET', p);
    ok(r.status === 200, `real route ${p} -> 200`);
  }
  const slash = await call(env, 'GET', '/kapcsolat/');
  ok(slash.status === 301 && new URL(slash.res.headers.get('location')).pathname === '/kapcsolat', 'trailing slash on a real route still 301 -> same path without slash');
}

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
