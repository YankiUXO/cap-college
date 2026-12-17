import { expect } from '@playwright/test';
import type { Browser, BrowserContext, Dialog, Locator, Page } from '@playwright/test';
import {
  DAILY_SCORE20_REGEX,
  ROUTES,
  SUBJECT_IDS,
  assertNoHorizontalOverflow,
  assertZeroDailyScore20,
  isMobileViewport,
  navigateByHash,
  navigateViaUi,
  openApp,
  readNumericStat,
} from './app';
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
  EXPLORER_TAB_COURS,
  EXPLORER_TAB_EXAMPLES,
  EXPLORER_TAB_GLOSSARY,
  EXPLORER_TAB_METHODS,
  clickExplorerTab,
  fillEssayRubricMaxScores,
  generateFrenchEssayText,
  openFreshApp,
  parseScore20,
  readIdbMetaKey,
  test,
  waitForIdbMetaKey,
} from './overhaul-helpers';
import type { LanguageCode, LanguageTabId, OverhaulFixtures } from './overhaul-helpers';
import {
  getCurrentCardPhase,
  interactWithCurrentCard,
} from './session-driver';
import type { CardPhase, ConfidenceLevel } from './session-driver';

export {
  DAILY_SCORE20_REGEX,
  EXPLORER_TAB_COURS,
  EXPLORER_TAB_EXAMPLES,
  EXPLORER_TAB_GLOSSARY,
  EXPLORER_TAB_METHODS,
  ROUTES,
  SUBJECT_IDS,
  assertNoHorizontalOverflow,
  assertZeroDailyScore20,
  clickExplorerTab,
  expect,
  fillEssayRubricMaxScores,
  generateFrenchEssayText,
  getCurrentCardPhase,
  interactWithCurrentCard,
  isMobileViewport,
  navigateByHash,
  navigateViaUi,
  openApp,
  openFreshApp,
  parseScore20,
  readIdbMetaKey,
  readNumericStat,
  test,
  waitForIdbMetaKey,
};
export type {
  CardPhase,
  ConfidenceLevel,
  LanguageCode,
  LanguageTabId,
  OverhaulFixtures,
  SubjectId,
};

export type StudyPace = 'standard' | 'fast';

export type IdbStoreName =
  | 'meta'
  | 'fsrs'
  | 'notions'
  | 'sessions'
  | 'exams'
  | 'calibrations'
  | 'packs'
  | 'settings';

export interface ControleBlancResultRecord {
  id: string;
  dstId: string;
  chapterId: string;
  subjectId: string;
  title: string;
  date: string;
  score20: number;
  earned: number;
  total: number;
  updatedAt: number;
}

export interface SyncPayloadLike {
  version: 1;
  exportedAt: number;
  deviceId: string;
  profile: {
    id: string;
    displayName: string;
    grade: string;
    createdAt: number;
    updatedAt: number;
  };
  settings: {
    theme: 'light' | 'dark' | 'system';
    hasNotebook: boolean;
    dailyReviewCap: number;
    speechRate: number;
    studyPace?: StudyPace;
    parentPinHash?: string;
    ai: {
      enabled: boolean;
      provider: 'none' | 'openai_compatible' | 'ollama';
      endpoint: string;
      model: string;
      apiKey?: string;
      updatedAt: number;
    };
    updatedAt: number;
  };
  fsrs: Record<string, unknown>;
  notions: Record<string, unknown>;
  exams: Record<string, unknown>;
  sessions: unknown[];
  calibrations: unknown[];
  streak: {
    current: number;
    best: number;
    lastActiveDate?: string;
    graceDaysUsedThisWeek: number;
    graceWeekStart?: string;
    updatedAt: number;
  };
  packs: unknown[];
  langSRS?: unknown;
  langStats?: unknown;
  controleBlancResults?: ControleBlancResultRecord[];
}

export interface DeviceBHandle {
  context: BrowserContext;
  page: Page;
  runtimeGuard: RuntimeErrorGuard;
  networkGuard: ZeroExternalNetworkGuard;
  close: () => Promise<void>;
}

/**
 * Expected visible tabs per language under F09 (`PROJECT.md § 3`).
 */
export const EXPECTED_LANGUAGE_TABS: Readonly<
  Record<LanguageCode, readonly LanguageTabId[]>
> = {
  en: ['verbs', 'grammar', 'vocab', 'audio', 'writing'],
  es: ['grammar', 'conjugation', 'vocab', 'audio', 'writing'],
  fr: ['grammar', 'conjugation', 'vocab', 'writing'],
} as const;

export const ALL_LANGUAGE_TAB_IDS: readonly LanguageTabId[] = [
  'verbs',
  'grammar',
  'conjugation',
  'vocab',
  'audio',
  'writing',
] as const;

const LANGUAGE_BUTTON_REGEX: Readonly<Record<LanguageCode, RegExp>> = {
  en: /anglais/i,
  es: /espagnol/i,
  fr: /fran[çc]ais/i,
};

/**
 * Target DST catalog counts per subject across all 8 subjects (Total = 98).
 */
export const EXPECTED_SUBJECT_DST_COUNTS: Readonly<Record<SubjectId, number>> = {
  maths: 26,
  phys: 12,
  svt: 10,
  tech: 6,
  fr: 12,
  hg: 14,
  en: 10,
  es: 8,
} as const;

export const EXPECTED_TOTAL_DST_COUNT = 98;

/* =========================================================================
 * 1. F09-Safe Language Ateliers Helpers
 * ========================================================================= */

export async function selectLanguageInAteliers(
  page: Page,
  lang: LanguageCode,
): Promise<Locator> {
  const languesView = page.getByTestId('langues-view');
  if (!(await languesView.isVisible().catch(() => false))) {
    await navigateByHash(page, ROUTES.langues);
  }
  await expect(languesView).toBeVisible();

  const langGroup = languesView.locator(
    '[role="group"][aria-label="Choisir la langue"]',
  );
  await expect(langGroup).toBeVisible();

  const langBtn = langGroup
    .getByRole('button', { name: LANGUAGE_BUTTON_REGEX[lang] })
    .first();
  await expect(langBtn).toBeVisible();
  await langBtn.click();
  await expect(langBtn).toHaveAttribute('aria-pressed', 'true');
  return languesView;
}

