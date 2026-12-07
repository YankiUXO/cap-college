import { test, expect } from '@playwright/test';
import type { Dialog, Locator, Page } from '@playwright/test';
import {
  ROUTES,
  assertNoHorizontalOverflow,
  assertZeroDailyScore20,
  navigateByHash,
  navigateViaUi,
  openApp,
  readNumericStat,
  resetBrowserData,
  setNotebookToggle,
} from './helpers/app';
import type { SubjectId } from './helpers/app';
import {
  assertNoGoogleFontsOrExternalAssets,
  attachRuntimeErrorGuard,
  attachZeroExternalNetworkGuard,
  isLocalOrInternalUrl,
} from './helpers/network';
import type { ZeroExternalNetworkGuard } from './helpers/network';
import {
  GUIDED_PHASES,
  classifyFeedbackText,
  completeFullSession,
  getCurrentCardPhase,
  getCurrentCardSubject,
  interactWithCurrentCard,
  triggerOverconfidentMistakes,
} from './helpers/session-driver';
import type { CardPhase, ConfidenceLevel } from './helpers/session-driver';
import { assertNoXssOrPrototypePollution } from './helpers/sync-parent';

const POSITIVE_MASTERY_FEEDBACK_REGEX =
  /^\s*(?:[✓✅🎉👏]\uFE0F?\s*)?(?:bravo|oui|exact(?:ement)?|parfait|bien\s+jou[ée]e?|bonne\s+r[ée]ponse|correct(?:e)?|c['’]est\s+(?:exact|juste|correct|bon|vrai|bien)|r[ée]ussi(?:e)?|tr[èe]s\s+bien|super|excellent(?:e)?)(?![\p{L}\p{N}_])/iu;

const BASELINE_NO_ILLUSION_REGEX =
  /^(?:[-—–])?$|aucun(?:e)?|pas\s+d['’]?(?:illusion|alerte|surconfiance|erreur)|rien\s+[àa]\s+signaler|z[ée]ro|bien\s+calibr[ée]|\b0\s+(?:illusion|alerte)/iu;

const EMPTY_ILLUSIONS_PLACEHOLDER_REGEX =
  /aucun(?:e)?\s+(?:illusion|alerte|surconfiance)|pas\s+d['’]?(?:illusion|surconfiance)|rien\s+[àa]\s+signaler|z[ée]ro\s+illusion/iu;

interface ProgressStep {
  current: number;
  total: number;
}

type ConfidenceVisualSnapshot = Record<ConfidenceLevel, string>;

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

async function resolveEditableInput(container: Locator): Promise<Locator> {
  const tagName = await container.evaluate((el) => el.tagName.toUpperCase());
  if (tagName === 'INPUT' || tagName === 'TEXTAREA') {
    return container;
  }
  return container.locator('input, textarea').first();
}

async function readNonChromeMainText(page: Page): Promise<string> {
  const appShell = page.getByTestId('app-shell');
  await expect(appShell).toBeVisible();

  return appShell.evaluate((shellEl: Element): string => {
    const isVisibleEl = (el: Element): boolean => {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') {
        return false;
      }
      if (style.display !== 'contents' && el.getClientRects().length === 0) {
        return false;
      }
      return true;
    };

    const mainEl = shellEl.querySelector('main, [role="main"]');
    if (mainEl !== null && isVisibleEl(mainEl)) {
      return (mainEl instanceof HTMLElement ? mainEl.innerText : (mainEl.textContent ?? ''))
        .replace(/\s+/g, ' ')
        .trim();
    }

    const chromeSelector =
      'nav, header, footer, [role="navigation"], [role="banner"], [data-testid="mobile-bottom-nav"], [data-testid^="nav-"]';
    const parts: string[] = [];
    const walker = document.createTreeWalker(shellEl, NodeFilter.SHOW_TEXT);
    let node: Node | null = walker.nextNode();
    while (node !== null) {
      const parent = node.parentElement;
      if (parent !== null) {
        const tag = parent.tagName.toUpperCase();
        const ignoredTag =
          tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEMPLATE';
        if (!ignoredTag && parent.closest(chromeSelector) === null && isVisibleEl(parent)) {
          const chunk = (node.nodeValue ?? '').trim();
          if (chunk.length > 0) {
            parts.push(chunk);
          }
        }
      }
      node = walker.nextNode();
    }
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  });
}

function assertStrictLocalCspPolicy(policy: string): void {
  expect(
    /['"]?unsafe-eval['"]?/i.test(policy),
    `CSP MUST NOT allow unsafe-eval: ${policy}`,
  ).toBe(false);

  expect(
    /fonts\.googleapis|fonts\.gstatic|cdn\.|unpkg\.com|jsdelivr\.net|cdnjs\.cloudflare\.com/i.test(
      policy,
    ),
    `CSP MUST NOT reference Google Fonts or external CDN hosts: ${policy}`,
  ).toBe(false);

  // Extract all explicit URL tokens and allow ONLY local/loopback origins (e.g., local Ollama http://localhost:*)
  const urlTokenRegex = /(?:https?|wss?):\/\/[^\s;'"]+/gi;
  let urlMatch: RegExpExecArray | null = urlTokenRegex.exec(policy);
  while (urlMatch !== null) {
    const rawUrl = urlMatch[0];
    if (rawUrl !== undefined) {
      const normalizedForUrlCheck = rawUrl
        .replace(/^ws/i, 'http')
        .replace(/:\*(?=\/|$)/, '');
      expect(
        isLocalOrInternalUrl(normalizedForUrlCheck),
        `CSP MUST NOT contain non-local URL token "${rawUrl}": ${policy}`,
      ).toBe(true);
    }
    urlMatch = urlTokenRegex.exec(policy);
  }

  // Strictly forbid wildcards (*), bare http:/https:, wildcard domains (*.), or scheme-less external hosts
  // in default-src, script-src, style-src, and font-src.
  const strictDirectives = new Set<string>([
    'default-src',
    'script-src',
    'style-src',
    'font-src',
  ]);
  const directives = policy
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  for (const directive of directives) {
    const tokens = directive.split(/\s+/).filter((token) => token.length > 0);
    const name = (tokens[0] ?? '').toLowerCase();
    if (!strictDirectives.has(name)) {
      continue;
    }

    for (const source of tokens.slice(1)) {
      const lower = source.toLowerCase();
      expect(
        lower === '*' || lower === 'http:' || lower === 'https:' || lower.startsWith('*.'),
        `CSP directive "${name}" MUST NOT allow wildcard or bare HTTP(S) scheme "${source}": ${policy}`,
      ).toBe(false);

      // Catch scheme-less external hostnames (e.g., "example.com" or "fonts.googleapis.com:443")
      if (
        !lower.startsWith("'") &&
        !lower.includes('://') &&
        !lower.endsWith(':') &&
        /^[a-z0-9.-]+\.[a-z]{2,}(?::(?:\d+|\*))?(?:\/.*)?$/i.test(lower)
      ) {
        const normalizedHostUrl = `https://${lower.replace(/:\*(?=\/|$)/, '')}`;
        expect(
          isLocalOrInternalUrl(normalizedHostUrl),
          `CSP directive "${name}" MUST NOT allow scheme-less external host "${source}": ${policy}`,
        ).toBe(true);
      }
    }
  }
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

async function parseProgressStep(page: Page): Promise<ProgressStep | null> {
  const indicator = page.getByTestId('session-progress-indicator');
  if (!(await indicator.isVisible())) {
    return null;
  }

  return indicator.evaluate((el: Element): ProgressStep | null => {
    const parseRatio = (source: string): ProgressStep | null => {
      const match = /(\d+)\s*(?:\/|sur)\s*(\d+)/i.exec(source);
      if (match && match[1] !== undefined && match[2] !== undefined) {
        const current = Number.parseInt(match[1], 10);
        const total = Number.parseInt(match[2], 10);
        if (
          Number.isFinite(current) &&
          Number.isFinite(total) &&
          total > 0 &&
          current >= 0 &&
          current <= total
        ) {
          return { current, total };
        }
      }
      return null;
    };

    // 1. Parse explicit visible "X / Y" or "X sur Y" text FIRST (immune to percentage aria-valuemax="100")
    const rawText = (el instanceof HTMLElement ? el.innerText : (el.textContent ?? '')).trim();
    const fromText = parseRatio(rawText);
    if (fromText !== null) {
      return fromText;
    }

    // 2. Check aria-valuetext / aria-label on indicator and descendants for an explicit ratio
    const ariaCandidates: Element[] = [
      el,
      ...Array.from(el.querySelectorAll('[aria-valuetext], [aria-label], [aria-valuenow]')),
    ];
    for (const candidate of ariaCandidates) {
      const valueText = candidate.getAttribute('aria-valuetext') ?? '';
      const fromValueText = parseRatio(valueText);
      if (fromValueText !== null) {
        return fromValueText;
      }
      const ariaLabel = candidate.getAttribute('aria-label') ?? '';
      const fromLabel = parseRatio(ariaLabel);
      if (fromLabel !== null) {
        return fromLabel;
      }
    }

    // 3. Fall back to numeric aria-valuenow / aria-valuemax ONLY when total < 100 (not percentage bars)
    for (const candidate of ariaCandidates) {
      const nowRaw = candidate.getAttribute('aria-valuenow');
      const maxRaw = candidate.getAttribute('aria-valuemax');
      if (nowRaw !== null && maxRaw !== null) {
        const current = Number.parseInt(nowRaw, 10);
        const total = Number.parseInt(maxRaw, 10);
        if (
          Number.isFinite(current) &&
          Number.isFinite(total) &&
          total > 0 &&
          total < 100 &&
          current >= 0 &&
          current <= total
        ) {
          return { current, total };
        }
      }
    }

    return null;
  });
}

async function readOptionalCardPhase(page: Page): Promise<CardPhase | null> {
  const badge = page.getByTestId('card-phase-badge');
  if (await badge.isVisible()) {
    const raw = await badge.getAttribute('data-phase');
    if (
      raw === 'amorce' ||
      raw === 'worked_example' ||
      raw === 'fading' ||
      raw === 'autonomy' ||
      raw === 'paper_pencil' ||
      raw === 'flashcard_recall'
    ) {
      return raw;
    }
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
  return null;
}

async function clickConfidenceIfVisibleAndEnabled(
  page: Page,
  level: ConfidenceLevel,
): Promise<boolean> {
  if (!(await page.getByTestId('card-confidence-group').isVisible())) {
    return false;
  }
  const btn = page.getByTestId(`confidence-${level}`);
  if ((await btn.isVisible()) && (await btn.isEnabled())) {
    await btn.click();
    return true;
  }
  return false;
}

async function openExplorerSubjectChapterList(
  page: Page,
  subjectId: SubjectId,
): Promise<Locator> {
  const subjectTab = page.getByTestId(`explorer-subject-${subjectId}`);
  const visibleCards = page.locator('[data-testid="explorer-chapter-card"]:visible');

  const currentHash = await page.evaluate(() => window.location.hash || '#/');
  const onExplorer =
    currentHash === ROUTES.explorer || currentHash.startsWith(`${ROUTES.explorer}/`);
  const detailOpen = await page.getByTestId('explorer-chapter-detail').isVisible();
  const listVisible = (await visibleCards.count()) > 0;

  if (!onExplorer) {
    await navigateByHash(page, ROUTES.explorer);
  } else if (detailOpen && !listVisible) {
    const backBtn = page
      .getByTestId('explorer-view')
      .locator('button:visible')
      .filter({ hasText: /^\s*(?:←\s*)?(?:retour|chapitres|fermer)\s*$/i })
      .first();
    if ((await backBtn.count()) > 0 && (await backBtn.isVisible())) {
      await backBtn.click();
      await settleFrames(page, 3);
    }
    if ((await visibleCards.count()) === 0 || !(await subjectTab.isVisible())) {
      // Avoid same-hash #/explorer no-op deadlock by bouncing cleanly through #/ -> #/explorer
      await navigateByHash(page, ROUTES.home);
      await navigateByHash(page, ROUTES.explorer);
    }
  } else if (!(await subjectTab.isVisible())) {
    await navigateByHash(page, ROUTES.home);
    await navigateByHash(page, ROUTES.explorer);
  }

  await subjectTab.scrollIntoViewIfNeeded();
  await expect(subjectTab).toBeVisible();
  await subjectTab.click();
  await expect(visibleCards.first()).toBeVisible();
  return visibleCards;
}

async function findVisibleTextOrNumericInput(
  page: Page,
  requireNonNumberType: boolean,
): Promise<Locator | null> {
  if (!(await page.getByTestId('card-submit-btn').isVisible())) {
    return null;
  }

  const canonicalInput = page.getByTestId('card-text-input');
  if ((await canonicalInput.count()) > 0 && (await canonicalInput.first().isVisible())) {
    const resolved = await resolveEditableInput(canonicalInput.first());
    if ((await resolved.count()) > 0 && (await resolved.isVisible()) && (await resolved.isEnabled())) {
      const inputType = ((await resolved.getAttribute('type')) ?? '').toLowerCase();
      if (!requireNonNumberType || inputType !== 'number') {
        return resolved;
      }
    }
  }

  const inputArea = page.getByTestId('card-input-area');
  if (!(await inputArea.isVisible())) {
    return null;
  }

  const candidates = inputArea.locator(
    'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="button"]):not([type="submit"]):visible:enabled, textarea:visible:enabled',
  );
  const candidateCount = await candidates.count();
  for (let i = 0; i < candidateCount; i += 1) {
    const field = candidates.nth(i);
    const inputType = ((await field.getAttribute('type')) ?? '').toLowerCase();
    if (!requireNonNumberType || inputType !== 'number') {
      return field;
    }
  }

  return null;
}

async function scanActiveSessionForTextOrNumericCard(
  page: Page,
  requireNonNumberType: boolean,
  maxSteps: number,
  allowSkipGuided: boolean,
): Promise<Locator | null> {
  const recap = page.getByTestId('session-recap');
  for (let step = 0; step < maxSteps; step += 1) {
    if (await recap.isVisible()) {
      break;
    }

    const directHit = await findVisibleTextOrNumericInput(page, requireNonNumberType);
    if (directHit !== null) {
      return directHit;
    }

    if (allowSkipGuided) {
      const skipBtn = page.getByTestId('card-skip-to-test-btn');
      if ((await skipBtn.isVisible()) && (await skipBtn.isEnabled())) {
        const previousPhase = await readOptionalCardPhase(page);
        await skipBtn.click();
        await expect
          .poll(async () => {
            if (await recap.isVisible()) {
              return true;
            }
            const nextPhase = await readOptionalCardPhase(page);
            return nextPhase !== null && nextPhase !== previousPhase;
          })
          .toBe(true);
        if (await recap.isVisible()) {
          break;
        }
        const afterSkipHit = await findVisibleTextOrNumericInput(page, requireNonNumberType);
        if (afterSkipHit !== null) {
          return afterSkipHit;
        }
      }
    }

    await interactWithCurrentCard(page, { skipGuidedToTest: false });
  }
  return null;
}

async function reachTextOrNumericCard(
  page: Page,
  options: { requireNonNumberType: boolean; startFromCurrentSession?: boolean },
): Promise<Locator> {
  if (!options.startFromCurrentSession) {
    await navigateByHash(page, ROUTES.home);
    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();
  }

  let found = await scanActiveSessionForTextOrNumericCard(
    page,
    options.requireNonNumberType,
    25,
    false,
  );
  if (found !== null) {
    return found;
  }

  const round2Btn = page.getByTestId('session-round2-btn');
  if (await round2Btn.isVisible()) {
    await round2Btn.click();
    await expect(page.getByTestId('session-recap')).toBeHidden();
    found = await scanActiveSessionForTextOrNumericCard(
      page,
      options.requireNonNumberType,
      15,
      false,
    );
    if (found !== null) {
      return found;
    }
  }

  const searchSubjects: readonly SubjectId[] = options.requireNonNumberType
    ? ['en', 'fr', 'es', 'maths', 'phys']
    : ['maths', 'en', 'fr', 'phys', 'es'];

  for (const subjectId of searchSubjects) {
    const visibleCards = await openExplorerSubjectChapterList(page, subjectId);
    const chapterLimit = Math.min(await visibleCards.count(), 5);

    for (let chapterIndex = 0; chapterIndex < chapterLimit; chapterIndex += 1) {
      const subjectTab = page.getByTestId(`explorer-subject-${subjectId}`);
      if (
        !(await subjectTab.isVisible()) ||
        (await visibleCards.count()) <= chapterIndex ||
        !(await visibleCards.nth(chapterIndex).isVisible())
      ) {
        await openExplorerSubjectChapterList(page, subjectId);
      }

      const chapterCard = visibleCards.nth(chapterIndex);
      await chapterCard.scrollIntoViewIfNeeded();
      await chapterCard.click();
      await expect(page.getByTestId('explorer-chapter-detail')).toBeVisible();

      const practiceBtn = page.getByTestId('explorer-method-practice-btn').first();
      if ((await practiceBtn.count()) > 0 && (await practiceBtn.isVisible())) {
        await practiceBtn.click();
        await expect(page.getByTestId('session-player')).toBeVisible();
        found = await scanActiveSessionForTextOrNumericCard(
          page,
          options.requireNonNumberType,
          10,
          true,
        );
        if (found !== null) {
          return found;
        }
      }
    }
  }

  expect(
    found,
    `Must deterministically reach a ${options.requireNonNumberType ? 'non-number text' : 'text/numeric'} card`,
  ).not.toBeNull();
  throw new Error(
    `Unreachable: failed to find a ${options.requireNonNumberType ? 'non-number text' : 'text/numeric'} card`,
  );
}

async function readCurrentCardText(page: Page): Promise<string> {
  const prompt = page.getByTestId('card-question-prompt');
  if (await prompt.isVisible()) {
    const text = (await prompt.innerText()).trim();
    if (text.length > 0) {
      return text;
    }
  }
  const card = page.getByTestId('session-card');
  if (await card.isVisible()) {
    return (await card.innerText()).trim();
  }
  return '';
}

async function isCurrentPhaseAutonomy(page: Page): Promise<boolean> {
  return (await readOptionalCardPhase(page)) === 'autonomy';
}

async function reachAutonomyCard(page: Page): Promise<void> {
  // Toggle "Sans cahier" first so skip-to-test targets interactive autonomy rather than paper_pencil
  await setNotebookToggle(page, false);
  await page.getByTestId('home-launch-btn').click();
  await expect(page.getByTestId('session-player')).toBeVisible();

  const scanForAutonomy = async (maxSteps: number): Promise<boolean> => {
    const recap = page.getByTestId('session-recap');
    for (let step = 0; step < maxSteps; step += 1) {
      if (await recap.isVisible()) {
        return false;
      }
      if (await isCurrentPhaseAutonomy(page)) {
        return true;
      }

      const skipBtn = page.getByTestId('card-skip-to-test-btn');
      if ((await skipBtn.isVisible()) && (await skipBtn.isEnabled())) {
        const previousPhase = await readOptionalCardPhase(page);
        await skipBtn.click();
        await expect
          .poll(async () => {
            if (await recap.isVisible()) {
              return true;
            }
            const nextPhase = await readOptionalCardPhase(page);
            return (
              nextPhase !== null &&
              (nextPhase === 'autonomy' || nextPhase !== previousPhase)
            );
          })
          .toBe(true);
        if (await isCurrentPhaseAutonomy(page)) {
          return true;
        }
        continue;
      }

      await interactWithCurrentCard(page, { skipGuidedToTest: false });
    }
    return false;
  };

  let reached = await scanForAutonomy(25);
  if (!reached) {
    const round2Btn = page.getByTestId('session-round2-btn');
    if (await round2Btn.isVisible()) {
      await round2Btn.click();
      await expect(page.getByTestId('session-recap')).toBeHidden();
      reached = await scanForAutonomy(15);
    }
  }

  if (!reached) {
    const visibleCards = await openExplorerSubjectChapterList(page, 'maths');
    const chapterLimit = Math.min(await visibleCards.count(), 3);
    for (let i = 0; i < chapterLimit && !reached; i += 1) {
      if ((await visibleCards.count()) <= i || !(await visibleCards.nth(i).isVisible())) {
        await openExplorerSubjectChapterList(page, 'maths');
      }
      await visibleCards.nth(i).click();
      await expect(page.getByTestId('explorer-chapter-detail')).toBeVisible();
      const practiceBtn = page.getByTestId('explorer-method-practice-btn').first();
      if ((await practiceBtn.count()) > 0 && (await practiceBtn.isVisible())) {
        await practiceBtn.click();
        await expect(page.getByTestId('session-player')).toBeVisible();
        reached = await scanForAutonomy(12);
      }
    }
  }

  expect(reached, 'Must deterministically reach an autonomy phase card').toBe(true);
}

async function fillOneAnswerWithoutConfidence(page: Page): Promise<boolean> {
  const inputArea = page.getByTestId('card-input-area');
  if (!(await inputArea.isVisible())) {
    return false;
  }

  // 1. Options (qcm, tf, multi)
  const options = inputArea.locator('[data-testid^="card-option-"]:visible');
  if ((await options.count()) > 0) {
    await options.first().click();
    return true;
  }

  let filledAny = false;

  // 2. Dropdown selects (match / cloze with select)
  const selects = inputArea.locator('select:visible:enabled');
  const selectCount = await selects.count();
  for (let i = 0; i < selectCount; i += 1) {
    const sel = selects.nth(i);
    const val = await sel.evaluate((el: Element): string | null => {
      if (!(el instanceof HTMLSelectElement)) {
        return null;
      }
      const valid = Array.from(el.options).find(
        (opt) => !opt.disabled && opt.value.trim().length > 0,
      );
      return valid ? valid.value : (el.options[0]?.value ?? null);
    });
    if (val !== null) {
      await sel.selectOption(val);
      filledAny = true;
    }
  }

  // 3. Text / numeric / cloze / essay inputs (full sentence for <textarea>, all sibling inputs filled)
  const fields = inputArea.locator(
    'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="button"]):not([type="submit"]):visible:enabled, textarea:visible:enabled',
  );
  const fieldCount = await fields.count();
  for (let i = 0; i < fieldCount; i += 1) {
    const field = fields.nth(i);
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

    if (fieldMeta.tag === 'TEXTAREA') {
      await field.fill(
        "Dans cet exercice, on formule d'abord la méthode puis on rédige un exemple précis et justifié.",
      );
    } else if (fieldMeta.isNumeric) {
      await field.fill('42');
    } else {
      await field.fill('42');
    }
    filledAny = true;
  }

  if (filledAny) {
    return true;
  }

  // 4. Button-based order / match inputs: bounded loop clicking all unpressed pool items
  // (interleaving Left/Right groups if 2 equal-size sibling button containers exist for match cards)
  const extraButtons = inputArea.locator(
    'button:visible:enabled:not([data-testid="card-submit-btn"]):not([data-testid="card-next-btn"]):not([data-testid="card-skip-to-test-btn"]):not([data-testid^="confidence-"])',
  );
  const readButtonMetas = async (): Promise<
    Array<{
      index: number;
      label: string;
      ariaPressed: string | null;
      ariaSelected: string | null;
      groupKey: number;
    }>
  > =>
    extraButtons.evaluateAll((els) => {
      const parentIds = new Map<Element | null, number>();
      let nextGroupId = 0;
      return els.map((el, index) => {
        const parent = el.parentElement;
        let groupKey = parentIds.get(parent);
        if (groupKey === undefined) {
          groupKey = nextGroupId;
          nextGroupId += 1;
          parentIds.set(parent, groupKey);
        }
        const text = (el instanceof HTMLElement ? el.innerText : (el.textContent ?? ''))
          .replace(/\s+/g, ' ')
          .trim();
        const label = text.length > 0 ? text : (el.getAttribute('aria-label') ?? '').trim();
        return {
          index,
          label,
          ariaPressed: el.getAttribute('aria-pressed'),
          ariaSelected: el.getAttribute('aria-selected'),
          groupKey,
        };
      });
    });

  const initialMetas = await readButtonMetas();
  const initialUnpressed = initialMetas.filter(
    (meta) => meta.ariaPressed !== 'true' && meta.ariaSelected !== 'true',
  );
  if (initialUnpressed.length === 0) {
    return false;
  }

  const groups = new Map<number, typeof initialUnpressed>();
  for (const meta of initialUnpressed) {
    const existing = groups.get(meta.groupKey);
    if (existing !== undefined) {
      existing.push(meta);
    } else {
      groups.set(meta.groupKey, [meta]);
    }
  }

  const orderedTargetLabels: string[] = [];
  const groupLists = Array.from(groups.values());
  const firstGroup = groupLists[0];
  const secondGroup = groupLists[1];
  if (
    groupLists.length === 2 &&
    firstGroup !== undefined &&
    secondGroup !== undefined &&
    firstGroup.length >= 2 &&
    firstGroup.length === secondGroup.length
  ) {
    // Interleave pairs for 2-column match widgets
    for (let i = 0; i < firstGroup.length; i += 1) {
      const leftItem = firstGroup[i];
      const rightItem = secondGroup[i];
      if (leftItem !== undefined) {
        orderedTargetLabels.push(leftItem.label);
      }
      if (rightItem !== undefined) {
        orderedTargetLabels.push(rightItem.label);
      }
    }
  } else {
    for (const item of initialUnpressed) {
      orderedTargetLabels.push(item.label);
    }
  }

  const maxClicks = Math.min(orderedTargetLabels.length, 12);
  let clickedCount = 0;
  for (let step = 0; step < maxClicks; step += 1) {
    const targetLabel = orderedTargetLabels[step];
    if (targetLabel === undefined) {
      break;
    }
    const currentMetas = step === 0 ? initialMetas : await readButtonMetas();
    const candidate = currentMetas.find(
      (meta) =>
        meta.label === targetLabel &&
        meta.ariaPressed !== 'true' &&
        meta.ariaSelected !== 'true',
    );
    if (candidate === undefined) {
      continue;
    }
    await extraButtons.nth(candidate.index).click();
    clickedCount += 1;

    if (
      (await page.getByTestId('card-feedback').isVisible()) ||
      (await page.getByTestId('session-recap').isVisible())
    ) {
      break;
    }
  }

  return clickedCount > 0;
}

async function captureConfidenceVisualBaseline(
  page: Page,
): Promise<ConfidenceVisualSnapshot> {
  return page.evaluate((): ConfidenceVisualSnapshot => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const levels: readonly ConfidenceLevel[] = ['sure', 'hesitant', 'guess'];
    const snapshot: ConfidenceVisualSnapshot = { sure: '', hesitant: '', guess: '' };
    for (const level of levels) {
      const el = document.querySelector(`[data-testid="confidence-${level}"]`);
      if (el === null) {
        continue;
      }
      const style = window.getComputedStyle(el);
      const cls = (el.getAttribute('class') ?? '').trim();
      snapshot[level] = [
        cls,
        style.backgroundColor,
        style.borderColor,
        style.color,
        style.boxShadow,
        style.opacity,
        style.fontWeight,
        style.transform,
      ].join('|');
    }
    return snapshot;
  });
}

async function readConfidenceActiveMap(
  page: Page,
  baseline: ConfidenceVisualSnapshot,
): Promise<Record<ConfidenceLevel, boolean>> {
  return page.evaluate((base: ConfidenceVisualSnapshot): Record<ConfidenceLevel, boolean> => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    const levels: readonly ConfidenceLevel[] = ['sure', 'hesitant', 'guess'];
    const elements = new Map<ConfidenceLevel, Element | null>();
    for (const level of levels) {
      elements.set(level, document.querySelector(`[data-testid="confidence-${level}"]`));
    }

    const semanticStates: Record<ConfidenceLevel, boolean> = {
      sure: false,
      hesitant: false,
      guess: false,
    };
    let hasExplicitSemantic = false;

    for (const level of levels) {
      const el = elements.get(level) ?? null;
      if (el === null) {
        continue;
      }
      const ariaPressed = el.getAttribute('aria-pressed');
      const ariaChecked = el.getAttribute('aria-checked');
      const ariaSelected = el.getAttribute('aria-selected');
      const ariaCurrent = el.getAttribute('aria-current');
      const dataSelected = el.getAttribute('data-selected');
      const dataActive = el.getAttribute('data-active');
      const dataState = (el.getAttribute('data-state') ?? '').toLowerCase();
      const nestedInput = el.querySelector<HTMLInputElement>(
        'input[type="radio"], input[type="checkbox"]',
      );
      const ownChecked =
        el instanceof HTMLInputElement && (el.type === 'radio' || el.type === 'checkbox')
          ? el.checked
          : false;

      if (
        ariaPressed === 'true' ||
        ariaChecked === 'true' ||
        ariaSelected === 'true' ||
        (ariaCurrent !== null && ariaCurrent !== 'false') ||
        dataSelected === 'true' ||
        dataActive === 'true' ||
        dataState === 'active' ||
        dataState === 'checked' ||
        dataState === 'selected' ||
        dataState === 'on' ||
        ownChecked ||
        nestedInput?.checked === true
      ) {
        semanticStates[level] = true;
        hasExplicitSemantic = true;
      }
    }

    if (hasExplicitSemantic) {
      return semanticStates;
    }

    // Visual fallback: compare each button against its OWN pre-click baseline snapshot
    // (safe even when unselected buttons are color-coded emerald/amber/rose)
    const changedLevels: ConfidenceLevel[] = [];
    const opacities: Record<ConfidenceLevel, number> = { sure: 1, hesitant: 1, guess: 1 };

    for (const level of levels) {
      const el = elements.get(level) ?? null;
      if (el === null) {
        continue;
      }
      const style = window.getComputedStyle(el);
      const cls = (el.getAttribute('class') ?? '').trim();
      const parsedOpacity = Number.parseFloat(style.opacity);
      opacities[level] = Number.isFinite(parsedOpacity) ? parsedOpacity : 1;
      const currentSig = [
        cls,
        style.backgroundColor,
        style.borderColor,
        style.color,
        style.boxShadow,
        style.opacity,
        style.fontWeight,
        style.transform,
      ].join('|');
      if (base[level].length > 0 && currentSig !== base[level]) {
        changedLevels.push(level);
      }
    }

    const fallbackStates: Record<ConfidenceLevel, boolean> = {
      sure: false,
      hesitant: false,
      guess: false,
    };

    if (changedLevels.length === 1) {
      const active = changedLevels[0];
      if (active !== undefined) {
        fallbackStates[active] = true;
      }
      return fallbackStates;
    }

    // Handle visual patterns where unselected sibling buttons dim via lower opacity
    if (changedLevels.length >= 2) {
      const maxOpacity = Math.max(opacities.sure, opacities.hesitant, opacities.guess);
      const prominentLevels = levels.filter((lvl) => opacities[lvl] >= maxOpacity - 0.05);
      if (prominentLevels.length === 1) {
        const active = prominentLevels[0];
        if (active !== undefined) {
          fallbackStates[active] = true;
        }
        return fallbackStates;
      }
    }

    for (const level of changedLevels) {
      fallbackStates[level] = true;
    }
    return fallbackStates;
  }, baseline);
}

async function tryReadDailyCapInteger(page: Page): Promise<number | null> {
  const capControl = page.getByTestId('settings-daily-cap-input');
  if (!(await capControl.isVisible())) {
    return null;
  }
  const input = await resolveEditableInput(capControl);
  if (!(await input.isVisible())) {
    return null;
  }
  const raw = (await input.inputValue()).trim();
  if (raw.length === 0) {
    return null;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) {
    return null;
  }
  return parsed;
}

async function readHydratedDailyCap(
  page: Page,
  options?: {
    predicate?: (val: number) => boolean;
    message?: string;
  },
): Promise<number> {
  const message =
    options?.message ?? 'Expected hydrated integer value in settings-daily-cap-input';
  const predicate = options?.predicate;

  await expect(page.getByTestId('settings-view')).toBeVisible();
  await expect(page.getByTestId('settings-daily-cap-input')).toBeVisible();

  let lastValue: number | null = null;
  let stableTicks = 0;
  let settledValue: number | null = null;

  await expect
    .poll(
      async () => {
        const current = await tryReadDailyCapInteger(page);
        if (current === null) {
          lastValue = null;
          stableTicks = 0;
          return false;
        }
        if (current === lastValue) {
          stableTicks += 1;
        } else {
          lastValue = current;
          stableTicks = 1;
        }
        if (stableTicks < 3) {
          return false;
        }
        if (predicate !== undefined && !predicate(current)) {
          return false;
        }
        settledValue = current;
        return true;
      },
      { intervals: [100, 150, 200, 250], message },
    )
    .toBe(true);

  expect(settledValue, message).not.toBeNull();
  if (settledValue === null) {
    throw new Error(`Unreachable: ${message}`);
  }
  return settledValue;
}

test.describe('Tier 2 — FA01: Entry, Responsive Shell, Routing & Security', () => {
  test('FA01-T2-01: unknown/invalid hash routes fall back gracefully without blank screen or pageerror', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await attachZeroExternalNetworkGuard(page);

      await page.goto('/#/route-inexistante-404', { waitUntil: 'domcontentloaded' });
      const appShell = page.getByTestId('app-shell');
      await expect(appShell).toBeVisible();

      const launchBtn = page.getByTestId('home-launch-btn');
      await expect
        .poll(
          async () => {
            if (await launchBtn.isVisible()) {
              return true;
            }
            const mainText = await readNonChromeMainText(page);
            return mainText.length > 0;
          },
          {
            message:
              'Unknown hash route #/route-inexistante-404 MUST render non-blank main content (excluding nav/header chrome)',
          },
        )
        .toBe(true);

      await navigateViaUi(page, 'session');
      await expect(
        page.locator('[data-testid="home-launch-btn"], [data-testid="session-player"]').first(),
      ).toBeVisible();

      if (!(await launchBtn.isVisible())) {
        if (await page.getByTestId('card-quit-btn').isVisible()) {
          await quitActiveSession(page);
        } else {
          await navigateByHash(page, ROUTES.home);
        }
      }
      await expect(launchBtn).toBeVisible();

      await page.evaluate(() => {
        window.location.hash = '#/inconnu/123?foo=bar';
      });
      await settleFrames(page, 4);

      await expect(appShell).toBeVisible();
      await expect
        .poll(
          async () => {
            if (await launchBtn.isVisible()) {
              return true;
            }
            const mainText = await readNonChromeMainText(page);
            return mainText.length > 0;
          },
          {
            message:
              'In-app unknown hash #/inconnu/123?foo=bar MUST render non-blank main content (excluding nav/header chrome)',
          },
        )
        .toBe(true);

      await navigateViaUi(page, 'session');
      await expect(
        page.locator('[data-testid="home-launch-btn"], [data-testid="session-player"]').first(),
      ).toBeVisible();

      if (!(await launchBtn.isVisible())) {
        if (await page.getByTestId('card-quit-btn').isVisible()) {
          await quitActiveSession(page);
        } else {
          await navigateByHash(page, ROUTES.home);
        }
      }
      await expect(launchBtn).toBeVisible();

      netGuard.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA01-T2-02: narrow mobile viewports (390x844 and 360x740) maintain zero horizontal overflow across core routes', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      const viewports: readonly { width: number; height: number }[] = [
        { width: 390, height: 844 },
        { width: 360, height: 740 },
      ];

      for (const vp of viewports) {
        await page.setViewportSize(vp);
        await navigateByHash(page, ROUTES.home);
        await settleFrames(page, 3);

        const launchBtn = page.getByTestId('home-launch-btn');
        await expect(launchBtn).toBeVisible();
        await expect(page.getByTestId('mobile-bottom-nav')).toBeVisible();

        const box = await launchBtn.boundingBox();
        expect(
          box,
          `Expected bounding box for home-launch-btn at ${vp.width}x${vp.height}`,
        ).not.toBeNull();
        if (box === null) {
          throw new Error('Unreachable: home-launch-btn boundingBox was null');
        }
        expect(box.x).toBeGreaterThanOrEqual(-1);
        expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 1);
        await assertNoHorizontalOverflow(page);

        await launchBtn.click();
        await expect(page.getByTestId('session-player')).toBeVisible();
        await expect(
          page.locator('[data-testid="session-card"], [data-testid="paper-pencil-card"]').first(),
        ).toBeVisible();
        await settleFrames(page, 3);
        await assertNoHorizontalOverflow(page);

        await quitActiveSession(page);

        for (const route of [ROUTES.explorer, ROUTES.progress, ROUTES.parent, ROUTES.settings]) {
          await navigateByHash(page, route);
          await settleFrames(page, 3);
          await assertNoHorizontalOverflow(page);
        }
      }

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA01-T2-03: rapid repeated tab and hash switching across all 8 routes produces 0 runtime errors and 0 external requests', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    const onDialog = (dialog: Dialog): void => {
      void dialog.accept();
    };
    page.on('dialog', onDialog);

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      const allRoutes = Object.values(ROUTES);
      for (let cycle = 0; cycle < 2; cycle += 1) {
        for (const route of allRoutes) {
          await page.evaluate((nextHash: string) => {
            window.location.hash = nextHash;
          }, route);
          await settleFrames(page, 2);
        }
      }

      await navigateByHash(page, ROUTES.home);
      await expect(page.getByTestId('app-shell')).toBeVisible();
      await expect(page.getByTestId('home-launch-btn')).toBeVisible();

      await page.getByTestId('home-launch-btn').click();
      await expect(page.getByTestId('session-player')).toBeVisible();

      const navSequence = [
        'explorer',
        'progress',
        'parent',
        'settings',
        'session',
        'explorer',
        'session',
      ] as const;

      for (const target of navSequence) {
        const navVisible =
          (await page.locator(`[data-testid="nav-${target}"]:visible`).count()) > 0;
        if (!navVisible && (await page.getByTestId('card-quit-btn').isVisible())) {
          await quitActiveSession(page);
        }
        await navigateViaUi(page, target);
      }

      await expect(page.getByTestId('app-shell')).toBeVisible();
      const settledMainText = await readNonChromeMainText(page);
      expect(
        settledMainText.length,
        'Settled route after rapid tab switching must render non-blank main content',
      ).toBeGreaterThan(0);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      page.off('dialog', onDialog);
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA01-T2-04: strict CSP & zero-external-asset invariant (0 Google Fonts, 0 CDN assets, 0 unsafe-eval)', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await attachZeroExternalNetworkGuard(page);

      const response = await page.goto('/#/', { waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('app-shell')).toBeVisible();
      await expect(page.getByTestId('home-launch-btn')).toBeVisible();

      const headerCsp = response?.headers()['content-security-policy'] ?? '';
      const metaCspValues = await page.evaluate((): string[] => {
        const metas = Array.from(
          document.querySelectorAll<HTMLMetaElement>(
            'meta[http-equiv="content-security-policy" i]',
          ),
        );
        return metas
          .map((meta) => (meta.getAttribute('content') ?? '').trim())
          .filter((val) => val.length > 0);
      });

      const allPolicies = [headerCsp.trim(), ...metaCspValues].filter((val) => val.length > 0);
      expect(
        allPolicies.length,
        'Expected at least one Content-Security-Policy header or <meta> tag',
      ).toBeGreaterThan(0);

      for (const policy of allPolicies) {
        assertStrictLocalCspPolicy(policy);
      }

      await assertNoGoogleFontsOrExternalAssets(page);

      for (const route of [ROUTES.explorer, ROUTES.langues, ROUTES.parent, ROUTES.settings]) {
        await navigateByHash(page, route);
        await assertNoGoogleFontsOrExternalAssets(page);
      }

      netGuard.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA01-T2-05: direct reload on deep hash routes preserves route and renders concrete controls', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      const deepRoutes: readonly {
        hash: string;
        rootTestId: string;
        childTestId: string;
      }[] = [
        {
          hash: ROUTES.explorer,
          rootTestId: 'explorer-view',
          childTestId: 'explorer-subject-maths',
        },
        {
          hash: ROUTES.progress,
          rootTestId: 'progress-view',
          childTestId: 'progress-streak-value',
        },
        {
          hash: ROUTES.settings,
          rootTestId: 'settings-view',
          childTestId: 'settings-theme-select',
        },
        {
          hash: ROUTES.langues,
          rootTestId: 'langues-view',
          childTestId: 'lang-tab-verbs',
        },
      ];

      for (const entry of deepRoutes) {
        await navigateByHash(page, entry.hash);
        await page.reload({ waitUntil: 'domcontentloaded' });

        await expect(page.getByTestId('app-shell')).toBeVisible();
        await expect(page.getByTestId(entry.rootTestId)).toBeVisible();
        await expect(page.getByTestId(entry.childTestId)).toBeVisible();

        const currentHash = await page.evaluate(() => window.location.hash);
        expect(currentHash).toBe(entry.hash);
      }

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });
});

test.describe('Tier 2 — FA02: Atomic Card Flow, Input Boundaries & V10 Regression Guards', () => {
  test('FA02-T2-01: V10 regression guard — fresh profile never gets flashcard_recall on opening card of unseen notion', async ({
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

      await expect(page.getByTestId('flashcard-flip-btn')).toBeHidden();
      const dailyOpeningPhase = await getCurrentCardPhase(page);
      expect(dailyOpeningPhase).not.toBe('flashcard_recall');
      expect(['amorce', 'worked_example']).toContain(dailyOpeningPhase);

      await quitActiveSession(page);

      // Reset cleanly so the targeted chapter launched from Explorer is also 100% unseen
      await resetBrowserData(page);
      await page.reload({ waitUntil: 'domcontentloaded' });

      const mathsChapters = await openExplorerSubjectChapterList(page, 'maths');
      await mathsChapters.first().click();
      await expect(page.getByTestId('explorer-chapter-detail')).toBeVisible();

      const practiceBtn = page.getByTestId('explorer-method-practice-btn').first();
      await expect(practiceBtn).toBeVisible();
      await practiceBtn.click();
      await expect(page.getByTestId('session-player')).toBeVisible();
      await expect(
        page.locator('[data-testid="session-card"], [data-testid="paper-pencil-card"]').first(),
      ).toBeVisible();

      await expect(page.getByTestId('flashcard-flip-btn')).toBeHidden();
      const chapterOpeningPhase = await getCurrentCardPhase(page);
      expect(chapterOpeningPhase).not.toBe('flashcard_recall');
      expect(['amorce', 'worked_example']).toContain(chapterOpeningPhase);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA02-T2-02: empty and whitespace-only answer submission on text/numeric card never grants silent false-positive mastery', async ({
    page,
  }) => {
    test.slow();
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      const assertSubmissionNotFalsePositive = async (
        field: Locator,
        mode: 'empty' | 'whitespace',
      ): Promise<void> => {
        const selectedConfidence = await clickConfidenceIfVisibleAndEnabled(page, 'hesitant');

        const promptBefore = await readCurrentCardText(page);
        const stepBefore = await parseProgressStep(page);
        expect(
          stepBefore,
          'session-progress-indicator must expose a parseable card step counter',
        ).not.toBeNull();
        if (stepBefore === null) {
          throw new Error('Unreachable: stepBefore was null');
        }

        if (mode === 'empty') {
          await field.fill('');
        } else {
          const inputType = ((await field.getAttribute('type')) ?? '').toLowerCase();
          expect(
            inputType,
            'Whitespace test MUST execute on a non-number text/textarea input',
          ).not.toBe('number');
          await field.fill('');
          await field.fill('   \t  ');
        }

        if (!selectedConfidence) {
          await clickConfidenceIfVisibleAndEnabled(page, 'hesitant');
        }

        const submitBtn = page.getByTestId('card-submit-btn');
        await expect(submitBtn).toBeVisible();

        if (await submitBtn.isEnabled()) {
          await submitBtn.click();
          await settleFrames(page, 6);

          const feedback = page.getByTestId('card-feedback');
          if (await feedback.isVisible()) {
            const dataCorrect = await feedback.getAttribute('data-correct');
            expect(
              dataCorrect,
              `Submission (${mode}) MUST NOT set data-correct="true"`,
            ).not.toBe('true');

            const feedbackText = (await feedback.innerText()).trim();
            expect(
              feedbackText.length,
              `Submission (${mode}) visible feedback must be non-empty`,
            ).toBeGreaterThan(0);

            const looksPositive = POSITIVE_MASTERY_FEEDBACK_REGEX.test(feedbackText);
            expect(
              looksPositive,
              `Submission (${mode}) MUST NOT display positive mastery praise: "${feedbackText}"`,
            ).toBe(false);
            const isExplicitRejectionOrWarning =
              classifyFeedbackText(feedbackText) ||
              dataCorrect === 'false' ||
              /vide|rempli|saisis|manquant|obligatoire|champ|entre[rz]?|aucun|invalide/i.test(
                feedbackText,
              );
            expect(
              isExplicitRejectionOrWarning,
              `Submission (${mode}) feedback must clearly reject or warn about empty input: "${feedbackText}"`,
            ).toBe(true);
          } else {
            // Blocked submission: card must remain on the same prompt & progress step
            await expect(page.getByTestId('session-recap')).toBeHidden();
            const promptAfter = await readCurrentCardText(page);
            expect(promptAfter).toBe(promptBefore);
            const stepAfter = await parseProgressStep(page);
            expect(
              stepAfter,
              'Progress indicator must remain parseable when empty/whitespace submit is blocked',
            ).not.toBeNull();
            if (stepAfter === null) {
              throw new Error('Unreachable: stepAfter was null');
            }
            expect(stepAfter.current).toBe(stepBefore.current);
          }
        } else {
          // Disabled submit gate: feedback stays hidden and card/step MUST NOT advance
          await expect(page.getByTestId('card-feedback')).toBeHidden();
          await expect(page.getByTestId('session-recap')).toBeHidden();
          const promptAfter = await readCurrentCardText(page);
          expect(promptAfter).toBe(promptBefore);
          const stepAfter = await parseProgressStep(page);
          expect(
            stepAfter,
            'Progress indicator must remain parseable when empty/whitespace submit is disabled',
          ).not.toBeNull();
          if (stepAfter === null) {
            throw new Error('Unreachable: stepAfter was null');
          }
          expect(stepAfter.current).toBe(stepBefore.current);
        }
      };

      const firstInput = await reachTextOrNumericCard(page, { requireNonNumberType: false });
      const firstInputType = ((await firstInput.getAttribute('type')) ?? '').toLowerCase();
      await assertSubmissionNotFalsePositive(firstInput, 'empty');

      // Reuse same card for whitespace ONLY if it is NOT type="number" and remains unlocked;
      // otherwise deterministically locate a non-number text input so real whitespace ('   \t  ') is tested.
      let whitespaceInput: Locator;
      if (
        firstInputType !== 'number' &&
        !(await page.getByTestId('card-feedback').isVisible()) &&
        (await firstInput.isVisible()) &&
        (await firstInput.isEnabled())
      ) {
        whitespaceInput = firstInput;
      } else {
        const nextBtn = page.getByTestId('card-next-btn');
        if ((await nextBtn.isVisible()) && (await nextBtn.isEnabled())) {
          await nextBtn.click();
          await settleFrames(page, 4);
        }
        whitespaceInput = await reachTextOrNumericCard(page, {
          requireNonNumberType: true,
          startFromCurrentSession: await page.getByTestId('session-player').isVisible(),
        });
      }

      await assertSubmissionNotFalsePositive(whitespaceInput, 'whitespace');

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA02-T2-03: fractions, decimals, scientific notation, Unicode accents & XSS payloads are handled safely', async ({
    page,
  }) => {
    test.slow();
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    let dialogTriggered = false;
    const onDialog = (dialog: Dialog): void => {
      dialogTriggered = true;
      void dialog.dismiss();
    };
    page.on('dialog', onDialog);

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      const textInput = await reachTextOrNumericCard(page, { requireNonNumberType: true });

      const benignEdgeValues = [
        '-3/4',
        '12,5',
        '2e3',
        'Éléphant œuvre façade — naïve',
      ] as const;

      for (const sample of benignEdgeValues) {
        await textInput.fill(sample);
        await expect(textInput).toHaveValue(sample);
      }

      const xssPayload =
        '<script>alert(1)</script><img src=x onerror="window.__xss_pwned=true">';
      await textInput.fill(xssPayload);
      await expect(textInput).toHaveValue(xssPayload);

      // Fill ALL sibling visible enabled selects/inputs/textareas inside card-input-area
      // (handling multi-gap cloze cards) so submission is unconditionally enabled.
      const inputArea = page.getByTestId('card-input-area');
      if (await inputArea.isVisible()) {
        const siblingSelects = inputArea.locator('select:visible:enabled');
        const selectCount = await siblingSelects.count();
        for (let i = 0; i < selectCount; i += 1) {
          const sel = siblingSelects.nth(i);
          const chosenVal = await sel.evaluate((el: Element): string | null => {
            if (!(el instanceof HTMLSelectElement) || el.value.trim().length > 0) {
              return null;
            }
            const valid = Array.from(el.options).find(
              (opt) => !opt.disabled && opt.value.trim().length > 0,
            );
            return valid ? valid.value : (el.options[0]?.value ?? null);
          });
          if (chosenVal !== null) {
            await sel.selectOption(chosenVal);
          }
        }

        const siblingFields = inputArea.locator(
          'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="button"]):not([type="submit"]):visible:enabled, textarea:visible:enabled',
        );
        const fieldCount = await siblingFields.count();
        for (let i = 0; i < fieldCount; i += 1) {
          const field = siblingFields.nth(i);
          if ((await field.inputValue()).trim().length > 0) {
            continue;
          }
          const fieldType = ((await field.getAttribute('type')) ?? '').toLowerCase();
          await field.fill(fieldType === 'number' ? '42' : xssPayload);
        }
      }

      await clickConfidenceIfVisibleAndEnabled(page, 'hesitant');

      // UNCONDITIONAL submission & response verification (ZERO skippable if-guard!)
      const submitBtn = page.getByTestId('card-submit-btn');
      await expect(
        submitBtn,
        'card-submit-btn MUST be visible on text/cloze card for XSS submission test',
      ).toBeVisible();
      await expect(
        submitBtn,
        'card-submit-btn MUST be enabled after filling all inputs and confidence',
      ).toBeEnabled();

      const promptBefore = await readCurrentCardText(page);
      await submitBtn.click();
      await expect
        .poll(
          async () => {
            if (await page.getByTestId('card-feedback').isVisible()) {
              return true;
            }
            if (await page.getByTestId('session-recap').isVisible()) {
              return true;
            }
            const promptNow = await readCurrentCardText(page);
            return promptNow !== promptBefore;
          },
          { message: 'Submitting XSS payload MUST render feedback, recap, or advance the card' },
        )
        .toBe(true);

      await settleFrames(page, 4);
      expect(dialogTriggered, 'XSS payload in answer input MUST NOT trigger alert()').toBe(false);
      await assertNoXssOrPrototypePollution(page);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      page.off('dialog', onDialog);
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA02-T2-04: clicking card-quit-btn mid-session exits cleanly to #/ without corrupting subsequent launches', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      await page.getByTestId('home-launch-btn').click();
      await expect(page.getByTestId('session-player')).toBeVisible();

      await interactWithCurrentCard(page);
      if (!(await page.getByTestId('session-recap').isVisible())) {
        await interactWithCurrentCard(page);
      }

      await quitActiveSession(page);

      // Relaunch a fresh session and verify card state and progression remain healthy
      await page.getByTestId('home-launch-btn').click();
      await expect(page.getByTestId('session-player')).toBeVisible();
      const relaunchedPhase = await getCurrentCardPhase(page);
      expect(relaunchedPhase.length).toBeGreaterThan(0);
      const relaunchedSubject = await getCurrentCardSubject(page);
      expect(relaunchedSubject.length).toBeGreaterThan(0);

      await interactWithCurrentCard(page);
      if (!(await page.getByTestId('session-recap').isVisible())) {
        await interactWithCurrentCard(page);
      }

      await quitActiveSession(page);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('home-launch-btn')).toBeVisible();

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA02-T2-05: rapid double-click on card-submit-btn and card-next-btn does not skip multiple cards or crash', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      await page.getByTestId('home-launch-btn').click();
      await expect(page.getByTestId('session-player')).toBeVisible();

      let testedSubmitDblClick = false;
      let testedNextDblClick = false;

      const runPass = async (maxSteps: number): Promise<void> => {
        const recap = page.getByTestId('session-recap');
        for (let step = 0; step < maxSteps; step += 1) {
          if (testedSubmitDblClick && testedNextDblClick) {
            return;
          }
          if (await recap.isVisible()) {
            return;
          }

          // UNCONDITIONAL progress step check — NEVER allow null to bypass skip-prevention assertions!
          const stepBefore = await parseProgressStep(page);
          expect(
            stepBefore,
            'session-progress-indicator MUST expose a parseable card counter (e.g. "1 / 9") during active session',
          ).not.toBeNull();
          if (stepBefore === null) {
            throw new Error('Unreachable: stepBefore was null');
          }

          const hasHeadroom =
            stepBefore.total >= 3 && stepBefore.current <= stepBefore.total - 2;

          const submitBtn = page.getByTestId('card-submit-btn');
          const nextBtn = page.getByTestId('card-next-btn');

          // 1. Test double-click on card-submit-btn on an interactive card with guaranteed headroom
          if (!testedSubmitDblClick && hasHeadroom && (await submitBtn.isVisible())) {
            await fillOneAnswerWithoutConfidence(page);
            await clickConfidenceIfVisibleAndEnabled(page, 'hesitant');

            if (await submitBtn.isEnabled()) {
              const promptBeforeSubmit = await readCurrentCardText(page);
              const phaseBeforeSubmit = await readOptionalCardPhase(page);
              await submitBtn.dblclick();

              await expect
                .poll(async () => {
                  if (await page.getByTestId('card-feedback').isVisible()) {
                    return true;
                  }
                  if (await recap.isVisible()) {
                    return true;
                  }
                  const stepNow = await parseProgressStep(page);
                  if (stepNow !== null && stepNow.current !== stepBefore.current) {
                    return true;
                  }
                  const phaseNow = await readOptionalCardPhase(page);
                  if (phaseNow !== null && phaseNow !== phaseBeforeSubmit) {
                    return true;
                  }
                  const promptNow = await readCurrentCardText(page);
                  return promptNow !== promptBeforeSubmit;
                })
                .toBe(true);
              await settleFrames(page, 4);

              // Unconditional anti-skip assertions after submit double-click (headroom guaranteed)
              await expect(
                recap,
                'Double-clicking card-submit-btn MUST NOT prematurely jump to session-recap',
              ).toBeHidden();

              const stepAfterSubmit = await parseProgressStep(page);
              expect(
                stepAfterSubmit,
                'session-progress-indicator MUST remain parseable after double-clicking card-submit-btn',
              ).not.toBeNull();
              if (stepAfterSubmit === null) {
                throw new Error('Unreachable: stepAfterSubmit was null');
              }

              const submitDelta = stepAfterSubmit.current - stepBefore.current;
              expect(
                submitDelta,
                'Double-clicking card-submit-btn must not move progress backwards',
              ).toBeGreaterThanOrEqual(0);
              expect(
                submitDelta,
                `Double-clicking card-submit-btn MUST NOT skip 2+ cards (before=${stepBefore.current}/${stepBefore.total}, after=${stepAfterSubmit.current}/${stepAfterSubmit.total})`,
              ).toBeLessThanOrEqual(1);

              testedSubmitDblClick = true;

              // Immediately test card-next-btn double-click if revealed right after feedback
              if (
                !testedNextDblClick &&
                (await nextBtn.isVisible()) &&
                (await nextBtn.isEnabled())
              ) {
                const feedbackWasVisible = await page.getByTestId('card-feedback').isVisible();
                const promptBeforeNext = await readCurrentCardText(page);
                const phaseBeforeNext = await readOptionalCardPhase(page);
                await nextBtn.dblclick();

                await expect
                  .poll(async () => {
                    if (await recap.isVisible()) {
                      return true;
                    }
                    if (feedbackWasVisible && !(await page.getByTestId('card-feedback').isVisible())) {
                      return true;
                    }
                    const stepNow = await parseProgressStep(page);
                    if (stepNow !== null && stepNow.current !== stepAfterSubmit.current) {
                      return true;
                    }
                    const phaseNow = await readOptionalCardPhase(page);
                    if (phaseNow !== null && phaseNow !== phaseBeforeNext) {
                      return true;
                    }
                    const promptNow = await readCurrentCardText(page);
                    return promptNow !== promptBeforeNext;
                  })
                  .toBe(true);
                await settleFrames(page, 4);

                // Unconditional anti-skip assertions across submit + next cycle
                // Works cleanly for BOTH 1-indexed current-card (1/8 -> 1/8 -> 2/8)
                // and 0-indexed completed-count (0/8 -> 1/8 -> 1/8), plus intra-notion phases!
                await expect(
                  recap,
                  'Double-clicking card-next-btn MUST NOT jump prematurely to session-recap',
                ).toBeHidden();

                const stepAfterNext = await parseProgressStep(page);
                expect(
                  stepAfterNext,
                  'session-progress-indicator MUST remain parseable after double-clicking card-next-btn',
                ).not.toBeNull();
                if (stepAfterNext === null) {
                  throw new Error('Unreachable: stepAfterNext was null');
                }

                const totalCycleDelta = stepAfterNext.current - stepBefore.current;
                expect(
                  totalCycleDelta,
                  'Submit + card-next-btn double-click must not move progress backwards',
                ).toBeGreaterThanOrEqual(0);
                expect(
                  totalCycleDelta,
                  `Submit + card-next-btn double-click MUST NOT skip 2+ cards (before=${stepBefore.current}/${stepBefore.total}, afterNext=${stepAfterNext.current}/${stepAfterNext.total})`,
                ).toBeLessThanOrEqual(1);

                const feedbackStillVisible = await page.getByTestId('card-feedback').isVisible();
                const promptAfterNext = await readCurrentCardText(page);
                const phaseAfterNext = await readOptionalCardPhase(page);
                const cardAdvanced =
                  totalCycleDelta === 1 ||
                  (feedbackWasVisible && !feedbackStillVisible) ||
                  promptAfterNext !== promptBeforeNext ||
                  (phaseAfterNext !== null && phaseAfterNext !== phaseBeforeNext);
                expect(
                  cardAdvanced,
                  'Double-clicking card-next-btn must advance to the next card/phase',
                ).toBe(true);

                testedNextDblClick = true;
                continue;
              }

              if ((await nextBtn.isVisible()) && (await nextBtn.isEnabled())) {
                await nextBtn.click();
                await settleFrames(page, 3);
              }
              continue;
            }
          }

          // 2. Test double-click on card-next-btn on a read-only guided card with guaranteed headroom
          if (
            !testedNextDblClick &&
            hasHeadroom &&
            !(await submitBtn.isVisible()) &&
            (await nextBtn.isVisible()) &&
            (await nextBtn.isEnabled())
          ) {
            const promptBeforeNext = await readCurrentCardText(page);
            const phaseBeforeNext = await readOptionalCardPhase(page);
            await nextBtn.dblclick();

            await expect
              .poll(async () => {
                if (await recap.isVisible()) {
                  return true;
                }
                const stepNow = await parseProgressStep(page);
                if (stepNow !== null && stepNow.current !== stepBefore.current) {
                  return true;
                }
                const phaseNow = await readOptionalCardPhase(page);
                if (phaseNow !== null && phaseNow !== phaseBeforeNext) {
                  return true;
                }
                const promptNow = await readCurrentCardText(page);
                return promptNow !== promptBeforeNext;
              })
              .toBe(true);
            await settleFrames(page, 4);

            await expect(
              recap,
              'Double-clicking card-next-btn on guided card MUST NOT jump prematurely to session-recap',
            ).toBeHidden();

            const stepAfterNext = await parseProgressStep(page);
            expect(
              stepAfterNext,
              'session-progress-indicator MUST remain parseable after double-clicking card-next-btn on guided card',
            ).not.toBeNull();
            if (stepAfterNext === null) {
              throw new Error('Unreachable: stepAfterNext was null');
            }

            const guidedDelta = stepAfterNext.current - stepBefore.current;
            expect(
              guidedDelta,
              'Guided card-next-btn double-click must not move progress backwards',
            ).toBeGreaterThanOrEqual(0);
            expect(
              guidedDelta,
              `Guided card-next-btn double-click MUST NOT skip 2+ cards (before=${stepBefore.current}/${stepBefore.total}, after=${stepAfterNext.current}/${stepAfterNext.total})`,
            ).toBeLessThanOrEqual(1);

            const promptAfterNext = await readCurrentCardText(page);
            const phaseAfterNext = await readOptionalCardPhase(page);
            const guidedAdvanced =
              guidedDelta === 1 ||
              promptAfterNext !== promptBeforeNext ||
              (phaseAfterNext !== null && phaseAfterNext !== phaseBeforeNext);
            expect(
              guidedAdvanced,
              'Guided card-next-btn double-click must advance to the next card or phase',
            ).toBe(true);

            testedNextDblClick = true;
            continue;
          }

          await interactWithCurrentCard(page, { skipGuidedToTest: false });
        }
      };

      await runPass(25);
      if (
        (!testedSubmitDblClick || !testedNextDblClick) &&
        (await page.getByTestId('session-round2-btn').isVisible())
      ) {
        await page.getByTestId('session-round2-btn').click();
        await expect(page.getByTestId('session-recap')).toBeHidden();
        await runPass(15);
      }

      expect(testedSubmitDblClick, 'Must test double-click on card-submit-btn').toBe(true);
      expect(testedNextDblClick, 'Must test double-click on card-next-btn').toBe(true);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });
});

