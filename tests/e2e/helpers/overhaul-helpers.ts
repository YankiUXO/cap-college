import { expect, test as base } from '@playwright/test';
import type { Dialog, Locator, Page } from '@playwright/test';
import { ROUTES, navigateByHash, openApp, setNotebookToggle } from './app';
import type { SubjectId } from './app';
import {
  attachRuntimeErrorGuard,
  attachZeroExternalNetworkGuard,
} from './network';
import type {
  RuntimeErrorGuard,
  ZeroExternalNetworkGuard,
} from './network';
import {
  getCurrentCardPhase,
  interactWithCurrentCard,
} from './session-driver';
import type { CardPhase } from './session-driver';

export interface OverhaulFixtures {
  runtimeGuard: RuntimeErrorGuard;
  networkGuard: ZeroExternalNetworkGuard;
}

export const test = base.extend<OverhaulFixtures>({
  runtimeGuard: async ({ page }, use) => {
    const guard = attachRuntimeErrorGuard(page);
    await use(guard);
    guard.detach();
  },
  networkGuard: async ({ page }, use) => {
    const guard = await attachZeroExternalNetworkGuard(page);
    await use(guard);
    await guard.detach();
  },
});

export type LanguageCode = 'en' | 'es' | 'fr';
export type LanguageTabId =
  | 'verbs'
  | 'grammar'
  | 'conjugation'
  | 'vocab'
  | 'audio'
  | 'writing';

export const ALL_LANGUAGE_TABS: readonly LanguageTabId[] = [
  'verbs',
  'grammar',
  'conjugation',
  'vocab',
  'audio',
  'writing',
] as const;

export const VISIBLE_LANGUAGE_TABS: Readonly<
  Record<LanguageCode, readonly LanguageTabId[]>
> = {
  en: ['verbs', 'grammar', 'vocab', 'audio', 'writing'],
  es: ['grammar', 'conjugation', 'vocab', 'audio', 'writing'],
  fr: ['grammar', 'conjugation', 'vocab', 'writing'],
};

export const HIDDEN_LANGUAGE_TABS: Readonly<
  Record<LanguageCode, readonly LanguageTabId[]>
> = {
  en: ['conjugation'],
  es: ['verbs'],
  fr: ['verbs', 'audio'],
};

export const FORBIDDEN_LOCAL_LEAK_REGEX =
  /(?:\b4[èe](?:me)?\s*2\b|\bIE\s*n°|\bDST\s*n°|\bDST\s+commun\b|trois\s+feuilles|Cours\s+Stan|ton\s+classeur|scan\s+original|cours\s+de\s+(?:la\s+)?classe|colonnes\s+(?:paires|impaires)|\bactivit[ée]\s*[123]\b)/i;

const FORBIDDEN_LOCAL_LEAK_GLOBAL_REGEX = new RegExp(
  FORBIDDEN_LOCAL_LEAK_REGEX.source,
  'gi',
);

export function findForbiddenLocalLeaks(text: string): string[] {
  const matches = text.match(FORBIDDEN_LOCAL_LEAK_GLOBAL_REGEX);
  return matches ? Array.from(matches) : [];
}

export function assertZeroForbiddenLocalLeaks(
  text: string,
  contextLabel: string,
): void {
  const leaks = findForbiddenLocalLeaks(text);
  expect(
    leaks,
    `Forbidden local class/handout references detected in ${contextLabel}: ${leaks.join(', ')}`,
  ).toEqual([]);
}

export const EXPLORER_TAB_COURS = /comprendre|cours|le[çc]on/i;
export const EXPLORER_TAB_FICHE = /fiche(?:\s+de\s+r[ée]vision)?/i;
export const EXPLORER_TAB_METHODS = /m[ée]thodes?/i;
export const EXPLORER_TAB_EXAMPLES = /exemples?/i;
export const EXPLORER_TAB_GLOSSARY =
  /glossaire|rep[èe]res|lexique|d[ée]finitions|flashcards/i;

// Word-bounded SRS rating buttons (excludes "Suivant", "Série suivante", "Sujet", "Résumé", "Résultats")
export const VOCAB_SRS_RATE_BTN_REGEX =
  /\bsu\b|acquis|facile|je\s+sais|\bbien\b|[àa]\s+revoir|difficile|oubli[ée]|je\s+ne\s+sais\s+pas/i;

// Vocab card reveal buttons (includes "Retourner")
export const VOCAB_REVEAL_BTN_REGEX =
  /voir\s+la\s+traduction|voir\s+la\s+r[ée]ponse|r[ée]v[ée]ler|retourner|afficher\s+la\s+(?:traduction|r[ée]ponse)/i;

// Strict word-bounded Faux-amis regex (excludes French homographs like attend/demand/assist/habit/ignore/record/rude/sale/stage/support/issue and bare tab headings)
export const FAUX_AMIS_CONTENT_REGEX =
  /que\s+signifie\s+r[ée]ellement|sens\s+r[ée]el|et\s+non|\b(?:actually|eventually|library|sensible|sympathetic|pretend|deceive|fabric|journey|novel|injury|physician|preservative|delay|gentle|money|photograph|currently|character|college|injure|introduce|petrol|proper|realize|schedule|sensitive|store|stranger|terrific|tissue)\b/i;

// Strict Spanish conjugation tokens (accented `tú` with Unicode letter lookarounds so French "tu" never matches; no bare "ir")
export const ES_CONJ_CONTENT_REGEX =
  /(?<![A-Za-zÀ-ÿ])(?:presente|indefinido|imperfecto|pret[ée]rito|futuro|condicional|subjuntivo|imperativo|yo|tú|nosotros|vosotros|ellos|hablar|comer|vivir|ser|estar|tener|hacer)(?![A-Za-zÀ-ÿ])/i;

// Strict French conjugation tense/pronoun-cue detector (matches 11/11 FR tenses & 3,960/3,960 FR prompts; 0 hits across entire conjugation-es.json)
export const FR_CONJ_TENSE_REGEX =
  /Pr[ée]sent\s+de\s+l['’]indicatif|\bImparfait\b|Pass[ée]\s+(?:simple|compos[ée])|Plus-que-parfait|Futur\s+(?:simple|ant[ée]rieur)|Conditionnel\s+(?:pr[ée]sent|pass[ée])|(?<!\+\s*)Subjonctif\s+pr[ée]sent|Imp[ée]ratif\s+pr[ée]sent|:\s*(?:je|j['’]|tu|nous|vous|ils\s*\/\s*elles)\s*___/i;

// Strict non-English grammar bleed detector (0/12 false hits on EN rules incl. en_passive "La voix passive"; catches ES & FR rules)
export const NON_EN_GRAMMAR_BLEED_REGEX =
  /ser\s*(?:vs|\/)\s*estar|por\s*(?:vs|\/)\s*para|voix\s+active\s+et\s+voix\s+passive|subordonn[ée]es|diphtongues|accord\s+du\s+participe|homophones\s+grammaticaux|figures\s+de\s+style/i;

// Strict Valeurs des temps drill prompt detector (matches 44/44 drill prompts, 0/6 FR memos, 0/11 FR tense descriptions)
export const VALEURS_DRILL_PROMPT_REGEX = /Dans\s+(?:la\s+r[ée]plique\s+)?«[^»]+»/i;

// Matches both "175 mots" and evaluateWordCountStatus() format "175/150–220 mots"
export function wordCountRegex(n: number): RegExp {
  return new RegExp(`\\b${n}(?:\\s*mots?|\\s*\\/\\s*\\d+)`, 'i');
}

// Exact evaluateWordCountStatus() semantic labels (no bare "objectif", "ok", "bon", "long")
export const WORD_COUNT_UNDER_REGEX =
  /trop\s+court|encore\s+\d+\s+mots?|insuffisant/i;
export const WORD_COUNT_OK_REGEX =
  /objectif\s+atteint|dans\s+la\s+cible|\bparfait\b|longueur\s+id[ée]ale|format\s+id[ée]al|\bvalid[ée]\b/i;
export const WORD_COUNT_OVER_REGEX =
  /trop\s+long|\d+\s+mots?\s+en\s+trop|d[ée]pass[ée]/i;

export const CONTROLE_BLANC_SUBJECT_REGEX: Readonly<Record<SubjectId | 'all', RegExp>> = {
  all: /\btout(?:es|s)?\b/i,
  maths: /\bmath/i,
  fr: /fran[çc]ais/i,
  phys: /physique/i,
  svt: /\bsvt\b/i,
  hg: /hist|hg[\s-]*emc/i,
  en: /anglais/i,
  es: /espagnol/i,
  tech: /techno/i,
};

export async function waitNextAnimationFrame(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => resolve());
        });
      }),
  );
}

export async function assertScrollAtTop(
  page: Page,
  maxScrollY = 16,
  message?: string,
): Promise<void> {
  await expect
    .poll(
      async () => page.evaluate(() => window.scrollY),
      {
        timeout: 5_000,
        message: message ?? `Expected window.scrollY <= ${maxScrollY}px`,
      },
    )
    .toBeLessThanOrEqual(maxScrollY);
}