export async function assertVisibleLanguageTabs(
  page: Page,
  lang: LanguageCode,
): Promise<void> {
  const languesView = page.getByTestId('langues-view');
  await expect(languesView).toBeVisible();

  const expected = EXPECTED_LANGUAGE_TABS[lang];
  for (const tabId of ALL_LANGUAGE_TAB_IDS) {
    const tabBtn = languesView.getByTestId(`lang-tab-${tabId}`);
    if (expected.includes(tabId)) {
      await expect(
        tabBtn,
        `Expected lang-tab-${tabId} to be visible for language "${lang}"`,
      ).toBeVisible();
    } else {
      await expect(
        tabBtn,
        `Expected lang-tab-${tabId} to be hidden for language "${lang}" (F09)`,
      ).toBeHidden();
    }
  }

  const visibleTabs = languesView.locator('[data-testid^="lang-tab-"]:visible');
  await expect(
    visibleTabs,
    `Expected exactly ${expected.length} visible tabs for language "${lang}"`,
  ).toHaveCount(expected.length);
}

export async function switchUpgradeLanguageAtelier(
  page: Page,
  lang: LanguageCode,
  tab: LanguageTabId,
): Promise<Locator> {
  if (!EXPECTED_LANGUAGE_TABS[lang].includes(tab)) {
    throw new Error(
      `Tab "${tab}" is not a valid visible tab for language "${lang}" under F09`,
    );
  }
  const languesView = await selectLanguageInAteliers(page, lang);
  await assertVisibleLanguageTabs(page, lang);

  const tabBtn = languesView.getByTestId(`lang-tab-${tab}`);
  await tabBtn.click();
  await expect(tabBtn).toHaveAttribute('aria-pressed', 'true');
  return languesView;
}

/**
 * Completes one real exercise inside LanguageAteliersView that calls `mutateLangDb`
 * (`grammar` tab exists for en, es, fr and persists to `langSRS` / `langStats`).
 */
