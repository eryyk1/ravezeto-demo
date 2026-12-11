import ClientFooter from '../../components/client/ClientFooter';
import { Link } from 'react-router-dom';
import { defaultJogiAdatvedelem, defaultJogiImpresszum } from '../../content/jogi/jogiDefaults';
import type { JogiAdatvedelemContent, JogiImpresszumContent } from '../../services/content/types';
import { useJogiTocSpy } from './useJogiTocSpy';
import { cookieNotice, jogiPages } from './jogiContent';
import { openCookieSettings } from '../../utils/cookieSettings';
import { normalizeLegalHtml, normalizeLegalPlainText } from '../../utils/legalHtml';

export type JogiDocumentVariant = 'impresszum' | 'adatvedelem' | 'cookie';

type JogiDocumentBodyProps = {
  variant: JogiDocumentVariant;
  impresszum: JogiImpresszumContent;
  adatvedelem: JogiAdatvedelemContent;
  logoSrc?: string;
};

export default function JogiDocumentBody({
  variant,
  impresszum,
  adatvedelem,
}: JogiDocumentBodyProps) {
  const isAdatvedelem = variant === 'adatvedelem';
  const isCookie = variant === 'cookie';
  useJogiTocSpy(isAdatvedelem);

  const adatLead = normalizeLegalPlainText(
    adatvedelem.heroLead?.trim() || defaultJogiAdatvedelem.heroLead,
  );
  const adatBodyHtml = normalizeLegalHtml(
    adatvedelem.bodyHtml?.trim() || defaultJogiAdatvedelem.bodyHtml,
  );
  const impresszumBodyHtml = normalizeLegalHtml(
    impresszum.bodyHtml?.trim() || defaultJogiImpresszum.bodyHtml,
  );

  const cookiePage = jogiPages.cookie;
  const title = isCookie
    ? cookiePage.title
    : isAdatvedelem
      ? 'Adatkezelési tájékoztató'
      : 'Impresszum';

  return (
    <>
      <section className="hero">
        <div className="wrap">
          <div className="kicker">Dokumentumok</div>
          <h1>{title}</h1>
          {isAdatvedelem && adatLead ? (
            <p className="hlead" dangerouslySetInnerHTML={{ __html: adatLead }} />
          ) : null}
          {isCookie && cookiePage.intro ? <p className="hlead">{cookiePage.intro}</p> : null}
        </div>
      </section>

      <section className="sec">
        <div className="wrap">
          {isAdatvedelem ? (
            <div
              className="lgrid"
              dangerouslySetInnerHTML={{ __html: adatBodyHtml }}
            />
          ) : isCookie ? (
            <div className="legal rev">
              <div className="lsec">
                <h3>{cookieNotice.categoriesTitle}</h3>
                {cookieNotice.categories.map((category) => (
                  <p key={category.name}>
                    <b>{category.name}</b> {category.text}
                  </p>
                ))}
              </div>
              <div className="lsec">
                <h3>{cookieNotice.listTitle}</h3>
                <table className="ltab lcookies">
                  <thead>
                    <tr>
                      {cookieNotice.columns.map((column) => (
                        <th key={column}>{column}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {cookieNotice.cookies.map((cookie) => (
                      <tr key={cookie.name}>
                        <td>
                          <b>{cookie.name}</b>
                          {cookie.note ? <> ({cookie.note})</> : null}
                        </td>
                        <td data-label={cookieNotice.columns[1]}>{cookie.provider}</td>
                        <td data-label={cookieNotice.columns[2]}>{cookie.category}</td>
                        <td data-label={cookieNotice.columns[3]}>{cookie.purpose}</td>
                        <td data-label={cookieNotice.columns[4]}>{cookie.expiry}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p>{cookieNotice.tagManagerNote}</p>
                <p>
                  <b>{cookieNotice.settings.lead}</b> {cookieNotice.settings.before}
                  <button
                    type="button"
                    className="lcookie-btn"
                    onClick={openCookieSettings}
                  >
                    {cookieNotice.settings.button}
                  </button>
                  {cookieNotice.settings.after}
                </p>
                <p>{cookieNotice.contact}</p>
              </div>
              {cookiePage.documents.length > 0 ? (
                <ul className="doc-list">
                  {cookiePage.documents.map((doc) => (
                    <li key={doc.href}>
                      <a href={doc.href} target="_blank" rel="noopener noreferrer">
                        {doc.label}
                      </a>
                      {doc.description ? <> — {doc.description}</> : null}
                    </li>
                  ))}
                </ul>
              ) : null}
              <p>
                <Link to="/jogi/adatvedelem">Teljes adatkezelési tájékoztató →</Link>
              </p>
            </div>
          ) : (
            <div className="legal rev">
              <div dangerouslySetInnerHTML={{ __html: impresszumBodyHtml }} />
            </div>
          )}
        </div>
      </section>

      <ClientFooter />
    </>
  );
}
