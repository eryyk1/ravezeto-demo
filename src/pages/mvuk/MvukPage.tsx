import { Link } from 'react-router-dom';
import ClientFooter from '../../components/client/ClientFooter';
import GoldMark from '../../components/client/GoldMark';
import HeroWatermark from '../../components/client/HeroWatermark';
import ScrollReveal from '../../components/client/ScrollReveal';
import { mvukAbout, mvukGets, mvukHero, mvukMailto, mvukOffer, type TextPart } from './mvukContent';
import './mvuk.css';

function Parts({ parts }: { parts: TextPart[] }) {
  return (
    <>
      {parts.map((part, i) => {
        const inner = part.nowrap ? <span className="mv-nw">{part.text}</span> : part.text;
        return part.bold ? <strong key={i}>{inner}</strong> : <span key={i}>{inner}</span>;
      })}
    </>
  );
}

/** Three small chevrons pointing right — the closing trio of the prototype. */
function ChevRow() {
  return (
    <svg className="mv-chev" viewBox="0 0 60 24" aria-hidden="true">
      <path
        d="M4 4 L14 12 L4 20 M24 4 L34 12 L24 20 M44 4 L54 12 L44 20"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function MvukPage() {
  return (
    <div className="mvuk-page">
      <section className="mv-hero">
        <HeroWatermark />
        <div className="wrap">
          <div className="kicker">{mvukHero.label}</div>
          <h1>
            <span className="mv-q mv-q1">
              {mvukHero.q1Before}
              <GoldMark>{mvukHero.q1Mark}</GoldMark>
              {mvukHero.q1After}
            </span>
            <span className="mv-q mv-q2">{mvukHero.q2}</span>
            <span className="mv-q mv-q3">{mvukHero.q3}</span>
          </h1>
          <div className="mv-hero-foot">
            <p className="mv-lead">{mvukHero.lead}</p>
            <div className="mv-cta-row">
              <a className="btn" href={mvukMailto}>
                {mvukHero.cta}
              </a>
            </div>
          </div>
        </div>
      </section>

      <section className="mv-gets-sec" id="tartalom">
        <div className="wrap mv-split">
          <ScrollReveal className="mv-side">
            <h2>{mvukGets.title}</h2>
            <p className="mv-intro">
              <Parts parts={mvukGets.intro} />
            </p>
          </ScrollReveal>
          <ScrollReveal as="ul" className="mv-gets">
            {mvukGets.items.map((item) => (
              <li key={item.id}>
                <span>
                  <Parts parts={item.parts} />
                </span>
              </li>
            ))}
          </ScrollReveal>
        </div>
      </section>

      <section className="mv-offer" id="ar" aria-labelledby="ar-cim">
        <div className="wrap mv-offer-grid">
          <ScrollReveal className="mv-price">
            <p className="mv-label" id="ar-cim">
              {mvukOffer.label}
            </p>
            <p className="mv-was">
              {mvukOffer.wasPrefix}
              <s>{mvukOffer.was}</s>
            </p>
            <p className="mv-now">
              <span className="mv-pre">{mvukOffer.nowPrefix}</span>
              <b>{mvukOffer.now}</b>
              <span className="mv-per">{mvukOffer.per}</span>
            </p>
            <p className="mv-save">
              <span className="mv-circ">
                {mvukOffer.discount}
                <svg viewBox="0 0 200 64" preserveAspectRatio="none" aria-hidden="true">
                  <path d="M150,9 C108,2 40,4 14,20 C-2,31 8,52 60,58 C110,63 178,56 192,38 C202,24 176,10 120,7" />
                </svg>
              </span>
              {mvukOffer.discountLabel}
            </p>
          </ScrollReveal>
          <ScrollReveal className="mv-cond">
            <ul className="mv-terms">
              {mvukOffer.terms.map((term) => (
                <li key={term}>{term}</li>
              ))}
              <li>
                {mvukOffer.validFromLabel}
                <b>{mvukOffer.validUntil}</b>
              </li>
            </ul>
            <a className="btn" href={mvukMailto}>
              {mvukOffer.cta}
            </a>
            <p className="mv-alt">
              <a href={mvukMailto}>{mvukOffer.email}</a> ·{' '}
              <a href={mvukOffer.phoneHref}>{mvukOffer.phone}</a>
            </p>
          </ScrollReveal>
        </div>
      </section>

      <section className="mv-about-sec">
        <div className="wrap">
          <ScrollReveal className="mv-about">
            <ChevRow />
            <p>{mvukAbout.text}</p>
            <Link to={mvukAbout.to}>{mvukAbout.link}</Link>
          </ScrollReveal>
        </div>
      </section>

      <ClientFooter />
    </div>
  );
}
