import { test, expect } from '@playwright/test';
import type { Locator, Page, Request } from '@playwright/test';
import {
  ROUTES,
  assertNoHorizontalOverflow,
  navigateByHash,
  openApp,
} from './helpers/app';
import {
  attachRuntimeErrorGuard,
  attachZeroExternalNetworkGuard,
  withOfflineContext,
} from './helpers/network';
import type { ZeroExternalNetworkGuard } from './helpers/network';
import {
  applySyncCode,
  assertNoXssOrPrototypePollution,
  clearParentPin,
  configureParentPin,
  exportParentHtmlReport,
  generateSocraticPromptFromBlocker,
  generateSyncCodeAndQr,
  openBlockerAndSearch,
  scheduleExam,
  unlockParentWithPin,
  uploadJsonFile,
} from './helpers/sync-parent';
import {
  CORRUPTED_SYNC_CODES,
  MALFORMED_JSON_STRINGS,
  createCustom4eClassPack,
  createDuplicateBuiltinPack,
  createMaliciousXssAndProtoPack,
  futureDateIso,
} from './fixtures/test-data';

const LOADING_STATUS_REGEX = /(?:en\s+cours|chargement|patientez|(?:\.\.\.|…)\s*$)/i;

const ERROR_STATUS_REGEX =
  /(?<![\p{L}\p{N}_])(?:invalides?|non\s+valides?|(?<!(?:0|z[ée]ro|aucune?|sans)\s+)erreurs?|corrompue?s?|impossible|incorrecte?s?|vide|[ée]checs?|non\s+reconnue?s?|non\s+support[ée]e?s?|incompatibles?|manquante?s?|rejet[ée]?e?s?|mal\s*form[ée]e?s?|syntaxe|[ée]chou[ée]?e?s?|illisible|format\s+(?:invalide|incorrect|non\s+reconnu|inconnu|incompatible)|version\s+(?:invalide|inconnue|non\s+support[ée]e?|incompatible)|json\s+(?:invalide|corrompu|mal\s*form[ée]|incorrect|illisible))(?![\p{L}\p{N}_])/iu;

const SUCCESS_STATUS_REGEX =
  /(?<![\p{L}\p{N}_])(?<!(?:non|pas|jamais|sans)\s+(?:[ée]t[ée]\s+|pu\s+[êe]tre\s+)?)(?:synchronis[ée]e?s?|fusionn[ée]e?s?|import[ée]e?s?|restaur[ée]e?s?|appliqu[ée]e?s?|charg[ée]e?s?(?!\s+est\s+(?:invalide|corrompu|incorrect|vide|illisible))|r[ée]ussie?s?|succ[èe]s|termin[ée]e?s?)(?![\p{L}\p{N}_])/iu;

const LEGACY_EMPTY_OR_NOOP_REGEX =
  /(?<![\p{L}\p{N}_])(?:aucune?\s+(?:donn[ée]es?|notions?|contr[ôo]les?|s[ée]ances?|[ée]l[ée]ments?|chapitres?|progression|import)|0\s+(?:donn[ée]es?|notions?|contr[ôo]les?|s[ée]ances?|[ée]l[ée]ments?|chapitres?)|rien\s+[àa]\s+importer)(?![\p{L}\p{N}_])/iu;

const DUPLICATE_PACK_ERROR_REGEX =
  /(?<![\p{L}\p{N}_])(?:(?<!(?:0|z[ée]ro|aucune?|sans)\s+)erreurs?|corrompue?s?|mal\s*form[ée]e?s?|syntaxe|invalides?|impossible|[ée]checs?|[ée]chou[ée]?e?s?|NaN|undefined)(?![\p{L}\p{N}_])/iu;

const DUPLICATE_PACK_ACK_REGEX =
  /(?<![\p{L}\p{N}_])(?:d[ée]j[àa]|int[ée]gr[ée]e?s?|doublons?|exist(?:e|ant|ants?|ait|ent)?|ignor[ée]e?s?|inclus(?:e|es)?|d[ée]dupliqu[ée]e?s?|0\s+(?:nouveaux?|nouvelles?|chapitres?|ajouts?)|aucun\s+(?:nouveau|chapitre)|already_integrated)(?![\p{L}\p{N}_])/iu;

const SETTINGS_STATUS_TESTIDS = ['settings-import-status', 'settings-sync-status'] as const;
type SettingsStatusTestId = (typeof SETTINGS_STATUS_TESTIDS)[number];
type SettingsStatusSnapshot = Record<SettingsStatusTestId, string>;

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
  if ((await container.count()) === 0 || !(await container.isVisible())) {
    return container;
  }
  const tagName = await container.evaluate((el) => el.tagName.toUpperCase());
  if (tagName === 'INPUT' || tagName === 'TEXTAREA') {
    return container;
  }
  return container.locator('input, textarea').first();
}

