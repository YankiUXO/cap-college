import { expect, test as base } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import {
  ROUTES,
  assertNoHorizontalOverflow,
  assertZeroDailyScore20,
  getNotebookToggleState,
  navigateViaUi,
  openApp,
  readInputOrText,
  setNotebookToggle,
} from './helpers/app';
import type { SubjectId } from './helpers/app';
import {
  attachRuntimeErrorGuard,
  attachZeroExternalNetworkGuard,
} from './helpers/network';
import type { RuntimeErrorGuard, ZeroExternalNetworkGuard } from './helpers/network';
import {
  completeFullSession,
  completePaperPencilCard,
  interactWithCurrentCard,
} from './helpers/session-driver';
import {
  deleteScheduledExam,
  generateSocraticPromptFromBlocker,
  launchPracticeFromBlocker,
  openBlockerAndSearch,
  scheduleExam,
} from './helpers/sync-parent';
import { futureDateIso } from './fixtures/test-data';

interface GuardedFixtures {
  runtimeGuard: RuntimeErrorGuard;
  networkGuard: ZeroExternalNetworkGuard;
}

const test = base.extend<GuardedFixtures>({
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

const SUBJECT_LABELS: Readonly<Record<SubjectId, RegExp>> = {
  maths: /math/i,
  fr: /fran[çc]ais/i,
  phys: /physique/i,
  svt: /\bsvt\b/i,
  hg: /histoire|g[ée]o|\bhg\b/i,
  en: /anglais|english/i,
  es: /espagnol|espa[ñn]ol/i,
  tech: /techno/i,
};

const FRENCH_STOP_WORDS: ReadonlySet<string> = new Set<string>([
  'pour',
  'dans',
  'avec',
  'sans',
  'entre',
  'tout',
  'tous',
  'plus',
  'moins',
  'tres',
  'comme',
  'dont',
  'etre',
  'avoir',
  'faire',
]);

interface SessionSnapshot {
  inRecap: boolean;
  phase: string;
  progressKey: string;
  promptText: string;
}

async function readSessionSnapshot(page: Page): Promise<SessionSnapshot> {
  return page.evaluate((): SessionSnapshot => {
    const isElementVisible = (el: Element | null): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) {
        return false;
      }
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') {
        return false;
      }
      return el.getClientRects().length > 0;
    };

    const findVisibleByTestId = (testId: string): HTMLElement | null => {
      const nodes = document.querySelectorAll(`[data-testid="${testId}"]`);
      for (const node of Array.from(nodes)) {
        if (isElementVisible(node)) {
          return node;
        }
      }
      return null;
    };

    const inRecap = findVisibleByTestId('session-recap') !== null;
    const badge = findVisibleByTestId('card-phase-badge');
    const phase = badge?.getAttribute('data-phase')?.trim() ?? '';

    const progressEl = findVisibleByTestId('session-progress-indicator');
    let progressKey = '';
    if (progressEl !== null) {
      const parts: string[] = [];
      const text = progressEl.innerText.replace(/\s+/g, ' ').trim();
      if (text.length > 0) {
        parts.push(text);
      }
      const ariaHolder =
        progressEl.hasAttribute('aria-valuenow') ||
        progressEl.hasAttribute('aria-valuemax') ||
        progressEl.hasAttribute('aria-valuetext')
          ? progressEl
          : progressEl.querySelector('[role="progressbar"], progress');
      if (ariaHolder !== null) {
        const valueNow =
          ariaHolder.getAttribute('aria-valuenow')?.trim() ??
          (ariaHolder instanceof HTMLProgressElement ? String(ariaHolder.value) : '');
        const valueMax =
          ariaHolder.getAttribute('aria-valuemax')?.trim() ??
          (ariaHolder instanceof HTMLProgressElement ? String(ariaHolder.max) : '');
        const valueText = ariaHolder.getAttribute('aria-valuetext')?.trim() ?? '';
        if (valueNow.length > 0) {
          parts.push(`now=${valueNow}`);
        }
        if (valueMax.length > 0) {
          parts.push(`max=${valueMax}`);
        }
        if (valueText.length > 0) {
          parts.push(`txt=${valueText}`);
        }
      }
      progressKey = parts.join('|');
    }

    const promptEl =
      findVisibleByTestId('card-question-prompt') ?? findVisibleByTestId('paper-pencil-card');
    const promptText = promptEl?.innerText.replace(/\s+/g, ' ').trim() ?? '';

    return { inRecap, phase, progressKey, promptText };
  });
}

