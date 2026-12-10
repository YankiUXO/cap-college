import { test, expect } from '@playwright/test';
import type { Dialog, Locator, Page } from '@playwright/test';
import {
  ROUTES,
  SUBJECT_IDS,
  assertNoHorizontalOverflow,
  assertZeroDailyScore20,
  disableWebSpeech,
  getNotebookToggleState,
  navigateByHash,
  openApp,
  readInputOrText,
  setNotebookToggle,
} from './helpers/app';
import type { SubjectId } from './helpers/app';
import {
  attachRuntimeErrorGuard,
  isLocalOrInternalUrl,
} from './helpers/network';
import type { ZeroExternalNetworkGuard } from './helpers/network';
import { interactWithCurrentCard } from './helpers/session-driver';
import {
  HIDDEN_LANGUAGE_TABS,
  VISIBLE_LANGUAGE_TABS,
} from './helpers/overhaul-helpers';
import type { LanguageCode, LanguageTabId } from './helpers/overhaul-helpers';

const LAB_SCAN_SUBJECT_ORDER: readonly SubjectId[] = [
  'maths',
  'phys',
  'svt',
  'tech',
  'fr',
  'hg',
  'en',
  'es',
];

const SVG_SCAN_SUBJECT_ORDER: readonly SubjectId[] = [
  'maths',
  'phys',
  'svt',
  'hg',
  'tech',
];

const LANGUAGE_BUTTON_REGEX: Readonly<Record<LanguageCode, RegExp>> = {
  en: /anglais/i,
  es: /espagnol/i,
  fr: /fran[çc]ais/i,
};

async function selectAtelierLanguage(
  languesView: Locator,
  lang: LanguageCode,
): Promise<void> {
  const langSwitcher = languesView.getByRole('group', { name: /choisir la langue/i });
  const langBtn = (
    (await langSwitcher.count()) > 0
      ? langSwitcher.getByRole('button', { name: LANGUAGE_BUTTON_REGEX[lang] })
      : languesView.getByRole('button', { name: LANGUAGE_BUTTON_REGEX[lang] })
  ).first();
  await langBtn.scrollIntoViewIfNeeded();
  await expect(langBtn).toBeVisible();
  await langBtn.click();
  await expect(langBtn).toHaveAttribute('aria-pressed', 'true');
}

interface SelectExplorerSubjectOptions {
  ensureChapterList?: boolean;
}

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

async function selectExplorerSubject(
  page: Page,
  subjectId: SubjectId,
  options?: SelectExplorerSubjectOptions,
): Promise<void> {
  const explorerView = page.getByTestId('explorer-view');
  const tab = page.getByTestId(`explorer-subject-${subjectId}`);
  const detail = page.getByTestId('explorer-chapter-detail');
  const visibleCards = page.locator('[data-testid="explorer-chapter-card"]:visible');

  if (!(await explorerView.isVisible())) {
    await navigateByHash(page, ROUTES.explorer);
  }

  const detailOpen = await detail.isVisible();
  const tabHidden = !(await tab.isVisible());
  const listHidden =
    options?.ensureChapterList === true && (await visibleCards.count()) === 0;

  if (detailOpen || tabHidden || listHidden) {
    // 1. Prefer clicking a visible back/close button in Explorer (never inside interactive-lab)
    const ariaBackCandidates = explorerView.locator(
      'button[aria-label*="retour" i]:visible, button[aria-label*="fermer" i]:visible, button[aria-label*="close" i]:visible, button[aria-label*="back" i]:visible',
    );
    const textBackCandidates = explorerView
      .locator(
        'button:visible:not([data-testid^="explorer-subject-"]):not([data-testid="explorer-chapter-card"]):not([data-testid="explorer-method-practice-btn"]):not([data-testid="explorer-open-langues"]):not([data-testid="explorer-open-controle-blanc"])',
      )
      .filter({
        hasText:
          /^\s*(?:←|‹|×|✕|retour(?:\s+(?:aux?\s+chapitres?|liste|explorateur))?|fermer|tous\s+les\s+chapitres?)\s*$/iu,
      });

    let clickedBack = false;
    for (const candidateGroup of [ariaBackCandidates, textBackCandidates]) {
      const candidateCount = await candidateGroup.count();
      for (let idx = 0; idx < candidateCount; idx += 1) {
        const btn = candidateGroup.nth(idx);
        if (!(await btn.isVisible()) || !(await btn.isEnabled())) {
          continue;
        }
        const insideLab = await btn.evaluate(
          (el) => el.closest('[data-testid="interactive-lab"]') !== null,
        );
        if (!insideLab) {
          await btn.click();
          await settleFrames(page, 2);
          clickedBack = true;
          break;
        }
      }
      if (clickedBack) {
        break;
      }
    }

    // 2. If tab or chapter list is STILL hidden (same-hash #/explorer state-driven detail),
    // bounce cleanly #/ -> #/explorer to remount ExplorerView on the chapter list.
    const stillNeedsBounce =
      !(await tab.isVisible()) ||
      ((detailOpen || options?.ensureChapterList === true) &&
        (await visibleCards.count()) === 0);

    if (stillNeedsBounce) {
      await navigateByHash(page, ROUTES.home);
      await navigateByHash(page, ROUTES.explorer);
    }
  }

  await tab.scrollIntoViewIfNeeded();
  await expect(tab).toBeVisible();
  await tab.click();

  if (options?.ensureChapterList === true) {
    await expect(visibleCards.first()).toBeVisible();
  }
}

async function readVisibleChapterIds(page: Page): Promise<string[]> {
  const cards = page.locator('[data-testid="explorer-chapter-card"]:visible');
  await expect(cards.first()).toBeVisible();
  const count = await cards.count();
  const ids: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const card = cards.nth(i);
    const id = (await card.getAttribute('data-chapter-id')) ?? '';
    const text = (await card.innerText()).trim();
    expect(id.trim().length, 'Expected non-empty data-chapter-id on chapter card').toBeGreaterThan(0);
    expect(text.length, `Expected non-empty chapter card text for "${id}"`).toBeGreaterThan(0);
    ids.push(id.trim());
  }
  return ids;
}