export async function completeOneLanguageAtelierExercise(
  page: Page,
  lang: LanguageCode = 'en',
): Promise<void> {
  const languesView = await switchUpgradeLanguageAtelier(page, lang, 'grammar');
  const panel = languesView.locator('section[role="tabpanel"]').first();
  await expect(panel).toBeVisible();

  // Prefer QCM/TF drill card (button[aria-pressed]) for deterministic 1-click completion,
  // falling back to text input + Vérifier button.
  const optionButtons = panel.locator('article button[aria-pressed]:visible:enabled');
  if ((await optionButtons.count()) > 0) {
    const firstOpt = optionButtons.first();
    await firstOpt.click();
    await expect(firstOpt).toHaveAttribute('aria-pressed', 'true');
    return;
  }

  const textInputs = panel.locator('article input[type="text"]:visible:enabled');
  if ((await textInputs.count()) > 0) {
    const firstInput = textInputs.first();
    await firstInput.fill('test');
    const card = firstInput.locator('xpath=ancestor::article[1]');
    const verifyBtn = card.getByRole('button', { name: /v[ée]rifier/i }).first();
    await expect(verifyBtn).toBeVisible();
    await verifyBtn.click();
    await expect(card.locator('div.rounded-xl.border').first()).toBeVisible();
    return;
  }

  // Fallback: switch to Vocab SRS for en/es if grammar started in memo-only view
  const startDrillBtn = panel
    .getByRole('button', { name: /s['’]entra[îi]ner|exercice|drill|pratiquer/i })
    .first();
  if (await startDrillBtn.isVisible().catch(() => false)) {
    await startDrillBtn.click();
    const afterOption = panel.locator('article button[aria-pressed]:visible:enabled').first();
    if (await afterOption.isVisible().catch(() => false)) {
      await afterOption.click();
      await expect(afterOption).toHaveAttribute('aria-pressed', 'true');
      return;
    }
    const afterInput = panel.locator('article input[type="text"]:visible:enabled').first();
    if (await afterInput.isVisible().catch(() => false)) {
      await afterInput.fill('test');
      const card = afterInput.locator('xpath=ancestor::article[1]');
      await card.getByRole('button', { name: /v[ée]rifier/i }).first().click();
      await expect(card.locator('div.rounded-xl.border').first()).toBeVisible();
      return;
    }
  }

  if (lang === 'en' || lang === 'es') {
    await switchUpgradeLanguageAtelier(page, lang, 'vocab');
    const revealBtn = languesView
      .getByRole('button', { name: /voir\s+la\s+traduction|retourner|r[ée]v[ée]ler/i })
      .first();
    await expect(revealBtn).toBeVisible();
    await revealBtn.click();
    const knowBtn = languesView
      .getByRole('button', { name: /je\s+sais|[àa]\s+revoir/i })
      .first();
    await expect(knowBtn).toBeVisible();
    await knowBtn.click();
    return;
  }

  throw new Error(
    `Could not locate an interactive exercise in LanguageAteliersView for lang="${lang}"`,
  );
}

/* =========================================================================
 * 2. F10-Safe Explorer Helpers
 * ========================================================================= */

export async function openUpgradeExplorerChapter(
  page: Page,
  subjectId: SubjectId,
  chapterId: string,
): Promise<Locator> {
  const explorerView = page.getByTestId('explorer-view');
  if (!(await explorerView.isVisible().catch(() => false))) {
    await navigateByHash(page, ROUTES.explorer);
  }
  await expect(explorerView).toBeVisible();

  // F10 hides browse chrome when a chapter is open; return to browse list first.
  const detail = explorerView.getByTestId('explorer-chapter-detail');
  if (await detail.isVisible().catch(() => false)) {
    const backBtn = detail.getByTestId('explorer-back-btn');
    await expect(backBtn).toBeVisible();
    await backBtn.click();
    await expect(detail).toBeHidden();
  }

  const subjectBtn = explorerView.getByTestId(`explorer-subject-${subjectId}`);
  await expect(subjectBtn).toBeVisible();
  if ((await subjectBtn.getAttribute('aria-pressed')) !== 'true') {
    await subjectBtn.click();
  }

  const chapterCard = explorerView.locator(
    `[data-testid="explorer-chapter-card"][data-chapter-id="${chapterId}"]`,
  );
  if (!(await chapterCard.isVisible().catch(() => false))) {
    for (const shelfId of ['explorer-5e-shelf', 'explorer-annales-shelf']) {
      const shelf = explorerView.getByTestId(shelfId);
      if (await shelf.isVisible().catch(() => false)) {
        const toggle = shelf.locator('button[aria-expanded="false"]').first();
        if (await toggle.isVisible().catch(() => false)) {
          await toggle.click();
        }
        if (await chapterCard.isVisible().catch(() => false)) break;
      }
    }
  }
  await expect(
    chapterCard,
    `Expected chapter card "${chapterId}" under subject "${subjectId}"`,
  ).toBeVisible();
  await chapterCard.click();

  await expect(detail).toBeVisible();
  return detail;
}

export async function assertExplorerBrowseChromeHidden(
  page: Page,
  hidden: boolean,
): Promise<void> {
  const explorerView = page.getByTestId('explorer-view');
  await expect(explorerView).toBeVisible();

  const banner = explorerView.locator('h1', { hasText: /Explorer la 4e/i });
  const languesShortcut = explorerView.getByTestId('explorer-open-langues');
  const dstShortcut = explorerView.getByTestId('explorer-open-controle-blanc');
  const searchInput = explorerView.locator(
    'input[type="search"][placeholder*="Rechercher un chapitre"]',
  );

  if (hidden) {
    await expect(banner).toBeHidden();
    await expect(languesShortcut).toBeHidden();
    await expect(dstShortcut).toBeHidden();
    await expect(searchInput).toBeHidden();
    for (const sub of SUBJECT_IDS) {
      await expect(
        explorerView.getByTestId(`explorer-subject-${sub}`),
      ).toBeHidden();
    }
  } else {
    await expect(banner).toBeVisible();
    await expect(languesShortcut).toBeVisible();
    await expect(dstShortcut).toBeVisible();
    await expect(searchInput).toBeVisible();
    await expect(explorerView.getByTestId('explorer-subject-maths')).toBeVisible();
  }
}

export async function readExplorerGlossaryHeaderAndTabCounts(
  page: Page,
): Promise<{
  headerCount: number;
  tabCount: number;
  headerText: string;
  tabText: string;
}> {
  const detail = page.getByTestId('explorer-chapter-detail');
  await expect(detail).toBeVisible();

  const coursTab = detail.getByTestId('explorer-tab-cours');
  await expect(coursTab).toBeVisible();
  const tabText = (await coursTab.innerText()).trim();
  const tabBadge = coursTab.locator('.cap-explorer-tab-count');
  let tabCount = NaN;
  if ((await tabBadge.count()) > 0) {
    tabCount = Number.parseInt((await tabBadge.first().innerText()).trim(), 10);
  } else {
    const m = tabText.match(/(\d+)/);
    if (m?.[1]) tabCount = Number.parseInt(m[1], 10);
  }

  // Extract header text before the tablist to inspect header pills
  const headerText = await detail.evaluate((root) => {
    const tabsEl = root.querySelector('[data-testid="explorer-chapter-tabs"]');
    const chunks: string[] = [];
    for (const child of Array.from(root.children)) {
      if (tabsEl && (child === tabsEl || child.contains(tabsEl))) break;
      chunks.push((child.textContent ?? '').trim());
    }
    return chunks.join(' ');
  });

  const headerMatch = headerText.match(
    /(\d+)\s*[ée]tapes?\s+de\s+cours/i,
  );
  const headerCount = headerMatch?.[1]
    ? Number.parseInt(headerMatch[1], 10)
    : NaN;

  expect(
    Number.isFinite(tabCount),
    `Could not parse numeric count from Comprendre le cours tab: "${tabText}"`,
  ).toBe(true);
  expect(
    Number.isFinite(headerCount),
    `Could not parse numeric étapes de cours count from chapter header: "${headerText}"`,
  ).toBe(true);

  return { headerCount, tabCount, headerText, tabText };
}

/* =========================================================================
 * 3. F13–F18 Contrôle Blanc Helpers
 * ========================================================================= */

export async function resetControleBlancFilters(page: Page): Promise<Locator> {
  const view = page.getByTestId('controle-blanc-view');
  if (!(await view.isVisible().catch(() => false))) {
    await navigateByHash(page, ROUTES.controleBlanc);
  }
  await expect(view).toBeVisible();

  // If currently inside an active DST or results screen, navigate back to catalog.
  const backToCatalogBtn = view
    .getByRole('button', { name: /tous les contr[ôo]les blancs|choisir un autre sujet/i })
    .first();
  if (await backToCatalogBtn.isVisible().catch(() => false)) {
    await backToCatalogBtn.click();
  }

  // Wait for catalog controls to settle before resetting status/format filters.
  const subjectAll = view.getByTestId('controle-blanc-filter-all');
  await expect(subjectAll).toBeVisible();

  const statusAll = view.getByTestId('controle-blanc-status-all');
  if (await statusAll.isVisible().catch(() => false)) {
    await statusAll.click();
  }

  const formatAll = view.getByTestId('controle-blanc-format-all');
  if (await formatAll.isVisible().catch(() => false)) {
    await formatAll.click();
  }

  await subjectAll.click();

  const searchInput = view.getByTestId('controle-blanc-search');
  if (await searchInput.isVisible().catch(() => false)) {
    await searchInput.fill('');
  }

  return view;
}

export async function openUpgradeControleBlancById(
  page: Page,
  dstId: string,
): Promise<Locator> {
  const view = await resetControleBlancFilters(page);
  const card = view.locator(
    `[data-testid="controle-blanc-card"][data-dst-id="${dstId}"]`,
  );
  await expect(
    card,
    `Expected Contrôle blanc card with data-dst-id="${dstId}" in catalog`,
  ).toBeVisible();
  const startBtn = card.getByTestId('controle-blanc-start-btn');
  await expect(startBtn).toBeVisible();
  await startBtn.click();
  await expect(view.getByTestId('controle-blanc-submit-btn')).toBeVisible();
  return view;
}

/**
 * Sums the displayed per-question point pills inside an active Contrôle blanc,
 * strictly scoped to per-question header rows containing `Question X / N`
 * (excluding sticky HUD, input areas, essay rubrics, and view-level headers).
 */
export async function sumDisplayedQuestionPointsInActiveDst(
  cbView: Locator,
): Promise<number> {
  const expectedQuestionCount = await cbView.getByTestId('card-input-area').count();
  expect(
    expectedQuestionCount,
    'Expected at least one question card in active Contrôle blanc before summing points',
  ).toBeGreaterThan(0);

  const ptsList = await cbView.evaluate((root) => {
    const matches: number[] = [];
    const seenRows = new Set<Element>();
    const leafCandidates = root.querySelectorAll('span, div, p, strong');

    for (const el of Array.from(leafCandidates)) {
      if (el.children.length > 0) continue;
      if (
        el.closest(
          '[data-testid="controle-blanc-sticky-hud"], [data-testid="card-input-area"], [data-testid="essay-rubric"], header, h1, h2',
        )
      ) {
        continue;
      }
      const label = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (!/^Question\s+\d+\s*\/\s*\d+$/i.test(label)) continue;

      const headerRow = el.parentElement;
      if (!headerRow || seenRows.has(headerRow)) continue;
      if (headerRow.querySelector('[data-testid="card-input-area"]')) continue;
      seenRows.add(headerRow);

      const rowLeaves = headerRow.querySelectorAll('span, div, p, strong');
      for (const leaf of Array.from(rowLeaves)) {
        if (leaf.children.length > 0) continue;
        const t = (leaf.textContent ?? '').replace(/\s+/g, ' ').trim();
        const m = t.match(/^(\d+(?:[.,]\d+)?)\s*pts?$/i);
        if (m?.[1]) {
          matches.push(Number.parseFloat(m[1].replace(',', '.')));
          break;
        }
      }
    }
    return matches;
  });

  expect(
    ptsList.length,
    `Expected point badges on all ${expectedQuestionCount} question headers, found ${ptsList.length}`,
  ).toBe(expectedQuestionCount);

  return Math.round(ptsList.reduce((acc, n) => acc + n, 0) * 100) / 100;
}

export interface AnswerQuestionOptions {
  wrongAnswer?: boolean;
  textValue?: string;
  numValue?: string;
  essayWords?: number;
  optionIndex?: number;
  fillRubricMax?: boolean;
}

/**
 * Answers a single question inside a container (either `[data-testid="card-input-area"]`
 * or an enclosing question card in `ControleBlancView` or `SessionPlayer`).
 * Supports all 8 interactive question types: qcm/tf, multi, num, text, essay, cloze, match, order.
 */
export async function answerQuestionInContainer(
  container: Locator,
  options: AnswerQuestionOptions = {},
): Promise<string> {
  const wrong = options.wrongAnswer ?? false;

  // 1. Cloze gaps
  const clozeGaps = container.locator('[data-testid^="cloze-gap-"]:visible');
  const clozeCount = await clozeGaps.count();
  if (clozeCount > 0) {
    const bankChips = container.locator('[data-testid^="cloze-bank-chip-"]:visible:enabled');
    const chipCount = await bankChips.count();
    for (let i = 0; i < clozeCount; i += 1) {
      const gap = clozeGaps.nth(i);
      const tag = await gap.evaluate((el) => el.tagName.toUpperCase());
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        const val = options.textValue ?? (wrong ? `zzz_wrong_${i + 1}` : `word_${i + 1}`);
        await gap.fill(val);
      } else if (chipCount > 0) {
        await bankChips.nth(i % chipCount).click();
      }
    }
    return 'cloze';
  }

  // 2. Order items (must click ALL items to satisfy answer.length === items.length)
  const orderPool = container.getByTestId('order-pool');
  if (await orderPool.isVisible().catch(() => false)) {
    const items = orderPool.locator('[data-testid^="order-item-"]:visible');
    const count = await items.count();
    if (count > 0) {
      const indices = Array.from({ length: count }, (_, idx) => idx);
      if (wrong) indices.reverse();
      for (const idx of indices) {
        const btn = orderPool.getByTestId(`order-item-${idx}`);
        if ((await btn.getAttribute('aria-pressed')) !== 'true') {
          await btn.click();
        }
      }
      return 'order';
    }
  }

  // 3. Match selects
  const selects = container.locator('select:visible:enabled');
  const selectCount = await selects.count();
  if (selectCount > 0) {
    for (let i = 0; i < selectCount; i += 1) {
      const sel = selects.nth(i);
      const optCount = await sel.locator('option').count();
      if (optCount > 1) {
        const targetIdx = wrong ? optCount - 1 : 1;
        await sel.selectOption({ index: targetIdx });
      }
    }
    return 'match';
  }

  // 4. Multi-select checkboxes
  const isMulti = await container
    .evaluate((el) => {
      if (el.getAttribute('data-multi') === 'true') return true;
      return el.querySelector('[data-testid="card-input-area"][data-multi="true"]') !== null;
    })
    .catch(() => false);
  const optionBtns = container.locator('[data-testid^="card-option-"]:visible:enabled');
  const optBtnCount = await optionBtns.count();
  if (isMulti && optBtnCount > 0) {
    const idx = Math.min(
      options.optionIndex ?? (wrong ? optBtnCount - 1 : 0),
      optBtnCount - 1,
    );
    await optionBtns.nth(idx).click();
    if (wrong && optBtnCount > 1) {
      const secondIdx = idx === 0 ? 1 : 0;
      await optionBtns.nth(secondIdx).click();
    }
    return 'multi';
  }

  // 5. QCM / TF single-choice options
  if (optBtnCount > 0) {
    const idx = options.optionIndex ?? (wrong ? optBtnCount - 1 : 0);
    await optionBtns.nth(Math.min(idx, optBtnCount - 1)).click();
    return 'qcm';
  }

  // 6. Essay textarea
  const textarea = container.locator('textarea[data-testid="card-text-input"]:visible');
  if ((await textarea.count()) > 0) {
    const essayText =
      options.textValue ?? generateFrenchEssayText(options.essayWords ?? 85);
    await textarea.first().fill(essayText);
    if (options.fillRubricMax) {
      const rubric = container.getByTestId('essay-rubric');
      if (await rubric.isVisible().catch(() => false)) {
        await fillEssayRubricMaxScores(rubric);
      }
    }
    return 'essay';
  }

  // 7. Numeric input
  const numInput = container.locator(
    'input[data-testid="card-text-input"][inputmode="decimal"]:visible',
  );
  if ((await numInput.count()) > 0) {
    await numInput.first().fill(options.numValue ?? (wrong ? '999999' : '12'));
    return 'num';
  }

  // 8. Text / short input (or fading inputs)
  const textInput = container.locator('input[data-testid="card-text-input"]:visible');
  if ((await textInput.count()) > 0) {
    await textInput
      .first()
      .fill(options.textValue ?? (wrong ? 'zzz_reponse_invalide_999' : 'réponse'));
    return 'text';
  }

  const genericInputs = container.locator('input:not([type="hidden"]):visible:enabled');
  const genericCount = await genericInputs.count();
  if (genericCount > 0) {
    for (let i = 0; i < genericCount; i += 1) {
      await genericInputs
        .nth(i)
        .fill(options.textValue ?? (wrong ? 'zzz_wrong' : '1'));
    }
    return 'generic-input';
  }

  throw new Error('Could not find any supported interactive input inside question container');
}

export interface SubmitControleBlancModalOptions {
  expectModal?: boolean;
  cancelFirst?: boolean;
}

/**
 * Submits an active Contrôle blanc via the custom in-DOM confirmation modal (F14),
 * asserting ZERO native `window.confirm` / `window.alert` dialogs fire.
 */
export async function submitControleBlancViaCustomModal(
  page: Page,
  opts: SubmitControleBlancModalOptions = {},
): Promise<{ score20: number }> {
  const view = page.getByTestId('controle-blanc-view');
  const nativeDialogs: Array<{ type: string; message: string }> = [];

  const onDialog = async (dialog: Dialog): Promise<void> => {
    nativeDialogs.push({ type: dialog.type(), message: dialog.message() });
    await dialog.dismiss().catch(() => {});
  };
  page.on('dialog', onDialog);

  try {
    const submitBtn = view.getByTestId('controle-blanc-submit-btn');
    await expect(submitBtn).toBeVisible();
    await submitBtn.click();

    const modal = view.getByTestId('controle-blanc-confirm-modal');
    if (opts.expectModal !== false) {
      await expect(
        modal,
        'Expected custom in-DOM confirmation modal [data-testid="controle-blanc-confirm-modal"] (F14)',
      ).toBeVisible();

      if (opts.cancelFirst) {
        const cancelBtn = modal
          .locator('button:not([data-testid="controle-blanc-confirm-submit"])')
          .filter({ hasText: /annuler|continuer|revenir|retour|fermer/i })
          .first();
        await expect(cancelBtn).toBeVisible();
        await cancelBtn.click();
        await expect(modal).toBeHidden();
        await expect(view.getByTestId('controle-blanc-score20')).toBeHidden();

        // Re-open custom confirmation modal
        await submitBtn.click();
        await expect(modal).toBeVisible();
      }

      const confirmSubmit = modal.getByTestId('controle-blanc-confirm-submit');
      await expect(confirmSubmit).toBeVisible();
      await expect(confirmSubmit).toHaveText(/corriger quand m[êe]me/i);
      await confirmSubmit.click();
    }

    const scoreBadge = view.getByTestId('controle-blanc-score20');
    await expect(scoreBadge).toBeVisible();
    const score20 = await parseScore20(scoreBadge);

    expect(
      nativeDialogs,
      `Expected ZERO native window.confirm/alert dialogs (F14), got: ${JSON.stringify(nativeDialogs)}`,
    ).toEqual([]);

    return { score20 };
  } finally {
    page.off('dialog', onDialog);
  }
}

export interface GenerateChapterDstOptions {
  subjectId?: SubjectId;
  chapterId?: string;
  format?: 'court' | 'bilan';
}

export async function generateChapterControleBlanc(
  page: Page,
  opts: GenerateChapterDstOptions = {},
): Promise<Locator> {
  const view = await resetControleBlancFilters(page);
  const genCard = view.getByTestId('controle-blanc-generator-card');
  await expect(genCard).toBeVisible();

  const selects = genCard.locator('select:visible');
  const selectCount = await selects.count();

  if (opts.subjectId) {
    let selectedSubject = false;
    for (let i = 0; i < selectCount; i += 1) {
      const sel = selects.nth(i);
      const hasSubject =
        (await sel.locator(`option[value="${opts.subjectId}"]`).count()) > 0;
      if (hasSubject) {
        await sel.selectOption(opts.subjectId);
        selectedSubject = true;
        break;
      }
    }
    expect(
      selectedSubject,
      `Expected generator subject selector to contain option "${opts.subjectId}"`,
    ).toBe(true);
  }

  if (opts.chapterId) {
    let selectedChapter = false;
    const refreshedSelects = genCard.locator('select:visible');
    const rCount = await refreshedSelects.count();
    for (let i = 0; i < rCount; i += 1) {
      const sel = refreshedSelects.nth(i);
      const hasChapter =
        (await sel.locator(`option[value="${opts.chapterId}"]`).count()) > 0;
      if (hasChapter) {
        await sel.selectOption(opts.chapterId);
        selectedChapter = true;
        break;
      }
    }
    expect(
      selectedChapter,
      `Expected generator chapter selector to contain option "${opts.chapterId}"`,
    ).toBe(true);
  }

  if (opts.format) {
    let selectedFormat = false;
    const formatRegex = opts.format === 'court' ? /court/i : /bilan/i;
    const formatBtn = genCard
      .locator('button:visible:not([data-testid="controle-blanc-generate-btn"])')
      .filter({ hasText: formatRegex })
      .first();
    if (await formatBtn.isVisible().catch(() => false)) {
      await formatBtn.click();
      selectedFormat = true;
    } else {
      const refreshedSelects = genCard.locator('select:visible');
      const rCount = await refreshedSelects.count();
      for (let i = 0; i < rCount; i += 1) {
        const sel = refreshedSelects.nth(i);
        const hasFormat =
          (await sel.locator(`option[value="${opts.format}"]`).count()) > 0;
        if (hasFormat) {
          await sel.selectOption(opts.format);
          selectedFormat = true;
          break;
        }
      }
    }
    expect(
      selectedFormat,
      `Expected generator format control to support format "${opts.format}"`,
    ).toBe(true);
  }

  const genBtn = genCard.getByTestId('controle-blanc-generate-btn');
  await expect(genBtn).toBeVisible();
  await genBtn.click();

  await expect(view.getByTestId('controle-blanc-submit-btn')).toBeVisible();
  return view;
}

/* =========================================================================
 * 4. IndexedDB & Sync Helpers (cap_college_db v1 + CAP4E1: Wire Format)
 * ========================================================================= */

export async function readIdbVersion(page: Page): Promise<number | undefined> {
  return page.evaluate(async () => {
    if (!('indexedDB' in window)) return undefined;
    return new Promise<number | undefined>((resolve) => {
      let settled = false;
      const done = (v: number | undefined) => {
        if (!settled) {
          settled = true;
          resolve(v);
        }
      };
      const timer = window.setTimeout(() => done(undefined), 2000);
      const req = indexedDB.open('cap_college_db');
      req.onerror = () => {
        window.clearTimeout(timer);
        done(undefined);
      };
      req.onblocked = () => {
        window.clearTimeout(timer);
        done(undefined);
      };
      req.onupgradeneeded = () => {
        try {
          req.transaction?.abort();
        } catch {
          // ignore
        }
        window.clearTimeout(timer);
        done(undefined);
      };
      req.onsuccess = () => {
        const db = req.result;
        const version = db.version;
        db.close();
        window.clearTimeout(timer);
        done(version);
      };
    });
  });
}

export async function readIdbStoreEntry<T = unknown>(
  page: Page,
  storeName: IdbStoreName,
  key: string,
): Promise<T | undefined> {
  return page.evaluate(
    async ({ store, targetKey }) => {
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
        timer = window.setTimeout(() => done(undefined), 2500);
        const req = indexedDB.open('cap_college_db');
        req.onerror = () => done(undefined);
        req.onblocked = () => done(undefined);
        req.onupgradeneeded = () => {
          try {
            req.transaction?.abort();
          } catch {
            // ignore
          }
          done(undefined);
        };
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(store)) {
            db.close();
            done(undefined);
            return;
          }
          try {
            const tx = db.transaction(store, 'readonly');
            const getReq = tx.objectStore(store).get(targetKey);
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
    },
    { store: storeName, targetKey: key },
  ) as Promise<T | undefined>;
}

export async function readAllIdbStoreEntries<T = unknown>(
  page: Page,
  storeName: IdbStoreName,
): Promise<Array<{ key: string; value: T }>> {
  return page.evaluate(async (store) => {
    if (!('indexedDB' in window)) return [];
    return new Promise<Array<{ key: string; value: unknown }>>((resolve) => {
      let settled = false;
      let timer = 0;
      const done = (val: Array<{ key: string; value: unknown }>) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(val);
        }
      };
      timer = window.setTimeout(() => done([]), 2500);
      const req = indexedDB.open('cap_college_db');
      req.onerror = () => done([]);
      req.onblocked = () => done([]);
      req.onupgradeneeded = () => {
        try {
          req.transaction?.abort();
        } catch {
          // ignore
        }
        done([]);
      };
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(store)) {
          db.close();
          done([]);
          return;
        }
        try {
          const tx = db.transaction(store, 'readonly');
          const getAllReq = tx.objectStore(store).getAll();
          getAllReq.onerror = () => {
            db.close();
            done([]);
          };
          getAllReq.onsuccess = () => {
            const rows = (getAllReq.result ?? []) as Array<{
              key: string;
              value: unknown;
            }>;
            db.close();
            done(rows);
          };
        } catch {
          db.close();
          done([]);
        }
      };
    });
  }, storeName) as Promise<Array<{ key: string; value: T }>>;
}