test.describe('Tier 2 — FA03: Confidence Calibration & FSRS Daily Cap', () => {
  test('FA03-T2-01: hard invariant — card-confidence-group is NEVER visible on guided phases', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      await setNotebookToggle(page, true);
      await page.getByTestId('home-launch-btn').click();
      await expect(page.getByTestId('session-player')).toBeVisible();

      const recap = page.getByTestId('session-recap');
      let guidedCardsChecked = 0;

      for (let step = 0; step < 45; step += 1) {
        if (await recap.isVisible()) {
          break;
        }

        let currentPhase: CardPhase | null = null;
        if (await page.getByTestId('card-phase-badge').isVisible()) {
          currentPhase = await getCurrentCardPhase(page);
        } else if (await page.getByTestId('paper-pencil-card').isVisible()) {
          currentPhase = 'paper_pencil';
        }

        if (currentPhase !== null && GUIDED_PHASES.includes(currentPhase)) {
          await expect(
            page.getByTestId('card-confidence-group'),
            `Guided phase "${currentPhase}" MUST hide card-confidence-group before interaction`,
          ).toBeHidden();
          guidedCardsChecked += 1;
        }

        const result = await interactWithCurrentCard(page, {
          skipGuidedToTest: false,
          checkConfidenceInvariant: true,
        });

        if (GUIDED_PHASES.includes(result.phase)) {
          expect(
            result.sawConfidence,
            `Guided phase "${result.phase}" MUST never report sawConfidence=true`,
          ).toBe(false);
        }
      }

      await expect(recap).toBeVisible();
      expect(
        guidedCardsChecked,
        'Expected at least 1 guided card to be verified for hidden confidence calibration',
      ).toBeGreaterThanOrEqual(1);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA03-T2-02: autonomy card enforces calibration before submit and switches all 3 confidence levels cleanly', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      await reachAutonomyCard(page);

      // Fill the complete answer BEFORE checking confidence visibility so progressive-disclosure
      // implementations (showing card-confidence-group after answering, before submit) work cleanly.
      const answered = await fillOneAnswerWithoutConfidence(page);
      expect(answered, 'Expected interactive answer control on autonomy card').toBe(true);
      await settleFrames(page, 4);

      await expect(page.getByTestId('card-confidence-group')).toBeVisible();
      await expect(page.getByTestId('confidence-sure')).toBeVisible();
      await expect(page.getByTestId('confidence-hesitant')).toBeVisible();
      await expect(page.getByTestId('confidence-guess')).toBeVisible();

      await expect(
        page.getByTestId('card-feedback'),
        'Selecting an answer without confidence MUST NOT auto-submit silently',
      ).toBeHidden();

      const submitBtn = page.getByTestId('card-submit-btn');
      await expect(submitBtn).toBeVisible();
      const promptBefore = await readCurrentCardText(page);

      if (await submitBtn.isEnabled()) {
        await submitBtn.click();
        await settleFrames(page, 6);
      }
      await expect(
        page.getByTestId('card-feedback'),
        'Autonomy card without confidence MUST NOT reveal feedback',
      ).toBeHidden();
      expect(
        await readCurrentCardText(page),
        'Autonomy card without confidence MUST remain on the same card',
      ).toBe(promptBefore);

      // Capture pre-click visual baseline for each confidence button (immune to per-level base colors)
      const baseline = await captureConfidenceVisualBaseline(page);

      // Cycle across all 3 confidence levels and confirm active state switches cleanly
      await page.getByTestId('confidence-guess').click();
      await expect
        .poll(() => readConfidenceActiveMap(page, baseline))
        .toEqual({ sure: false, hesitant: false, guess: true });
      await expect(page.getByTestId('card-feedback')).toBeHidden();

      await page.getByTestId('confidence-hesitant').click();
      await expect
        .poll(() => readConfidenceActiveMap(page, baseline))
        .toEqual({ sure: false, hesitant: true, guess: false });
      await expect(page.getByTestId('card-feedback')).toBeHidden();

      await page.getByTestId('confidence-sure').click();
      await expect
        .poll(() => readConfidenceActiveMap(page, baseline))
        .toEqual({ sure: true, hesitant: false, guess: false });
      await expect(page.getByTestId('card-feedback')).toBeHidden();

      await expect(submitBtn).toBeEnabled();
      await submitBtn.click();

      await expect
        .poll(async () => {
          if (await page.getByTestId('card-feedback').isVisible()) {
            return true;
          }
          if (await page.getByTestId('session-recap').isVisible()) {
            return true;
          }
          const promptNow = await readCurrentCardText(page);
          return promptNow !== promptBefore;
        })
        .toBe(true);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA03-T2-03: settings-daily-cap-input boundary values (0, 1, 50, 999) validate/clamp and persist cleanly without NaN across reload', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.settings, { resetData: true });

      const initialCap = await readHydratedDailyCap(page);
      expect(initialCap).toBeGreaterThanOrEqual(1);

      const setCapAndReload = async (
        rawValue: string,
        options?: {
          predicate?: (val: number) => boolean;
          message?: string;
        },
      ): Promise<number> => {
        const capInput = await resolveEditableInput(page.getByTestId('settings-daily-cap-input'));
        await capInput.fill(rawValue);
        await capInput.blur();
        // Frame-driven settle (zero waitForTimeout) so debounced/async IndexedDB write flushes before reload
        await settleFrames(page, 18);

        await page.reload({ waitUntil: 'domcontentloaded' });
        await expect(page.getByTestId('settings-view')).toBeVisible();

        const hydrated = await readHydratedDailyCap(page, {
          ...(options?.predicate !== undefined ? { predicate: options.predicate } : {}),
          message:
            options?.message ?? `Expected hydrated persisted cap after setting "${rawValue}"`,
        });

        const settingsText = (await page.getByTestId('settings-view').innerText()).trim();
        expect(settingsText).not.toMatch(/\b(?:NaN|Infinity|undefined)\b/);
        return hydrated;
      };

      // Falsifiable persistence check: explicit non-default in-range cap MUST persist identically across reload
      const customCap = initialCap === 18 ? 16 : 18;
      const persistedCustom = await setCapAndReload(String(customCap), {
        predicate: (val) => val === customCap,
        message: `Expected non-default daily cap "${customCap}" to persist identically after reload`,
      });
      expect(persistedCustom).toBe(customCap);

      // Lower-bound alignment (>= 1, consistent with FA03-T2-04)
      const capZero = await setCapAndReload('0');
      expect(capZero).toBeGreaterThanOrEqual(1);
      expect(capZero).toBeLessThanOrEqual(50);

      const capOne = await setCapAndReload('1');
      expect(capOne).toBeGreaterThanOrEqual(1);
      expect(capOne).toBeLessThanOrEqual(50);

      const capFifty = await setCapAndReload('50', {
        predicate: (val) => val > capOne && val <= 100,
        message: `Expected persisted daily cap for "50" to strictly exceed persisted cap for "1" (${capOne})`,
      });
      expect(capFifty).toBeGreaterThan(capOne);
      expect(capFifty).toBeLessThanOrEqual(100);

      const capNineNineNine = await setCapAndReload('999');
      expect(capNineNineNine).toBeGreaterThanOrEqual(1);
      expect(capNineNineNine).toBeLessThan(999);

      await navigateByHash(page, ROUTES.home);
      const previewText = (await page.getByTestId('home-session-preview').innerText()).trim();
      expect(previewText.length).toBeGreaterThan(0);
      expect(previewText).not.toMatch(/\b(?:NaN|Infinity|undefined)\b/);

      await page.getByTestId('home-launch-btn').click();
      await expect(page.getByTestId('session-player')).toBeVisible();
      const openingPhase = await getCurrentCardPhase(page);
      expect(openingPhase.length).toBeGreaterThan(0);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA03-T2-04: negative, empty, and non-numeric input in settings-daily-cap-input clamps cleanly preserving valid cap', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.settings, { resetData: true });

      const initialCap = await readHydratedDailyCap(page);
      const baselineTarget = initialCap === 18 ? 16 : 18;

      const baselineInput = await resolveEditableInput(page.getByTestId('settings-daily-cap-input'));
      await baselineInput.fill(String(baselineTarget));
      await baselineInput.blur();
      await settleFrames(page, 18);
      await page.reload({ waitUntil: 'domcontentloaded' });

      const baselineVal = await readHydratedDailyCap(page, {
        predicate: (val) => val === baselineTarget,
        message: `Expected baseline daily cap ${baselineTarget} to persist across reload`,
      });
      expect(baselineVal).toBe(baselineTarget);

      const invalidCases: readonly ('-10' | '' | 'abc')[] = ['-10', '', 'abc'];
      for (const badValue of invalidCases) {
        const input = await resolveEditableInput(page.getByTestId('settings-daily-cap-input'));
        const inputType = ((await input.getAttribute('type')) ?? '').toLowerCase();

        if (badValue === 'abc' && inputType === 'number') {
          await input.click();
          await input.fill('');
          await page.keyboard.type('abc');
        } else {
          await input.fill(badValue);
        }
        await input.blur();
        await settleFrames(page, 18);

        await page.reload({ waitUntil: 'domcontentloaded' });
        await expect(page.getByTestId('settings-view')).toBeVisible();

        const persisted = await readHydratedDailyCap(page, {
          message: `Invalid cap input "${badValue}" must hydrate to a valid integer after reload`,
        });

        const settingsText = (await page.getByTestId('settings-view').innerText()).trim();
        expect(settingsText).not.toMatch(/\b(?:NaN|Infinity|undefined)\b/);

        const reloadedRaw = (
          await (await resolveEditableInput(page.getByTestId('settings-daily-cap-input'))).inputValue()
        ).trim();
        expect(
          reloadedRaw,
          `Invalid cap input "${badValue}" must not persist raw negative/non-numeric value`,
        ).toMatch(/^\d+$/);

        expect(
          persisted,
          `Invalid cap input "${badValue}" must clamp/fallback to a valid integer >= 1`,
        ).toBeGreaterThanOrEqual(1);
        expect(persisted).toBeLessThanOrEqual(100);
      }

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA03-T2-05: completing cards with Au hasard vs Sur + wrong persists calibration and illusions across reload', async ({
    page,
  }) => {
    test.slow();
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      // Session 1: "Au hasard" (guess) calibration path
      await page.getByTestId('home-launch-btn').click();
      await expect(page.getByTestId('session-player')).toBeVisible();

      const guessTelemetry = await completeFullSession(page, {
        skipGuidedToTest: true,
        confidence: 'guess',
        checkConfidenceInvariant: true,
        assertZeroScore20: true,
      });
      expect(guessTelemetry.sawAutonomy).toBe(true);
      expect(guessTelemetry.sawConfidenceOnAutonomy).toBe(true);
      expect(guessTelemetry.sawConfidenceOnGuided).toBe(false);

      await page.getByTestId('session-finish-btn').click();
      await expect(page.getByTestId('home-launch-btn')).toBeVisible();
      await assertZeroDailyScore20(page);

      // Inspect #/parent after Session 1 ("Au hasard" only): confirm NO false overconfidence illusion
      // and capture baseline parent-illusions-list text for falsifiable post-Session-2 comparison.
      await navigateByHash(page, ROUTES.parent);
      await expect(page.getByTestId('parent-digest')).toBeVisible();
      const baselineIllusionsLocator = page.getByTestId('parent-illusions-list');
      await expect(baselineIllusionsLocator).toBeVisible();
      await settleFrames(page, 6);
      const baselineIllusionsText = (await baselineIllusionsLocator.innerText()).trim();
      expect(
        BASELINE_NO_ILLUSION_REGEX.test(baselineIllusionsText),
        `Session 1 ("Au hasard" only) MUST NOT create an overconfidence illusion in parent-illusions-list; observed: "${baselineIllusionsText}"`,
      ).toBe(true);

      // Session 2: "Sûr" + deliberate wrong answers to trigger overconfidence illusions
      await navigateByHash(page, ROUTES.home);
      const overconfidentTelemetry = await triggerOverconfidentMistakes(page, {
        targetIncorrectCount: 1,
        allowRound2: true,
      });
      expect(overconfidentTelemetry.incorrectCount).toBeGreaterThanOrEqual(1);

      await page.getByTestId('session-finish-btn').click();
      await expect(page.getByTestId('home-launch-btn')).toBeVisible();
      await settleFrames(page, 12);

      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('home-launch-btn')).toBeVisible();

      await navigateByHash(page, ROUTES.progress);
      await expect
        .poll(
          async () => {
            const streakEl = page.getByTestId('progress-streak-value');
            if (!(await streakEl.isVisible())) {
              return null;
            }
            const raw = (await streakEl.innerText()).trim();
            const match = /-?\d+(?:[.,]\d+)?/.exec(raw);
            if (!match || match[0] === undefined) {
              return null;
            }
            const parsed = Number.parseFloat(match[0].replace(',', '.'));
            return Number.isFinite(parsed) ? parsed : null;
          },
          { message: 'Expected hydrated progress-streak-value >= 1 after reload' },
        )
        .toBeGreaterThanOrEqual(1);
      const streak = await readNumericStat(page.getByTestId('progress-streak-value'));
      expect(streak).toBeGreaterThanOrEqual(1);
      await assertZeroDailyScore20(page, 'progress-view');

      await navigateByHash(page, ROUTES.parent);
      await expect(page.getByTestId('parent-digest')).toBeVisible();
      const illusionsAfter = page.getByTestId('parent-illusions-list');
      await expect(illusionsAfter).toBeVisible();

      await expect
        .poll(
          async () => {
            const text = (await illusionsAfter.innerText()).trim();
            if (text.length === 0) {
              return false;
            }
            if (text === baselineIllusionsText) {
              return false;
            }
            return !EMPTY_ILLUSIONS_PLACEHOLDER_REGEX.test(text);
          },
          {
            message:
              'Overconfident mistakes ("Sûr" + incorrect) MUST persist into parent-illusions-list after reload and differ from the empty/Au-hasard baseline',
          },
        )
        .toBe(true);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });
});
