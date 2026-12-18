# Legal text: how it reaches the live site

## Where the text lives
1. `src/content/jogi/jogiContent.generated.ts` – source of truth for the Impresszum and Adatvédelem defaults (also mirrored in `defaultImpressumBody.html`, `defaultAdatvedelemBody.html`, `defaultAdatvedelemLead.txt`). Do **not** run `extract:jogi` / `extract-adatvedelem-only.mjs`; they overwrite these files from external HTML.
2. `public/cms/published.json` – static snapshot deployed with the Worker. The build keeps it as is while its `defaultsRevision` (16) is current.
3. Cloudflare KV key `cms:state` – what `GET /api/cms/published` serves **first**. The snapshot is used only when KV has no published content. Deploying code never changes KV.

## Updating the live legal text (no copy-paste)
1. Deploy this version (the snapshot now carries the latest text).
2. Log in to `/admin` → *Adatkezelés* (or *Impresszum*).
3. Click **"Jogi szövegek frissítése a szerveren (csak a 3 jogi mező)"**. The server runs a dry run, the admin shows which fields change and asks for confirmation, then `POST /api/cms/legal` with `{"apply": true}` copies exactly:
   - `jogiAdatvedelem.heroLead`
   - `jogiAdatvedelem.bodyHtml`
   - `jogiImpresszum.bodyHtml`
   from the deployed snapshot into the published KV state.
4. Guards (all enforced in `functions/api/cms/handlers.js` + `functions/lib/legalHtml.js`): admin login required; the text must pass validation (balanced `<table>`, valid tag nesting, "Elemző sütik" section present, no obsolete GA4 ID) or the call is refused with 422; an empty KV is refused with 409; a draft field is only overwritten if it still equals the old published value; all other published content, other drafts, versions and the defaults revision are untouched.
5. Verify: `GET /api/cms/published` must contain "Elemző sütik", "5.4.3" and, for the current text, "5.4.5" and "Google Ads konverziómérés" (the first two are also in the previous version, so they do not prove the sync), or run `node scripts/live-audit.mjs`.

The older buttons "A kódban szereplő legújabb szöveg betöltése az űrlapba" only fill the editor form; nothing is saved or published until you press Mentés / Publikálás.

## Checks
- `npm run verify:legal` – table balance, tag nesting, section numbering, snapshot == generated defaults.
- `npm run verify:legal-sync` – runs the real Worker against a fake KV (apply, no-op, guards, spam-URL 410s, real routes).
- `npm run verify:tracking` – tracking helper unit checks (PII filter, `event_id`).
- `npm run verify:consent` – the Consent Mode block in `index.html` and the banner's consent code on stored choices.
- `node scripts/live-audit.mjs [origin]` – read-only audit of the deployed site.

## Retired / spam URLs
`functions/lib/routing.js` answers **410** directly (before the trailing-slash 301) for the listed legacy paths and for any path containing `gamstop`, `casino` or `bookmaker`. Unknown, non-spam paths still get the single-page-app fallback (HTTP 200 shell with the in-app 404 page).