export function getHomeShortcut(page: Page, labelRegex: RegExp): Locator {
  return page
    .getByTestId('app-shell')
    .locator('main button, main a')
    .filter({ hasText: labelRegex })
    .first();
}

export async function openExplorerChapter(
  page: Page,
  subjectId: SubjectId,
  chapterId: string,
): Promise<Locator> {
  const explorerVisible = await page
    .getByTestId('explorer-view')
    .isVisible()
    .catch(() => false);
  if (!explorerVisible) {
    await navigateByHash(page, ROUTES.explorer);
  }

  const openDetail = page.getByTestId('explorer-chapter-detail');
  if (await openDetail.isVisible().catch(() => false)) {
    const backBtn = openDetail.getByTestId('explorer-back-btn');
    await expect(backBtn).toBeVisible();
    await backBtn.click();
    await expect(openDetail).toBeHidden();
  }

  const subjectBtn = page.getByTestId(`explorer-subject-${subjectId}`);
  await expect(subjectBtn).toBeVisible();
  await subjectBtn.click();

  const chapterCard = page.locator(
    `[data-testid="explorer-chapter-card"][data-chapter-id="${chapterId}"]`,
  );
  if (!(await chapterCard.isVisible().catch(() => false))) {
    for (const shelfId of ['explorer-5e-shelf', 'explorer-annales-shelf']) {
      const shelf = page.getByTestId(shelfId);
      if (await shelf.isVisible().catch(() => false)) {
        const toggle = shelf.locator('button[aria-expanded="false"]').first();
        if (await toggle.isVisible().catch(() => false)) {
          await toggle.click();
        }
        if (await chapterCard.isVisible().catch(() => false)) break;
      }
    }
  }
  await expect(chapterCard).toBeVisible();
  await chapterCard.click();

  const detail = page.getByTestId('explorer-chapter-detail');
  await expect(detail).toBeVisible();
  return detail;
}

export async function clickExplorerTab(
  detail: Locator,
  labelRegex: RegExp,
): Promise<Locator> {
  const tabByRole = detail.getByRole('tab', { name: labelRegex }).first();
  if (await tabByRole.isVisible().catch(() => false)) {
    await tabByRole.click();
    return tabByRole;
  }
  const tablistBtn = detail
    .locator('[role="tablist"] button')
    .filter({ hasText: labelRegex })
    .first();
  if (await tablistBtn.isVisible().catch(() => false)) {
    await tablistBtn.click();
    return tablistBtn;
  }
  // 2-view Explorer mapping:
  // Methods & Worked Examples live inside "Comprendre le cours" (explorer-tab-cours);
  // Glossary, Timeline & Flashcards live inside "Fiche de révision" (explorer-tab-fiche).
  if (labelRegex === EXPLORER_TAB_METHODS || labelRegex === EXPLORER_TAB_EXAMPLES) {
    const coursTab = detail.getByTestId('explorer-tab-cours');
    if (await coursTab.isVisible().catch(() => false)) {
      await coursTab.click();
      return coursTab;
    }
  }
  if (labelRegex === EXPLORER_TAB_GLOSSARY || labelRegex === EXPLORER_TAB_FICHE) {
    const ficheTab = detail.getByTestId('explorer-tab-fiche');
    if (await ficheTab.isVisible().catch(() => false)) {
      await ficheTab.click();
      return ficheTab;
    }
  }
  const btn = detail.getByRole('button', { name: labelRegex }).first();
  await expect(
    btn,
    `Expected Explorer tab matching ${labelRegex} inside chapter detail`,
  ).toBeVisible();
  await btn.click();
  return btn;
}

/**
 * Reads text strictly from the method cards in the active Méthodes tab of
 * ExplorerView, excluding the chapter header (<h2>, theme, header CTA),
 * the 4-tab bar (notably the "Exemples" tab button), and `explorer-lab-container`.
 */
export async function readExplorerMethodsBodyText(
  detail: Locator,
): Promise<string> {
  return detail.evaluate((root) => {
    const stripExcluded = (container: Element): string => {
      const clone = container.cloneNode(true) as HTMLElement;
      clone
        .querySelectorAll(
          '[data-testid="explorer-lab-container"], [role="tablist"], [role="tab"]',
        )
        .forEach((el) => el.remove());
      return (clone.textContent ?? '').replace(/\s+/g, ' ').trim();
    };

    // Strategy 1: Active [role="tabpanel"] inside chapter detail
    const visibleTabPanels = Array.from(
      root.querySelectorAll('[role="tabpanel"]'),
    ).filter((el) => (el as HTMLElement).offsetParent !== null);
    if (visibleTabPanels.length > 0) {
      return visibleTabPanels
        .map((p) => stripExcluded(p))
        .join('\n')
        .trim();
    }

    // Strategy 2: Individual method cards anchored by per-method practice buttons
    const practiceBtns = Array.from(
      root.querySelectorAll('[data-testid="explorer-method-practice-btn"]'),
    ).filter((el) => (el as HTMLElement).offsetParent !== null);
    const methodBtns = practiceBtns;
    if (methodBtns.length > 0) {
      const cards = new Set<Element>();
      for (const btn of methodBtns) {
        let cur: Element | null = btn.parentElement;
        let bestCard: Element | null = null;
        while (cur && cur !== root) {
          const btnCount = cur.querySelectorAll(
            '[data-testid="explorer-method-practice-btn"]',
          ).length;
          if (btnCount === 1) {
            bestCard = cur;
            cur = cur.parentElement;
          } else {
            break;
          }
        }
        if (bestCard) cards.add(bestCard);
      }
      if (cards.size > 0) {
        return Array.from(cards)
          .map((c) => stripExcluded(c))
          .join('\n')
          .trim();
      }
    }

    // Strategy 3: Clone detail and strip header, lab container, tablist, and tab buttons
    const clone = root.cloneNode(true) as HTMLElement;
    clone
      .querySelectorAll(
        'h2, header, [data-testid="explorer-lab-container"], [role="tablist"], [role="tab"]',
      )
      .forEach((el) => el.remove());
    Array.from(clone.querySelectorAll('button')).forEach((btn) => {
      const txt = (btn.textContent ?? '').trim();
      if (
        /^[^\p{L}]*(?:comprendre|cours|le[çc]on|m[ée]thodes?|exemples?|glossaire|rep[èe]res)/iu.test(
          txt,
        )
      ) {
        btn.remove();
      }
    });
    return (clone.textContent ?? '').replace(/\s+/g, ' ').trim();
  });
}

export async function getControleBlancSubjectFilter(
  view: Locator,
  subjectOrRegex: SubjectId | 'all' | RegExp,
): Promise<Locator> {
  const labelRegex =
    subjectOrRegex instanceof RegExp
      ? subjectOrRegex
      : CONTROLE_BLANC_SUBJECT_REGEX[subjectOrRegex];
  const btn = view
    .locator('button:not([data-testid="controle-blanc-start-btn"])')
    .filter({
      hasText: labelRegex,
      hasNotText: /retour|d[ée]marrer|tous\s+les\s+contr[ôo]les/i,
    })
    .first();
  await expect(
    btn,
    `Expected ControleBlanc subject filter button matching ${labelRegex}`,
  ).toBeVisible();
  return btn;
}

export async function clickControleBlancSubjectFilter(
  view: Locator,
  subjectOrRegex: SubjectId | 'all' | RegExp,
): Promise<Locator> {
  const btn = await getControleBlancSubjectFilter(view, subjectOrRegex);
  await btn.click();
  return btn;
}

export async function openControleBlancById(
  page: Page,
  dstId: string,
): Promise<Locator> {
  const cbVisible = await page
    .getByTestId('controle-blanc-view')
    .isVisible()
    .catch(() => false);
  if (!cbVisible) {
    await navigateByHash(page, ROUTES.controleBlanc);
  }

  const view = page.getByTestId('controle-blanc-view');

  // If currently inside a DST (submitted or unsubmitted), return to catalog list first.
  const backToListBtn = view
    .getByRole('button', {
      name: /tous\s+les\s+contr[ôo]les\s+blancs|choisir\s+un\s+autre\s+sujet|retour.*(?:sujets|liste|contr[ôo]les)/i,
    })
    .first();
  if (await backToListBtn.isVisible().catch(() => false)) {
    await backToListBtn.click();
    await expect(page.getByTestId('controle-blanc-card').first()).toBeVisible();
  }

  const card = page.locator(
    `[data-testid="controle-blanc-card"][data-dst-id="${dstId}"]`,
  );

  // If filtered out by a search query or subject pill, clear search and reset to "Toutes"/"Tous".
  if (!(await card.isVisible().catch(() => false))) {
    const searchInput = view
      .locator('input[type="search"], input[placeholder*="Recherch" i]')
      .first();
    if (await searchInput.isVisible().catch(() => false)) {
      const currentQuery = await searchInput.inputValue().catch(() => '');
      if (currentQuery.length > 0) {
        await searchInput.fill('');
      }
    }

    const allBtn = view
      .locator('button:not([data-testid="controle-blanc-start-btn"])')
      .filter({
        hasText: /\btout(?:es|s)?\b/i,
        hasNotText: /contr[ôo]les\s+blancs|retour/i,
      })
      .first();
    if (await allBtn.isVisible().catch(() => false)) {
      await allBtn.click();
    }
  }

  await expect(card).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  const startBtn = card.getByTestId('controle-blanc-start-btn');
  await expect(startBtn).toBeVisible();
  await startBtn.click();

  await expect(page.getByTestId('controle-blanc-submit-btn')).toBeVisible();
  return view;
}