async function stressTestInteractiveLab(page: Page, labLocator: Locator): Promise<string> {
  await expect(labLocator).toBeVisible();
  const labType = ((await labLocator.getAttribute('data-lab-type')) ?? '').trim();
  expect(labType.length, 'Expected non-empty data-lab-type on interactive-lab').toBeGreaterThan(0);

  // 1. Range sliders: min -> max -> min (guard visibility/enabled & empty min/max attributes)
  const rangeInputs = labLocator.locator('input[type="range"]:visible:enabled');
  const rangeCount = await rangeInputs.count();
  for (let i = 0; i < rangeCount; i += 1) {
    const slider = rangeInputs.nth(i);
    if (!(await slider.isVisible()) || !(await slider.isEnabled())) {
      continue;
    }
    const minAttr = await slider.getAttribute('min');
    const maxAttr = await slider.getAttribute('max');
    const minVal = minAttr?.trim() || '0';
    const maxVal = maxAttr?.trim() || '100';
    for (const boundVal of [minVal, maxVal, minVal]) {
      if ((await slider.isVisible()) && (await slider.isEnabled())) {
        await slider.fill(boundVal);
      }
    }
  }

  // 2. Number inputs: strictly numeric boundaries (never letters on type="number")
  const numberInputs = labLocator.locator('input[type="number"]:visible:enabled');
  const numberCount = await numberInputs.count();
  for (let i = 0; i < numberCount; i += 1) {
    const numInput = numberInputs.nth(i);
    for (const val of ['0', '-9999', '999999', '']) {
      if ((await numInput.isVisible()) && (await numInput.isEnabled())) {
        await numInput.fill(val);
      }
    }
  }

  // 3. Text inputs: empty, whitespace, extreme numeric & symbols
  const textInputs = labLocator.locator(
    'input[type="text"]:visible:enabled, input:not([type]):visible:enabled, textarea:visible:enabled',
  );
  const textCount = await textInputs.count();
  for (let i = 0; i < textCount; i += 1) {
    const txtInput = textInputs.nth(i);
    for (const val of ['', '   ', '999999', '!@#test']) {
      if ((await txtInput.isVisible()) && (await txtInput.isEnabled())) {
        await txtInput.fill(val);
      }
    }
  }

  // 4. Reset buttons: repeated clicks
  const resetButtons = labLocator
    .locator('button:visible:enabled')
    .filter({ hasText: /r[ée]initialis|reset|effacer|recommencer|nouveau/i });
  const resetCount = await resetButtons.count();
  if (resetCount > 0) {
    const resetBtn = resetButtons.first();
    for (let clickIdx = 0; clickIdx < 3; clickIdx += 1) {
      if ((await resetBtn.isVisible()) && (await resetBtn.isEnabled())) {
        await resetBtn.click();
      }
    }
  }

  // 5. General interactive buttons inside lab (never clicking navigation/practice launcher buttons)
  const labButtons = labLocator.locator(
    'button:visible:enabled:not([data-testid="explorer-method-practice-btn"])',
  );
  const btnCount = Math.min(await labButtons.count(), 5);
  for (let i = 0; i < btnCount; i += 1) {
    const btn = labButtons.nth(i);
    if ((await btn.isVisible()) && (await btn.isEnabled())) {
      await btn.click();
    }
  }

  await settleFrames(page, 3);
  await expect(labLocator).toBeVisible();
  const labText = (await labLocator.innerText()).trim();
  expect(
    labText,
    `Interactive lab "${labType}" rendered invalid NaN/Infinity/undefined text`,
  ).not.toMatch(/\b(?:NaN|Infinity|undefined)\b/);
  await assertNoHorizontalOverflow(page);

  return labType;
}

async function startFirstControleBlanc(page: Page): Promise<void> {
  const cards = page.getByTestId('controle-blanc-card');
  await expect(cards.first()).toBeVisible();
  expect(await cards.count()).toBeGreaterThanOrEqual(1);

  const firstCard = cards.first();
  const cardStartBtns = firstCard.getByTestId('controle-blanc-start-btn');
  if ((await cardStartBtns.count()) > 0 && (await cardStartBtns.first().isVisible())) {
    await cardStartBtns.first().click();
  } else {
    await firstCard.click();
    const globalStartBtn = page.getByTestId('controle-blanc-start-btn').first();
    await expect(globalStartBtn).toBeVisible();
    await globalStartBtn.click();
  }

  await expect(page.getByTestId('controle-blanc-submit-btn')).toBeVisible();
}

async function submitControleBlanc(page: Page): Promise<string> {
  const submitBtn = page.getByTestId('controle-blanc-submit-btn');
  await expect(submitBtn).toBeVisible();

  const scoreEl = page.getByTestId('controle-blanc-score20');
  const confirmSubmitBtn = page.getByTestId('controle-blanc-confirm-submit');

  const onDialog = (dialog: Dialog): void => {
    void dialog.accept().catch(() => undefined);
  };
  page.on('dialog', onDialog);
  try {
    await submitBtn.click();
    await expect
      .poll(
        async () => {
          if (await scoreEl.isVisible().catch(() => false)) return 'scored';
          if (await confirmSubmitBtn.isVisible().catch(() => false)) return 'confirm';
          return 'pending';
        },
        { timeout: 10_000 },
      )
      .not.toBe('pending');
    if (
      !(await scoreEl.isVisible().catch(() => false)) &&
      (await confirmSubmitBtn.isVisible().catch(() => false))
    ) {
      await confirmSubmitBtn.click();
    }
  } finally {
    page.off('dialog', onDialog);
  }

  await expect(scoreEl).toBeVisible();
  return (await scoreEl.innerText()).trim();
}

function parseScore20Value(scoreText: string): number {
  expect(scoreText).not.toMatch(/\b(?:NaN|Infinity|undefined)\b/i);
  const match =
    /((?:(?<!\p{L}\s)[+\-\u2212]\s+|[+\-\u2212])?\d+(?:[.,]\d+)?)\s*\/\s*20/u.exec(
      scoreText,
    );
  expect(
    match,
    `Expected explicit "/20" score inside controle-blanc-score20, got: "${scoreText}"`,
  ).not.toBeNull();
  const numericRaw = (match?.[1] ?? '')
    .replace(/\u2212/g, '-')
    .replace(/\s+/g, '')
    .replace(',', '.');
  const parsed = Number.parseFloat(numericRaw);
  expect(Number.isFinite(parsed), `Expected finite /20 score, got "${scoreText}"`).toBe(true);
  return parsed;
}

