import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { assertZeroDailyScore20 } from './app';

export type CardPhase =
  | 'amorce'
  | 'worked_example'
  | 'revision_sheet'
  | 'fading'
  | 'autonomy'
  | 'paper_pencil'
  | 'flashcard_recall';

export type ConfidenceLevel = 'sure' | 'hesitant' | 'guess';

export const GUIDED_PHASES: readonly CardPhase[] = [
  'amorce',
  'worked_example',
  'revision_sheet',
  'fading',
  'paper_pencil',
] as const;

export const CONFIDENCE_REQUIRED_PHASES: readonly CardPhase[] = [
  'autonomy',
  'flashcard_recall',
] as const;

const VALID_PHASES = new Set<string>([
  'amorce',
  'worked_example',
  'revision_sheet',
  'fading',
  'autonomy',
  'paper_pencil',
  'flashcard_recall',
]);

export interface PaperPencilOptions {
  stopBeforeComplete?: boolean;
  checkConfidenceInvariant?: boolean;
}

export interface FlashcardOptions {
  confidence?: ConfidenceLevel;
  rating?: 'good' | 'again';
  checkConfidenceInvariant?: boolean;
}

export interface InteractWithCardOptions {
  confidence?: ConfidenceLevel;
  preferWrong?: boolean;
  skipGuidedToTest?: boolean;
  checkConfidenceInvariant?: boolean;
  paperChecks?: readonly number[];
  flashcardRating?: 'good' | 'again';
  stopAfterSubmit?: boolean;
}

export interface CardInteractionResult {
  phase: CardPhase;
  subject: string;
  sawConfidence: boolean;
  sawFeedback: boolean;
  sawDiagnostic: boolean;
  hadSvg: boolean;
  feedbackText: string;
  wasIncorrect: boolean;
}

export interface CompleteSessionOptions extends InteractWithCardOptions {
  maxSteps?: number;
  assertZeroScore20?: boolean;
  playRound2?: boolean;
}

export interface SessionTelemetry {
  cardCount: number;
  phasesSeen: CardPhase[];
  subjectsSeen: string[];
  sawPaperPencil: boolean;
  sawAutonomy: boolean;
  sawConfidenceOnAutonomy: boolean;
  sawConfidenceOnGuided: boolean;
  diagnosticCount: number;
  incorrectCount: number;
  svgCount: number;
  steps: CardInteractionResult[];
  round2CardCount: number;
}

export interface TriggerOverconfidentOptions {
  targetIncorrectCount?: number;
  allowRound2?: boolean;
  maxSteps?: number;
}

interface CardSnapshot {
  progress: string;
  phase: string;
  prompt: string;
  cardText: string;
  feedbackVisible: boolean;
  paperVisible: boolean;
  paperSolutionVisible: boolean;
  flashVisible: boolean;
  flashBackVisible: boolean;
  recapVisible: boolean;
  nextBtnVisible: boolean;
  nextBtnEnabled: boolean;
}

function isGuidedPhase(phase: CardPhase): boolean {
  return GUIDED_PHASES.includes(phase);
}

export async function getCurrentCardPhase(page: Page): Promise<CardPhase> {
  const badge = page.getByTestId('card-phase-badge');
  await expect(badge).toBeVisible();
  const rawPhase = await badge.getAttribute('data-phase');
  if (rawPhase === null || !VALID_PHASES.has(rawPhase)) {
    throw new Error(
      `Invalid or missing data-phase attribute on [data-testid="card-phase-badge"]: "${String(rawPhase)}"`,
    );
  }
  return rawPhase as CardPhase;
}

export async function getCurrentCardSubject(page: Page): Promise<string> {
  const badge = page.getByTestId('card-subject-badge');
  await expect(badge).toBeVisible();
  const text = (await badge.innerText()).trim();
  expect(
    text.length,
    'Expected non-empty subject text on [data-testid="card-subject-badge"]',
  ).toBeGreaterThan(0);
  return text;
}

async function captureCardSnapshot(page: Page): Promise<CardSnapshot> {
  return page.evaluate((): CardSnapshot => {
    const isElementVisible = (el: Element): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const findVisibleEl = (testId: string): HTMLElement | null => {
      for (const el of Array.from(document.querySelectorAll(`[data-testid="${testId}"]`))) {
        if (isElementVisible(el)) {
          return el as HTMLElement;
        }
      }
      return null;
    };

    const readElementText = (el: Element): string =>
      (el instanceof HTMLElement ? el.innerText : (el.textContent ?? '')).trim();

    const readText = (testId: string): string => {
      const el: Element | null =
        findVisibleEl(testId) ?? document.querySelector(`[data-testid="${testId}"]`);
      if (!el) return '';
      return readElementText(el);
    };

    const progressEl: Element | null =
      findVisibleEl('session-progress-indicator') ??
      document.querySelector('[data-testid="session-progress-indicator"]');
    let progress = '';
    if (progressEl !== null) {
      const rawText = readElementText(progressEl);
      const ariaEl =
        progressEl.getAttribute('aria-valuenow') !== null
          ? progressEl
          : progressEl.querySelector('[aria-valuenow]');
      const valueNow = ariaEl?.getAttribute('aria-valuenow') ?? null;
      const valueMax = ariaEl?.getAttribute('aria-valuemax') ?? null;
      progress =
        valueNow !== null
          ? `${rawText}|valuenow=${valueNow}|valuemax=${valueMax ?? ''}`
          : rawText;
    }

    const phaseEl =
      findVisibleEl('card-phase-badge') ?? document.querySelector('[data-testid="card-phase-badge"]');
    const phase = phaseEl?.getAttribute('data-phase') ?? '';

    const sessionCardText = readText('session-card');
    const cardText = (
      sessionCardText.length > 0 ? sessionCardText : readText('paper-pencil-card')
    ).slice(0, 300);

    const flashBackVisible = findVisibleEl('flashcard-back') !== null;
    const nextEl = findVisibleEl('card-next-btn');
    const nextBtnVisible = nextEl !== null;
    const nextBtnEnabled =
      nextEl !== null &&
      !(nextEl instanceof HTMLButtonElement && nextEl.disabled) &&
      !nextEl.hasAttribute('disabled') &&
      nextEl.getAttribute('aria-disabled') !== 'true' &&
      !nextEl.matches(':disabled');

    return {
      progress,
      phase,
      prompt: readText('card-question-prompt'),
      cardText,
      feedbackVisible: findVisibleEl('card-feedback') !== null,
      paperVisible: findVisibleEl('paper-pencil-card') !== null,
      paperSolutionVisible: findVisibleEl('paper-model-solution') !== null,
      flashVisible: findVisibleEl('flashcard-flip-btn') !== null || flashBackVisible,
      flashBackVisible,
      recapVisible: findVisibleEl('session-recap') !== null,
      nextBtnVisible,
      nextBtnEnabled,
    };
  });
}

