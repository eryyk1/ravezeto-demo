/**
 * Checks the Consent Mode block in index.html (run with: npm run verify:consent).
 *
 * The block runs before the tag container loads: it sets the defaults and, for a
 * returning visitor, re-applies the choice stored by the cookie banner
 * (src/components/client/ClientLayout.tsx). This script executes that inline
 * script against stored values and inspects the consent commands it pushes.
 * No browser, no network, no dependencies.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

const match = html.match(/<script>\s*(window\.dataLayer = window\.dataLayer \|\| \[\];[\s\S]*?)<\/script>/);
if (!match) {
  console.log('FAIL  consent block not found in index.html');
  process.exit(1);
}
const consentBlock = match[1];
const STORAGE_KEY = 'ravezeto_cookie_consent_v1';

/** Runs the block with the given stored value; returns the consent commands it pushed. */
function run(stored) {
  const window = {};
  const localStorage = {
    getItem: (key) => (key === STORAGE_KEY && stored !== undefined ? stored : null),
  };
  // `dataLayer` is a bare global in the block, as in the browser.
  new Function('window', 'localStorage', `with (window) { ${consentBlock} }`)(window, localStorage);
  return window.dataLayer.map((args) => Array.from(args));
}

let failures = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!cond) failures += 1;
};
const update = (commands) => commands.find((c) => c[0] === 'consent' && c[1] === 'update')?.[2];

// 1. New visitor
let commands = run(undefined);
ok(commands.length === 1 && commands[0][1] === 'default', 'new visitor: only the default command, no update');
const defaults = commands[0][2];
ok(
  ['ad_storage', 'ad_user_data', 'ad_personalization', 'analytics_storage'].every((k) => defaults[k] === 'denied'),
  'defaults deny analytics and all ad signals',
);

// 2. Stored choice in the current format
let u = update(run(JSON.stringify({ version: 2, analytics: true, marketing: true })));
ok(
  u?.analytics_storage === 'granted' && u?.ad_storage === 'granted' && u?.ad_user_data === 'granted',
  'version 2, analytics + marketing accepted: analytics_storage, ad_storage and ad_user_data granted',
);
ok(
  u?.ad_personalization === 'denied',
  'ad_personalization stays denied with marketing accepted (conversion measurement only, no remarketing)',
);

u = update(run(JSON.stringify({ version: 2, analytics: true, marketing: false })));
ok(
  u?.analytics_storage === 'granted' && u?.ad_storage === 'denied' && u?.ad_user_data === 'denied' && u?.ad_personalization === 'denied',
  'version 2, analytics only: no ad signal granted',
);

u = update(run(JSON.stringify({ version: 2, analytics: false, marketing: false })));
ok(u?.analytics_storage === 'denied' && u?.ad_storage === 'denied', 'version 2, everything refused: nothing granted');

// 3. Choice stored before the marketing category existed
u = update(run(JSON.stringify({ version: 1, analytics: true })));
ok(
  u?.analytics_storage === 'granted' && u?.ad_storage === 'denied' && u?.ad_user_data === 'denied' && u?.ad_personalization === 'denied',
  'version 1: analytics as stored, no ad signal granted',
);

// 4. Records the banner does not accept must not grant anything here either
//    (readStoredConsent() in ClientLayout.tsx treats them as "no choice yet").
for (const [label, stored] of [
  ['no version', JSON.stringify({ analytics: true })],
  ['unknown version 3', JSON.stringify({ version: 3, analytics: true, marketing: true })],
  ['version 2 without a marketing field', JSON.stringify({ version: 2, analytics: true })],
  ['non-boolean analytics', JSON.stringify({ version: 2, analytics: 'yes', marketing: true })],
  ['corrupt JSON', '{not json'],
  ['null', 'null'],
]) {
  ok(update(run(stored)) === undefined, `${label}: no consent update before the banner decides`);
}

// 5. The whole consent block runs before the tag container is loaded
const blockIndex = html.indexOf(consentBlock);
const loaderIndex = html.indexOf('googletagmanager.com/gtm.js');
ok(loaderIndex > -1 && blockIndex > -1 && blockIndex + consentBlock.length < loaderIndex, 'consent defaults and the stored choice are applied before the container loader');

process.exit(failures ? 1 : 0);