async function assertZeroDailyScore20OnActiveOrRecap(page: Page): Promise<void> {
  if (await page.getByTestId('session-recap').isVisible()) {
    await assertZeroDailyScore20(page, 'session-recap');
    return;
  }
  await assertZeroDailyScore20(page, 'session-player', { excludeExerciseContent: true });
}

function normalizeWs(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

async function tryReadNumericStat(locator: Locator): Promise<number | null> {
  if (!(await locator.isVisible())) {
    return null;
  }
  const raw = await readInputOrText(locator);
  const match = /-?\d+(?:[.,]\d+)?/.exec(raw);
  if (!match || match[0] === undefined) {
    return null;
  }
  const parsed = Number.parseFloat(match[0].replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

async function advanceToPaperPencilCard(page: Page, maxSteps = 45): Promise<boolean> {
  const cardOrRecap = page
    .locator(
      '[data-testid="session-card"], [data-testid="paper-pencil-card"], [data-testid="session-recap"]',
    )
    .first();

  const scanRound = async (): Promise<boolean> => {
    for (let step = 0; step < maxSteps; step += 1) {
      await expect(cardOrRecap).toBeVisible();
      if (await page.getByTestId('session-recap').isVisible()) {
        return false;
      }
      if (await page.getByTestId('paper-pencil-card').isVisible()) {
        return true;
      }
      await interactWithCurrentCard(page, {
        skipGuidedToTest: false,
        checkConfidenceInvariant: true,
      });
    }
    return false;
  };

  if (await scanRound()) {
    return true;
  }

  const round2Btn = page.getByTestId('session-round2-btn');
  if (await round2Btn.isVisible()) {
    await round2Btn.click();
    await expect(page.getByTestId('session-recap')).toBeHidden();
    return scanRound();
  }

  return false;
}

async function selectSubjectInExamModal(modal: Locator, subject: SubjectId): Promise<void> {
  const control = modal.getByTestId('exam-subject-select');
  await expect(control).toBeVisible();
  const tagName = await control.evaluate((el) => el.tagName.toUpperCase());

  if (tagName === 'SELECT') {
    const matchedValue = await control.evaluate(
      (el, params: { subj: string; patternSource: string }) => {
        if (!(el instanceof HTMLSelectElement)) {
          return null;
        }
        const regex = new RegExp(params.patternSource, 'i');
        for (const opt of Array.from(el.options)) {
          if (opt.value.toLowerCase() === params.subj.toLowerCase()) {
            return opt.value;
          }
          if (regex.test(opt.textContent ?? '')) {
            return opt.value;
          }
        }
        return null;
      },
      { subj: subject, patternSource: SUBJECT_LABELS[subject].source },
    );
    expect(matchedValue, `Expected option for subject "${subject}" in exam-subject-select`).not.toBeNull();
    if (matchedValue !== null) {
      await control.selectOption(matchedValue);
    }
    return;
  }

  const dataMatch = control
    .locator(`[data-subject="${subject}"], [data-value="${subject}"], [value="${subject}"]`)
    .first();
  if ((await dataMatch.count()) > 0 && (await dataMatch.isVisible())) {
    await dataMatch.click();
    return;
  }

  const labelButton = control
    .locator('button, [role="tab"], [role="radio"], label')
    .filter({ hasText: SUBJECT_LABELS[subject] })
    .first();
  await expect(labelButton).toBeVisible();
  await labelButton.click();
}

async function readVisibleChapterIdsSnapshot(modal: Locator): Promise<string[]> {
  return modal.evaluate((root): string[] => {
    const options = Array.from(root.querySelectorAll('[data-testid="exam-chapter-option"]'));
    const ids: string[] = [];
    for (const opt of options) {
      if (!(opt instanceof HTMLElement)) {
        continue;
      }
      const style = window.getComputedStyle(opt);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        opt.getClientRects().length === 0
      ) {
        continue;
      }
      const id = (opt.getAttribute('data-chapter-id') ?? '').trim();
      if (id.length > 0) {
        ids.push(id);
      }
    }
    return ids;
  });
}

async function collectVisibleChapterIds(modal: Locator): Promise<string[]> {
  await expect(modal.getByTestId('exam-chapter-option').first()).toBeVisible();
  return readVisibleChapterIdsSnapshot(modal);
}

function normalizeForMatch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function deriveSearchKeyword(texts: readonly string[]): string {
  const normalizedTexts = texts.map((text) => normalizeForMatch(text));
  const seenNormalized = new Set<string>();
  let bestCandidate: { token: string; matchCount: number; length: number } | null = null;

  for (const sourceText of texts) {
    const tokens = sourceText.match(/[\p{L}]{4,}/gu) ?? [];
    for (const token of tokens) {
      const normalizedToken = normalizeForMatch(token);
      if (
        normalizedToken.length < 4 ||
        FRENCH_STOP_WORDS.has(normalizedToken) ||
        seenNormalized.has(normalizedToken)
      ) {
        continue;
      }
      seenNormalized.add(normalizedToken);

      let matchCount = 0;
      for (const candidate of normalizedTexts) {
        if (candidate.includes(normalizedToken)) {
          matchCount += 1;
        }
      }
      if (matchCount >= 1 && matchCount < texts.length) {
        const isBetter =
          bestCandidate === null ||
          matchCount < bestCandidate.matchCount ||
          (matchCount === bestCandidate.matchCount &&
            normalizedToken.length > bestCandidate.length);
        if (isBetter) {
          bestCandidate = {
            token,
            matchCount,
            length: normalizedToken.length,
          };
        }
      }
    }
  }

  if (bestCandidate !== null) {
    return bestCandidate.token;
  }

  const firstTitle = (texts[0] ?? '').trim();
  const hasDistinctTitle = texts.some(
    (text) => normalizeForMatch(text) !== normalizeForMatch(firstTitle),
  );
  if (firstTitle.length === 0 || !hasDistinctTitle) {
    throw new Error(
      'Unable to derive a discriminating search keyword from visible exam-chapter-option items',
    );
  }
  return firstTitle;
}

test.describe('Tier 1 — FA04: Paper-and-Pencil Companion, 3-Point Rubric & Notebook Toggle', () => {
  test('T1-FA04-01: home-notebook-toggle is visible, interactive, and switches accurately between Avec cahier and Sans cahier', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });

    const toggle = page.getByTestId('home-notebook-toggle');
    await expect(toggle).toBeVisible();

    const stateWhenOff = await setNotebookToggle(page, false);
    expect(stateWhenOff).toBe(false);
    expect(await getNotebookToggleState(page)).toBe(false);

    const stateWhenOn = await setNotebookToggle(page, true);
    expect(stateWhenOn).toBe(true);
    expect(await getNotebookToggleState(page)).toBe(true);

    await assertZeroDailyScore20(page);
    await assertNoHorizontalOverflow(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA04-02: notebook toggle preference persists across page.reload() for both Sans cahier and Avec cahier', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });

    await setNotebookToggle(page, false);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('home-notebook-toggle')).toBeVisible();
    await expect.poll(() => getNotebookToggleState(page)).toBe(false);

    await setNotebookToggle(page, true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('home-notebook-toggle')).toBeVisible();
    await expect.poll(() => getNotebookToggleState(page)).toBe(true);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA04-03: with Avec cahier enabled, daily session surfaces a paper-pencil-card keeping model solution and confidence hidden prior to reveal', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    await setNotebookToggle(page, true);
    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();

    const foundPaperPencil = await advanceToPaperPencilCard(page);
    expect(
      foundPaperPencil,
      'Expected at least one paper-pencil-card when Avec cahier is enabled',
    ).toBe(true);

    const paperCard = page.getByTestId('paper-pencil-card');
    await expect(paperCard).toBeVisible();
    expect((await paperCard.innerText()).trim().length).toBeGreaterThan(10);
    await expect(page.getByTestId('paper-reveal-btn')).toBeVisible();
    await expect(page.getByTestId('paper-reveal-btn')).toBeEnabled();
    await expect(page.getByTestId('paper-model-solution')).toBeHidden();
    await expect(page.getByTestId('card-confidence-group')).toBeHidden();

    await assertZeroDailyScore20(page, 'session-player', { excludeExerciseContent: true });
    await assertNoHorizontalOverflow(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA04-04: clicking paper-reveal-btn reveals non-empty paper-model-solution and all 3 metacognitive rubric items', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    await setNotebookToggle(page, true);
    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();

    const foundPaperPencil = await advanceToPaperPencilCard(page);
    expect(foundPaperPencil, 'Expected a paper-pencil-card in Avec cahier session').toBe(true);

    await expect(page.getByTestId('paper-model-solution')).toBeHidden();
    await page.getByTestId('paper-reveal-btn').click();

    const solution = page.getByTestId('paper-model-solution');
    await expect(solution).toBeVisible();
    expect((await solution.innerText()).trim().length).toBeGreaterThan(5);

    await expect(page.getByTestId('selfcheck-item-0')).toBeVisible();
    await expect(page.getByTestId('selfcheck-item-1')).toBeVisible();
    await expect(page.getByTestId('selfcheck-item-2')).toBeVisible();
    await expect(page.getByTestId('paper-complete-btn')).toBeVisible();
    await expect(page.getByTestId('card-confidence-group')).toBeHidden();

    await assertNoHorizontalOverflow(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA04-05: checking all 3 self-check rubric items and clicking paper-complete-btn advances session progress cleanly', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    await setNotebookToggle(page, true);
    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();

    const foundPaperPencil = await advanceToPaperPencilCard(page);
    expect(foundPaperPencil, 'Expected a paper-pencil-card in Avec cahier session').toBe(true);

    const before = await readSessionSnapshot(page);

    const { solutionText } = await completePaperPencilCard(page, [0, 1, 2], {
      checkConfidenceInvariant: true,
    });
    expect(solutionText.trim().length).toBeGreaterThan(5);

    await expect
      .poll(async () => {
        const current = await readSessionSnapshot(page);
        if (current.inRecap) {
          return true;
        }
        if (
          before.progressKey.length > 0 &&
          current.progressKey.length > 0 &&
          current.progressKey !== before.progressKey
        ) {
          return true;
        }
        return (
          before.promptText.length > 0 &&
          current.promptText.length > 0 &&
          current.promptText !== before.promptText
        );
      })
      .toBe(true);

    await assertZeroDailyScore20OnActiveOrRecap(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA04-06: with Sans cahier active, completing a full daily session produces zero paper_pencil cards', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    await setNotebookToggle(page, false);
    expect(await getNotebookToggleState(page)).toBe(false);

    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();

    const telemetry = await completeFullSession(page, {
      skipGuidedToTest: false,
      assertZeroScore20: true,
    });

    expect(telemetry.cardCount).toBeGreaterThanOrEqual(4);
    expect(telemetry.sawPaperPencil).toBe(false);
    expect(telemetry.phasesSeen).not.toContain('paper_pencil');

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });
});

test.describe('Tier 1 — FA05: Exam Retro-Planning (Real 4e Chapter Picker)', () => {
  test('T1-FA05-01: clicking home-exam-shortcut opens exam-modal with all canonical picker controls and zero overflow', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });

    await page.getByTestId('home-exam-shortcut').click();

    const modal = page.getByTestId('exam-modal');
    await expect(modal).toBeVisible();
    await expect(modal.getByTestId('exam-subject-select')).toBeVisible();
    await expect(modal.getByTestId('exam-chapter-search')).toBeVisible();
    await expect(modal.getByTestId('exam-chapter-option').first()).toBeVisible();
    await expect(modal.getByTestId('exam-date-input')).toBeVisible();
    await expect(modal.getByTestId('exam-title-input')).toBeVisible();
    await expect(modal.getByTestId('exam-submit-btn')).toBeVisible();

    const firstChapterId = await modal
      .getByTestId('exam-chapter-option')
      .first()
      .getAttribute('data-chapter-id');
    expect(firstChapterId).not.toBeNull();
    expect((firstChapterId ?? '').trim().length).toBeGreaterThan(0);

    await assertNoHorizontalOverflow(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA05-02: switching subjects (maths -> phys) dynamically populates distinct real 4e exam-chapter-option chapter IDs', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    await page.getByTestId('home-exam-shortcut').click();

    const modal = page.getByTestId('exam-modal');
    await expect(modal).toBeVisible();

    await selectSubjectInExamModal(modal, 'maths');
    const mathsIds = await collectVisibleChapterIds(modal);
    expect(mathsIds.length).toBeGreaterThanOrEqual(1);

    await selectSubjectInExamModal(modal, 'phys');
    await expect
      .poll(async () => {
        const currentIds = await readVisibleChapterIdsSnapshot(modal);
        const firstId = currentIds[0];
        return firstId !== undefined && !mathsIds.includes(firstId);
      })
      .toBe(true);

    const physIds = await collectVisibleChapterIds(modal);
    expect(physIds.length).toBeGreaterThanOrEqual(1);

    const mathsSet = new Set<string>(mathsIds);
    const overlap = physIds.filter((id) => mathsSet.has(id));
    expect(overlap).toEqual([]);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA05-03: typing a dynamically derived chapter keyword into exam-chapter-search filters visible 4e chapter options accurately', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    await page.getByTestId('home-exam-shortcut').click();

    const modal = page.getByTestId('exam-modal');
    await expect(modal).toBeVisible();
    await selectSubjectInExamModal(modal, 'maths');

    const options = modal.getByTestId('exam-chapter-option');
    await expect(options.first()).toBeVisible();
    const initialTexts = (await options.allInnerTexts())
      .map((text) => text.trim())
      .filter((text) => text.length > 0);
    expect(initialTexts.length).toBeGreaterThanOrEqual(2);

    const keyword = deriveSearchKeyword(initialTexts);
    const searchInput = modal.getByTestId('exam-chapter-search');
    await searchInput.fill(keyword);

    await expect
      .poll(async () => {
        const count = await options.count();
        let visibleCount = 0;
        for (let i = 0; i < count; i += 1) {
          if (i >= (await options.count())) {
            break;
          }
          if (await options.nth(i).isVisible()) {
            visibleCount += 1;
          }
        }
        return visibleCount >= 1 && visibleCount < initialTexts.length;
      })
      .toBe(true);

    const filteredTexts: string[] = [];
    const totalAfter = await options.count();
    for (let i = 0; i < totalAfter; i += 1) {
      if (i >= (await options.count())) {
        break;
      }
      const opt = options.nth(i);
      if (await opt.isVisible()) {
        filteredTexts.push((await opt.innerText()).trim());
      }
    }

    expect(filteredTexts.length).toBeGreaterThanOrEqual(1);
    expect(filteredTexts.length).toBeLessThan(initialTexts.length);
    const normalizedKeyword = normalizeForMatch(keyword);
    expect(
      filteredTexts.some((text) => normalizeForMatch(text).includes(normalizedKeyword)),
    ).toBe(true);
    expect(initialTexts.some((title) => !filteredTexts.includes(title))).toBe(true);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA05-04: scheduling an exam with a real 4e chapter displays it in home-upcoming-exams and persists across reload', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });

    const examTitle = 'DS Pythagore Tier1';
    const selection = await scheduleExam(page, {
      subject: 'maths',
      chapterQuery: 'Pythagore',
      dateIso: futureDateIso(5),
      title: examTitle,
    });

    expect(selection.chapterId).not.toBeNull();
    expect((selection.chapterId ?? '').trim().length).toBeGreaterThan(0);
    expect(selection.chapterText.trim().length).toBeGreaterThan(0);

    const upcoming = page.getByTestId('home-upcoming-exams');
    await expect(upcoming).toBeVisible();
    await expect(upcoming).toContainText(examTitle);
    await expect(upcoming.getByTestId('exam-delete-btn').first()).toBeVisible();

    const upcomingText = (await upcoming.innerText()).trim();
    const chapterTokens = (selection.chapterText.match(/[\p{L}]{4,}/gu) ?? []).map((token) =>
      normalizeForMatch(token),
    );
    const normalizedUpcoming = normalizeForMatch(upcomingText);
    const hasChapterContext = chapterTokens.some((token) => normalizedUpcoming.includes(token));
    const hasReadinessContext =
      /(?:j\s*[-–]?\s*\d+|\d+\s*jour|\d+\s*%|pr[êe]t|m[ée]thode|chapitre)/i.test(upcomingText);
    expect(
      hasChapterContext || hasReadinessContext,
      `Expected chapter or readiness context in home-upcoming-exams, got "${upcomingText}"`,
    ).toBe(true);

    await assertZeroDailyScore20(page);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('home-launch-btn')).toBeVisible();
    await expect(page.getByTestId('home-upcoming-exams')).toBeVisible();
    await expect(page.getByTestId('home-upcoming-exams')).toContainText(examTitle);
    await expect(
      page.getByTestId('home-upcoming-exams').getByTestId('exam-delete-btn').first(),
    ).toBeVisible();

    await assertZeroDailyScore20(page);
    await assertNoHorizontalOverflow(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA05-05: deleting a scheduled exam removes it from home-upcoming-exams and persists removal across reload', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });

    const sentinelTitle = 'DS Sentinelle Persistance';
    const examTitle = 'DS Suppression Persistance';

    await scheduleExam(page, {
      subject: 'maths',
      chapterQuery: 'Pythagore',
      dateIso: futureDateIso(9),
      title: sentinelTitle,
    });
    await scheduleExam(page, {
      subject: 'phys',
      dateIso: futureDateIso(6),
      title: examTitle,
    });

    const upcoming = page.getByTestId('home-upcoming-exams');
    await expect(upcoming).toContainText(sentinelTitle);
    await expect(upcoming).toContainText(examTitle);

    await deleteScheduledExam(page, examTitle);
    await expect(upcoming).toContainText(sentinelTitle);
    await expect(upcoming).not.toContainText(examTitle);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('home-launch-btn')).toBeVisible();
    await expect(page.getByTestId('home-upcoming-exams')).toContainText(sentinelTitle);
    await expect(page.getByTestId('home-upcoming-exams')).not.toContainText(examTitle);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });
});

