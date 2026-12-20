# Pre-rendered pages (content without JavaScript)

AI and search crawlers mostly do not run JavaScript. The site is a React SPA, so
`dist/index.html` has an empty `#root`. The build therefore renders the 12 public pages
once, with the same React app, and writes the HTML into the per-route files the Worker
serves. A browser still starts the SPA as before.

## Build chain

`npm run build` (see `package.json`) ends with:

1. `vite build` – the browser bundle and `dist/`.
2. `vite build --ssr src/entry-prerender.tsx --outDir .prerender` – a server bundle of the
   same app (`.prerender/` is git-ignored).
3. `scripts/prerender-seo.mjs` – per-route head files (title, canonical, …).
4. `scripts/prerender-pages.mjs` – loads the content (below), renders each page with
   `renderPage(route, content)`, and writes body, JSON-LD and marker into the route files.
5. `scripts/verify-prerender.mjs` – checks the result; a failure fails the build.

The 12 pages and their files come from `functions/lib/routing.js` (`PAGE_ROUTES` in
`scripts/lib/prerender-checks.mjs`).

## HTML contract

- The body is one `<div data-prerendered>` as the only child of `#root`.
- It is hidden by a stylesheet rule in the head (`<style data-prerender-style>`), never by
  attributes (text extractors drop `hidden` / `aria-hidden` subtrees; crawlers do not
  evaluate CSS). The app replaces it when it mounts (`createRoot().render()`, no hydration).
- A `<noscript><style>` block shows the wrapper again without JavaScript and undoes the
  reveals that only JavaScript performs (scroll reveals, collapsed training descriptions,
  the testimonial deck).
- Each page has exactly one JSON-LD block (`data-managed="structured-data"`) built from the
  same content as the page; the browser's `StructuredDataManager` replaces it.
- `dist/index.html` keeps an empty `#root` (shell for `/admin`, `/jogi` and unknown paths).

## Content source

The text is edited in the CMS and lives in Cloudflare KV. The build uses, in this order:

1. **live** – `GET` of `PRERENDER_CONTENT_URL` (default
   `https://www.ravezeto.hu/api/cms/published`), 10 s timeout, one retry. Valid only if
   the JSON has a `published` object.
2. **snapshot** – `public/cms/published.json`, as produced or kept earlier in the build.
3. **defaults** – the code defaults (no payload).

`PRERENDER_CONTENT_URL` is the only setting. The build sends only `GET` requests and needs
no secret. Whatever the source, the content goes through the same merge with the defaults
that the browser applies to server content (`ContentStore.applyPublishedPayload`), so the
no-JS HTML shows what the browser shows after loading.

Any fallback prints a `WARNING` with the reason (timeout, HTTP status, invalid shape,
network error; never the response body). The build log always prints
`content source=<…> hash=<…>`. The content used is also written to
`.prerender/content.json`, which `verify-prerender.mjs` reads so that its expectations
(training titles, testimonials, team, JSON-LD counts) match the pages.

## Marker

Every page head holds:

```html
<meta name="rav-prerender" content="src=live; hash=0123456789abcdef; built=2026-01-01T00:00:00.000Z">
```

- `src` – `live`, `snapshot` or `defaults`.
- `hash` – first 16 hex digits of SHA-256 over `JSON.stringify(payload.published)` of the
  payload used, as received (before merging). For `defaults` it is the placeholder
  `0000000000000000`.
- `built` – ISO time of the build.

The hash function exists once, in `scripts/lib/prerender-content.mjs`.

## Verifying

- `npm run verify:prerender` – checks `dist/` of a finished build: wrapper and head rules,
  one `<h1>` that is not the app's not-found heading (taken from a render of a path the app
  does not know), enough visible words, at most 40 words inside hidden-flagged subtrees (menu
  copy, icons, honeypot label; more means page text was hidden from text extractors), the app's
  `/assets/…` script and stylesheet references of `dist/index.html` on every page, JSON-LD
  types per page (Course, Review and Person only when the content has active trainings,
  testimonials or team members), marker equals `.prerender/content.json`. It prints the
  visible and hidden-flagged word counts per page. It also runs self-tests: the content loader (fake `fetch`: live,
  retry, HTTP error, wrong shape, timeout, no snapshot) and a source test (a changed payload
  must reach HTML and JSON-LD; without a payload the defaults come back).
- `node scripts/live-audit.mjs <origin>` – read-only; section "6. Content without
  JavaScript" checks all 12 routes (200, one `<h1>`, ≥ 100 visible words, JSON-LD types),
  that the marker exists, and compares the marker hash with the hash of
  `<origin>/api/cms/published`. It prints the marker's `built` time.

## Rebuild after publish

Visitors with JavaScript see published CMS content at once (the SPA reads it from KV). The
pre-rendered pages only change with a new build, so the Worker asks Workers Builds for one
through a **Deploy Hook** after published content was written:

- `POST /api/cms/publish` – after every successful publish.
- `POST /api/cms/legal` – only when `{"apply": true}` actually changed and wrote the legal
  texts (not for a dry run, not when nothing changed).
- `PUT /api/cms/state` – exactly when the saved `published` part differs from the stored
  one. Normally that is only a version restore or a reset, so saving a draft does not trigger
  a build; a save from a stale editor tab that carries a different `published` part does. If
  the stored state cannot be read, the save still requests a build. The check costs one
  extra KV read per save.