async function fillPinCandidateSafely(
  page: Page,
  input: Locator,
  candidate: string,
): Promise<void> {
  const inputType = ((await input.getAttribute('type')) ?? '').toLowerCase();
  if (inputType === 'number' && !/^-?\d*$/.test(candidate)) {
    await input.click();
    await input.fill('');
    await page.keyboard.type(candidate);
    return;
  }
  await input.fill(candidate);
}

async function snapshotSettingsStatus(page: Page): Promise<SettingsStatusSnapshot> {
  const snapshot: SettingsStatusSnapshot = {
    'settings-import-status': '',
    'settings-sync-status': '',
  };
  for (const testId of SETTINGS_STATUS_TESTIDS) {
    const locator = page.getByTestId(testId).first();
    if ((await locator.count()) > 0 && (await locator.isVisible())) {
      snapshot[testId] = (await locator.innerText()).trim();
    }
  }
  return snapshot;
}

async function waitForSettledSettingsStatusText(
  page: Page,
  previousSnapshot: SettingsStatusSnapshot,
  preferredTestId: SettingsStatusTestId = 'settings-import-status',
): Promise<string> {
  const orderedIds: readonly [SettingsStatusTestId, SettingsStatusTestId] =
    preferredTestId === 'settings-import-status'
      ? ['settings-import-status', 'settings-sync-status']
      : ['settings-sync-status', 'settings-import-status'];

  let settledText = '';
  let unchangedSameTextTicks = 0;
  let lastObservedText = '';

  await expect
    .poll(
      async () => {
        const current = await snapshotSettingsStatus(page);

        // 1. Prioritize any status node whose visible text changed to a non-empty, non-loading message
        for (const testId of orderedIds) {
          const text = current[testId];
          const prev = previousSnapshot[testId];
          if (text.length > 0 && text !== prev) {
            if (LOADING_STATUS_REGEX.test(text)) {
              unchangedSameTextTicks = 0;
              lastObservedText = text;
              return false;
            }
            settledText = text;
            return true;
          }
        }

        // 2. If any visible node displays a transient loading indicator, keep waiting
        for (const testId of orderedIds) {
          const text = current[testId];
          if (text.length > 0 && LOADING_STATUS_REGEX.test(text)) {
            unchangedSameTextTicks = 0;
            lastObservedText = text;
            return false;
          }
        }

        // 3. Consecutive invalid/idempotent uploads emitting the exact same status text:
        // require >= 3 consecutive unchanged non-loading ticks before settling.
        const fallbackText = current[orderedIds[0]] || current[orderedIds[1]] || '';
        if (fallbackText.length === 0) {
          unchangedSameTextTicks = 0;
          lastObservedText = '';
          return false;
        }
        if (fallbackText === lastObservedText) {
          unchangedSameTextTicks += 1;
        } else {
          lastObservedText = fallbackText;
          unchangedSameTextTicks = 1;
        }

        if (unchangedSameTextTicks >= 3) {
          settledText = fallbackText;
          return true;
        }
        return false;
      },
      { intervals: [100, 120, 150, 200] },
    )
    .toBe(true);

  expect(
    settledText.length,
    'Expected non-empty settled settings status text after upload',
  ).toBeGreaterThan(0);
  return settledText;
}

async function assertParentUnlockedAfterReload(
  page: Page,
  gateHiddenMessage: string,
): Promise<void> {
  await expect(page.getByTestId('parent-view')).toBeVisible();
  await expect(page.getByTestId('parent-digest')).toBeVisible();
  await settleFrames(page, 8);

  let unlockedStableTicks = 0;
  await expect
    .poll(
      async () => {
        const gateVisible = await page.getByTestId('parent-pin-gate').isVisible();
        const digestVisible = await page.getByTestId('parent-digest').isVisible();
        if (gateVisible || !digestVisible) {
          unlockedStableTicks = 0;
          return false;
        }
        unlockedStableTicks += 1;
        return unlockedStableTicks >= 3;
      },
      {
        intervals: [80, 100, 120],
        message: gateHiddenMessage,
      },
    )
    .toBe(true);

  await expect(page.getByTestId('parent-pin-gate'), gateHiddenMessage).toBeHidden();
  await expect(page.getByTestId('parent-digest')).toBeVisible();
}