export async function seedIdbEntry(
  page: Page,
  storeName: IdbStoreName,
  key: string,
  value: unknown,
): Promise<void> {
  // Ensure cap_college_db already exists before seeding
  await expect
    .poll(async () => (await readIdbVersion(page)) === 1, {
      timeout: 8_000,
      message: 'Expected cap_college_db v1 to be initialized before seeding',
    })
    .toBe(true);

  const ok = await page.evaluate(
    async ({ store, entryKey, entryValue }) => {
      return new Promise<boolean>((resolve) => {
        const req = indexedDB.open('cap_college_db');
        req.onerror = () => resolve(false);
        req.onblocked = () => resolve(false);
        req.onupgradeneeded = () => {
          try {
            req.transaction?.abort();
          } catch {
            // ignore
          }
          resolve(false);
        };
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(store)) {
            db.close();
            resolve(false);
            return;
          }
          try {
            const tx = db.transaction(store, 'readwrite');
            tx.objectStore(store).put({ key: entryKey, value: entryValue });
            tx.oncomplete = () => {
              db.close();
              resolve(true);
            };
            tx.onerror = () => {
              db.close();
              resolve(false);
            };
            tx.onabort = () => {
              db.close();
              resolve(false);
            };
          } catch {
            db.close();
            resolve(false);
          }
        };
      });
    },
    { store: storeName, entryKey: key, entryValue: value },
  );

  expect(
    ok,
    `Failed to seed IndexedDB store="${storeName}" key="${key}"`,
  ).toBe(true);
}

