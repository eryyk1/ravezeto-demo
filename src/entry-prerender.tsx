// Build-time only (vite build --ssr): renders public pages to HTML for crawlers
// that do not run JavaScript. Never imported by the browser app.
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import App from './App';
import { contentStore } from './services/content/store';

export function renderPage(pathname: string): { html: string } {
  return {
    html: renderToString(
      <StaticRouter location={pathname}>
        <App />
      </StaticRouter>,
    ),
  };
}

/** Titles of the trainings the Felnőttképzés page lists (active groups, default content). */
export function getActiveTrainingTitles(): string[] {
  return contentStore
    .getFelnottkepzesProgrammes()
    .flatMap((group) => group.items.map((item) => item.title));
}
