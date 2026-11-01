import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { trackEvent } from '../../utils/tracking';

/**
 * Pushes SPA page views and delegated link/CTA click events to the dataLayer.
 *
 * - `page_view` fires once per route (path + query) including the first load.
 *   The page view is deferred one tick so the page components have already
 *   set document.title, and so React StrictMode's double effect run cannot
 *   produce a duplicate.
 * - Click tracking uses a single delegated listener, bound once.
 * - No phone numbers, e-mail addresses or visitor-entered text are ever sent;
 *   only the link type (tel / mailto) and the static CTA label.
 */

function closestElement(target: EventTarget | null, selector: string): HTMLElement | null {
  return target instanceof Element ? (target.closest(selector) as HTMLElement | null) : null;
}

function internalPath(href: string): string | undefined {
  try {
    const url = new URL(href, window.location.origin);
    return url.origin === window.location.origin ? url.pathname : undefined;
  } catch {
    return undefined;
  }
}

export default function TrackingManager() {
  const { pathname, search } = useLocation();

  useEffect(() => {
    const timer = window.setTimeout(() => {
      trackEvent('page_view', {
        page_location: window.location.href,
        page_path: pathname,
        page_title: document.title,
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [pathname, search]);

  useEffect(() => {
    function onClick(event: MouseEvent) {
      const anchor = closestElement(event.target, 'a[href]') as HTMLAnchorElement | null;
      if (anchor) {
        const href = anchor.getAttribute('href') ?? '';
        const base = {
          page_location: window.location.href,
          page_path: window.location.pathname,
          page_title: document.title,
        };
        if (/^tel:/i.test(href)) {
          trackEvent('phone_click', { ...base, link_type: 'tel' });
          return;
        }
        if (/^mailto:/i.test(href)) {
          trackEvent('email_click', { ...base, link_type: 'mailto' });
          return;
        }
      }

      const cta = closestElement(event.target, '[data-cta-name], a.btn, button.btn');
      if (!cta) return;
      if (cta instanceof HTMLButtonElement && cta.type === 'submit') return; // form conversions are tracked after confirmed success
      const name = cta.getAttribute('data-cta-name') || (cta.textContent ?? '');
      const destination =
        cta instanceof HTMLAnchorElement ? internalPath(cta.getAttribute('href') ?? '') : undefined;
      trackEvent('cta_click', {
        cta_name: name,
        cta_destination: destination,
        page_location: window.location.href,
        page_path: window.location.pathname,
        page_title: document.title,
      });
    }

    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);

  return null;
}
