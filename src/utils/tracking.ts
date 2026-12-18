/**
 * dataLayer event helper for Google Tag Manager.
 *
 * - Only pushes plain events; it never loads a third-party script and never
 *   touches consent. Consent Mode v2 (index.html + CookieConsent) decides what
 *   tags in GTM may do with these events.
 * - Parameters are whitelisted and scrubbed so personal data (names, e-mail
 *   addresses, phone numbers, message text) cannot reach GA4 or ad platforms.
 */

export type TrackingEventName =
  | 'page_view'
  | 'form_start'
  | 'generate_lead'
  | 'phone_click'
  | 'email_click'
  | 'cta_click';

const ALLOWED_PARAMS = new Set([
  'page_location',
  'page_path',
  'page_title',
  'form_id',
  'form_name',
  'cta_name',
  'cta_destination',
  'link_type',
  'event_id',
]);

const MAX_VALUE_LENGTH = 100;
const EVENT_ID_FORMAT =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|ev-[0-9a-z]+-[0-9a-z]+)$/;
const EMAIL_LIKE = /[^\s@]+@[^\s@]+/;
const PHONE_LIKE = /(?:\+?\d[\s\-/().]*){7,}/;

type DataLayerWindow = { dataLayer?: unknown[] };

function scrubValue(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().slice(0, MAX_VALUE_LENGTH);
  if (!trimmed) return null;
  if (EMAIL_LIKE.test(trimmed) || PHONE_LIKE.test(trimmed)) return null;
  return trimmed;
}

export function createEventId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    /* fall through */
  }
  return `ev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function trackEvent(
  event: TrackingEventName,
  params: Record<string, string | undefined> = {},
): void {
  if (typeof window === 'undefined') return;

  const payload: Record<string, string> = {};
  for (const [key, raw] of Object.entries(params)) {
    if (!ALLOWED_PARAMS.has(key)) continue;
    // event_id is a random identifier made by createEventId(). Random UUIDs can
    // contain long digit runs that the phone-number filter would wrongly strip,
    // so it is validated against the exact generated formats instead.
    if (key === 'event_id') {
      if (typeof raw === 'string' && EVENT_ID_FORMAT.test(raw)) payload[key] = raw;
      continue;
    }
    const value = scrubValue(raw);
    // page_location may legitimately be longer than the generic limit.
    if (key === 'page_location' && typeof raw === 'string') {
      payload[key] = raw.slice(0, 500);
    } else if (value) {
      payload[key] = value;
    }
  }

  // GTM keeps a dataLayer value until it is overwritten, and this SPA never
  // reloads the page, so the parameters of an earlier event would be attached
  // to every later one. Clear whatever this event does not set.
  const cleared: Record<string, undefined> = {};
  for (const key of ALLOWED_PARAMS) {
    if (!(key in payload)) cleared[key] = undefined;
  }

  const w = window as unknown as DataLayerWindow;
  w.dataLayer = w.dataLayer || [];
  w.dataLayer.push({ event, ...cleared, ...payload });
}
