import { expect, test as base } from '@playwright/test';
import type { Dialog, Locator, Page } from '@playwright/test';
import {
  ROUTES,
  SUBJECT_IDS,
  assertNoHorizontalOverflow,
  assertZeroDailyScore20,
  disableWebSpeech,
  navigateByHash,
  navigateViaUi,
  openApp,
} from './helpers/app';
import type { SubjectId } from './helpers/app';
import {
  attachRuntimeErrorGuard,
  attachZeroExternalNetworkGuard,
} from './helpers/network';
import type { RuntimeErrorGuard, ZeroExternalNetworkGuard } from './helpers/network';
import { interactWithCurrentCard } from './helpers/session-driver';
import { assertNoXssOrPrototypePollution } from './helpers/sync-parent';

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

const CANONICAL_LAB_TYPES: ReadonlySet<string> = new Set<string>([
  'labo',
  'labo_pythagore',
  'labo_affine',
  'labo_synoptique',
  'labo_binaire',
  'labo_ohm',
  'labo_chimie',
  'labo_schema_svt',
  'labo_genetique',
  'labo_effort',
  'labo_carte_reperes',
  'labo_frise',
  'labo_syntaxe',
  'labo_reecriture',
  'labo_lang_builder',
  'labo_lang_choice',
]);

async function waitNextFrame(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        window.requestAnimationFrame(() => resolve());
      }),
  );
}

