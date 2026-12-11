/**
 * Lets any page open the cookie settings of the consent banner
 * (CookieConsent in components/client/ClientLayout.tsx listens for the event).
 */
export const OPEN_COOKIE_SETTINGS_EVENT = 'rv:open-cookie-settings';

export function openCookieSettings(): void {
  window.dispatchEvent(new Event(OPEN_COOKIE_SETTINGS_EVENT));
}