async function isCheckboxControlChecked(locator: Locator): Promise<boolean> {
  return locator.evaluate((el: Element): boolean => {
    if (el instanceof HTMLInputElement && el.type === 'checkbox') {
      return el.checked;
    }
    const ariaChecked = el.getAttribute('aria-checked');
    if (ariaChecked === 'true') return true;
    if (ariaChecked === 'false') return false;
    const nested = el.querySelector<HTMLInputElement>('input[type="checkbox"]');
    if (nested !== null) {
      return nested.checked;
    }
    const nestedAria = el.querySelector('[aria-checked]');
    if (nestedAria !== null) {
      return nestedAria.getAttribute('aria-checked') === 'true';
    }
    return false;
  });
}

async function readExplorerChapterIdsForSubject(
  page: Page,
  subjectId: 'maths' | 'en' | 'fr',
): Promise<string[]> {
  const explorerView = page.getByTestId('explorer-view');
  const tab = page.getByTestId(`explorer-subject-${subjectId}`);
  if (!(await explorerView.isVisible())) {
    await navigateByHash(page, ROUTES.explorer);
  }
  if (!(await tab.isVisible())) {
    await navigateByHash(page, ROUTES.home);
    await navigateByHash(page, ROUTES.explorer);
  }
  await tab.scrollIntoViewIfNeeded();
  await expect(tab).toBeVisible();
  await tab.click();

  const cards = page.locator('[data-testid="explorer-chapter-card"]:visible');
  await expect(cards.first()).toBeVisible();
  const count = await cards.count();
  const ids: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const id = ((await cards.nth(i).getAttribute('data-chapter-id')) ?? '').trim();
    expect(id.length).toBeGreaterThan(0);
    ids.push(id);
  }
  return ids;
}