function hasCardSnapshotChanged(
  before: CardSnapshot,
  after: CardSnapshot,
  includeCardText: boolean,
): boolean {
  if (before.feedbackVisible && !after.feedbackVisible) {
    return true;
  }
  if (before.paperSolutionVisible && !after.paperSolutionVisible) {
    return true;
  }
  if (before.flashBackVisible && !after.flashBackVisible) {
    return true;
  }
  if (after.progress !== before.progress && after.progress.length > 0) {
    return true;
  }
  if (after.phase !== before.phase && after.phase.length > 0) {
    return true;
  }
  if (after.prompt !== before.prompt && after.prompt.length > 0) {
    return true;
  }
  if (after.paperVisible !== before.paperVisible) {
    return true;
  }
  if (after.flashVisible !== before.flashVisible) {
    return true;
  }
  if (includeCardText && after.cardText !== before.cardText && after.cardText.length > 0) {
    return true;
  }
  return false;
}

async function waitForCardTransition(page: Page, before: CardSnapshot): Promise<void> {
  await expect
    .poll(
      async () => {
        const after = await captureCardSnapshot(page);
        return after.recapVisible || hasCardSnapshotChanged(before, after, true);
      },
      { message: 'Expected session card to advance to next card/phase or recap' },
    )
    .toBe(true);
}

async function isSelfCheckItemChecked(item: Locator): Promise<boolean> {
  return item.evaluate((el: Element): boolean => {
    if (el instanceof HTMLInputElement && el.type === 'checkbox') {
      return el.checked;
    }
    const ariaPressed = el.getAttribute('aria-pressed');
    if (ariaPressed === 'true') return true;
    if (ariaPressed === 'false') return false;
    const ariaChecked = el.getAttribute('aria-checked');
    if (ariaChecked === 'true') return true;
    if (ariaChecked === 'false') return false;

    const nested = el.querySelector<HTMLInputElement>('input[type="checkbox"]');
    if (nested !== null) {
      return nested.checked;
    }
    const nestedAria = el.querySelector('[aria-pressed], [aria-checked]');
    if (nestedAria !== null) {
      return (
        nestedAria.getAttribute('aria-pressed') === 'true' ||
        nestedAria.getAttribute('aria-checked') === 'true'
      );
    }
    return false;
  });
}

async function setSelfCheckItemChecked(item: Locator): Promise<void> {
  await expect(item).toBeVisible();
  if (await isSelfCheckItemChecked(item)) {
    return;
  }
  const tagName = await item.evaluate((el) => el.tagName.toUpperCase());
  if (tagName === 'BUTTON' || tagName === 'INPUT' || tagName === 'LABEL') {
    await item.click();
  } else {
    const nestedInteractive = item
      .locator('button:visible, [role="switch"]:visible, [role="checkbox"]:visible, label:visible')
      .first();
    const nestedCheckbox = item.locator('input[type="checkbox"]').first();
    if ((await nestedInteractive.count()) > 0) {
      await nestedInteractive.click();
    } else if ((await nestedCheckbox.count()) > 0) {
      await nestedCheckbox.click({ force: true });
    } else {
      await item.click();
    }
  }
  await expect.poll(() => isSelfCheckItemChecked(item)).toBe(true);
}

async function selectConfidenceIfVisible(
  page: Page,
  confidence: ConfidenceLevel,
  options?: { onlyIfEnabled?: boolean },
): Promise<boolean> {
  const group = page.getByTestId('card-confidence-group');
  if (!(await group.isVisible())) {
    return false;
  }
  const btn = page.getByTestId(`confidence-${confidence}`);
  if (!(await btn.isVisible())) {
    return false;
  }
  if (options?.onlyIfEnabled === true && !(await btn.isEnabled())) {
    return false;
  }
  await expect(btn).toBeVisible();
  await btn.click();
  return true;
}

export async function completePaperPencilCard(
  page: Page,
  checkedIndices: readonly number[] = [0, 1, 2],
  options?: PaperPencilOptions,
): Promise<{ solutionText: string }> {
  if (options?.checkConfidenceInvariant) {
    await expect(
      page.getByTestId('card-confidence-group'),
      'paper_pencil phase MUST NOT display confidence calibration',
    ).toBeHidden();
  }

  const card = page.getByTestId('paper-pencil-card');
  await expect(card).toBeVisible();

  const revealBtn = page.getByTestId('paper-reveal-btn');
  if (await revealBtn.isVisible()) {
    await revealBtn.click();
  }

  const solution = page.getByTestId('paper-model-solution');
  await expect(solution).toBeVisible();
  const solutionText = (await solution.innerText()).trim();
  expect(
    solutionText.length,
    'Expected non-empty model solution text on [data-testid="paper-model-solution"]',
  ).toBeGreaterThan(0);

  for (const index of checkedIndices) {
    const item = page.getByTestId(`selfcheck-item-${index}`);
    await setSelfCheckItemChecked(item);
  }

  if (!options?.stopBeforeComplete) {
    const beforeComplete = await captureCardSnapshot(page);
    const completeBtn = page.getByTestId('paper-complete-btn');
    await expect(completeBtn).toBeVisible();
    await completeBtn.click();

    const nextBtn = page.getByTestId('card-next-btn');
    const pollState: { outcome: 'pending' | 'transitioned' | 'needs_next' } = {
      outcome: 'pending',
    };
    await expect
      .poll(
        async () => {
          const after = await captureCardSnapshot(page);
          const progressChanged =
            after.progress !== beforeComplete.progress && after.progress.length > 0;
          const phaseChanged = after.phase !== beforeComplete.phase && after.phase.length > 0;
          const promptChanged =
            after.prompt !== beforeComplete.prompt && after.prompt.length > 0;
          const paperReplacedWithoutFeedback =
            !after.feedbackVisible &&
            (!after.paperVisible ||
              (beforeComplete.paperSolutionVisible && !after.paperSolutionVisible));

          const samePanelWithFeedback =
            !after.recapVisible &&
            after.feedbackVisible &&
            !phaseChanged &&
            !promptChanged &&
            after.paperVisible;

          if (samePanelWithFeedback) {
            if (after.nextBtnVisible && after.nextBtnEnabled) {
              pollState.outcome = 'needs_next';
              return pollState.outcome;
            }
            pollState.outcome = 'pending';
            return pollState.outcome;
          }

          if (
            after.recapVisible ||
            progressChanged ||
            phaseChanged ||
            promptChanged ||
            paperReplacedWithoutFeedback
          ) {
            pollState.outcome = 'transitioned';
            return pollState.outcome;
          }
          if (after.nextBtnVisible && after.nextBtnEnabled) {
            pollState.outcome = 'needs_next';
            return pollState.outcome;
          }
          pollState.outcome = 'pending';
          return pollState.outcome;
        },
        { message: 'Expected paper-pencil card to complete and advance or reveal card-next-btn' },
      )
      .not.toBe('pending');

    if (pollState.outcome === 'needs_next') {
      const beforeNext = await captureCardSnapshot(page);
      await nextBtn.click();
      await waitForCardTransition(page, beforeNext);
    }
  }

  return { solutionText };
}