async function assertZeroDailyScore20OnActiveOrRecap(page: Page): Promise<void> {
  if (await page.getByTestId('session-recap').isVisible()) {
    await assertZeroDailyScore20(page, 'session-recap');
    return;
  }
  await assertZeroDailyScore20(page, 'session-player', { excludeExerciseContent: true });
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
    const canonicalBackBtn = detail.getByTestId('explorer-back-btn');
    if (await canonicalBackBtn.isVisible().catch(() => false)) {
      await canonicalBackBtn.click();
      await waitNextFrame(page);
    } else {
      const backClicked = await detail.evaluate((root): boolean => {
        const buttons = Array.from(root.querySelectorAll('button'));
        for (const btn of buttons) {
          if (btn.disabled) {
            continue;
          }
          const testId = btn.getAttribute('data-testid');
          if (
            testId === 'explorer-method-practice-btn' ||
            testId === 'explorer-chapter-practice-btn'
          ) {
            continue;
          }
          if (
            btn.closest('[data-testid="explorer-lab-container"], [data-testid="interactive-lab"]') !==
            null
          ) {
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
  }

  if (targetCardIndex === undefined) {
    if (!(await subjectTab.isVisible())) {
      await navigateByHash(page, ROUTES.home);
      await navigateByHash(page, ROUTES.explorer);
    }
    await subjectTab.click();
    await waitNextFrame(page);
    if (!(await chapterCards.first().isVisible())) {
      await navigateByHash(page, ROUTES.home);
      await navigateByHash(page, ROUTES.explorer);
      await subjectTab.click();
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

async function readLanguagePanelText(view: Locator): Promise<string> {
  return view.evaluate((root): string => {
    const panels = Array.from(root.querySelectorAll('[role="tabpanel"]'));
    for (const panel of panels) {
      if (!(panel instanceof HTMLElement)) {
        continue;
      }
      const style = window.getComputedStyle(panel);
      if (style.display !== 'none' && style.visibility !== 'hidden' && panel.getClientRects().length > 0) {
        const text = panel.innerText.replace(/\s+/g, ' ').trim();
        if (text.length > 0) {
          return text;
        }
      }
    }

    const excludedTags = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const parts: string[] = [];
    let current = walker.nextNode();
    while (current !== null) {
      const parent = current.parentElement;
      if (
        parent !== null &&
        !excludedTags.has(parent.tagName.toUpperCase()) &&
        parent.closest('[role="tablist"], [data-testid^="lang-tab-"]') === null
      ) {
        const style = window.getComputedStyle(parent);
        if (
          style.display !== 'none' &&
          style.visibility !== 'hidden' &&
          parent.getClientRects().length > 0
        ) {
          const text = (current.textContent ?? '').trim();
          if (text.length > 0) {
            parts.push(text);
          }
        }
      }
      current = walker.nextNode();
    }
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  });
}

async function interactWithControlsInContainer(
  container: Locator,
  excludeSelector = '',
): Promise<number> {
  let interactions = 0;

  const ranges = container.locator('input[type="range"]:visible');
  const rangeCount = await ranges.count();
  for (let i = 0; i < rangeCount && interactions < 3; i += 1) {
    if (!(await container.isVisible()) || i >= (await ranges.count())) {
      break;
    }
    const slider = ranges.nth(i);
    if (!(await slider.isVisible()) || !(await slider.isEnabled())) {
      continue;
    }
    const nextVal = await slider.evaluate((el) => {
      if (!(el instanceof HTMLInputElement)) {
        return null;
      }
      const min = el.min !== '' ? Number.parseFloat(el.min) : 0;
      const max = el.max !== '' ? Number.parseFloat(el.max) : 10;
      if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
        return null;
      }
      const stepRaw =
        el.step === 'any'
          ? (max - min) / 10
          : el.step !== ''
            ? Number.parseFloat(el.step)
            : 1;
      const step =
        Number.isFinite(stepRaw) && stepRaw > 0 ? stepRaw : Math.min(1, (max - min) / 2);
      const cur = Number.parseFloat(el.value);
      const maxStepIndex = Math.max(0, Math.floor((max - min) / step + 1e-9));
      if (maxStepIndex === 0) {
        return String(min);
      }
      const midStepIndex = Math.max(1, Math.min(maxStepIndex, Math.round(maxStepIndex / 2)));
      const midVal = Number((min + midStepIndex * step).toFixed(4));
      if (Number.isFinite(cur) && Math.abs(cur - midVal) < step / 2) {
        const altStepIndex = midStepIndex < maxStepIndex ? midStepIndex + 1 : midStepIndex - 1;
        const altVal = Number((min + altStepIndex * step).toFixed(4));
        return String(Math.min(max, Math.max(min, altVal)));
      }
      return String(Math.min(max, Math.max(min, midVal)));
    });
    if (nextVal !== null) {
      await slider.fill(nextVal);
      await slider.dispatchEvent('input');
      await slider.dispatchEvent('change');
      interactions += 1;
    }
  }

  const selects = container.locator('select:visible');
  const selectCount = await selects.count();
  for (let i = 0; i < selectCount && interactions < 3; i += 1) {
    if (!(await container.isVisible()) || i >= (await selects.count())) {
      break;
    }
    const select = selects.nth(i);
    if (!(await select.isVisible()) || !(await select.isEnabled())) {
      continue;
    }
    const targetOpt = await select.evaluate((el) => {
      if (!(el instanceof HTMLSelectElement)) {
        return null;
      }
      const valid = Array.from(el.options).filter((opt) => !opt.disabled && opt.value !== '');
      const different = valid.find((opt) => opt.value !== el.value);
      return (different ?? valid[0])?.value ?? null;
    });
    if (targetOpt !== null) {
      await select.selectOption(targetOpt);
      interactions += 1;
    }
  }

  const textInputs = container.locator(
    'input:not([type="hidden"]):not([type="range"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):visible, textarea:visible',
  );
  const inputCount = await textInputs.count();
  for (let i = 0; i < inputCount && interactions < 3; i += 1) {
    if (!(await container.isVisible()) || i >= (await textInputs.count())) {
      break;
    }
    const input = textInputs.nth(i);
    if (!(await input.isVisible()) || !(await input.isEnabled()) || !(await input.isEditable())) {
      continue;
    }
    const type = ((await input.getAttribute('type')) ?? 'text').toLowerCase();
    await input.fill(type === 'number' ? '5' : 'test');
    interactions += 1;
  }

  const checkables = container.locator(
    'input[type="checkbox"]:visible, input[type="radio"]:visible',
  );
  const checkableCount = await checkables.count();
  for (let i = 0; i < checkableCount && interactions < 3; i += 1) {
    if (!(await container.isVisible()) || i >= (await checkables.count())) {
      break;
    }
    const checkable = checkables.nth(i);
    if (!(await checkable.isVisible()) || !(await checkable.isEnabled())) {
      continue;
    }
    const inputType = ((await checkable.getAttribute('type')) ?? '').toLowerCase();
    if (inputType === 'radio' && (await checkable.isChecked())) {
      continue;
    }
    await checkable.click();
    interactions += 1;
  }

  const buttons = container.locator('button:visible');
  const btnCount = await buttons.count();
  for (let i = 0; i < btnCount && interactions < 3; i += 1) {
    if (!(await container.isVisible()) || i >= (await buttons.count())) {
      break;
    }
    const btn = buttons.nth(i);
    if (!(await btn.isVisible()) || !(await btn.isEnabled())) {
      continue;
    }
    const shouldSkip = await btn.evaluate((node, excl: string): boolean => {
      if (node.getAttribute('role') === 'tab') {
        return true;
      }
      const testId = node.getAttribute('data-testid') ?? '';
      if (testId.startsWith('nav-')) {
        return true;
      }
      if (excl.length > 0 && node.matches(excl)) {
        return true;
      }
      const label = `${node instanceof HTMLElement ? node.innerText : (node.textContent ?? '')} ${node.getAttribute('aria-label') ?? ''}`.trim();
      return /retour|fermer|quitter|accueil|explorateur/i.test(label);
    }, excludeSelector);
    if (shouldSkip) {
      continue;
    }
    await btn.click();
    interactions += 1;
  }

  return interactions;
}

async function discoverAndExerciseInteractiveLab(
  page: Page,
  subjects: readonly SubjectId[],
): Promise<{ subject: SubjectId; labType: string; interactions: number } | null> {
  for (const subject of subjects) {
    await returnToExplorerSubjectList(page, subject);
    const cards = page.getByTestId('explorer-chapter-card');
    const cardCount = await cards.count();

    for (let i = 0; i < cardCount; i += 1) {
      await returnToExplorerSubjectList(page, subject, i);
      await cards.nth(i).click();
      const detail = page.getByTestId('explorer-chapter-detail');
      await expect(detail).toBeVisible();

      const labContainer = page.getByTestId('explorer-lab-container').first();
      if ((await labContainer.count()) > 0 && (await labContainer.isVisible())) {
        const lab = labContainer.getByTestId('interactive-lab').first();
        const labDeadline = Date.now() + 500;
        while (
          Date.now() < labDeadline &&
          ((await lab.count()) === 0 || !(await lab.isVisible()))
        ) {
          await waitNextFrame(page);
        }
        if ((await lab.count()) > 0 && (await lab.isVisible())) {
          const labType = (await lab.getAttribute('data-lab-type'))?.trim() ?? '';
          const interactions = await interactWithControlsInContainer(lab);
          await expect(lab).toBeVisible();
          await assertNoHorizontalOverflow(page);
          return { subject, labType, interactions };
        }
      }
    }
  }
  return null;
}

async function startControleBlancCard(page: Page, cardIndex: number): Promise<string> {
  const view = page.getByTestId('controle-blanc-view');
  const cards = view.getByTestId('controle-blanc-card');
  await expect(cards.nth(cardIndex)).toBeVisible();

  const targetCard = cards.nth(cardIndex);
  const dstId = (await targetCard.getAttribute('data-dst-id'))?.trim() ?? '';
  expect(dstId.length, 'Expected non-empty data-dst-id on controle-blanc-card').toBeGreaterThan(0);

  const cardStartBtn = targetCard.getByTestId('controle-blanc-start-btn');
  if ((await cardStartBtn.count()) > 0 && (await cardStartBtn.first().isVisible())) {
    await cardStartBtn.first().click();
  } else {
    await targetCard.click();
    const startBtn = view.getByTestId('controle-blanc-start-btn').first();
    await expect(startBtn).toBeVisible();
    await startBtn.click();
  }

  return dstId;
}

async function assertActiveControleBlancWorkspace(page: Page): Promise<void> {
  const view = page.getByTestId('controle-blanc-view');
  const canonicalActiveControls = view.locator(
    '[data-testid="controle-blanc-submit-btn"]:visible, [data-testid="card-input-area"]:visible, [data-testid="card-question-prompt"]:visible, [data-testid="card-next-btn"]:visible, [data-testid="card-submit-btn"]:visible',
  );
  const catalogCards = view.locator('[data-testid="controle-blanc-card"]:visible');
  const fallbackAnswerControls = view.locator(
    'input:not([type="search"]):not([type="hidden"]):visible, textarea:visible, select:visible, [data-testid^="card-option-"]:visible',
  );

  await expect
    .poll(async () => {
      if (!(await view.isVisible())) {
        return false;
      }
      const textLen = (await view.innerText()).trim().length;
      if (textLen <= 20) {
        return false;
      }
      if ((await canonicalActiveControls.count()) > 0) {
        return true;
      }
      return (await catalogCards.count()) === 0 && (await fallbackAnswerControls.count()) > 0;
    })
    .toBe(true);
}

async function isInsideCatalogCard(locator: Locator): Promise<boolean> {
  return locator.evaluate((el) => el.closest('[data-testid="controle-blanc-card"]') !== null);
}

async function isOptionAlreadySelected(option: Locator): Promise<boolean> {
  return option.evaluate((el): boolean => {
    if (
      el.getAttribute('aria-pressed') === 'true' ||
      el.getAttribute('aria-checked') === 'true' ||
      el.getAttribute('aria-selected') === 'true'
    ) {
      return true;
    }
    if (el instanceof HTMLInputElement && (el.type === 'radio' || el.type === 'checkbox')) {
      return el.checked;
    }
    return false;
  });
}

async function fillVisibleControleBlancControls(view: Locator): Promise<number> {
  let filled = 0;

  // Answer card-option-0 inside each card-input-area if structured as question cards
  const inputAreas = view.getByTestId('card-input-area');
  const areaCount = await inputAreas.count();
  for (let i = 0; i < areaCount; i += 1) {
    if (!(await view.isVisible()) || i >= (await inputAreas.count())) {
      break;
    }
    const area = inputAreas.nth(i);
    if (!(await area.isVisible())) {
      continue;
    }
    const firstOpt = area.getByTestId('card-option-0').first();
    if (
      (await area.getByTestId('card-option-0').count()) > 0 &&
      (await firstOpt.isVisible()) &&
      (await firstOpt.isEnabled())
    ) {
      if (!(await isOptionAlreadySelected(firstOpt))) {
        await firstOpt.click();
        filled += 1;
      }
      continue;
    }
    const textInput = area.getByTestId('card-text-input').first();
    if (
      (await area.getByTestId('card-text-input').count()) > 0 &&
      (await textInput.isVisible()) &&
      (await textInput.isEnabled()) &&
      (await textInput.isEditable())
    ) {
      const existing = await textInput.inputValue();
      if (existing.trim().length === 0) {
        const inputType = ((await textInput.getAttribute('type')) ?? 'text').toLowerCase();
        await textInput.fill(inputType === 'number' ? '10' : 'Pythagore');
        filled += 1;
      }
    }
  }

  // Answer native radio groups (first enabled radio per named group)
  const radios = view.locator('input[type="radio"]:visible');
  const radioCount = await radios.count();
  const checkedGroups = new Set<string>();
  for (let i = 0; i < radioCount; i += 1) {
    if (!(await view.isVisible()) || i >= (await radios.count())) {
      break;
    }
    const radio = radios.nth(i);
    if (!(await radio.isVisible()) || !(await radio.isEnabled()) || (await isInsideCatalogCard(radio))) {
      continue;
    }
    const name = (await radio.getAttribute('name')) ?? `radio_${i}`;
    if (!checkedGroups.has(name)) {
      if (!(await radio.isChecked())) {
        await radio.check();
        filled += 1;
      }
      checkedGroups.add(name);
    }
  }

  // Answer native checkboxes not yet checked
  const checkboxes = view.locator('input[type="checkbox"]:visible');
  const checkboxCount = await checkboxes.count();
  for (let i = 0; i < checkboxCount; i += 1) {
    if (!(await view.isVisible()) || i >= (await checkboxes.count())) {
      break;
    }
    const cb = checkboxes.nth(i);
    if (!(await cb.isVisible()) || !(await cb.isEnabled()) || (await isInsideCatalogCard(cb))) {
      continue;
    }
    if (!(await cb.isChecked())) {
      await cb.check();
      filled += 1;
    }
  }

  // Answer native selects
  const selects = view.locator('select:visible');
  const selectCount = await selects.count();
  for (let i = 0; i < selectCount; i += 1) {
    if (!(await view.isVisible()) || i >= (await selects.count())) {
      break;
    }
    const select = selects.nth(i);
    if (
      !(await select.isVisible()) ||
      !(await select.isEnabled()) ||
      (await isInsideCatalogCard(select))
    ) {
      continue;
    }
    const optVal = await select.evaluate((el) => {
      if (!(el instanceof HTMLSelectElement)) {
        return null;
      }
      const valid = Array.from(el.options).filter((o) => !o.disabled && o.value !== '');
      return valid[0]?.value ?? null;
    });
    if (optVal !== null) {
      await select.selectOption(optVal);
      filled += 1;
    }
  }

  // Answer visible text/number inputs and textareas
  const inputs = view.locator(
    'input:not([type="hidden"]):not([type="search"]):not([type="radio"]):not([type="checkbox"]):not([type="file"]):not([type="range"]):visible, textarea:visible',
  );
  const inputCount = await inputs.count();
  for (let i = 0; i < inputCount; i += 1) {
    if (!(await view.isVisible()) || i >= (await inputs.count())) {
      break;
    }
    const input = inputs.nth(i);
    if (
      !(await input.isVisible()) ||
      !(await input.isEnabled()) ||
      !(await input.isEditable()) ||
      (await isInsideCatalogCard(input))
    ) {
      continue;
    }
    const currentVal = await input.inputValue();
    if (currentVal.trim().length === 0) {
      const inputType = ((await input.getAttribute('type')) ?? 'text').toLowerCase();
      await input.fill(inputType === 'number' ? '10' : 'Réponse de contrôle blanc');
      filled += 1;
    }
  }

  // Handle standalone card-option-0 buttons not wrapped in card-input-area
  if (areaCount === 0) {
    const standaloneOpts = view.locator('[data-testid="card-option-0"]:visible');
    const standaloneCount = await standaloneOpts.count();
    for (let i = 0; i < standaloneCount; i += 1) {
      if (!(await view.isVisible()) || i >= (await standaloneOpts.count())) {
        break;
      }
      const opt = standaloneOpts.nth(i);
      if (!(await opt.isVisible()) || !(await opt.isEnabled()) || (await isInsideCatalogCard(opt))) {
        continue;
      }
      if (!(await isOptionAlreadySelected(opt))) {
        await opt.click();
        filled += 1;
      }
    }
  }

  return filled;
}

async function completeAndSubmitControleBlanc(page: Page): Promise<string> {
  const view = page.getByTestId('controle-blanc-view');
  const submitBtn = view.getByTestId('controle-blanc-submit-btn').first();
  const scoreBadge = page.getByTestId('controle-blanc-score20');

  for (let step = 0; step < 30; step += 1) {
    if (await scoreBadge.isVisible()) {
      break;
    }

    await fillVisibleControleBlancControls(view);

    const enabledCardSubmits = view.locator('[data-testid="card-submit-btn"]:visible:enabled');
    let submitIdx = 0;
    for (let submitStep = 0; submitStep < 12; submitStep += 1) {
      if (await scoreBadge.isVisible()) {
        break;
      }
      const countBefore = await enabledCardSubmits.count();
      if (countBefore === 0 || submitIdx >= countBefore) {
        break;
      }
      const cardSubmitBtn = enabledCardSubmits.nth(submitIdx);
      if (!(await cardSubmitBtn.isVisible()) || !(await cardSubmitBtn.isEnabled())) {
        submitIdx += 1;
        continue;
      }
      await cardSubmitBtn.click();
      await waitNextFrame(page);
      const countAfter = await enabledCardSubmits.count();
      if (countAfter >= countBefore) {
        submitIdx += 1;
      }
    }
    if (await scoreBadge.isVisible()) {
      break;
    }

    const nextBtn = view.getByTestId('card-next-btn').first();
    if (
      (await view.getByTestId('card-next-btn').count()) > 0 &&
      (await nextBtn.isVisible()) &&
      (await nextBtn.isEnabled())
    ) {
      await nextBtn.click();
      continue;
    }

    const stepNextBtn = view
      .locator('button:visible:not([data-testid="controle-blanc-submit-btn"])')
      .filter({ hasText: /suivant|question suivante|continuer/i })
      .first();
    if (
      (await stepNextBtn.count()) > 0 &&
      (await stepNextBtn.isVisible()) &&
      (await stepNextBtn.isEnabled())
    ) {
      await stepNextBtn.click();
      continue;
    }

    if (
      (await view.getByTestId('controle-blanc-submit-btn').count()) > 0 &&
      (await submitBtn.isVisible()) &&
      (await submitBtn.isEnabled())
    ) {
      const confirmSubmitBtn = page.getByTestId('controle-blanc-confirm-submit');
      const acceptDialog = (dialog: Dialog): void => {
        void dialog.accept().catch(() => undefined);
      };
      page.on('dialog', acceptDialog);
      try {
        await submitBtn.click();
        await expect
          .poll(
            async () => {
              if (await scoreBadge.isVisible().catch(() => false)) return 'scored';
              if (await confirmSubmitBtn.isVisible().catch(() => false)) return 'confirm';
              return 'pending';
            },
            { timeout: 10_000 },
          )
          .not.toBe('pending');
        if (
          !(await scoreBadge.isVisible().catch(() => false)) &&
          (await confirmSubmitBtn.isVisible().catch(() => false))
        ) {
          await confirmSubmitBtn.click();
        }
      } finally {
        page.off('dialog', acceptDialog);
      }
      break;
    }

    break;
  }

  await expect(scoreBadge).toBeVisible();
  return (await scoreBadge.innerText()).trim();
}

test.describe('Tier 1 — FA08: Explorer (All 8 Subjects of 4e) & 16 Interactive Labs', () => {
  test('T1-FA08-01: #/explorer displays all 8 subjects of 4e and each subject lists >= 1 real chapter with non-empty data-chapter-id', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    await navigateViaUi(page, 'explorer');
    await expect(page.getByTestId('explorer-view')).toBeVisible();

    const firstIds = new Set<string>();
    for (const subject of SUBJECT_IDS) {
      const subjectTab = page.getByTestId(`explorer-subject-${subject}`);
      await expect(subjectTab).toBeVisible();
      await subjectTab.click();

      const chapterCards = page.getByTestId('explorer-chapter-card');
      await expect(chapterCards.first()).toBeVisible();
      const count = await chapterCards.count();
      expect(count, `Expected >= 1 chapter card for 4e subject "${subject}"`).toBeGreaterThanOrEqual(
        1,
      );

      const firstId = (await chapterCards.first().getAttribute('data-chapter-id'))?.trim() ?? '';
      expect(
        firstId.length,
        `Expected non-empty data-chapter-id for subject "${subject}"`,
      ).toBeGreaterThan(0);
      firstIds.add(firstId);
    }

    expect(
      firstIds.size,
      `Expected distinct leading chapter IDs across all 8 subjects, saw ${firstIds.size}`,
    ).toBe(SUBJECT_IDS.length);

    await assertNoHorizontalOverflow(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA08-02: selecting a chapter opens explorer-chapter-detail with methods, practice CTA, zero XSS, and zero overflow', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.explorer, { attachNetworkGuard: false });

    await page.getByTestId('explorer-subject-maths').click();
    const firstChapter = page.getByTestId('explorer-chapter-card').first();
    await expect(firstChapter).toBeVisible();
    await firstChapter.click();

    const detail = page.getByTestId('explorer-chapter-detail');
    await expect(detail).toBeVisible();
    expect((await detail.innerText()).trim().length).toBeGreaterThan(20);
    await expect(detail.getByTestId('explorer-chapter-practice-btn')).toBeVisible();
    await expect(detail.getByTestId('explorer-method-practice-btn').first()).toBeVisible();

    await assertNoXssOrPrototypePollution(page);
    await assertNoHorizontalOverflow(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA08-03: clicking explorer-method-practice-btn launches a targeted #/session and plays at least 1 card cleanly', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.explorer, { attachNetworkGuard: false });

    await page.getByTestId('explorer-subject-maths').click();
    await page.getByTestId('explorer-chapter-card').first().click();

    const detail = page.getByTestId('explorer-chapter-detail');
    await expect(detail).toBeVisible();
    await detail.getByTestId('explorer-method-practice-btn').first().click();

    await expect(page.getByTestId('session-player')).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => window.location.hash))
      .toMatch(/^#\/session(?:[?#]|$)/);

    const step = await interactWithCurrentCard(page, { skipGuidedToTest: false });
    expect(step.phase.length).toBeGreaterThan(0);

    await assertZeroDailyScore20OnActiveOrRecap(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA08-04: scanning STEM subjects (maths/phys/tech) discovers a canonical interactive lab and exercises its controls cleanly', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.explorer, { attachNetworkGuard: false });

    const discovered = await discoverAndExerciseInteractiveLab(page, ['maths', 'phys', 'tech']);
    expect(
      discovered,
      'Expected at least one interactive-lab across STEM subjects (maths/phys/tech)',
    ).not.toBeNull();
    if (discovered !== null) {
      expect(
        CANONICAL_LAB_TYPES.has(discovered.labType),
        `Expected canonical data-lab-type from PROJECT.md §4, received "${discovered.labType}"`,
      ).toBe(true);
      expect(discovered.interactions).toBeGreaterThanOrEqual(1);
    }

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA08-05: scanning Humanities/Sciences/Languages (svt/hg/fr/en/es) discovers a canonical interactive lab working cleanly offline', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.explorer, { attachNetworkGuard: false });

    const discovered = await discoverAndExerciseInteractiveLab(page, [
      'svt',
      'hg',
      'fr',
      'en',
      'es',
    ]);
    expect(
      discovered,
      'Expected at least one interactive-lab across svt/hg/fr/en/es',
    ).not.toBeNull();
    if (discovered !== null) {
      expect(
        CANONICAL_LAB_TYPES.has(discovered.labType),
        `Expected canonical data-lab-type from PROJECT.md §4, received "${discovered.labType}"`,
      ).toBe(true);
      expect(discovered.interactions).toBeGreaterThanOrEqual(1);
    }

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA08-06: Explorer hub shortcuts navigate cleanly to #/langues and #/controle-blanc with zero overflow', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.explorer, { attachNetworkGuard: false });

    const openLanguesBtn = page.getByTestId('explorer-open-langues');
    await expect(openLanguesBtn).toBeVisible();
    await openLanguesBtn.click();
    await expect(page.getByTestId('langues-view')).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => window.location.hash))
      .toMatch(/^#\/langues(?:[?#]|$)/);
    await assertNoHorizontalOverflow(page);

    await navigateViaUi(page, 'explorer');
    const openControleBtn = page.getByTestId('explorer-open-controle-blanc');
    await expect(openControleBtn).toBeVisible();
    await openControleBtn.click();
    await expect(page.getByTestId('controle-blanc-view')).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => window.location.hash))
      .toMatch(/^#\/controle-blanc(?:[?#]|$)/);
    await assertNoHorizontalOverflow(page);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });
});

test.describe('Tier 1 — FA09: Language Ateliers (FR/EN/ES) & Audio/IPA Fallback', () => {
  test('T1-FA09-01: opening #/langues via explorer-open-langues displays per-language filtered workshop tabs across EN/ES/FR with zero overflow', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.explorer, { attachNetworkGuard: false });
    await page.getByTestId('explorer-open-langues').click();

    const view = page.getByTestId('langues-view');
    await expect(view).toBeVisible();

    // Default EN: 5 visible tabs, conjugation hidden
    for (const tabId of [
      'lang-tab-verbs',
      'lang-tab-grammar',
      'lang-tab-vocab',
      'lang-tab-audio',
      'lang-tab-writing',
    ] as const) {
      await expect(page.getByTestId(tabId)).toBeVisible();
    }
    await expect(page.getByTestId('lang-tab-conjugation')).toHaveCount(0);
    await assertNoHorizontalOverflow(page);

    // ES: 5 visible tabs, verbs hidden
    await view.getByRole('button', { name: /espagnol/i }).first().click();
    for (const tabId of [
      'lang-tab-grammar',
      'lang-tab-conjugation',
      'lang-tab-vocab',
      'lang-tab-audio',
      'lang-tab-writing',
    ] as const) {
      await expect(page.getByTestId(tabId)).toBeVisible();
    }
    await expect(page.getByTestId('lang-tab-verbs')).toHaveCount(0);
    await assertNoHorizontalOverflow(page);

    // FR: 4 visible tabs, verbs & audio hidden
    await view.getByRole('button', { name: /fran[çc]ais/i }).first().click();
    for (const tabId of [
      'lang-tab-grammar',
      'lang-tab-conjugation',
      'lang-tab-vocab',
      'lang-tab-writing',
    ] as const) {
      await expect(page.getByTestId(tabId)).toBeVisible();
    }
    await expect(page.getByTestId('lang-tab-verbs')).toHaveCount(0);
    await expect(page.getByTestId('lang-tab-audio')).toHaveCount(0);

    await assertNoHorizontalOverflow(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA09-02: irregular verbs (lang-tab-verbs) and grammar (lang-tab-grammar) tabs render substantive interactive drills', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.langues, { attachNetworkGuard: false });
    const view = page.getByTestId('langues-view');

    await page.getByTestId('lang-tab-verbs').click();
    let verbsText = '';
    await expect
      .poll(async () => {
        verbsText = await readLanguagePanelText(view);
        return verbsText.length;
      })
      .toBeGreaterThan(10);
    const verbInteractions = await interactWithControlsInContainer(
      view,
      '[data-testid^="lang-tab-"]',
    );
    expect(verbInteractions).toBeGreaterThanOrEqual(1);
    const verbsAfterText = await readLanguagePanelText(view);
    await assertNoHorizontalOverflow(page);

    await page.getByTestId('lang-tab-grammar').click();
    let grammarText = '';
    await expect
      .poll(async () => {
        grammarText = await readLanguagePanelText(view);
        return (
          grammarText.length > 10 &&
          grammarText !== verbsText &&
          grammarText !== verbsAfterText
        );
      })
      .toBe(true);
    expect(grammarText).not.toBe(verbsText);
    expect(grammarText).not.toBe(verbsAfterText);
    const grammarInteractions = await interactWithControlsInContainer(
      view,
      '[data-testid^="lang-tab-"]',
    );
    expect(grammarInteractions).toBeGreaterThanOrEqual(1);
    await assertNoHorizontalOverflow(page);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA09-03: conjugation (lang-tab-conjugation) and vocabulary (lang-tab-vocab) tabs render substantive FR/ES/EN interactive drills', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.langues, { attachNetworkGuard: false });
    const view = page.getByTestId('langues-view');

    // F09: Conjugation tab is available in FR and ES (hidden on default EN)
    await view.getByRole('button', { name: /fran[çc]ais/i }).first().click();
    await page.getByTestId('lang-tab-conjugation').click();
    let conjText = '';
    await expect
      .poll(async () => {
        conjText = await readLanguagePanelText(view);
        return conjText.length;
      })
      .toBeGreaterThan(10);
    const conjInteractions = await interactWithControlsInContainer(
      view,
      '[data-testid^="lang-tab-"]',
    );
    expect(conjInteractions).toBeGreaterThanOrEqual(1);
    const conjAfterText = await readLanguagePanelText(view);
    await assertNoHorizontalOverflow(page);

    await view.getByRole('button', { name: /anglais/i }).first().click();
    await page.getByTestId('lang-tab-vocab').click();
    let vocabText = '';
    await expect
      .poll(async () => {
        vocabText = await readLanguagePanelText(view);
        return (
          vocabText.length > 10 &&
          vocabText !== conjText &&
          vocabText !== conjAfterText
        );
      })
      .toBe(true);
    expect(vocabText).not.toBe(conjText);
    expect(vocabText).not.toBe(conjAfterText);
    const vocabInteractions = await interactWithControlsInContainer(
      view,
      '[data-testid^="lang-tab-"]',
    );
    expect(vocabInteractions).toBeGreaterThanOrEqual(1);
    await assertNoHorizontalOverflow(page);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA09-04: audio workshop (lang-tab-audio) renders audio-play-btn with visible non-empty transcript and IPA even with Web Speech disabled', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await disableWebSpeech(page);
    await openApp(page, ROUTES.langues, { attachNetworkGuard: false });

    await page.getByTestId('lang-tab-audio').click();

    const playBtn = page.getByTestId('audio-play-btn').first();
    const transcript = page.getByTestId('audio-transcript').first();
    const ipa = page.getByTestId('audio-ipa').first();

    await expect(playBtn).toBeVisible();
    await expect(transcript).toBeVisible();
    await expect(ipa).toBeVisible();

    expect((await transcript.innerText()).trim().length).toBeGreaterThan(3);
    expect((await ipa.innerText()).trim().length).toBeGreaterThan(2);

    if (await playBtn.isEnabled()) {
      await playBtn.click();
    }

    await expect(transcript).toBeVisible();
    await expect(ipa).toBeVisible();
    await assertNoHorizontalOverflow(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA09-05: writing workshop (lang-tab-writing) renders writing prompt and editable composition controls cleanly', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.langues, { attachNetworkGuard: false });

    await page.getByTestId('lang-tab-writing').click();
    const view = page.getByTestId('langues-view');
    await expect
      .poll(async () => (await readLanguagePanelText(view)).length)
      .toBeGreaterThan(10);

    await expect(
      view.locator('textarea:visible, input[type="text"]:visible, input:not([type]):visible').first(),
    ).toBeVisible();
    const textareas = view.locator('textarea:visible');
    const editable =
      (await textareas.count()) > 0
        ? textareas.first()
        : view.locator('input[type="text"]:visible, input:not([type]):visible').first();
    await expect(editable).toBeVisible();
    await expect(editable).toBeEditable();

    const sampleEssay =
      'Last weekend I visited my grandparents and we cooked a traditional meal together.';
    await editable.fill(sampleEssay);
    await expect(editable).toHaveValue(sampleEssay);

    await assertNoHorizontalOverflow(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });
});

test.describe('Tier 1 — FA10: Voluntary Contrôle Blanc Mode (/20 Opt-In)', () => {
  test('T1-FA10-01: opening #/controle-blanc via explorer-open-controle-blanc displays real 4e DST/IE cards with unique data-dst-id', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.explorer, { attachNetworkGuard: false });
    await page.getByTestId('explorer-open-controle-blanc').click();

    const view = page.getByTestId('controle-blanc-view');
    await expect(view).toBeVisible();

    const cards = view.getByTestId('controle-blanc-card');
    await expect(cards.first()).toBeVisible();
    const count = await cards.count();
    expect(count).toBeGreaterThanOrEqual(1);

    const ids = new Set<string>();
    const inspectCount = Math.min(count, 10);
    for (let i = 0; i < inspectCount; i += 1) {
      const id = (await cards.nth(i).getAttribute('data-dst-id'))?.trim() ?? '';
      expect(id.length).toBeGreaterThan(0);
      ids.add(id);
    }
    expect(ids.size).toBe(inspectCount);

    await assertNoHorizontalOverflow(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA10-02: clicking controle-blanc-start-btn launches an active DST/IE session with questions and submit button', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.controleBlanc, { attachNetworkGuard: false });

    const startedDstId = await startControleBlancCard(page, 0);
    expect(startedDstId.length).toBeGreaterThan(0);

    await assertActiveControleBlancWorkspace(page);

    await assertNoHorizontalOverflow(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA10-03: answering Contrôle blanc prompts and clicking controle-blanc-submit-btn reveals an explicit /20 score', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.controleBlanc, { attachNetworkGuard: false });

    await startControleBlancCard(page, 0);
    const scoreText = await completeAndSubmitControleBlanc(page);

    expect(
      scoreText,
      `Expected explicit /20 score inside controle-blanc-score20, got "${scoreText}"`,
    ).toMatch(/\d+(?:[.,]\d+)?\s*\/\s*20/);

    await assertNoHorizontalOverflow(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA10-04: multiple distinct 4e DST/IE exams are selectable in #/controle-blanc and can be launched cleanly', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.controleBlanc, { attachNetworkGuard: false });

    const cards = page.getByTestId('controle-blanc-card');
    await expect(cards.first()).toBeVisible();
    const count = await cards.count();
    expect(count, 'Expected >= 2 real 4e DST/IE exams in controle-blanc-view').toBeGreaterThanOrEqual(
      2,
    );

    const firstId = await startControleBlancCard(page, 0);
    await assertActiveControleBlancWorkspace(page);

    await navigateByHash(page, ROUTES.explorer);
    await navigateByHash(page, ROUTES.controleBlanc);
    await expect(page.getByTestId('controle-blanc-card').nth(1)).toBeVisible();

    const secondId = await startControleBlancCard(page, 1);
    expect(secondId).not.toBe(firstId);
    await assertActiveControleBlancWorkspace(page);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA10-05: after receiving a /20 score in Contrôle blanc, daily views (#/ and #/progress) remain strictly free of /20', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.controleBlanc, { attachNetworkGuard: false });

    await startControleBlancCard(page, 0);
    const scoreText = await completeAndSubmitControleBlanc(page);
    expect(scoreText).toMatch(/\d+(?:[.,]\d+)?\s*\/\s*20/);

    await navigateByHash(page, ROUTES.home);
    await expect(page.getByTestId('home-launch-btn')).toBeVisible();
    await assertZeroDailyScore20(page);

    await navigateViaUi(page, 'progress');
    await expect(page.getByTestId('progress-view')).toBeVisible();
    await assertZeroDailyScore20(page, 'progress-view');

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });
});