test.describe('Tier 1 — FA06: Homework Blocker Triage & 1-Click Socratic Prompt', () => {
  test('T1-FA06-01: clicking home-blocker-shortcut opens blocker-drawer with blocker-search-input and zero overflow', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });

    await page.getByTestId('home-blocker-shortcut').click();
    const drawer = page.getByTestId('blocker-drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer.getByTestId('blocker-search-input')).toBeVisible();
    await expect(drawer.getByTestId('blocker-search-input')).toBeEditable();

    await assertNoHorizontalOverflow(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA06-02: searching "Pythagore" in blocker-drawer returns concrete 4e blocker-result-card with non-empty method guidance offline', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });

    const { results, resultCount } = await openBlockerAndSearch(page, 'Pythagore', {
      expectResults: true,
    });
    expect(resultCount).toBeGreaterThanOrEqual(1);

    const methodTextLocator = results.first().getByTestId('blocker-method-text').first();
    await expect(methodTextLocator).toBeVisible();
    const methodText = (await methodTextLocator.innerText()).trim();
    expect(methodText.length).toBeGreaterThan(10);

    await assertNoHorizontalOverflow(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA06-03: clicking blocker-practice-btn launches a targeted #/session directly and plays at least 1 card cleanly', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });

    await openBlockerAndSearch(page, 'Pythagore', { expectResults: true });
    await launchPracticeFromBlocker(page, 0);

    await expect(page.getByTestId('session-player')).toBeVisible();
    await expect(
      page.locator('[data-testid="session-card"], [data-testid="paper-pencil-card"]').first(),
    ).toBeVisible();
    const initialSessionText = (await page.getByTestId('session-player').innerText()).trim();
    const step = await interactWithCurrentCard(page, { skipGuidedToTest: false });
    expect(step.phase.length).toBeGreaterThan(0);

    if (step.subject.trim().length > 0) {
      expect(
        step.subject,
        `Expected Blocker practice launched from "Pythagore" to target Maths, got "${step.subject}"`,
      ).toMatch(/math/i);
    } else {
      expect(initialSessionText).toMatch(/math|pythagore|hypot[ée]nuse|triangle/i);
    }

    await assertZeroDailyScore20OnActiveOrRecap(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA06-04: clicking blocker-socratic-btn generates a non-empty local French Socratic tutoring prompt with zero network calls', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });

    await openBlockerAndSearch(page, 'Pythagore', { expectResults: true });
    const { promptText, copyBtn } = await generateSocraticPromptFromBlocker(page, 0);

    expect(promptText.trim().length).toBeGreaterThan(30);
    expect(promptText).toMatch(/(?:aide|indice|question|[ée]tape|r[ée]ponse|4e|tuteur|guid)/i);
    await expect(copyBtn).toBeVisible();
    await expect(copyBtn).toBeEnabled();

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA06-05: clicking socratic-copy-btn copies the Socratic prompt cleanly without errors and keeps socratic-prompt-box intact', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    const origin = new URL(page.url()).origin;
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin });

    await openBlockerAndSearch(page, 'Pythagore', { expectResults: true });
    const { promptText, copyBtn } = await generateSocraticPromptFromBlocker(page, 0);
    expect(promptText.trim().length).toBeGreaterThan(30);

    await copyBtn.click();

    const promptBox = page.locator('[data-testid="socratic-prompt-box"]:visible').first();
    await expect(promptBox).toBeVisible();
    const afterPromptText = (await readInputOrText(promptBox)).trim();
    expect(afterPromptText.length).toBeGreaterThan(30);

    let clipboardText = '';
    await expect
      .poll(async () => {
        clipboardText = (await page.evaluate(() => navigator.clipboard.readText())).trim();
        return clipboardText.length;
      })
      .toBeGreaterThan(30);

    const normalizedClipboard = normalizeWs(clipboardText);
    const normalizedBox = normalizeWs(afterPromptText);
    expect(normalizedClipboard).toMatch(
      /(?:aide|indice|question|[ée]tape|r[ée]ponse|4e|tuteur|guid)/i,
    );
    expect(normalizedBox).toContain(normalizedClipboard.slice(0, 30));

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });
});

