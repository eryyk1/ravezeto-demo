/** Shared routing constants for Worker + legacy Pages middleware. */

export const GONE_PATHS = new Set([
  '/teszt',
  '/csr',
  '/70-uk-gambling-dens-not-on-gamstop-best-web-sites-of-july-2025',
  '/uk-non-gamstop-bookmakers',
  '/impresszum/illust_csr',
  '/best-non-gamstop-casinos-in-typically-the-uk-2025',
  '/online-casino-transaction-methods-deposit-options-2025',
  '/category/egyeb',
  '/category/palyazat',
  '/category/munkatarsak',
  '/category/referenciak',
  '/author/papajcsikaron',
  '/api/gone',
  '/gone',
]);

/**
 * Spam slugs injected into the old WordPress site. None of these words appear in
 * a legitimate Rávezető route, so any path containing one is answered with 410.
 */
const GONE_PATTERNS = [/gamstop/i, /casino/i, /bookmaker/i];

export function isGonePath(path) {
  return GONE_PATHS.has(path) || GONE_PATTERNS.some((re) => re.test(path));
}

export const PRERENDER_ROUTES = new Set([
  '/rolunk',
  '/tanacsadas',
  '/felnottkepzes',
  '/referenciak',
  '/palyazatok',
  '/mentally',
  '/mvuk',
  '/kapcsolat',
  '/jogi/adatvedelem',
  '/jogi/impresszum',
  '/jogi/cookie',
]);

/** In-page anchors of /tanacsadas; they share its head (canonical: /tanacsadas). */
const TANACSADAS_SUBPAGES = new Set([
  '/tanacsadas/szervezetfejlesztes',
  '/tanacsadas/valtozasmenedzsment',
  '/tanacsadas/coaching',
]);

/**
 * Static head shell written by scripts/prerender-seo.mjs for this path, or null.
 * wrangler.jsonc sets html_handling "none", so the Worker must ask for the
 * index.html explicitly — otherwise every route gets the homepage head.
 * The homepage has its own file, /_home/index.html (homepage head + pre-rendered
 * body), because dist/index.html stays the empty shell for /admin, /jogi and
 * unknown paths. /_home/index.html itself is not a known page path, so a direct
 * request for it is a 404.
 */
export function prerenderShellPath(path) {
  if (path === '/') return '/_home/index.html';
  if (PRERENDER_ROUTES.has(path)) return `${path}/index.html`;
  if (TANACSADAS_SUBPAGES.has(path)) return '/tanacsadas/index.html';
  return null;
}

/** Paths the React app renders as a real page; any other HTML answer is a 404. */
export function isKnownPagePath(path) {
  const page = path.endsWith('/index.html') ? path.slice(0, -'/index.html'.length) || '/' : path;
  return (
    page === '/' ||
    page === '/jogi' ||
    page === '/admin' ||
    page.startsWith('/admin/') ||
    PRERENDER_ROUTES.has(page) ||
    TANACSADAS_SUBPAGES.has(page)
  );
}

export function normalizePath(pathname) {
  if (pathname.length > 1 && pathname.endsWith('/')) {
    return pathname.slice(0, -1);
  }
  return pathname;
}

const GONE_HTML = `<!doctype html>
<html lang="hu">
<head>
  <meta charset="utf-8" />
  <meta name="robots" content="noindex, nofollow" />
  <title>410 – Az oldal már nem elérhető</title>
</head>
<body>
  <h1>410 – Az oldal már nem elérhető</h1>
  <p>Ez az URL véglegesen megszűnt.</p>
  <p><a href="/">Vissza a főoldalra</a></p>
</body>
</html>`;

export function goneResponse() {
  return new Response(GONE_HTML, {
    status: 410,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=86400',
    },
  });
}