export async function completeFlashcard(
  page: Page,
  options?: FlashcardOptions,
): Promise<{ sawConfidence: boolean; backText: string }> {
  const confidence: ConfidenceLevel = options?.confidence ?? 'hesitant';
  const rating: 'good' | 'again' = options?.rating ?? 'good';

  let sawConfidence = await selectConfidenceIfVisible(page, confidence, { onlyIfEnabled: true });

  const flipBtn = page.getByTestId('flashcard-flip-btn');
  if (await flipBtn.isVisible()) {
    await flipBtn.click();
  }

  const back = page.getByTestId('flashcard-back');
  await expect(back).toBeVisible();
  const backText = (await back.innerText()).trim();
  expect(
    backText.length,
    'Expected non-empty content on [data-testid="flashcard-back"]',
  ).toBeGreaterThan(0);

  if (!sawConfidence) {
    sawConfidence = await selectConfidenceIfVisible(page, confidence);
  }

  if (options?.checkConfidenceInvariant) {
    expect(
      sawConfidence,
      'flashcard_recall phase MUST display confidence calibration before or after flip',
    ).toBe(true);
  }

  const rateBtn = page.getByTestId(`flashcard-rate-${rating}`);
  await expect(rateBtn).toBeVisible();

  // Capture snapshot AFTER flip & confidence, right BEFORE rating click
  const beforeRate = await captureCardSnapshot(page);
  await rateBtn.click();

  const nextBtn = page.getByTestId('card-next-btn');
  const pollState: { outcome: 'pending' | 'transitioned' | 'needs_next' } = {
    outcome: 'pending',
  };
  await expect
    .poll(
      async () => {
        const after = await captureCardSnapshot(page);
        const progressChanged =
          after.progress !== beforeRate.progress && after.progress.length > 0;
        const phaseChanged = after.phase !== beforeRate.phase && after.phase.length > 0;
        const promptChanged = after.prompt !== beforeRate.prompt && after.prompt.length > 0;
        const flashReplacedWithoutFeedback = !after.feedbackVisible && !after.flashBackVisible;

        const samePanelWithFeedback =
          !after.recapVisible &&
          after.feedbackVisible &&
          !phaseChanged &&
          !promptChanged &&
          after.flashBackVisible;

        if (samePanelWithFeedback) {
          if (after.nextBtnVisible && after.nextBtnEnabled) {
            pollState.outcome = 'needs_next';
            return pollState.outcome;
          }
          pollState.outcome = 'pending';
          return pollState.outcome;
        }

        if (
          after.recapVisible ||
          progressChanged ||
          phaseChanged ||
          promptChanged ||
          flashReplacedWithoutFeedback
        ) {
          pollState.outcome = 'transitioned';
          return pollState.outcome;
        }
        if (after.nextBtnVisible && after.nextBtnEnabled) {
          pollState.outcome = 'needs_next';
          return pollState.outcome;
        }
        pollState.outcome = 'pending';
        return pollState.outcome;
      },
      { message: 'Expected flashcard rating to advance to next card or reveal card-next-btn' },
    )
    .not.toBe('pending');

  if (pollState.outcome === 'needs_next') {
    const beforeNext = await captureCardSnapshot(page);
    await nextBtn.click();
    await waitForCardTransition(page, beforeNext);
  }

  return { sawConfidence, backText };
}

