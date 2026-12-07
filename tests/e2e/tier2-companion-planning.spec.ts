import { test, expect } from '@playwright/test';
import type { Dialog, Locator, Page, Request } from '@playwright/test';
import {
  ROUTES,
  assertZeroDailyScore20,
  getNotebookToggleState,
  navigateByHash,
  navigateViaUi,
  openApp,
  readNumericStat,
  setNotebookToggle,
} from './helpers/app';
import type { SubjectId } from './helpers/app';
import {
  attachRuntimeErrorGuard,
  attachZeroExternalNetworkGuard,
  withOfflineContext,
} from './helpers/network';
import type { ZeroExternalNetworkGuard } from './helpers/network';
import {
  completeFullSession,
  completePaperPencilCard,
  getCurrentCardPhase,
  interactWithCurrentCard,
} from './helpers/session-driver';
import {
  assertNoXssOrPrototypePollution,
  deleteScheduledExam,
  generateSocraticPromptFromBlocker,
  openBlockerAndSearch,
  scheduleExam,
} from './helpers/sync-parent';
import { futureDateIso, pastDateIso } from './fixtures/test-data';

const SOCRATIC_FRENCH_GUIDANCE_REGEX =
  /guide|indice|[ée]tape|question|ne\s+(?:donne|r[ée]v[èe]le|fournis)\s+pas|sans\s+(?:donner|r[ée]v[èe]ler)|socrat|accompagn|raisonnement/i;

const SUBJECT_LABEL_PATTERNS: Readonly<Record<SubjectId, RegExp>> = {
  maths: /math/i,
  fr: /fran[çc]ais/i,
  phys: /physique/i,
  svt: /\bsvt\b/i,
  hg: /histoire|g[ée]o|\bhg\b/i,
  en: /anglais|english/i,
  es: /espagnol|espa[ñn]ol/i,
  tech: /techno/i,
};

async function settleFrames(page: Page, frameCount = 4): Promise<void> {
  await page.evaluate(
    (count: number) =>
      new Promise<void>((resolve) => {
        let remaining = Math.max(1, count);
        const tick = (): void => {
          remaining -= 1;
          if (remaining <= 0) {
            resolve();
            return;
          }
          window.requestAnimationFrame(tick);
        };
        window.requestAnimationFrame(tick);
      }),
    frameCount,
  );
}

async function quitActiveSession(page: Page): Promise<void> {
  const quitBtn = page.getByTestId('card-quit-btn');
  await expect(quitBtn).toBeVisible();

  const onDialog = (dialog: Dialog): void => {
    void dialog.accept();
  };
  page.on('dialog', onDialog);
  try {
    await quitBtn.click();
  } finally {
    page.off('dialog', onDialog);
  }

  await expect(page.getByTestId('home-launch-btn')).toBeVisible();
  await expect(page.getByTestId('session-player')).toBeHidden();
}

async function clickNotebookToggleOnce(page: Page): Promise<void> {
  const toggle = page.getByTestId('home-notebook-toggle');
  await expect(toggle).toBeVisible();
  const tagName = await toggle.evaluate((el) => el.tagName.toUpperCase());

  if (tagName === 'BUTTON' || tagName === 'INPUT' || tagName === 'LABEL') {
    await toggle.click();
    return;
  }

  const nestedInteractive = toggle
    .locator('button:visible, [role="switch"]:visible, label:visible')
    .first();
  if ((await nestedInteractive.count()) > 0) {
    await nestedInteractive.click();
    return;
  }

  const nestedCheckbox = toggle.locator('input[type="checkbox"]').first();
  if ((await nestedCheckbox.count()) > 0) {
    await nestedCheckbox.click({ force: true });
    return;
  }

  await toggle.click();
}

async function waitForStableNotebookState(
  page: Page,
  expected: boolean,
  stableTicksRequired = 4,
): Promise<void> {
  let stableTicks = 0;
  await expect
    .poll(
      async () => {
        const current = await getNotebookToggleState(page);
        if (current !== expected) {
          stableTicks = 0;
          return false;
        }
        stableTicks += 1;
        return stableTicks >= stableTicksRequired;
      },
      {
        intervals: [100, 120, 150, 200],
        message: `Expected [data-testid="home-notebook-toggle"] to stay stably "${String(expected)}" across ${stableTicksRequired} consecutive checks`,
      },
    )
    .toBe(true);
  await settleFrames(page, 4);
}

async function isCurrentCardPaperPencil(page: Page): Promise<boolean> {
  if (await page.getByTestId('paper-pencil-card').isVisible()) {
    return true;
  }
  const badge = page.getByTestId('card-phase-badge');
  if (await badge.isVisible()) {
    return (await badge.getAttribute('data-phase')) === 'paper_pencil';
  }
  return false;
}

