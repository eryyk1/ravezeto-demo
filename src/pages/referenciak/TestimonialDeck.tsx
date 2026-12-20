import { useCallback, useEffect, useRef, useState } from 'react';
import { useReducedMotion } from '../../hooks/useReducedMotion';

type Testimonial = {
  id: string;
  logo: string;
  who: string;
  quotes: readonly string[];
  listItems?: readonly string[];
};

type TestimonialDeckProps = {
  items: readonly Testimonial[];
};

const ROTATE_MS = 15000;

export default function TestimonialDeck({ items }: TestimonialDeckProps) {
  const reduced = useReducedMotion();
  const [activeIndex, setActiveIndex] = useState(0);
  const [transitioning, setTransitioning] = useState(false);
  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const showIndex = useCallback(
    (index: number) => {
      if (index === activeIndex) return;

      if (reduced) {
        setActiveIndex(index);
        return;
      }

      setTransitioning(true);
      window.setTimeout(() => {
        setActiveIndex(index);
        setTransitioning(false);
      }, 280);
    },
    [activeIndex, reduced],
  );

  const restartTimer = useCallback(() => {
    clearTimer();
    if (reduced || items.length < 2) return;

    timerRef.current = window.setInterval(() => {
      setActiveIndex((current) => {
        const next = (current + 1) % items.length;
        if (!reduced) {
          setTransitioning(true);
          window.setTimeout(() => setTransitioning(false), 280);
        }
        return next;
      });
    }, ROTATE_MS);
  }, [clearTimer, items.length, reduced]);

  useEffect(() => {
    restartTimer();
    return clearTimer;
  }, [clearTimer, restartTimer]);

  const pause = () => clearTimer();
  const resume = () => restartTimer();

  if (items.length === 0) return null;

  return (
    <>
      <div className="tst rev" onMouseEnter={pause} onMouseLeave={resume}>
        <div className="tst-card">
          <div className={`tst-inner${transitioning ? ' out' : ''}`}>
            {items.map((item, index) => (
              <div key={item.id} className={`tst-item${index === activeIndex ? ' on' : ''}`}>
                <blockquote className="tst-quote">
                  {item.quotes.map((quote) => (
                    <p key={quote.slice(0, 48)}>{quote}</p>
                  ))}
                  {item.listItems && item.listItems.length > 0 && (
                    <ul>
                      {item.listItems.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  )}
                </blockquote>
                <div className="tst-who">{item.who}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div
        className="tst-logos rev"
        role="tablist"
        aria-label="Ügyfél-vélemények választása"
        onMouseEnter={pause}
        onMouseLeave={resume}
      >
        {items.map((item, index) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            className={`tst-logo${index === activeIndex ? ' on' : ''}`}
            aria-selected={index === activeIndex}
            onClick={() => {
              showIndex(index);
              restartTimer();
            }}
          >
            {item.logo}
          </button>
        ))}
      </div>
    </>
  );
}