async function fillInteractiveInputs(
  page: Page,
  preferWrong: boolean,
): Promise<void> {
  const inputArea = page.getByTestId('card-input-area');
  if (!(await inputArea.isVisible())) {
    return;
  }

  // 1. Options (qcm, tf, multi)
  const optionButtons = inputArea.locator('[data-testid^="card-option-"]:visible');
  const optionCount = await optionButtons.count();
  if (optionCount > 0) {
    const isMulti = await inputArea.evaluate((areaEl: Element): boolean => {
      if (
        areaEl.getAttribute('data-multi') === 'true' ||
        areaEl.getAttribute('aria-multiselectable') === 'true'
      ) {
        return true;
      }
      const checkboxes = areaEl.querySelectorAll(
        '[data-testid^="card-option-"] input[type="checkbox"], input[type="checkbox"][data-testid^="card-option-"], [data-testid^="card-option-"][role="checkbox"]',
      );
      return checkboxes.length > 0;
    });

    if (isMulti && preferWrong) {
      for (let i = 0; i < optionCount; i += 1) {
        await optionButtons.nth(i).click();
      }
    } else if (preferWrong) {
      await optionButtons.nth(optionCount - 1).click();
    } else {
      await optionButtons.first().click();
    }
    return;
  }

  // 2. Dropdown selects (match / cloze with select)
  const selects = inputArea.locator('select:visible:enabled');
  const selectCount = await selects.count();
  for (let i = 0; i < selectCount; i += 1) {
    const sel = selects.nth(i);
    const chosenValue = await sel.evaluate(
      (
        selectEl: Element,
        params: { wrongMode: boolean; index: number },
      ): string | null => {
        if (!(selectEl instanceof HTMLSelectElement)) return null;
        const validOptions = Array.from(selectEl.options).filter(
          (opt) => !opt.disabled && opt.value.trim().length > 0,
        );
        if (validOptions.length === 0) {
          const fallback = selectEl.options[0];
          return fallback ? fallback.value : null;
        }
        const pickIndex = params.wrongMode
          ? (validOptions.length - 1 - (params.index % validOptions.length))
          : (params.index % validOptions.length);
        const picked = validOptions[pickIndex] ?? validOptions[0];
        return picked ? picked.value : null;
      },
      { wrongMode: preferWrong, index: i },
    );
    if (chosenValue !== null) {
      await sel.selectOption(chosenValue);
    }
  }

  // 3. Text / numeric / cloze / essay inputs
  const textFields = inputArea.locator(
    'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="button"]):not([type="submit"]):visible:enabled, textarea:visible:enabled',
  );
  const textFieldCount = await textFields.count();
  if (textFieldCount > 0) {
    for (let i = 0; i < textFieldCount; i += 1) {
      const field = textFields.nth(i);
      const fieldMeta = await field.evaluate((el: Element) => {
        const tag = el.tagName.toUpperCase();
        const type = (el.getAttribute('type') ?? '').toLowerCase();
        const inputMode = (el.getAttribute('inputmode') ?? '').toLowerCase();
        const placeholder = el.getAttribute('placeholder') ?? '';
        const isNumeric =
          type === 'number' ||
          inputMode === 'numeric' ||
          inputMode === 'decimal' ||
          /(?:nombre|valeur|calcul|chiffre|cm|km|kg|°|m\/s)/i.test(placeholder);
        return { tag, isNumeric };
      });

      if (fieldMeta.isNumeric) {
        await field.fill(preferWrong ? '-999999' : '42');
      } else if (fieldMeta.tag === 'TEXTAREA') {
        await field.fill(
          preferWrong
            ? '___reponse_invalide_999999___'
            : "Dans cet exercice, on formule d'abord la méthode puis on rédige un exemple précis et justifié.",
        );
      } else {
        await field.fill(preferWrong ? '___reponse_invalide_999999___' : '42');
      }
    }

    return;
  }

  // 4. Order / match / custom interactive buttons fallback inside card-input-area
  if (selectCount === 0) {
    const candidateButtonCssSelector =
      'button:not([data-testid="card-submit-btn"]):not([data-testid="card-next-btn"]):not([data-testid="card-skip-to-test-btn"]):not([data-testid^="confidence-"])';
    const interactiveButtons = inputArea.locator(
      'button:visible:enabled:not([data-testid="card-submit-btn"]):not([data-testid="card-next-btn"]):not([data-testid="card-skip-to-test-btn"]):not([data-testid^="confidence-"])',
    );
    const readButtonMetas = async (): Promise<
      Array<{
        index: number;
        label: string;
        ariaPressed: string | null;
        ariaSelected: string | null;
      }>
    > =>
      interactiveButtons.evaluateAll((els) =>
        els.map((el, index) => {
          const text = (el instanceof HTMLElement ? el.innerText : (el.textContent ?? ''))
            .replace(/\s+/g, ' ')
            .trim();
          const label = text.length > 0 ? text : (el.getAttribute('aria-label') ?? '').trim();
          return {
            index,
            label,
            ariaPressed: el.getAttribute('aria-pressed'),
            ariaSelected: el.getAttribute('aria-selected'),
          };
        }),
      );

    const initialMetas = await readButtonMetas();
    const initialCount = initialMetas.length;
    if (initialCount > 0) {
      const remainingPoolCounts = new Map<string, number>();
      for (const meta of initialMetas) {
        if (meta.ariaPressed !== 'true' && meta.ariaSelected !== 'true') {
          remainingPoolCounts.set(meta.label, (remainingPoolCounts.get(meta.label) ?? 0) + 1);
        }
      }

      const poolParentHandle = await inputArea.evaluateHandle(
        (root: Element, btnSelector: string): Element | null => {
          const isVisibleEnabledUnpressed = (el: Element): boolean => {
            if (!(el instanceof HTMLButtonElement)) return false;
            if (
              el.disabled ||
              el.hasAttribute('disabled') ||
              el.getAttribute('aria-disabled') === 'true' ||
              el.matches(':disabled')
            ) {
              return false;
            }
            const style = window.getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden') return false;
            const rect = el.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) return false;
            return (
              el.getAttribute('aria-pressed') !== 'true' &&
              el.getAttribute('aria-selected') !== 'true'
            );
          };

          const unpressed = Array.from(root.querySelectorAll(btnSelector)).filter(
            isVisibleEnabledUnpressed,
          );
          if (unpressed.length < 2) {
            return null;
          }
          const firstParent = unpressed[0]?.parentElement ?? null;
          if (
            firstParent !== null &&
            firstParent !== root &&
            root.contains(firstParent) &&
            unpressed.every((btn) => btn.parentElement === firstParent)
          ) {
            return firstParent;
          }
          const firstGrandParent = firstParent?.parentElement ?? null;
          if (
            firstGrandParent !== null &&
            firstGrandParent !== root &&
            root.contains(firstGrandParent) &&
            unpressed.every(
              (btn) =>
                btn.parentElement !== null &&
                btn.parentElement.parentElement === firstGrandParent &&
                btn.parentElement.querySelectorAll(btnSelector).length === 1,
            )
          ) {
            return firstGrandParent;
          }
          return null;
        },
        candidateButtonCssSelector,
      );

      try {
        const submitBtn = page.getByTestId('card-submit-btn');
        const maxClicks = Math.min(initialCount, 12);
        let prevPoolCount = initialCount;

        for (let step = 0; step < maxClicks; step += 1) {
          const poolState = await poolParentHandle.evaluate(
            (
              poolEl: Element | null,
              btnSelector: string,
            ): {
              active: boolean;
              metas: Array<{
                poolIndex: number;
                label: string;
                ariaPressed: string | null;
                ariaSelected: string | null;
              }>;
            } => {
              if (poolEl === null || !poolEl.isConnected) {
                return { active: false, metas: [] };
              }
              const buttons = Array.from(poolEl.querySelectorAll(btnSelector)).filter((el) => {
                if (!(el instanceof HTMLButtonElement)) return false;
                if (
                  el.disabled ||
                  el.hasAttribute('disabled') ||
                  el.getAttribute('aria-disabled') === 'true' ||
                  el.matches(':disabled')
                ) {
                  return false;
                }
                const style = window.getComputedStyle(el);
                if (style.display === 'none' || style.visibility === 'hidden') return false;
                const rect = el.getBoundingClientRect();
                return rect.width > 0 && rect.height > 0;
              });
              const metas = buttons.map((el, poolIndex) => {
                const text = (el instanceof HTMLElement ? el.innerText : (el.textContent ?? ''))
                  .replace(/\s+/g, ' ')
                  .trim();
                const label = text.length > 0 ? text : (el.getAttribute('aria-label') ?? '').trim();
                return {
                  poolIndex,
                  label,
                  ariaPressed: el.getAttribute('aria-pressed'),
                  ariaSelected: el.getAttribute('aria-selected'),
                };
              });
              return { active: true, metas };
            },
            candidateButtonCssSelector,
          );

          if (poolState.active) {
            const unpressedPool = poolState.metas.filter(
              (meta) => meta.ariaPressed !== 'true' && meta.ariaSelected !== 'true',
            );
            if (unpressedPool.length === 0) {
              break;
            }

            const scanPool = preferWrong ? [...unpressedPool].reverse() : unpressedPool;
            let pickedPoolMeta: (typeof unpressedPool)[number] | null = null;
            for (const candidate of scanPool) {
              const remaining = remainingPoolCounts.get(candidate.label) ?? 0;
              if (remaining > 0) {
                pickedPoolMeta = candidate;
                break;
              }
            }
            if (pickedPoolMeta === null && poolState.metas.length < prevPoolCount) {
              pickedPoolMeta = scanPool[0] ?? null;
            }
            if (pickedPoolMeta === null) {
              break;
            }
            prevPoolCount = poolState.metas.length;

            remainingPoolCounts.set(
              pickedPoolMeta.label,
              Math.max(0, (remainingPoolCounts.get(pickedPoolMeta.label) ?? 1) - 1),
            );

            const targetBtnHandle = await poolParentHandle.evaluateHandle(
              (
                poolEl: Element | null,
                params: { btnSelector: string; targetIdx: number },
              ): Element | null => {
                if (poolEl === null || !poolEl.isConnected) return null;
                const buttons = Array.from(poolEl.querySelectorAll(params.btnSelector)).filter(
                  (el) => {
                    if (!(el instanceof HTMLButtonElement)) return false;
                    if (
                      el.disabled ||
                      el.hasAttribute('disabled') ||
                      el.getAttribute('aria-disabled') === 'true' ||
                      el.matches(':disabled')
                    ) {
                      return false;
                    }
                    const style = window.getComputedStyle(el);
                    if (style.display === 'none' || style.visibility === 'hidden') return false;
                    const rect = el.getBoundingClientRect();
                    return rect.width > 0 && rect.height > 0;
                  },
                );
                return buttons[params.targetIdx] ?? null;
              },
              { btnSelector: candidateButtonCssSelector, targetIdx: pickedPoolMeta.poolIndex },
            );

            try {
              const targetBtnEl = targetBtnHandle.asElement();
              if (targetBtnEl === null) {
                break;
              }
              await targetBtnEl.click();
            } finally {
              await targetBtnHandle.dispose().catch(() => undefined);
            }
          } else {
            const currentMetas = step === 0 ? initialMetas : await readButtonMetas();
            if (currentMetas.length === 0) {
              break;
            }

            const scanIndices: number[] = [];
            if (preferWrong) {
              for (let idx = currentMetas.length - 1; idx >= 0; idx -= 1) {
                scanIndices.push(idx);
              }
            } else {
              for (let idx = 0; idx < currentMetas.length; idx += 1) {
                scanIndices.push(idx);
              }
            }

            let pickedMeta: (typeof currentMetas)[number] | null = null;
            for (const idx of scanIndices) {
              const candidate = currentMetas[idx];
              if (candidate === undefined) continue;
              if (candidate.ariaPressed === 'true' || candidate.ariaSelected === 'true') {
                continue;
              }
              const remaining = remainingPoolCounts.get(candidate.label) ?? 0;
              if (remaining > 0) {
                pickedMeta = candidate;
                break;
              }
            }

            if (pickedMeta === null) {
              break;
            }

            remainingPoolCounts.set(
              pickedMeta.label,
              Math.max(0, (remainingPoolCounts.get(pickedMeta.label) ?? 1) - 1),
            );
            await interactiveButtons.nth(pickedMeta.index).click();
          }

          if ((await submitBtn.isVisible()) && (await submitBtn.isEnabled())) {
            break;
          }
          if (
            (await page.getByTestId('card-feedback').isVisible()) ||
            (await page.getByTestId('session-recap').isVisible())
          ) {
            break;
          }
        }
      } finally {
        await poolParentHandle.dispose().catch(() => undefined);
      }
    }
  }
}