async function scanActiveSessionForPaperPencil(
  page: Page,
  maxSteps: number,
): Promise<boolean> {
  const recap = page.getByTestId('session-recap');
  for (let step = 0; step < maxSteps; step += 1) {
    if (await recap.isVisible()) {
      return false;
    }
    if (await isCurrentCardPaperPencil(page)) {
      return true;
    }
    await interactWithCurrentCard(page, { skipGuidedToTest: false });
  }
  return false;
}

async function openExplorerSubjectList(
  page: Page,
  subjectId: SubjectId,
): Promise<Locator> {
  const explorerView = page.getByTestId('explorer-view');
  const subjectTab = page.getByTestId(`explorer-subject-${subjectId}`);
  const detail = page.getByTestId('explorer-chapter-detail');
  const visibleChapters = page.locator('[data-testid="explorer-chapter-card"]:visible');

  if (!(await explorerView.isVisible())) {
    await navigateByHash(page, ROUTES.explorer);
  } else if (
    !(await subjectTab.isVisible()) ||
    ((await detail.isVisible()) && (await visibleChapters.count()) === 0)
  ) {
    const excludedExplorerButtons =
      ':not([data-testid="explorer-method-practice-btn"])' +
      ':not([data-testid="explorer-open-langues"])' +
      ':not([data-testid="explorer-open-controle-blanc"])' +
      ':not([data-testid^="explorer-subject-"])' +
      ':not([data-testid="explorer-chapter-card"])';

    const backByAria = explorerView
      .locator(
        `button[aria-label*="retour" i]:visible:enabled${excludedExplorerButtons}, ` +
          `button[aria-label*="fermer" i]:visible:enabled${excludedExplorerButtons}, ` +
          `button[aria-label*="close" i]:visible:enabled${excludedExplorerButtons}`,
      )
      .first();

    const backByText = detail
      .locator(`button:visible:enabled${excludedExplorerButtons}`)
      .filter({ hasText: /^\s*(?:←|‹|retour|fermer|close)\b/i })
      .first();

    if ((await backByAria.count()) > 0) {
      await backByAria.click();
      await settleFrames(page, 2);
    } else if ((await backByText.count()) > 0) {
      await backByText.click();
      await settleFrames(page, 2);
    }

    if (
      !(await subjectTab.isVisible()) ||
      ((await detail.isVisible()) && (await visibleChapters.count()) === 0)
    ) {
      await navigateByHash(page, ROUTES.home);
      await navigateByHash(page, ROUTES.explorer);
    }
  }

  await expect(subjectTab).toBeVisible();
  await subjectTab.scrollIntoViewIfNeeded();
  await subjectTab.click();
  await expect(visibleChapters.first()).toBeVisible();
  return visibleChapters;
}

async function reachPaperPencilCard(
  page: Page,
  options?: { startFromCurrentSession?: boolean },
): Promise<void> {
  let found = false;

  if (options?.startFromCurrentSession && (await page.getByTestId('session-player').isVisible())) {
    found = await scanActiveSessionForPaperPencil(page, 25);
  }

  if (!found) {
    const round2Btn = page.getByTestId('session-round2-btn');
    if (await round2Btn.isVisible()) {
      await round2Btn.click();
      await expect(page.getByTestId('session-recap')).toBeHidden();
      found = await scanActiveSessionForPaperPencil(page, 20);
    }
  }

  if (!found) {
    await navigateByHash(page, ROUTES.home);
    await setNotebookToggle(page, true);
    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();
    found = await scanActiveSessionForPaperPencil(page, 30);

    if (!found) {
      const round2Btn = page.getByTestId('session-round2-btn');
      if (await round2Btn.isVisible()) {
        await round2Btn.click();
        await expect(page.getByTestId('session-recap')).toBeHidden();
        found = await scanActiveSessionForPaperPencil(page, 20);
      }
    }
  }

  if (!found) {
    const subjects: readonly SubjectId[] = ['maths', 'phys', 'fr', 'svt'];
    for (const subjectId of subjects) {
      if (found) {
        break;
      }

      const visibleChapters = await openExplorerSubjectList(page, subjectId);
      const limit = Math.min(await visibleChapters.count(), 4);

      for (let i = 0; i < limit; i += 1) {
        if (!(await visibleChapters.nth(i).isVisible())) {
          await openExplorerSubjectList(page, subjectId);
        }
        if (i >= (await visibleChapters.count())) {
          break;
        }

        const targetChapter = visibleChapters.nth(i);
        await targetChapter.scrollIntoViewIfNeeded();
        await targetChapter.click();
        await expect(page.getByTestId('explorer-chapter-detail')).toBeVisible();
        await settleFrames(page, 2);

        const practiceBtn = page
          .locator('[data-testid="explorer-method-practice-btn"]:visible')
          .first();
        if ((await practiceBtn.count()) > 0) {
          await practiceBtn.click();
          await expect(page.getByTestId('session-player')).toBeVisible();
          found = await scanActiveSessionForPaperPencil(page, 12);
          if (found) {
            break;
          }
        }
      }
    }
  }

  expect(
    found,
    'Must deterministically reach a paper_pencil card when Avec cahier is enabled',
  ).toBe(true);
}