/**
 * Exact 32-bit FNV-1a checksum matching `src/storage/sync.ts`.
 */
function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function encodeCap4eSyncCode(payload: unknown): string {
  const json = JSON.stringify(payload);
  const b64 = Buffer.from(json, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  const checksum = fnv1aHex(b64);
  return `CAP4E1:${checksum}.${b64}`;
}

export function decodeCap4eSyncCode<T = SyncPayloadLike>(code: string): T {
  const trimmed = code.trim();
  expect(
    trimmed.startsWith('CAP4E1:'),
    `Expected sync code starting with CAP4E1:, got: ${trimmed.slice(0, 24)}`,
  ).toBe(true);
  const body = trimmed.slice('CAP4E1:'.length);
  const dotIdx = body.indexOf('.');
  expect(dotIdx).toBe(8);
  const checksum = body.slice(0, 8).toLowerCase();
  const b64 = body.slice(9);
  expect(fnv1aHex(b64)).toBe(checksum);

  const padded =
    b64.replace(/-/g, '+').replace(/_/g, '/') +
    '='.repeat((4 - (b64.length % 4)) % 4);
  const json = Buffer.from(padded, 'base64').toString('utf8');
  return JSON.parse(json) as T;
}

export function createLegacySyncPayloadWithoutDst(
  overrides: Partial<Omit<SyncPayloadLike, 'controleBlancResults'>> = {},
): SyncPayloadLike {
  const now = Date.now();
  const base: SyncPayloadLike = {
    version: 1,
    exportedAt: now,
    deviceId: 'legacy_device_pre_f01',
    profile: {
      id: 'student_default',
      displayName: 'Élève Legacy',
      grade: '4e',
      createdAt: now - 86_400_000,
      updatedAt: now - 60_000,
    },
    settings: {
      theme: 'light',
      hasNotebook: true,
      dailyReviewCap: 12,
      speechRate: 1,
      ai: {
        enabled: false,
        provider: 'none',
        endpoint: '',
        apiKey: '',
        model: '',
        updatedAt: now - 60_000,
      },
      updatedAt: now - 60_000,
    },
    fsrs: {},
    notions: {},
    exams: {},
    sessions: [],
    calibrations: [],
    streak: {
      current: 1,
      best: 1,
      lastActiveDate: '2026-10-01',
      graceDaysUsedThisWeek: 0,
      updatedAt: now - 60_000,
    },
    packs: [],
    ...overrides,
  };
  delete base.controleBlancResults;
  return base;
}

export async function createDeviceBContext(
  browser: Browser,
  pageA: Page,
): Promise<DeviceBHandle> {
  const viewport = pageA.viewportSize();
  const mobile = await isMobileViewport(pageA);

  const context = await browser.newContext({
    baseURL: 'http://127.0.0.1:4173',
    ...(viewport !== null ? { viewport } : {}),
    isMobile: mobile,
    hasTouch: mobile,
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    serviceWorkers: 'allow',
    acceptDownloads: true,
  });
  context.setDefaultTimeout(15_000);
  context.setDefaultNavigationTimeout(20_000);

  const page = await context.newPage();
  const runtimeGuard = attachRuntimeErrorGuard(page);
  const networkGuard = await attachZeroExternalNetworkGuard(page);

  return {
    context,
    page,
    runtimeGuard,
    networkGuard,
    close: async () => {
      await networkGuard.detach();
      runtimeGuard.detach();
      await context.close();
    },
  };
}

/* =========================================================================
 * 5. SVG Geometry Collision & Containment Helper (F04)
 * ========================================================================= */

export interface SvgTextGeometryReport {
  svgRect: { left: number; top: number; right: number; bottom: number; width: number; height: number };
  texts: Array<{
    text: string;
    left: number;
    top: number;
    right: number;
    bottom: number;
    width: number;
    height: number;
  }>;
  outOfBounds: string[];
  collisions: string[];
}

export async function assertSvgTextsNonOverlappingAndInBounds(
  svgLocator: Locator,
  options: { tolerancePx?: number; boundsMarginPx?: number; minTexts?: number } = {},
): Promise<SvgTextGeometryReport> {
  await expect(svgLocator).toBeVisible();
  const tolerancePx = options.tolerancePx ?? 1;
  const boundsMarginPx = options.boundsMarginPx ?? 2;
  const minTexts = options.minTexts ?? 5;

  const report = await svgLocator.evaluate(
    (svgEl, opts) => {
      const sRect = svgEl.getBoundingClientRect();
      const svgRect = {
        left: sRect.left,
        top: sRect.top,
        right: sRect.right,
        bottom: sRect.bottom,
        width: sRect.width,
        height: sRect.height,
      };
      const textEls = Array.from(svgEl.querySelectorAll('text'));
      const texts: SvgTextGeometryReport['texts'] = [];
      for (const t of textEls) {
        const content = (t.textContent ?? '').trim();
        if (!content) continue;
        const style = window.getComputedStyle(t);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
          continue;
        }
        const r = t.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        texts.push({
          text: content,
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
          width: r.width,
          height: r.height,
        });
      }

      const outOfBounds: string[] = [];
      for (const item of texts) {
        if (
          item.left < svgRect.left - opts.boundsMarginPx ||
          item.top < svgRect.top - opts.boundsMarginPx ||
          item.right > svgRect.right + opts.boundsMarginPx ||
          item.bottom > svgRect.bottom + opts.boundsMarginPx
        ) {
          outOfBounds.push(
            `"${item.text}" [${item.left.toFixed(1)},${item.top.toFixed(1)}..${item.right.toFixed(1)},${item.bottom.toFixed(1)}] outside SVG [${svgRect.left.toFixed(1)},${svgRect.top.toFixed(1)}..${svgRect.right.toFixed(1)},${svgRect.bottom.toFixed(1)}]`,
          );
        }
      }

      const collisions: string[] = [];
      for (let i = 0; i < texts.length; i += 1) {
        const a = texts[i];
        if (!a) continue;
        for (let j = i + 1; j < texts.length; j += 1) {
          const b = texts[j];
          if (!b) continue;
          const overlapW = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const overlapH = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (overlapW > opts.tolerancePx && overlapH > opts.tolerancePx) {
            collisions.push(
              `"${a.text}" overlaps "${b.text}" by ${overlapW.toFixed(1)}×${overlapH.toFixed(1)}px`,
            );
          }
        }
      }

      return { svgRect, texts, outOfBounds, collisions };
    },
    { tolerancePx, boundsMarginPx },
  );

  expect(
    report.texts.length,
    `Expected at least ${minTexts} visible <text> labels in SVG, found ${report.texts.length}`,
  ).toBeGreaterThanOrEqual(minTexts);
  expect(
    report.outOfBounds,
    `SVG <text> labels escaped SVG bounds: ${report.outOfBounds.join(' ; ')}`,
  ).toEqual([]);
  expect(
    report.collisions,
    `SVG <text> pairwise collisions detected: ${report.collisions.join(' ; ')}`,
  ).toEqual([]);

  return report;
}

