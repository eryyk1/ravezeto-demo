import { handleAdminLogin } from '../functions/api/admin/login.js';
import { handleAdminLogout } from '../functions/api/admin/logout.js';
import { handleAdminSession } from '../functions/api/admin/session.js';
import { routeAdminUsers } from '../functions/api/admin/users.js';
import { handleContactSubmit } from '../functions/api/contact.js';
import {
  handleCmsLegalSyncPost,
  handleCmsPublishedGet,
  handleCmsPublishPost,
  handleCmsStateGet,
  handleCmsStatePut,
  handleCmsUploadAssetGet,
  handleCmsUploadPost,
} from '../functions/api/cms/handlers.js';
import {
  isGonePath,
  isKnownPagePath,
  goneResponse,
  normalizePath,
  prerenderShellPath,
} from '../functions/lib/routing.js';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = normalizePath(url.pathname);

    // Retired / spam URLs answer 410 directly, including the trailing-slash form
    // (no 301 hop first).
    if (isGonePath(path)) {
      return goneResponse();
    }

    if (
      request.method === 'GET' &&
      url.pathname.length > 1 &&
      url.pathname.endsWith('/') &&
      !url.pathname.startsWith('/api/') &&
      !url.pathname.startsWith('/assets/')
    ) {
      const redirectUrl = new URL(request.url);
      redirectUrl.pathname = url.pathname.slice(0, -1);
      redirectUrl.search = url.search;
      return new Response(null, {
        status: 301,
        headers: {
          Location: redirectUrl.toString(),
          'Cache-Control': 'no-store',
        },
      });
    }

    if (path === '/api/admin/login' && request.method === 'POST') {
      return handleAdminLogin(request, env);
    }

    if (path === '/api/admin/session' && request.method === 'GET') {
      return handleAdminSession(request, env);
    }

    if (path === '/api/admin/logout' && request.method === 'POST') {
      return handleAdminLogout(request, env);
    }

    if (path.startsWith('/api/admin/users')) {
      const usersResponse = await routeAdminUsers(request, env, path);
      if (usersResponse) return usersResponse;
    }

    if (
      (path === '/api/contact' || path === '/api/contact-submit.php') &&
      request.method === 'POST'
    ) {
      return handleContactSubmit(request, env);
    }

    if (path === '/api/cms/published' && request.method === 'GET') {
      return handleCmsPublishedGet(request, env);
    }

    if (path === '/api/cms/state' && request.method === 'GET') {
      return handleCmsStateGet(request, env);
    }

    if (path === '/api/cms/state' && (request.method === 'PUT' || request.method === 'POST')) {
      return handleCmsStatePut(request, env, ctx);
    }

    if (path === '/api/cms/legal' && request.method === 'POST') {
      return handleCmsLegalSyncPost(request, env, ctx);
    }

    if (path === '/api/cms/publish' && request.method === 'POST') {
      return handleCmsPublishPost(request, env, ctx);
    }

    if (path === '/api/cms/upload' && request.method === 'POST') {
      return handleCmsUploadPost(request, env);
    }

    if (request.method === 'GET' && path.startsWith('/assets/uploads/cms/')) {
      const fromR2 = await handleCmsUploadAssetGet(request, env, path);
      if (fromR2) return fromR2;
    }

    const isRead = request.method === 'GET' || request.method === 'HEAD';

    // Per-route head (title, description, canonical, og:url) for clients without JS.
    const shellPath = isRead ? prerenderShellPath(path) : null;
    if (shellPath) {
      const shellUrl = new URL(request.url);
      shellUrl.pathname = shellPath;
      shellUrl.search = '';
      const shell = await env.ASSETS.fetch(new Request(shellUrl, request));
      if (shell.status !== 404) return shell;
    }

    const response = await env.ASSETS.fetch(request);

    // The SPA fallback answers unknown paths with index.html and 200 (soft 404).
    // Keep the body (React shows its not-found page) but send a real 404 status.
    const contentType = response.headers.get('Content-Type') || '';
    if (
      isRead &&
      response.status === 200 &&
      contentType.includes('text/html') &&
      !isKnownPagePath(path)
    ) {
      const headers = new Headers(response.headers);
      headers.delete('ETag');
      headers.set('Cache-Control', 'no-store');
      return new Response(response.body, { status: 404, statusText: 'Not Found', headers });
    }

    return response;
  },
};