async function selectExamSubjectInModal(
  modal: Locator,
  subject: SubjectId,
): Promise<void> {
  const subjectControl = modal.getByTestId('exam-subject-select');
  await expect(subjectControl).toBeVisible();
  const tagName = await subjectControl.evaluate((el) => el.tagName.toUpperCase());

  if (tagName === 'SELECT') {
    await subjectControl.selectOption(subject);
    return;
  }

  const byAttr = subjectControl
    .locator(
      `[data-subject-id="${subject}"], [data-subject="${subject}"], [value="${subject}"]`,
    )
    .first();
  if ((await byAttr.count()) > 0) {
    await byAttr.click();
    return;
  }

  const byLabel = subjectControl
    .locator('button, [role="option"], [role="radio"], label')
    .filter({ hasText: SUBJECT_LABEL_PATTERNS[subject] })
    .first();
  await expect(byLabel).toBeVisible();
  await byLabel.click();
}

async function closeOverlayPanel(page: Page, panel: Locator): Promise<void> {
  if (await panel.isVisible()) {
    const excludedPanelButtons =
      ':not([data-testid="exam-chapter-option"])' +
      ':not([data-testid="exam-submit-btn"])' +
      ':not([data-testid="blocker-practice-btn"])' +
      ':not([data-testid="blocker-socratic-btn"])' +
      ':not([data-testid="socratic-copy-btn"])';

    const closeByAria = panel
      .locator(
        `button[aria-label*="fermer" i]:visible:enabled${excludedPanelButtons}, ` +
          `button[aria-label*="close" i]:visible:enabled${excludedPanelButtons}, ` +
          `button[aria-label*="annuler" i]:visible:enabled${excludedPanelButtons}`,
      )
      .first();

    const closeByWord = panel
      .locator(`button:visible:enabled${excludedPanelButtons}`)
      .filter({ hasText: /^\s*(?:fermer|close|annuler|retour)\s*$/i })
      .first();

    const closeBySymbol = panel
      .locator(`button:visible:enabled${excludedPanelButtons}`)
      .filter({ hasText: /^\s*(?:×|✕)\s*$/ })
      .first();

    if ((await closeByAria.count()) > 0) {
      await closeByAria.click();
    } else if ((await closeByWord.count()) > 0) {
      await closeByWord.click();
    } else if ((await closeBySymbol.count()) > 0) {
      await closeBySymbol.click();
    } else {
      await page.keyboard.press('Escape');
    }

    await settleFrames(page, 3);
    if (await panel.isVisible()) {
      await page.keyboard.press('Escape');
    }
  }

  await expect(panel).toBeHidden();
}