/* =========================================================================
 * 6. Vague 3 Rhythm & Keyboard Session Helpers
 * ========================================================================= */

export async function setStudyPaceInSettings(
  page: Page,
  pace: StudyPace,
): Promise<void> {
  const settingsView = page.getByTestId('settings-view');
  if (!(await settingsView.isVisible().catch(() => false))) {
    await navigateByHash(page, ROUTES.settings);
  }
  await expect(settingsView).toBeVisible();

  const selectControl = settingsView.getByTestId('settings-rhythm-select');
  const paceBtn = settingsView.getByTestId(`settings-rhythm-${pace}`);

  const hasSelect = await selectControl.isVisible().catch(() => false);
  const isNativeSelect =
    hasSelect &&
    (await selectControl.evaluate((el) => el.tagName.toUpperCase())) === 'SELECT';
  const hasBtn = await paceBtn.isVisible().catch(() => false);

  expect(
    isNativeSelect || hasBtn,
    `Expected <select data-testid="settings-rhythm-select"> or [data-testid="settings-rhythm-${pace}"] in SettingsView (F27)`,
  ).toBe(true);

  if (isNativeSelect) {
    await selectControl.selectOption(pace);
  } else {
    await paceBtn.click();
  }

  await expect
    .poll(
      async () => {
        const s = await readIdbStoreEntry<{ studyPace?: StudyPace }>(
          page,
          'settings',
          'userSettings',
        );
        return s?.studyPace;
      },
      {
        timeout: 8_000,
        message: `Expected settings.studyPace to persist as "${pace}" in IndexedDB`,
      },
    )
    .toBe(pace);
}

