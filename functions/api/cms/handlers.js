import { requireActiveAdmin } from '../../lib/adminAccess.js';
import { jsonResponse } from '../../lib/http.js';
import {
  buildPublishedPayload,
  readCmsState,
  readOrInitializeCmsState,
  readPublishedFromAssets,
  writeCmsState,
} from '../../lib/cmsStorage.js';
import { requestRebuild } from '../../lib/deployHook.js';
import { planLegalSync, readLegal, validateLegal } from '../../lib/legalHtml.js';

async function requireAdmin(request, env) {
  return requireActiveAdmin(request, env);
}

/**
 * Rebuilds the pre-rendered pages after published content was written. With the Worker's
 * ctx it runs in the background and never delays or changes the response; without ctx
 * (tests, other callers) the returned promise is awaited.
 */
function rebuildAfterWrite(env, ctx) {
  const pending = requestRebuild(env);
  if (typeof ctx?.waitUntil !== 'function') return pending;
  ctx.waitUntil(pending);
}

/** The stored published content as JSON ('null' when none); undefined if it cannot be read. */
async function readStoredPublishedJson(env) {
  try {
    return JSON.stringify((await readCmsState(env))?.published ?? null);
  } catch {
    return undefined;
  }
}

export async function handleCmsPublishedGet(_request, env) {
  const fromKv = await readCmsState(env);
  if (fromKv?.published) {
    return jsonResponse(buildPublishedPayload(fromKv, fromKv.meta?.publishedBuildRef ?? 'live'));
  }

  const fromAssets = await readPublishedFromAssets(env);
  if (fromAssets) {
    return jsonResponse(fromAssets);
  }

  return jsonResponse({ error: 'Published CMS snapshot not found' }, 404);
}

export async function handleCmsStateGet(request, env) {
  const auth = await requireAdmin(request, env);
  if (auth.error) return auth.error;

  const state = await readOrInitializeCmsState(env);
  if (!state) {
    return jsonResponse({ error: 'CMS state not initialized on server' }, 404);
  }
  return jsonResponse({ state });
}

export async function handleCmsStatePut(request, env, ctx) {
  const auth = await requireAdmin(request, env);
  if (auth.error) return auth.error;

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  if (!body?.state || typeof body.state !== 'object') {
    return jsonResponse({ error: 'Missing state object' }, 400);
  }

  // Rebuild exactly when the published part differs from the stored one: normally only on a
  // version restore or reset, but also when a save from a stale editor tab carries another
  // published part. If the stored state cannot be read, the save still rebuilds (safe side).
  const storedPublished = await readStoredPublishedJson(env);
  const result = await writeCmsState(env, body.state);
  if (!result.ok) {
    return jsonResponse({ error: result.error }, 503);
  }
  if (storedPublished !== JSON.stringify(body.state.published ?? null)) {
    await rebuildAfterWrite(env, ctx);
  }
  return jsonResponse({ ok: true });
}

export async function handleCmsPublishPost(request, env, ctx) {
  const auth = await requireAdmin(request, env);
  if (auth.error) return auth.error;

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  if (!body?.state || typeof body.state !== 'object') {
    return jsonResponse({ error: 'Missing state object' }, 400);
  }

  const state = body.state;
  const result = await writeCmsState(env, state);
  if (!result.ok) {
    return jsonResponse({ error: result.error }, 503);
  }
  await rebuildAfterWrite(env, ctx);

  return jsonResponse({
    ok: true,
    published: buildPublishedPayload(state, state.meta?.publishedBuildRef ?? 'live'),
  });
}

/**
 * Legal-only sync: copies exactly three fields
 *   jogiAdatvedelem.heroLead, jogiAdatvedelem.bodyHtml, jogiImpresszum.bodyHtml
 * from the snapshot deployed with this Worker (/cms/published.json) into the
 * published KV state. Nothing else in KV is changed.
 *
 * - Admin only (same auth as publish).
 * - Dry run by default: it only reports what would change. Pass {"apply": true}
 *   to write.
 * - The deployed text is validated first (balanced tables / valid nesting,
 *   "Elemző sütik" section present, no obsolete GA4 ID) and refused with 422
 *   otherwise.
 * - A draft field is only updated when it still equals the old published value,
 *   so unpublished admin edits are never overwritten.
 */