test.describe('Tier 2 — FA04: Paper-and-Pencil Companion, 3-Point Rubric & Notebook Toggle', () => {
  test('FA04-T2-01: toggling Sans cahier adapts daily session so paper_pencil cards are avoided', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      await setNotebookToggle(page, false);
      expect(await getNotebookToggleState(page)).toBe(false);

      await page.getByTestId('home-launch-btn').click();
      await expect(page.getByTestId('session-player')).toBeVisible();

      const telemetry = await completeFullSession(page, {
        skipGuidedToTest: false,
        assertZeroScore20: true,
      });

      expect(telemetry.cardCount).toBeGreaterThanOrEqual(1);
      expect(
        telemetry.sawPaperPencil,
        'Sans cahier mode MUST avoid/replace paper_pencil cards',
      ).toBe(false);
      expect(telemetry.phasesSeen).not.toContain('paper_pencil');

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA04-T2-02: rapid toggling of home-notebook-toggle stabilizes to final state and persists after reload', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      await setNotebookToggle(page, true);
      expect(await getNotebookToggleState(page)).toBe(true);

      // 5 rapid clicks from true -> settles on false
      for (let i = 0; i < 5; i += 1) {
        await clickNotebookToggleOnce(page);
      }
      await waitForStableNotebookState(page, false);

      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('home-launch-btn')).toBeVisible();
      await expect.poll(() => getNotebookToggleState(page)).toBe(false);

      // 3 rapid clicks from false -> settles on true
      for (let i = 0; i < 3; i += 1) {
        await clickNotebookToggleOnce(page);
      }
      await waitForStableNotebookState(page, true);

      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('home-launch-btn')).toBeVisible();
      await waitForStableNotebookState(page, true, 3);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA04-T2-03: on paper-pencil-card, paper-model-solution stays hidden before clicking paper-reveal-btn', async ({
    page,
  }) => {
    test.slow();
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      await reachPaperPencilCard(page);

      await expect(page.getByTestId('paper-pencil-card')).toBeVisible();
      await expect(page.getByTestId('paper-reveal-btn')).toBeVisible();
      await expect(
        page.getByTestId('paper-model-solution'),
        'Model solution MUST NOT spoil answer before clicking paper-reveal-btn',
      ).toBeHidden();
      await expect(
        page.getByTestId('card-confidence-group'),
        'paper_pencil card MUST NOT display confidence calibration',
      ).toBeHidden();

      await page.getByTestId('paper-reveal-btn').click();

      const solution = page.getByTestId('paper-model-solution');
      await expect(solution).toBeVisible();
      expect((await solution.innerText()).trim().length).toBeGreaterThan(0);

      await expect(page.getByTestId('selfcheck-item-0')).toBeVisible();
      await expect(page.getByTestId('selfcheck-item-1')).toBeVisible();
      await expect(page.getByTestId('selfcheck-item-2')).toBeVisible();
      await expect(page.getByTestId('paper-complete-btn')).toBeVisible();

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA04-T2-04: partial rubric check (1 of 3 selfcheck-item-0 and 0 of 3) still completes cleanly via paper-complete-btn', async ({
    page,
  }) => {
    test.slow();
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      // First paper-pencil card: check only 1 of 3 items
      await reachPaperPencilCard(page);
      const firstResult = await completePaperPencilCard(page, [0], {
        checkConfidenceInvariant: true,
      });
      expect(firstResult.solutionText.length).toBeGreaterThan(0);

      // Second paper-pencil card: check 0 of 3 items
      await reachPaperPencilCard(page, { startFromCurrentSession: true });
      const secondResult = await completePaperPencilCard(page, [], {
        checkConfidenceInvariant: true,
      });
      expect(secondResult.solutionText.length).toBeGreaterThan(0);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA04-T2-05: reloading after toggling Sans cahier and returning from #/session preserves Sans cahier', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      await setNotebookToggle(page, false);
      await waitForStableNotebookState(page, false);

      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('home-launch-btn')).toBeVisible();
      await expect.poll(() => getNotebookToggleState(page)).toBe(false);

      await page.getByTestId('home-launch-btn').click();
      await expect(page.getByTestId('session-player')).toBeVisible();
      expect(await isCurrentCardPaperPencil(page)).toBe(false);

      await interactWithCurrentCard(page);
      if (await page.getByTestId('card-quit-btn').isVisible()) {
        await quitActiveSession(page);
      } else {
        await page.getByTestId('session-finish-btn').click();
        await expect(page.getByTestId('home-launch-btn')).toBeVisible();
      }

      await expect.poll(() => getNotebookToggleState(page)).toBe(false);

      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('home-launch-btn')).toBeVisible();
      await expect.poll(() => getNotebookToggleState(page)).toBe(false);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });
});