async function hasInteractiveInputsInArea(page: Page): Promise<boolean> {
  const inputArea = page.getByTestId('card-input-area');
  if (!(await inputArea.isVisible())) {
    return false;
  }
  const controls = inputArea.locator(
    '[data-testid^="card-option-"]:visible, select:visible:enabled, input:not([type="hidden"]):not([type="button"]):not([type="submit"]):visible:enabled, textarea:visible:enabled, button:visible:enabled:not([data-testid="card-submit-btn"]):not([data-testid="card-next-btn"]):not([data-testid="card-skip-to-test-btn"]):not([data-testid^="confidence-"])',
  );
  return (await controls.count()) > 0;
}

async function retryNumericTextInputsIfSubmitDisabled(page: Page): Promise<void> {
  const submitBtn = page.getByTestId('card-submit-btn');
  if (!(await submitBtn.isVisible()) || !(await submitBtn.isDisabled())) {
    return;
  }
  const inputArea = page.getByTestId('card-input-area');
  if (!(await inputArea.isVisible())) {
    return;
  }
  // Explicitly skip <textarea> so essay answers are never overwritten with short numbers
  const nonTextareaInputs = inputArea.locator(
    'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="button"]):not([type="submit"]):visible:enabled',
  );
  const count = await nonTextareaInputs.count();
  for (let i = 0; i < count; i += 1) {
    await nonTextareaInputs.nth(i).fill('-999999');
  }
}

