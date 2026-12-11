import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Outlet } from 'react-router-dom';
import PageMetaManager from '../seo/PageMetaManager';
import StructuredDataManager from '../seo/StructuredDataManager';
import { useClientEffects } from '../../hooks/useClientEffects';
import { useScrollReveal } from '../../hooks/useScrollReveal';
import ClientHeader from './ClientHeader';
import TrackingManager from '../tracking/TrackingManager';
import { OPEN_COOKIE_SETTINGS_EVENT } from '../../utils/cookieSettings';
import { trackEvent } from '../../utils/tracking';

function ClientSvgFilters() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      <defs>
        <filter id="skrough">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.035 0.045"
            numOctaves={2}
            seed={7}
            result="n"
          />
          <feDisplacementMap in="SourceGraphic" in2="n" scale={3.5} />
        </filter>
        <filter id="skrough2">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.02 0.06"
            numOctaves={2}
            seed={12}
            result="n"
          />
          <feDisplacementMap in="SourceGraphic" in2="n" scale={3} />
        </filter>
      </defs>
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Cookie consent (Google Consent Mode v2 + Google Tag Manager)        */
/* ------------------------------------------------------------------ */

const CONSENT_STORAGE_KEY = 'ravezeto_cookie_consent_v1';

// The key keeps its v1 name; the stored `version` field tells the formats apart.
// index.html reads the same key before GTM loads, so keep the two in step.
type StoredConsent = {
  version: 2;
  analytics: boolean;
  marketing: boolean;
  updatedAt: string;
};

type ConsentChoice = {
  analytics: boolean;
  marketing: boolean;
  /** Stored before the marketing category existed (version 1): ask again. */
  outdated: boolean;
};

type ConsentWindow = {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
};