test.describe('Tier 2 — FA05: Exam Retro-Planning Boundary & Security Guards', () => {
  test('FA05-T2-01: submitting exam-modal without selecting any chapter prevents empty-chapter exam (V10 bug guard)', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      await page.getByTestId('home-exam-shortcut').click();
      const modal = page.getByTestId('exam-modal');
      await expect(modal).toBeVisible();

      await selectExamSubjectInModal(modal, 'maths');
      await modal.getByTestId('exam-date-input').fill(futureDateIso(7));
      const titleInput = modal.getByTestId('exam-title-input');
      if (await titleInput.isVisible()) {
        await titleInput.fill('Contrôle sans chapitre');
      }

      // Intentionally do NOT select any exam-chapter-option
      const submitBtn = modal.getByTestId('exam-submit-btn');
      await expect(submitBtn).toBeVisible();

      if (await submitBtn.isEnabled()) {
        await submitBtn.click();
        await settleFrames(page, 4);
      }
      await expect(
        modal,
        'exam-modal MUST stay open and block creation when zero chapters are selected',
      ).toBeVisible();

      await closeOverlayPanel(page, modal);

      await expect(page.getByTestId('exam-delete-btn')).toHaveCount(0);
      const upcoming = page.getByTestId('home-upcoming-exams');
      if (await upcoming.isVisible()) {
        expect(await upcoming.innerText()).not.toContain('Contrôle sans chapitre');
      }

      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('home-launch-btn')).toBeVisible();
      await settleFrames(page, 6);
      await expect(page.getByTestId('exam-delete-btn')).toHaveCount(0);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA05-T2-02: searching nonexistent chapter in exam-chapter-search shows 0 options gracefully and recovers on clear', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      await page.getByTestId('home-exam-shortcut').click();
      const modal = page.getByTestId('exam-modal');
      await expect(modal).toBeVisible();

      await selectExamSubjectInModal(modal, 'maths');

      const chapterOptions = modal.locator('[data-testid="exam-chapter-option"]:visible');
      await expect(chapterOptions.first()).toBeVisible();
      const initialCount = await chapterOptions.count();
      expect(initialCount).toBeGreaterThanOrEqual(1);

      const searchInput = modal.getByTestId('exam-chapter-search');
      await expect(searchInput).toBeVisible();
      await searchInput.fill('zzzz_chapitre_inexistant_999');

      await expect(chapterOptions).toHaveCount(0);
      await expect(modal).toBeVisible();

      await searchInput.fill('');
      await expect(chapterOptions.first()).toBeVisible();
      await expect(chapterOptions).toHaveCount(initialCount);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA05-T2-03: scheduling exam with past date is rejected or handled safely without NaN or crash', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      await page.getByTestId('home-exam-shortcut').click();
      const modal = page.getByTestId('exam-modal');
      await expect(modal).toBeVisible();

      await selectExamSubjectInModal(modal, 'maths');
      const firstChapter = modal.locator('[data-testid="exam-chapter-option"]:visible').first();
      await expect(firstChapter).toBeVisible();
      await firstChapter.click();

      await modal.getByTestId('exam-date-input').fill(pastDateIso(5));
      const titleInput = modal.getByTestId('exam-title-input');
      if (await titleInput.isVisible()) {
        await titleInput.fill('Contrôle passé test');
      }

      const submitBtn = modal.getByTestId('exam-submit-btn');
      await expect(submitBtn).toBeVisible();
      if (await submitBtn.isEnabled()) {
        await submitBtn.click();
        await settleFrames(page, 10);
      }

      if (await modal.isVisible()) {
        // Past date rejected cleanly by validation
        await closeOverlayPanel(page, modal);
        await expect(page.getByTestId('home-launch-btn')).toBeVisible();
        await expect(page.getByTestId('exam-delete-btn')).toHaveCount(0);
        const homeText = (await page.getByTestId('app-shell').innerText()).trim();
        expect(homeText).not.toMatch(/\b(?:NaN|Infinity|undefined)\b/);
      } else {
        // Past/overdue exam accepted safely: verify zero NaN across Home, Progress, and Parent
        const upcoming = page.getByTestId('home-upcoming-exams');
        if (await upcoming.isVisible()) {
          expect(await upcoming.innerText()).not.toMatch(/\b(?:NaN|Infinity|undefined)\b/);
        }
        expect((await page.getByTestId('app-shell').innerText()).trim()).not.toMatch(
          /\b(?:NaN|Infinity|undefined)\b/,
        );

        await page.reload({ waitUntil: 'domcontentloaded' });
        await expect(page.getByTestId('home-launch-btn')).toBeVisible();
        await settleFrames(page, 6);
        if (await upcoming.isVisible()) {
          expect(await upcoming.innerText()).not.toMatch(/\b(?:NaN|Infinity|undefined)\b/);
        }
        expect((await page.getByTestId('app-shell').innerText()).trim()).not.toMatch(
          /\b(?:NaN|Infinity|undefined)\b/,
        );

        await navigateByHash(page, ROUTES.progress);
        const progressReadiness = page.getByTestId('progress-exam-readiness');
        await expect(progressReadiness).toBeVisible();
        await settleFrames(page, 6);
        expect(await progressReadiness.innerText()).not.toMatch(/\b(?:NaN|Infinity|undefined)\b/);

        await navigateByHash(page, ROUTES.parent);
        const parentReadiness = page.getByTestId('parent-exam-readiness');
        await expect(parentReadiness).toBeVisible();
        await settleFrames(page, 6);
        expect(await parentReadiness.innerText()).not.toMatch(/\b(?:NaN|Infinity|undefined)\b/);
      }

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA05-T2-04: multiple exams across different subjects display distinctly and deleting one preserves others across reload', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      await scheduleExam(page, {
        subject: 'maths',
        dateIso: futureDateIso(6),
        title: 'DS Maths Pythagore',
      });
      await scheduleExam(page, {
        subject: 'phys',
        dateIso: futureDateIso(10),
        title: 'DS Physique Ohm',
      });
      await scheduleExam(page, {
        subject: 'fr',
        dateIso: futureDateIso(14),
        title: 'DS Français Grammaire',
      });

      const upcoming = page.getByTestId('home-upcoming-exams');
      await expect(upcoming).toBeVisible();
      await expect(upcoming.getByTestId('exam-delete-btn')).toHaveCount(3);

      const beforeText = await upcoming.innerText();
      expect(beforeText).toContain('DS Maths Pythagore');
      expect(beforeText).toContain('DS Physique Ohm');
      expect(beforeText).toContain('DS Français Grammaire');

      await deleteScheduledExam(page, 'DS Physique Ohm');

      await expect(upcoming.getByTestId('exam-delete-btn')).toHaveCount(2);
      await expect(upcoming).not.toContainText('DS Physique Ohm');
      await expect(upcoming).toContainText('DS Maths Pythagore');
      await expect(upcoming).toContainText('DS Français Grammaire');
      await settleFrames(page, 6);

      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(upcoming).toBeVisible();
      await expect(upcoming.getByTestId('exam-delete-btn')).toHaveCount(2);
      await expect(upcoming).not.toContainText('DS Physique Ohm');
      await expect(upcoming).toContainText('DS Maths Pythagore');
      await expect(upcoming).toContainText('DS Français Grammaire');

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA05-T2-05: XSS payload in exam-title-input is escaped with zero script execution across views', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      await scheduleExam(page, {
        subject: 'maths',
        dateIso: futureDateIso(7),
        title: '<img src=x onerror="window.__xss_pwned=true">DS Sécu',
      });

      const upcoming = page.getByTestId('home-upcoming-exams');
      await expect(upcoming).toBeVisible();
      await expect(upcoming).toContainText('DS Sécu');
      await assertNoXssOrPrototypePollution(page);

      await navigateByHash(page, ROUTES.progress);
      await expect(page.getByTestId('progress-exam-readiness')).toBeVisible();
      await settleFrames(page, 4);
      await assertNoXssOrPrototypePollution(page);

      await navigateByHash(page, ROUTES.parent);
      await expect(page.getByTestId('parent-exam-readiness')).toBeVisible();
      await settleFrames(page, 4);
      await assertNoXssOrPrototypePollution(page);

      await navigateByHash(page, ROUTES.home);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('home-upcoming-exams')).toBeVisible();
      await expect(page.getByTestId('home-upcoming-exams')).toContainText('DS Sécu');
      await assertNoXssOrPrototypePollution(page);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });
});

