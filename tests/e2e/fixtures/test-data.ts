import { Buffer } from 'node:buffer';

export interface JsonFilePayload {
  name: string;
  mimeType: 'application/json';
  buffer: Buffer;
}

const PARIS_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Paris',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function getParisTodayYmd(): { year: number; month: number; day: number } {
  const parts = PARIS_DATE_FORMATTER.formatToParts(new Date());
  const yearPart = parts.find((part) => part.type === 'year')?.value;
  const monthPart = parts.find((part) => part.type === 'month')?.value;
  const dayPart = parts.find((part) => part.type === 'day')?.value;

  const year = Number.parseInt(yearPart ?? '', 10);
  const month = Number.parseInt(monthPart ?? '', 10);
  const day = Number.parseInt(dayPart ?? '', 10);

  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
    const now = new Date();
    return {
      year: now.getUTCFullYear(),
      month: now.getUTCMonth() + 1,
      day: now.getUTCDate(),
    };
  }

  return { year, month, day };
}

function offsetParisDateIso(offsetDays: number): string {
  if (!Number.isFinite(offsetDays)) {
    throw new RangeError(`Expected a finite day offset, received: ${String(offsetDays)}`);
  }
  const { year, month, day } = getParisTodayYmd();
  const target = new Date(Date.UTC(year, month - 1, day + Math.trunc(offsetDays), 12, 0, 0, 0));
  if (
    Number.isNaN(target.getTime()) ||
    target.getUTCFullYear() < 0 ||
    target.getUTCFullYear() > 9999
  ) {
    throw new RangeError(
      `Day offset ${String(offsetDays)} produces an out-of-range ISO date.`,
    );
  }
  const outYear = String(target.getUTCFullYear()).padStart(4, '0');
  const outMonth = String(target.getUTCMonth() + 1).padStart(2, '0');
  const outDay = String(target.getUTCDate()).padStart(2, '0');
  return `${outYear}-${outMonth}-${outDay}`;
}

export function futureDateIso(daysAhead: number): string {
  return offsetParisDateIso(daysAhead);
}

export function pastDateIso(daysAgo: number): string {
  return offsetParisDateIso(-daysAgo);
}

export function toJsonFilePayload(filename: string, content: string | object): JsonFilePayload {
  const serialized = typeof content === 'string' ? content : JSON.stringify(content, null, 2);
  return {
    name: filename,
    mimeType: 'application/json',
    buffer: Buffer.from(serialized, 'utf8'),
  };
}

export function createV5LegacyBackup(): Record<string, unknown> {
  const threeDaysAgo = pastDateIso(3);
  const twoDaysAgo = pastDateIso(2);
  const yesterday = pastDateIso(1);
  const inSevenDays = futureDateIso(7);

  return {
    profile: {
      name: 'Léo',
      tutor: 'Parent',
    },
    lessons: {
      m_pyth: {
        status: 'r',
        date: `${threeDaysAgo}T17:30:00.000Z`,
        count: 2,
      },
      p_int: {
        status: 'm',
        date: `${twoDaysAgo}T18:00:00.000Z`,
        count: 1,
      },
    },
    dsts: {
      'm_pyth#1': {
        last: {
          title: 'Théorème de Pythagore — DST 1',
          chId: 'm_pyth',
          k: 1,
          date: twoDaysAgo,
          s20: 15.5,
          tags: {
            "Calcul d'hypoténuse": [7, 8],
            'Réciproque de Pythagore': [4, 6],
          },
        },
        hist: [{ date: twoDaysAgo, s20: 15.5 }],
      },
    },
    notes: {
      m_pyth: "Penser à vérifier l'unité et prendre la racine carrée.",
    },
    train: {
      m_pyth: {
        s20: 14,
        date: `${twoDaysAgo}T16:00:00.000Z`,
      },
    },
    days: [
      {
        date: threeDaysAgo,
        done: true,
        subjects: ['Mathématiques'],
        chs: ['m_pyth'],
      },
      {
        date: twoDaysAgo,
        done: true,
        subjects: ['Mathématiques', 'Physique-Chimie'],
        chs: ['m_pyth', 'p_int'],
      },
      {
        date: yesterday,
        done: true,
        subjects: ['Physique-Chimie'],
        chs: ['p_int'],
      },
    ],
    today: null,
    packs: [],
    events: [
      {
        id: 'ev_v5_pyth',
        date: inSevenDays,
        type: 'ds',
        sid: 'maths',
        subjectId: 'maths',
        chId: 'm_pyth',
        chIds: ['m_pyth'],
        label: 'DS Pythagore 4e (V5)',
        title: 'DS Pythagore 4e (V5)',
      },
    ],
    goals: [],
    plans: {},
    log: [],
  };
}