test.describe('Tier 2 — FA08: Explorer (8 Subjects of 4e) & Interactive Labs', () => {
  test('FA08-T2-01: all 8 subjects of 4e render >= 1 non-empty distinct chapter card in #/explorer', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.explorer, { resetData: true });
      const seenChapterIds = new Set<string>();
      const subjectSignatures = new Map<SubjectId, string>();

      for (const subjectId of SUBJECT_IDS) {
        await selectExplorerSubject(page, subjectId, { ensureChapterList: true });
        await settleFrames(page, 2);
        const chapterIds = await readVisibleChapterIds(page);

        expect(
          chapterIds.length,
          `Expected >= 1 chapter card for subject "${subjectId}"`,
        ).toBeGreaterThanOrEqual(1);

        const uniqueForSubject = new Set(chapterIds);
        expect(
          uniqueForSubject.size,
          `Expected zero duplicate chapter IDs within subject "${subjectId}", got: ${chapterIds.join(', ')}`,
        ).toBe(chapterIds.length);

        const novelIds = chapterIds.filter((id) => !seenChapterIds.has(id));
        expect(
          novelIds.length,
          `Expected subject "${subjectId}" to introduce >= 1 distinct chapter ID not shown by prior subjects (saw: ${chapterIds.join(', ')})`,
        ).toBeGreaterThanOrEqual(1);

        const signature = [...uniqueForSubject].sort().join('|');
        subjectSignatures.set(subjectId, signature);

        for (const id of uniqueForSubject) {
          seenChapterIds.add(id);
        }
      }

      expect(
        new Set(subjectSignatures.values()).size,
        `Expected all ${SUBJECT_IDS.length} subjects to have distinct chapter sets, got: ${JSON.stringify(Object.fromEntries(subjectSignatures))}`,
      ).toBe(SUBJECT_IDS.length);

      expect(
        seenChapterIds.size,
        'Expected distinct chapter IDs across all 8 subjects of 4e',
      ).toBeGreaterThanOrEqual(SUBJECT_IDS.length);

      await assertNoHorizontalOverflow(page);
      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA08-T2-02: rapid switching across all 8 subject tabs yields 0 runtime errors and 0 stale empty views', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.explorer, { resetData: true });

      const reverseSubjects = [...SUBJECT_IDS].reverse();
      const interleaved: readonly SubjectId[] = [
        'maths',
        'es',
        'fr',
        'tech',
        'svt',
        'en',
        'phys',
        'hg',
      ];

      for (const seq of [SUBJECT_IDS, reverseSubjects, interleaved]) {
        for (const subjectId of seq) {
          await selectExplorerSubject(page, subjectId);
        }
      }

      const hgIds = await readVisibleChapterIds(page);
      expect(hgIds.length).toBeGreaterThanOrEqual(1);

      await selectExplorerSubject(page, 'maths');
      await expect
        .poll(async () => {
          const current = await readVisibleChapterIds(page);
          return current.length > 0 && current.join('|') !== hgIds.join('|');
        })
        .toBe(true);

      const mathsIds = await readVisibleChapterIds(page);
      expect(mathsIds.length).toBeGreaterThanOrEqual(1);
      expect(mathsIds).not.toEqual(hgIds);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA08-T2-03: invalid chapter deep-link #/explorer/chapitre-inexistant-999 degrades gracefully without crash and allows Explorer recovery', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, '#/explorer/chapitre-inexistant-999', { resetData: true });

      const gracefulRoot = page
        .locator('[data-testid="explorer-view"], [data-testid="home-launch-btn"]')
        .first();
      await expect(
        gracefulRoot,
        'Invalid deep-link #/explorer/chapitre-inexistant-999 must gracefully render Explorer or Home fallback',
      ).toBeVisible();

      const shellText = (await page.getByTestId('app-shell').innerText()).trim();
      expect(
        shellText.length,
        'App shell must not render blank on invalid Explorer deep-link',
      ).toBeGreaterThan(0);
      expect(shellText).not.toMatch(/\b(?:NaN|Infinity|undefined)\b/);

      await selectExplorerSubject(page, 'maths', { ensureChapterList: true });

      const chapterCards = page.locator('[data-testid="explorer-chapter-card"]:visible');
      await expect(chapterCards.first()).toBeVisible();
      expect(await chapterCards.count()).toBeGreaterThanOrEqual(1);

      await chapterCards.first().click();
      const detail = page.getByTestId('explorer-chapter-detail');
      await expect(detail).toBeVisible();
      expect((await detail.innerText()).trim().length).toBeGreaterThan(0);

      await assertNoHorizontalOverflow(page);
      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA08-T2-04: interactive labs survive boundary inputs, repeated resets, and rapid clicks with 0 errors and 0 overflow', async ({
    page,
  }) => {
    test.slow();
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.explorer, { resetData: true });
      const testedLabTypes = new Set<string>();

      for (const subjectId of LAB_SCAN_SUBJECT_ORDER) {
        if (testedLabTypes.size >= 2) {
          break;
        }

        await selectExplorerSubject(page, subjectId, { ensureChapterList: true });
        const initialCards = page.locator('[data-testid="explorer-chapter-card"]:visible');
        await expect(initialCards.first()).toBeVisible();
        const limit = Math.min(await initialCards.count(), 6);

        for (let i = 0; i < limit; i += 1) {
          if (testedLabTypes.size >= 2) {
            break;
          }

          await selectExplorerSubject(page, subjectId, { ensureChapterList: true });
          const cards = page.locator('[data-testid="explorer-chapter-card"]:visible');
          await expect(cards.nth(i)).toBeVisible();
          await cards.nth(i).click();
          await settleFrames(page, 2);
          await expect(page.getByTestId('explorer-chapter-detail')).toBeVisible();

          const labs = page.locator('[data-testid="interactive-lab"]:visible');
          const labCount = await labs.count();
          for (let labIdx = 0; labIdx < labCount; labIdx += 1) {
            const lab = labs.nth(labIdx);
            const candidateType = ((await lab.getAttribute('data-lab-type')) ?? '').trim();
            if (candidateType.length > 0 && !testedLabTypes.has(candidateType)) {
              const verifiedType = await stressTestInteractiveLab(page, lab);
              testedLabTypes.add(verifiedType);
              if (testedLabTypes.size >= 2) {
                break;
              }
            }
          }
        }
      }

      expect(
        testedLabTypes.size,
        'Expected at least 1 interactive lab discovered and stress-tested across 4e Explorer chapters',
      ).toBeGreaterThanOrEqual(1);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA08-T2-05: explorer chapter details with SVG figures render valid local <svg> with 0 broken images and 0 eval errors', async ({
    page,
  }) => {
    test.slow();
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.explorer, { resetData: true });
      let diagramChaptersFound = 0;
      let totalDiagramSvgs = 0;

      for (const subjectId of SVG_SCAN_SUBJECT_ORDER) {
        if (diagramChaptersFound >= 2) {
          break;
        }

        await selectExplorerSubject(page, subjectId, { ensureChapterList: true });
        const initialCards = page.locator('[data-testid="explorer-chapter-card"]:visible');
        await expect(initialCards.first()).toBeVisible();
        const limit = Math.min(await initialCards.count(), 6);

        for (let i = 0; i < limit; i += 1) {
          if (diagramChaptersFound >= 2) {
            break;
          }

          await selectExplorerSubject(page, subjectId, { ensureChapterList: true });
          const cards = page.locator('[data-testid="explorer-chapter-card"]:visible');
          await expect(cards.nth(i)).toBeVisible();
          await cards.nth(i).click();
          await settleFrames(page, 2);

          const detail = page.getByTestId('explorer-chapter-detail');
          await expect(detail).toBeVisible();

          // Inspect every visible <img> inside chapter detail
          const imgAudit = await detail.evaluate(() => {
            const imgs = Array.from(document.querySelectorAll('[data-testid="explorer-chapter-detail"] img'));
            return imgs.map((img) => {
              const style = window.getComputedStyle(img);
              const rect = img.getBoundingClientRect();
              const visible =
                style.display !== 'none' &&
                style.visibility !== 'hidden' &&
                rect.width > 0 &&
                rect.height > 0;
              return {
                visible,
                complete: (img as HTMLImageElement).complete,
                naturalWidth: (img as HTMLImageElement).naturalWidth,
                src: (img as HTMLImageElement).currentSrc || img.getAttribute('src') || '',
              };
            });
          });

          for (const imgInfo of imgAudit) {
            if (!imgInfo.visible) {
              continue;
            }
            expect(imgInfo.complete, `Broken <img> detected: ${imgInfo.src}`).toBe(true);
            expect(imgInfo.naturalWidth, `Zero-width <img> detected: ${imgInfo.src}`).toBeGreaterThan(0);
            expect(
              isLocalOrInternalUrl(imgInfo.src),
              `External <img> src detected in Explorer chapter detail: ${imgInfo.src}`,
            ).toBe(true);
          }

          // Inspect genuine geometric diagram <svg> (>= 40x40 + geometric primitives + 0 external URLs)
          const svgAudit = await detail.evaluate(() => {
            const svgs = Array.from(
              document.querySelectorAll('[data-testid="explorer-chapter-detail"] svg'),
            );
            const results: Array<{
              width: number;
              height: number;
              primitiveCount: number;
              hasExternalUrl: boolean;
            }> = [];

            for (const svg of svgs) {
              const style = window.getComputedStyle(svg);
              if (style.display === 'none' || style.visibility === 'hidden') {
                continue;
              }
              const rect = svg.getBoundingClientRect();
              const primitiveCount = svg.querySelectorAll(
                'path, circle, rect, line, polygon, polyline, ellipse',
              ).length;
              const htmlWithoutXmlNs = svg.outerHTML
                .replace(/xmlns(?::[a-z0-9_-]+)?="https?:\/\/www\.w3\.org\/[^"]*"/gi, '')
                .replace(/xmlns(?::[a-z0-9_-]+)?='https?:\/\/www\.w3\.org\/[^']*'/gi, '');
              results.push({
                width: rect.width,
                height: rect.height,
                primitiveCount,
                hasExternalUrl: /https?:\/\//i.test(htmlWithoutXmlNs),
              });
            }
            return results;
          });

          let chapterDiagramCount = 0;
          for (const item of svgAudit) {
            expect(
              item.hasExternalUrl,
              'Explorer <svg> must contain zero external URLs',
            ).toBe(false);
            if (item.width >= 40 && item.height >= 40 && item.primitiveCount >= 1) {
              chapterDiagramCount += 1;
            }
          }

          if (chapterDiagramCount > 0) {
            diagramChaptersFound += 1;
            totalDiagramSvgs += chapterDiagramCount;
          }
        }
      }

      expect(
        totalDiagramSvgs,
        'Expected at least 1 genuine geometric diagram <svg> (>= 40x40) across 4e Explorer chapters',
      ).toBeGreaterThanOrEqual(1);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });
});