test.describe('Tier 2 — FA06: Homework Blocker Triage & Offline Socratic Prompt', () => {
  test('FA06-T2-01: empty and whitespace queries in blocker-search-input behave gracefully and recover on real query', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      await page.getByTestId('home-blocker-shortcut').click();
      const drawer = page.getByTestId('blocker-drawer');
      await expect(drawer).toBeVisible();

      const searchInput = drawer.getByTestId('blocker-search-input');
      await expect(searchInput).toBeVisible();

      for (const emptySample of ['', '   ', '']) {
        await searchInput.fill(emptySample);
        await settleFrames(page, 3);
        await expect(drawer).toBeVisible();
      }

      const recovery = await openBlockerAndSearch(page, 'Pythagore', {
        expectResults: true,
      });
      expect(recovery.resultCount).toBeGreaterThanOrEqual(1);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA06-T2-02: gibberish no-match query shows 0 blocker-result-card cleanly and recovers on valid topic', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      const baseline = await openBlockerAndSearch(page, 'Pythagore', {
        expectResults: true,
      });
      expect(baseline.resultCount).toBeGreaterThanOrEqual(1);

      const noMatch = await openBlockerAndSearch(page, 'xyzzy_aucun_resultat_404', {
        expectResults: false,
      });
      expect(noMatch.resultCount).toBe(0);
      await expect(noMatch.drawer).toBeVisible();

      const recovered = await openBlockerAndSearch(page, 'Pythagore', {
        expectResults: true,
      });
      expect(recovered.resultCount).toBeGreaterThanOrEqual(1);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA06-T2-03: XSS payloads in blocker-search-input trigger zero script execution or dangerous DOM injection', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      await page.getByTestId('home-blocker-shortcut').click();
      const drawer = page.getByTestId('blocker-drawer');
      await expect(drawer).toBeVisible();

      const searchInput = drawer.getByTestId('blocker-search-input');
      const payloads = [
        '<script>window.__xss_pwned=true</script>',
        '<img src=x onerror="window.__xss_pwned=true">',
        '<svg onload="window.__xss_pwned=true"></svg>',
      ] as const;

      for (const payload of payloads) {
        await searchInput.fill(payload);
        await settleFrames(page, 4);
        await expect(drawer).toBeVisible();
        await assertNoXssOrPrototypePollution(page);
      }

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA06-T2-04: generating Socratic prompt while OFFLINE produces local French non-spoiler prompt with 0 network requests', async ({
    page,
    context,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;
    const offlineRequests: string[] = [];

    const onRequest = (request: Request): void => {
      offlineRequests.push(`${request.method()} ${request.url()}`);
    };

    try {
      netGuard = await attachZeroExternalNetworkGuard(context);
      await openApp(page, ROUTES.home, { attachNetworkGuard: false, resetData: true });

      // Ensure BlockerDrawer chunk (if code-split) is already resident before going offline
      await page.getByTestId('home-blocker-shortcut').click();
      const drawer = page.getByTestId('blocker-drawer');
      await expect(drawer).toBeVisible();
      await closeOverlayPanel(page, drawer);

      // Wait for load + background PWA SW/manifest/precache fetches to quiesce before going offline
      await page.waitForLoadState('load');
      await page.waitForLoadState('networkidle');
      await settleFrames(page, 4);

      page.on('request', onRequest);

      await withOfflineContext(context, async () => {
        offlineRequests.length = 0;
        const isOnline = await page.evaluate(() => navigator.onLine);
        expect(isOnline).toBe(false);

        const searchResult = await openBlockerAndSearch(page, 'Pythagore', {
          expectResults: true,
        });
        expect(searchResult.resultCount).toBeGreaterThanOrEqual(1);

        const { promptText, copyBtn } = await generateSocraticPromptFromBlocker(page, 0);
        expect(promptText.length).toBeGreaterThanOrEqual(40);
        expect(
          SOCRATIC_FRENCH_GUIDANCE_REGEX.test(promptText),
          `Expected French non-spoiler Socratic prompt, got: "${promptText.slice(0, 200)}"`,
        ).toBe(true);
        await expect(copyBtn).toBeVisible();

        expect(
          offlineRequests,
          `Expected ZERO network requests while generating Socratic prompt offline, observed: ${offlineRequests.join(', ')}`,
        ).toEqual([]);
      });

      netGuard.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      page.off('request', onRequest);
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA06-T2-05: closing and reopening blocker-drawer leaves no stale overlay blocking Home controls', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      const firstOpen = await openBlockerAndSearch(page, 'Pythagore', {
        expectResults: true,
      });
      expect(firstOpen.resultCount).toBeGreaterThanOrEqual(1);
      await closeOverlayPanel(page, firstOpen.drawer);

      // Verify Home buttons remain genuinely clickable (non-forced clicks)
      await setNotebookToggle(page, false);
      expect(await getNotebookToggleState(page)).toBe(false);

      await page.getByTestId('home-exam-shortcut').click();
      const examModal = page.getByTestId('exam-modal');
      await expect(examModal).toBeVisible();
      await closeOverlayPanel(page, examModal);

      // Reopen BlockerDrawer and verify search still works cleanly
      const secondOpen = await openBlockerAndSearch(page, 'Pythagore', {
        expectResults: true,
      });
      expect(secondOpen.resultCount).toBeGreaterThanOrEqual(1);
      await closeOverlayPanel(page, secondOpen.drawer);

      // Launch daily session via real non-forced click
      await page.getByTestId('home-launch-btn').click();
      await expect(page.getByTestId('session-player')).toBeVisible();

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });
});