export async function assertControleBlancTimerActivates(
  view: Locator,
): Promise<void> {
  const timerBtn = view
    .locator('button:not([data-testid="controle-blanc-start-btn"])')
    .filter({
      hasText:
        /chrono|minuteur|minuterie|⏱|d[ée]marrer\s+le\s+(?:chrono|minuteur)/i,
    })
    .first();
  await expect(
    timerBtn,
    'Expected optional timer/chrono button inside active ControleBlanc',
  ).toBeVisible();
  await timerBtn.click();

  await expect
    .poll(
      async () => {
        const text = await view.innerText();
        const hasClock = /\b\d{1,2}\s*:\s*\d{2}\b/.test(text);
        const hasRunningBtn = await view
          .getByRole('button', {
            name: /pause|arr[êe]ter|stop|masquer\s+le\s+chrono/i,
          })
          .first()
          .isVisible()
          .catch(() => false);
        return hasClock || hasRunningBtn;
      },
      {
        timeout: 5_000,
        message:
          'Expected clicking timer button to display MM:SS countdown or Pause/Arrêter control',
      },
    )
    .toBe(true);
}

/**
 * Sets every interactive essay rubric criterion control in ControleBlancView
 * to its maximum score. Supports ranges, numeric rubric inputs (max <= 10),
 * selects with numeric score options, radio groups, and point button groups
 * (e.g. "4", "4 pts", "4/4", "4 / 4") without short-circuiting on timer inputs.
 */
export async function fillEssayRubricMaxScores(view: Locator): Promise<number> {
  let applied = 0;

  // 1. Range / rubric-only numeric inputs (exclude timer/search controls; rubric max is always 1..10)
  const numericInputs = view.locator('input[type="range"], input[type="number"]');
  const numCount = await numericInputs.count();
  for (let i = 0; i < numCount; i += 1) {
    const input = numericInputs.nth(i);
    if (!(await input.isVisible().catch(() => false))) continue;
    const typeAttr = (await input.getAttribute('type')) ?? '';
    const meta = [
      (await input.getAttribute('aria-label')) ?? '',
      (await input.getAttribute('name')) ?? '',
      (await input.getAttribute('placeholder')) ?? '',
    ].join(' ');
    if (/chrono|timer|minute|temps|recherch/i.test(meta)) continue;

    const maxAttr = await input.getAttribute('max');
    const maxVal = maxAttr !== null ? Number(maxAttr) : NaN;
    if (typeAttr === 'number' && (!Number.isFinite(maxVal) || maxVal <= 0 || maxVal > 10)) {
      continue;
    }
    if (typeAttr === 'range' && Number.isFinite(maxVal) && maxVal > 10) {
      continue;
    }
    const targetVal = Number.isFinite(maxVal) && maxVal > 0 ? String(maxVal) : '3';
    await input.fill(targetVal);
    await input.dispatchEvent('change');
    applied += 1;
  }

  // 2. Rubric <select> controls (options representing numeric scores 0..10)
  if (applied === 0) {
    const selects = view.locator('select');
    const sCount = await selects.count();
    for (let i = 0; i < sCount; i += 1) {
      const sel = selects.nth(i);
      if (!(await sel.isVisible().catch(() => false))) continue;
      const options = await sel.locator('option').evaluateAll((opts) =>
        opts.map((o, idx) => ({
          idx,
          value: (o as HTMLOptionElement).value,
          text: (o.textContent ?? '').trim(),
        })),
      );
      const numericOpts = options.filter((o) =>
        /^\s*(?:[0-9]|10)(?:\s*(?:pts?|\/\s*(?:[1-9]|10)))?\s*$/i.test(o.text) ||
        /^\s*(?:[0-9]|10)\s*$/.test(o.value),
      );
      if (numericOpts.length >= 2) {
        const best = numericOpts.reduce((acc, cur) => {
          const curNum = Number.parseFloat(cur.text) || Number.parseFloat(cur.value) || 0;
          const accNum = Number.parseFloat(acc.text) || Number.parseFloat(acc.value) || 0;
          return curNum >= accNum ? cur : acc;
        }, numericOpts[0]!);
        await sel.selectOption({ index: best.idx });
        applied += 1;
      }
    }
  }

  // 3. Rubric <input type="radio"> groups (numeric score values 0..10)
  if (applied === 0) {
    const radios = view.locator('input[type="radio"]:visible:enabled');
    const rCount = await radios.count();
    if (rCount > 0) {
      const groups = new Map<string, Array<{ idx: number; score: number }>>();
      for (let i = 0; i < rCount; i += 1) {
        const radio = radios.nth(i);
        const name = (await radio.getAttribute('name')) ?? `anon-${i}`;
        const val = ((await radio.getAttribute('value')) ?? '').trim();
        const score = Number.parseFloat(val);
        if (!Number.isFinite(score) || score < 0 || score > 10) continue;
        const list = groups.get(name) ?? [];
        list.push({ idx: i, score });
        groups.set(name, list);
      }
      for (const list of groups.values()) {
        if (list.length < 2) continue;
        const best = list.reduce((a, b) => (b.score >= a.score ? b : a), list[0]!);
        await radios.nth(best.idx).check();
        applied += 1;
      }
    }
  }

  // 4. Rubric point <button> groups ("4", "4 pts", "4/4", "4 / 4") grouped by immediate parent
  if (applied === 0) {
    const chosenIndices = await view.evaluate((root) => {
      const btns = Array.from(
        root.querySelectorAll('button:not([data-testid="controle-blanc-submit-btn"])'),
      ).filter((b) => {
        const el = b as HTMLButtonElement;
        return !el.disabled && el.offsetParent !== null;
      });
      const groups = new Map<Element, Array<{ idx: number; score: number }>>();
      btns.forEach((b, idx) => {
        const txt = (b.textContent ?? '').trim();
        const m = txt.match(/^([1-5])(?:\s*\/\s*[1-5])?(?:\s*pts?)?$/i);
        if (!m) return;
        const parent = b.parentElement;
        if (!parent) return;
        const list = groups.get(parent) ?? [];
        list.push({ idx, score: Number.parseInt(m[1]!, 10) });
        groups.set(parent, list);
      });
      const winners: number[] = [];
      for (const list of groups.values()) {
        const best = list.reduce((a, b) => (b.score >= a.score ? b : a), list[0]!);
        winners.push(best.idx);
      }
      return winners;
    });

    if (chosenIndices.length > 0) {
      const allCandidateBtns = view.locator(
        'button:not([data-testid="controle-blanc-submit-btn"]):visible:enabled',
      );
      for (const idx of chosenIndices) {
        await allCandidateBtns.nth(idx).click();
        applied += 1;
      }
    }
  }

  expect(
    applied,
    'Expected interactive essay rubric score controls (ranges, numeric inputs, selects, radios, or point buttons) in ControleBlancView',
  ).toBeGreaterThanOrEqual(1);
  return applied;
}

/**
 * Extracts per-gap expected cloze answers in gap-number order from graded
 * feedback text using 2-pass priority:
 *  - Pass 1 (explicit markers): always prefers explicit `attendu` / `corrigé` /
 *    `→` markers over any preceding student-answer guillemets (e.g.
 *    `"Trou 1 : « mauvais_mot » → attendu : « went »"` -> `"went"`).
 *  - Pass 2 (compact fallback): only populates gap IDs not matched in Pass 1
 *    for compact colon-guillemet outputs (e.g. `"Trou 1 : « went »"`).
 */
export function extractClozeExpectedWords(text: string): string[] {
  const byGap = new Map<string, string>();
  const recordMatch = (
    gapId: string | undefined,
    quoted: string | undefined,
    bare: string | undefined,
  ): void => {
    let raw = (quoted ?? bare ?? '').trim();
    if (quoted) {
      raw = (raw.split(/\s*(?:\/|\||\bou\b)\s*/i)[0] ?? '').trim();
    }
    raw = raw.replace(/[.,;:!?)]+$/, '').trim();
    if (
      gapId &&
      raw &&
      !/^(?:attendu|corrig[ée]|trou|r[ée]ponse)$/i.test(raw) &&
      !byGap.has(gapId)
    ) {
      byGap.set(gapId, raw);
    }
  };

  // Pass 1: explicit marker priority (attendu / corrigé / →)
  const explicitRe =
    /(?:trou\s*\(?(\d+)\)?|#(\d+)|\((\d+)\)|(?:^|\n)\s*(\d+)[.)](?=\s))[^#\n]*?(?:→\s*)?(?:(?:r[ée]ponse\s+attendue|attendu|corrig[ée])\s*:?\s*|→\s*)(?:[«"“‘]\s*([^»"”’\n]{1,60}?)\s*[»"”’]|([A-Za-zÀ-ÿ0-9'’\-]+(?:[ ](?!(?:trou\b|attendu\b|corrig[ée]\b))[A-Za-zÀ-ÿ0-9'’\-]+){0,3}))/gi;
  let m: RegExpExecArray | null;
  while ((m = explicitRe.exec(text)) !== null) {
    recordMatch(m[1] ?? m[2] ?? m[3] ?? m[4], m[5], m[6]);
  }

  // Pass 2: compact colon-guillemet fallback ONLY for gap indices not yet in byGap
  const compactQuotedRe =
    /(?:trou\s*\(?(\d+)\)?|#(\d+)|\((\d+)\)|(?:^|\n)\s*(\d+)[.)](?=\s))(?![^#\n:]*\bta\s+r[ée]ponse\b)[^#\n:]*?:\s*(?=[«"“‘])(?:[«"“‘]\s*([^»"”’\n]{1,60}?)\s*[»"”’])/gi;
  while ((m = compactQuotedRe.exec(text)) !== null) {
    recordMatch(m[1] ?? m[2] ?? m[3] ?? m[4], m[5], undefined);
  }

  return [...byGap.entries()]
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([, word]) => word);
}