test.describe('Tier 1 — FA07: Session Interleaving, Recap Zero-/20, Round 2 & Soft Streak', () => {
  test('T1-FA07-01: full daily session completes a compact deck interleaving >= 2 distinct subjects with zero /20', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();

    const telemetry = await completeFullSession(page, {
      skipGuidedToTest: false,
      assertZeroScore20: true,
    });

    expect(telemetry.cardCount).toBeGreaterThanOrEqual(4);
    expect(telemetry.cardCount).toBeLessThanOrEqual(40);
    expect(
      telemetry.subjectsSeen.length,
      `Expected >= 2 interleaved subjects in daily session, saw: ${JSON.stringify(telemetry.subjectsSeen)}`,
    ).toBeGreaterThanOrEqual(2);

    await assertZeroDailyScore20(page, 'session-recap');
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA07-02: completing Round 1 displays session-recap with concrete methods, Round 2 CTA, finish CTA, and strict zero /20', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();

    const telemetry = await completeFullSession(page, {
      skipGuidedToTest: true,
      confidence: 'hesitant',
      assertZeroScore20: true,
    });
    expect(telemetry.cardCount).toBeGreaterThanOrEqual(4);

    const recap = page.getByTestId('session-recap');
    await expect(recap).toBeVisible();

    const methods = page.getByTestId('session-recap-methods');
    await expect(methods).toBeVisible();
    expect((await methods.innerText()).trim().length).toBeGreaterThan(5);

    const round2Btn = page.getByTestId('session-round2-btn');
    await expect(round2Btn).toBeVisible();
    await expect(round2Btn).toBeEnabled();
    await expect(round2Btn).toContainText(/encore un round/i);

    const finishBtn = page.getByTestId('session-finish-btn');
    await expect(finishBtn).toBeVisible();
    await expect(finishBtn).toBeEnabled();

    await assertZeroDailyScore20(page, 'session-recap');
    await assertNoHorizontalOverflow(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA07-03: clicking session-round2-btn runs Round 2 and returns cleanly to session-recap with zero /20', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();

    const telemetry = await completeFullSession(page, {
      skipGuidedToTest: true,
      confidence: 'hesitant',
      playRound2: true,
      assertZeroScore20: true,
    });

    expect(telemetry.cardCount).toBeGreaterThanOrEqual(4);
    expect(telemetry.round2CardCount).toBeGreaterThanOrEqual(1);
    expect(telemetry.steps.length).toBe(telemetry.cardCount + telemetry.round2CardCount);

    await expect(page.getByTestId('session-recap')).toBeVisible();
    await assertZeroDailyScore20(page, 'session-recap');
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA07-04: clicking session-finish-btn returns cleanly to #/ with home-launch-btn visible, zero /20, and persisted progress', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();

    const telemetry = await completeFullSession(page, {
      skipGuidedToTest: true,
      confidence: 'hesitant',
      assertZeroScore20: true,
    });
    expect(telemetry.cardCount).toBeGreaterThanOrEqual(4);

    await page.getByTestId('session-finish-btn').click();

    await expect(page.getByTestId('home-launch-btn')).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => window.location.hash))
      .toMatch(/^(?:|#|#\/(?:[?#].*)?)$/);
    await assertZeroDailyScore20(page);
    await assertNoHorizontalOverflow(page);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('home-launch-btn')).toBeVisible();
    await navigateViaUi(page, 'progress');
    await expect(page.getByTestId('progress-view')).toBeVisible();
    await expect(page.getByTestId('progress-streak-value')).toBeVisible();
    await expect
      .poll(async () => (await tryReadNumericStat(page.getByTestId('progress-streak-value'))) ?? -1)
      .toBeGreaterThanOrEqual(1);
    await assertZeroDailyScore20(page, 'progress-view');

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA07-05: #/progress displays solidified methods, soft streak >= 1 persisting across reload, exam readiness, and strict zero /20', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    await scheduleExam(page, {
      subject: 'maths',
      chapterQuery: 'Pythagore',
      dateIso: futureDateIso(5),
      title: 'DS Progrès Persistance',
    });

    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();

    await completeFullSession(page, {
      skipGuidedToTest: true,
      confidence: 'hesitant',
      assertZeroScore20: true,
    });
    await page.getByTestId('session-finish-btn').click();
    await expect(page.getByTestId('home-launch-btn')).toBeVisible();

    await navigateViaUi(page, 'progress');
    await expect(page.getByTestId('progress-view')).toBeVisible();

    const methodsEl = page.getByTestId('progress-methods-solidified');
    const streakEl = page.getByTestId('progress-streak-value');
    const readinessEl = page.getByTestId('progress-exam-readiness');

    await expect(methodsEl).toBeVisible();
    await expect(streakEl).toBeVisible();
    await expect(readinessEl).toBeVisible();

    await expect
      .poll(async () => (await tryReadNumericStat(streakEl)) ?? -1)
      .toBeGreaterThanOrEqual(1);
    await expect
      .poll(async () => (await methodsEl.innerText()).trim().length)
      .toBeGreaterThan(0);
    await expect
      .poll(async () => (await readinessEl.innerText()).trim().length)
      .toBeGreaterThan(0);

    await assertZeroDailyScore20(page, 'progress-view');
    await assertNoHorizontalOverflow(page);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('progress-view')).toBeVisible();
    await expect(page.getByTestId('progress-streak-value')).toBeVisible();
    await expect(page.getByTestId('progress-methods-solidified')).toBeVisible();
    await expect(page.getByTestId('progress-exam-readiness')).toBeVisible();

    await expect
      .poll(async () => (await tryReadNumericStat(page.getByTestId('progress-streak-value'))) ?? -1)
      .toBeGreaterThanOrEqual(1);
    await expect
      .poll(async () => (await page.getByTestId('progress-methods-solidified').innerText()).trim().length)
      .toBeGreaterThan(0);
    await assertZeroDailyScore20(page, 'progress-view');

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });
});
