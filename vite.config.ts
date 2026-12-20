import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { adminAuthDevPlugin } from './vite.adminAuthPlugin';
import { contactApiDevPlugin } from './vite.contactApiPlugin';
import { cmsApiDevPlugin } from './vite.cmsApiPlugin';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const viteRoot = path.dirname(fileURLToPath(import.meta.url));

const ADMIN_ENV_KEYS = [
  'ADMIN_EMAIL',
  'ADMIN_PASSWORD',
  'ADMIN_JWT_SECRET',
  'ADMIN_BOOTSTRAP_EMAIL',
  'ADMIN_BOOTSTRAP_PASSWORD',
  'CLIENT_ADMIN_EMAIL',
  'CLIENT_ADMIN_PASSWORD',
] as const;

const CONTACT_ENV_KEYS = ['RESEND_API_KEY', 'CONTACT_FROM_EMAIL'] as const;

export default defineConfig(({ mode, isSsrBuild }) => {
  const env = loadEnv(mode, process.cwd(), '');
  for (const key of [...ADMIN_ENV_KEYS, ...CONTACT_ENV_KEYS]) {
    if (env[key]) process.env[key] = env[key];
  }

  const buildId =
    process.env.CF_PAGES_COMMIT_SHA?.slice(0, 7) ??
    process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ??
    process.env.GITHUB_SHA?.slice(0, 7) ??
    'dev';

  return {
    define: {
      __APP_BUILD_ID__: JSON.stringify(buildId),
    },
    // The server bundle (.prerender/) must not carry a copy of public/.
    build: { copyPublicDir: !isSsrBuild },
    plugins: [react(), adminAuthDevPlugin(viteRoot), contactApiDevPlugin(), cmsApiDevPlugin(viteRoot)],
    server: {
      watch: {
        // OneDrive can lock PDFs and favicons in public/, causing EBUSY watcher crashes.
        ignored: ['**/public/assets/documents/**', '**/public/cropped-ravezeto_logo-*.jpg'],
      },
    },
  };
});
