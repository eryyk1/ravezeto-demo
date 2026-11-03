/**
 * Pure helpers for the legal-content sync (no I/O).
 * Also imported by scripts/verify-legal-content.mjs so the build-time check and
 * the server-side guard use exactly the same rules.
 */

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

/** Stack based nesting check. Returns [] when valid, else a list of problems. */
export function checkNesting(html) {
  const problems = [];
  const stack = [];
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b[^>]*?(\/?)>/g;
  let m;
  while ((m = re.exec(html))) {
    const closing = m[1] === '/';
    const name = m[2].toLowerCase();
    const selfClosing = m[3] === '/';
    if (VOID.has(name) || selfClosing) continue;
    const line = html.slice(0, m.index).split(/\r?\n/).length;
    if (!closing) {
      stack.push({ name, line });
    } else if (!stack.length) {
      problems.push(`unexpected </${name}> at line ${line} (nothing is open)`);
    } else if (stack[stack.length - 1].name === name) {
      stack.pop();
    } else {
      const idx = stack.map((s) => s.name).lastIndexOf(name);
      if (idx === -1) {
        problems.push(`stray </${name}> at line ${line}`);
      } else {
        const unclosed = stack.splice(idx);
        problems.push(
          `</${name}> at line ${line} closes <${name}> while ${unclosed
            .slice(1)
            .map((s) => `<${s.name}> (line ${s.line})`)
            .join(', ')} is still open`,
        );
      }
    }
  }
  for (const s of stack) problems.push(`<${s.name}> opened at line ${s.line} is never closed`);
  return problems;
}

export function tableCounts(html) {
  return {
    open: (html.match(/<table(?=[\s>/])/gi) || []).length,
    close: (html.match(/<\/table>/gi) || []).length,
  };
}

/** Obsolete GA4 ID; built from parts so the literal never appears in the source. */
const OBSOLETE_GA4 = new RegExp('G-PQPFQQ1' + 'ZX7');

/** The only three CMS fields the legal sync may ever touch. */
export const LEGAL_FIELDS = [
  ['jogiAdatvedelem', 'heroLead'],
  ['jogiAdatvedelem', 'bodyHtml'],
  ['jogiImpresszum', 'bodyHtml'],
];

export function readLegal(content) {
  return {
    jogiAdatvedelem: {
      heroLead: content?.jogiAdatvedelem?.heroLead,
      bodyHtml: content?.jogiAdatvedelem?.bodyHtml,
    },
    jogiImpresszum: {
      bodyHtml: content?.jogiImpresszum?.bodyHtml,
    },
  };
}

/**
 * Validates the legal text that is about to be written into the CMS.
 * Returns a list of problems (empty = safe).
 */
export function validateLegal(legal) {
  const problems = [];
  const adat = legal?.jogiAdatvedelem?.bodyHtml;
  const lead = legal?.jogiAdatvedelem?.heroLead;
  const imp = legal?.jogiImpresszum?.bodyHtml;

  for (const [label, value, min] of [
    ['jogiAdatvedelem.bodyHtml', adat, 2000],
    ['jogiAdatvedelem.heroLead', lead, 20],
    ['jogiImpresszum.bodyHtml', imp, 500],
  ]) {
    if (typeof value !== 'string' || value.trim().length < min) {
      problems.push(`${label} is missing or too short`);
    }
  }
  if (problems.length) return problems;

  for (const [label, html] of [
    ['jogiAdatvedelem.bodyHtml', adat],
    ['jogiImpresszum.bodyHtml', imp],
  ]) {
    const t = tableCounts(html);
    if (t.open !== t.close) problems.push(`${label}: <table> open ${t.open} / close ${t.close}`);
    for (const p of checkNesting(html).slice(0, 3)) problems.push(`${label}: ${p}`);
  }
  if (!adat.includes('Elemző sütik')) problems.push('jogiAdatvedelem.bodyHtml lacks the "Elemző sütik" section');
  if (OBSOLETE_GA4.test(adat + imp)) problems.push('legal text contains the obsolete GA4 ID');
  return problems;
}

/**
 * Plans (and, with apply, performs) the legal-only merge on a CMS state object.
 *
 * - state.published: the three legal fields are replaced; everything else is untouched.
 * - state.draft: a legal field is replaced only if the draft still equals the
 *   previously published value (i.e. nobody has an unpublished edit there);
 *   otherwise the draft is left alone and reported as "draftKept".
 * - state.meta / activity: only lastModified + one activity entry are added.
 *
 * Returns { fields, changed, nextState } where nextState is a new object (the input
 * is never mutated).
 */
export function planLegalSync(state, legal, { now, activityId, message }) {
  const fields = [];
  const published = { ...(state.published ?? {}) };
  const draft = state.draft ? { ...state.draft } : null;

  for (const [section, key] of LEGAL_FIELDS) {
    const oldPublished = state.published?.[section]?.[key];
    const next = legal[section][key];
    const publishedChanged = oldPublished !== next;
    let draftUpdated = false;
    let draftKept = false;

    if (publishedChanged) {
      published[section] = { ...(published[section] ?? {}), [key]: next };
    }
    if (draft) {
      const oldDraft = state.draft?.[section]?.[key];
      if (oldDraft !== next) {
        if (oldDraft === oldPublished || oldDraft === undefined) {
          draft[section] = { ...(draft[section] ?? {}), [key]: next };
          draftUpdated = true;
        } else {
          draftKept = true;
        }
      }
    }
    fields.push({
      path: `${section}.${key}`,
      publishedChanged,
      oldLength: typeof oldPublished === 'string' ? oldPublished.length : 0,
      newLength: next.length,
      draftUpdated,
      draftKept,
    });
  }

  const changed = fields.some((f) => f.publishedChanged || f.draftUpdated);
  const nextState = changed
    ? {
        ...state,
        published,
        ...(draft ? { draft } : {}),
        meta: { ...(state.meta ?? {}), lastModified: now },
        activity: [
          { id: activityId, at: now, message, section: 'publish' },
          ...(Array.isArray(state.activity) ? state.activity : []),
        ].slice(0, 80),
      }
    : state;

  return { fields, changed, nextState };
}

/* ---- Compatibility names used by scripts/verify-legal-html.mjs ---- */

export const countTables = tableCounts;
export const findHtmlStructureErrors = checkNesting;

/** Same rules as validateLegal, for the { adatvedelemBodyHtml, adatvedelemHeroLead, impresszumBodyHtml } shape. */
export function validateLegalContent(content) {
  const problems = validateLegal({
    jogiAdatvedelem: { heroLead: content?.adatvedelemHeroLead, bodyHtml: content?.adatvedelemBodyHtml },
    jogiImpresszum: { bodyHtml: content?.impresszumBodyHtml },
  });
  return { ok: problems.length === 0, problems };
}
