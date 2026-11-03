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
  PRERENDER_ROUTES,
  goneResponse,
  normalizePath,
} from '../functions/lib/routing.js';

export default {
  async fetch(request, env) {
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
      return handleCmsStatePut(request, env);
    }

    if (path === '/api/cms/legal' && request.method === 'POST') {
      return handleCmsLegalSyncPost(request, env);
    }

    if (path === '/api/cms/publish' && request.method === 'POST') {
      return handleCmsPublishPost(request, env);
    }

    if (path === '/api/cms/upload' && request.method === 'POST') {
      return handleCmsUploadPost(request, env);
    }

    if (request.method === 'GET' && path.startsWith('/assets/uploads/cms/')) {
      const fromR2 = await handleCmsUploadAssetGet(request, env, path);
      if (fromR2) return fromR2;
    }

    return env.ASSETS.fetch(request);
  },
};