const POSITIVE_FEEDBACK_OPENING_REGEX =
  /^\s*(?:[✓✅🎉👏]\uFE0F?\s*)?(?:(?:bravo|oui|exact(?:ement)?|parfait|bien\s+jou[ée]e?|bonne\s+r[ée]ponse|correct(?:e)?|c['’]est\s+(?:exact|juste|correct|bon|vrai|bien)|r[ée]ussi(?:e)?|tr[èe]s\s+bien|super|excellent(?:e)?|gagn[ée]e?|faux\s+ami\s+(?:bien\s+)?[ée]vit[ée])(?![\p{L}\p{N}_])|juste(?=\s*(?:[!.,;:\n]|$)))/iu;

const NEGATIVE_FEEDBACK_OPENING_REGEX =
  /^\s*(?:[✗✘❌]\uFE0F?|(?:⚠\uFE0F?\s*)?(?:(?:non|faux|fausse|c['’]est\s+(?:faux|fausse|incorrecte?|inexacte?|rat[ée]e?|erron[ée]e?)|la\s+bonne\s+r[ée]ponse\s+[ée]tait|ce\s+n['’](?:est|[ée]tait)\s+pas|rat[ée]e?|dommage|presque|oups|erreur|[ée]chec|incorrecte?|inexacte?|pas\s+(?:exactement|tout\s+[àa]\s+fait|encore|bon(?:ne)?|juste|correcte?)|mauvais(?:e)?\s+(?:r[ée]ponse|choix)|[àa]\s+revoir|essaie\s+encore|r[ée]essaie|tu\s+t['’]es\s+tromp[ée]e?|r[ée]ponse\s+attendue)(?![\p{L}\p{N}_])|attention\s*[!:,]))/iu;

const BENIGN_OR_NEGATED_ERROR_PHRASES_REGEX =
  /(?<![\p{L}\p{N}_])(?:faux\s+amis?|pas\s+d['’]erreurs?|sans\s+erreurs?|aucune\s+erreur|z[ée]ro\s+erreur|[ée]vit[ée]\s+l['’]erreur|erreur\s+(?:fr[ée]quente|classique))(?![\p{L}\p{N}_])/giu;

const STRONG_NEGATIVE_FEEDBACK_BODY_REGEX =
  /(?<![\p{L}\p{N}_])(?:incorrecte?|inexacte?|rat[ée]e?|dommage|c['’]est\s+(?:faux|fausse)|la\s+bonne\s+r[ée]ponse\s+[ée]tait|ce\s+n['’](?:est|[ée]tait)\s+pas\s+la\s+bonne|tu\s+t['’]es\s+tromp[ée]e?|il\s+y\s+a\s+une\s+erreur|erreur\s+(?:de\s+|d['’])(?:signe|calcul|m[ée]thode|unit[ée]|conjugaison|temps|accord)|pas\s+(?:exactement|tout\s+[àa]\s+fait|encore)|mauvais(?:e)?\s+(?:r[ée]ponse|choix)|r[ée]ponse\s+attendue|[àa]\s+revoir|essaie\s+encore|r[ée]essaie|oups|(?:ta\s+)?r[ée]ponse\s+(?:est\s+)?(?:fausse|erron[ée]e|incorrecte|inexacte))(?![\p{L}\p{N}_])/iu;

export function classifyFeedbackText(rawText: string): boolean {
  const trimmed = rawText.trim();
  if (trimmed.length === 0) {
    return false;
  }

  const firstLine = trimmed.split(/\r?\n/)[0]?.trim() ?? trimmed;

  if (
    POSITIVE_FEEDBACK_OPENING_REGEX.test(firstLine) ||
    POSITIVE_FEEDBACK_OPENING_REGEX.test(trimmed)
  ) {
    return false;
  }

  if (
    NEGATIVE_FEEDBACK_OPENING_REGEX.test(firstLine) ||
    NEGATIVE_FEEDBACK_OPENING_REGEX.test(trimmed)
  ) {
    return true;
  }

  const sanitized = trimmed.replace(BENIGN_OR_NEGATED_ERROR_PHRASES_REGEX, ' ');
  return STRONG_NEGATIVE_FEEDBACK_BODY_REGEX.test(sanitized);
}

async function detectIncorrectFeedback(
  page: Page,
  sawDiagnostic: boolean,
  feedbackText: string,
): Promise<boolean> {
  const feedback = page.getByTestId('card-feedback');
  const attrResult = await feedback.evaluate((el: Element): boolean | null => {
    const candidates: Element[] = [el];
    if (el.firstElementChild !== null) {
      candidates.push(el.firstElementChild);
    }
    for (const node of candidates) {
      const dataCorrect = node.getAttribute('data-correct');
      if (dataCorrect === 'false') return true;
      if (dataCorrect === 'true') return false;

      const dataStatus = (
        node.getAttribute('data-status') ??
        node.getAttribute('data-result') ??
        ''
      ).toLowerCase();
      if (
        dataStatus === 'incorrect' ||
        dataStatus === 'wrong' ||
        dataStatus === 'error'
      ) {
        return true;
      }
      if (dataStatus === 'correct' || dataStatus === 'success') {
        return false;
      }
    }
    return null;
  });

  if (attrResult !== null) {
    return attrResult;
  }

  if (sawDiagnostic) {
    return true;
  }

  return classifyFeedbackText(feedbackText);
}

async function resolveCurrentCardPhase(page: Page): Promise<CardPhase> {
  if (await page.getByTestId('card-phase-badge').isVisible()) {
    return getCurrentCardPhase(page);
  }
  if (await page.getByTestId('paper-pencil-card').isVisible()) {
    return 'paper_pencil';
  }
  if (
    (await page.getByTestId('flashcard-flip-btn').isVisible()) ||
    (await page.getByTestId('flashcard-back').isVisible())
  ) {
    return 'flashcard_recall';
  }
  return getCurrentCardPhase(page);
}

async function resolveCurrentCardSubject(page: Page, phase: CardPhase): Promise<string> {
  if (phase === 'paper_pencil' || phase === 'flashcard_recall') {
    if (await page.getByTestId('card-subject-badge').isVisible()) {
      return getCurrentCardSubject(page);
    }
    return '';
  }
  return getCurrentCardSubject(page);
}

async function inspectVisibleFeedback(page: Page): Promise<{
  sawFeedback: boolean;
  sawDiagnostic: boolean;
  feedbackText: string;
  wasIncorrect: boolean;
}> {
  const feedback = page.getByTestId('card-feedback');
  if (!(await feedback.isVisible())) {
    return {
      sawFeedback: false,
      sawDiagnostic: false,
      feedbackText: '',
      wasIncorrect: false,
    };
  }
  const feedbackText = (await feedback.innerText()).trim();
  const diagnostic = page.getByTestId('card-diagnostic');
  let sawDiagnostic = false;
  if (await diagnostic.isVisible()) {
    const diagText = (await diagnostic.innerText()).trim();
    sawDiagnostic = diagText.length > 0;
  }
  const wasIncorrect = await detectIncorrectFeedback(page, sawDiagnostic, feedbackText);
  return { sawFeedback: true, sawDiagnostic, feedbackText, wasIncorrect };
}

export async function interactWithCurrentCard(
  page: Page,
  options?: InteractWithCardOptions,
): Promise<CardInteractionResult> {
  const confidence: ConfidenceLevel = options?.confidence ?? 'hesitant';
  const preferWrong = options?.preferWrong === true;
  const checkConfidenceInvariant = options?.checkConfidenceInvariant === true;
  const stopAfterSubmit = options?.stopAfterSubmit === true;

  await expect(
    page.locator('[data-testid="session-card"], [data-testid="paper-pencil-card"]').first(),
  ).toBeVisible();

  let phase = await resolveCurrentCardPhase(page);
  let subject = await resolveCurrentCardSubject(page, phase);

  if (checkConfidenceInvariant && isGuidedPhase(phase)) {
    await expect(
      page.getByTestId('card-confidence-group'),
      `Guided phase "${phase}" MUST NOT show confidence calibration`,
    ).toBeHidden();
  }

  if (options?.skipGuidedToTest && isGuidedPhase(phase)) {
    const skipBtn = page.getByTestId('card-skip-to-test-btn');
    if (await skipBtn.isVisible()) {
      const previousPhase = phase;
      await skipBtn.click();
      await expect
        .poll(async () => {
          if (await page.getByTestId('session-recap').isVisible()) {
            return true;
          }
          const nextPhaseAttr = await page
            .getByTestId('card-phase-badge')
            .getAttribute('data-phase')
            .catch(() => null);
          return nextPhaseAttr !== null && (nextPhaseAttr === 'autonomy' || nextPhaseAttr !== previousPhase);
        })
        .toBe(true);

      if (await page.getByTestId('session-recap').isVisible()) {
        return {
          phase,
          subject,
          sawConfidence: false,
          sawFeedback: false,
          sawDiagnostic: false,
          hadSvg: false,
          feedbackText: '',
          wasIncorrect: false,
        };
      }

      phase = await resolveCurrentCardPhase(page);
      subject = await resolveCurrentCardSubject(page, phase);

      if (checkConfidenceInvariant && isGuidedPhase(phase)) {
        await expect(
          page.getByTestId('card-confidence-group'),
          `Guided phase "${phase}" after skip MUST NOT show confidence calibration`,
        ).toBeHidden();
      }
    }
  }

  const hadSvg =
    (await page.locator('[data-testid="card-svg-figure"] svg').count()) > 0 ||
    (await page.locator('[data-testid="card-svg-figure"]:visible').count()) > 0;

  if (phase === 'paper_pencil') {
    const sawConfidence = await page.getByTestId('card-confidence-group').isVisible();
    const { solutionText } = await completePaperPencilCard(
      page,
      options?.paperChecks ?? [0, 1, 2],
      {
        stopBeforeComplete: stopAfterSubmit,
        checkConfidenceInvariant,
      },
    );
    return {
      phase,
      subject,
      sawConfidence,
      sawFeedback: true,
      sawDiagnostic: false,
      hadSvg,
      feedbackText: solutionText,
      wasIncorrect: false,
    };
  }

  if (phase === 'flashcard_recall') {
    const rating: 'good' | 'again' =
      options?.flashcardRating ?? (preferWrong ? 'again' : 'good');
    const { sawConfidence, backText } = await completeFlashcard(page, {
      confidence,
      rating,
      checkConfidenceInvariant,
    });
    return {
      phase,
      subject,
      sawConfidence,
      sawFeedback: true,
      sawDiagnostic: false,
      hadSvg,
      feedbackText: backText,
      wasIncorrect: rating === 'again',
    };
  }

  const submitBtn = page.getByTestId('card-submit-btn');
  const nextBtn = page.getByTestId('card-next-btn');

  // Read-only guided card (worked_example or non-interactive amorce):
  // Only bypass input filling when card-submit-btn is absent, card-next-btn is visible & enabled,
  // AND card-input-area contains no interactive controls.
  const isReadOnlyNextOnly =
    !(await submitBtn.isVisible()) &&
    (await nextBtn.isVisible()) &&
    (await nextBtn.isEnabled()) &&
    !(await hasInteractiveInputsInArea(page));

  if (isReadOnlyNextOnly) {
    const sawConfidence = await page.getByTestId('card-confidence-group').isVisible();
    if (!stopAfterSubmit) {
      const beforeNext = await captureCardSnapshot(page);
      await nextBtn.click();
      await waitForCardTransition(page, beforeNext);
    }
    return {
      phase,
      subject,
      sawConfidence,
      sawFeedback: false,
      sawDiagnostic: false,
      hadSvg,
      feedbackText: '',
      wasIncorrect: false,
    };
  }

  // Interactive card (autonomy, fading, interactive amorce)
  const beforeInteraction = await captureCardSnapshot(page);

  // If confidence group is already visible and enabled on a non-guided phase, select it before filling inputs
  let sawConfidence = false;
  if (!isGuidedPhase(phase)) {
    sawConfidence = await selectConfidenceIfVisible(page, confidence, { onlyIfEnabled: true });
  }

  await fillInteractiveInputs(page, preferWrong);

  if (checkConfidenceInvariant) {
    if (isGuidedPhase(phase)) {
      await expect(
        page.getByTestId('card-confidence-group'),
        `Guided phase "${phase}" MUST NOT show confidence calibration after input`,
      ).toBeHidden();
    } else if (phase === 'autonomy' && !sawConfidence) {
      await expect(
        page.getByTestId('card-confidence-group'),
        'autonomy phase MUST show confidence calibration before submitting',
      ).toBeVisible();
    }
  }

  if (!sawConfidence) {
    sawConfidence = await selectConfidenceIfVisible(page, confidence);
  }

  // Run numeric fallback ONLY after confidence selection, and never on <textarea>
  if (preferWrong) {
    await retryNumericTextInputsIfSubmitDisabled(page);
  }

  let sawFeedback = false;
  let sawDiagnostic = false;
  let feedbackText = '';
  let wasIncorrect = false;
  let transitionedAfterSubmit = false;
  const submitState: {
    outcome: 'pending' | 'feedback' | 'transitioned';
    feedbackBaseline: CardSnapshot | null;
  } = {
    outcome: 'pending',
    feedbackBaseline: null,
  };

  if (await submitBtn.isVisible()) {
    await expect(submitBtn).toBeEnabled();
    const beforeSubmit = await captureCardSnapshot(page);
    await submitBtn.click();

    await expect
      .poll(
        async () => {
          const snap = await captureCardSnapshot(page);
          if (snap.feedbackVisible) {
            submitState.feedbackBaseline = snap;
            submitState.outcome = 'feedback';
            return submitState.outcome;
          }
          if (snap.recapVisible) {
            submitState.outcome = 'transitioned';
            return submitState.outcome;
          }
          const fallbackTextCheck =
            beforeSubmit.progress.length === 0 && beforeSubmit.prompt.length === 0;
          if (hasCardSnapshotChanged(beforeSubmit, snap, fallbackTextCheck)) {
            submitState.outcome = 'transitioned';
            return submitState.outcome;
          }
          submitState.outcome = 'pending';
          return submitState.outcome;
        },
        { message: 'Expected card-feedback, session-recap, or card transition after submit' },
      )
      .not.toBe('pending');

    if (submitState.outcome === 'feedback') {
      const inspected = await inspectVisibleFeedback(page);
      sawFeedback = inspected.sawFeedback || submitState.feedbackBaseline !== null;
      sawDiagnostic = inspected.sawDiagnostic;
      feedbackText = inspected.feedbackText;
      wasIncorrect = inspected.wasIncorrect;
    } else {
      transitionedAfterSubmit = true;
    }
  } else {
    const postInputSnap = await captureCardSnapshot(page);
    if (postInputSnap.feedbackVisible) {
      // Card auto-submitted upon option selection and revealed feedback directly
      submitState.feedbackBaseline = postInputSnap;
      const inspected = await inspectVisibleFeedback(page);
      sawFeedback = inspected.sawFeedback || true;
      sawDiagnostic = inspected.sawDiagnostic;
      feedbackText = inspected.feedbackText;
      wasIncorrect = inspected.wasIncorrect;
    } else if (
      postInputSnap.recapVisible ||
      hasCardSnapshotChanged(beforeInteraction, postInputSnap, false)
    ) {
      transitionedAfterSubmit = true;
    }
  }

  if (!stopAfterSubmit && !transitionedAfterSubmit) {
    if (sawFeedback) {
      const baseline = submitState.feedbackBaseline ?? (await captureCardSnapshot(page));
      const advancePoll: { outcome: 'pending' | 'transitioned' | 'needs_next' } = {
        outcome: 'pending',
      };
      await expect
        .poll(
          async () => {
            const snap = await captureCardSnapshot(page);
            if (snap.recapVisible || hasCardSnapshotChanged(baseline, snap, false)) {
              advancePoll.outcome = 'transitioned';
              return advancePoll.outcome;
            }
            if (snap.nextBtnVisible && snap.nextBtnEnabled) {
              advancePoll.outcome = 'needs_next';
              return advancePoll.outcome;
            }
            advancePoll.outcome = 'pending';
            return advancePoll.outcome;
          },
          { message: 'Expected post-feedback transition or enabled card-next-btn' },
        )
        .not.toBe('pending');

      if (advancePoll.outcome === 'needs_next') {
        const beforeNext = await captureCardSnapshot(page);
        await nextBtn.click();
        await waitForCardTransition(page, beforeNext);
      }
    } else {
      const snap = await captureCardSnapshot(page);
      if (snap.recapVisible || hasCardSnapshotChanged(beforeInteraction, snap, false)) {
        // Already transitioned
      } else if (snap.nextBtnVisible) {
        await expect(nextBtn).toBeEnabled();
        const beforeNext = await captureCardSnapshot(page);
        await nextBtn.click();
        await waitForCardTransition(page, beforeNext);
      } else {
        throw new Error(
          `Unable to advance session card (phase="${phase}", subject="${subject}"): neither [data-testid="card-submit-btn"] nor [data-testid="card-next-btn"] nor [data-testid="card-feedback"] nor [data-testid="session-recap"] is visible and no card transition occurred.`,
        );
      }
    }
  }

  return {
    phase,
    subject,
    sawConfidence,
    sawFeedback,
    sawDiagnostic,
    hadSvg,
    feedbackText,
    wasIncorrect,
  };
}

function recordStepTelemetry(
  telemetry: SessionTelemetry,
  step: CardInteractionResult,
  isRound2: boolean,
): void {
  telemetry.steps.push(step);
  if (isRound2) {
    telemetry.round2CardCount += 1;
  } else {
    telemetry.cardCount += 1;
  }
  if (!telemetry.phasesSeen.includes(step.phase)) {
    telemetry.phasesSeen.push(step.phase);
  }
  if (step.subject.length > 0 && !telemetry.subjectsSeen.includes(step.subject)) {
    telemetry.subjectsSeen.push(step.subject);
  }
  if (step.phase === 'paper_pencil') {
    telemetry.sawPaperPencil = true;
  }
  if (step.phase === 'autonomy') {
    telemetry.sawAutonomy = true;
    if (step.sawConfidence) {
      telemetry.sawConfidenceOnAutonomy = true;
    }
  }
  if (isGuidedPhase(step.phase) && step.sawConfidence) {
    telemetry.sawConfidenceOnGuided = true;
  }
  if (step.sawDiagnostic) {
    telemetry.diagnosticCount += 1;
  }
  if (step.wasIncorrect) {
    telemetry.incorrectCount += 1;
  }
  if (step.hadSvg) {
    telemetry.svgCount += 1;
  }
}

function extractCardOptions(options?: CompleteSessionOptions): InteractWithCardOptions {
  if (!options) {
    return {};
  }
  return {
    ...(options.confidence !== undefined ? { confidence: options.confidence } : {}),
    ...(options.preferWrong !== undefined ? { preferWrong: options.preferWrong } : {}),
    ...(options.skipGuidedToTest !== undefined
      ? { skipGuidedToTest: options.skipGuidedToTest }
      : {}),
    ...(options.checkConfidenceInvariant !== undefined
      ? { checkConfidenceInvariant: options.checkConfidenceInvariant }
      : {}),
    ...(options.paperChecks !== undefined ? { paperChecks: options.paperChecks } : {}),
    ...(options.flashcardRating !== undefined
      ? { flashcardRating: options.flashcardRating }
      : {}),
  };
}

async function runSessionRound(
  page: Page,
  telemetry: SessionTelemetry,
  maxSteps: number,
  assertZeroScore20: boolean,
  cardOptions: InteractWithCardOptions,
  isRound2: boolean,
): Promise<void> {
  const recap = page.getByTestId('session-recap');
  let stepIndex = 0;

  while (stepIndex < maxSteps) {
    if (await recap.isVisible()) {
      break;
    }
    if (assertZeroScore20) {
      await assertZeroDailyScore20(page, 'session-player', {
        excludeQuestionPrompt: true,
      });
    }
    const result = await interactWithCurrentCard(page, cardOptions);
    recordStepTelemetry(telemetry, result, isRound2);
    stepIndex += 1;
  }

  await expect(
    recap,
    `Expected [data-testid="session-recap"] to become visible within ${maxSteps} steps (executed ${stepIndex} steps)`,
  ).toBeVisible();

  if (assertZeroScore20) {
    await assertZeroDailyScore20(page, 'session-recap');
  }
}

export async function completeFullSession(
  page: Page,
  options?: CompleteSessionOptions,
): Promise<SessionTelemetry> {
  const maxSteps = options?.maxSteps ?? 45;
  const checkZeroScore20 = options?.assertZeroScore20 === true;
  const playRound2 = options?.playRound2 === true;
  const cardOptions = extractCardOptions(options);

  const telemetry: SessionTelemetry = {
    cardCount: 0,
    phasesSeen: [],
    subjectsSeen: [],
    sawPaperPencil: false,
    sawAutonomy: false,
    sawConfidenceOnAutonomy: false,
    sawConfidenceOnGuided: false,
    diagnosticCount: 0,
    incorrectCount: 0,
    svgCount: 0,
    steps: [],
    round2CardCount: 0,
  };

  await runSessionRound(page, telemetry, maxSteps, checkZeroScore20, cardOptions, false);

  if (playRound2) {
    const round2Btn = page.getByTestId('session-round2-btn');
    await expect(round2Btn).toBeVisible();
    await round2Btn.click();
    await expect(page.getByTestId('session-recap')).toBeHidden();
    await expect(
      page.locator('[data-testid="session-card"], [data-testid="paper-pencil-card"]').first(),
    ).toBeVisible();

    await runSessionRound(page, telemetry, maxSteps, checkZeroScore20, cardOptions, true);
  }

  return telemetry;
}

export async function triggerOverconfidentMistakes(
  page: Page,
  options?: TriggerOverconfidentOptions,
): Promise<SessionTelemetry> {
  const targetIncorrectCount = options?.targetIncorrectCount ?? 1;
  const allowRound2 = options?.allowRound2 !== false;
  const maxSteps = options?.maxSteps ?? 45;

  if (!(await page.getByTestId('session-player').isVisible())) {
    const launchBtn = page.getByTestId('home-launch-btn');
    if (await launchBtn.isVisible()) {
      await launchBtn.click();
      await expect(page.getByTestId('session-player')).toBeVisible();
    }
  }

  const telemetry = await completeFullSession(page, {
    skipGuidedToTest: true,
    confidence: 'sure',
    preferWrong: true,
    flashcardRating: 'again',
    maxSteps,
  });

  const countOverconfident = (steps: readonly CardInteractionResult[]): number =>
    steps.filter((step) => step.wasIncorrect && step.sawConfidence).length;

  let overconfidentCount = countOverconfident(telemetry.steps);

  if (overconfidentCount < targetIncorrectCount && allowRound2) {
    const round2Btn = page.getByTestId('session-round2-btn');
    if (await round2Btn.isVisible()) {
      await round2Btn.click();
      await expect(page.getByTestId('session-recap')).toBeHidden();
      await runSessionRound(
        page,
        telemetry,
        maxSteps,
        false,
        {
          skipGuidedToTest: true,
          confidence: 'sure',
          preferWrong: true,
          flashcardRating: 'again',
        },
        true,
      );
      overconfidentCount = countOverconfident(telemetry.steps);
    }
  }

  expect(
    overconfidentCount,
    `Expected at least ${targetIncorrectCount} confirmed overconfident ("Sûr" + incorrect) event(s), observed ${overconfidentCount} across ${telemetry.steps.length} card steps.`,
  ).toBeGreaterThanOrEqual(targetIncorrectCount);

  return telemetry;
}
