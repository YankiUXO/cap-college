import { expect, test as base } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import {
  ROUTES,
  assertNoHorizontalOverflow,
  assertZeroDailyScore20,
  isDarkModeActive,
  isMobileViewport,
  navigateByHash,
  navigateViaUi,
  openApp,
  readInputOrText,
  setNotebookToggle,
  setTheme,
} from './helpers/app';
import type { SubjectId, UiNavTarget } from './helpers/app';
import {
  assertNoGoogleFontsOrExternalAssets,
  assertPwaManifestAvailable,
  attachRuntimeErrorGuard,
  attachZeroExternalNetworkGuard,
} from './helpers/network';
import type { RuntimeErrorGuard, ZeroExternalNetworkGuard } from './helpers/network';
import {
  GUIDED_PHASES,
  completeFullSession,
  getCurrentCardPhase,
  getCurrentCardSubject,
  interactWithCurrentCard,
} from './helpers/session-driver';
import type { CardInteractionResult, CardPhase, ConfidenceLevel } from './helpers/session-driver';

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

const CANONICAL_PHASES: ReadonlySet<CardPhase> = new Set<CardPhase>([
  'amorce',
  'worked_example',
  'revision_sheet',
  'fading',
  'autonomy',
  'paper_pencil',
  'flashcard_recall',
]);

interface SvgFigureMetrics {
  width: number;
  height: number;
  primitiveCount: number;
}

interface SessionSnapshot {
  inRecap: boolean;
  feedbackVisible: boolean;
  phase: string;
  progressKey: string;
  promptText: string;
}

const VISUAL_CHAPTER_KEYWORDS =
  /pythagore|thal[èe]s|cosinus|triangle|circuit|tension|intensit[ée]|atome|cellule|cha[îi]ne/i;

function escapeRegexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function waitNextFrame(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        window.requestAnimationFrame(() => resolve());
      }),
  );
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
    const feedbackVisible = findVisibleByTestId('card-feedback') !== null;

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

    return { inRecap, feedbackVisible, phase, progressKey, promptText };
  });
}

function hasSessionAdvanced(before: SessionSnapshot, after: SessionSnapshot): boolean {
  if (after.inRecap) {
    return true;
  }
  if (
    before.progressKey.length > 0 &&
    after.progressKey.length > 0 &&
    after.progressKey !== before.progressKey
  ) {
    return true;
  }
  if (
    before.promptText.length > 0 &&
    after.promptText.length > 0 &&
    after.promptText !== before.promptText
  ) {
    return true;
  }
  return false;
}

