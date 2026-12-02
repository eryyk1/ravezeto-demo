/**
 * MVÜK partnerkedvezmény — campaign landing (valid until 2027-03-31).
 * Copy is verbatim from the approved prototype (Redesign 2026/final-mvuk.html).
 * Static like the Mentally page; not CMS-managed.
 */

export type TextPart = { text: string; bold?: boolean; nowrap?: boolean };

const MAIL_SUBJECT = 'MVÜK partnerkedvezmény';

export const mvukMailto = `mailto:info@ravezeto.hu?subject=${encodeURIComponent(MAIL_SUBJECT)}`;

export const mvukHero = {
  label: 'MVÜK partnerkedvezmény',
  q1Before: 'Szorongtok az ',
  q1Mark: 'AI-tól',
  q1After: '?',
  q2: 'Vegyétek vissza a kontrollt!',
  q3: 'Van rá fél napotok?',
  lead: 'Itt a túlélő szett, egy quick win box a Csapatodnak, munkahelyi mentális kockázatfelméréssel',
  cta: 'Érdekel a csomag',
} as const;

export const mvukGets: {
  title: string;
  intro: TextPart[];
  items: { id: string; parts: TextPart[] }[];
} = {
  title: 'Mit kapsz érte?',
  intro: [
    { text: 'A csomag tartalmaz egy ' },
    { text: '4 órás közös, élményszerű tanulást', bold: true },
    { text: ', amelyben' },
  ],
  items: [
    {
      id: 'felmeres',
      parts: [
        { text: 'A sikeres évindításhoz gyorsan ' },
        { text: 'felmérjük csapatod mentális egészségét', bold: true },
        { text: ', segítünk a csoporteredmények értelmezésében' },
      ],
    },
    {
      id: 'ellenallo',
      parts: [
        { text: 'megismeritek a csapatod ' },
        { text: 'ellenálló-képességének határait', bold: true },
        {
          text: ' és azt is, hogy mit kell tennetek azért, hogy egyénileg és csapatban is erősek maradjatok 2027-ben',
        },
      ],
    },
    {
      id: 'ai-para',
      parts: [
        {
          text: 'gyakorlati példákon, egy AI profi segítségével megbeszéljük, hogyan, milyen eszközökkel ',
        },
        { text: 'kezelhető az ', bold: true },
        { text: 'AI-para', bold: true, nowrap: true },
        { text: ' a cégeteknél' },
      ],
    },
  ],
};

export const mvukOffer = {
  label: 'MVÜK Partneri kedvezményes ár',
  wasPrefix: 'Eredeti ár: nettó ',
  was: '480.000 Ft',
  nowPrefix: 'nettó',
  now: '350.000 Ft',
  per: '/ csoport',
  discount: '23 %',
  discountLabel: 'kedvezmény',
  terms: ['min. 8 – max. 15 fős csoport részére', 'online vagy offline'],
  validFromLabel: 'Felhasználható: ',
  validUntil: '2027. március 31-ig',
  cta: 'Érdekel a csomag',
  email: 'info@ravezeto.hu',
  phone: '+36 70/513 4128',
  phoneHref: 'tel:+36705134128',
} as const;

export const mvukAbout = {
  text: 'A Rávezető 2008 óta működő tanácsadó vállalat, 2014 óta engedéllyel rendelkező felnőttképző intézmény, kompetenciafejlesztési fókusszal.',
  link: 'Tudjon meg többet rólunk! →',
  to: '/rolunk',
} as const;
