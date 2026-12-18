/**
 * Unit checks for src/utils/tracking.ts (run with: npm run verify:tracking).
 * Needs `tsx` (already a devDependency). No browser, no network.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = pathToFileURL(path.join(root, 'src', 'utils', 'tracking.ts')).href;

const testSource = `
globalThis.window = { dataLayer: [] };
const { trackEvent, createEventId } = await import(${JSON.stringify(target)});
const dl = globalThis.window.dataLayer;
let failures = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) failures++; };

// 1. event_id survives for every generated id (UUIDs contain long digit runs)
let kept = 0;
for (let i = 0; i < 2000; i++) {
  dl.length = 0;
  const id = createEventId();
  trackEvent('generate_lead', { form_id: 'kapcsolat', event_id: id });
  if (dl[0].event_id === id) kept++;
}
ok(kept === 2000, 'event_id kept for 2000/2000 generated ids (kept ' + kept + ')');

// 2. event_id cannot be used to smuggle personal data
dl.length = 0;
trackEvent('generate_lead', { event_id: 'kiss.pista@example.com' });
trackEvent('generate_lead', { event_id: '+36 70 513 4128' });
ok(dl.every((e) => e.event_id === undefined), 'event_id with an e-mail / phone number is dropped');

// 3. PII scrubbing on the other parameters
dl.length = 0;
trackEvent('cta_click', { cta_name: 'info@ravezeto.hu' });
trackEvent('cta_click', { cta_name: 'Hívjon: +36 70 513 4128' });
trackEvent('cta_click', { cta_name: 'Kapcsolatfelvétel', cta_destination: '/kapcsolat' });
ok(dl[0].cta_name === undefined && dl[1].cta_name === undefined, 'e-mail / phone-like cta_name dropped');
ok(dl[2].cta_name === 'Kapcsolatfelvétel' && dl[2].cta_destination === '/kapcsolat', 'normal cta_name kept');

// 4. whitelist
dl.length = 0;
trackEvent('generate_lead', { form_id: 'kapcsolat', name: 'Kiss Pista', email: 'a@b.hu', message: 'x' });
// Listed parameters this event does not set are pushed as undefined (see 5.).
const withValue = Object.keys(dl[0]).filter((k) => dl[0][k] !== undefined).sort().join();
ok(
  withValue === 'event,form_id' && !('name' in dl[0]) && !('email' in dl[0]) && !('message' in dl[0]),
  'unlisted parameters (name, email, message) are never pushed',
);

// 5. parameters of an earlier event do not stick to later events.
// GTM merges every push into one data model and keeps a value until it is
// overwritten; in this SPA the page never reloads, so the model lives for the
// whole visit. Object.assign reproduces that merge.
dl.length = 0;
trackEvent('cta_click', { cta_name: 'Kapcsolatfelvétel', cta_destination: '/kapcsolat' });
trackEvent('generate_lead', { form_id: 'kapcsolat', form_name: 'kapcsolat', event_id: createEventId() });
trackEvent('page_view', { page_location: 'https://www.ravezeto.hu/rolunk', page_title: 'Rólunk' });
const model = Object.assign({}, ...dl);
const stale = ['cta_name', 'cta_destination', 'form_id', 'form_name', 'event_id', 'link_type'].filter((k) => model[k] !== undefined);
ok(stale.length === 0, 'page_view after a cta_click and a generate_lead carries none of their parameters (stale: ' + (stale.join(', ') || 'none') + ')');
ok(model.page_title === 'Rólunk' && model.event === 'page_view', 'the parameters of the current event are kept');

process.exit(failures ? 1 : 0);
`;

const tmp = path.join(os.tmpdir(), `verify-tracking-${process.pid}.mts`);
fs.writeFileSync(tmp, testSource);
const run = spawnSync('npx', ['--no-install', 'tsx', tmp], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
fs.rmSync(tmp, { force: true });
process.exit(run.status ?? 1);