async function advanceAfterSubmit(page: Page, before: SessionSnapshot): Promise<void> {
  const nextBtn = page.getByTestId('card-next-btn').first();
  const advanceState: { value: 'pending' | 'needs_next_click' | 'advanced' } = {
    value: 'pending',
  };

  await expect
    .poll(async () => {
      const current = await readSessionSnapshot(page);
      if (current.inRecap) {
        advanceState.value = 'advanced';
        return advanceState.value;
      }
      if (current.feedbackVisible && (await nextBtn.isVisible()) && (await nextBtn.isEnabled())) {
        advanceState.value = 'needs_next_click';
        return advanceState.value;
      }
      if (!current.feedbackVisible && hasSessionAdvanced(before, current)) {
        advanceState.value = 'advanced';
        return advanceState.value;
      }
      if ((await nextBtn.isVisible()) && (await nextBtn.isEnabled())) {
        advanceState.value = 'needs_next_click';
        return advanceState.value;
      }
      advanceState.value = 'pending';
      return advanceState.value;
    })
    .not.toBe('pending');

  if (advanceState.value === 'needs_next_click') {
    const beforeNext = await readSessionSnapshot(page);
    await nextBtn.click();
    await expect
      .poll(async () => {
        const after = await readSessionSnapshot(page);
        return (
          after.inRecap ||
          (beforeNext.feedbackVisible && !after.feedbackVisible) ||
          hasSessionAdvanced(beforeNext, after)
        );
      })
      .toBe(true);
  }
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

async function assertZeroDailyScore20OnActiveOrRecap(page: Page): Promise<void> {
  if (await page.getByTestId('session-recap').isVisible()) {
    await assertZeroDailyScore20(page, 'session-recap');
    return;
  }
  await assertZeroDailyScore20(page, 'session-player', { excludeExerciseContent: true });
}

async function fillAutonomyInputWithoutSubmitting(page: Page): Promise<void> {
  const inputArea = page.getByTestId('card-input-area').first();
  const scope = (await inputArea.isVisible()) ? inputArea : page.getByTestId('session-card').first();

  const optionButtons = scope.locator('[data-testid^="card-option-"]:visible');
  if ((await optionButtons.count()) > 0) {
    const firstOpt = optionButtons.first();
    if ((await firstOpt.isVisible()) && (await firstOpt.isEnabled())) {
      await firstOpt.click();
      return;
    }
  }

  let interacted = false;

  const selects = scope.locator('select:visible');
  const selectCount = await selects.count();
  for (let i = 0; i < selectCount; i += 1) {
    if (i >= (await selects.count())) {
      break;
    }
    const sel = selects.nth(i);
    if (!(await sel.isVisible()) || !(await sel.isEnabled())) {
      continue;
    }
    const optVal = await sel.evaluate((el) => {
      if (!(el instanceof HTMLSelectElement)) {
        return null;
      }
      const valid = Array.from(el.options).filter(
        (opt) => !opt.disabled && opt.value.trim().length > 0,
      );
      return (valid[0] ?? el.options[0])?.value ?? null;
    });
    if (optVal !== null) {
      await sel.selectOption(optVal);
      interacted = true;
    }
  }

  const textInputs = scope.locator(
    'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="file"]):visible, textarea:visible',
  );
  const textCount = await textInputs.count();
  for (let i = 0; i < textCount; i += 1) {
    if (i >= (await textInputs.count())) {
      break;
    }
    const field = textInputs.nth(i);
    if (!(await field.isVisible()) || !(await field.isEnabled()) || !(await field.isEditable())) {
      continue;
    }
    const fieldType = ((await field.getAttribute('type')) ?? 'text').toLowerCase();
    const tag = await field.evaluate((el) => el.tagName.toUpperCase());
    if (fieldType === 'number') {
      await field.fill('42');
    } else if (tag === 'TEXTAREA') {
      await field.fill('On applique la méthode du cours étape par étape.');
    } else {
      await field.fill('42');
    }
    interacted = true;
  }

  const radios = scope.locator('input[type="radio"]:visible');
  if ((await radios.count()) > 0 && !interacted) {
    const firstRadio = radios.first();
    if ((await firstRadio.isVisible()) && (await firstRadio.isEnabled())) {
      await firstRadio.check();
      interacted = true;
    }
  }

  const checkboxes = scope.locator('input[type="checkbox"]:visible');
  if ((await checkboxes.count()) > 0 && !interacted) {
    const firstCheckbox = checkboxes.first();
    if ((await firstCheckbox.isVisible()) && (await firstCheckbox.isEnabled())) {
      await firstCheckbox.check();
      interacted = true;
    }
  }

  if (!interacted) {
    const chips = scope.locator(
      'button:visible:not([data-testid="card-submit-btn"]):not([data-testid="card-next-btn"]):not([data-testid="card-skip-to-test-btn"]):not([data-testid="card-quit-btn"]):not([data-testid="audio-play-btn"]):not([data-testid^="confidence-"])',
    );
    const confGroup = page.getByTestId('card-confidence-group');
    const sureBtn = page.getByTestId('confidence-sure');
    const submitBtn = page.getByTestId('card-submit-btn').first();

    for (let clickStep = 0; clickStep < 6; clickStep += 1) {
      const count = await chips.count();
      let clickedChip = false;
      for (let i = 0; i < count; i += 1) {
        if (i >= (await chips.count())) {
          break;
        }
        const chip = chips.nth(i);
        if (!(await chip.isVisible()) || !(await chip.isEnabled())) {
          continue;
        }
        const alreadySelected = await chip.evaluate(
          (el) =>
            el.getAttribute('aria-pressed') === 'true' ||
            el.getAttribute('aria-selected') === 'true',
        );
        if (alreadySelected) {
          continue;
        }
        await chip.click();
        clickedChip = true;
        break;
      }
      if (!clickedChip) {
        break;
      }
      const confidenceReady =
        (await confGroup.isVisible()) &&
        (await sureBtn.isVisible()) &&
        (await sureBtn.isEnabled());
      const submitHiddenOrEnabled =
        !(await submitBtn.isVisible()) || (await submitBtn.isEnabled());
      if (confidenceReady && submitHiddenOrEnabled) {
        break;
      }
    }
  }
}

async function resolveVisibleFormControl(container: Locator): Promise<Locator> {
  const tagName = await container.evaluate((el) => el.tagName.toUpperCase());
  if (tagName === 'INPUT' || tagName === 'SELECT') {
    return container;
  }
  const nested = container.locator('input:not([type="hidden"]):visible, select:visible').first();
  await expect(nested).toBeVisible();
  return nested;
}

async function readNumericSettingValue(container: Locator): Promise<number> {
  const control = await resolveVisibleFormControl(container);
  const raw = (await control.inputValue()).trim().replace(',', '.');
  return Number.parseFloat(raw);
}

async function setNumericSettingValue(container: Locator, preferredValue: number): Promise<number> {
  const control = await resolveVisibleFormControl(container);
  const meta = await control.evaluate((el) => {
    if (el instanceof HTMLSelectElement) {
      const numericOptions = Array.from(el.options)
        .map((opt) => ({
          raw: opt.value,
          num: Number.parseFloat(opt.value.replace(',', '.')),
        }))
        .filter((entry) => Number.isFinite(entry.num));
      return {
        kind: 'select' as const,
        current: el.value,
        options: numericOptions,
      };
    }
    if (el instanceof HTMLInputElement) {
      const minRaw = el.min !== '' ? Number.parseFloat(el.min) : 1;
      const maxRaw = el.max !== '' ? Number.parseFloat(el.max) : 100;
      const stepRaw = el.step !== '' && el.step !== 'any' ? Number.parseFloat(el.step) : 1;
      return {
        kind: 'input' as const,
        current: el.value,
        min: Number.isFinite(minRaw) ? minRaw : 1,
        max: Number.isFinite(maxRaw) ? maxRaw : 100,
        step: Number.isFinite(stepRaw) && stepRaw > 0 ? stepRaw : 1,
      };
    }
    return { kind: 'other' as const, current: '' };
  });

  if (meta.kind === 'select') {
    const exact = meta.options.find((opt) => opt.num === preferredValue);
    const alternate = meta.options.find((opt) => opt.raw !== meta.current);
    const chosen = exact ?? alternate ?? meta.options[0];
    if (chosen === undefined) {
      throw new Error('No numeric option available in select control');
    }
    await control.selectOption(chosen.raw);
    return chosen.num;
  }

  if (meta.kind === 'input') {
    const clamped = Math.min(meta.max, Math.max(meta.min, preferredValue));
    const maxStepIndex = Math.max(0, Math.floor((meta.max - meta.min) / meta.step + 1e-9));
    const rawStepIndex = Math.round((clamped - meta.min) / meta.step);
    let targetStepIndex = Math.min(maxStepIndex, Math.max(0, rawStepIndex));
    let target = Math.min(
      meta.max,
      Math.max(meta.min, Number((meta.min + targetStepIndex * meta.step).toFixed(2))),
    );
    const currentNum = Number.parseFloat(meta.current.replace(',', '.'));
    if (Number.isFinite(currentNum) && Math.abs(currentNum - target) < 0.001) {
      if (targetStepIndex + 1 <= maxStepIndex) {
        targetStepIndex += 1;
      } else if (targetStepIndex - 1 >= 0) {
        targetStepIndex -= 1;
      }
      target = Math.min(
        meta.max,
        Math.max(meta.min, Number((meta.min + targetStepIndex * meta.step).toFixed(2))),
      );
    }
    const targetStr = String(target);
    await control.fill(targetStr);
    await control.dispatchEvent('input');
    await control.dispatchEvent('change');
    await control.blur();
    return target;
  }

  throw new Error('Unsupported numeric setting control');
}

async function advanceToAutonomyCard(
  page: Page,
  options: { checkConfidenceHiddenOnGuided?: boolean; maxSteps?: number } = {},
): Promise<{ reached: boolean; sawGuidedBeforeAutonomy: boolean }> {
  const maxSteps = options.maxSteps ?? 20;
  let sawGuidedBeforeAutonomy = false;

  const cardOrRecap = page
    .locator(
      '[data-testid="session-card"], [data-testid="paper-pencil-card"], [data-testid="session-recap"]',
    )
    .first();

  for (let step = 0; step < maxSteps; step += 1) {
    await expect(cardOrRecap).toBeVisible();
    if (await page.getByTestId('session-recap').isVisible()) {
      return { reached: false, sawGuidedBeforeAutonomy };
    }

    const phase = await getCurrentCardPhase(page);
    if (phase === 'autonomy') {
      return { reached: true, sawGuidedBeforeAutonomy };
    }

    if (GUIDED_PHASES.includes(phase)) {
      sawGuidedBeforeAutonomy = true;
      if (options.checkConfidenceHiddenOnGuided) {
        await expect(page.getByTestId('card-confidence-group')).toBeHidden();
      }
      const skipBtn = page.getByTestId('card-skip-to-test-btn');
      if (await skipBtn.isVisible()) {
        const previousPhase = phase;
        await skipBtn.click();
        await expect
          .poll(async () => {
            const snap = await readSessionSnapshot(page);
            if (snap.inRecap) {
              return 'recap';
            }
            return snap.phase.length > 0 && snap.phase !== previousPhase ? snap.phase : '';
          })
          .not.toBe('');
        continue;
      }
    }

    await interactWithCurrentCard(page, {
      skipGuidedToTest: true,
      confidence: 'hesitant',
      checkConfidenceInvariant: options.checkConfidenceHiddenOnGuided === true,
    });
  }

  return { reached: false, sawGuidedBeforeAutonomy };
}

async function submitAutonomyWithConfidence(
  page: Page,
  level: ConfidenceLevel,
): Promise<CardInteractionResult> {
  await setNotebookToggle(page, false);
  await page.getByTestId('home-launch-btn').click();
  await expect(page.getByTestId('session-player')).toBeVisible();

  const { reached } = await advanceToAutonomyCard(page, {
    checkConfidenceHiddenOnGuided: true,
  });
  expect(reached, `Expected to reach an autonomy card to test confidence="${level}"`).toBe(true);

  const before = await readSessionSnapshot(page);

  const result = await interactWithCurrentCard(page, {
    confidence: level,
    checkConfidenceInvariant: true,
    stopAfterSubmit: true,
  });

  expect(result.phase).toBe('autonomy');
  expect(result.sawConfidence).toBe(true);
  expect(result.sawFeedback).toBe(true);
  expect(result.feedbackText.trim().length).toBeGreaterThan(0);

  const afterSubmit = await readSessionSnapshot(page);
  if (!afterSubmit.inRecap && !hasSessionAdvanced(before, afterSubmit)) {
    await expect(page.getByTestId('card-feedback')).toBeVisible();
  }

  await advanceAfterSubmit(page, before);
  await assertZeroDailyScore20OnActiveOrRecap(page);

  return result;
}

async function returnToExplorerSubjectList(
  page: Page,
  subject: SubjectId,
  targetCardIndex?: number,
): Promise<void> {
  const chapterCards = page.getByTestId('explorer-chapter-card');
  const subjectTab = page.getByTestId(`explorer-subject-${subject}`);

  if (
    targetCardIndex !== undefined &&
    targetCardIndex < (await chapterCards.count()) &&
    (await chapterCards.nth(targetCardIndex).isVisible())
  ) {
    return;
  }

  const detail = page.getByTestId('explorer-chapter-detail');
  if (await detail.isVisible()) {
    const backClicked = await detail.evaluate((root): boolean => {
      const buttons = Array.from(root.querySelectorAll('button'));
      for (const btn of buttons) {
        if (btn.disabled) {
          continue;
        }
        if (btn.getAttribute('data-testid') === 'explorer-method-practice-btn') {
          continue;
        }
        if (btn.closest('[data-testid="explorer-lab-container"], [data-testid="interactive-lab"]') !== null) {
          continue;
        }
        const rect = btn.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) {
          continue;
        }
        const label = `${btn.innerText} ${btn.getAttribute('aria-label') ?? ''}`.trim();
        if (/retour|chapitres|fermer|liste|pr[ée]c[ée]dent|←|‹/i.test(label)) {
          btn.click();
          return true;
        }
      }
      return false;
    });
    if (backClicked) {
      await waitNextFrame(page);
    }
  }

  if (targetCardIndex === undefined) {
    if (!(await subjectTab.isVisible())) {
      await navigateByHash(page, ROUTES.home);
      await navigateByHash(page, ROUTES.explorer);
    }
    const wasSelected = await subjectTab.evaluate(
      (el) =>
        el.getAttribute('aria-selected') === 'true' ||
        el.getAttribute('aria-pressed') === 'true' ||
        el.getAttribute('aria-current') === 'true' ||
        el.getAttribute('aria-current') === 'page',
    );
    const previousFirstId =
      (await chapterCards.count()) > 0 && (await chapterCards.first().isVisible())
        ? ((await chapterCards.first().getAttribute('data-chapter-id'))?.trim() ?? '')
        : '';
    await subjectTab.click();
    await waitNextFrame(page);
    if (!(await chapterCards.first().isVisible())) {
      await navigateByHash(page, ROUTES.home);
      await navigateByHash(page, ROUTES.explorer);
      await subjectTab.click();
    }
    if (!wasSelected && previousFirstId.length > 0) {
      const switchDeadline = Date.now() + 600;
      while (Date.now() < switchDeadline) {
        const currentFirstId =
          (await chapterCards.count()) > 0 && (await chapterCards.first().isVisible())
            ? ((await chapterCards.first().getAttribute('data-chapter-id'))?.trim() ?? '')
            : '';
        if (currentFirstId.length > 0 && currentFirstId !== previousFirstId) {
          break;
        }
        await waitNextFrame(page);
      }
    }
    await expect(chapterCards.first()).toBeVisible();
    return;
  }

  if (
    targetCardIndex >= (await chapterCards.count()) ||
    !(await chapterCards.nth(targetCardIndex).isVisible())
  ) {
    if (await subjectTab.isVisible()) {
      await subjectTab.click();
      await waitNextFrame(page);
    }
  }

  if (
    targetCardIndex >= (await chapterCards.count()) ||
    !(await chapterCards.nth(targetCardIndex).isVisible())
  ) {
    await navigateByHash(page, ROUTES.home);
    await navigateByHash(page, ROUTES.explorer);
    await subjectTab.click();
  }

  await expect(chapterCards.first()).toBeVisible();
}