test.describe('Tier 2 — FA07: Streak Guards, Strict Daily Zero-/20, Direct #/session & Persistence', () => {
  test('FA07-T2-01: V10 regression guard — fresh open #/ and visit #/progress keeps streak at 0', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      await navigateViaUi(page, 'progress');
      const initialStreak = await readNumericStat(page.getByTestId('progress-streak-value'));
      expect(initialStreak).toBe(0);

      await navigateByHash(page, ROUTES.home);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('home-launch-btn')).toBeVisible();

      await navigateViaUi(page, 'progress');
      await expect(page.getByTestId('progress-streak-value')).toBeVisible();
      await settleFrames(page, 6);
      const reloadedStreak = await readNumericStat(page.getByTestId('progress-streak-value'));
      expect(reloadedStreak).toBe(0);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA07-T2-02: V10 regression guard — launching session and immediately quitting with 0 completed cards keeps streak at 0', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      await page.getByTestId('home-launch-btn').click();
      await expect(page.getByTestId('session-player')).toBeVisible();
      await expect(
        page.locator('[data-testid="session-card"], [data-testid="paper-pencil-card"]').first(),
      ).toBeVisible();

      await quitActiveSession(page);

      await navigateByHash(page, ROUTES.progress);
      const streakBeforeReload = await readNumericStat(page.getByTestId('progress-streak-value'));
      expect(streakBeforeReload).toBe(0);

      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('progress-view')).toBeVisible();
      await expect(page.getByTestId('progress-streak-value')).toBeVisible();
      await settleFrames(page, 6);
      const streakAfterReload = await readNumericStat(page.getByTestId('progress-streak-value'));
      expect(streakAfterReload).toBe(0);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA07-T2-03: strict daily zero-/20 guard across #/, every card in #/session, session-recap, and #/progress', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      await assertZeroDailyScore20(page);

      await page.getByTestId('home-launch-btn').click();
      await expect(page.getByTestId('session-player')).toBeVisible();

      const telemetry = await completeFullSession(page, {
        assertZeroScore20: true,
      });
      expect(telemetry.cardCount).toBeGreaterThanOrEqual(1);

      await expect(page.getByTestId('session-recap')).toBeVisible();
      await assertZeroDailyScore20(page);

      await page.getByTestId('session-finish-btn').click();
      await expect(page.getByTestId('home-launch-btn')).toBeVisible();
      await assertZeroDailyScore20(page);

      await navigateByHash(page, ROUTES.progress);
      await assertZeroDailyScore20(page);
      await assertZeroDailyScore20(page, 'progress-view');

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA07-T2-04: navigating directly to #/session without Home CTA starts clean session or redirects cleanly to #/', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await attachZeroExternalNetworkGuard(page);
      await page.goto('/#/session', { waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('app-shell')).toBeVisible();

      const entryRoot = page
        .locator('[data-testid="session-player"], [data-testid="home-launch-btn"]')
        .first();
      await expect(entryRoot).toBeVisible();

      if (await page.getByTestId('session-player').isVisible()) {
        const openingPhase = await getCurrentCardPhase(page);
        expect(openingPhase.length).toBeGreaterThan(0);
        await interactWithCurrentCard(page);
        if (await page.getByTestId('card-quit-btn').isVisible()) {
          await quitActiveSession(page);
        } else {
          await page.getByTestId('session-finish-btn').click();
          await expect(page.getByTestId('home-launch-btn')).toBeVisible();
        }
      } else {
        await expect(page.getByTestId('home-launch-btn')).toBeVisible();
        await expect
          .poll(() => page.evaluate(() => window.location.hash))
          .toMatch(/^(?:#\/?|)$/);

        await page.getByTestId('home-launch-btn').click();
        await expect(page.getByTestId('session-player')).toBeVisible();
        const launchedPhase = await getCurrentCardPhase(page);
        expect(launchedPhase.length).toBeGreaterThan(0);
      }

      netGuard.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA07-T2-05: completing a session and reloading #/progress preserves solidified methods and streak >= 1 from IndexedDB', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      await page.getByTestId('home-launch-btn').click();
      await expect(page.getByTestId('session-player')).toBeVisible();

      const telemetry = await completeFullSession(page, {
        assertZeroScore20: true,
      });
      expect(telemetry.cardCount).toBeGreaterThanOrEqual(1);

      await expect(page.getByTestId('session-recap')).toBeVisible();
      await expect(page.getByTestId('session-recap-methods')).toBeVisible();

      await page.getByTestId('session-finish-btn').click();
      await expect(page.getByTestId('home-launch-btn')).toBeVisible();

      await navigateByHash(page, ROUTES.progress);
      const streakLocator = page.getByTestId('progress-streak-value');
      const methodsLocator = page.getByTestId('progress-methods-solidified');
      await expect(streakLocator).toBeVisible();
      await expect(methodsLocator).toBeVisible();

      await expect.poll(() => readNumericStat(streakLocator)).toBeGreaterThanOrEqual(1);
      await expect
        .poll(async () => (await methodsLocator.innerText()).trim().length)
        .toBeGreaterThan(0);
      await settleFrames(page, 4);

      const streakBefore = await readNumericStat(streakLocator);
      const methodsBefore = (await methodsLocator.innerText()).trim();
      expect(streakBefore).toBeGreaterThanOrEqual(1);
      expect(methodsBefore.length).toBeGreaterThan(0);

      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('progress-view')).toBeVisible();
      await expect(streakLocator).toBeVisible();
      await expect(methodsLocator).toBeVisible();

      await expect.poll(() => readNumericStat(streakLocator)).toBe(streakBefore);
      await expect
        .poll(async () => (await methodsLocator.innerText()).trim())
        .toBe(methodsBefore);
      await assertZeroDailyScore20(page, 'progress-view');

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });
});
