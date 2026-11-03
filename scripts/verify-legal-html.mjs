/**
 * Offline consistency check for the legal content. No dependencies, no network.
 *
 *   npm run verify:legal
 *
 * Verifies that the generated defaults, the source files next to them and the
 * static CMS snapshot all carry the same, structurally valid legal HTML.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { countTables, findHtmlStructureErrors, validateLegalContent } from '../functions/lib/legalHtml.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const jogiDir = path.join(root, 'src', 'content', 'jogi');
let failures = 0;
const check = (ok, message) => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${message}`);
};

const generated = fs.readFileSync(path.join(jogiDir, 'jogiContent.generated.ts'), 'utf8');
function readExport(name) {
  const match = generated.match(new RegExp(`export const ${name} = (".*");\\r?\\n`));
  if (!match) throw new Error(`export ${name} not found in jogiContent.generated.ts`);
  return JSON.parse(match[1]);
}
const defaults = {
  adatvedelemBodyHtml: readExport('defaultAdatvedelemBodyHtml'),
  adatvedelemHeroLead: readExport('defaultAdatvedelemHeroLead'),
  impresszumBodyHtml: readExport('defaultImpressumBodyHtml'),
};

const read = (file) => fs.readFileSync(path.join(jogiDir, file), 'utf8');
check(read('defaultAdatvedelemBody.html') === defaults.adatvedelemBodyHtml, 'defaultAdatvedelemBody.html equals generated default');
check(read('defaultImpressumBody.html') === defaults.impresszumBodyHtml, 'defaultImpressumBody.html equals generated default');
check(read('defaultAdatvedelemLead.txt') === defaults.adatvedelemHeroLead, 'defaultAdatvedelemLead.txt equals generated default');

const snapshot = JSON.parse(fs.readFileSync(path.join(root, 'public', 'cms', 'published.json'), 'utf8'));
const published = snapshot.published ?? {};
check(published.jogiAdatvedelem?.bodyHtml === defaults.adatvedelemBodyHtml, 'snapshot jogiAdatvedelem.bodyHtml equals generated default');
check(published.jogiAdatvedelem?.heroLead === defaults.adatvedelemHeroLead, 'snapshot jogiAdatvedelem.heroLead equals generated default');
check(published.jogiImpresszum?.bodyHtml === defaults.impresszumBodyHtml, 'snapshot jogiImpresszum.bodyHtml equals generated default');

for (const [name, html] of [
  ['privacy policy', defaults.adatvedelemBodyHtml],
  ['Impresszum', defaults.impresszumBodyHtml],
]) {
  const tables = countTables(html);
  check(tables.open === tables.close && tables.open > 0, `${name}: ${tables.open} <table> / ${tables.close} </table>`);
  const errors = findHtmlStructureErrors(html);
  check(errors.length === 0, `${name}: HTML tags balanced${errors.length ? ' - ' + errors.slice(0, 3).join('; ') : ''}`);
}

const verdict = validateLegalContent(defaults);
check(verdict.ok, `legal content passes shared validator${verdict.ok ? '' : ': ' + verdict.problems.join('; ')}`);

const policy = defaults.adatvedelemBodyHtml;
const numbers = [...policy.matchAll(/<span class="lnum">(\d+)<\/span>/g)].map((m) => Number(m[1]));
check(numbers.length >= 12 && numbers.every((n, i) => n === i + 1), `privacy policy sections numbered 1..${numbers.length} without gaps`);
check(/Cookie-beállítások/.test(policy), 'privacy policy mentions the Cookie-beállítások control');
check(!new RegExp('G-PQPFQQ1' + 'ZX7').test(policy + defaults.impresszumBodyHtml + JSON.stringify(snapshot)), 'obsolete GA4 ID absent');

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll legal content checks passed');
process.exit(failures ? 1 : 0);