async function inspectVisibleCardSvgFigures(scope: Page | Locator): Promise<SvgFigureMetrics | null> {
  const figures = scope.locator('[data-testid="card-svg-figure"]:visible');
  const count = await figures.count();
  for (let i = 0; i < count; i += 1) {
    if (i >= (await figures.count())) {
      break;
    }
    const figure = figures.nth(i);
    if (!(await figure.isVisible())) {
      continue;
    }
    const metrics = await figure.evaluate((root): SvgFigureMetrics | null => {
      const svgs =
        root.tagName.toLowerCase() === 'svg' ? [root] : Array.from(root.querySelectorAll('svg'));
      for (const svg of svgs) {
        const rect = svg.getBoundingClientRect();
        const primitives = svg.querySelectorAll(
          'path, circle, rect, line, polygon, polyline, ellipse',
        ).length;
        if (rect.width >= 32 && rect.height >= 32 && primitives >= 2) {
          return {
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            primitiveCount: primitives,
          };
        }
      }
      return null;
    });
    if (metrics !== null) {
      return metrics;
    }
  }
  return null;
}

async function inspectAstSvgInChapterDetail(detail: Locator): Promise<SvgFigureMetrics | null> {
  if (!(await detail.isVisible())) {
    return null;
  }

  const explicitFigure = await inspectVisibleCardSvgFigures(detail);
  if (explicitFigure !== null) {
    return explicitFigure;
  }

  return detail.evaluate((root): SvgFigureMetrics | null => {
    const svgs = Array.from(root.querySelectorAll('svg'));
    for (const svg of svgs) {
      if (
        svg.closest(
          'button, nav, [role="tab"], [role="progressbar"], [aria-hidden="true"], [data-testid="interactive-lab"], [data-testid="explorer-lab-container"]',
        ) !== null
      ) {
        continue;
      }
      const rect = svg.getBoundingClientRect();
      const primitives = svg.querySelectorAll(
        'path, circle, rect, line, polygon, polyline, ellipse',
      ).length;
      if (rect.width >= 60 && rect.height >= 40 && primitives >= 2) {
        return {
          width: Math.round(rect.width),
          height: Math.round(rect.height),
          primitiveCount: primitives,
        };
      }
    }
    return null;
  });
}