/**
 * Interactively clicks `[data-testid="home-rhythm-toggle"]` on HomeView to switch
 * `studyPace` and verifies persistence in IndexedDB `settings.userSettings`.
 */
export async function toggleHomeStudyPace(
  page: Page,
  targetPace?: StudyPace,
): Promise<StudyPace> {
  const homeToggle = page.getByTestId('home-rhythm-toggle');
  if (!(await homeToggle.isVisible().catch(() => false))) {
    await navigateByHash(page, ROUTES.home);
  }
  await expect(homeToggle).toBeVisible();

  const beforeSettings = await readIdbStoreEntry<{ studyPace?: StudyPace }>(
    page,
    'settings',
    'userSettings',
  );
  const currentPace: StudyPace = beforeSettings?.studyPace === 'fast' ? 'fast' : 'standard';
  const desiredPace: StudyPace =
    targetPace ?? (currentPace === 'fast' ? 'standard' : 'fast');

  if (currentPace !== desiredPace) {
    await homeToggle.click();
  }

  await expect
    .poll(
      async () => {
        const s = await readIdbStoreEntry<{ studyPace?: StudyPace }>(
          page,
          'settings',
          'userSettings',
        );
        return s?.studyPace ?? 'standard';
      },
      {
        timeout: 8_000,
        message: `Expected clicking [data-testid="home-rhythm-toggle"] to persist studyPace="${desiredPace}" in IndexedDB`,
      },
    )
    .toBe(desiredPace);

  return desiredPace;
}

