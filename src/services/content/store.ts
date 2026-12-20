import {
  fetchAdminCmsState,
  fetchPublishedSnapshot,
  publishCmsState,
  saveAdminCmsState,
  type LegalFields,
} from './cmsApi';
import { CONTENT_DEFAULTS_REVISION } from './constants';
import { createDefaultContent } from './defaults';
import { normalizeLegalHtml } from '../../utils/legalHtml';
import type {
  ActivityEntry,
  CmsState,
  CompanySettings,
  ContentVersion,
  FelnottkepzesCategory,
  FelnottkepzesPageContent,
  FelnottkepzesProgrammeGroup,
  HomeHeroContent,
  KapcsolatPageContent,
  Partner,
  PalyazatokSettings,
  Reference,
  ReferenciakPageContent,
  RolunkContent,
  ServiceItem,
  SiteContent,
  TanacsadasPageContent,
  TeamMember,
} from './types';

const STORAGE_KEY_V5 = 'ravezeto_cms_v5';
const STORAGE_KEY_V4 = 'ravezeto_cms_v4';
const STORAGE_KEY_V3 = 'ravezeto_cms_v3';
const STORAGE_KEY_V2 = 'ravezeto_cms_v2';
const STORAGE_KEY_V1 = 'ravezeto_cms_v1';
const CMS_STORAGE_VERSION = 5 as const;
const MAX_VERSIONS = 40;
const MAX_ACTIVITY = 80;
const APP_BUILD_ID = typeof __APP_BUILD_ID__ !== 'undefined' ? __APP_BUILD_ID__ : 'dev';

type CmsSnapshotFile = {
  buildRef?: string;
  defaultsRevision?: number;
  published?: Partial<SiteContent>;
};

type Listener = () => void;

function cloneContent(content: SiteContent): SiteContent {
  return structuredClone(content);
}

function nowIso(): string {
  return new Date().toISOString();
}

