/**
 * Validates the legal content that ships with the site. No dependencies.
 *
 *   node scripts/verify-legal-content.mjs               # full check
 *   node scripts/verify-legal-content.mjs --self-test   # tests the validator itself
 *   node scripts/verify-legal-content.mjs --no-snapshot-match
 *       (skip "snapshot == generated defaults"; use after an admin publish
 *        legitimately made public/cms/published.json differ from the defaults)
 *
 * Checks, for jogiImpresszum.bodyHtml, jogiAdatvedelem.bodyHtml and
 * jogiAdatvedelem.heroLead:
 *  - HTML tags are properly nested and balanced (table/div/section/li/…)
 *  - the generated TS, the extractor sibling files and public/cms/published.json
 *    all carry the same text (unless --no-snapshot-match)
 *  - required content: section 5.4.3 "Elemző sütik", sections 01–12 of the privacy
 *    policy, 01–07 of the Impresszum
 *  - no obsolete GA4 ID and no hardcoded GA4 Measurement ID
 * Exit code 1 on any failure.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));

import { checkNesting, tableCounts } from '../functions/lib/legalHtml.js';

const OBSOLETE_GA4 = new RegExp('G-PQPFQQ1' + 'ZX7'); // built from parts: the literal must not appear in the project

let pass = 0;
let fail = 0;
const ok = (cond, msg) => {
  cond ? pass++ : fail++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`);
};

function selfTest() {
  ok(checkNesting('<div><table><tr><td>x</td></tr></table></div>').length === 0, 'valid nested table accepted');
  ok(checkNesting('<div><table><tr><td>x</td></tr></div>').length > 0, 'missing </table> detected');
  ok(checkNesting('<div><tr><td>x</td></tr></table></div>').length > 0, 'stray </table> detected');
  ok(checkNesting('<div><p>a</div></p>').length > 0, 'mis-nesting detected');
  ok(checkNesting('<div>a</div></div>').length > 0, 'extra </div> detected');
  ok(checkNesting('<p>a<br>b<img src="x"></p>').length === 0, 'void elements accepted');
  const t = tableCounts('<table><table></table>');
  ok(t.open === 2 && t.close === 1, 'table counter counts open/close');
}

function readGenerated() {
  const file = path.join(root, 'src', 'content', 'jogi', 'jogiContent.generated.ts');
  const src = fs.readFileSync(file, 'utf8');
  const grab = (name) => {
    const m = src.match(new RegExp(`export const ${name} = (".*");\\r?\\n`));
    if (!m) throw new Error(`${name} not found in jogiContent.generated.ts`);
    return JSON.parse(m[1]);
  };
  return {
    imp: grab('defaultImpressumBodyHtml'),
    adat: grab('defaultAdatvedelemBodyHtml'),
    lead: grab('defaultAdatvedelemHeroLead'),
  };
}

function checkDoc(label, html, expectedSections) {
  const nest = checkNesting(html);
  ok(nest.length === 0, `${label}: HTML nesting valid${nest.length ? ' -> ' + nest.slice(0, 3).join('; ') : ''}`);
  const t = tableCounts(html);
  ok(t.open === t.close, `${label}: <table> balanced (${t.open} open / ${t.close} close)`);
  const nums = [...html.matchAll(/class="lnum">(\d+)</g)].map((m) => m[1]);
  ok(
    expectedSections.every((n) => nums.includes(n)),
    `${label}: sections ${expectedSections[0]}–${expectedSections[expectedSections.length - 1]} all present`,
  );
  ok(!OBSOLETE_GA4.test(html), `${label}: no obsolete GA4 ID`);
  ok(!/\bG-[A-Z0-9]{8,12}\b/.test(html), `${label}: no hardcoded GA4 Measurement ID`);
}

function main() {
  console.log('-- validator self-test');
  selfTest();

  console.log('-- generated defaults (src/content/jogi/jogiContent.generated.ts)');
  const gen = readGenerated();
  const sect = (n) => Array.from({ length: n }, (_, i) => String(i + 1).padStart(2, '0'));
  checkDoc('adatvedelem', gen.adat, sect(12));
  checkDoc('impresszum', gen.imp, sect(7));
  ok(gen.lead.trim().length > 20, 'adatvedelem heroLead present');
  ok(/5\.4\.3/.test(gen.adat) && gen.adat.includes('Elemző sütik'), 'section 5.4.3 "Elemző sütik" present');
  ok(gen.adat.includes('Google Tag Manager') && gen.adat.includes('_ga'), 'analytics section names GTM and the _ga cookie');

  console.log('-- extractor sibling files match the generated TS');
  const dir = path.join(root, 'src', 'content', 'jogi');
  const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
  ok(read('defaultAdatvedelemBody.html') === gen.adat, 'defaultAdatvedelemBody.html == generated adatvedelem body');
  ok(read('defaultImpressumBody.html') === gen.imp, 'defaultImpressumBody.html == generated impresszum body');
  ok(read('defaultAdatvedelemLead.txt') === gen.lead, 'defaultAdatvedelemLead.txt == generated heroLead');

  console.log('-- static CMS snapshot (public/cms/published.json)');
  let snap = null;
  try {
    snap = JSON.parse(fs.readFileSync(path.join(root, 'public', 'cms', 'published.json'), 'utf8')).published;
    ok(true, 'published.json is valid JSON');
  } catch (e) {
    ok(false, `published.json is valid JSON (${e.message})`);
  }
  if (snap) {
    checkDoc('snapshot adatvedelem', snap.jogiAdatvedelem?.bodyHtml ?? '', sect(12));
    checkDoc('snapshot impresszum', snap.jogiImpresszum?.bodyHtml ?? '', sect(7));
    if (args.has('--no-snapshot-match')) {
      console.log('SKIP  snapshot == generated defaults (--no-snapshot-match)');
    } else {
      ok(snap.jogiAdatvedelem?.bodyHtml === gen.adat, 'snapshot jogiAdatvedelem.bodyHtml == generated defaults');
      ok(snap.jogiAdatvedelem?.heroLead === gen.lead, 'snapshot jogiAdatvedelem.heroLead == generated defaults');
      ok(snap.jogiImpresszum?.bodyHtml === gen.imp, 'snapshot jogiImpresszum.bodyHtml == generated defaults');
    }
  }

  console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (args.has('--self-test')) {
    selfTest();
    console.log(`\nSELF-TEST: ${pass} passed, ${fail} failed`);
    process.exit(fail ? 1 : 0);
  }
  main();
}