export interface AnswerSessionCardOptions {
  viaEnterKey?: boolean;
  wrongAnswer?: boolean;
  confidence?: ConfidenceLevel;
  revealHints?: boolean;
  advance?: boolean;
}

export async function answerCurrentSessionCard(
  page: Page,
  opts: AnswerSessionCardOptions = {},
): Promise<{ phase: CardPhase; hintsRevealed: number }> {
  const card = page.getByTestId('session-card');
  await expect(card).toBeVisible();
  const phase = await getCurrentCardPhase(page);
  let hintsRevealed = 0;

  if (opts.revealHints) {
    const hintBtn = card.getByTestId('card-hint-btn');
    if (await hintBtn.isVisible().catch(() => false)) {
      await hintBtn.click();
      await expect(card.getByTestId('card-hint-box')).toBeVisible();
      hintsRevealed += 1;
      if (
        (await hintBtn.isVisible().catch(() => false)) &&
        (await hintBtn.isEnabled().catch(() => false))
      ) {
        await hintBtn.click();
        hintsRevealed += 1;
      }
    }
  }

  if (phase === 'worked_example') {
    if (opts.advance !== false) {
      if (opts.viaEnterKey) {
        await page.keyboard.press('Enter');
      } else {
        await page.getByTestId('card-next-btn').click();
      }
    }
    return { phase, hintsRevealed };
  }

  if (phase === 'paper_pencil' || phase === 'flashcard_recall') {
    await interactWithCurrentCard(page, {
      confidence: opts.confidence ?? 'hesitant',
      paperChecks: [0, 1, 2],
      flashcardRating: opts.wrongAnswer ? 'again' : 'good',
      skipGuidedToTest: false,
      stopAfterSubmit: opts.advance === false,
    });
    return { phase, hintsRevealed };
  }

  const inputArea = card.getByTestId('card-input-area');
  await expect(inputArea).toBeVisible();
  await answerQuestionInContainer(inputArea, {
    wrongAnswer: opts.wrongAnswer ?? false,
  });

  if (phase === 'autonomy') {
    const confLevel = opts.confidence ?? 'hesitant';
    const confBtn = card.getByTestId(`confidence-${confLevel}`);
    await expect(confBtn).toBeVisible();
    await confBtn.click();
  }

  const submitBtn = card.getByTestId('card-submit-btn');
  await expect(submitBtn).toBeEnabled();

  if (opts.viaEnterKey) {
    // Focus only single-line text/num inputs; never focus <textarea> or <button> so Enter submits via SessionPlayer (F07)
    const activeInput = inputArea
      .locator('input:visible:not([type="checkbox"]):not([type="radio"])')
      .first();
    if (await activeInput.isVisible().catch(() => false)) {
      await activeInput.focus();
    } else {
      await card.evaluate(() => {
        const active = document.activeElement;
        if (active instanceof HTMLElement) {
          const tag = active.tagName.toUpperCase();
          if (
            tag === 'TEXTAREA' ||
            tag === 'BUTTON' ||
            tag === 'A' ||
            tag === 'SELECT' ||
            tag === 'INPUT'
          ) {
            active.blur();
          }
        }
      });
    }
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('card-feedback')).toBeVisible();

    if (opts.advance !== false) {
      const progressBefore = await page
        .getByTestId('session-progress-indicator')
        .innerText();
      await page.keyboard.press('Enter');
      await expect
        .poll(async () => {
          if (
            await page
              .getByTestId('session-recap')
              .isVisible()
              .catch(() => false)
          ) {
            return 'recap';
          }
          const progressAfter = await page
            .getByTestId('session-progress-indicator')
            .innerText()
            .catch(() => '');
          return progressAfter !== progressBefore ? 'advanced' : 'same';
        })
        .not.toBe('same');
    }
  } else {
    await submitBtn.click();
    await expect(page.getByTestId('card-feedback')).toBeVisible();
    if (opts.advance !== false) {
      await page.getByTestId('card-next-btn').click();
    }
  }

  return { phase, hintsRevealed };
}