test.describe('Tier 1 — FA01: 1-Tap Launch, Responsive Shell, Theme, Routes & Zero External Network', () => {
  test('T1-FA01-01: direct #/ landing shows 1-tap launch and session preview with zero wizard and zero /20', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });

    await expect(page.getByTestId('app-shell')).toBeVisible();

    const launchBtn = page.getByTestId('home-launch-btn');
    await expect(launchBtn).toBeVisible();
    await expect(launchBtn).toBeEnabled();
    await expect(launchBtn).toContainText(/lancer ma s[ée]ance/i);

    const preview = page.getByTestId('home-session-preview');
    await expect(preview).toBeVisible();
    await expect(preview).toContainText(/(?:\d+\s*min|\d+\s*(?:[–-]\s*\d+)?\s*cartes?)/i);

    await expect(page.getByTestId('home-notebook-toggle')).toBeVisible();
    await expect(page.getByTestId('home-exam-shortcut')).toBeVisible();
    await expect(page.getByTestId('home-blocker-shortcut')).toBeVisible();

    await expect(page.locator('[role="dialog"]:visible, [aria-modal="true"]:visible')).toHaveCount(
      0,
    );
    await expect(page.getByTestId('exam-modal')).toBeHidden();
    await expect(page.getByTestId('blocker-drawer')).toBeHidden();
    await expect(page.getByTestId('parent-pin-gate')).toBeHidden();

    await assertZeroDailyScore20(page);
    await assertNoHorizontalOverflow(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA01-02: responsive shell renders desktop/mobile navigation cleanly across all primary tabs with zero overflow', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });

    const mobile = await isMobileViewport(page);
    if (mobile) {
      await expect(page.getByTestId('mobile-bottom-nav')).toBeVisible();
    } else {
      await expect(page.getByTestId('mobile-bottom-nav')).toBeHidden();
    }

    const navTargets: readonly UiNavTarget[] = [
      'explorer',
      'progress',
      'parent',
      'settings',
      'session',
    ];

    for (const target of navTargets) {
      await expect(page.locator(`[data-testid="nav-${target}"]:visible`).first()).toBeVisible();
    }

    for (const target of navTargets) {
      await navigateViaUi(page, target);
      await assertNoHorizontalOverflow(page);
      if (target === 'progress') {
        await assertZeroDailyScore20(page, 'progress-view');
      }
    }

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA01-03: 1-tap click on home-launch-btn transitions directly to #/session with active card and zero check-in', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });

    await page.getByTestId('home-launch-btn').click();

    await expect
      .poll(() => page.evaluate(() => window.location.hash))
      .toMatch(/^#\/session(?:[?#]|$)/);
    await expect(page.getByTestId('session-player')).toBeVisible();
    await expect(
      page.locator('[data-testid="session-card"], [data-testid="paper-pencil-card"]').first(),
    ).toBeVisible();

    const progressIndicator = page.getByTestId('session-progress-indicator');
    await expect(progressIndicator).toBeVisible();
    await expect
      .poll(async () => (await readSessionSnapshot(page)).progressKey.length)
      .toBeGreaterThan(0);

    await expect(page.locator('[role="dialog"]:visible, [aria-modal="true"]:visible')).toHaveCount(
      0,
    );

    await assertZeroDailyScore20(page, 'session-player', { excludeExerciseContent: true });
    await assertNoHorizontalOverflow(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA01-04: theme selector in #/settings switches between dark and light and persists across reload', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    await navigateViaUi(page, 'settings');
    await expect(page.getByTestId('settings-theme-select')).toBeVisible();

    await setTheme(page, 'dark');
    await expect.poll(() => isDarkModeActive(page)).toBe(true);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('app-shell')).toBeVisible();
    await expect(page.getByTestId('settings-view')).toBeVisible();
    await expect.poll(() => isDarkModeActive(page)).toBe(true);

    await setTheme(page, 'light');
    await expect.poll(() => isDarkModeActive(page)).toBe(false);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('app-shell')).toBeVisible();
    await expect(page.getByTestId('settings-view')).toBeVisible();
    await expect.poll(() => isDarkModeActive(page)).toBe(false);

    await assertNoHorizontalOverflow(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA01-05: cold load and navigation issue zero external requests, zero Google Fonts/CDN assets, and expose a valid local PWA manifest', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });

    await assertNoGoogleFontsOrExternalAssets(page);
    const { manifestUrl, manifest } = await assertPwaManifestAvailable(page);
    expect(manifestUrl.length).toBeGreaterThan(0);
    const hasName =
      (typeof manifest['name'] === 'string' && manifest['name'].trim().length > 0) ||
      (typeof manifest['short_name'] === 'string' && manifest['short_name'].trim().length > 0);
    expect(hasName).toBe(true);
    const icons = manifest['icons'];
    expect(Array.isArray(icons) && icons.length > 0).toBe(true);

    const tabs: readonly UiNavTarget[] = ['explorer', 'progress', 'parent', 'settings', 'session'];
    for (const tab of tabs) {
      await navigateViaUi(page, tab);
      await assertNoGoogleFontsOrExternalAssets(page);
    }

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA01-06: direct hash deep-linking across all 8 canonical routes renders each canonical root cleanly', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });

    const routeExpectations: ReadonlyArray<{ hash: string; rootTestId: string }> = [
      { hash: ROUTES.home, rootTestId: 'home-launch-btn' },
      { hash: ROUTES.session, rootTestId: 'session-player' },
      { hash: ROUTES.explorer, rootTestId: 'explorer-view' },
      { hash: ROUTES.langues, rootTestId: 'langues-view' },
      { hash: ROUTES.controleBlanc, rootTestId: 'controle-blanc-view' },
      { hash: ROUTES.progress, rootTestId: 'progress-view' },
      { hash: ROUTES.parent, rootTestId: 'parent-view' },
      { hash: ROUTES.settings, rootTestId: 'settings-view' },
    ];

    for (const entry of routeExpectations) {
      await navigateByHash(page, entry.hash);
      const expectedPattern =
        entry.hash === ROUTES.home
          ? /^(?:|#|#\/(?:[?#].*)?)$/
          : new RegExp(`^${escapeRegexLiteral(entry.hash)}(?:[?#]|$)`);
      await expect
        .poll(() => page.evaluate(() => window.location.hash))
        .toMatch(expectedPattern);
      await expect(page.getByTestId(entry.rootTestId)).toBeVisible();
      await assertNoHorizontalOverflow(page);
    }

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });
});