/**
 * Reads the graded feedback text for a cloze question in ControleBlancView
 * by walking up from the cloze `[data-testid="card-input-area"]` to its
 * enclosing question card (which wraps BOTH `<QuestionInput>` and the sibling
 * `result.details[idx]` per-gap feedback box), falling back to `view.innerText()`.
 */
export async function readClozeGradedFeedbackText(
  view: Locator,
): Promise<string> {
  const clozeInputArea = view
    .locator('[data-testid="card-input-area"]')
    .filter({ has: view.locator('input[aria-label^="Trou"]') })
    .first();

  if (await clozeInputArea.isVisible().catch(() => false)) {
    for (const depth of [1, 2] as const) {
      const card = clozeInputArea.locator(
        `xpath=ancestor::*[self::div or self::article or self::section][${depth}]`,
      );
      if ((await card.count()) === 0) break;
      const isRootView = await card
        .evaluate(
          (el) => el.getAttribute('data-testid') === 'controle-blanc-view',
        )
        .catch(() => false);
      if (isRootView) break;
      if (await card.isVisible().catch(() => false)) {
        const cardText = await card.innerText();
        if (extractClozeExpectedWords(cardText).length > 0) {
          return cardText;
        }
      }
    }
  }
  return view.innerText();
}

const LANGUAGE_BUTTON_REGEX: Record<LanguageCode, RegExp> = {
  en: /anglais/i,
  es: /espagnol/i,
  fr: /fran[çc]ais/i,
};

export async function switchLanguageAtelier(
  page: Page,
  lang: LanguageCode,
  tab: LanguageTabId,
): Promise<Locator> {
  const languesView = page.getByTestId('langues-view');
  if (!(await languesView.isVisible().catch(() => false))) {
    await navigateByHash(page, ROUTES.langues);
  }
  await expect(languesView).toBeVisible();

  const langBtn = languesView
    .getByRole('button', { name: LANGUAGE_BUTTON_REGEX[lang] })
    .first();
  await expect(langBtn).toBeVisible();
  await langBtn.click();

  if (!VISIBLE_LANGUAGE_TABS[lang].includes(tab)) {
    throw new Error(
      `Tab "${tab}" is hidden for language "${lang}" under F09 (visible: ${VISIBLE_LANGUAGE_TABS[lang].join(', ')})`,
    );
  }

  // F09 invariant: only language-relevant lang-tab-* buttons are visible; irrelevant ones are hidden.
  for (const tabId of VISIBLE_LANGUAGE_TABS[lang]) {
    await expect(page.getByTestId(`lang-tab-${tabId}`)).toBeVisible();
  }
  for (const hiddenTabId of HIDDEN_LANGUAGE_TABS[lang]) {
    await expect(page.getByTestId(`lang-tab-${hiddenTabId}`)).toHaveCount(0);
  }

  const tabBtn = page.getByTestId(`lang-tab-${tab}`);
  await tabBtn.click();
  await expect(tabBtn).toHaveAttribute('aria-pressed', 'true');
  return languesView;
}

/**
 * Reads active Language Atelier tab panel text while strictly excluding
 * the top header ("Ateliers Langues (4e)"), language switcher buttons
 * ("Anglais"/"Espagnol"/"Français"), and the 6 `lang-tab-*` buttons.
 * When `excludeTables` is true, also strips `<table>` (and `<details>` containing `<table>`).
 */
export async function getLanguageTabPanelText(
  view: Locator,
  options?: { excludeTables?: boolean },
): Promise<string> {
  const excludeTables = Boolean(options?.excludeTables);
  return view.evaluate((root, skipTables) => {
    const extractText = (el: Element, detached = false): string => {
      if (!skipTables && !detached) {
        return ((el as HTMLElement).innerText ?? '').trim();
      }
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const parts: string[] = [];
      let node: Node | null;
      while ((node = walker.nextNode()) !== null) {
        const parent = node.parentElement;
        if (!parent) continue;
        if (skipTables) {
          if (parent.closest('table')) continue;
          const parentDetails = parent.closest('details');
          if (parentDetails && parentDetails.querySelector('table')) continue;
        }
        if (!detached && (parent as HTMLElement).offsetParent === null) continue;
        const val = (node.nodeValue ?? '').trim();
        if (val) parts.push(val);
      }
      return parts.join(' ').trim();
    };

    // 1. Visible [role="tabpanel"]
    const tabPanels = Array.from(root.querySelectorAll('[role="tabpanel"]')).filter(
      (el) => (el as HTMLElement).offsetParent !== null,
    );
    if (tabPanels.length > 0) {
      return tabPanels
        .map((el) => extractText(el))
        .join('\n')
        .trim();
    }

    // 2. Walk upward from the first visible lang-tab-* to the full tab bar, then collect following siblings
    const firstLangTab = root.querySelector('[data-testid^="lang-tab-"]');
    const expectedTabCount = root.querySelectorAll('[data-testid^="lang-tab-"]').length;
    if (firstLangTab && expectedTabCount > 0) {
      let tabBar: Element | null = firstLangTab.parentElement;
      while (
        tabBar &&
        tabBar !== root &&
        tabBar.querySelectorAll('[data-testid^="lang-tab-"]').length < expectedTabCount
      ) {
        tabBar = tabBar.parentElement;
      }
      let cur: Element | null = tabBar;
      while (cur && cur !== root) {
        const followingTexts: string[] = [];
        let sib = cur.nextElementSibling;
        while (sib) {
          if ((sib as HTMLElement).offsetParent !== null) {
            const txt = extractText(sib);
            if (txt) followingTexts.push(txt);
          }
          sib = sib.nextElementSibling;
        }
        if (followingTexts.length > 0) {
          return followingTexts.join('\n').trim();
        }
        cur = cur.parentElement;
      }
    }

    // 3. Visible <section> elements that do NOT wrap the tab bar
    const sections = Array.from(root.querySelectorAll('section')).filter(
      (sec) =>
        (sec as HTMLElement).offsetParent !== null &&
        !sec.querySelector('[data-testid^="lang-tab-"]'),
    );
    if (sections.length > 0) {
      return sections
        .map((el) => extractText(el))
        .join('\n')
        .trim();
    }

    // 4. Final safety net: clone root and strip h1, header, lang-tab bar, and language switcher buttons
    const clone = root.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('h1').forEach((el) => el.remove());
    clone.querySelectorAll('header').forEach((hdr) => {
      if (
        !hdr.querySelector('input, textarea, select, table') &&
        /ateliers?\s+langues/i.test(hdr.textContent ?? '')
      ) {
        hdr.remove();
      }
    });
    const cloneFirstTab = clone.querySelector('[data-testid^="lang-tab-"]');
    const cloneTabCount = clone.querySelectorAll('[data-testid^="lang-tab-"]').length;
    if (cloneFirstTab && cloneTabCount > 0) {
      let bar: Element | null = cloneFirstTab.parentElement;
      while (
        bar &&
        bar !== clone &&
        bar.querySelectorAll('[data-testid^="lang-tab-"]').length < cloneTabCount
      ) {
        bar = bar.parentElement;
      }
      if (
        bar &&
        bar !== clone &&
        !bar.querySelector('input, textarea, select, table, article, h2, h3, p') &&
        bar.children.length > 0 &&
        Array.from(bar.children).every(
          (child) =>
            child.matches('[data-testid^="lang-tab-"]') ||
            child.querySelector('[data-testid^="lang-tab-"]') !== null,
        )
      ) {
        bar.remove();
      }
    }
    clone
      .querySelectorAll('[data-testid^="lang-tab-"]')
      .forEach((el) => el.remove());
    const switcherBtns = Array.from(clone.querySelectorAll('button')).filter(
      (b) =>
        /^\s*(?:🇬🇧|🇪🇸|🇫🇷)?\s*(?:anglais|espagnol|fran[çc]ais)\s*$/i.test(
          b.textContent ?? '',
        ),
    );
    if (switcherBtns.length >= 2) {
      switcherBtns.forEach((b) => b.remove());
    }
    return extractText(clone, true);
  }, excludeTables);
}