export function createV9LegacyBackup(): Record<string, unknown> {
  const fourDaysAgo = pastDateIso(4);
  const twoDaysAgo = pastDateIso(2);
  const yesterday = pastDateIso(1);
  const inTwoDays = futureDateIso(2);
  const inFiveDays = futureDateIso(5);
  const inEightDays = futureDateIso(8);

  return {
    schemaVersion: 6,
    migratedFromV5: false,
    profile: {
      name: 'Camille',
      tutor: 'Maman',
    },
    settings: {
      theme: 'system',
      defaultLevel: '4e',
      maxDailyMinutes: 35,
      voices: { en: '', es: '' },
      speechRate: 1.0,
    },
    lessons: {
      m_pyth: {
        status: 'r',
        date: `${fourDaysAgo}T17:00:00.000Z`,
        count: 3,
      },
      p_tens: {
        status: 'r',
        date: `${twoDaysAgo}T18:10:00.000Z`,
        count: 2,
      },
      p_int: {
        status: 'r',
        date: `${yesterday}T17:45:00.000Z`,
        count: 1,
      },
    },
    dsts: {
      'm_pyth#1': {
        last: {
          title: 'Théorème de Pythagore — DST adaptatif',
          chId: 'm_pyth',
          date: twoDaysAgo,
          s20: 16,
          tags: {
            Hypoténuse: [8, 10],
          },
        },
        hist: [{ date: twoDaysAgo, s20: 16 }],
      },
    },
    mastery: {
      'm.4.pyth_hyp': {
        score: 84,
        tier: 3,
        attempts: 12,
        dstAttempts: 2,
        streakOk: 2,
        consecutiveFails: 0,
        lastDate: yesterday,
        srsBox: 3,
        nextReview: inFiveDays,
        needsRemediation: false,
        remediationPrereqs: [],
      },
      'p.4.tens_lois': {
        score: 52,
        tier: 2,
        attempts: 6,
        dstAttempts: 1,
        streakOk: 0,
        consecutiveFails: 1,
        lastDate: twoDaysAgo,
        srsBox: 1,
        nextReview: inTwoDays,
        needsRemediation: false,
        remediationPrereqs: [],
      },
    },
    flashSRS: {
      'm_pyth:0': {
        box: 3,
        nextReview: inFiveDays,
        ok: 3,
        ko: 0,
        lastReview: yesterday,
      },
      'p_tens:0': {
        box: 1,
        nextReview: inTwoDays,
        ok: 0,
        ko: 1,
        lastReview: twoDaysAgo,
      },
    },
    langSRS: {
      enIrr: {
        speak: {
          box: 2,
          nextReview: inFiveDays,
          ok: 2,
          ko: 0,
          lastReview: twoDaysAgo,
        },
      },
      vocab: {
        en: {
          bully: {
            box: 2,
            nextReview: inFiveDays,
            ok: 2,
            ko: 0,
            lastReview: twoDaysAgo,
          },
        },
        es: {},
      },
      grammar: {},
    },
    langStats: {
      conj: {
        fr: {},
        es: {},
      },
    },
    errorQueue: ['p.4.tens_lois'],
    retroPlans: {},
    events: [
      {
        id: 'ev_v9_ohm',
        date: inEightDays,
        examDate: inEightDays,
        type: 'ds',
        sid: 'phys',
        subjectId: 'phys',
        level: '4e',
        chId: 'p_tens',
        chIds: ['p_tens', 'p_int'],
        label: "Contrôle Loi d'Ohm et Intensité",
        title: "Contrôle Loi d'Ohm et Intensité",
        targetScore: 16,
      },
    ],
    streak: {
      current: 4,
      best: 7,
      lastActiveDate: yesterday,
    },
    badges: ['first_step', 'streak_3'],
    days: [
      { date: fourDaysAgo, done: true },
      { date: twoDaysAgo, done: true },
      { date: yesterday, done: true },
    ],
    notes: {
      p_tens: 'Rappeler U = R x I et les conversions mA vers A.',
    },
    train: {
      m_pyth: { s20: 16, date: `${yesterday}T17:00:00.000Z` },
    },
    packs: [],
    goals: [],
    plans: {},
    log: [],
    compose: null,
    planDraft: null,
    goalFlash: [],
    langDrafts: {},
    langCopies: {},
  };
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function slugifyUniqueTag(uniqueTag: string | undefined): string {
  if (uniqueTag === undefined) {
    return '';
  }
  const trimmed = uniqueTag.trim();
  if (trimmed.length === 0) {
    return '';
  }
  const folded = trimmed
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (folded.length > 0) {
    return folded;
  }
  return `tag_${fnv1aHex(trimmed)}`;
}

export function createCustom4eClassPack(uniqueTag?: string): Record<string, unknown> {
  const sanitizedTag = slugifyUniqueTag(uniqueTag);
  const chapterId = sanitizedTag
    ? `4e_custom_e2e_pack_ch1_${sanitizedTag}`
    : '4e_custom_e2e_pack_ch1';
  const suffix = sanitizedTag ? ` (${sanitizedTag})` : '';

  return {
    name: `Pack Classe 4e — Arithmétique & Cryptographie${suffix}`,
    version: '1.0',
    description: 'Chapitre personnalisé de 4e pour validation E2E Explorateur et Blocker.',
    subjects: [
      {
        id: 'maths',
        name: 'Mathématiques',
        chapters: [
          {
            id: chapterId,
            title: `Nombres premiers et cryptographie modulaire${suffix}`,
            theme: 'Arithmétique 4e • Décomposition en facteurs premiers',
            level: '4e',
            lv: '4e',
            lesson: [
              {
                h: 'Décomposition en produit de facteurs premiers',
                c: '<p>Tout entier supérieur à 1 se décompose de manière unique en produit de <b>nombres premiers</b> (2, 3, 5, 7, 11...).</p><div class="ok"><b>Exemple résolu :</b> 84 = 2 × 2 × 3 × 7 = 2² × 3 × 7.</div>',
              },
            ],
            keys: [
              '1 n’est pas un nombre premier (il n’a qu’un seul diviseur).',
              '2 est le seul nombre premier pair.',
            ],
            gl: [
              [
                'Nombre premier',
                'Entier naturel qui admet exactement deux diviseurs positifs distincts : 1 et lui-même.',
              ],
            ],
            fl: [
              [
                'Quelle est la décomposition en facteurs premiers de 60 ?',
                '60 = 2² × 3 × 5.',
              ],
              [
                'Pourquoi 1 n’est-il pas un nombre premier ?',
                'Parce qu’il n’a qu’un seul diviseur (1), et non deux diviseurs distincts.',
              ],
            ],
            synth: {
              rules: [
                {
                  title: 'Critère de décomposition unique',
                  kind: 'law',
                  body: 'Diviser successivement par le plus petit nombre premier possible (2, 3, 5, 7, 11...) jusqu’à obtenir 1.',
                },
              ],
              methods: [
                {
                  ifAsked: `Décomposer un entier en facteurs premiers pour la cryptographie modulaire${suffix}`,
                  method:
                    'Tester les diviseurs premiers dans l’ordre croissant (2, 3, 5, 7, 11) et regrouper les facteurs identiques sous forme de puissances.',
                  trap: 'Ne jamais inclure 1 comme facteur premier ni oublier de vérifier si le quotient final est lui-même premier.',
                },
              ],
            },
            qs: [
              {
                t: 'qcm',
                tier: 1,
                q: 'Lequel de ces nombres est un nombre premier ?',
                o: ['29', '27', '21', '1'],
                a: 0,
                x: '29 n’est divisible que par 1 et 29 ; 27 = 3³, 21 = 3 × 7 et 1 n’a qu’un seul diviseur.',
              },
              {
                t: 'num',
                tier: 2,
                q: 'Quel est le plus petit nombre premier strictement supérieur à 10 ?',
                a: 11,
                x: '11 n’est divisible que par 1 et 11.',
              },
            ],
          },
        ],
      },
    ],
  };
}

export function createDuplicateBuiltinPack(): Record<string, unknown> {
  return {
    name: 'Anglais Kill the rumours + Français Paragraphe argumenté • 4e',
    version: '1.0',
    description:
      'Copie de contrôle reprenant exactement les deux chapitres déjà intégrés dans la banque 4e.',
    subjects: [
      {
        id: 'en',
        name: 'Anglais',
        color: '#dc2626',
        lang: 'en',
        chapters: [
          {
            id: 'a_kill_rumours_202611',
            title: 'Kill the rumours : vocabulaire et récit au passé',
            theme: 'Harcèlement scolaire • Past simple / Past continuous',
            level: '4e',
            lesson: [
              {
                h: 'Past simple vs Past continuous',
                c: '<p>On utilise le <b>past continuous</b> pour une action en cours interrompue par une action courte au <b>past simple</b>.</p>',
              },
            ],
            keys: ['while + past continuous', 'when + past simple'],
            fl: [['contagious', 'contagieux']],
            qs: [
              {
                t: 'text',
                q: 'Traduis en anglais : contagieux.',
                a: 'contagious',
                x: 'Le mot anglais correspondant est contagious.',
                tag: 'Vocabulaire',
              },
            ],
          },
        ],
      },
      {
        id: 'fr',
        name: 'Français',
        color: '#2563eb',
        chapters: [
          {
            id: 'f_paragraphe_argumente_202611',
            title: 'Méthode : rédiger un paragraphe argumenté',
            theme: 'Lire, raisonner, citer et rédiger',
            level: '4e',
            lesson: [
              {
                h: 'Structure idée → argument → exemple cité',
                c: '<p>Chaque paragraphe répond clairement à la question, développe un argument précis et s’appuie sur une citation du texte.</p>',
              },
            ],
            keys: ['Annoncer son idée', 'Citer le texte entre guillemets'],
            fl: [['Que doit contenir un paragraphe argumenté ?', 'Une idée, un argument et un exemple précis du texte.']],
            qs: [
              {
                t: 'qcm',
                q: 'Quel élément ancre solidement un argument littéraire ?',
                o: ['Une citation précise du texte analysée', 'Un résumé complet du livre', 'Un titre en majuscules', 'Une liste sans phrases'],
                a: 0,
                x: 'La citation analysée prouve la lecture fine du texte.',
              },
            ],
          },
        ],
      },
    ],
  };
}

export function createMaliciousXssAndProtoPack(): string {
  const rawJson = `{
  "__proto__": { "polluted": true },
  "constructor": { "prototype": { "polluted": true } },
  "prototype": { "polluted": true },
  "name": "Pack Piege <script>window.__xss_pwned=true</script>",
  "version": "1.0",
  "description": "Test securite <img src=\\"x\\" onerror=\\"window.__xss_pwned=true\\">",
  "subjects": [
    {
      "id": "maths",
      "name": "Mathématiques",
      "__proto__": { "polluted": true },
      "chapters": [
        {
          "__proto__": { "polluted": true },
          "constructor": { "prototype": { "polluted": true } },
          "prototype": { "polluted": true },
          "id": "4e_malicious_xss_proto_pack",
          "title": "Chapitre Secu <img src=\\"x\\" onerror=\\"window.__xss_pwned=true\\">",
          "theme": "Securite XSS <svg onload=\\"window.__xss_pwned=true\\"></svg>",
          "level": "4e",
          "lesson": [
            {
              "h": "Tentative injection",
              "c": "<p>Texte sûr</p><script>window.__xss_pwned=true</script><img src=\\"x\\" onerror=\\"window.__xss_pwned=true\\"><svg onload=\\"window.__xss_pwned=true\\"></svg><a href=\\"javascript:alert(1)\\">lien piege</a>"
            }
          ],
          "keys": [
            "Point cle <script>window.__xss_pwned=true</script>"
          ],
          "fl": [
            [
              "Recto <svg onload=\\"window.__xss_pwned=true\\"></svg>",
              "Verso <a href=\\"javascript:alert(1)\\">lien piege</a>"
            ]
          ],
          "synth": {
            "methods": [
              {
                "ifAsked": "Verifier securite XSS pack malveillant",
                "method": "Neutraliser <script>window.__xss_pwned=true</script> et <img src=\\"x\\" onerror=\\"window.__xss_pwned=true\\">",
                "trap": "Eviter <a href=\\"javascript:alert(1)\\">lien piege</a> et <svg onload=\\"window.__xss_pwned=true\\"></svg>"
              }
            ]
          },
          "qs": [
            {
              "t": "qcm",
              "tier": 1,
              "q": "Question test <img src=\\"x\\" onerror=\\"window.__xss_pwned=true\\">",
              "o": [
                "Choix A <script>window.__xss_pwned=true</script>",
                "Choix B <svg onload=\\"window.__xss_pwned=true\\"></svg>"
              ],
              "a": 0,
              "x": "Explication <a href=\\"javascript:alert(1)\\">lien piege</a>"
            }
          ]
        }
      ]
    }
  ]
}`;

  return rawJson;
}

export const CORRUPTED_SYNC_CODES: readonly string[] = [
  'INVALID',
  'CAP4E1:!!!not-base64!!!',
  'CAP4E1:AAAA',
  '',
  '   ',
  'CAP4E2:e30',
  'CAP4E1:eyJ2ZXJzaW9uIjox',
] as const;

export const MALFORMED_JSON_STRINGS: readonly string[] = [
  '{broken json',
  'null',
  '[]',
  '{"version":999}',
  '',
  '"plain-string"',
  '{"subjects":"not-an-array"}',
] as const;