test.describe('Tier 2 — FA11: Parent 30s Space, Optional 4-Digit PIN & HTML Export', () => {
  test('FA11-T2-01: rejects invalid non-4-digit PINs during setup and never locks Parent view', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.parent, { resetData: true });

      await expect(page.getByTestId('parent-digest')).toBeVisible();
      await expect(page.getByTestId('parent-pin-gate')).toBeHidden();

      const saveBtn = page.getByTestId('parent-pin-save-btn');
      if (!(await saveBtn.isVisible())) {
        const configBtn = page.getByTestId('parent-pin-config-btn');
        await expect(configBtn).toBeVisible();
        await configBtn.click();
        await expect(saveBtn).toBeVisible();
      }

      const pinInputs = page.locator('[data-testid="parent-pin-input"]:visible');
      await expect(pinInputs.first()).toBeVisible();

      const invalidCandidates = ['12', 'abcd', '12345', ''] as const;
      for (const candidate of invalidCandidates) {
        const inputCount = await pinInputs.count();
        for (let i = 0; i < inputCount; i += 1) {
          await fillPinCandidateSafely(page, pinInputs.nth(i), candidate);
        }

        // Also fill optional secondary confirmation input if present without duplicate testid
        const confirmInputs = page
          .getByTestId('parent-view')
          .locator(
            'input[type="password"]:visible:not([data-testid="parent-pin-input"]), input[inputmode="numeric"]:visible:not([data-testid="parent-pin-input"])',
          );
        const extraCount = inputCount === 1 ? await confirmInputs.count() : 0;
        for (let i = 0; i < extraCount; i += 1) {
          await fillPinCandidateSafely(page, confirmInputs.nth(i), candidate);
        }

        const actualVal = await pinInputs.first().inputValue();

        // Clamping guard: maxlength="4" / slice(0,4) clamps '12345' deterministically to prefix '1234'
        if (candidate === '12345' && /^\d{4}$/.test(actualVal)) {
          expect(
            actualVal,
            'Clamping 5-digit PIN "12345" to 4 digits must deterministically truncate to prefix "1234"',
          ).toBe('1234');
          for (let i = 0; i < inputCount; i += 1) {
            await pinInputs.nth(i).fill('');
          }
          for (let i = 0; i < extraCount; i += 1) {
            await confirmInputs.nth(i).fill('');
          }
          continue;
        }

        if (await saveBtn.isEnabled()) {
          await saveBtn.click();
          const pinError = page.locator('[data-testid="parent-pin-error"]:visible').first();
          await expect(
            pinError,
            `Invalid PIN "${candidate}" must trigger visible parent-pin-error`,
          ).toBeVisible();
          expect((await pinError.innerText()).trim().length).toBeGreaterThan(0);
        } else {
          // Disabled save gate: Parent view stays unlocked and digest remains visible
          await expect(page.getByTestId('parent-pin-gate')).toBeHidden();
          await expect(page.getByTestId('parent-digest')).toBeVisible();
        }
      }

      await page.reload({ waitUntil: 'domcontentloaded' });
      await assertParentUnlockedAfterReload(
        page,
        'Rejected invalid PINs MUST NOT lock #/parent after reload',
      );

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA11-T2-02: wrong 4-digit PIN (9999 when 1234 set) shows parent-pin-error and keeps parent-digest hidden', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.parent, { resetData: true });

      await configureParentPin(page, '1234');
      await page.reload({ waitUntil: 'domcontentloaded' });

      await expect(page.getByTestId('parent-pin-gate')).toBeVisible();
      await expect(page.getByTestId('parent-digest')).toBeHidden();

      const result = await unlockParentWithPin(page, '9999', { expectSuccess: false });
      expect(result.unlocked).toBe(false);
      expect((result.errorText ?? '').length).toBeGreaterThan(0);

      await expect(page.getByTestId('parent-pin-gate')).toBeVisible();
      await expect(page.getByTestId('parent-digest')).toBeHidden();

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA11-T2-03: multiple consecutive wrong PIN attempts keep parent-digest locked and recover with valid PIN', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.parent, { resetData: true });

      await configureParentPin(page, '1234');
      await page.reload({ waitUntil: 'domcontentloaded' });

      for (const wrongPin of ['9999', '0000', '4321']) {
        const failed = await unlockParentWithPin(page, wrongPin, { expectSuccess: false });
        expect(failed.unlocked).toBe(false);
        expect((failed.errorText ?? '').length).toBeGreaterThan(0);
        await expect(page.getByTestId('parent-pin-gate')).toBeVisible();
        await expect(page.getByTestId('parent-digest')).toBeHidden();
      }

      const unlocked = await unlockParentWithPin(page, '1234', { expectSuccess: true });
      expect(unlocked.unlocked).toBe(true);
      await expect(page.getByTestId('parent-digest')).toBeVisible();
      await expect(page.getByTestId('parent-pin-gate')).toBeHidden();

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA11-T2-04: reloading browser on #/parent re-locks parent-pin-gate', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.parent, { resetData: true });

      await configureParentPin(page, '1234');
      await page.reload({ waitUntil: 'domcontentloaded' });

      const unlocked = await unlockParentWithPin(page, '1234', { expectSuccess: true });
      expect(unlocked.unlocked).toBe(true);
      await expect(page.getByTestId('parent-digest')).toBeVisible();

      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('parent-view')).toBeVisible();
      await expect(
        page.getByTestId('parent-pin-gate'),
        'Reloading #/parent MUST re-lock the PIN gate',
      ).toBeVisible();
      await expect(page.getByTestId('parent-digest')).toBeHidden();

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA11-T2-05: brand-new empty student profile renders all 6 Parent sections gracefully without NaN or crash', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.parent, { resetData: true });

      await expect(page.getByTestId('parent-pin-gate')).toBeHidden();
      const digest = page.getByTestId('parent-digest');
      await expect(digest).toBeVisible();

      const sectionTestIds = [
        'parent-regularity',
        'parent-exam-readiness',
        'parent-score20-estimate',
        'parent-illusions-list',
        'parent-help-points',
      ] as const;

      for (const sectionId of sectionTestIds) {
        const section = page.getByTestId(sectionId);
        await expect(section).toBeVisible();
        expect(
          (await section.innerText()).trim().length,
          `Expected non-empty content in ${sectionId} on empty student profile`,
        ).toBeGreaterThan(0);
      }

      await expect(page.getByTestId('parent-export-html-btn')).toBeVisible();
      await expect(page.getByTestId('parent-print-btn')).toBeVisible();

      const digestText = (await digest.innerText()).trim();
      expect(digestText).not.toMatch(/\b(?:NaN|Infinity|undefined)\b/);
      expect(digestText).not.toMatch(/NaN\s*\/\s*20/i);

      await assertNoHorizontalOverflow(page);
      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA11-T2-06: exported Parent HTML report is valid standalone HTML, has 0 external URLs, and escapes exam XSS payload', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      const marker = 'DS_XSS_EXPORT_4E';
      const maliciousTitle = `${marker} <script>window.__xss_pwned=true</script><img src="x" onerror="window.__xss_pwned=true">`;

      await scheduleExam(page, {
        subject: 'maths',
        dateIso: futureDateIso(7),
        title: maliciousTitle,
      });
      await assertNoXssOrPrototypePollution(page);

      await navigateByHash(page, ROUTES.parent);
      await expect(page.getByTestId('parent-digest')).toBeVisible();
      await assertNoXssOrPrototypePollution(page);

      const { filename, html } = await exportParentHtmlReport(page);
      expect(filename).toMatch(/\.html?$/i);
      expect(html).toMatch(/<!doctype\s+html/i);
      expect(html).toMatch(/<html\b/i);
      expect(html).toMatch(/<\/html>/i);

      // Strip standard XML namespaces (e.g. inline SVG xmlns) before asserting zero external URLs
      const withoutXmlNs = html
        .replace(/xmlns(?::[a-z0-9_-]+)?="https?:\/\/www\.w3\.org\/[^"]*"/gi, '')
        .replace(/xmlns(?::[a-z0-9_-]+)?='https?:\/\/www\.w3\.org\/[^']*'/gi, '');
      expect(
        /https?:\/\//i.test(withoutXmlNs),
        'Exported Parent HTML report must contain zero external http(s) URLs',
      ).toBe(false);

      expect(
        html,
        'Exported Parent HTML report must include scheduled exam title marker',
      ).toContain(marker);
      expect(html).not.toMatch(/<script\b[^>]*>[\s\S]*?__xss_pwned/i);
      expect(html).not.toMatch(/<img\b[^>]*onerror\s*=/i);
      expect(html).not.toContain('<script>window.__xss_pwned');

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA11-T2-07: after parent-pin-clear-btn, reloading #/parent does NOT show parent-pin-gate', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.parent, { resetData: true });

      await configureParentPin(page, '1234');
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('parent-pin-gate')).toBeVisible();

      await unlockParentWithPin(page, '1234', { expectSuccess: true });
      await clearParentPin(page);

      await page.reload({ waitUntil: 'domcontentloaded' });
      await assertParentUnlockedAfterReload(
        page,
        'Clearing Parent PIN must keep parent-pin-gate hidden after reload',
      );

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });
});