test.describe('Tier 1 — FA02: Adaptive Atomic Card Flow, Fading Cycle, SVG & Targeted Diagnostics', () => {
  test('T1-FA02-01: fresh unseen-state session opens a valid atomic card and never serves flashcard_recall on an unseen notion', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();

    const phase = await getCurrentCardPhase(page);
    expect(CANONICAL_PHASES.has(phase)).toBe(true);
    expect(phase).not.toBe('flashcard_recall');

    const subject = await getCurrentCardSubject(page);
    expect(subject.length).toBeGreaterThan(0);

    const activeContent = page
      .locator('[data-testid="card-question-prompt"], [data-testid="paper-pencil-card"]')
      .first();
    await expect(activeContent).toBeVisible();
    expect((await activeContent.innerText()).trim().length).toBeGreaterThan(5);

    await assertZeroDailyScore20(page, 'session-player', { excludeExerciseContent: true });
    await assertNoHorizontalOverflow(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA02-02: guided shortcut "Je maîtrise déjà -> tester direct" transitions a guided card directly to autonomy', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    await setNotebookToggle(page, false);
    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();

    const cardOrRecap = page
      .locator(
        '[data-testid="session-card"], [data-testid="paper-pencil-card"], [data-testid="session-recap"]',
      )
      .first();

    let foundGuidedWithSkip = false;
    for (let step = 0; step < 12; step += 1) {
      await expect(cardOrRecap).toBeVisible();
      if (await page.getByTestId('session-recap').isVisible()) {
        break;
      }
      const phase = await getCurrentCardPhase(page);
      const skipBtn = page.getByTestId('card-skip-to-test-btn');
      if (GUIDED_PHASES.includes(phase) && (await skipBtn.isVisible())) {
        foundGuidedWithSkip = true;
        await expect(skipBtn).toBeEnabled();
        await expect(skipBtn).toContainText(/ma[îi]trise|tester/i);
        await expect(page.getByTestId('card-confidence-group')).toBeHidden();
        await skipBtn.click();
        break;
      }
      await interactWithCurrentCard(page, { skipGuidedToTest: false });
    }

    expect(foundGuidedWithSkip, 'Expected a guided card offering card-skip-to-test-btn').toBe(true);

    await expect
      .poll(async () => (await readSessionSnapshot(page)).phase)
      .toBe('autonomy');

    const autonomyResult = await interactWithCurrentCard(page, {
      checkConfidenceInvariant: true,
      stopAfterSubmit: true,
    });
    expect(autonomyResult.phase).toBe('autonomy');
    expect(autonomyResult.sawConfidence).toBe(true);

    await assertZeroDailyScore20OnActiveOrRecap(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA02-03: completing interactive card steps renders card-feedback and advances session-progress-indicator cleanly', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    await setNotebookToggle(page, false);
    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();

    const { reached } = await advanceToAutonomyCard(page, {
      checkConfidenceHiddenOnGuided: true,
    });
    expect(reached, 'Expected an interactive autonomy card in the daily session').toBe(true);

    const before = await readSessionSnapshot(page);
    expect(before.progressKey.length).toBeGreaterThan(0);

    const result = await interactWithCurrentCard(page, {
      confidence: 'hesitant',
      checkConfidenceInvariant: true,
      stopAfterSubmit: true,
    });

    expect(result.sawFeedback).toBe(true);
    expect(result.feedbackText.trim().length).toBeGreaterThan(0);

    const afterSubmit = await readSessionSnapshot(page);
    if (!afterSubmit.inRecap && !hasSessionAdvanced(before, afterSubmit)) {
      await expect(page.getByTestId('card-feedback')).toBeVisible();
    }

    await advanceAfterSubmit(page, before);

    await expect
      .poll(async () => {
        const current = await readSessionSnapshot(page);
        return (
          current.inRecap ||
          (!current.feedbackVisible && current.progressKey !== before.progressKey)
        );
      })
      .toBe(true);

    await assertZeroDailyScore20OnActiveOrRecap(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA02-04: deliberate wrong answers trigger substantive corrective card-feedback and targeted card-diagnostic with zero /20', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    await setNotebookToggle(page, false);
    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();

    const round1 = await completeFullSession(page, {
      skipGuidedToTest: true,
      preferWrong: true,
      confidence: 'hesitant',
      flashcardRating: 'again',
      assertZeroScore20: true,
    });

    let totalIncorrect = round1.incorrectCount;
    let totalDiagnostics = round1.diagnosticCount;
    const allSteps: CardInteractionResult[] = [...round1.steps];

    if (
      (totalIncorrect < 1 || totalDiagnostics < 1) &&
      (await page.getByTestId('session-round2-btn').isVisible())
    ) {
      await page.getByTestId('session-round2-btn').click();
      await expect(page.getByTestId('session-recap')).toBeHidden();
      const round2 = await completeFullSession(page, {
        skipGuidedToTest: true,
        preferWrong: true,
        confidence: 'hesitant',
        flashcardRating: 'again',
        assertZeroScore20: true,
      });
      totalIncorrect += round2.incorrectCount;
      totalDiagnostics += round2.diagnosticCount;
      allSteps.push(...round2.steps);
    }

    expect(totalIncorrect, 'Expected at least 1 wrong-answer submission').toBeGreaterThanOrEqual(1);
    expect(
      totalDiagnostics,
      'Expected at least 1 targeted diagnostic explanation in card-diagnostic',
    ).toBeGreaterThanOrEqual(1);

    const incorrectSteps = allSteps.filter((step) => step.wasIncorrect);
    expect(incorrectSteps.length).toBeGreaterThanOrEqual(1);
    for (const step of incorrectSteps) {
      expect(step.sawFeedback).toBe(true);
      if (step.phase === 'flashcard_recall') {
        expect(step.feedbackText.trim().length).toBeGreaterThan(0);
      } else {
        expect(step.feedbackText.trim().length).toBeGreaterThan(5);
      }
    }

    await assertZeroDailyScore20(page, 'session-recap');
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA02-05: visual STEM chapters and practice render pure inline zero-eval SVG figures with zero raw AST tokens', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.explorer, { attachNetworkGuard: false });

    const stemSubjects: readonly SubjectId[] = ['maths', 'phys', 'svt', 'tech'];
    let foundSvg: SvgFigureMetrics | null = null;
    let inspectedChapters = 0;

    for (const subject of stemSubjects) {
      if (foundSvg !== null) {
        break;
      }

      await returnToExplorerSubjectList(page, subject);
      const chapterCards = page.getByTestId('explorer-chapter-card');
      const totalCards = await chapterCards.count();

      const prioritizedIndices: number[] = [];
      const fallbackIndices: number[] = [];
      for (let i = 0; i < totalCards; i += 1) {
        const card = chapterCards.nth(i);
        const cardText = (await card.isVisible()) ? (await card.innerText()).trim() : '';
        if (VISUAL_CHAPTER_KEYWORDS.test(cardText)) {
          prioritizedIndices.push(i);
        } else {
          fallbackIndices.push(i);
        }
      }
      const orderedIndices = [...prioritizedIndices, ...fallbackIndices].slice(0, 6);

      for (const idx of orderedIndices) {
        await returnToExplorerSubjectList(page, subject, idx);
        await chapterCards.nth(idx).click();
        const detail = page.getByTestId('explorer-chapter-detail');
        await expect(detail).toBeVisible();
        inspectedChapters += 1;

        const detailText = await detail.innerText();
        expect(detailText).not.toMatch(/[⟦⟧]/);

        const detailSvg = await inspectAstSvgInChapterDetail(detail);
        if (detailSvg !== null) {
          foundSvg = detailSvg;
          break;
        }

        const practiceBtn = detail.getByTestId('explorer-method-practice-btn').first();
        if ((await practiceBtn.count()) > 0 && (await practiceBtn.isVisible())) {
          await practiceBtn.click();
          await expect(page.getByTestId('session-player')).toBeVisible();

          const cardOrRecap = page
            .locator(
              '[data-testid="session-card"], [data-testid="paper-pencil-card"], [data-testid="session-recap"]',
            )
            .first();

          for (let cardStep = 0; cardStep < 4; cardStep += 1) {
            await expect(cardOrRecap).toBeVisible();
            if (await page.getByTestId('session-recap').isVisible()) {
              break;
            }
            const player = page.getByTestId('session-player');
            if (await player.isVisible()) {
              const playerText = await player.innerText();
              expect(playerText).not.toMatch(/[⟦⟧]/);
            }

            const cardSvg = await inspectVisibleCardSvgFigures(page);
            if (cardSvg !== null) {
              foundSvg = cardSvg;
              break;
            }
            await interactWithCurrentCard(page, { skipGuidedToTest: false });
          }

          if (foundSvg !== null) {
            break;
          }
          await navigateByHash(page, ROUTES.explorer);
          await returnToExplorerSubjectList(page, subject);
        }
      }
    }

    expect(inspectedChapters).toBeGreaterThanOrEqual(1);
    expect(
      foundSvg,
      'Expected at least one rendered inline zero-eval geometric SVG figure across STEM chapters/cards',
    ).not.toBeNull();
    if (foundSvg !== null) {
      expect(foundSvg.width).toBeGreaterThan(24);
      expect(foundSvg.height).toBeGreaterThan(24);
      expect(foundSvg.primitiveCount).toBeGreaterThanOrEqual(2);
    }

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA02-06: full Round 1 adaptive progression traverses valid canonical CardPhases and reaches session-recap cleanly with zero /20', async ({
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
    expect(telemetry.phasesSeen.length).toBeGreaterThanOrEqual(1);
    for (const phase of telemetry.phasesSeen) {
      expect(CANONICAL_PHASES.has(phase)).toBe(true);
    }
    const firstStep = telemetry.steps[0];
    expect(firstStep).toBeDefined();
    if (firstStep !== undefined) {
      expect(firstStep.phase).not.toBe('flashcard_recall');
    }

    await expect(page.getByTestId('session-recap')).toBeVisible();
    await expect(page.getByTestId('session-recap-methods')).toBeVisible();
    expect((await page.getByTestId('session-recap-methods').innerText()).trim().length).toBeGreaterThan(
      0,
    );

    await assertZeroDailyScore20(page, 'session-recap');
    await assertNoHorizontalOverflow(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });
});

test.describe('Tier 1 — FA03: Confidence Calibration & FSRS Spaced Repetition Cap', () => {
  test('T1-FA03-01: autonomy cards display card-confidence-group with all 3 choices before correction while guided phases keep it hidden', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    await setNotebookToggle(page, false);
    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();

    const { reached, sawGuidedBeforeAutonomy } = await advanceToAutonomyCard(page, {
      checkConfidenceHiddenOnGuided: true,
    });
    expect(reached, 'Expected to reach an autonomy card').toBe(true);

    const confGroup = page.getByTestId('card-confidence-group');
    const sureBtn = page.getByTestId('confidence-sure');
    const hesitantBtn = page.getByTestId('confidence-hesitant');
    const guessBtn = page.getByTestId('confidence-guess');

    const readyOnMount =
      (await confGroup.isVisible()) &&
      (await sureBtn.isVisible()) &&
      (await sureBtn.isEnabled()) &&
      (await hesitantBtn.isVisible()) &&
      (await hesitantBtn.isEnabled()) &&
      (await guessBtn.isVisible()) &&
      (await guessBtn.isEnabled());

    if (!readyOnMount) {
      await fillAutonomyInputWithoutSubmitting(page);
    }

    await expect(page.getByTestId('card-feedback')).toBeHidden();
    await expect(confGroup).toBeVisible();
    await expect(sureBtn).toBeVisible();
    await expect(sureBtn).toBeEnabled();
    await expect(hesitantBtn).toBeVisible();
    await expect(hesitantBtn).toBeEnabled();
    await expect(guessBtn).toBeVisible();
    await expect(guessBtn).toBeEnabled();

    if (!readyOnMount) {
      const beforeCurrentAutonomy = await readSessionSnapshot(page);
      await hesitantBtn.click();
      const submitBtn = page.getByTestId('card-submit-btn').first();
      const postConfidenceState: { value: 'pending' | 'settled' | 'click_submit' } = {
        value: 'pending',
      };

      await expect
        .poll(async () => {
          const snap = await readSessionSnapshot(page);
          if (
            snap.inRecap ||
            snap.feedbackVisible ||
            hasSessionAdvanced(beforeCurrentAutonomy, snap)
          ) {
            postConfidenceState.value = 'settled';
            return postConfidenceState.value;
          }
          if ((await submitBtn.isVisible()) && (await submitBtn.isEnabled())) {
            postConfidenceState.value = 'click_submit';
            return postConfidenceState.value;
          }
          postConfidenceState.value = 'pending';
          return postConfidenceState.value;
        })
        .not.toBe('pending');

      if (postConfidenceState.value === 'click_submit') {
        await submitBtn.click();
      }
      await advanceAfterSubmit(page, beforeCurrentAutonomy);
    }

    let sawConfidenceOnGuided = false;
    let sawConfidenceOnAutonomy = true;
    let sawGuidedInSession = sawGuidedBeforeAutonomy;

    if (!(await page.getByTestId('session-recap').isVisible())) {
      const telemetry = await completeFullSession(page, {
        skipGuidedToTest: false,
        checkConfidenceInvariant: true,
        assertZeroScore20: true,
      });
      sawConfidenceOnGuided = telemetry.sawConfidenceOnGuided;
      sawConfidenceOnAutonomy = sawConfidenceOnAutonomy || telemetry.sawConfidenceOnAutonomy;
      sawGuidedInSession =
        sawGuidedInSession || telemetry.phasesSeen.some((phase) => GUIDED_PHASES.includes(phase));
    } else {
      await assertZeroDailyScore20(page, 'session-recap');
    }

    expect(
      sawGuidedInSession,
      'Expected at least one guided phase so hidden-confidence invariant on guided phases is genuinely verified',
    ).toBe(true);
    expect(sawConfidenceOnGuided).toBe(false);
    expect(sawConfidenceOnAutonomy).toBe(true);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA03-02: submitting an autonomy card with confidence-sure records feedback and advances cleanly', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    const result = await submitAutonomyWithConfidence(page, 'sure');
    expect(result.phase).toBe('autonomy');
    expect(result.sawConfidence).toBe(true);
    expect(result.sawFeedback).toBe(true);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA03-03: submitting an autonomy card with confidence-hesitant records feedback and advances cleanly', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    const result = await submitAutonomyWithConfidence(page, 'hesitant');
    expect(result.phase).toBe('autonomy');
    expect(result.sawConfidence).toBe(true);
    expect(result.sawFeedback).toBe(true);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA03-04: submitting an autonomy card with confidence-guess records feedback and advances cleanly', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    const result = await submitAutonomyWithConfidence(page, 'guess');
    expect(result.phase).toBe('autonomy');
    expect(result.sawConfidence).toBe(true);
    expect(result.sawFeedback).toBe(true);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA03-05: daily FSRS review cap in #/settings updates cleanly, persists across reload, and keeps session launch functional', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    await navigateViaUi(page, 'settings');

    const capControl = page.getByTestId('settings-daily-cap-input');
    await expect(capControl).toBeVisible();

    const appliedCap = await setNumericSettingValue(capControl, 15);
    await expect.poll(() => readNumericSettingValue(capControl)).toBe(appliedCap);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('settings-view')).toBeVisible();
    await expect(page.getByTestId('settings-daily-cap-input')).toBeVisible();
    await expect
      .poll(() => readNumericSettingValue(page.getByTestId('settings-daily-cap-input')))
      .toBe(appliedCap);

    await navigateByHash(page, ROUTES.home);
    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();
    await interactWithCurrentCard(page, { skipGuidedToTest: true });

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA03-06: completing Round 1 persists learned methods and FSRS progress in IndexedDB across reload', async ({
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
    await navigateViaUi(page, 'progress');

    const methodsStat = page.getByTestId('progress-methods-solidified');
    const streakStat = page.getByTestId('progress-streak-value');
    await expect(methodsStat).toBeVisible();
    await expect(streakStat).toBeVisible();

    await expect
      .poll(async () => (await tryReadNumericStat(streakStat)) ?? -1)
      .toBeGreaterThanOrEqual(1);
    let methodsBeforeReload = '';
    await expect
      .poll(async () => {
        methodsBeforeReload = (await methodsStat.innerText()).trim();
        return methodsBeforeReload.length;
      })
      .toBeGreaterThan(0);
    await assertZeroDailyScore20(page, 'progress-view');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('progress-view')).toBeVisible();
    await expect(page.getByTestId('progress-methods-solidified')).toBeVisible();
    await expect(page.getByTestId('progress-streak-value')).toBeVisible();

    await expect
      .poll(async () => (await tryReadNumericStat(page.getByTestId('progress-streak-value'))) ?? -1)
      .toBeGreaterThanOrEqual(1);
    await expect
      .poll(async () => (await page.getByTestId('progress-methods-solidified').innerText()).trim())
      .toBe(methodsBeforeReload);
    await assertZeroDailyScore20(page, 'progress-view');

    await navigateByHash(page, ROUTES.home);
    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();
    await interactWithCurrentCard(page);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });
});
