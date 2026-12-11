# Rávezető – tracking, consent and conversion setup

Container: `G-MMP1081H72` – the "Rávezető" Google tag container with Tag Manager features (tagmanager.google.com), loaded with `gtm.js?id=G-MMP1081H72`. The same ID is the GA4 destination. The classic `GTM-NXJSF6TM` container is no longer loaded. The previous GA4 ID is obsolete and must not appear anywhere.

Status: the **code** side is implemented. Nothing below under "GTM" has been created or published by Claude; it must be configured in the GTM/GA4 accounts and tested there.

## 1. What the code does

| Piece | File | Behaviour |
|---|---|---|
| Consent defaults + GTM loader | `index.html` | `gtag('consent','default', …all 7 signals denied, wait_for_update 500)` runs first, then the single container loader (`gtm.js?id=G-MMP1081H72` + `gtag('js', …)`, the snippet from the container's install instructions; it has no noscript iframe). No other GA4 / Ads / Meta ID is hardcoded. |
| Cookie banner | `src/components/client/ClientLayout.tsx` | Stores `{version: 2, analytics, marketing}` in `localStorage` key `ravezeto_cookie_consent_v1`; the inline block in `index.html` re-applies it before the container loads, the banner again on mount; `consent update` only after a click or a stored choice. `ad_storage` and `ad_user_data` follow the marketing choice; `ad_personalization` is never granted (conversion measurement only, no remarketing). A version 1 record (stored before the marketing category) keeps its analytics choice and the banner asks once more. `npm run verify:consent` covers both readers. |
| Event helper | `src/utils/tracking.ts` | `trackEvent()` pushes to `dataLayer`; whitelists parameters and drops any value that looks like an e-mail address or phone number. Listed parameters an event does not set are pushed as `undefined`, so GTM does not carry the values of an earlier event over to later ones (the SPA never reloads the page). |
| SPA page views + clicks | `src/components/tracking/TrackingManager.tsx` | `page_view` once per route (first load included, deferred one tick so `document.title` is final, StrictMode-safe). One delegated click listener: `tel:` → `phone_click`, `mailto:` → `email_click`, `a.btn` / `button.btn` / `[data-cta-name]` → `cta_click` (submit buttons excluded). |
| Contact form | `src/components/kapcsolat/KapcsolatForm.tsx` | `form_start` on first focus (once). `generate_lead` only after HTTP 2xx **and** `{ ok: true }` from the API; guarded against double submit. Honeypot hits never fire anything. The grant form (`src/pages/palyazatok/PalyazatokForm.tsx`) posts to the same endpoint with `form: 'palyazat'` and sends `generate_lead` with `form_id`/`form_name` = `palyazat` the same way. |
| Late consent | `ClientLayout.tsx` `save()` | If analytics flips from not-granted to granted, `page_view` is re-sent once (the first one was blocked by the consent-gated tags). |

`form_submit` is intentionally **not** sent: GA4 enhanced measurement uses that name for its own automatic event, so a custom one would create duplicates. Use `generate_lead`.

### dataLayer events (no personal data in any of them)

| Event | Parameters |
|---|---|
| `page_view` | `page_location`, `page_path`, `page_title` |
| `form_start` | `form_id`=`kapcsolat`, `form_name`, `page_location`, `page_title` |
| `generate_lead` | as above + `event_id` (random UUID, for de-duplication) |
| `phone_click` / `email_click` | `link_type` (`tel`/`mailto`), `page_location`, `page_path`, `page_title` – never the number or address |
| `cta_click` | `cta_name` (static button text or `data-cta-name`), `cta_destination` (internal path), page fields |
| `cookie_consent_update` | `cookie_consent: { analytics, marketing }` |

## 2. GTM configuration

### A. Required now – GA4

**Variables** (Data Layer Variable, version 2): `DLV - page_location`, `page_path`, `page_title`, `form_id`, `form_name`, `cta_name`, `cta_destination`, `link_type`, `event_id`.

**Tags** (as built and tested in Preview on 2026-12-10/11)
1. **Google Analytics G-MMP1081H72** – the system tag of type *Google Analytics* that the container already has. It connects the GA4 web stream to the container: **do not delete it**. Without it the GA4 event tags fire with status "Succeeded" but nothing is sent (Tag Assistant → *Hits sent* stays empty). Settings: configuration parameter `send_page_view` = `false` (the site sends its own `page_view`); *Advanced settings → Consent settings → Require additional consent*: `analytics_storage`; triggers *Initialization - Support Legacy Config Behavior* **and** *Custom Event* `cookie_consent_update` (so it starts when a new visitor accepts; a tag blocked by consent at Initialization does not fire later by itself).
2. **GA4 – események** – one *Google Analytics: GA4 Event* tag for all six events: measurement ID `G-MMP1081H72`, event name `{{Event}}`, params `page_location`, `page_title`, `form_id`, `form_name`, `cta_name`, `cta_destination`, `link_type` from the Data Layer Variables. Trigger: *Custom Event* with regex matching, `^(page_view|form_start|generate_lead|phone_click|email_click|cta_click)$`. Consent: `analytics_storage`.

A separate *Google tag* type tag for the same ID is not needed next to the system tag (the workspace has one, paused).

**Do not** create a second page-view trigger (History Change, "All Pages" on a GA4 event tag, or a `cookie_consent_update` trigger on a GA4 **event** tag): each would duplicate page views.

**Container settings** (Tag Manager → *Settings*, published as version 3 on 2026-12-11): under *Manage automatic event detection*, *Page views on browser history changes* and *Form interactions* are switched **off** (they duplicated the site's own `page_view` / `form_start`); *Allow user-provided data capabilities* is switched **off**, because the privacy policy says form data is not sent to Google. These settings belong to this container only; the old container is not affected.

**GA4 property:** mark `generate_lead` as a **key event**.

**Consent mode choice:** the steps above use *basic* mode (tags are blocked until `analytics_storage` is granted, no cookieless pings). If you instead want *advanced* mode (cookieless pings before consent), remove the additional-consent requirement **and** update the privacy policy first; the late-consent `page_view` re-send would then double-count the first page.

**Publish:** the live site does not load this container until the new loader is deployed, so run Preview against a local dev server (`npm run dev`, then Tag Assistant → `http://localhost:<port>`; browser tracker blocking must be off) → confirm the sequence below → Submit → name the version "GA4 + consent". Publish **before** deploying the code: the currently published version is the default Google tag, which sends cookieless pings before consent. Publishing does not change the live site before the deploy: it loads only `GTM-NXJSF6TM`, and that container's script stayed byte-identical when versions 2 and 3 of this container were published (checked 2026-12-11).

### B. When Google Ads IDs are available

Needed from you: **Conversion ID `AW-…`**, **Conversion Label**, Ads account access.
1. Tag *Conversion Linker*, trigger *All Pages*, consent `ad_storage`.
2. Tag *Google Ads Conversion Tracking*: ID + label, trigger *Custom Event* `generate_lead`, consent `ad_storage` + `ad_user_data`, transaction ID = `{{DLV - event_id}}` (prevents duplicate conversions).
3. **Done in code:** the banner has a separate "Marketing" toggle; when it is ticked `ad_storage` and `ad_user_data` are granted, `ad_personalization` stays denied. The privacy policy (5.4.4) and the cookie notice describe Google Ads conversion measurement. The cookie notice and the banner ship with the deploy; the policy reaches visitors only after the admin runs the legal sync (see `LEGAL_PUBLISHING.md`), so run it right after the deploy and before the Ads tags are unpaused.

### C. Optional – Meta Pixel

Needed from you: a valid **Pixel ID**. Nothing is installed without it.
1. Same prerequisite as B.3 (marketing consent) – block the tags unless marketing consent is granted (GTM consent check on `ad_storage`, or a custom `cookie_consent.marketing` condition).
2. Tag *Custom HTML* (or the Meta Pixel template) with the Pixel ID: base code, trigger *Custom Event* `page_view` → `fbq('track','PageView')`.
3. Tag for `generate_lead` → `fbq('track','Lead', {}, {eventID: '{{DLV - event_id}}'})`; the same `event_id` is what de-duplicates it with any later server-side event.
4. Add Meta to the privacy policy before enabling.

## 3. Legal consistency (not published; for your review)

- Policy matches the code for the tag container, GA, Google Ads conversion measurement (5.4.4, marketing consent) and consent stored in `localStorage`. Remarketing is not used and not described; Meta is not installed and not mentioned.
- Unverified in the policy: `_ga` / `_ga_MMP1081H72` lifetimes, GA4 data-retention setting, Google's processor/transfer status – check in GA4 Admin and Google's terms.
- Withdrawing consent does not delete cookies already set; the banner text/policy should not promise deletion.
- Google Fonts and the Google Maps embed load without consent; they are covered in policy 5.4.5 – confirm that is the legal position you want.
- If you choose advanced consent mode, or add remarketing or Meta, the policy must be updated first.

## 4. Test sequence (GTM Preview + browser DevTools)

1. First visit, banner shown: `dataLayer` has `consent default` (all denied) before `gtm.js`; no GA request in Network.
2. Click "Csak szükséges": `analytics_storage` stays denied, still no GA request.
3. Reset (clear `ravezeto_cookie_consent_v1`), reload, click "Összes elfogadása": `consent update` granted, exactly **one** `page_view` GA4 request for the current page.
4. Navigate within the site: one `page_view` per route, correct title.
5. Reload with stored consent: update applied once, one `page_view`.
6. `/kapcsolat`: focus a field → one `form_start`; submit with errors → no event; successful submit → one `generate_lead`; submit while the server fails → none.
7. Click phone / e-mail links → `phone_click` / `email_click` without number or address; click a `.btn` link or the *Kapcsolat* link in the header / mobile menu (marked with `data-cta-name`) → `cta_click`.
8. Confirm in GA4 DebugView that no parameter contains personal data.

## 5. Deployment and production checklist

1. Preview the container workspace against a local dev server (section 2A) and publish it only after the test passes.
2. Deploy the code (build, then your usual Cloudflare deploy).
3. GA4 Admin: mark `generate_lead` as a key event. Nothing has to be switched at deploy time: the automatic page-view and form detection is off in the new container only, so the old container keeps measuring the live site until the deploy.
4. Production: repeat the test sequence on `https://ravezeto.hu` in a private window; check GA4 Realtime/DebugView.
5. Search the deployed HTML for the obsolete GA4 ID (must be absent) and for `G-MMP1081H72` (in the loader script, once).