export async function handleCmsLegalSyncPost(request, env, ctx) {
  const auth = await requireAdmin(request, env);
  if (auth.error) return auth.error;

  let body = {};
  try {
    const text = await request.text();
    if (text.trim()) body = JSON.parse(text);
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }
  const apply = body?.apply === true;

  const state = await readCmsState(env);
  if (!state?.published) {
    return jsonResponse(
      {
        error:
          'KV has no published CMS state, so there is nothing to update: the deployed static snapshot is already what visitors get.',
      },
      409,
    );
  }

  const snapshot = await readPublishedFromAssets(env);
  const legal = readLegal(snapshot?.published);
  const problems = validateLegal(legal);
  if (problems.length) {
    return jsonResponse(
      { error: 'The deployed legal text failed validation; nothing was changed.', problems },
      422,
    );
  }

  const now = new Date().toISOString();
  const plan = planLegalSync(state, legal, {
    now,
    activityId: `act-legal-${Date.now().toString(36)}`,
    message: 'Jogi szövegek frissítve a telepített verzióból (csak a 3 jogi mező)',
  });

  if (!apply || !plan.changed) {
    return jsonResponse({
      ok: true,
      applied: false,
      changed: plan.changed,
      dryRun: !apply,
      fields: plan.fields,
    });
  }

  const result = await writeCmsState(env, plan.nextState);
  if (!result.ok) {
    return jsonResponse({ error: result.error }, 503);
  }
  await rebuildAfterWrite(env, ctx);
  return jsonResponse({ ok: true, applied: true, changed: true, fields: plan.fields, legal });
}

const UPLOAD_MAX_BYTES = 2 * 1024 * 1024;
const UPLOAD_ALLOWED = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  // No SVG: served from our own origin, an uploaded SVG could run script (stored XSS).
};

export async function handleCmsUploadPost(request, env) {
  const auth = await requireAdmin(request, env);
  if (auth.error) return auth.error;

  if (!env?.CMS_UPLOADS) {
    return jsonResponse(
      { error: 'CMS uploads storage (R2) is not configured on the Worker.' },
      503,
    );
  }

  let formData;
  try {
    formData = await request.formData();
  } catch {
    return jsonResponse({ error: 'Invalid multipart body' }, 400);
  }

  const file = formData.get('file');
  if (!file || typeof file === 'string') {
    return jsonResponse({ error: 'Missing file upload' }, 400);
  }

  const mime = file.type || 'application/octet-stream';
  const ext = UPLOAD_ALLOWED[mime];
  if (!ext) {
    return jsonResponse({ error: 'Unsupported image type' }, 400);
  }

  const bytes = await file.arrayBuffer();
  if (bytes.byteLength > UPLOAD_MAX_BYTES) {
    return jsonResponse({ error: 'File too large' }, 400);
  }

  const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
  const rand = crypto.getRandomValues(new Uint8Array(4));
  const hex = [...rand].map((b) => b.toString(16).padStart(2, '0')).join('');
  const name = `cms-${stamp}-${hex}.${ext}`;
  const key = `uploads/cms/${name}`;

  await env.CMS_UPLOADS.put(key, bytes, {
    httpMetadata: { contentType: mime },
  });

  return jsonResponse({ url: `/assets/uploads/cms/${name}` });
}

export async function handleCmsUploadAssetGet(request, env, path) {
  if (!env?.CMS_UPLOADS) return null;
  const prefix = '/assets/uploads/cms/';
  if (!path.startsWith(prefix)) return null;
  const fileName = path.slice(prefix.length);
  if (!fileName || fileName.includes('..') || fileName.includes('/')) return null;

  const object = await env.CMS_UPLOADS.get(`uploads/cms/${fileName}`);
  if (!object) return null;

  const headers = new Headers();
  headers.set(
    'Content-Type',
    object.httpMetadata?.contentType || 'application/octet-stream',
  );
  headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  return new Response(object.body, { status: 200, headers });
}