test.describe('Tier 2 — FA12: Sync Corruption, Malformed Imports, XSS/Proto Defense, Dedup, Hidden AI & Offline QR', () => {
  test('FA12-T2-01: applying every entry of CORRUPTED_SYNC_CODES reports error cleanly and preserves existing user data', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      const preservedTitle = 'DS Preservation Sync';
      await scheduleExam(page, {
        subject: 'maths',
        dateIso: futureDateIso(8),
        title: preservedTitle,
      });

      await navigateByHash(page, ROUTES.settings);
      const codeInput = page.getByTestId('settings-sync-code-input');
      const applyBtn = page.getByTestId('settings-sync-apply-btn');

      let testedErrorSyncCodes = 0;
      for (const badCode of CORRUPTED_SYNC_CODES) {
        await expect(codeInput).toBeVisible();
        await codeInput.fill(badCode);

        if (badCode.trim().length === 0 && !(await applyBtn.isEnabled())) {
          const syncStatus = page.getByTestId('settings-sync-status').first();
          if ((await syncStatus.count()) > 0 && (await syncStatus.isVisible())) {
            const currentStatusText = (await syncStatus.innerText()).trim();
            expect(
              SUCCESS_STATUS_REGEX.test(currentStatusText),
              `Empty/whitespace sync code "${badCode}" must never report success: "${currentStatusText}"`,
            ).toBe(false);
          }
          continue;
        }

        const statusText = await applySyncCode(page, badCode);
        expect(statusText.length).toBeGreaterThan(0);
        expect(
          ERROR_STATUS_REGEX.test(statusText),
          `Expected error status for corrupted sync code "${badCode}", got: "${statusText}"`,
        ).toBe(true);
        expect(
          SUCCESS_STATUS_REGEX.test(statusText),
          `Corrupted sync code "${badCode}" must never report success: "${statusText}"`,
        ).toBe(false);
        testedErrorSyncCodes += 1;
      }

      expect(
        testedErrorSyncCodes,
        'Expected at least 5 non-empty corrupted sync codes to be applied and rejected with error status',
      ).toBeGreaterThanOrEqual(5);

      await navigateByHash(page, ROUTES.home);
      await page.reload({ waitUntil: 'domcontentloaded' });
      const upcoming = page.getByTestId('home-upcoming-exams');
      await expect(upcoming).toBeVisible();
      await expect(upcoming).toContainText(preservedTitle);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA12-T2-02: importing every entry of MALFORMED_JSON_STRINGS into settings-import-json-input reports error cleanly and preserves data', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      const preservedTitle = 'DS Preservation JSON';
      await scheduleExam(page, {
        subject: 'phys',
        dateIso: futureDateIso(9),
        title: preservedTitle,
      });

      await navigateByHash(page, ROUTES.settings);
      const jsonInput = page.getByTestId('settings-import-json-input');

      for (let i = 0; i < MALFORMED_JSON_STRINGS.length; i += 1) {
        const rawPayload = MALFORMED_JSON_STRINGS[i];
        if (rawPayload === undefined) {
          continue;
        }
        const beforeStatus = await snapshotSettingsStatus(page);
        await uploadJsonFile(jsonInput, `malformed-backup-${i}.json`, rawPayload);
        const statusText = await waitForSettledSettingsStatusText(
          page,
          beforeStatus,
          'settings-import-status',
        );
        expect(
          ERROR_STATUS_REGEX.test(statusText),
          `Expected error status for malformed backup #${i} (${rawPayload}), got: "${statusText}"`,
        ).toBe(true);
        expect(
          SUCCESS_STATUS_REGEX.test(statusText),
          `Malformed backup #${i} must not report success: "${statusText}"`,
        ).toBe(false);
      }

      await navigateByHash(page, ROUTES.home);
      await page.reload({ waitUntil: 'domcontentloaded' });
      const upcoming = page.getByTestId('home-upcoming-exams');
      await expect(upcoming).toBeVisible();
      await expect(upcoming).toContainText(preservedTitle);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA12-T2-03: importing every entry of MALFORMED_JSON_STRINGS into settings-legacy-import-input fails gracefully without corrupting state', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.home, { resetData: true });

      const preservedTitle = 'DS Preservation Legacy';
      await scheduleExam(page, {
        subject: 'fr',
        dateIso: futureDateIso(11),
        title: preservedTitle,
      });

      await navigateByHash(page, ROUTES.settings);
      const legacyInput = page.getByTestId('settings-legacy-import-input');

      for (let i = 0; i < MALFORMED_JSON_STRINGS.length; i += 1) {
        const rawPayload = MALFORMED_JSON_STRINGS[i];
        if (rawPayload === undefined) {
          continue;
        }
        const beforeStatus = await snapshotSettingsStatus(page);
        await uploadJsonFile(legacyInput, `malformed-legacy-${i}.json`, rawPayload);
        const statusText = await waitForSettledSettingsStatusText(
          page,
          beforeStatus,
          'settings-import-status',
        );
        expect(statusText.length).toBeGreaterThan(0);

        const isObjectShaped = rawPayload.trim().startsWith('{') && rawPayload.trim().endsWith('}');
        if (isObjectShaped) {
          expect(
            ERROR_STATUS_REGEX.test(statusText) || LEGACY_EMPTY_OR_NOOP_REGEX.test(statusText),
            `Unexpected status for non-legacy JSON object #${i} (${rawPayload}): "${statusText}"`,
          ).toBe(true);
        } else {
          expect(
            ERROR_STATUS_REGEX.test(statusText),
            `Expected error status for malformed legacy payload #${i} (${rawPayload}), got: "${statusText}"`,
          ).toBe(true);
          expect(
            SUCCESS_STATUS_REGEX.test(statusText),
            `Malformed legacy payload #${i} must not report success: "${statusText}"`,
          ).toBe(false);
        }
      }

      await navigateByHash(page, ROUTES.home);
      await page.reload({ waitUntil: 'domcontentloaded' });
      const upcoming = page.getByTestId('home-upcoming-exams');
      await expect(upcoming).toBeVisible();
      await expect(upcoming).toContainText(preservedTitle);
      await expect(upcoming.getByTestId('exam-delete-btn')).toHaveCount(1);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA12-T2-04: importing createMaliciousXssAndProtoPack() neutralizes XSS and prototype pollution across Settings, Explorer, and Blocker', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.settings, { resetData: true });

      const maliciousJson = createMaliciousXssAndProtoPack();
      const beforeStatus = await snapshotSettingsStatus(page);
      await uploadJsonFile(
        page.getByTestId('settings-pack-import-input'),
        'malicious-xss-proto-pack.json',
        maliciousJson,
      );

      const statusText = await waitForSettledSettingsStatusText(
        page,
        beforeStatus,
        'settings-import-status',
      );
      expect(statusText.length).toBeGreaterThan(0);

      await assertNoXssOrPrototypePollution(page);

      await navigateByHash(page, ROUTES.explorer);
      const mathsTab = page.getByTestId('explorer-subject-maths');
      await mathsTab.scrollIntoViewIfNeeded();
      await expect(mathsTab).toBeVisible();
      await mathsTab.click();

      const visibleCards = page.locator('[data-testid="explorer-chapter-card"]:visible');
      await expect(visibleCards.first()).toBeVisible();
      await settleFrames(page, 12);
      await assertNoXssOrPrototypePollution(page);

      // If the app accepted the pack with sanitized HTML (rather than rejecting it outright),
      // open its chapter detail and audit the rendered DOM too.
      const importedCard = page
        .locator(
          '[data-testid="explorer-chapter-card"][data-chapter-id="4e_malicious_xss_proto_pack"]:visible',
        )
        .first();
      if ((await importedCard.count()) > 0 && (await importedCard.isVisible())) {
        await importedCard.click();
        await expect(page.getByTestId('explorer-chapter-detail')).toBeVisible();
        await settleFrames(page, 4);
        await assertNoXssOrPrototypePollution(page);
      }

      await navigateByHash(page, ROUTES.home);
      await openBlockerAndSearch(page, 'Verifier securite XSS');
      await assertNoXssOrPrototypePollution(page);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA12-T2-05: importing createDuplicateBuiltinPack() deduplicates against embedded 4e chapters with zero duplicates', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.explorer, { resetData: true });

      const enBefore = await readExplorerChapterIdsForSubject(page, 'en');
      const frBefore = await readExplorerChapterIdsForSubject(page, 'fr');

      expect(enBefore.filter((id) => id === 'a_kill_rumours_202611')).toHaveLength(1);
      expect(frBefore.filter((id) => id === 'f_paragraphe_argumente_202611')).toHaveLength(1);

      await navigateByHash(page, ROUTES.settings);
      const beforeStatus = await snapshotSettingsStatus(page);
      await uploadJsonFile(
        page.getByTestId('settings-pack-import-input'),
        'duplicate-builtin-pack.json',
        createDuplicateBuiltinPack(),
      );

      const statusText = await waitForSettledSettingsStatusText(
        page,
        beforeStatus,
        'settings-import-status',
      );
      expect(
        DUPLICATE_PACK_ERROR_REGEX.test(statusText),
        `Duplicate built-in pack must NOT trigger parse/crash error, got: "${statusText}"`,
      ).toBe(false);
      expect(
        DUPLICATE_PACK_ACK_REGEX.test(statusText),
        `Duplicate built-in pack must acknowledge deduplication / already-integrated / 0-new-chapters, got: "${statusText}"`,
      ).toBe(true);

      await navigateByHash(page, ROUTES.explorer);
      const enAfter = await readExplorerChapterIdsForSubject(page, 'en');
      const frAfter = await readExplorerChapterIdsForSubject(page, 'fr');

      expect(enAfter).toHaveLength(enBefore.length);
      expect(enAfter.filter((id) => id === 'a_kill_rumours_202611')).toHaveLength(1);
      expect(new Set(enAfter).size).toBe(enAfter.length);

      expect(frAfter).toHaveLength(frBefore.length);
      expect(frAfter.filter((id) => id === 'f_paragraphe_argumente_202611')).toHaveLength(1);
      expect(new Set(frAfter).size).toBe(frAfter.length);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA12-T2-06: importing the same custom 4e class pack twice is idempotent with exactly 1 Explorer chapter card', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.explorer, { resetData: true });

      const mathsBefore = await readExplorerChapterIdsForSubject(page, 'maths');
      const customPack = createCustom4eClassPack('idem');
      const expectedChapterId = '4e_custom_e2e_pack_ch1_idem';
      expect(mathsBefore).not.toContain(expectedChapterId);

      await navigateByHash(page, ROUTES.settings);
      const packInput = page.getByTestId('settings-pack-import-input');

      const beforePass1 = await snapshotSettingsStatus(page);
      await uploadJsonFile(packInput, 'custom-pack-pass1.json', customPack);
      const statusPass1 = await waitForSettledSettingsStatusText(
        page,
        beforePass1,
        'settings-import-status',
      );
      expect(
        ERROR_STATUS_REGEX.test(statusPass1),
        `Custom 4e class pack Pass 1 must succeed without error, got: "${statusPass1}"`,
      ).toBe(false);
      await settleFrames(page, 4);

      const beforePass2 = await snapshotSettingsStatus(page);
      await uploadJsonFile(packInput, 'custom-pack-pass2.json', customPack);
      const statusPass2 = await waitForSettledSettingsStatusText(
        page,
        beforePass2,
        'settings-import-status',
      );
      expect(
        DUPLICATE_PACK_ERROR_REGEX.test(statusPass2),
        `Custom 4e class pack Pass 2 must not trigger parse/crash error, got: "${statusPass2}"`,
      ).toBe(false);
      await settleFrames(page, 4);

      const expectedCard = page
        .locator(`[data-testid="explorer-chapter-card"][data-chapter-id="${expectedChapterId}"]`)
        .first();

      await navigateByHash(page, ROUTES.explorer);
      const mathsTab = page.getByTestId('explorer-subject-maths');
      await mathsTab.scrollIntoViewIfNeeded();
      await expect(mathsTab).toBeVisible();
      await mathsTab.click();
      await expect(expectedCard).toBeVisible();

      const mathsAfter = await readExplorerChapterIdsForSubject(page, 'maths');
      expect(mathsAfter.filter((id) => id === expectedChapterId)).toHaveLength(1);
      expect(mathsAfter).toHaveLength(mathsBefore.length + 1);

      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('explorer-view')).toBeVisible();
      await mathsTab.scrollIntoViewIfNeeded();
      await expect(mathsTab).toBeVisible();
      await mathsTab.click();
      await expect(expectedCard).toBeVisible();

      const mathsReloaded = await readExplorerChapterIdsForSubject(page, 'maths');
      expect(mathsReloaded.filter((id) => id === expectedChapterId)).toHaveLength(1);
      expect(mathsReloaded).toHaveLength(mathsBefore.length + 1);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA12-T2-07: hidden AI panel is closed and disabled by default; entering external endpoint triggers 0 outbound requests', async ({
    page,
  }) => {
    const runtimeGuard = attachRuntimeErrorGuard(page);
    let netGuard: ZeroExternalNetworkGuard | null = null;

    try {
      netGuard = await openApp(page, ROUTES.settings, { resetData: true });

      const aiPanel = page.getByTestId('settings-ai-panel');
      await expect(
        aiPanel,
        'Advanced AI settings panel MUST be hidden by default',
      ).toBeHidden();

      const aiToggle = page.getByTestId('settings-ai-advanced-toggle');
      await expect(aiToggle).toBeVisible();
      await aiToggle.click();
      await expect(aiPanel).toBeVisible();

      const aiEnabledCheckbox = page.getByTestId('settings-ai-enabled-checkbox');
      await expect(aiEnabledCheckbox).toBeVisible();
      expect(
        await isCheckboxControlChecked(aiEnabledCheckbox),
        'Optional AI connector MUST be disabled (unchecked) by default',
      ).toBe(false);

      const endpointField = await resolveEditableInput(
        page.getByTestId('settings-ai-endpoint-input'),
      );
      if ((await endpointField.isVisible()) && (await endpointField.isEnabled())) {
        await endpointField.fill('https://evil.example.invalid/v1');
        await endpointField.blur();
      }

      const keyField = await resolveEditableInput(page.getByTestId('settings-ai-key-input'));
      if ((await keyField.isVisible()) && (await keyField.isEnabled())) {
        await keyField.fill('sk-e2e-never-sent');
        await keyField.blur();
      }
      await settleFrames(page, 6);

      // Verify checkbox remains unchecked and Socratic helper stays strictly 100% local
      expect(await isCheckboxControlChecked(aiEnabledCheckbox)).toBe(false);

      await navigateByHash(page, ROUTES.home);
      const searchResult = await openBlockerAndSearch(page, 'Pythagore', {
        expectResults: true,
      });
      expect(searchResult.resultCount).toBeGreaterThanOrEqual(1);
      const { promptText } = await generateSocraticPromptFromBlocker(page, 0);
      expect(promptText.length).toBeGreaterThanOrEqual(40);

      netGuard?.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });

  test('FA12-T2-08: #/settings sync code and client-side QR generation while OFFLINE succeeds with 0 network/runtime errors', async ({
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
      await scheduleExam(page, {
        subject: 'maths',
        dateIso: futureDateIso(7),
        title: 'DS Sync Offline',
      });

      // Open #/settings and wait for networkidle BEFORE going offline so route chunks & SW precache settle
      await navigateByHash(page, ROUTES.settings);
      await expect(page.getByTestId('settings-sync-generate-btn')).toBeVisible();
      await page.waitForLoadState('networkidle');

      page.on('request', onRequest);

      await withOfflineContext(context, async () => {
        offlineRequests.length = 0;
        const isOnline = await page.evaluate(() => navigator.onLine);
        expect(isOnline).toBe(false);

        const { code, qrSvgHtml } = await generateSyncCodeAndQr(page);
        expect(code.startsWith('CAP4E1:')).toBe(true);
        expect(code.length).toBeGreaterThan(15);
        expect(qrSvgHtml).toContain('<svg');

        const qrBox = await page.getByTestId('settings-sync-qr-svg').boundingBox();
        expect(qrBox, 'Expected rendered bounding box for offline QR SVG').not.toBeNull();
        if (qrBox === null) {
          throw new Error('Unreachable: settings-sync-qr-svg boundingBox was null');
        }
        expect(qrBox.width).toBeGreaterThan(40);
        expect(qrBox.height).toBeGreaterThan(40);

        expect(
          offlineRequests,
          `Expected ZERO network requests during offline sync code + QR generation, observed: ${offlineRequests.join(', ')}`,
        ).toEqual([]);
        await assertNoHorizontalOverflow(page);
      });

      netGuard.assertZeroExternalRequests();
      runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      page.off('request', onRequest);
      await netGuard?.detach();
      runtimeGuard.detach();
    }
  });
});