/**
 * Determines whether a collapsible toggle (`<summary>`, `<button>`, or `[role="tab"]`)
 * is currently collapsed/inactive so tests never accidentally close an already-open
 * `<details open>` accordion or `"Masquer..."` toggle.
 */
export async function isToggleCollapsed(toggle: Locator): Promise<boolean> {
  return toggle.evaluate((el) => {
    if (el.tagName.toUpperCase() === 'SUMMARY') {
      const details = el.closest('details');
      return details ? !details.open : true;
    }
    const ariaExpanded = el.getAttribute('aria-expanded');
    if (ariaExpanded === 'true') return false;
    if (ariaExpanded === 'false') return true;
    if (
      el.getAttribute('aria-pressed') === 'true' ||
      el.getAttribute('aria-selected') === 'true'
    ) {
      return false;
    }
    const text = (el.textContent ?? '').trim();
    if (/masquer|fermer|cacher|r[ée]duire/i.test(text)) {
      return false;
    }
    return true;
  });
}

/**
 * Search-box-safe drill text inputs inside LanguageAteliersView.
 */
export function getAtelierDrillTextInputs(view: Locator): Locator {
  return view.locator(
    'input:not([type]):not([placeholder*="Recherch" i]):not([aria-label*="Recherch" i]):not([name*="search" i]), ' +
      'input[type="text"]:not([placeholder*="Recherch" i]):not([aria-label*="Recherch" i]):not([name*="search" i])',
  );
}

/**
 * Clicks a sub-mode button or `[role="tab"]` inside LanguageAteliersView
 * while excluding the 6 top-level `lang-tab-*` buttons.
 */
export async function clickAtelierSubMode(
  view: Locator,
  labelRegex: RegExp,
): Promise<Locator> {
  const ctrl = view
    .locator(
      'button:not([data-testid^="lang-tab-"]), [role="tab"]:not([data-testid^="lang-tab-"])',
    )
    .filter({ hasText: labelRegex })
    .first();
  await expect(
    ctrl,
    `Expected Language Atelier sub-mode control matching ${labelRegex}`,
  ).toBeVisible();
  await ctrl.click();
  return ctrl;
}

/**
 * Walks upward from a single `Faux` button to the innermost ancestor card
 * containing strictly 1 `Faux` button AND the exercise prompt text (> 25 chars).
 */
export async function findInnermostTfCard(
  fauxBtn: Locator,
): Promise<Locator | null> {
  for (let depth = 1; depth <= 6; depth += 1) {
    const anc = fauxBtn.locator(
      `xpath=ancestor::*[self::article or self::section or self::li or self::div][${depth}]`,
    );
    if ((await anc.count()) === 0) break;
    const fauxCount = await anc.getByRole('button', { name: /^faux$/i }).count();
    if (fauxCount !== 1) break;
    const text = (await anc.innerText()).trim();
    if (text.length > 25) {
      return anc;
    }
  }
  return null;
}

export async function selectSlowAudioRate075(view: Locator): Promise<void> {
  const slowBtn = view
    .locator('button:not([data-testid^="lang-tab-"])')
    .filter({ hasText: /0[.,]75/i })
    .first();
  if (await slowBtn.isVisible().catch(() => false)) {
    await slowBtn.click();
    return;
  }
  const selects = view.locator('select');
  const sCount = await selects.count();
  for (let i = 0; i < sCount; i += 1) {
    const sel = selects.nth(i);
    const opt = sel.locator('option').filter({ hasText: /0[.,]75/i }).first();
    if ((await opt.count()) > 0) {
      const val = await opt.getAttribute('value');
      if (val !== null) {
        await sel.selectOption(val);
        return;
      }
    }
  }
  throw new Error('Expected a 0,75× audio speed button or <select> option (F17)');
}

// ============================================================================
// French Present-Tense Conjugation Helpers (Verified 240/240 across all 60 verbs)
// ============================================================================

export const FR_CONJ_PRIMARY_RE =
  /Conjugue\s*[«"]\s*([a-zà-ÿ'’\s-]+?)\s*[»"]\s+au\s+Pr[ée]sent(?:\s+de\s+l['’]indicatif)?\s*:\s*(j['’]|je|tu|nous|vous)(?=\s|_|[^a-zà-ÿ]|$)/i;