test.describe('Tier 2 — FA09: Language Ateliers (FR/EN/ES) & Audio/IPA Fallback', () => {
  test('FA09-T2-01: speechSynthesis=undefined fallback keeps audio-transcript & audio-ipa visible and fails playback gracefully', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      await disableWebSpeech(page);
      netGuard = await openApp(page, ROUTES.langues, { resetData: true });

      const speechType = await page.evaluate(() => typeof window.speechSynthesis);
      expect(speechType).toBe('undefined');

      const audioTab = page.getByTestId('lang-tab-audio');
      await audioTab.scrollIntoViewIfNeeded();
      await audioTab.click();

      const transcript = page.getByTestId('audio-transcript').first();
      const ipa = page.getByTestId('audio-ipa').first();
      const playBtn = page.getByTestId('audio-play-btn').first();

      await expect(transcript).toBeVisible();
      await expect(ipa).toBeVisible();
      await expect(playBtn).toBeVisible();

      expect((await transcript.innerText()).trim().length).toBeGreaterThan(0);
      expect((await ipa.innerText()).trim().length).toBeGreaterThan(0);

      if (await playBtn.isEnabled()) {
        await playBtn.click();
        await playBtn.click();
      }
      await settleFrames(page, 4);

      await expect(transcript).toBeVisible();
      await expect(ipa).toBeVisible();
      expect((await transcript.innerText()).trim().length).toBeGreaterThan(0);
      expect((await ipa.innerText()).trim().length).toBeGreaterThan(0);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA09-T2-02: empty speechSynthesis.getVoices()=[] handles playback cleanly while preserving transcript & IPA', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      await page.addInitScript(() => {
        const emptySpeechStub = {
          speaking: false,
          pending: false,
          paused: false,
          onvoiceschanged: null,
          getVoices: () => [],
          speak: () => undefined,
          cancel: () => undefined,
          pause: () => undefined,
          resume: () => undefined,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
          dispatchEvent: () => false,
        };
        try {
          Object.defineProperty(window, 'speechSynthesis', {
            value: emptySpeechStub,
            configurable: true,
            writable: true,
          });
        } catch {
          // Ignore if non-configurable
        }
        if (typeof window.SpeechSynthesisUtterance === 'undefined') {
          class StubUtterance {
            public text: string;
            public lang = '';
            public rate = 1;
            public pitch = 1;
            public volume = 1;
            public voice: SpeechSynthesisVoice | null = null;
            public constructor(text = '') {
              this.text = text;
            }
          }
          try {
            Object.defineProperty(window, 'SpeechSynthesisUtterance', {
              value: StubUtterance,
              configurable: true,
              writable: true,
            });
          } catch {
            // Ignore if non-configurable
          }
        }
      });

      netGuard = await openApp(page, ROUTES.langues, { resetData: true });

      const voiceCount = await page.evaluate(() => window.speechSynthesis.getVoices().length);
      expect(voiceCount).toBe(0);

      const audioTab = page.getByTestId('lang-tab-audio');
      await audioTab.scrollIntoViewIfNeeded();
      await audioTab.click();

      const transcript = page.getByTestId('audio-transcript').first();
      const ipa = page.getByTestId('audio-ipa').first();
      const playBtn = page.getByTestId('audio-play-btn').first();

      await expect(transcript).toBeVisible();
      await expect(ipa).toBeVisible();
      await expect(playBtn).toBeVisible();

      expect((await transcript.innerText()).trim().length).toBeGreaterThan(0);
      expect((await ipa.innerText()).trim().length).toBeGreaterThan(0);

      if (await playBtn.isEnabled()) {
        await playBtn.click();
      }
      await settleFrames(page, 4);

      await expect(transcript).toBeVisible();
      await expect(ipa).toBeVisible();
      expect((await transcript.innerText()).trim().length).toBeGreaterThan(0);
      expect((await ipa.innerText()).trim().length).toBeGreaterThan(0);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA09-T2-03: empty and whitespace-only submissions in verbs/grammar/writing drills do not crash', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.langues, { resetData: true });

      const drillSteps: ReadonlyArray<{ lang: LanguageCode; tabId: LanguageTabId }> = [
        { lang: 'en', tabId: 'verbs' },
        { lang: 'en', tabId: 'grammar' },
        { lang: 'en', tabId: 'writing' },
        // F09: lang-tab-conjugation is visible in FR/ES (hidden on default EN)
        { lang: 'fr', tabId: 'conjugation' },
        { lang: 'en', tabId: 'vocab' },
      ];

      const languesView = page.getByTestId('langues-view');
      let currentLang: LanguageCode = 'en';
      let testedEmptyDrillCount = 0;

      for (const { lang, tabId } of drillSteps) {
        if (lang !== currentLang) {
          await selectAtelierLanguage(languesView, lang);
          currentLang = lang;
        }
        const tab = page.getByTestId(`lang-tab-${tabId}`);
        await tab.scrollIntoViewIfNeeded();
        await expect(tab).toBeVisible();
        await tab.click();
        await settleFrames(page, 3);

        const editableFields = languesView.locator(
          'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="button"]):not([type="submit"]):not([type="range"]):not([type="file"]):not([type="date"]):not([type="color"]):visible:enabled, textarea:visible:enabled',
        );
        const fieldCount = await editableFields.count();
        if (fieldCount === 0) {
          continue;
        }

        const field = editableFields.first();
        const submitCandidate = languesView
          .locator('button:visible:not([data-testid^="lang-tab-"])')
          .filter({
            hasText:
              /v[ée]rifier|valider|corriger|soumettre|tester|envoyer|auto-[ée]valuer|enregistrer|\bok\b/i,
          })
          .first();

        for (const blankSample of ['', '   ']) {
          if (!(await field.isVisible()) || !(await field.isEnabled())) {
            break;
          }
          const fieldType = ((await field.getAttribute('type')) ?? '').toLowerCase();
          if (fieldType === 'number' && blankSample.length > 0) {
            await field.click();
            await field.fill('');
            await page.keyboard.type(blankSample);
          } else {
            await field.fill(blankSample);
          }

          if ((await submitCandidate.count()) > 0 && (await submitCandidate.isVisible())) {
            if (await submitCandidate.isEnabled()) {
              await submitCandidate.click();
              await settleFrames(page, 3);
            }
          } else {
            await field.press('Enter');
            await settleFrames(page, 3);
          }

          await expect(languesView).toBeVisible();
          const viewText = (await languesView.innerText()).trim();
          expect(viewText.length).toBeGreaterThan(0);
          expect(viewText).not.toMatch(/\b(?:NaN|Infinity|undefined)\b/);
        }

        testedEmptyDrillCount += 1;
      }

      expect(
        testedEmptyDrillCount,
        'Expected at least 1 language atelier drill tab with an editable text input/textarea tested for empty/whitespace submissions',
      ).toBeGreaterThanOrEqual(1);

      await assertNoHorizontalOverflow(page);
      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA09-T2-04: rapid cycling across per-language visible atelier tabs (EN/ES/FR) keeps UI responsive with 0 errors', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.langues, { resetData: true });
      const languesView = page.getByTestId('langues-view');
      await expect(languesView).toBeVisible();

      // F09: cycle per-language visible tabs across EN (5), ES (5), and FR (4)
      for (const lang of ['en', 'es', 'fr'] as const) {
        await selectAtelierLanguage(languesView, lang);

        for (const hiddenTabId of HIDDEN_LANGUAGE_TABS[lang]) {
          await expect(page.getByTestId(`lang-tab-${hiddenTabId}`)).toHaveCount(0);
        }

        const visibleTabs = VISIBLE_LANGUAGE_TABS[lang];
        const reverseTabs = [...visibleTabs].reverse();
        for (const tabId of [...visibleTabs, ...reverseTabs]) {
          const tab = page.getByTestId(`lang-tab-${tabId}`);
          await tab.scrollIntoViewIfNeeded();
          await expect(tab).toBeVisible();
          await tab.click();
          await expect(tab).toHaveAttribute('aria-pressed', 'true');
        }
      }

      // Return to EN for audio (transcript + IPA) and irregular verbs checks
      await selectAtelierLanguage(languesView, 'en');
      await expect(page.getByTestId('lang-tab-conjugation')).toHaveCount(0);

      const audioTab = page.getByTestId('lang-tab-audio');
      await audioTab.scrollIntoViewIfNeeded();
      await expect(audioTab).toBeVisible();
      await audioTab.click();
      const transcript = page.getByTestId('audio-transcript').first();
      const ipa = page.getByTestId('audio-ipa').first();
      await expect(transcript).toBeVisible();
      await expect(ipa).toBeVisible();
      expect((await transcript.innerText()).trim().length).toBeGreaterThan(0);
      expect((await ipa.innerText()).trim().length).toBeGreaterThan(0);

      const verbsTab = page.getByTestId('lang-tab-verbs');
      await verbsTab.scrollIntoViewIfNeeded();
      await expect(verbsTab).toBeVisible();
      await verbsTab.click();
      expect((await languesView.innerText()).trim().length).toBeGreaterThan(0);

      await assertNoHorizontalOverflow(page);
      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA09-T2-05: settings-speech-rate min/max boundary values persist across reload and keep #/langues audio functional', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    type SpeechRateControlMeta =
      | { kind: 'select'; control: Locator; minVal: string; maxVal: string }
      | { kind: 'input'; control: Locator; minVal: string; maxVal: string }
      | {
          kind: 'radio';
          root: Locator;
          minIndex: number;
          maxIndex: number;
          minVal: string;
          maxVal: string;
        }
      | {
          kind: 'buttons';
          root: Locator;
          minIndex: number;
          maxIndex: number;
          minVal: string;
          maxVal: string;
        };

    const parseSpeechRateNumber = (raw: string): number => {
      const normalized = raw.replace(',', '.');
      const match = /\d+(?:\.\d+)?/.exec(normalized);
      return match && match[0] !== undefined ? Number.parseFloat(match[0]) : Number.NaN;
    };

    const resolveSpeechRateControl = async (): Promise<SpeechRateControlMeta> => {
      const root = page.getByTestId('settings-speech-rate');
      await expect(root).toBeVisible();

      const rootTag = await root.evaluate((el) => el.tagName.toUpperCase());
      const rootType = ((await root.getAttribute('type')) ?? '').toLowerCase();

      // 1. Native <select>
      const nestedSelect = root.locator('select:visible').first();
      if (rootTag === 'SELECT' || (await nestedSelect.count()) > 0) {
        const control = rootTag === 'SELECT' ? root : nestedSelect;
        await expect(control).toBeVisible();
        const bounds = await control.evaluate(
          (el: Element): { minVal: string; maxVal: string; optionCount: number } => {
            if (!(el instanceof HTMLSelectElement) || el.options.length === 0) {
              return { minVal: '', maxVal: '', optionCount: 0 };
            }
            const enabledOpts = Array.from(el.options).filter((opt) => !opt.disabled);
            const first = enabledOpts[0]?.value ?? el.options[0]?.value ?? '';
            const last =
              enabledOpts[enabledOpts.length - 1]?.value ??
              el.options[el.options.length - 1]?.value ??
              '';
            return { minVal: first.trim(), maxVal: last.trim(), optionCount: enabledOpts.length };
          },
        );
        expect(
          bounds.optionCount,
          'Expected >= 2 enabled options in settings-speech-rate <select>',
        ).toBeGreaterThanOrEqual(2);
        return { kind: 'select', control, minVal: bounds.minVal, maxVal: bounds.maxVal };
      }

      // 2. Range / number / text <input> (explicitly excluding radio/checkbox/hidden)
      const nestedInput = root
        .locator(
          'input:not([type="radio"]):not([type="checkbox"]):not([type="hidden"]):visible',
        )
        .first();
      const isDirectValueInput =
        rootTag === 'INPUT' && rootType !== 'radio' && rootType !== 'checkbox' && rootType !== 'hidden';
      if (isDirectValueInput || (await nestedInput.count()) > 0) {
        const control = isDirectValueInput ? root : nestedInput;
        await expect(control).toBeVisible();
        const minAttr = await control.getAttribute('min');
        const maxAttr = await control.getAttribute('max');
        const minVal = minAttr?.trim() || '0.75';
        const maxVal = maxAttr?.trim() || '1.25';
        return { kind: 'input', control, minVal, maxVal };
      }

      // 3. Radio input group
      const radios = root.locator('input[type="radio"]:enabled');
      if ((await radios.count()) >= 2) {
        const tokens = await root.evaluate((el: Element): string[] => {
          const inputs = Array.from(el.querySelectorAll<HTMLInputElement>('input[type="radio"]')).filter(
            (input) => !input.disabled,
          );
          return inputs.map((input) => {
            const label = input.closest('label');
            const labelText = label ? label.innerText.trim() : '';
            return (input.value || labelText).trim();
          });
        });
        expect(tokens.length, 'Expected >= 2 enabled radio options in settings-speech-rate').toBeGreaterThanOrEqual(2);
        const firstVal = tokens[0] ?? '';
        const lastIdx = tokens.length - 1;
        const lastVal = tokens[lastIdx] ?? '';
        return {
          kind: 'radio',
          root,
          minIndex: 0,
          maxIndex: lastIdx,
          minVal: firstVal,
          maxVal: lastVal,
        };
      }

      // 4. Segmented button / [role="radio"] group
      const buttons = root.locator('button:visible:enabled, [role="radio"]:visible:enabled');
      const btnCount = await buttons.count();
      expect(
        btnCount,
        'Expected settings-speech-rate to render <select>, <input>, radio group, or >= 2 segmented buttons',
      ).toBeGreaterThanOrEqual(2);
      const btnTokens: string[] = [];
      for (let i = 0; i < btnCount; i += 1) {
        const btn = buttons.nth(i);
        const dataVal =
          (await btn.getAttribute('data-value')) ?? (await btn.getAttribute('value')) ?? '';
        const label = dataVal.trim().length > 0 ? dataVal.trim() : (await btn.innerText()).trim();
        btnTokens.push(label);
      }
      const firstVal = btnTokens[0] ?? '';
      const lastIdx = btnTokens.length - 1;
      const lastVal = btnTokens[lastIdx] ?? '';
      return {
        kind: 'buttons',
        root,
        minIndex: 0,
        maxIndex: lastIdx,
        minVal: firstVal,
        maxVal: lastVal,
      };
    };

    const readActiveSpeechRate = async (
      meta: SpeechRateControlMeta,
      expectedActiveSig: string | null,
    ): Promise<string | null> => {
      if (meta.kind === 'select') {
        return (await meta.control.inputValue()).trim();
      }
      if (meta.kind === 'input') {
        return (await readInputOrText(meta.control)).trim();
      }
      if (meta.kind === 'radio') {
        return meta.root.evaluate((el: Element): string | null => {
          const checked = el.querySelector<HTMLInputElement>('input[type="radio"]:checked');
          if (checked === null) {
            return null;
          }
          const label = checked.closest('label');
          const labelText = label ? label.innerText.trim() : '';
          return (checked.value || labelText).trim();
        });
      }
      return meta.root.evaluate((el: Element, activeSig: string | null): string | null => {
        const btns = Array.from(el.querySelectorAll<HTMLElement>('button, [role="radio"]')).filter(
          (btn) => {
            const style = window.getComputedStyle(btn);
            const rect = btn.getBoundingClientRect();
            return (
              style.display !== 'none' &&
              style.visibility !== 'hidden' &&
              rect.width > 0 &&
              rect.height > 0
            );
          },
        );
        const readBtnToken = (btn: HTMLElement): string =>
          (btn.getAttribute('data-value') ?? btn.getAttribute('value') ?? btn.innerText).trim();

        for (const btn of btns) {
          if (
            btn.getAttribute('aria-pressed') === 'true' ||
            btn.getAttribute('aria-checked') === 'true' ||
            btn.getAttribute('data-active') === 'true' ||
            btn.getAttribute('data-state') === 'active' ||
            btn.getAttribute('data-selected') === 'true'
          ) {
            return readBtnToken(btn);
          }
        }

        const sigs = btns.map((btn) => {
          const st = window.getComputedStyle(btn);
          return `${st.backgroundColor}|${st.color}|${st.fontWeight}|${btn.className}`;
        });

        if (btns.length >= 3) {
          const counts = new Map<string, number>();
          for (const sig of sigs) {
            counts.set(sig, (counts.get(sig) ?? 0) + 1);
          }
          const uniqueIndices: number[] = [];
          for (let idx = 0; idx < sigs.length; idx += 1) {
            const sig = sigs[idx];
            if (sig !== undefined && counts.get(sig) === 1) {
              uniqueIndices.push(idx);
            }
          }
          const soleIdx = uniqueIndices[0];
          if (uniqueIndices.length === 1 && soleIdx !== undefined) {
            const activeBtn = btns[soleIdx];
            if (activeBtn !== undefined) {
              return readBtnToken(activeBtn);
            }
          }
        }

        if (btns.length === 2 && activeSig !== null) {
          const firstSig = sigs[0];
          const secondSig = sigs[1];
          if (firstSig !== secondSig) {
            if (firstSig === activeSig && btns[0] !== undefined) {
              return readBtnToken(btns[0]);
            }
            if (secondSig === activeSig && btns[1] !== undefined) {
              return readBtnToken(btns[1]);
            }
          }
        }

        return null;
      }, expectedActiveSig);
    };

    try {
      netGuard = await openApp(page, ROUTES.settings, { resetData: true });

      const initialMeta = await resolveSpeechRateControl();
      const initialMinNum = parseSpeechRateNumber(initialMeta.minVal);
      const initialMaxNum = parseSpeechRateNumber(initialMeta.maxVal);
      if (Number.isFinite(initialMinNum) && Number.isFinite(initialMaxNum)) {
        expect(
          initialMinNum,
          `Expected distinct min/max speech rates, got min="${initialMeta.minVal}" max="${initialMeta.maxVal}"`,
        ).not.toBe(initialMaxNum);
      } else {
        expect(
          initialMeta.minVal,
          `Expected distinct min/max speech rates, got min="${initialMeta.minVal}" max="${initialMeta.maxVal}"`,
        ).not.toBe(initialMeta.maxVal);
      }

      const applyAndVerifySpeechRate = async (target: 'min' | 'max'): Promise<void> => {
        const meta = await resolveSpeechRateControl();
        const desired = target === 'min' ? meta.minVal : meta.maxVal;
        let clickedStyleSig: string | null = null;

        if (meta.kind === 'select') {
          await meta.control.selectOption(desired);
        } else if (meta.kind === 'input') {
          await meta.control.fill(desired);
          await meta.control.dispatchEvent('input');
          await meta.control.dispatchEvent('change');
          await meta.control.blur();
        } else if (meta.kind === 'radio') {
          const targetIdx = target === 'min' ? meta.minIndex : meta.maxIndex;
          const radio = meta.root.locator('input[type="radio"]:enabled').nth(targetIdx);
          if (await radio.isVisible()) {
            await radio.check();
          } else {
            await radio.check({ force: true });
          }
        } else {
          const targetIdx = target === 'min' ? meta.minIndex : meta.maxIndex;
          const btn = meta.root
            .locator('button:visible:enabled, [role="radio"]:visible:enabled')
            .nth(targetIdx);
          await btn.click();
          await settleFrames(page, 2);
          clickedStyleSig = await btn.evaluate((el) => {
            const st = window.getComputedStyle(el);
            return `${st.backgroundColor}|${st.color}|${st.fontWeight}|${el.className}`;
          });
        }

        // Allow any debounced IndexedDB settings write to settle without waitForTimeout
        await settleFrames(page, 18);

        await page.reload({ waitUntil: 'domcontentloaded' });
        await expect(page.getByTestId('settings-view')).toBeVisible();

        const afterMeta = await resolveSpeechRateControl();
        await expect
          .poll(
            async () => {
              const actualRaw = await readActiveSpeechRate(afterMeta, clickedStyleSig);
              if (actualRaw === null || actualRaw.length === 0) {
                return false;
              }
              const actualNum = parseSpeechRateNumber(actualRaw);
              const desiredNum = parseSpeechRateNumber(desired);
              if (Number.isFinite(actualNum) && Number.isFinite(desiredNum)) {
                return Math.abs(actualNum - desiredNum) < 0.01;
              }
              return actualRaw === desired;
            },
            {
              message: `Expected settings-speech-rate to persist "${desired}" (${target}) across reload`,
            },
          )
          .toBe(true);
      };

      await applyAndVerifySpeechRate('min');
      await applyAndVerifySpeechRate('max');

      await navigateByHash(page, ROUTES.langues);
      const audioTab = page.getByTestId('lang-tab-audio');
      await audioTab.scrollIntoViewIfNeeded();
      await audioTab.click();

      const transcript = page.getByTestId('audio-transcript').first();
      const ipa = page.getByTestId('audio-ipa').first();
      const playBtn = page.getByTestId('audio-play-btn').first();
      await expect(transcript).toBeVisible();
      await expect(ipa).toBeVisible();
      await expect(playBtn).toBeVisible();
      if (await playBtn.isEnabled()) {
        await playBtn.click();
      }
      await settleFrames(page, 3);

      await assertNoHorizontalOverflow(page);
      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });
});