The request is sent only after a successful admin authentication and a successful KV write,
in the background (`ctx.waitUntil`): it never delays or changes the response, and a missing,
wrong or failing hook never makes a publish fail. A new build takes a few minutes. A request
that arrives while a build for the hook is still `queued` or `initializing` does not create a
second build (Cloudflare returns the existing one); Deploy Hooks are limited to 10 builds per
minute per Worker. Code: `functions/lib/deployHook.js`; test: `npm run verify:deploy-hook`.

### Set up

1. Cloudflare dashboard: **Workers & Pages → ravezeto → Settings → Builds → Deploy Hooks**.
   Create a hook (e.g. `cms-publish`) for branch `main` and copy its URL.
2. Store the URL as the Worker secret `DEPLOY_HOOK_URL`: in the dashboard (**Settings →
   Variables and Secrets**, type *Secret*) or with `npx wrangler secret put DEPLOY_HOOK_URL`
   and paste the URL at the prompt. Do not put it in `wrangler.jsonc`, `.env` files that are
   committed, a command line argument, chat, tickets or screenshots. For local `wrangler dev`
   never put the real hook URL into `.dev.vars` or `.env` (both are git-ignored, but a local
   run would then trigger real production builds).
3. Publish once and check the Worker logs for `deploy-hook: requested`. Cloudflare does not
   document the character set of the hook id; the Worker accepts `[A-Za-z0-9_-]+`. If the
   real URL has another shape, the log shows `deploy-hook: rejected-url` and nothing is sent.

The URL is the credential: anyone who has it can trigger builds. Never commit, log or paste
it anywhere. The Worker accepts only the exact form
`https://api.cloudflare.com/client/v4/workers/builds/deploy_hooks/<id>` (no query, no
fragment, no other host, path or port; surrounding whitespace is ignored) and does not follow
redirects; anything else is refused without a request.

Keep Workers traces off for this Worker, or treat the trace store as holding the secret. With
`observability.traces.enabled`, Cloudflare records a span for every outgoing `fetch` with
`url.full` and `url.path` among its attributes, so the hook URL would be stored in the trace
data and sent to any configured trace export destination (`redact_query_string` does not
help: the id is in the path). `wrangler.jsonc` has no `observability` block today, and
`observability.enabled` alone turns on logs only, not traces.

### Rotate or switch off

- **Rotate** (e.g. the URL leaked): delete the hook in the dashboard (the old URL stops
  working at once), create a new one, and update the `DEPLOY_HOOK_URL` secret.
- **Switch off**: delete the secret (`npx wrangler secret delete DEPLOY_HOOK_URL` or the
  dashboard) or delete the hook. Without the secret the feature does nothing.

### Log lines

At most one line per triggering request in the Worker logs; it never contains the URL:

- `deploy-hook: requested status=<2xx>` – the build was requested.
- `deploy-hook: not-configured` – no `DEPLOY_HOOK_URL` secret; nothing was sent.
- `deploy-hook: rejected-url` – the secret is not a Deploy Hook URL of the form above;
  nothing was sent. Check the stored value.
- `deploy-hook: failed status=<code>` – Cloudflare answered with a non-2xx status (e.g. 404
  for a deleted hook, 429 for the rate limit) or a redirect.
- `deploy-hook: failed` – network error or no answer within 5 s.

The publish itself succeeded in every case; after a `failed` line, re-run the deployment build
by hand or publish again.

### Checking freshness

`node scripts/live-audit.mjs https://www.ravezeto.hu`, section 6, compares the marker hash of
the pre-rendered pages with the hash of the live `/api/cms/published` and prints the marker's
`built` time. A few minutes after a publish the hashes should be equal again.

## A stale marker

`FAIL … content was published after the last build` means the CMS content changed after the
deployed pages were built; crawlers still see the older text. Right after a publish this is
expected until the build requested by the Deploy Hook (see "Rebuild after publish") has been
deployed, usually a few minutes. If it persists, check the Worker logs for a `deploy-hook:`
line and the build history (Workers & Pages → ravezeto → Deployments / Builds); without a
configured hook, or after a `failed` line, refresh by re-running the deployment build (it
fetches the live content again). `WARN … marker src` means the last build had to fall back to
the snapshot or the defaults; check the build log for the reason.

## Known limits

- KV is eventually consistent. The hook fires right after the KV write; the build reads the
  content a little later through the public `GET /api/cms/published`. Cloudflare documents
  that a write is usually visible at once in the location where it was made (not
  guaranteed), and may take up to 60 seconds or more in other locations. A build that
  fetches too early through another location can still render the previous content and
  stamp its hash in the marker; nothing retries. It shows as a hash mismatch in
  `live-audit.mjs` section 6; publish again or re-run the deployment build.
- The same KV delay can, rarely, make the state-save comparison read an outdated stored
  state and miss a rebuild.
- No hydration: the SPA replaces the pre-rendered block when it mounts.
- The no-JS view shows every testimonial and training description expanded; the browser
  shows one testimonial at a time and collapses descriptions.
- The CMS merge (`mergeSiteContent` in `src/services/content/store.ts`) keeps the texts from
  the code for training programmes, for the testimonials (references) and for the team
  members that exist in the code, so edited texts of those do not appear (in the browser
  either). From the stored content it takes `order` and `active` for all three, plus
  `linkedInUrl` and `portrait` for team members. Stored testimonials that the code does not
  have are kept whole (with their text); stored team members that the code does not have are
  dropped.