export const FR_CONJ_COMPACT_RE =
  /([a-zà-ÿ'’ -]{3,25}?)\s*[—–\-·]\s*Pr[ée]sent(?:\s+de\s+l['’]indicatif)?[\s(·:-]+(j['’]|je|tu|nous|vous)(?=\s|\)|_|[^a-zà-ÿ]|$)/i;

const FR_PRESENT_IRREGULAR: Readonly<
  Record<string, readonly [string, string, string, string, string, string]>
> = {
  être: ['suis', 'es', 'est', 'sommes', 'êtes', 'sont'],
  avoir: ['ai', 'as', 'a', 'avons', 'avez', 'ont'],
  aller: ['vais', 'vas', 'va', 'allons', 'allez', 'vont'],
  faire: ['fais', 'fais', 'fait', 'faisons', 'faites', 'font'],
  dire: ['dis', 'dis', 'dit', 'disons', 'dites', 'disent'],
  pouvoir: ['peux', 'peux', 'peut', 'pouvons', 'pouvez', 'peuvent'],
  vouloir: ['veux', 'veux', 'veut', 'voulons', 'voulez', 'veulent'],
  savoir: ['sais', 'sais', 'sait', 'savons', 'savez', 'savent'],
  voir: ['vois', 'vois', 'voit', 'voyons', 'voyez', 'voient'],
  venir: ['viens', 'viens', 'vient', 'venons', 'venez', 'viennent'],
  prendre: ['prends', 'prends', 'prend', 'prenons', 'prenez', 'prennent'],
  mettre: ['mets', 'mets', 'met', 'mettons', 'mettez', 'mettent'],
  lire: ['lis', 'lis', 'lit', 'lisons', 'lisez', 'lisent'],
  écrire: ['écris', 'écris', 'écrit', 'écrivons', 'écrivez', 'écrivent'],
  partir: ['pars', 'pars', 'part', 'partons', 'partez', 'partent'],
  sortir: ['sors', 'sors', 'sort', 'sortons', 'sortez', 'sortent'],
  dormir: ['dors', 'dors', 'dort', 'dormons', 'dormez', 'dorment'],
  devoir: ['dois', 'dois', 'doit', 'devons', 'devez', 'doivent'],
  boire: ['bois', 'bois', 'boit', 'buvons', 'buvez', 'boivent'],
  croire: ['crois', 'crois', 'croit', 'croyons', 'croyez', 'croient'],
  connaître: ['connais', 'connais', 'connaît', 'connaissons', 'connaissez', 'connaissent'],
  tenir: ['tiens', 'tiens', 'tient', 'tenons', 'tenez', 'tiennent'],
  suivre: ['suis', 'suis', 'suit', 'suivons', 'suivez', 'suivent'],
  vivre: ['vis', 'vis', 'vit', 'vivons', 'vivez', 'vivent'],
  courir: ['cours', 'cours', 'court', 'courons', 'courez', 'courent'],
  mourir: ['meurs', 'meurs', 'meurt', 'mourons', 'mourez', 'meurent'],
  ouvrir: ['ouvre', 'ouvres', 'ouvre', 'ouvrons', 'ouvrez', 'ouvrent'],
  offrir: ['offre', 'offres', 'offre', 'offrons', 'offrez', 'offrent'],
  recevoir: ['reçois', 'reçois', 'reçoit', 'recevons', 'recevez', 'reçoivent'],
  envoyer: ['envoie', 'envoies', 'envoie', 'envoyons', 'envoyez', 'envoient'],
  appeler: ['appelle', 'appelles', 'appelle', 'appelons', 'appelez', 'appellent'],
  jeter: ['jette', 'jettes', 'jette', 'jetons', 'jetez', 'jettent'],
  payer: ['paie', 'paies', 'paie', 'payons', 'payez', 'paient'],
  préférer: ['préfère', 'préfères', 'préfère', 'préférons', 'préférez', 'préfèrent'],
  haïr: ['hais', 'hais', 'hait', 'haïssons', 'haïssez', 'haïssent'],
  craindre: ['crains', 'crains', 'craint', 'craignons', 'craignez', 'craignent'],
  peindre: ['peins', 'peins', 'peint', 'peignons', 'peignez', 'peignent'],
  résoudre: ['résous', 'résous', 'résout', 'résolvons', 'résolvez', 'résolvent'],
  'se lever': ['me lève', 'te lèves', 'se lève', 'nous levons', 'vous levez', 'se lèvent'],
  "s'asseoir": [
    "m'assieds",
    "t'assieds",
    "s'assied",
    'nous asseyons',
    'vous asseyez',
    "s'asseyent",
  ],
};

const FR_FINIR_VERBS: ReadonlySet<string> = new Set([
  'finir',
  'choisir',
  'réussir',
  'agir',
  'grandir',
  'réfléchir',
  'remplir',
  'obéir',
  'bâtir',
  'rougir',
]);

const FR_ASPIRATED_H_VERBS: ReadonlySet<string> = new Set(['hurler', 'haïr']);

export function conjugateFrPresentWithPronoun(
  verbRaw: string,
  pronounRaw: string,
): string | null {
  const verb = verbRaw.trim().toLowerCase().replace(/’/g, "'");
  const pron = pronounRaw.trim().toLowerCase().replace(/’/g, "'");
  let personIdx = -1;
  let canonicalPron = '';
  if (pron === 'je' || pron === "j'") {
    personIdx = 0;
    canonicalPron = 'je';
  } else if (pron === 'tu') {
    personIdx = 1;
    canonicalPron = 'tu';
  } else if (pron === 'nous') {
    personIdx = 3;
    canonicalPron = 'nous';
  } else if (pron === 'vous') {
    personIdx = 4;
    canonicalPron = 'vous';
  } else {
    return null;
  }

  let form: string | null = null;
  const irr = FR_PRESENT_IRREGULAR[verb];
  if (irr) {
    form = irr[personIdx] ?? null;
  } else if (FR_FINIR_VERBS.has(verb)) {
    const stem = verb.slice(0, -2);
    const endings = ['is', 'is', 'it', 'issons', 'issez', 'issent'] as const;
    form = `${stem}${endings[personIdx]!}`;
  } else if (verb.endsWith('er') && verb !== 'aller') {
    const stem = verb.slice(0, -2);
    const endings = ['e', 'es', 'e', 'ons', 'ez', 'ent'] as const;
    let ending: string = endings[personIdx]!;
    let adjustedStem = stem;
    if (personIdx === 3 && stem.endsWith('g')) {
      ending = 'eons';
    } else if (personIdx === 3 && stem.endsWith('c')) {
      adjustedStem = `${stem.slice(0, -1)}ç`;
    }
    form = `${adjustedStem}${ending}`;
  } else if (
    verb.endsWith('dre') &&
    !verb.endsWith('indre') &&
    !verb.endsWith('soudre')
  ) {
    const stem = verb.slice(0, -2);
    const endings = ['s', 's', '', 'ons', 'ez', 'ent'] as const;
    form = `${stem}${endings[personIdx]!}`;
  }

  if (!form) return null;
  const startsWithVowelOrSilentH =
    /^[aeiouâêîôûéèëïü]/i.test(form) ||
    (/^h/i.test(form) && !FR_ASPIRATED_H_VERBS.has(verb));
  if (personIdx === 0 && startsWithVowelOrSilentH) {
    return `j'${form}`;
  }
  return `${canonicalPron} ${form}`;
}

export async function selectFrPresentTense(view: Locator): Promise<void> {
  const selects = view.locator('select');
  const sCount = await selects.count();
  for (let i = 0; i < sCount; i += 1) {
    const sel = selects.nth(i);
    if ((await sel.locator('option[value="present"]').count()) > 0) {
      await sel.selectOption('present');
      return;
    }
    const presentOpt = sel
      .locator('option')
      .filter({ hasText: /^pr[ée]sent(?:\s+de\s+l['’]indicatif)?$/i })
      .first();
    if ((await presentOpt.count()) > 0) {
      const val = await presentOpt.getAttribute('value');
      if (val !== null) {
        await sel.selectOption(val);
        return;
      }
    }
  }
  const presentBtn = view
    .locator(
      'button:not([data-testid^="lang-tab-"]), [role="tab"]:not([data-testid^="lang-tab-"])',
    )
    .filter({ hasText: /^pr[ée]sent(?:\s+de\s+l['’]indicatif)?$/i })
    .first();
  if (await presentBtn.isVisible().catch(() => false)) {
    await presentBtn.click();
  }
}

export async function findConjugationDrillRow(
  input: Locator,
): Promise<Locator | null> {
  for (let depth = 1; depth <= 5; depth += 1) {
    const anc = input.locator(
      `xpath=ancestor::*[self::article or self::section or self::li or self::div][${depth}]`,
    );
    if ((await anc.count()) === 0) break;
    const inputCount = await getAtelierDrillTextInputs(anc).count();
    if (inputCount !== 1) break;
    const txt = await anc.innerText();
    if (/[«"]|Conjugue|—|___/i.test(txt)) {
      return anc;
    }
  }
  return null;
}

export interface MockSpeechVoice {
  name: string;
  lang: string;
  default?: boolean;
  localService?: boolean;
  voiceURI?: string;
}

const DEFAULT_MOCK_VOICES: readonly MockSpeechVoice[] = [
  { name: 'Mock English UK', lang: 'en-GB', default: true, localService: true },
  { name: 'Mock Spanish ES', lang: 'es-ES', default: false, localService: true },
  { name: 'Mock French FR', lang: 'fr-FR', default: false, localService: true },
];

export async function installMockSpeechVoices(
  page: Page,
  voices: readonly MockSpeechVoice[] = DEFAULT_MOCK_VOICES,
): Promise<void> {
  await page.addInitScript((serializedVoices: readonly MockSpeechVoice[]) => {
    const spoken: Array<{ text: string; lang: string; rate: number }> = [];
    (
      window as unknown as {
        __mockSpokenUtterances?: Array<{
          text: string;
          lang: string;
          rate: number;
        }>;
      }
    ).__mockSpokenUtterances = spoken;

    const mockVoices = serializedVoices.map((v) => ({
      name: v.name,
      lang: v.lang,
      default: Boolean(v.default),
      localService: v.localService ?? true,
      voiceURI: v.voiceURI ?? v.name,
    }));

    class MockSpeechSynthesisUtterance {
      text: string;
      lang = '';
      rate = 1;
      pitch = 1;
      volume = 1;
      voice: unknown = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(text = '') {
        this.text = text;
      }
    }

    const mockSynth = {
      speaking: false,
      pending: false,
      paused: false,
      onvoiceschanged: null as (() => void) | null,
      getVoices: () => mockVoices,
      speak: (utterance: {
        text?: string;
        lang?: string;
        rate?: number;
        onend?: (() => void) | null;
      }) => {
        spoken.push({
          text: String(utterance?.text ?? ''),
          lang: String(utterance?.lang ?? ''),
          rate: Number(utterance?.rate ?? 1),
        });
        if (typeof utterance?.onend === 'function') {
          setTimeout(() => utterance.onend?.(), 10);
        }
      },
      cancel: () => {
        mockSynth.speaking = false;
      },
      pause: () => {
        mockSynth.paused = true;
      },
      resume: () => {
        mockSynth.paused = false;
      },
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => true,
    };

    try {
      Object.defineProperty(window, 'SpeechSynthesisUtterance', {
        configurable: true,
        writable: true,
        value: MockSpeechSynthesisUtterance,
      });
      Object.defineProperty(window, 'speechSynthesis', {
        configurable: true,
        writable: true,
        value: mockSynth,
      });
    } catch {
      // Ignore if environment freezes globals.
    }
  }, voices);
}

export async function readIdbMetaKey<T = unknown>(
  page: Page,
  key: string,
): Promise<T | undefined> {
  return page.evaluate(async (targetKey: string) => {
    if (!('indexedDB' in window)) return undefined;
    return new Promise<unknown>((resolve) => {
      let settled = false;
      let timer = 0;
      const done = (val: unknown) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(val);
        }
      };
      timer = window.setTimeout(() => done(undefined), 2000);
      const req = indexedDB.open('cap_college_db');
      req.onerror = () => done(undefined);
      req.onblocked = () => done(undefined);
      req.onupgradeneeded = () => {
        // Do not accidentally initialize an empty DB during a read probe.
        try {
          req.transaction?.abort();
        } catch {
          // Ignore
        }
        done(undefined);
      };
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('meta')) {
          db.close();
          done(undefined);
          return;
        }
        try {
          const tx = db.transaction('meta', 'readonly');
          const store = tx.objectStore('meta');
          const getReq = store.get(targetKey);
          getReq.onerror = () => {
            db.close();
            done(undefined);
          };
          getReq.onsuccess = () => {
            const row = getReq.result as
              | { key?: string; value?: unknown }
              | undefined;
            db.close();
            done(row ? row.value : undefined);
          };
        } catch {
          db.close();
          done(undefined);
        }
      };
    });
  }, key) as Promise<T | undefined>;
}

export async function waitForIdbMetaKey<T = unknown>(
  page: Page,
  key: string,
  predicate: (value: T | undefined) => boolean,
  options?: { timeout?: number; message?: string },
): Promise<T | undefined> {
  await expect
    .poll(
      async () => {
        const val = await readIdbMetaKey<T>(page, key);
        return predicate(val);
      },
      {
        timeout: options?.timeout ?? 8_000,
        message:
          options?.message ??
          `Timed out waiting for IndexedDB meta['${key}'] predicate`,
      },
    )
    .toBe(true);
  return readIdbMetaKey<T>(page, key);
}

export async function extractReadinessPercent(
  locator: Locator,
): Promise<number> {
  await expect(locator).toBeVisible();
  const text = await locator.innerText();
  const match = text.match(/(\d{1,3})\s*%/);
  expect(
    match,
    `Expected readiness percentage (e.g. "42 %") in: ${text}`,
  ).not.toBeNull();
  return Number.parseInt(match![1]!, 10);
}

export async function parseScore20(locator: Locator): Promise<number> {
  await expect(locator).toBeVisible();
  const text = await locator.innerText();
  const match = text.match(/(\d+(?:[.,]\d+)?)\s*\/\s*20/);
  expect(match, `Expected X.X / 20 score in: ${text}`).not.toBeNull();
  return Number.parseFloat(match![1]!.replace(',', '.'));
}

const ESSAY_VOCAB_POOL: readonly string[] = [
  'Dans',
  'cette',
  'fable',
  'célèbre',
  'Jean',
  'de',
  'La',
  'Fontaine',
  'dénonce',
  'avec',
  'ironie',
  'les',
  'abus',
  'du',
  'pouvoir',
  'absolu',
  'et',
  'la',
  'violence',
  'injuste',
  'exercée',
  'contre',
  'les',
  'plus',
  'faibles.',
  'Tout',
  'abord',
  'le',
  'loup',
  'incarne',
  'la',
  'force',
  'brutale',
  'qui',
  'invente',
  'des',
  'prétextes',
  'absurdes',
  'pour',
  'accuser',
  'une',
  'victime',
  'innocente.',
  'Pourtant',
  'le',
  'jeune',
  'agneau',
  'répond',
  'avec',
  'calme',
  'politesse',
  'et',
  'logique',
  'en',
  'prouvant',
  'chaque',
  'fois',
  'son',
  'innocence',
  'totale.',
  'Ainsi',
  'il',
  'rappelle',
  'que',
  'son',
  'ruisseau',
  'coule',
  'bien',
  'plus',
  'bas',
  'et',
  'que',
  'sa',
  'naissance',
  'récente',
  'rend',
  'impossible',
  'toute',
  'calomnie',
  'passée.',
  'Cependant',
  'aucun',
  'argument',
  'rationnel',
  'ne',
  'convainc',
  'un',
  'tyran',
  'décidé',
  'à',
  'dévorer',
  'sa',
  'proie',
  'sans',
  'procès',
  'équitable.',
  'Par',
  'conséquent',
  'la',
  'morale',
  'initiale',
  'doit',
  'se',
  'lire',
  'comme',
  'une',
  'critique',
  'lucide',
  'de',
  'la',
  'société',
  'du',
  'dix',
  'septième',
  'siècle.',
  'Enfin',
  'le',
  'poète',
  'invite',
  'chaque',
  'lecteur',
  'à',
  'défendre',
  'la',
  'justice',
  'véritable',
  'face',
  'aux',
  'mensonges',
  'des',
  'puissants.',
];

/**
 * Generates deterministic apostrophe-free & hyphen-free French prose containing
 * exact `wordCount` space-delimited words so `countWords(text) === wordCount`.
 */
export function generateFrenchEssayText(wordCount: number): string {
  if (wordCount <= 0) return '';
  const words: string[] = [];
  for (let i = 0; i < wordCount; i += 1) {
    words.push(ESSAY_VOCAB_POOL[i % ESSAY_VOCAB_POOL.length]!);
  }
  return words.join(' ');
}

export async function submitControleBlancHandlingConfirm(
  page: Page,
): Promise<{ sawConfirm: boolean }> {
  let sawNativeDialog = false;
  const onDialog = (dialog: Dialog): void => {
    sawNativeDialog = true;
    void dialog.accept().catch(() => undefined);
  };
  page.on('dialog', onDialog);

  try {
    const submitBtn = page.getByTestId('controle-blanc-submit-btn');
    await expect(submitBtn).toBeVisible();
    await submitBtn.click();

    const scoreEl = page.getByTestId('controle-blanc-score20');
    const confirmBtn = page
      .getByTestId('controle-blanc-view')
      .getByRole('button', {
        name: /confirmer|corriger\s+quand\s+m[êe]me|valider\s+quand\s+m[êe]me|envoyer\s+quand\s+m[êe]me|oui,?\s*corriger/i,
      })
      .first();

    let sawInDomConfirm = false;
    await expect
      .poll(
        async () => {
          if (await scoreEl.isVisible().catch(() => false)) return 'scored';
          if (await confirmBtn.isVisible().catch(() => false)) return 'confirm';
          return 'pending';
        },
        { timeout: 10_000 },
      )
      .not.toBe('pending');

    if (
      !(await scoreEl.isVisible().catch(() => false)) &&
      (await confirmBtn.isVisible().catch(() => false))
    ) {
      sawInDomConfirm = true;
      await confirmBtn.click();
    }

    await expect(scoreEl).toBeVisible({ timeout: 10_000 });
    return { sawConfirm: sawNativeDialog || sawInDomConfirm };
  } finally {
    page.off('dialog', onDialog);
  }
}

export async function readSessionRemainingMinutes(page: Page): Promise<number> {
  const player = page.getByTestId('session-player');
  await expect(player).toBeVisible();
  const text = await player.innerText();
  const match = text.match(/~?\s*(\d+)\s*min/i);
  expect(
    match,
    `Expected remaining minutes (~X min) in SessionPlayer header, got: ${text.slice(0, 200)}`,
  ).not.toBeNull();
  return Number.parseInt(match![1]!, 10);
}

export async function readHomePreviewMinutes(page: Page): Promise<number> {
  const preview = page.getByTestId('home-session-preview');
  await expect(preview).toBeVisible();
  const text = await preview.innerText();
  const match = text.match(/~?\s*(\d+)\s*min/i);
  expect(
    match,
    `Expected preview minutes (~X min) in home-session-preview, got: ${text}`,
  ).not.toBeNull();
  return Number.parseInt(match![1]!, 10);
}

// ============================================================================
// Order Card Detection & Deterministic Reaching (`T1-OV-F02` & `T2-OV-04`)
// ============================================================================

export const KNOWN_ORDER_SEQUENCES: readonly (readonly string[])[] = [
  // fr/f_recit:q3 (Tier 2)
  [
    'Situation initiale',
    'Élément perturbateur',
    'Péripéties',
    'Élément de résolution',
    'Situation finale',
  ],
  // svt/s4_risques:q4 (Tier 2)
  [
    "Enregistrement d'une hausse des microséismes et d'un gonflement du volcan",
    "Transmission de l'alerte scientifique par l'observatoire aux autorités civiles",
    "Évacuation préventive des habitants situés dans la zone d'aléa fort",
    'Éruption explosive avec nuées ardentes dans une zone évacuée',
  ],
  // svt/s_nerf:q0 (Tier 3)
  ['Organe des sens', 'Nerf sensitif', 'Cerveau', 'Nerf moteur', 'Muscle'],
  // svt/s_5e:q4 (Tier 3)
  ['Bouche', 'Œsophage', 'Estomac', 'Intestin grêle', 'Gros intestin'],
  // hg/emc4_just:q7 (Tier 3)
  ['Contravention', 'Délit', 'Crime'],
  // maths/m4_algo:q7 (Tier 3)
  [
    'Initialisation avant la boucle : n = 3',
    'Fin du 1er tour de boucle : n = 2 × 3 − 1 = 5',
    'Fin du 2e tour de boucle : n = 2 × 5 − 1 = 9',
    'Fin du 3e tour de boucle (valeur finale) : n = 2 × 9 − 1 = 17',
  ],
  // phys/p4_mvt:q7 (Tier 3)
  [
    'Repérer le point d’application de la force sur l’objet receveur (origine de la flèche)',
    'Tracer en pointillés la droite d’action (direction) de la force',
    'Calculer la longueur du segment à l’aide de l’échelle : 6 ÷ 2 = 3 cm',
    'Tracer à partir du point d’application un segment fléché de 3 cm orienté dans le sens de l’action et le nommer',
  ],
  // hg/h_rev:q10 (Tier 4)
  [
    'Monarchie constitutionnelle',
    'Convention (Première République)',
    'Directoire',
    'Consulat',
    'Premier Empire',
  ],
  // en/a4_fut_rel:q7 (Tier 3)
  [
    'The first',
    'telephone',
    'was invented',
    'by Alexander Graham Bell.',
  ],
  // es/e4_imp_por:q12 (Tier 4)
  [
    'Era un sábado soleado y paseábamos por el centro.',
    'De repente empezó a llover muy fuerte.',
    'Entramos corriendo en una cafetería pequeña.',
    'Al final, tomamos un chocolate caliente y nos reímos mucho.',
  ],
] as const;

const KNOWN_TIMELINE_ORDER_POOLS: readonly (readonly string[])[] = [
  // hg/emc4_lib timeline (chronological order for procedural tlorder)
  [
    "Déclaration des droits de l'homme et du citoyen (art. 4, 10 et 11 sur les libertés)",
    'Loi sur la liberté de la presse et la liberté de réunion',
    "Loi sur la liberté d'association (associations loi 1901)",
    "Loi de séparation des Églises et de l'État (laïcité)",
    "Loi encadrant le port des signes religieux ostensibles à l'école publique",
  ],
  // hg/h_rev timeline (chronological order for procedural tlorder)
  [
    'États généraux',
    'Serment du Jeu de paume',
    'Prise de la Bastille',
    'Abolition des privilèges',
    'DDHC',
    'Monarchie constitutionnelle ; Déclaration des droits de la femme',
    'Proclamation de la République',
    'Exécution de Louis XVI ; la Terreur',
    'Chute de Robespierre',
    'Coup d’État de Bonaparte',
    'Sacre de Napoléon Iᵉʳ ; Code civil',
    'Victoire d’Austerlitz',
    'Waterloo, fin de l’Empire',
  ],
] as const;

export async function detectOrderCardSequence(
  page: Page,
): Promise<readonly string[] | null> {
  const inputArea = page.getByTestId('card-input-area');
  if (!(await inputArea.isVisible().catch(() => false))) return null;
  if ((await inputArea.locator('[data-testid^="card-option-"]').count()) > 0) {
    return null;
  }
  if ((await inputArea.locator('select, input, textarea').count()) > 0) {
    return null;
  }
  const poolButtons = inputArea.locator('button[aria-pressed="false"]');
  const count = await poolButtons.count();
  if (count < 3) return null;

  const texts = (await poolButtons.allInnerTexts()).map((t) => t.trim());
  for (const seq of KNOWN_ORDER_SEQUENCES) {
    if (
      seq.length === texts.length &&
      seq.every((expected) =>
        texts.some((actual) => actual.includes(expected)),
      )
    ) {
      return seq;
    }
  }

  // Fallback for procedural chronological `tlorder` cards on HG chapters
  for (const timeline of KNOWN_TIMELINE_ORDER_POOLS) {
    const matchedEntries = texts.map((actual) =>
      timeline.findIndex((ev) => actual.includes(ev)),
    );
    if (
      matchedEntries.length >= 3 &&
      matchedEntries.every((idx) => idx >= 0) &&
      new Set(matchedEntries).size === matchedEntries.length
    ) {
      return matchedEntries
        .slice()
        .sort((a, b) => a - b)
        .map((idx) => timeline[idx]!);
    }
  }

  return null;
}

/**
 * Launches method-scoped targeted practice across Tier-2-first candidate
 * chapters until a known `order` question is active strictly in `autonomy` phase.
 */
export async function reachKnownOrderCard(
  page: Page,
  candidates: ReadonlyArray<{
    subjectId: SubjectId;
    chapterId: string;
    methodIndex?: number;
  }> = [
    { subjectId: 'fr', chapterId: 'f_recit', methodIndex: 0 },
    { subjectId: 'svt', chapterId: 's4_risques', methodIndex: 0 },
    { subjectId: 'hg', chapterId: 'emc4_lib', methodIndex: 0 },
    { subjectId: 'svt', chapterId: 's_nerf', methodIndex: 3 },
  ],
): Promise<readonly string[] | null> {
  for (const candidate of candidates) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const detail = await openExplorerChapter(
        page,
        candidate.subjectId,
        candidate.chapterId,
      );
      await clickExplorerTab(detail, EXPLORER_TAB_METHODS);
      const practiceBtns = detail.getByTestId('explorer-method-practice-btn');
      const targetIdx = candidate.methodIndex ?? 0;
      const btnCount = await practiceBtns.count();
      const targetBtn =
        btnCount > targetIdx ? practiceBtns.nth(targetIdx) : practiceBtns.first();
      await targetBtn.click();
      await expect(page.getByTestId('session-player')).toBeVisible();

      let testedDirectQuestion = false;

      for (let step = 0; step < 12; step += 1) {
        if (
          await page
            .getByTestId('session-recap')
            .isVisible()
            .catch(() => false)
        ) {
          // Persist finished session so db.sessions.length increments and rotates RNG seed
          const finishBtn = page.getByTestId('session-finish-btn');
          if (await finishBtn.isVisible().catch(() => false)) {
            await finishBtn.click();
            await expect(page.getByTestId('home-launch-btn')).toBeVisible();
          }
          break;
        }

        const phase = await getCurrentCardPhase(page);
        if (phase === 'amorce' && !testedDirectQuestion) {
          const skipBtn = page.getByTestId('card-skip-to-test-btn');
          if (await skipBtn.isVisible().catch(() => false)) {
            await skipBtn.click();
            await expect(page.getByTestId('card-phase-badge')).toHaveAttribute(
              'data-phase',
              'autonomy',
            );
            testedDirectQuestion = true;
          }
        }

        const activePhase = await getCurrentCardPhase(page);
        if (activePhase === 'autonomy') {
          const matchedSeq = await detectOrderCardSequence(page);
          if (matchedSeq) {
            return matchedSeq;
          }
        }

        await interactWithCurrentCard(page, {
          confidence: 'hesitant',
          skipGuidedToTest: false,
          checkConfidenceInvariant: false,
        });
      }
    }
  }
  return null;
}

// ============================================================================
// Deterministic `flashcard_recall` Helper (`T1-OV-F08` & `T2-OV-11`)
// ============================================================================

const MLIT_METHOD0_FADING_ANSWERS: readonly string[] = ['-6x', '12', '-x + 12'];

export interface ReachFlashcardOptions {
  checkConfidenceInvariant?: boolean;
  onPhaseSeen?: (phase: CardPhase) => Promise<void>;
  onFadingCard?: () => Promise<void>;
}

/**
 * Deterministically reaches a `flashcard_recall` card by completing Session 1
 * on `maths/m_lit` Method #0 with exact fading answers (+14) and 3/3
 * paper-pencil self-checks (+20) so `db.notions['m.4.lit_red_dev'].masteryScore >= 49 >= 45`,
 * persisting Session 1 via `session-finish-btn`, and launching Session 2 on
 * `maths/m_lit` Method #0 where Card 2 is guaranteed `flashcard_recall`.
 */
export async function reachFlashcardRecallCard(
  page: Page,
  options: ReachFlashcardOptions = {},
): Promise<void> {
  const toggleVisible = await page
    .getByTestId('home-notebook-toggle')
    .isVisible()
    .catch(() => false);
  if (!toggleVisible) {
    await navigateByHash(page, ROUTES.home);
  }
  await setNotebookToggle(page, true);

  const launchMLitMethod0 = async (): Promise<void> => {
    const detail = await openExplorerChapter(page, 'maths', 'm_lit');
    await clickExplorerTab(detail, EXPLORER_TAB_METHODS);
    const practiceBtns = detail.getByTestId('explorer-method-practice-btn');
    await expect(practiceBtns.first()).toBeVisible();
    await practiceBtns.first().click();
    await expect(page.getByTestId('session-player')).toBeVisible();
  };

  // Session 1: complete guided cycle on m_lit:m0 to reach masteryScore >= 45
  await launchMLitMethod0();
  for (let step = 0; step < 12; step += 1) {
    if (
      await page
        .getByTestId('session-recap')
        .isVisible()
        .catch(() => false)
    ) {
      break;
    }

    const phase = await getCurrentCardPhase(page);
    if (options.onPhaseSeen) {
      await options.onPhaseSeen(phase);
    }

    if (phase === 'fading') {
      if (options.onFadingCard) {
        await options.onFadingCard();
      }
      if (options.checkConfidenceInvariant) {
        await expect(page.getByTestId('card-confidence-group')).toHaveCount(0);
      }
      const inputs = page.locator('[data-testid="card-input-area"] input');
      const count = await inputs.count();
      expect(count).toBeGreaterThanOrEqual(MLIT_METHOD0_FADING_ANSWERS.length);
      for (let i = 0; i < count; i += 1) {
        await inputs
          .nth(i)
          .fill(MLIT_METHOD0_FADING_ANSWERS[i] ?? '0');
      }
      await page.getByTestId('card-submit-btn').click();
      await expect(page.getByTestId('card-feedback')).toBeVisible();
      await page.getByTestId('card-next-btn').click();
      continue;
    }

    if (phase === 'paper_pencil') {
      await interactWithCurrentCard(page, {
        paperChecks: [0, 1, 2],
        skipGuidedToTest: false,
        checkConfidenceInvariant: options.checkConfidenceInvariant ?? false,
      });
      continue;
    }

    await interactWithCurrentCard(page, {
      confidence: 'hesitant',
      skipGuidedToTest: false,
      checkConfidenceInvariant: options.checkConfidenceInvariant ?? false,
    });
  }

  await expect(page.getByTestId('session-recap')).toBeVisible();
  await page.getByTestId('session-finish-btn').click();
  await expect(page.getByTestId('home-launch-btn')).toBeVisible();

  // Session 2: same method on maths/m_lit -> initialPhase === 'autonomy', Card 2 is flashcard_recall
  await launchMLitMethod0();
  for (let step = 0; step < 8; step += 1) {
    if (
      await page
        .getByTestId('session-recap')
        .isVisible()
        .catch(() => false)
    ) {
      break;
    }
    const phase = await getCurrentCardPhase(page);
    if (options.onPhaseSeen) {
      await options.onPhaseSeen(phase);
    }
    if (phase === 'flashcard_recall') {
      return;
    }
    await interactWithCurrentCard(page, {
      confidence: 'hesitant',
      skipGuidedToTest: false,
      checkConfidenceInvariant: options.checkConfidenceInvariant ?? false,
    });
  }

  throw new Error(
    'Expected Session 2 on maths/m_lit Method #0 (masteryScore >= 45) to reach a flashcard_recall card',
  );
}

export async function openFreshApp(
  page: Page,
  route: string = ROUTES.home,
): Promise<void> {
  await openApp(page, route, { attachNetworkGuard: false });
}
