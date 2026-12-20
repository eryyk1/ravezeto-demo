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
  one `<h1>`, enough visible words, JSON-LD types per page, marker equals
  `.prerender/content.json`. It also runs self-tests: the content loader (fake `fetch`: live,
  retry, HTTP error, wrong shape, timeout, no snapshot) and a source test (a changed payload
  must reach HTML and JSON-LD; without a payload the defaults come back).
- `node scripts/live-audit.mjs <origin>` – read-only; section "6. Content without
  JavaScript" checks all 12 routes (200, one `<h1>`, ≥ 100 visible words, JSON-LD types),
  that the marker exists, and compares the marker hash with the hash of
  `<origin>/api/cms/published`. It prints the marker's `built` time.

## A stale marker

`FAIL … content was published after the last build` means the CMS content changed after the
deployed pages were built; crawlers still see the older text. Refresh by re-running the
deployment build (it fetches the live content again). `WARN … marker src` means the last
build had to fall back to the snapshot or the defaults; check the build log for the reason.

## Known limits

- No hydration: the SPA replaces the pre-rendered block when it mounts.
- The no-JS view shows every testimonial and training description expanded; the browser
  shows one testimonial at a time and collapses descriptions.
- The CMS merge keeps the training programme texts from the code and takes only order and
  active state from the stored content, so edited programme titles do not appear (in the
  browser either).