function formatVersionLabel(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function normalizePalyazatok(
  stored: Partial<PalyazatokSettings> & Record<string, unknown> | undefined,
  defaults: PalyazatokSettings,
): PalyazatokSettings {
  if (!stored) return defaults;

  const steps =
    Array.isArray(stored.steps) && stored.steps.length >= 3
      ? ([stored.steps[0], stored.steps[1], stored.steps[2]] as [string, string, string])
      : defaults.steps;

  const partners =
    Array.isArray(stored.partners) && stored.partners.length > 0
      ? stored.partners.map((logo) => ({
          src: String(logo.src ?? ''),
          alt: String(logo.alt ?? ''),
        }))
      : defaults.partners;

  let deadlineMessage = defaults.deadlineMessage;
  if (typeof stored.deadlineMessage === 'string' && stored.deadlineMessage.trim()) {
    deadlineMessage = stored.deadlineMessage;
  } else if (typeof stored.deadlineDate === 'string' && stored.deadlineDate.trim()) {
    deadlineMessage = `Benyújtás: ${stored.deadlineDate}`;
  }

  return {
    ...defaults,
    ...stored,
    deadlineMessage,
    partners,
    steps,
    partnersLabel:
      typeof stored.partnersLabel === 'string' ? stored.partnersLabel : defaults.partnersLabel,
    partnersLinkLabel:
      typeof stored.partnersLinkLabel === 'string'
        ? stored.partnersLinkLabel
        : defaults.partnersLinkLabel,
    partnersLink:
      typeof stored.partnersLink === 'string' ? stored.partnersLink : defaults.partnersLink,
  };
}

function normalizeTanacsadas(
  stored: Partial<TanacsadasPageContent> | undefined,
  defaults: TanacsadasPageContent,
): TanacsadasPageContent {
  if (!stored) return defaults;

  const rawCoaching = stored.coaching as Record<string, unknown> | undefined;
  let coaching = defaults.coaching;
  if (rawCoaching && typeof rawCoaching.lead === 'string' && rawCoaching.lead.trim()) {
    coaching = {
      lead: rawCoaching.lead,
      photoLabel: String(rawCoaching.photoLabel ?? defaults.coaching.photoLabel),
      photo: typeof rawCoaching.photo === 'string' ? rawCoaching.photo : defaults.coaching.photo,
    };
  } else if (rawCoaching && ('leadStrong' in rawCoaching || 'cards' in rawCoaching)) {
    coaching = defaults.coaching;
  }

  const valtozasmenedzsment = {
    ...defaults.valtozasmenedzsment,
    ...(stored.valtozasmenedzsment ?? {}),
  };
  if (!stored.valtozasmenedzsment?.lead?.trim()) {
    valtozasmenedzsment.lead = defaults.valtozasmenedzsment.lead;
  }

  return {
    ...defaults,
    ...stored,
    hero: { ...defaults.hero, ...stored.hero },
    quote: { ...defaults.quote, ...stored.quote },
    motto: typeof stored.motto === 'string' ? stored.motto : defaults.motto,
    szervezetfejlesztes: {
      punch: stored.szervezetfejlesztes?.punch ?? defaults.szervezetfejlesztes.punch,
      bands:
        Array.isArray(stored.szervezetfejlesztes?.bands) &&
        stored.szervezetfejlesztes.bands.length >= defaults.szervezetfejlesztes.bands.length
          ? stored.szervezetfejlesztes.bands.map((band, index) => ({
              ...defaults.szervezetfejlesztes.bands[index],
              ...band,
              paragraphs:
                band.paragraphs?.length > 0
                  ? band.paragraphs
                  : (defaults.szervezetfejlesztes.bands[index]?.paragraphs ?? []),
            }))
          : defaults.szervezetfejlesztes.bands,
    },
    valtozasmenedzsment,
    coaching,
    close: { ...defaults.close, ...stored.close },
  };
}

const LEGACY_FELNOTTKEPZES_INTRO_MARKERS = [
  'A szervezeti teljesítmény növelése optimálisan',
  'Cégünk felnőttképzési engedéllyel rendelkező intézmény',
] as const;

function felnottkepzesIntroParagraphs(
  stored: string[] | undefined,
  defaults: FelnottkepzesPageContent,
): string[] {
  const paragraphs = stored?.filter((p) => typeof p === 'string' && p.trim()) ?? [];
  if (!paragraphs.length) return [...defaults.credentials.paragraphs];
  const legacy = paragraphs.some((p) =>
    LEGACY_FELNOTTKEPZES_INTRO_MARKERS.some((marker) => p.includes(marker)),
  );
  if (legacy) return [...defaults.credentials.paragraphs];
  return paragraphs;
}

function normalizeFelnottkepzes(
  stored: Partial<FelnottkepzesPageContent> | undefined,
  defaults: FelnottkepzesPageContent,
): FelnottkepzesPageContent {
  if (!stored) return { ...defaults };

  return {
    ...defaults,
    ...stored,
    hero: { ...defaults.hero, ...stored.hero },
    keyMessage: { ...defaults.keyMessage, ...stored.keyMessage },
    credentials: {
      paragraphs: felnottkepzesIntroParagraphs(stored.credentials?.paragraphs, defaults),
    },
    methodTags: stored.methodTags?.length ? stored.methodTags : defaults.methodTags,
    registration:
      typeof stored.registration === 'string' && stored.registration.trim()
        ? stored.registration
        : defaults.registration,
    license:
      typeof stored.license === 'string' && stored.license.trim()
        ? stored.license
        : defaults.license,
    motto: typeof stored.motto === 'string' && stored.motto.trim() ? stored.motto : defaults.motto,
    processLead:
      typeof stored.processLead === 'string' && stored.processLead.trim()
        ? stored.processLead
        : defaults.processLead,
    close: { ...defaults.close, ...stored.close },
  };
}

function normalizeFelnottkepzesProgrammes(
  stored: FelnottkepzesProgrammeGroup[] | undefined,
  defaults: FelnottkepzesProgrammeGroup[],
): FelnottkepzesProgrammeGroup[] {
  const storedById = new Map((stored ?? []).map((group) => [group.id, group]));
  return defaults.map((def) => {
    const patch = storedById.get(def.id);
    if (!patch) return { ...def };
    return {
      ...def,
      order: patch.order,
      active: patch.active,
    };
  });
}

function normalizeReferences(
  stored: Reference[] | undefined,
  defaults: Reference[],
): Reference[] {
  const cleaned = (stored ?? []).filter(
    (ref) => !(ref.who.includes('Arany Mónika') && ref.id !== 'kormanyhivatal'),
  );
  const storedById = new Map(cleaned.map((ref) => [ref.id, ref]));

  const merged = defaults.map((def) => {
    const patch = storedById.get(def.id);
    if (!patch) return { ...def };
    return {
      ...def,
      order: patch.order,
      active: patch.active,
    };
  });

  const defaultIds = new Set(defaults.map((item) => item.id));
  const extras = cleaned.filter((ref) => !defaultIds.has(ref.id));
  return [...merged, ...extras].sort((a, b) => a.order - b.order);
}

function normalizeTeam(
  stored: TeamMember[] | undefined,
  defaults: TeamMember[],
): TeamMember[] {
  const storedBySlug = new Map((stored ?? []).map((member) => [member.slug, member]));
  return defaults.map((def) => {
    const patch = storedBySlug.get(def.slug);
    if (!patch) return { ...def };

    let linkedInUrl: string | undefined;
    if (patch.linkedInUrl !== undefined) {
      const trimmed = patch.linkedInUrl.trim();
      linkedInUrl = trimmed || undefined;
    } else {
      linkedInUrl = def.linkedInUrl;
    }

    return {
      ...def,
      order: patch.order,
      active: patch.active,
      linkedInUrl,
      portrait: patch.portrait?.trim() ? patch.portrait : def.portrait,
    };
  });
}

function mergeSiteContent(parsed: Partial<SiteContent>, defaults: SiteContent): SiteContent {
  return {
    ...defaults,
    ...parsed,
    company: { ...defaults.company, ...parsed.company },
    homeHero: { ...defaults.homeHero, ...parsed.homeHero },
    homeQuote: { ...defaults.homeQuote, ...parsed.homeQuote },
    homeReasons: parsed.homeReasons?.items?.length
      ? {
          title: parsed.homeReasons.title ?? defaults.homeReasons.title,
          intro: parsed.homeReasons.intro ?? defaults.homeReasons.intro,
          items: parsed.homeReasons.items,
        }
      : defaults.homeReasons,
    homeServicesIntro: { ...defaults.homeServicesIntro, ...parsed.homeServicesIntro },
    homeServices: parsed.homeServices?.length ? parsed.homeServices : defaults.homeServices,
    homeStats: parsed.homeStats?.items?.length
      ? {
          ...defaults.homeStats,
          ...parsed.homeStats,
          items: parsed.homeStats.items,
        }
      : defaults.homeStats,
    homeContactClose: { ...defaults.homeContactClose, ...parsed.homeContactClose },
    referenciakPage: parsed.referenciakPage
      ? {
          hero: { ...defaults.referenciakPage.hero, ...parsed.referenciakPage.hero },
          stats: parsed.referenciakPage.stats?.length
            ? parsed.referenciakPage.stats
            : defaults.referenciakPage.stats,
          cta: { ...defaults.referenciakPage.cta, ...parsed.referenciakPage.cta },
        }
      : defaults.referenciakPage,
    tanacsadas: normalizeTanacsadas(parsed.tanacsadas, defaults.tanacsadas),
    team: normalizeTeam(parsed.team, defaults.team),
    partners: parsed.partners?.length ? parsed.partners : defaults.partners,
    references: normalizeReferences(parsed.references, defaults.references),
    palyazatok: normalizePalyazatok(parsed.palyazatok, defaults.palyazatok),
    jogiImpresszum: {
      bodyHtml: normalizeLegalHtml(
        typeof parsed.jogiImpresszum?.bodyHtml === 'string' &&
          parsed.jogiImpresszum.bodyHtml.trim()
          ? parsed.jogiImpresszum.bodyHtml
          : defaults.jogiImpresszum.bodyHtml,
      ),
    },
    jogiAdatvedelem: {
      heroLead:
        typeof parsed.jogiAdatvedelem?.heroLead === 'string' &&
        parsed.jogiAdatvedelem.heroLead.trim()
          ? parsed.jogiAdatvedelem.heroLead
          : defaults.jogiAdatvedelem.heroLead,
      bodyHtml: normalizeLegalHtml(
        typeof parsed.jogiAdatvedelem?.bodyHtml === 'string' &&
          parsed.jogiAdatvedelem.bodyHtml.trim()
          ? parsed.jogiAdatvedelem.bodyHtml
          : defaults.jogiAdatvedelem.bodyHtml,
      ),
    },
    felnottkepzes: normalizeFelnottkepzes(parsed.felnottkepzes, defaults.felnottkepzes),
    felnottkepzesProgrammes: normalizeFelnottkepzesProgrammes(
      parsed.felnottkepzesProgrammes,
      defaults.felnottkepzesProgrammes,
    ),
  };
}

function defaultMeta(partial?: Partial<CmsState['meta']>): CmsState['meta'] {
  return {
    lastModified: null,
    lastPublished: null,
    hasUnpublishedChanges: false,
    publishedBuildRef: null,
    defaultsRevision: CONTENT_DEFAULTS_REVISION,
    ...partial,
  };
}

function createFreshCmsState(defaults: SiteContent, message: string): CmsState {
  const ts = nowIso();
  return {
    storageVersion: CMS_STORAGE_VERSION,
    draft: cloneContent(defaults),
    published: cloneContent(defaults),
    versions: [],
    activity: [
      {
        id: createId('act'),
        at: ts,
        message,
        section: 'system',
      },
    ],
    meta: defaultMeta({
      lastModified: ts,
      lastPublished: ts,
      defaultsRevision: CONTENT_DEFAULTS_REVISION,
      publishedBuildRef: APP_BUILD_ID,
    }),
  };
}

function normalizeBuildRef(value: string | null | undefined): string {
  const raw = String(value ?? '').trim();
  if (!raw || raw === 'dev' || raw === 'local') return raw;
  return raw.slice(0, 7);
}

function purgeLegacyStorage() {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(STORAGE_KEY_V4);
  localStorage.removeItem(STORAGE_KEY_V3);
  localStorage.removeItem(STORAGE_KEY_V2);
  localStorage.removeItem(STORAGE_KEY_V1);
}

function applyDefaultsRefresh(state: CmsState, defaults: SiteContent): CmsState {
  const revision = state.meta.defaultsRevision ?? 0;
  if (revision >= CONTENT_DEFAULTS_REVISION) {
    return state;
  }

  const ts = nowIso();
  return {
    ...state,
    storageVersion: CMS_STORAGE_VERSION,
    draft: cloneContent(defaults),
    published: cloneContent(defaults),
    meta: {
      ...state.meta,
      defaultsRevision: CONTENT_DEFAULTS_REVISION,
      lastModified: ts,
      hasUnpublishedChanges: false,
      publishedBuildRef: APP_BUILD_ID,
    },
    activity: [
      {
        id: createId('act'),
        at: ts,
        message: `Tartalom frissítve (rev ${CONTENT_DEFAULTS_REVISION})`,
        section: 'system',
      },
      ...state.activity,
    ].slice(0, MAX_ACTIVITY),
  };
}

function hydrateCmsState(parsed: Partial<CmsState>, defaults: SiteContent): CmsState {
  const state: CmsState = {
    storageVersion: CMS_STORAGE_VERSION,
    draft: mergeSiteContent(parsed.draft ?? {}, defaults),
    published: mergeSiteContent(parsed.published ?? {}, defaults),
    versions: parsed.versions ?? [],
    activity: parsed.activity ?? [],
    meta: defaultMeta(parsed.meta),
  };
  return applyDefaultsRefresh(state, defaults);
}

function isAdminRoute(): boolean {
  return typeof window !== 'undefined' && window.location.pathname.startsWith('/admin');
}

function loadInitialState(): CmsState {
  const defaults = createDefaultContent();
  if (typeof window === 'undefined') {
    return createFreshCmsState(defaults, 'SSR init');
  }

  purgeLegacyStorage();

  // Public site must not treat localStorage as the CMS database — admin may use it as draft cache only.
  if (isAdminRoute()) {
    try {
      const rawV5 = localStorage.getItem(STORAGE_KEY_V5);
      if (rawV5) {
        const parsed = JSON.parse(rawV5) as CmsState;
        if (parsed.storageVersion === CMS_STORAGE_VERSION && parsed.draft && parsed.published) {
          return applyDefaultsRefresh(hydrateCmsState(parsed, defaults), defaults);
        }
      }
    } catch {
      /* fall through */
    }
  }

  return createFreshCmsState(defaults, 'CMS inicializálva az aktuális oldal tartalmával');
}

class ContentStore {
  private state: CmsState;
  private listeners = new Set<Listener>();
  private syncPromise: Promise<void> | null = null;

  constructor() {
    this.state = loadInitialState();
    if (typeof window !== 'undefined') {
      this.syncPromise = this.syncPublishedFromServer();
    }
  }

  private applyRemotePublished(payload: CmsSnapshotFile, sourceLabel: string) {
    if (!payload.published) return;

    const defaults = createDefaultContent();
    const mergedPublished = mergeSiteContent(payload.published, defaults);
    const remoteBuildRef = normalizeBuildRef(payload.buildRef ?? APP_BUILD_ID);
    const remoteRevision = payload.defaultsRevision ?? CONTENT_DEFAULTS_REVISION;
    const localRevision = this.state.meta.defaultsRevision ?? 0;
    const localBuildRef = normalizeBuildRef(this.state.meta.publishedBuildRef);
    const needsRefresh =
      remoteRevision > localRevision ||
      remoteBuildRef !== localBuildRef ||
      JSON.stringify(this.state.published) !== JSON.stringify(mergedPublished);

    if (!needsRefresh) return;

    const ts = nowIso();
    const onAdmin = isAdminRoute();

    this.state = {
      ...this.state,
      published: mergedPublished,
      draft: onAdmin ? this.state.draft : cloneContent(mergedPublished),
      meta: {
        ...this.state.meta,
        publishedBuildRef: remoteBuildRef,
        defaultsRevision: remoteRevision,
        lastModified: ts,
        hasUnpublishedChanges: onAdmin ? this.state.meta.hasUnpublishedChanges : false,
      },
      activity: [
        {
          id: createId('act'),
          at: ts,
          message: `${sourceLabel} (rev ${remoteRevision})`,
          section: 'system',
        },
        ...this.state.activity,
      ].slice(0, MAX_ACTIVITY),
    };
    if (onAdmin) this.persist();
    this.notify();
  }

  /** Build-time pre-render: apply server content through the merge the browser uses after loading. */
  applyPublishedPayload(payload: CmsSnapshotFile) {
    this.applyRemotePublished(payload, 'Pre-render content');
  }

  private async syncPublishedFromServer() {
    const api = await fetchPublishedSnapshot();
    if (api.ok) {
      this.applyRemotePublished(api.data, 'Publikált tartalom betöltve a szerverről');
      return;
    }

    try {
      const response = await fetch(`/cms/published.json?build=${APP_BUILD_ID}`, { cache: 'no-store' });
      if (!response.ok) return;
      const payload = (await response.json()) as CmsSnapshotFile;
      this.applyRemotePublished(payload, 'Build pillanatkép betöltve');
    } catch {
      /* offline or missing snapshot */
    }
  }

  async syncFromServerAsAdmin(): Promise<{ ok: true } | { ok: false; error: string }> {
    const result = await fetchAdminCmsState();
    const defaults = createDefaultContent();

    if (result.ok) {
      this.state = applyDefaultsRefresh(hydrateCmsState(result.data.state, defaults), defaults);
      this.persist();
      this.notify();
      return { ok: true };
    }

    const snapshot = await fetchPublishedSnapshot();
    if (snapshot.ok && snapshot.data.published) {
      const mergedPublished = mergeSiteContent(snapshot.data.published, defaults);
      const ts = nowIso();
      this.state = applyDefaultsRefresh(
        {
          storageVersion: CMS_STORAGE_VERSION,
          draft: cloneContent(mergedPublished),
          published: cloneContent(mergedPublished),
          versions: [],
          activity: this.state.activity,
          meta: defaultMeta({
            lastModified: ts,
            lastPublished: snapshot.data.generatedAt ?? ts,
            hasUnpublishedChanges: false,
            publishedBuildRef: normalizeBuildRef(snapshot.data.buildRef),
            defaultsRevision: snapshot.data.defaultsRevision ?? CONTENT_DEFAULTS_REVISION,
          }),
        },
        defaults,
      );
      this.persist();
      this.notify();
      return { ok: true };
    }

    return { ok: false, error: result.message };
  }

  whenPublishedSynced = (): Promise<void> => this.syncPromise ?? Promise.resolve();

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private notify() {
    this.listeners.forEach((listener) => listener());
  }

  private persist() {
    if (typeof window === 'undefined') return;
    localStorage.setItem(STORAGE_KEY_V5, JSON.stringify(this.state));
    localStorage.removeItem(STORAGE_KEY_V4);
    localStorage.removeItem(STORAGE_KEY_V3);
    localStorage.removeItem(STORAGE_KEY_V2);
    localStorage.removeItem(STORAGE_KEY_V1);
    this.notify();
  }

  /**
   * After the server's legal-only sync succeeded: mirror exactly the three legal
   * fields into the local state. Nothing else is touched.
   * - published: always set to the new text.
   * - draft: set only if the local draft still equals the old local published
   *   value (no unsaved/unpublished edit is overwritten).
   */
  applyLegalFromServer(legal: LegalFields) {
    const next = {
      jogiAdatvedelem: {
        heroLead: legal.jogiAdatvedelem.heroLead,
        bodyHtml: normalizeLegalHtml(legal.jogiAdatvedelem.bodyHtml),
      },
      jogiImpresszum: { bodyHtml: normalizeLegalHtml(legal.jogiImpresszum.bodyHtml) },
    };
    const published = { ...this.state.published };
    const draft = { ...this.state.draft };

    const oldAdat = this.state.published.jogiAdatvedelem;
    const oldImp = this.state.published.jogiImpresszum;
    const draftAdat = this.state.draft.jogiAdatvedelem;
    const draftImp = this.state.draft.jogiImpresszum;

    published.jogiAdatvedelem = { ...oldAdat, ...next.jogiAdatvedelem };
    published.jogiImpresszum = { ...oldImp, ...next.jogiImpresszum };
    draft.jogiAdatvedelem = {
      heroLead:
        draftAdat.heroLead === oldAdat.heroLead ? next.jogiAdatvedelem.heroLead : draftAdat.heroLead,
      bodyHtml:
        draftAdat.bodyHtml === oldAdat.bodyHtml ? next.jogiAdatvedelem.bodyHtml : draftAdat.bodyHtml,
    };
    draft.jogiImpresszum = {
      ...draftImp,
      bodyHtml: draftImp.bodyHtml === oldImp.bodyHtml ? next.jogiImpresszum.bodyHtml : draftImp.bodyHtml,
    };

    const ts = nowIso();
    this.state = {
      ...this.state,
      published,
      draft,
      meta: { ...this.state.meta, lastModified: ts },
      activity: [
        {
          id: createId('act'),
          at: ts,
          message: 'Jogi szövegek frissítve a szerveren (csak a 3 jogi mező)',
          section: 'publish' as const,
        },
        ...this.state.activity,
      ].slice(0, MAX_ACTIVITY),
    };
    this.persist();
  }

  getCmsState = (): CmsState => this.state;

  getMeta = () => this.state.meta;

  getVersions = (): ContentVersion[] => this.state.versions;

  getActivity = (): ActivityEntry[] => this.state.activity;

  /** Public site reads published content */
  getPublished = (): SiteContent => this.state.published;

  /** Admin reads/writes draft */
  getDraft = (): SiteContent => this.state.draft;

  getSnapshot = (): SiteContent => this.state.published;

  private touchDraft(message: string, section?: string) {
    this.state = {
      ...this.state,
      meta: {
        ...this.state.meta,
        lastModified: nowIso(),
        hasUnpublishedChanges: true,
      },
      activity: [
        {
          id: createId('act'),
          at: nowIso(),
          message,
          section,
        },
        ...this.state.activity,
      ].slice(0, MAX_ACTIVITY),
    };
  }

  saveDraft(content: SiteContent, activityMessage: string, section?: string) {
    this.state = { ...this.state, draft: cloneContent(content) };
    this.touchDraft(activityMessage, section);
    this.persist();
  }

  updateDraft(updater: (draft: SiteContent) => SiteContent, activityMessage: string, section?: string) {
    this.saveDraft(updater(this.state.draft), activityMessage, section);
  }

  publish(activityMessage = 'Változások publikálva') {
    return this.publishToServer(activityMessage);
  }

  async publishToServer(
    activityMessage = 'Változások publikálva',
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    const snapshot = cloneContent(this.state.draft);
    const version: ContentVersion = {
      id: createId('ver'),
      createdAt: nowIso(),
      label: formatVersionLabel(),
      snapshot: cloneContent(snapshot),
    };
    const ts = nowIso();
    const nextState: CmsState = {
      ...this.state,
      published: snapshot,
      versions: [version, ...this.state.versions].slice(0, MAX_VERSIONS),
      meta: {
        ...this.state.meta,
        lastModified: ts,
        lastPublished: ts,
        hasUnpublishedChanges: false,
        publishedBuildRef: APP_BUILD_ID,
        defaultsRevision: CONTENT_DEFAULTS_REVISION,
      },
      activity: [
        {
          id: createId('act'),
          at: ts,
          message: activityMessage,
          section: 'publish',
        },
        ...this.state.activity,
      ].slice(0, MAX_ACTIVITY),
    };

    const remote = await publishCmsState(nextState);
    if (!remote.ok) {
      const failTs = nowIso();
      this.state = {
        ...this.state,
        activity: [
          {
            id: createId('act'),
            at: failTs,
            message: `Publikálás sikertelen: ${remote.message}`,
            section: 'publish',
          },
          ...this.state.activity,
        ].slice(0, MAX_ACTIVITY),
      };
      this.notify();
      return { ok: false, error: remote.message };
    }

    this.state = nextState;
    this.persist();
    this.notify();
    return { ok: true };
  }

  async saveDraftToServer(): Promise<{ ok: true } | { ok: false; error: string }> {
    const result = await saveAdminCmsState(this.state);
    if (!result.ok) {
      return { ok: false, error: result.message };
    }
    return { ok: true };
  }

  restoreVersion(versionId: string): boolean {
    const version = this.state.versions.find((item) => item.id === versionId);
    if (!version) return false;

    const restored = cloneContent(version.snapshot);
    const newVersion: ContentVersion = {
      id: createId('ver'),
      createdAt: nowIso(),
      label: `${formatVersionLabel()} — visszaállítás`,
      snapshot: cloneContent(restored),
    };
    const ts = nowIso();
    this.state = {
      ...this.state,
      draft: restored,
      published: cloneContent(restored),
      versions: [newVersion, ...this.state.versions].slice(0, MAX_VERSIONS),
      meta: {
        ...this.state.meta,
        lastModified: ts,
        lastPublished: ts,
        hasUnpublishedChanges: false,
      },
      activity: [
        {
          id: createId('act'),
          at: ts,
          message: `Verzió visszaállítva: ${version.label}`,
          section: 'versions',
        },
        ...this.state.activity,
      ].slice(0, MAX_ACTIVITY),
    };
    this.persist();
    return true;
  }

  resetToDefaults() {
    const defaults = createDefaultContent();
    const ts = nowIso();
    this.state = {
      storageVersion: CMS_STORAGE_VERSION,
      draft: cloneContent(defaults),
      published: cloneContent(defaults),
      versions: [],
      activity: [
        {
          id: createId('act'),
          at: ts,
          message: 'Tartalom visszaállítva az alapértelmezett értékekre',
          section: 'system',
        },
      ],
      meta: defaultMeta({
        lastModified: ts,
        lastPublished: ts,
        publishedBuildRef: APP_BUILD_ID,
        defaultsRevision: CONTENT_DEFAULTS_REVISION,
      }),
    };
    this.persist();
  }

  // ── Published getters (public site) ──

  getCompany = (): CompanySettings => this.state.published.company;
  getHomeHero = (): HomeHeroContent => this.state.published.homeHero;
  getRolunk = (): RolunkContent => this.state.published.rolunk;
  getTanacsadas = (): TanacsadasPageContent => this.state.published.tanacsadas;
  getFelnottkepzes = (): FelnottkepzesPageContent => this.state.published.felnottkepzes;
  getReferenciakPage = (): ReferenciakPageContent => this.state.published.referenciakPage;
  getKapcsolat = (): KapcsolatPageContent => this.state.published.kapcsolat;
  getPalyazatok = (): PalyazatokSettings => this.state.published.palyazatok;

  getTeam = (): TeamMember[] =>
    [...this.state.published.team].sort((a, b) => a.order - b.order);

  getActiveTeam = (): TeamMember[] => this.getTeam().filter((m) => m.active);

  getPartners = (): Partner[] =>
    [...this.state.published.partners].sort((a, b) => a.order - b.order);

  getActivePartners = (): Partner[] => this.getPartners().filter((p) => p.active);

  getReferences = (): Reference[] =>
    [...this.state.published.references].sort((a, b) => a.order - b.order);

  getActiveReferences = (): Reference[] => this.getReferences().filter((r) => r.active);

  getServices = (section?: ServiceItem['section']): ServiceItem[] => {
    const list = [...this.state.published.services].sort((a, b) => a.order - b.order);
    return section ? list.filter((s) => s.section === section) : list;
  };

  getActiveServices = (section?: ServiceItem['section']): ServiceItem[] =>
    this.getServices(section).filter((s) => s.active);

  getFelnottkepzesCategories = (): FelnottkepzesCategory[] =>
    [...this.state.published.felnottkepzesCategories]
      .sort((a, b) => a.order - b.order)
      .filter((c) => c.active);

  getFelnottkepzesProgrammes = (): FelnottkepzesProgrammeGroup[] =>
    [...this.state.published.felnottkepzesProgrammes]
      .sort((a, b) => a.order - b.order)
      .filter((g) => g.active);

  // ── Draft entity operations ──

  getTeamMember(id: string): TeamMember | undefined {
    return this.state.draft.team.find((m) => m.id === id);
  }

  saveTeamMember(member: TeamMember) {
    const team = [...this.state.draft.team];
    const index = team.findIndex((m) => m.id === member.id);
    if (index >= 0) team[index] = member;
    else team.push(member);
    this.updateDraft(
      (draft) => ({ ...draft, team }),
      member.name ? `Csapat — ${member.name} mentve` : 'Csapattag mentve',
      'team',
    );
  }

  deleteTeamMember(id: string) {
    const member = this.state.draft.team.find((m) => m.id === id);
    this.updateDraft(
      (draft) => ({ ...draft, team: draft.team.filter((m) => m.id !== id) }),
      member ? `Csapat — ${member.name} törölve` : 'Csapattag törölve',
      'team',
    );
  }

  reorderTeam(ids: string[]) {
    const map = new Map(this.state.draft.team.map((m) => [m.id, m]));
    const team = ids
      .map((id, index) => {
        const member = map.get(id);
        return member ? { ...member, order: index + 1 } : null;
      })
      .filter(Boolean) as TeamMember[];
    this.updateDraft((draft) => ({ ...draft, team }), 'Csapat sorrend módosítva', 'team');
  }

  getPartner(id: string): Partner | undefined {
    return this.state.draft.partners.find((p) => p.id === id);
  }

  savePartner(partner: Partner) {
    const partners = [...this.state.draft.partners];
    const index = partners.findIndex((p) => p.id === partner.id);
    if (index >= 0) partners[index] = partner;
    else partners.push(partner);
    this.updateDraft(
      (draft) => ({ ...draft, partners }),
      partner.name ? `Partner — ${partner.name} mentve` : 'Partner mentve',
      'partners',
    );
  }

  deletePartner(id: string) {
    const partner = this.state.draft.partners.find((p) => p.id === id);
    this.updateDraft(
      (draft) => ({ ...draft, partners: draft.partners.filter((p) => p.id !== id) }),
      partner ? `Partner — ${partner.name} törölve` : 'Partner törölve',
      'partners',
    );
  }

  reorderPartners(ids: string[]) {
    const map = new Map(this.state.draft.partners.map((p) => [p.id, p]));
    const partners = ids
      .map((id, index) => {
        const partner = map.get(id);
        return partner ? { ...partner, order: index + 1 } : null;
      })
      .filter(Boolean) as Partner[];
    this.updateDraft((draft) => ({ ...draft, partners }), 'Partnerek sorrendje módosítva', 'partners');
  }

  getReference(id: string): Reference | undefined {
    return this.state.draft.references.find((r) => r.id === id);
  }

  saveReference(reference: Reference) {
    const references = [...this.state.draft.references];
    const index = references.findIndex((r) => r.id === reference.id);
    if (index >= 0) references[index] = reference;
    else references.push(reference);
    this.updateDraft(
      (draft) => ({ ...draft, references }),
      reference.title ? `Referencia — ${reference.title} mentve` : 'Referencia mentve',
      'references',
    );
  }

  deleteReference(id: string) {
    const reference = this.state.draft.references.find((r) => r.id === id);
    this.updateDraft(
      (draft) => ({ ...draft, references: draft.references.filter((r) => r.id !== id) }),
      reference ? `Referencia — ${reference.title} törölve` : 'Referencia törölve',
      'references',
    );
  }

  reorderReferences(ids: string[]) {
    const map = new Map(this.state.draft.references.map((r) => [r.id, r]));
    const references = ids
      .map((id, index) => {
        const reference = map.get(id);
        return reference ? { ...reference, order: index + 1 } : null;
      })
      .filter(Boolean) as Reference[];
    this.updateDraft(
      (draft) => ({ ...draft, references }),
      'Referenciák sorrendje módosítva',
      'references',
    );
  }

  getService(id: string): ServiceItem | undefined {
    return this.state.draft.services.find((s) => s.id === id);
  }

  saveService(service: ServiceItem) {
    const services = [...this.state.draft.services];
    const index = services.findIndex((s) => s.id === service.id);
    if (index >= 0) services[index] = service;
    else services.push(service);
    this.updateDraft(
      (draft) => ({ ...draft, services }),
      service.title ? `Szolgáltatás — ${service.title} mentve` : 'Szolgáltatás mentve',
      'services',
    );
  }

  deleteService(id: string) {
    const service = this.state.draft.services.find((s) => s.id === id);
    this.updateDraft(
      (draft) => ({ ...draft, services: draft.services.filter((s) => s.id !== id) }),
      service ? `Szolgáltatás — ${service.title} törölve` : 'Szolgáltatás törölve',
      'services',
    );
  }

  reorderServices(ids: string[]) {
    const map = new Map(this.state.draft.services.map((s) => [s.id, s]));
    const services = ids
      .map((id, index) => {
        const service = map.get(id);
        return service ? { ...service, order: index + 1 } : null;
      })
      .filter(Boolean) as ServiceItem[];
    this.updateDraft(
      (draft) => ({ ...draft, services }),
      'Szolgáltatások sorrendje módosítva',
      'services',
    );
  }

  // ── Section updaters (draft) ──

  updateCompany(company: CompanySettings) {
    this.updateDraft((draft) => ({ ...draft, company }), 'Beállítások — cégadatok mentve', 'company');
  }

  updateHomeHero(homeHero: HomeHeroContent) {
    this.updateDraft((draft) => ({ ...draft, homeHero }), 'Kezdőlap hero mentve', 'homeHero');
  }

  updateRolunk(rolunk: RolunkContent) {
    this.updateDraft((draft) => ({ ...draft, rolunk }), 'Rólunk oldal mentve', 'rolunk');
  }

  updateTanacsadas(tanacsadas: TanacsadasPageContent) {
    this.updateDraft((draft) => ({ ...draft, tanacsadas }), 'Tanácsadás oldal mentve', 'tanacsadas');
  }

  updateFelnottkepzes(felnottkepzes: FelnottkepzesPageContent) {
    this.updateDraft(
      (draft) => ({ ...draft, felnottkepzes }),
      'Felnőttképzés oldal mentve',
      'felnottkepzes',
    );
  }

  updatePalyazatok(palyazatok: PalyazatokSettings) {
    this.updateDraft((draft) => ({ ...draft, palyazatok }), 'Pályázatok oldal mentve', 'palyazatok');
  }

  updateDraftSection<K extends keyof SiteContent>(key: K, value: SiteContent[K], message: string) {
    this.updateDraft((draft) => ({ ...draft, [key]: value }), message, String(key));
  }
}

export const contentStore = new ContentStore();

export const contentService = {
  getCompany: () => contentStore.getCompany(),
  updateCompany: (data: CompanySettings) => contentStore.updateCompany(data),
  getHomeHero: () => contentStore.getHomeHero(),
  updateHomeHero: (data: HomeHeroContent) => contentStore.updateHomeHero(data),
  getPalyazatok: () => contentStore.getPalyazatok(),
  updatePalyazatok: (data: PalyazatokSettings) => contentStore.updatePalyazatok(data),
  getDraft: () => contentStore.getDraft(),
  getMeta: () => contentStore.getMeta(),
  saveDraft: (content: SiteContent, message: string, section?: string) =>
    contentStore.saveDraft(content, message, section),
  publish: (message?: string) => contentStore.publish(message),
  getVersions: () => contentStore.getVersions(),
  getActivity: () => contentStore.getActivity(),
  restoreVersion: (id: string) => contentStore.restoreVersion(id),
};

export const teamService = {
  getAll: () => contentStore.getDraft().team.sort((a, b) => a.order - b.order),
  getActive: () => contentStore.getActiveTeam(),
  getById: (id: string) => contentStore.getTeamMember(id),
  save: (member: TeamMember) => contentStore.saveTeamMember(member),
  remove: (id: string) => contentStore.deleteTeamMember(id),
  reorder: (ids: string[]) => contentStore.reorderTeam(ids),
};

export const partnerService = {
  getAll: () => contentStore.getDraft().partners.sort((a, b) => a.order - b.order),
  getActive: () => contentStore.getActivePartners(),
  getById: (id: string) => contentStore.getPartner(id),
  save: (partner: Partner) => contentStore.savePartner(partner),
  remove: (id: string) => contentStore.deletePartner(id),
  reorder: (ids: string[]) => contentStore.reorderPartners(ids),
};

export const referenceService = {
  getAll: () => contentStore.getDraft().references.sort((a, b) => a.order - b.order),
  getActive: () => contentStore.getActiveReferences(),
  getById: (id: string) => contentStore.getReference(id),
  save: (reference: Reference) => contentStore.saveReference(reference),
  remove: (id: string) => contentStore.deleteReference(id),
  reorder: (ids: string[]) => contentStore.reorderReferences(ids),
};

export const serviceItemService = {
  getAll: (section?: ServiceItem['section']) => {
    const list = [...contentStore.getDraft().services].sort((a, b) => a.order - b.order);
    return section ? list.filter((s) => s.section === section) : list;
  },
  getById: (id: string) => contentStore.getService(id),
  save: (service: ServiceItem) => contentStore.saveService(service),
  remove: (id: string) => contentStore.deleteService(id),
  reorder: (ids: string[]) => contentStore.reorderServices(ids),
};

export function createId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml']);

export function readImageFile(file: File): Promise<string> {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    return Promise.reject(new Error('Csak JPG, PNG, WebP, GIF vagy SVG kép tölthető fel.'));
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return Promise.reject(new Error('A kép mérete legfeljebb 2 MB lehet.'));
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('A kép beolvasása sikertelen.'));
    reader.readAsDataURL(file);
  });
}

export function formatHuDateTime(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