test.describe('Tier 2 — FA10: Voluntary Contrôle Blanc (/20 Opt-In Isolation)', () => {
  test('FA10-T2-01: submitting Contrôle blanc unanswered produces valid low /20 score without NaN or crash', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.controleBlanc, { resetData: true });

      await startFirstControleBlanc(page);
      const scoreText = await submitControleBlanc(page);

      const numericScore = parseScore20Value(scoreText);
      expect(numericScore).toBeGreaterThanOrEqual(0);
      expect(numericScore).toBeLessThanOrEqual(5);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA10-T2-02: navigating away mid-Contrôle blanc leaves no blocking modal or lock on Home or Explorer', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.controleBlanc, { resetData: true });

      await startFirstControleBlanc(page);

      const onDialog = (dialog: Dialog): void => {
        void dialog.accept();
      };
      page.on('dialog', onDialog);
      try {
        await navigateByHash(page, ROUTES.home);
      } finally {
        page.off('dialog', onDialog);
      }

      await expect(page.getByTestId('home-launch-btn')).toBeVisible();
      const initialNotebookState = await getNotebookToggleState(page);
      const toggledState = await setNotebookToggle(page, !initialNotebookState);
      expect(toggledState).toBe(!initialNotebookState);
      await assertZeroDailyScore20(page);

      await navigateByHash(page, ROUTES.explorer);
      await selectExplorerSubject(page, 'maths', { ensureChapterList: true });
      const firstChapter = page.locator('[data-testid="explorer-chapter-card"]:visible').first();
      await expect(firstChapter).toBeVisible();
      await firstChapter.click();
      await expect(page.getByTestId('explorer-chapter-detail')).toBeVisible();

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA10-T2-03: obtaining /20 score in #/controle-blanc leaks ZERO /20 into #/, #/session, and #/progress', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.controleBlanc, { resetData: true });

      await startFirstControleBlanc(page);
      const scoreText = await submitControleBlanc(page);
      const numericScore = parseScore20Value(scoreText);
      expect(numericScore).toBeGreaterThanOrEqual(0);
      expect(numericScore).toBeLessThanOrEqual(20);

      await navigateByHash(page, ROUTES.home);
      await assertZeroDailyScore20(page);

      await page.getByTestId('home-launch-btn').click();
      await expect(page.getByTestId('session-player')).toBeVisible();
      await assertZeroDailyScore20(page, 'session-player', { excludeQuestionPrompt: true });

      await interactWithCurrentCard(page, { stopAfterSubmit: true });
      await assertZeroDailyScore20(page, 'session-player', { excludeQuestionPrompt: true });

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

  test('FA10-T2-04: reloading #/controle-blanc preserves 4e DST/IE list with 0 external requests', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.controleBlanc, { resetData: true });

      const readDstIds = async (): Promise<string[]> => {
        const cards = page.getByTestId('controle-blanc-card');
        await expect(cards.first()).toBeVisible();
        const count = await cards.count();
        const ids: string[] = [];
        for (let i = 0; i < count; i += 1) {
          const dstId = ((await cards.nth(i).getAttribute('data-dst-id')) ?? '').trim();
          expect(dstId.length, 'Expected non-empty data-dst-id on controle-blanc-card').toBeGreaterThan(0);
          ids.push(dstId);
        }
        return ids;
      };

      const beforeIds = await readDstIds();
      expect(beforeIds.length).toBeGreaterThanOrEqual(1);

      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('controle-blanc-view')).toBeVisible();

      const afterIds = await readDstIds();
      expect(afterIds).toEqual(beforeIds);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA10-T2-05: completing Contrôle blanc on narrow mobile viewport (390x844) renders score20 with zero overflow', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      await page.setViewportSize({ width: 390, height: 844 });
      netGuard = await openApp(page, ROUTES.controleBlanc, { resetData: true });

      await settleFrames(page, 3);
      await assertNoHorizontalOverflow(page);

      await startFirstControleBlanc(page);
      await settleFrames(page, 3);
      await assertNoHorizontalOverflow(page);

      const scoreText = await submitControleBlanc(page);
      const numericScore = parseScore20Value(scoreText);
      expect(numericScore).toBeGreaterThanOrEqual(0);
      expect(numericScore).toBeLessThanOrEqual(20);

      await settleFrames(page, 3);
      await assertNoHorizontalOverflow(page);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });
});
