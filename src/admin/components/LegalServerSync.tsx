import { useState } from 'react';
import { useAdminUi } from '../context/AdminUiContext';
import { syncLegalFromDeploy, type LegalSyncField } from '../../services/content/cmsApi';
import { contentStore } from '../../services/content/store';

const FIELD_LABELS: Record<string, string> = {
  'jogiAdatvedelem.heroLead': 'Adatkezelés – hero bevezető',
  'jogiAdatvedelem.bodyHtml': 'Adatkezelés – tartalom',
  'jogiImpresszum.bodyHtml': 'Impresszum – tartalom',
};

function describe(fields: LegalSyncField[]): string {
  return fields
    .filter((field) => field.publishedChanged)
    .map((field) => `• ${FIELD_LABELS[field.path] ?? field.path}`)
    .join('\n');
}

/**
 * Updates ONLY the three legal fields in the published CMS state on the server,
 * using the legal text that shipped with the current deployment. Runs a dry run
 * first and asks for confirmation. Other published content and unpublished
 * drafts are not touched.
 */
export default function LegalServerSync() {
  const { pushToast } = useAdminUi();
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    try {
      const preview = await syncLegalFromDeploy(false);
      if (!preview.ok) {
        pushToast('error', preview.message);
        return;
      }
      if (!preview.data.changed) {
        pushToast('success', 'A szerveren publikált jogi szövegek már megegyeznek a telepített verzióval.');
        return;
      }

      const keptDrafts = preview.data.fields.filter((field) => field.draftKept);
      const confirmed = window.confirm(
        'Az alábbi jogi mezők a SZERVEREN PUBLIKÁLT tartalomban azonnal frissülnek a telepített verzió szövegére (a látogatók is ezt látják):\n\n' +
          `${describe(preview.data.fields)}\n\n` +
          'Más publikált tartalom és más piszkozat nem változik.' +
          (keptDrafts.length
            ? '\n\nFigyelem: ahol van még nem publikált saját szerkesztésed a piszkozatban, azt a rendszer érintetlenül hagyja.'
            : '') +
          '\n\nFolytatja?',
      );
      if (!confirmed) return;

      const applied = await syncLegalFromDeploy(true);
      if (!applied.ok) {
        pushToast('error', applied.message);
        return;
      }
      if (applied.data.legal) {
        contentStore.applyLegalFromServer(applied.data.legal);
      }
      pushToast('success', 'A jogi szövegek frissültek a szerveren. Ellenőrizd az éles oldalakat.');
    } catch {
      pushToast('error', 'A jogi szövegek frissítése sikertelen.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <p>
      <button type="button" className="admin-btn" onClick={run} disabled={busy}>
        {busy ? 'Frissítés…' : 'Jogi szövegek frissítése a szerveren (csak a 3 jogi mező)'}
      </button>
    </p>
  );
}
