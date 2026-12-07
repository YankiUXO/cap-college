import { expect, test as base } from '@playwright/test';
import type { BrowserContext, Locator, Page } from '@playwright/test';
import {
  ROUTES,
  assertNoHorizontalOverflow,
  assertZeroDailyScore20,
  navigateByHash,
  navigateViaUi,
  openApp,
  readInputOrText,
} from './helpers/app';
import {
  attachRuntimeErrorGuard,
  attachZeroExternalNetworkGuard,
  isLocalOrInternalUrl,
} from './helpers/network';
import type { RuntimeErrorGuard, ZeroExternalNetworkGuard } from './helpers/network';
import {
  completeFullSession,
  triggerOverconfidentMistakes,
} from './helpers/session-driver';
import {
  applySyncCode,
  assertNoXssOrPrototypePollution,
  clearParentPin,
  configureParentPin,
  exportJsonBackup,
  exportParentHtmlReport,
  generateSyncCodeAndQr,
  openBlockerAndSearch,
  scheduleExam,
  unlockParentWithPin,
  uploadJsonFile,
} from './helpers/sync-parent';
import {
  createCustom4eClassPack,
  createV5LegacyBackup,
  createV9LegacyBackup,
  futureDateIso,
} from './fixtures/test-data';

interface DeviceBContext {
  context: BrowserContext;
  page: Page;
  runtimeGuard: RuntimeErrorGuard;
  networkGuard: ZeroExternalNetworkGuard;
}

interface ParentSyncFixtures {
  runtimeGuard: RuntimeErrorGuard;
  networkGuard: ZeroExternalNetworkGuard;
  deviceB: DeviceBContext;
}

const test = base.extend<ParentSyncFixtures>({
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
  deviceB: async ({ browser, baseURL, viewport, isMobile, hasTouch }, use) => {
    const context = await browser.newContext({
      baseURL: baseURL ?? 'http://127.0.0.1:4173',
      ...(viewport !== null ? { viewport } : {}),
      ...(isMobile !== undefined ? { isMobile } : {}),
      ...(hasTouch !== undefined ? { hasTouch } : {}),
      locale: 'fr-FR',
      timezoneId: 'Europe/Paris',
      serviceWorkers: 'allow',
      acceptDownloads: true,
    });
    context.setDefaultTimeout(15_000);
    context.setDefaultNavigationTimeout(20_000);

    let runtimeGuard: RuntimeErrorGuard | null = null;
    let networkGuard: ZeroExternalNetworkGuard | null = null;
    try {
      const pageB = await context.newPage();
      runtimeGuard = attachRuntimeErrorGuard(pageB);
      networkGuard = await attachZeroExternalNetworkGuard(pageB);
      await use({ context, page: pageB, runtimeGuard, networkGuard });
    } finally {
      if (networkGuard !== null) {
        await networkGuard.detach();
      }
      if (runtimeGuard !== null) {
        runtimeGuard.detach();
      }
      await context.close();
    }
  },
});

const IN_PROGRESS_STATUS_REGEX =
  /(?:en\s+cours|chargement(?!\s+(?:termin[ée]|r[ée]ussi|effectu[ée]))|patiente[zr]|loading|(?:\.\.\.|…)\s*$)/i;

async function resolveSpeechRateFormControl(container: Locator): Promise<Locator> {
  const tagName = await container.evaluate((el) => el.tagName.toUpperCase());
  if (tagName === 'INPUT' || tagName === 'SELECT') {
    return container;
  }
  const nested = container.locator('input:not([type="hidden"]):visible, select:visible').first();
  await expect(nested).toBeVisible();
  return nested;
}

async function readSpeechRateValue(container: Locator): Promise<number> {
  const control = await resolveSpeechRateFormControl(container);
  const raw = (await control.inputValue()).trim().replace(',', '.');
  return Number.parseFloat(raw);
}