function readStoredConsent(): ConsentChoice | null {
  try {
    const raw = window.localStorage.getItem(CONSENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { version?: unknown; analytics?: unknown; marketing?: unknown } | null;
    if (!parsed || typeof parsed.analytics !== 'boolean') return null;
    if (parsed.version === 2 && typeof parsed.marketing === 'boolean') {
      return { analytics: parsed.analytics, marketing: parsed.marketing, outdated: false };
    }
    if (parsed.version === 1) {
      return { analytics: parsed.analytics, marketing: false, outdated: true };
    }
  } catch {
    /* storage unavailable or corrupt value: treat as no stored choice */
  }
  return null;
}

function writeStoredConsent(analytics: boolean, marketing: boolean): void {
  try {
    const value: StoredConsent = {
      version: 2,
      analytics,
      marketing,
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(value));
  } catch {
    /* storage unavailable: the choice applies to this page view only */
  }
}

/**
 * Sends a consent update to Google tags through the dataLayer.
 *
 * index.html defines a global gtag() that pushes its `arguments` object to
 * window.dataLayer. We use it if present, otherwise we push the same
 * `arguments`-style command ourselves (GTM only treats Arguments objects,
 * not plain arrays, as gtag commands).
 */
function pushConsentUpdate(analyticsGranted: boolean, marketingGranted: boolean): void {
  const w = window as unknown as ConsentWindow;
  w.dataLayer = w.dataLayer || [];

  const ads = marketingGranted ? 'granted' : 'denied';
  const consentState = {
    analytics_storage: analyticsGranted ? 'granted' : 'denied',
    // Marketing = Google Ads conversion measurement only. No remarketing, so
    // ad_personalization is never granted (same in index.html).
    ad_storage: ads,
    ad_user_data: ads,
    ad_personalization: 'denied',
  };

  if (typeof w.gtag === 'function') {
    w.gtag('consent', 'update', consentState);
  } else {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const push = function (..._args: unknown[]) {
      // eslint-disable-next-line prefer-rest-params
      (w.dataLayer as unknown[]).push(arguments);
    };
    push('consent', 'update', consentState);
  }

  // Plain event so GTM triggers can react to the choice if needed.
  w.dataLayer.push({
    event: 'cookie_consent_update',
    cookie_consent: { analytics: analyticsGranted, marketing: marketingGranted },
  });
}

const COOKIE_BANNER_CSS = `
.rv-cc-banner {
  position: fixed;
  left: 16px;
  right: 16px;
  bottom: 16px;
  z-index: 2147483000;
  max-width: 720px;
  margin: 0 auto;
  padding: 20px 22px;
  background: #ffffff;
  color: #1c2a33;
  border: 1px solid rgba(28, 42, 51, 0.14);
  border-radius: 14px;
  box-shadow: 0 12px 40px rgba(16, 28, 36, 0.22);
  font-family: 'Mulish', system-ui, -apple-system, 'Segoe UI', sans-serif;
  font-size: 15px;
  line-height: 1.55;
  max-height: calc(100vh - 32px);
  overflow-y: auto;
}
.rv-cc-banner:focus { outline: none; }
.rv-cc-title {
  margin: 0 0 6px;
  font-family: 'Urbanist', system-ui, sans-serif;
  font-size: 18px;
  font-weight: 700;
  line-height: 1.3;
  color: inherit;
}
.rv-cc-text { margin: 0 0 14px; }
.rv-cc-text a { color: inherit; text-decoration: underline; }
.rv-cc-actions { display: flex; flex-wrap: wrap; gap: 10px; }
.rv-cc-btn {
  flex: 1 1 150px;
  min-height: 44px;
  padding: 10px 16px;
  border-radius: 10px;
  border: 2px solid #1c2a33;
  background: transparent;
  color: #1c2a33;
  font-family: 'Urbanist', system-ui, sans-serif;
  font-size: 15px;
  font-weight: 700;
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease;
}
.rv-cc-btn:hover { background: rgba(28, 42, 51, 0.08); }
.rv-cc-btn--primary { background: #1c2a33; color: #ffffff; }
.rv-cc-btn--primary:hover { background: #2c4150; }
.rv-cc-btn:focus-visible,
.rv-cc-reopen:focus-visible,
.rv-cc-option input:focus-visible {
  outline: 3px solid #2f7bd9;
  outline-offset: 2px;
}
.rv-cc-option {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px 14px;
  margin: 0 0 10px;
  border: 1px solid rgba(28, 42, 51, 0.14);
  border-radius: 10px;
  cursor: pointer;
}
.rv-cc-option--locked { cursor: default; background: rgba(28, 42, 51, 0.04); }
.rv-cc-option input {
  flex: 0 0 auto;
  width: 20px;
  height: 20px;
  margin: 2px 0 0;
  accent-color: #1c2a33;
}
.rv-cc-option strong { display: block; font-family: 'Urbanist', system-ui, sans-serif; font-size: 16px; }
.rv-cc-option span { display: block; font-size: 14px; color: #44545f; }
.rv-cc-reopen {
  position: fixed;
  left: 16px;
  bottom: 16px;
  z-index: 2147482000;
  min-height: 36px;
  padding: 6px 14px;
  border-radius: 999px;
  border: 1px solid rgba(28, 42, 51, 0.25);
  background: #ffffff;
  color: #1c2a33;
  font-family: 'Mulish', system-ui, sans-serif;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: 0 2px 10px rgba(16, 28, 36, 0.15);
}
.rv-cc-reopen:hover { background: #f1f4f6; }
@media (max-width: 520px) {
  .rv-cc-banner { left: 8px; right: 8px; bottom: 8px; padding: 16px; }
  .rv-cc-btn { flex: 1 1 100%; }
  .rv-cc-reopen { left: 8px; bottom: 8px; }
}
@media (prefers-reduced-motion: reduce) {
  .rv-cc-btn { transition: none; }
}
`;

function CookieConsent() {
  // `ready` stays false until the stored choice has been read on the client.
  const [ready, setReady] = useState(false);
  const [hasChoice, setHasChoice] = useState(false);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'main' | 'preferences'>('main');
  const [analyticsDraft, setAnalyticsDraft] = useState(false);
  const [marketingDraft, setMarketingDraft] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const shouldFocusRef = useRef(false);
  const initialisedRef = useRef(false);

  // On first load: apply a previously stored choice, otherwise show the banner.
  // Nothing is ever granted without an explicit user action.
  useEffect(() => {
    // Guard against the stored choice being pushed twice (React StrictMode
    // re-runs effects in development).
    if (initialisedRef.current) {
      setReady(true);
      return;
    }
    initialisedRef.current = true;
    const stored = readStoredConsent();
    if (stored) {
      setHasChoice(true);
      setAnalyticsDraft(stored.analytics);
      setMarketingDraft(stored.marketing);
      pushConsentUpdate(stored.analytics, stored.marketing);
      // A choice made before the marketing category existed: ask once more.
      if (stored.outdated) setOpen(true);
    } else {
      setOpen(true);
    }
    setReady(true);
  }, []);

  // Move focus into the dialog when it was opened by the user (not on first visit).
  useEffect(() => {
    if (open && shouldFocusRef.current) {
      shouldFocusRef.current = false;
      dialogRef.current?.focus();
    }
  }, [open, view]);

  const save = useCallback((analytics: boolean, marketing: boolean) => {
    const previouslyGranted = readStoredConsent()?.analytics === true;
    writeStoredConsent(analytics, marketing);
    pushConsentUpdate(analytics, marketing);
    // The page view fired while analytics consent was still denied was blocked
    // by the consent-gated GA4 tags. Re-send it once, only when consent flips
    // from not-granted to granted, so the page the visitor is on is counted
    // exactly once.
    if (analytics && !previouslyGranted) {
      trackEvent('page_view', {
        page_location: window.location.href,
        page_path: window.location.pathname,
        page_title: document.title,
      });
    }
    setAnalyticsDraft(analytics);
    setMarketingDraft(marketing);
    setHasChoice(true);
    setOpen(false);
    setView('main');
  }, []);

  const reopen = useCallback(() => {
    const stored = readStoredConsent();
    setAnalyticsDraft(stored ? stored.analytics : false);
    setMarketingDraft(stored ? stored.marketing : false);
    shouldFocusRef.current = true;
    setView('preferences');
    setOpen(true);
  }, []);

  // The cookie notice page (/jogi/cookie) has its own "Cookie-beállítások" button.
  useEffect(() => {
    window.addEventListener(OPEN_COOKIE_SETTINGS_EVENT, reopen);
    return () => window.removeEventListener(OPEN_COOKIE_SETTINGS_EVENT, reopen);
  }, [reopen]);

  const openPreferences = useCallback(() => {
    shouldFocusRef.current = true;
    setView('preferences');
  }, []);

  // Escape closes the dialog only if a choice already exists.
  // Dismissing never grants consent and never records a choice.
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && hasChoice) {
      setOpen(false);
      setView('main');
    }
  };

  if (!ready) return null;

  return (
    <>
      <style>{COOKIE_BANNER_CSS}</style>

      {open ? (
        <div
          ref={dialogRef}
          className="rv-cc-banner"
          role="dialog"
          aria-modal="false"
          aria-labelledby="rv-cc-title"
          aria-describedby="rv-cc-desc"
          tabIndex={-1}
          onKeyDown={onKeyDown}
        >
          {view === 'main' ? (
            <>
              <h2 id="rv-cc-title" className="rv-cc-title">
                Sütiket használunk
              </h2>
              <p id="rv-cc-desc" className="rv-cc-text">
                Weboldalunk a működéshez szükséges sütiket mindig használja. Az elemző
                (analitikai) és a marketing sütiket csak az Ön hozzájárulásával
                engedélyezzük: az elemzők segítenek megérteni, hogyan használják az oldalt,
                a marketing sütik pedig hirdetéseink eredményességét mérik. Döntését
                bármikor módosíthatja.
              </p>
              <div className="rv-cc-actions">
                <button
                  type="button"
                  className="rv-cc-btn rv-cc-btn--primary"
                  onClick={() => save(true, true)}
                >
                  Összes elfogadása
                </button>
                <button type="button" className="rv-cc-btn" onClick={() => save(false, false)}>
                  Csak szükséges
                </button>
                <button type="button" className="rv-cc-btn" onClick={openPreferences}>
                  Beállítások
                </button>
              </div>
            </>
          ) : (
            <>
              <h2 id="rv-cc-title" className="rv-cc-title">
                Cookie-beállítások
              </h2>
              <p id="rv-cc-desc" className="rv-cc-text">
                Itt eldöntheti, mely sütik használatát engedélyezi.
              </p>

              <label className="rv-cc-option rv-cc-option--locked">
                <input type="checkbox" checked disabled readOnly />
                <div>
                  <strong>Szükséges sütik</strong>
                  <span>
                    Az oldal alapvető működéséhez kellenek, ezért mindig engedélyezettek.
                  </span>
                </div>
              </label>

              <label className="rv-cc-option">
                <input
                  type="checkbox"
                  checked={analyticsDraft}
                  onChange={(event) => setAnalyticsDraft(event.target.checked)}
                />
                <div>
                  <strong>Elemző sütik</strong>
                  <span>
                    Anonim statisztikákat gyűjtenek arról, hogyan használják az oldalt
                    (Google Analytics).
                  </span>
                </div>
              </label>

              <label className="rv-cc-option">
                <input
                  type="checkbox"
                  checked={marketingDraft}
                  onChange={(event) => setMarketingDraft(event.target.checked)}
                />
                <div>
                  <strong>Marketing sütik</strong>
                  <span>
                    Hirdetéseink eredményességét mérik, például hogy egy hirdetés után
                    érkezett-e kapcsolatfelvétel (Google Ads).
                  </span>
                </div>
              </label>

              <div className="rv-cc-actions">
                <button
                  type="button"
                  className="rv-cc-btn rv-cc-btn--primary"
                  onClick={() => save(analyticsDraft, marketingDraft)}
                >
                  Beállítások mentése
                </button>
                <button type="button" className="rv-cc-btn" onClick={() => save(true, true)}>
                  Összes elfogadása
                </button>
                <button type="button" className="rv-cc-btn" onClick={() => save(false, false)}>
                  Csak szükséges
                </button>
              </div>
            </>
          )}
        </div>
      ) : (
        <button type="button" className="rv-cc-reopen" onClick={reopen}>
          Cookie-beállítások
        </button>
      )}
    </>
  );
}

export default function ClientLayout() {
  useScrollReveal();
  useClientEffects();

  return (
    <>
      <PageMetaManager />
      <StructuredDataManager />
      <ClientSvgFilters />
      <a href="#root-content" className="skip-link">
        Ugrás a tartalomhoz
      </a>
      <ClientHeader />
      <main id="root-content">
        <Outlet />
      </main>
      <CookieConsent />
      <TrackingManager />
    </>
  );
}
