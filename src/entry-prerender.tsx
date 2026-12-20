// Build-time only (vite build --ssr): renders public pages to HTML for crawlers
// that do not run JavaScript. Never imported by the browser app.
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import App from './App';
import { resolveStructuredData, type StructuredDataContext } from './seo/structuredData';
import { contentStore } from './services/content/store';
import { toTestimonials } from './services/content/testimonials';

export { resolveStructuredData };

/** Same content, from the same store getters, as StructuredDataManager reads in the browser. */
export function structuredDataContext(): Required<StructuredDataContext> {
  return {
    team: contentStore.getActiveTeam(),
    trainingCategories: contentStore.getFelnottkepzesCategories(),
    trainingProgrammes: contentStore.getFelnottkepzesProgrammes(),
    testimonials: toTestimonials(contentStore.getActiveReferences()),
  };
}

export function renderPage(pathname: string): { html: string; structuredData: object } {
  return {
    html: renderToString(
      <StaticRouter location={pathname}>
        <App />
      </StaticRouter>,
    ),
    structuredData: resolveStructuredData(pathname, structuredDataContext()),
  };
}

/** What the pages list, for the verifier: active training titles, testimonials, active team names. */
export function getRenderedContent(): {
  trainingTitles: string[];
  testimonials: { who: string; quotes: string[] }[];
  teamNames: string[];
} {
  const { trainingProgrammes, testimonials, team } = structuredDataContext();
  return {
    trainingTitles: trainingProgrammes.flatMap((group) => group.items.map((item) => item.title)),
    testimonials: testimonials.map(({ who, quotes }) => ({ who, quotes })),
    teamNames: team.map((member) => member.name),
  };
}