async function setSpeechRateControl(container: Locator, preferredRate: number): Promise<number> {
  const control = await resolveSpeechRateFormControl(container);

  const meta = await control.evaluate((el) => {
    if (el instanceof HTMLSelectElement) {
      const options = Array.from(el.options)
        .map((opt) => ({
          raw: opt.value,
          num: Number.parseFloat(opt.value.replace(',', '.')),
        }))
        .filter((entry) => Number.isFinite(entry.num));
      return { kind: 'select' as const, current: el.value, options };
    }
    if (el instanceof HTMLInputElement) {
      const minRaw = el.min !== '' ? Number.parseFloat(el.min) : 0.5;
      const maxRaw = el.max !== '' ? Number.parseFloat(el.max) : 2.0;
      const stepRaw = el.step !== '' && el.step !== 'any' ? Number.parseFloat(el.step) : 0.1;
      return {
        kind: 'input' as const,
        current: el.value,
        min: Number.isFinite(minRaw) ? minRaw : 0.5,
        max: Number.isFinite(maxRaw) ? maxRaw : 2.0,
        step: Number.isFinite(stepRaw) && stepRaw > 0 ? stepRaw : 0.1,
      };
    }
    return { kind: 'other' as const, current: '' };
  });

  if (meta.kind === 'select') {
    const exact = meta.options.find((opt) => Math.abs(opt.num - preferredRate) < 0.02);
    const alternate = meta.options.find((opt) => opt.raw !== meta.current);
    const chosen = exact ?? alternate ?? meta.options[0];
    if (chosen === undefined) {
      throw new Error('No numeric speech rate option found in select');
    }
    await control.selectOption(chosen.raw);
    return chosen.num;
  }

  if (meta.kind === 'input') {
    const clamped = Math.min(meta.max, Math.max(meta.min, preferredRate));
    const maxStepIndex = Math.max(0, Math.floor((meta.max - meta.min) / meta.step + 1e-9));
    const rawStepIndex = Math.round((clamped - meta.min) / meta.step);
    let targetStepIndex = Math.min(maxStepIndex, Math.max(0, rawStepIndex));
    let target = Math.min(
      meta.max,
      Math.max(meta.min, Number((meta.min + targetStepIndex * meta.step).toFixed(2))),
    );
    const currentNum = Number.parseFloat(meta.current.replace(',', '.'));
    if (Number.isFinite(currentNum) && Math.abs(currentNum - target) < 0.01) {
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
    await control.fill(String(target));
    await control.dispatchEvent('input');
    await control.dispatchEvent('change');
    await control.blur();
    return target;
  }

  throw new Error('Unsupported settings-speech-rate control');
}

async function isCheckboxLikeChecked(locator: Locator): Promise<boolean> {
  return locator.evaluate((el) => {
    if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) {
      return el.checked;
    }
    const ariaChecked = el.getAttribute('aria-checked');
    if (ariaChecked === 'true') {
      return true;
    }
    if (ariaChecked === 'false') {
      return false;
    }
    const ariaPressed = el.getAttribute('aria-pressed');
    if (ariaPressed === 'true') {
      return true;
    }
    if (ariaPressed === 'false') {
      return false;
    }
    const nestedInput = el.querySelector<HTMLInputElement>(
      'input[type="checkbox"], input[type="radio"]',
    );
    if (nestedInput !== null) {
      return nestedInput.checked;
    }
    return false;
  });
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

async function snapshotVisibleStatusText(locator: Locator): Promise<string> {
  if ((await locator.count()) === 0 || !(await locator.first().isVisible())) {
    return '';
  }
  return (await locator.first().innerText()).trim();
}

async function snapshotVisibleStatusTexts(
  page: Page,
  testIds: readonly string[],
): Promise<Record<string, readonly string[]>> {
  const baseline: Record<string, readonly string[]> = {};
  for (const testId of testIds) {
    const candidates = page.getByTestId(testId);
    const count = await candidates.count();
    const visibleTexts: string[] = [];
    for (let i = 0; i < count; i += 1) {
      if (i >= (await candidates.count())) {
        break;
      }
      const candidate = candidates.nth(i);
      if (await candidate.isVisible()) {
        const text = (await candidate.innerText()).trim();
        if (text.length > 0) {
          visibleTexts.push(text);
        }
      }
    }
    baseline[testId] = visibleTexts;
  }
  return baseline;
}

async function waitForSettledStatusText(locator: Locator, previousText = ''): Promise<string> {
  await expect(locator).toBeVisible();
  let finalText = '';
  await expect
    .poll(async () => {
      const text = (await locator.innerText()).trim();
      if (text.length === 0) {
        return false;
      }
      if (previousText.length > 0 && text === previousText) {
        return false;
      }
      if (IN_PROGRESS_STATUS_REGEX.test(text)) {
        return false;
      }
      finalText = text;
      return true;
    })
    .toBe(true);
  return finalText;
}

async function waitForAnySettledStatusText(
  page: Page,
  testIds: readonly string[],
  previousTextByTestId: Readonly<Record<string, readonly string[]>> = {},
): Promise<string> {
  let settledText = '';
  await expect
    .poll(async () => {
      for (const testId of testIds) {
        const baseline = previousTextByTestId[testId] ?? [];
        const candidates = page.getByTestId(testId);
        const count = await candidates.count();
        for (let i = 0; i < count; i += 1) {
          if (i >= (await candidates.count())) {
            break;
          }
          const candidate = candidates.nth(i);
          if (!(await candidate.isVisible())) {
            continue;
          }
          const text = (await candidate.innerText()).trim();
          if (text.length === 0 || IN_PROGRESS_STATUS_REGEX.test(text)) {
            continue;
          }
          if (baseline.includes(text)) {
            continue;
          }
          settledText = text;
          return true;
        }
      }
      return false;
    })
    .toBe(true);
  return settledText;
}

function findExternalUrlsInHtml(html: string): string[] {
  const withoutXmlns = html
    .replace(/xmlns(?::[a-z0-9_-]+)?\s*=\s*"https?:\/\/www\.w3\.org\/[^"]*"/gi, '')
    .replace(/xmlns(?::[a-z0-9_-]+)?\s*=\s*'https?:\/\/www\.w3\.org\/[^']*'/gi, '');

  const httpMatches = withoutXmlns.match(/https?:\/\/[^\s"'<>()]+/gi) ?? [];
  const externalHttp = httpMatches.filter((rawUrl) => !isLocalOrInternalUrl(rawUrl));

  const protocolRelativeExternal: string[] = [];
  const attrRegex =
    /(?:href|src|action)\s*=\s*(?:"(\/\/[^"]+)"|'(\/\/[^']+)'|(\/\/[^\s"'<>`]+))/gi;
  for (const match of withoutXmlns.matchAll(attrRegex)) {
    const ref = match[1] ?? match[2] ?? match[3] ?? '';
    if (ref.length > 0 && !isLocalOrInternalUrl(`https:${ref}`)) {
      protocolRelativeExternal.push(ref);
    }
  }

  const srcsetRegex = /srcset\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'<>`]+))/gi;
  for (const match of withoutXmlns.matchAll(srcsetRegex)) {
    const srcsetValue = match[1] ?? match[2] ?? match[3] ?? '';
    for (const entry of srcsetValue.split(',')) {
      const candidateUrl = entry.trim().split(/\s+/)[0] ?? '';
      if (candidateUrl.startsWith('//') && !isLocalOrInternalUrl(`https:${candidateUrl}`)) {
        protocolRelativeExternal.push(candidateUrl);
      }
    }
  }

  const cssUrlRegex = /url\(\s*["']?(\/\/[^)"'\s]+)["']?\s*\)/gi;
  for (const match of withoutXmlns.matchAll(cssUrlRegex)) {
    const ref = match[1] ?? '';
    if (ref.length > 0 && !isLocalOrInternalUrl(`https:${ref}`)) {
      protocolRelativeExternal.push(ref);
    }
  }

  const cssImportRegex = /@import\s+(?:"(\/\/[^"]+)"|'(\/\/[^']+)')/gi;
  for (const match of withoutXmlns.matchAll(cssImportRegex)) {
    const ref = match[1] ?? match[2] ?? '';
    if (ref.length > 0 && !isLocalOrInternalUrl(`https:${ref}`)) {
      protocolRelativeExternal.push(ref);
    }
  }

  return [...externalHttp, ...protocolRelativeExternal];
}

test.describe('Tier 1 — FA11: Parent 30s Space, Optional 4-Digit PIN, Parent /20 & HTML Export', () => {
  test('T1-FA11-01: opening #/parent via UI without a configured PIN displays parent-digest directly with parent-pin-gate hidden', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    await navigateViaUi(page, 'parent');

    await expect(page.getByTestId('parent-view')).toBeVisible();
    await expect(page.getByTestId('parent-digest')).toBeVisible();
    await expect(page.getByTestId('parent-pin-gate')).toBeHidden();

    await assertNoHorizontalOverflow(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA11-02: Parent 30s digest displays all canonical sections cleanly with zero horizontal overflow', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.parent, { attachNetworkGuard: false });

    await expect(page.getByTestId('parent-digest')).toBeVisible();
    await expect(page.getByTestId('parent-regularity')).toBeVisible();
    await expect(page.getByTestId('parent-exam-readiness')).toBeVisible();
    await expect(page.getByTestId('parent-score20-estimate')).toBeVisible();
    await expect(page.getByTestId('parent-illusions-list')).toBeVisible();
    await expect(page.getByTestId('parent-help-points')).toBeVisible();
    await expect(page.getByTestId('parent-export-html-btn')).toBeVisible();
    await expect(page.getByTestId('parent-print-btn')).toBeVisible();

    expect((await page.getByTestId('parent-regularity').innerText()).trim().length).toBeGreaterThan(0);

    await assertNoHorizontalOverflow(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA11-03: after student activity, parent-score20-estimate displays explicit /20 metric strictly inside #/parent while daily views keep zero /20', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();

    await completeFullSession(page, {
      skipGuidedToTest: true,
      confidence: 'hesitant',
      assertZeroScore20: true,
    });
    await page.getByTestId('session-finish-btn').click();
    await expect(page.getByTestId('home-launch-btn')).toBeVisible();

    await navigateViaUi(page, 'parent');
    await expect(page.getByTestId('parent-digest')).toBeVisible();

    const scoreEstimate = page.getByTestId('parent-score20-estimate');
    await expect(scoreEstimate).toBeVisible();
    const numericScore20Regex =
      /(?<![\d.,-])(?:[01]?\d(?:[.,]\d+)?|20(?:[.,]0+)?)\s*(?:\/|sur)\s*20(?![\d]|[.,]\d)/i;
    let estimateText = '';
    await expect
      .poll(async () => {
        estimateText = (await scoreEstimate.innerText()).trim();
        return numericScore20Regex.test(estimateText);
      })
      .toBe(true);
    expect(
      estimateText,
      `Expected numeric /20 indicator in parent-score20-estimate, got "${estimateText}"`,
    ).toMatch(numericScore20Regex);

    await navigateByHash(page, ROUTES.home);
    await assertZeroDailyScore20(page);

    await navigateViaUi(page, 'progress');
    await assertZeroDailyScore20(page, 'progress-view');

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA11-04: triggering overconfident mistakes surfaces illusion alerts in parent-illusions-list and guidance in parent-help-points', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.parent, { attachNetworkGuard: false });
    await expect(page.getByTestId('parent-digest')).toBeVisible();
    const baselineRegularity = page.getByTestId('parent-regularity');
    const baselineIllusions = page.getByTestId('parent-illusions-list');
    await expect(baselineRegularity).toBeVisible();
    await expect(baselineIllusions).toBeVisible();

    let baselineIllusionsText = '';
    await expect
      .poll(async () => {
        const regText = (await baselineRegularity.innerText()).trim();
        const illText = (await baselineIllusions.innerText()).trim();
        if (
          regText.length === 0 ||
          illText.length === 0 ||
          IN_PROGRESS_STATUS_REGEX.test(regText) ||
          IN_PROGRESS_STATUS_REGEX.test(illText)
        ) {
          return false;
        }
        baselineIllusionsText = illText;
        return true;
      })
      .toBe(true);

    await navigateByHash(page, ROUTES.home);
    await expect(page.getByTestId('home-launch-btn')).toBeVisible();

    const telemetry = await triggerOverconfidentMistakes(page, {
      targetIncorrectCount: 1,
      allowRound2: true,
    });
    expect(telemetry.incorrectCount).toBeGreaterThanOrEqual(1);

    const finishBtn = page.getByTestId('session-finish-btn');
    if (await finishBtn.isVisible()) {
      await finishBtn.click();
      await expect(page.getByTestId('home-launch-btn')).toBeVisible();
    }

    await navigateByHash(page, ROUTES.parent);
    await expect(page.getByTestId('parent-digest')).toBeVisible();

    const illusions = page.getByTestId('parent-illusions-list');
    const helpPoints = page.getByTestId('parent-help-points');
    await expect(illusions).toBeVisible();
    await expect(helpPoints).toBeVisible();

    const emptyStateRegex =
      /(?:^|[\n:])\s*(?:aucune?\s+(?:illusion|alerte|erreur|point|donn[ée]e)|pas\s+d['’]illusion|rien\s+[àa]\s+signaler|0\s+(?:illusion|alerte)s?\b)/i;
    let illusionsText = '';
    await expect
      .poll(async () => {
        illusionsText = (await illusions.innerText()).trim();
        return (
          illusionsText.length > 5 &&
          !IN_PROGRESS_STATUS_REGEX.test(illusionsText) &&
          illusionsText !== baselineIllusionsText &&
          !emptyStateRegex.test(illusionsText)
        );
      })
      .toBe(true);
    expect(illusionsText).not.toBe(baselineIllusionsText);
    expect(illusionsText).not.toMatch(emptyStateRegex);

    let helpText = '';
    await expect
      .poll(async () => {
        helpText = (await helpPoints.innerText()).trim();
        return helpText.length;
      })
      .toBeGreaterThan(5);

    await assertNoHorizontalOverflow(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA11-05: configuring a 4-digit PIN locks #/parent behind parent-pin-gate after page.reload()', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.parent, { attachNetworkGuard: false });
    await configureParentPin(page, '2468');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await navigateByHash(page, ROUTES.parent);

    const pinGate = page.getByTestId('parent-pin-gate');
    await expect(pinGate).toBeVisible();
    await expect(pinGate.getByTestId('parent-pin-input')).toBeVisible();
    await expect(pinGate.getByTestId('parent-pin-submit')).toBeVisible();
    await expect(page.getByTestId('parent-digest')).toBeHidden();

    await assertNoHorizontalOverflow(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA11-06: entering the valid 4-digit PIN unlocks parent-digest and hides parent-pin-gate', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.parent, { attachNetworkGuard: false });
    await configureParentPin(page, '2468');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await navigateByHash(page, ROUTES.parent);
    await expect(page.getByTestId('parent-pin-gate')).toBeVisible();

    const unlockResult = await unlockParentWithPin(page, '2468', { expectSuccess: true });
    expect(unlockResult.unlocked).toBe(true);
    expect(unlockResult.errorText).toBeNull();

    await expect(page.getByTestId('parent-digest')).toBeVisible();
    await expect(page.getByTestId('parent-pin-gate')).toBeHidden();

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA11-07: clearing the configured 4-digit PIN restores direct unlocked access to parent-digest across reload', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.parent, { attachNetworkGuard: false });
    await configureParentPin(page, '2468');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await navigateByHash(page, ROUTES.parent);
    await unlockParentWithPin(page, '2468', { expectSuccess: true });

    await clearParentPin(page);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await navigateByHash(page, ROUTES.parent);

    await expect(page.getByTestId('parent-digest')).toBeVisible();
    await expect(page.getByTestId('parent-pin-gate')).toBeHidden();

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA11-08: exporting Parent HTML report downloads standalone zero-external-URL HTML and parent-print-btn invokes window.print()', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await page.addInitScript(() => {
      const win = window as unknown as Record<string, unknown>;
      win['__cap4ePrintCallCount'] = 0;
      window.print = (): void => {
        const prev = Number(win['__cap4ePrintCallCount'] ?? 0);
        win['__cap4ePrintCallCount'] = prev + 1;
      };
    });

    await openApp(page, ROUTES.parent, { attachNetworkGuard: false });
    await expect(page.getByTestId('parent-digest')).toBeVisible();

    const { filename, html } = await exportParentHtmlReport(page);
    expect(filename).toMatch(/\.html?$/i);
    expect(html.length).toBeGreaterThan(200);
    expect(html).toMatch(/<html/i);
    expect(html).toMatch(/<body/i);

    const externalUrls = findExternalUrlsInHtml(html);
    expect(
      externalUrls,
      `Expected zero external URLs in standalone Parent HTML report, found: ${JSON.stringify(externalUrls)}`,
    ).toEqual([]);

    await page.getByTestId('parent-print-btn').click();
    await expect
      .poll(() =>
        page.evaluate(() => {
          const win = window as unknown as Record<string, unknown>;
          return Number(win['__cap4ePrintCallCount'] ?? 0);
        }),
      )
      .toBe(1);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });
});

test.describe('Tier 1 — FA12: Settings, Multi-Device JSON/Code/QR Sync, V5–V10 & Pack Import, Hidden AI', () => {
  test('T1-FA12-01: #/settings exposes all canonical controls and speech rate changes persist across reload', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    await navigateViaUi(page, 'settings');

    await expect(page.getByTestId('settings-view')).toBeVisible();
    await expect(page.getByTestId('settings-theme-select')).toBeVisible();
    await expect(page.getByTestId('settings-daily-cap-input')).toBeVisible();
    await expect(page.getByTestId('settings-speech-rate')).toBeVisible();
    await expect(page.getByTestId('settings-export-json-btn')).toBeVisible();
    await expect(page.getByTestId('settings-import-json-input')).toBeAttached();
    await expect(page.getByTestId('settings-sync-generate-btn')).toBeVisible();
    await expect(page.getByTestId('settings-sync-code-input')).toBeVisible();
    await expect(page.getByTestId('settings-sync-apply-btn')).toBeVisible();
    await expect(page.getByTestId('settings-legacy-import-input')).toBeAttached();
    await expect(page.getByTestId('settings-pack-import-input')).toBeAttached();
    await expect(page.getByTestId('settings-ai-advanced-toggle')).toBeVisible();
    await expect(page.getByTestId('settings-ai-panel')).toBeHidden();

    const targetRate = await setSpeechRateControl(page.getByTestId('settings-speech-rate'), 1.2);
    await expect
      .poll(async () =>
        Math.abs((await readSpeechRateValue(page.getByTestId('settings-speech-rate'))) - targetRate),
      )
      .toBeLessThan(0.05);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('settings-view')).toBeVisible();
    await expect(page.getByTestId('settings-speech-rate')).toBeVisible();
    await expect
      .poll(async () =>
        Math.abs((await readSpeechRateValue(page.getByTestId('settings-speech-rate'))) - targetRate),
      )
      .toBeLessThan(0.05);

    await assertNoHorizontalOverflow(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA12-02: clicking settings-export-json-btn downloads a valid v1 JSON SyncPayload with zero external requests', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    await scheduleExam(page, {
      subject: 'maths',
      chapterQuery: 'Pythagore',
      dateIso: futureDateIso(6),
      title: 'DS Export JSON',
    });

    const backup = await exportJsonBackup(page);
    expect(backup.filename).toMatch(/\.json$/i);
    expect(backup.raw.trim().length).toBeGreaterThan(20);
    expect(backup.raw).toContain('DS Export JSON');
    expect(typeof backup.parsed === 'object' && backup.parsed !== null).toBe(true);

    const payload = backup.parsed as Record<string, unknown>;
    expect(payload['version']).toBe(1);
    expect(typeof payload['exportedAt']).toBe('number');
    expect(typeof payload['deviceId']).toBe('string');
    expect(String(payload['deviceId']).trim().length).toBeGreaterThan(0);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA12-03: importing a JSON backup into a clean profile confirms import and restores scheduled exam state across reload', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });

    const examTitle = 'DS Restauration JSON Tier1';
    await scheduleExam(page, {
      subject: 'maths',
      chapterQuery: 'Pythagore',
      dateIso: futureDateIso(7),
      title: examTitle,
    });

    const backup = await exportJsonBackup(page);

    await openApp(page, ROUTES.home, { attachNetworkGuard: false, resetData: true });
    await expect(page.getByTestId('home-launch-btn')).toBeVisible();
    await expect(page.getByTestId('app-shell')).not.toContainText(examTitle);

    await navigateByHash(page, ROUTES.settings);
    const statusTestIds = ['settings-import-status', 'settings-sync-status'] as const;
    const statusBaseline = await snapshotVisibleStatusTexts(page, statusTestIds);
    await uploadJsonFile(
      page.getByTestId('settings-import-json-input'),
      backup.filename,
      backup.raw,
    );

    const statusText = await waitForAnySettledStatusText(page, statusTestIds, statusBaseline);
    expect(statusText.length).toBeGreaterThan(0);

    await navigateByHash(page, ROUTES.home);
    await expect(page.getByTestId('home-upcoming-exams')).toContainText(examTitle);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('home-launch-btn')).toBeVisible();
    await expect(page.getByTestId('home-upcoming-exams')).toContainText(examTitle);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA12-04: clicking settings-sync-generate-btn produces a valid CAP4E1: code and pure client-side <svg> QR with zero external requests', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    await scheduleExam(page, {
      subject: 'phys',
      dateIso: futureDateIso(5),
      title: 'DS Sync QR Offline',
    });

    const { code, qrSvgHtml } = await generateSyncCodeAndQr(page);
    expect(code).toMatch(/^CAP4E1:[A-Za-z0-9_=-]+(?:\.[A-Za-z0-9_=-]+)*$/);
    expect(code.length).toBeGreaterThan(12);
    expect(qrSvgHtml).toMatch(/<svg[\s>]/i);
    expect(qrSvgHtml).toMatch(/<(?:rect|path)\b/i);

    await assertNoHorizontalOverflow(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA12-05: applying a valid CAP4E1: sync code on a separate Device B merges both devices exams and persists across reload', async ({
    page,
    runtimeGuard,
    networkGuard,
    deviceB,
  }) => {
    const examA = 'DS Device A Pythagore';
    const examB = 'DS Device B Electricite';

    await openApp(page, ROUTES.home, { attachNetworkGuard: false });
    await scheduleExam(page, {
      subject: 'maths',
      chapterQuery: 'Pythagore',
      dateIso: futureDateIso(5),
      title: examA,
    });
    const { code } = await generateSyncCodeAndQr(page);
    expect(code.startsWith('CAP4E1:')).toBe(true);

    await openApp(deviceB.page, ROUTES.home, { attachNetworkGuard: false });
    await scheduleExam(deviceB.page, {
      subject: 'phys',
      dateIso: futureDateIso(8),
      title: examB,
    });

    const syncStatus = await applySyncCode(deviceB.page, code);
    expect(syncStatus.trim().length).toBeGreaterThan(0);

    await navigateByHash(deviceB.page, ROUTES.home);
    const mergedUpcoming = deviceB.page.getByTestId('home-upcoming-exams');
    await expect(mergedUpcoming).toBeVisible();
    await expect(mergedUpcoming).toContainText(examA);
    await expect(mergedUpcoming).toContainText(examB);

    await deviceB.page.reload({ waitUntil: 'domcontentloaded' });
    await expect(deviceB.page.getByTestId('home-launch-btn')).toBeVisible();
    await expect(deviceB.page.getByTestId('home-upcoming-exams')).toContainText(examA);
    await expect(deviceB.page.getByTestId('home-upcoming-exams')).toContainText(examB);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
    deviceB.networkGuard.assertZeroExternalRequests();
    deviceB.runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA12-06: importing a V5 (portail4e_v1) legacy backup updates status and migrates V5 exam and history cleanly', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.settings, { attachNetworkGuard: false });

    const importStatus = page.getByTestId('settings-import-status');
    const previousStatus = await snapshotVisibleStatusText(importStatus);
    const v5Backup = createV5LegacyBackup();
    await uploadJsonFile(
      page.getByTestId('settings-legacy-import-input'),
      'progression_4e_v5.json',
      v5Backup,
    );

    const statusText = await waitForSettledStatusText(importStatus, previousStatus);
    expect(statusText.length).toBeGreaterThan(0);

    await navigateByHash(page, ROUTES.home);
    await expect(page.getByTestId('home-upcoming-exams')).toBeVisible();
    await expect(page.getByTestId('home-upcoming-exams')).toContainText('DS Pythagore 4e (V5)');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('home-upcoming-exams')).toContainText('DS Pythagore 4e (V5)');
    await assertNoXssOrPrototypePollution(page);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA12-07: importing a V9 (schemaVersion: 6) legacy backup migrates exam, streak, and mastery cleanly across reload', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.settings, { attachNetworkGuard: false });

    const importStatus = page.getByTestId('settings-import-status');
    const previousStatus = await snapshotVisibleStatusText(importStatus);
    const v9Backup = createV9LegacyBackup();
    await uploadJsonFile(
      page.getByTestId('settings-legacy-import-input'),
      'progression_college_v9.json',
      v9Backup,
    );

    const statusText = await waitForSettledStatusText(importStatus, previousStatus);
    expect(statusText.length).toBeGreaterThan(0);

    await navigateByHash(page, ROUTES.home);
    await expect(page.getByTestId('home-upcoming-exams')).toBeVisible();
    await expect(page.getByTestId('home-upcoming-exams')).toContainText(
      "Contrôle Loi d'Ohm et Intensité",
    );

    await navigateViaUi(page, 'progress');
    await expect(page.getByTestId('progress-view')).toBeVisible();
    await expect(page.getByTestId('progress-streak-value')).toBeVisible();
    await expect
      .poll(async () => (await tryReadNumericStat(page.getByTestId('progress-streak-value'))) ?? -1)
      .toBeGreaterThanOrEqual(1);
    await assertZeroDailyScore20(page, 'progress-view');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('progress-view')).toBeVisible();
    await expect(page.getByTestId('progress-streak-value')).toBeVisible();
    await expect
      .poll(async () => (await tryReadNumericStat(page.getByTestId('progress-streak-value'))) ?? -1)
      .toBeGreaterThanOrEqual(1);

    await assertNoXssOrPrototypePollution(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA12-08: importing a valid custom 4e class pack registers the chapter in #/explorer and Blocker search with zero XSS', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.settings, { attachNetworkGuard: false });

    const importStatus = page.getByTestId('settings-import-status');
    const previousStatus = await snapshotVisibleStatusText(importStatus);
    const customPack = createCustom4eClassPack('tier1');
    await uploadJsonFile(
      page.getByTestId('settings-pack-import-input'),
      'pack_custom_4e_tier1.json',
      customPack,
    );

    const statusText = await waitForSettledStatusText(importStatus, previousStatus);
    expect(statusText.length).toBeGreaterThan(0);

    await navigateViaUi(page, 'explorer');
    await page.getByTestId('explorer-subject-maths').click();

    const importedChapter = page.locator(
      '[data-testid="explorer-chapter-card"][data-chapter-id="4e_custom_e2e_pack_ch1_tier1"]',
    );
    await expect(importedChapter).toBeVisible();
    await importedChapter.click();
    await expect(page.getByTestId('explorer-chapter-detail')).toBeVisible();

    await page.reload({ waitUntil: 'domcontentloaded' });
    await navigateByHash(page, ROUTES.explorer);
    await expect(page.getByTestId('explorer-view')).toBeVisible();
    await page.getByTestId('explorer-subject-maths').click();
    await expect(importedChapter).toBeVisible();

    await navigateByHash(page, ROUTES.home);
    const { results, resultCount } = await openBlockerAndSearch(page, 'cryptographie modulaire', {
      expectResults: true,
    });
    expect(resultCount).toBeGreaterThanOrEqual(1);
    await expect(results.first().getByTestId('blocker-method-text').first()).toBeVisible();

    await assertNoXssOrPrototypePollution(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-FA12-09: hidden advanced AI panel starts collapsed, expands on toggle with AI disabled by default, and makes zero external requests', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openApp(page, ROUTES.settings, { attachNetworkGuard: false });

    const toggle = page.getByTestId('settings-ai-advanced-toggle');
    const panel = page.getByTestId('settings-ai-panel');

    await expect(toggle).toBeVisible();
    await expect(panel).toBeHidden();

    await toggle.click();
    await expect(panel).toBeVisible();

    const enabledCheckbox = page.getByTestId('settings-ai-enabled-checkbox');
    const endpointInput = page.getByTestId('settings-ai-endpoint-input');
    const keyInput = page.getByTestId('settings-ai-key-input');

    await expect(enabledCheckbox).toBeVisible();
    expect(await isCheckboxLikeChecked(enabledCheckbox)).toBe(false);
    await expect(endpointInput).toBeVisible();
    await expect(keyInput).toBeVisible();

    await assertNoHorizontalOverflow(page);
    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });
});
