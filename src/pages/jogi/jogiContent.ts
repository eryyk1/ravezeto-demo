export type JogiDocument = {
  label: string;
  href: string;
  description?: string;
};

export type JogiPageContent = {
  title: string;
  intro: string;
  body?: readonly string[];
  documents: JogiDocument[];
};

export const jogiPages: Record<string, JogiPageContent> = {
  adatvedelem: {
    title: 'Adatvédelem',
    intro:
      'Az alábbi dokumentumok tartalmazzák a Rávezető Projekt Kft. adatkezelési tájékoztatóit és kapcsolódó nyilatkozatait. A Rávezető Projekt Kft. (Rávezető) engedélyezett felnőttképző intézményként (E/2021/000106, B/2020/001943) kezeli az ügyfelek, képzési résztvevők és weboldal-látogatók személyes adatait a hatályos GDPR és magyar adatvédelmi jogszabályok szerint.',
    body: [
      'Weboldalunk használata során kapcsolatfelvételi űrlapokon, képzési érdeklődés esetén, valamint ügyfélkapcsolati levelezésben kezelhetünk személyes adatokat. Az adatkezelés célja, jogalapja, az érintettek jogai és az adatkezelés időtartama a letölthető adatvédelmi tájékoztatóban kerül részletezésre.',
      'Adatkezeléssel kapcsolatos kérdéseivel forduljon hozzánk az info@ravezeto.hu e-mail címen, vagy postai úton a 1146 Budapest, Izsó u. 7. 1/3. címre.',
    ],
    documents: [
      {
        label: 'Adatvédelmi tájékoztató (2025)',
        href: '/assets/documents/Adatvedelmi_2025.pdf',
        description: 'PDF letöltés — aktuális adatvédelmi tájékoztató',
      },
    ],
  },
  impresszum: {
    title: 'Impresszum',
    intro:
      'A Rávezető Projekt Kft. hivatalos elérhetőségei és jogi adatai. Kapcsolódó dokumentumok letölthetők az alábbi linkeken.',
    documents: [
      {
        label: 'Adatvédelmi tájékoztató (2025)',
        href: '/assets/documents/Adatvedelmi_2025.pdf',
        description: 'PDF letöltés',
      },
      {
        label: 'GDPR — Kapcsolatok',
        href: '/assets/documents/GDPR_Kapcsolatok.pdf',
        description: 'PDF letöltés — GDPR kapcsolattartási nyilatkozat',
      },
    ],
  },
  gdpr: {
    title: 'GDPR',
    intro: 'GDPR kapcsolódó dokumentumok.',
    documents: [
      {
        label: 'GDPR — Kapcsolatok',
        href: '/assets/documents/GDPR_Kapcsolatok.pdf',
        description: 'PDF letöltés',
      },
    ],
  },
  cookie: {
    title: 'Cookie tájékoztató',
    intro:
      'A Rávezető Projekt Kft. (Rávezető) weboldala sütiket (cookie-kat) használ a megfelelő működés, a biztonság és a felhasználói élmény biztosítása érdekében. Ez az oldal összefoglalja a sütik típusait és kezelését; a részletes adatvédelmi szabályok az adatvédelmi tájékoztatóban érhetők el.',
    documents: [],
  },
};

/**
 * Body of the cookie notice (/jogi/cookie). The list must match what the tag
 * container really sets: GA4 (analytics consent) and Google Ads conversion
 * measurement (marketing consent). Update it together with the privacy policy.
 */
export const cookieNotice = {
  categoriesTitle: 'A sütik kategóriái',
  categories: [
    {
      name: 'Szükséges sütik.',
      text: 'Az oldal alapvető működéséhez és biztonságához kellenek, ezért mindig engedélyezettek.',
    },
    {
      name: 'Elemző sütik.',
      text: 'Csak az Ön hozzájárulásával kerülnek elhelyezésre. Arról gyűjtenek statisztikát, hogyan használják az oldalt (Google Analytics).',
    },
    {
      name: 'Marketing sütik.',
      text: 'Csak az Ön hozzájárulásával kerülnek elhelyezésre. Azt mérik, hogy Google-hirdetéseink után érkezett-e kapcsolatfelvétel (Google Ads).',
    },
  ],
  listTitle: 'A Honlapon használt sütik',
  columns: ['Név', 'Szolgáltató', 'Kategória', 'Cél', 'Lejárat'],
  cookies: [
    {
      name: 'ravezeto_cookie_consent_v1',
      note: 'helyi tárhely, nem süti',
      provider: 'Rávezető',
      category: 'Szükséges',
      purpose: 'az Ön sütibeállításainak megjegyzése',
      expiry: 'amíg Ön nem törli',
    },
    {
      name: '_ga',
      provider: 'Google Analytics',
      category: 'Elemző',
      purpose: 'a látogatók megkülönböztetése',
      expiry: '2 év',
    },
    {
      name: '_ga_MMP1081H72',
      provider: 'Google Analytics',
      category: 'Elemző',
      purpose: 'a munkamenet adatainak tárolása',
      expiry: '2 év',
    },
    {
      name: '_gcl_au',
      provider: 'Google Ads',
      category: 'Marketing',
      purpose: 'a konverziók hirdetésekhez rendelése',
      expiry: '90 nap',
    },
    {
      name: '_gcl_aw',
      provider: 'Google Ads',
      category: 'Marketing',
      purpose: 'a hirdetésre kattintás azonosítójának tárolása',
      expiry: '90 nap',
    },
  ] as readonly { name: string; note?: string; provider: string; category: string; purpose: string; expiry: string }[],
  tagManagerNote:
    'A Google Tag Manager címkekezelő rendszer, saját sütit nem helyez el. Ez tölti be a Google Analytics és a Google Ads mérőkódját, a beállításaitól függően.',
  settings: {
    lead: 'A beállítások módosítása.',
    before: 'Döntését bármikor módosíthatja vagy visszavonhatja a ',
    button: 'Cookie-beállítások',
    after:
      ' gombbal, vagy a Honlap bal alsó sarkában lévő „Cookie-beállítások” gombbal. A már elhelyezett sütiket a böngészője beállításaiban is törölheti.',
  },
  contact: 'Cookie-kkal és adatkezeléssel kapcsolatos kérdés esetén írjon az info@ravezeto.hu címre.',
} as const;

export const jogiFallback: JogiPageContent = {
  title: 'Jogi információk',
  intro: 'Válasszon az alábbi jogi dokumentumok közül.',
  documents: [
    {
      label: 'Adatvédelem',
      href: '/jogi/adatvedelem',
    },
    {
      label: 'Impresszum',
      href: '/jogi/impresszum',
    },
    {
      label: 'GDPR — Kapcsolatok (PDF)',
      href: '/assets/documents/GDPR_Kapcsolatok.pdf',
    },
  ],
};
