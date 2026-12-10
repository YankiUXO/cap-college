import {
  EXPECTED_LANGUAGE_TABS,
  ROUTES,
  answerQuestionInContainer,
  assertNoHorizontalOverflow,
  assertSvgTextsNonOverlappingAndInBounds,
  assertVisibleLanguageTabs,
  assertZeroDailyScore20,
  completeOneLanguageAtelierExercise,
  createLegacySyncPayloadWithoutDst,
  encodeCap4eSyncCode,
  expect,
  generateChapterControleBlanc,
  navigateByHash,
  openFreshApp,
  openUpgradeControleBlancById,
  openUpgradeExplorerChapter,
  readIdbMetaKey,
  resetControleBlancFilters,
  selectLanguageInAteliers,
  submitControleBlancViaCustomModal,
  sumDisplayedQuestionPointsInActiveDst,
  switchUpgradeLanguageAtelier,
  test,
} from './helpers/upgrade-helpers';
import type {
  ControleBlancResultRecord,
  LanguageCode,
} from './helpers/upgrade-helpers';
import type { Locator } from '@playwright/test';
import { applySyncCode, uploadJsonFile } from './helpers/sync-parent';

async function setRangeInputValue(slider: Locator, val: number): Promise<void> {
  await expect(slider).toBeVisible();
  await slider.fill(String(val));
  await slider.dispatchEvent('input');
  await slider.dispatchEvent('change');
}

test.describe('Tier 2 — Upgrade Boundary, Corner & Invariant Tests (T2-UP-01..09)', () => {
  test('T2-UP-01: Empty zero-answer DST submit opens custom modal (0 native dialogs), supports cancel, and grades 0.0 / 20', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.controleBlanc);
    const view = await openUpgradeControleBlancById(page, 'p_int:dst3');

    const totalQ = await view.getByTestId('card-input-area').count();
    await expect(view.getByTestId('controle-blanc-answered-count')).toContainText(
      new RegExp(`0\\s*\\/\\s*${totalQ}`),
    );

    const { score20 } = await submitControleBlancViaCustomModal(page, {
      expectModal: true,
      cancelFirst: true,
    });
    expect(score20).toBe(0);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T2-UP-02: 20-point scale invariant holds across Court, Bilan, and generated DSTs with scores clamped in [0, 20]', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.controleBlanc);

    // 1. Court DST (m4_annales_ie:dst5)
    const courtView = await openUpgradeControleBlancById(page, 'm4_annales_ie:dst5');
    expect(await sumDisplayedQuestionPointsInActiveDst(courtView)).toBe(20);
    const courtRes = await submitControleBlancViaCustomModal(page, { expectModal: true });
    expect(courtRes.score20).toBeGreaterThanOrEqual(0);
    expect(courtRes.score20).toBeLessThanOrEqual(20);

    // 2. Bilan DST (f_paragraphe_argumente_202611:dst0)
    const bilanView = await openUpgradeControleBlancById(
      page,
      'f_paragraphe_argumente_202611:dst0',
    );
    expect(await sumDisplayedQuestionPointsInActiveDst(bilanView)).toBe(20);
    const bilanRes = await submitControleBlancViaCustomModal(page, { expectModal: true });
    expect(bilanRes.score20).toBeGreaterThanOrEqual(0);
    expect(bilanRes.score20).toBeLessThanOrEqual(20);

    // 3. Generated chapter DST (maths / m_pyth / court)
    const genView = await generateChapterControleBlanc(page, {
      subjectId: 'maths',
      chapterId: 'm_pyth',
      format: 'court',
    });
    expect(await sumDisplayedQuestionPointsInActiveDst(genView)).toBe(20);
    await answerQuestionInContainer(genView.getByTestId('card-input-area').first());
    const genRes = await submitControleBlancViaCustomModal(page, { expectModal: true });
    expect(genRes.score20).toBeGreaterThanOrEqual(0);
    expect(genRes.score20).toBeLessThanOrEqual(20);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T2-UP-03: LaboPythagore extreme slider values (2×2, 12×12, 2×12, 12×2) stay collision-free and in-bounds on m_pyth and m4_cosinus', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.explorer);

    const chapters = ['m_pyth', 'm4_cosinus'] as const;
    const extremes: ReadonlyArray<readonly [number, number]> = [
      [2, 2],
      [12, 12],
      [2, 12],
      [12, 2],
    ];

    for (const chapterId of chapters) {
      const detail = await openUpgradeExplorerChapter(page, 'maths', chapterId);
      const lab = detail.locator(
        '[data-testid="interactive-lab"][data-lab-type="labo_pythagore"]',
      );
      await expect(lab).toBeVisible();
      const svg = lab.locator('svg[role="img"]');
      await expect(svg).toHaveAttribute('viewBox', '0 0 320 215');

      const sliders = lab.locator('input[type="range"]');
      await expect(sliders).toHaveCount(2);

      for (const [a, b] of extremes) {
        await setRangeInputValue(sliders.nth(0), a);
        await setRangeInputValue(sliders.nth(1), b);
        await expect(svg).toContainText(`${a} cm`);
        await expect(svg).toContainText(`AC = ${b} cm`);
        await assertSvgTextsNonOverlappingAndInBounds(svg, {
          tolerancePx: 1,
          minTexts: 6,
        });
      }
    }

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T2-UP-04: Pressing Enter inside an essay textarea inserts a newline and does NOT submit the exam', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.controleBlanc);
    const view = await openUpgradeControleBlancById(
      page,
      'f_paragraphe_argumente_202611:dst0',
    );

    const textarea = view.locator('textarea[data-testid="card-text-input"]').first();
    await expect(textarea).toBeVisible();
    await textarea.click();
    await textarea.fill('Premier paragraphe argumenté');
    await textarea.press('Enter');
    await textarea.type('Deuxième paragraphe après saut de ligne.');

    const value = await textarea.inputValue();
    expect(value).toContain('\n');
    expect(value).toContain('Premier paragraphe argumenté');
    expect(value).toContain('Deuxième paragraphe après saut de ligne.');

    // Pressing Enter inside textarea must NOT trigger confirmation modal or submit the DST
    await expect(view.getByTestId('controle-blanc-confirm-modal')).toBeHidden();
    await expect(view.getByTestId('controle-blanc-score20')).toBeHidden();
    await expect(view.getByTestId('controle-blanc-submit-btn')).toBeVisible();

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T2-UP-05: Strict zero /20 invariant holds in HomeView, SessionPlayer, and ProgressView after completing a DST and Language Atelier', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.home);

    // Complete a Contrôle blanc (produces /20 inside ControleBlancView)
    const cbView = await openUpgradeControleBlancById(page, 'p_int:dst3');
    await answerQuestionInContainer(cbView.getByTestId('card-input-area').first());
    const { score20 } = await submitControleBlancViaCustomModal(page, {
      expectModal: true,
    });
    expect(score20).toBeGreaterThanOrEqual(0);

    // Complete a Language Atelier exercise
    await completeOneLanguageAtelierExercise(page, 'en');

    // 1. HomeView: strictly ZERO /20
    await navigateByHash(page, ROUTES.home);
    await assertZeroDailyScore20(page, 'app-shell');

    // 2. ProgressView: strictly ZERO /20 (even with DST & Lang summaries populated)
    await navigateByHash(page, ROUTES.progress);
    await expect(page.getByTestId('progress-dst-summary')).toBeVisible();
    await expect(page.getByTestId('progress-lang-summary')).toBeVisible();
    await assertZeroDailyScore20(page, 'progress-view');

    // 3. SessionPlayer: strictly ZERO /20
    await navigateByHash(page, ROUTES.home);
    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();
    await assertZeroDailyScore20(page, 'session-player', {
      excludeExerciseContent: true,
    });

    // 4. ParentView DOES show /20 estimate (confirming data is actually present)
    await navigateByHash(page, ROUTES.parent);
    await expect(page.getByTestId('parent-score20-estimate')).toContainText(/\/\s*20/);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T2-UP-06: Zero horizontal overflow across all upgraded views (Home, Explorer detail, ControleBlanc, LanguageAteliers, Progress, Parent, Settings)', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.home);
    await assertNoHorizontalOverflow(page);

    // Explorer browse + chapter detail
    await navigateByHash(page, ROUTES.explorer);
    await assertNoHorizontalOverflow(page);
    await openUpgradeExplorerChapter(page, 'maths', 'm_pyth');
    await assertNoHorizontalOverflow(page);

    // ControleBlanc catalog + active sticky HUD + submitted results
    const cbView = await resetControleBlancFilters(page);
    await assertNoHorizontalOverflow(page);
    await openUpgradeControleBlancById(page, 'p_int:dst3');
    await expect(cbView.getByTestId('controle-blanc-sticky-hud')).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await submitControleBlancViaCustomModal(page, { expectModal: true });
    await assertNoHorizontalOverflow(page);

    // LanguageAteliers (EN, ES, FR)
    for (const lang of ['en', 'es', 'fr'] as const) {
      await selectLanguageInAteliers(page, lang);
      await assertNoHorizontalOverflow(page);
    }

    // ProgressView
    await navigateByHash(page, ROUTES.progress);
    await assertNoHorizontalOverflow(page);

    // ParentView (with 8-subject breakdown)
    await navigateByHash(page, ROUTES.parent);
    await expect(page.getByTestId('parent-subject-breakdown')).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // SettingsView
    await navigateByHash(page, ROUTES.settings);
    await assertNoHorizontalOverflow(page);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T2-UP-07: Importing legacy CAP4E1: and JSON sync payloads without controleBlancResults preserves existing local DST results', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.home);

    // Create a local Contrôle blanc result first
    const cbView = await openUpgradeControleBlancById(page, 'p_int:dst3');
    await answerQuestionInContainer(cbView.getByTestId('card-input-area').first());
    await submitControleBlancViaCustomModal(page, { expectModal: true });

    const beforeResults = await readIdbMetaKey<ControleBlancResultRecord[]>(
      page,
      'controleBlancResults',
    );
    expect(beforeResults?.length ?? 0).toBe(1);
    const localId = beforeResults![0]!.id;

    // 1. Apply legacy CAP4E1: sync code omitting controleBlancResults
    const legacyPayload = createLegacySyncPayloadWithoutDst({
      deviceId: 'legacy_cap4e_code_device',
    });
    const legacyCode = encodeCap4eSyncCode(legacyPayload);
    await applySyncCode(page, legacyCode);

    const afterCodeResults = await readIdbMetaKey<ControleBlancResultRecord[]>(
      page,
      'controleBlancResults',
    );
    expect(
      afterCodeResults?.some((r) => r.id === localId),
      'Legacy CAP4E1: sync without controleBlancResults must preserve local DST results (F01/F12)',
    ).toBe(true);

    // 2. Import legacy JSON backup omitting controleBlancResults
    const legacyJsonPayload = createLegacySyncPayloadWithoutDst({
      deviceId: 'legacy_json_file_device',
    });
    await navigateByHash(page, ROUTES.settings);
    await uploadJsonFile(
      page.getByTestId('settings-import-json-input'),
      'legacy-no-dst.json',
      legacyJsonPayload,
    );
    await expect(page.getByTestId('settings-sync-status')).toContainText(
      /fusionn[ée]e|succ[èe]s/i,
    );

    const afterJsonResults = await readIdbMetaKey<ControleBlancResultRecord[]>(
      page,
      'controleBlancResults',
    );
    expect(
      afterJsonResults?.some((r) => r.id === localId),
      'Legacy JSON import without controleBlancResults must preserve local DST results',
    ).toBe(true);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T2-UP-08: DST draft is cleared immediately upon submission so reopening starts clean without draft badge or stale answers', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.controleBlanc);
    const dstId = 'p_int:dst3';
    const view = await openUpgradeControleBlancById(page, dstId);
    const totalQ = await view.getByTestId('card-input-area').count();

    // Answer Q1 & Q2 so draft is auto-saved
    await answerQuestionInContainer(view.getByTestId('card-input-area').nth(0), {
      optionIndex: 0,
    });
    await answerQuestionInContainer(view.getByTestId('card-input-area').nth(1), {
      optionIndex: 0,
    });
    await expect(view.getByTestId('controle-blanc-answered-count')).toContainText(
      new RegExp(`2\\s*\\/\\s*${totalQ}`),
    );

    // Submit the DST
    await submitControleBlancViaCustomModal(page, { expectModal: true });

    // Reload and reopen the same DST -> MUST be completely clean (0 / N, no draft badge)
    await page.reload({ waitUntil: 'domcontentloaded' });
    await openUpgradeControleBlancById(page, dstId);

    await expect(view.getByTestId('controle-blanc-draft-badge')).toBeHidden();
    await expect(view.getByTestId('controle-blanc-answered-count')).toContainText(
      new RegExp(`0\\s*\\/\\s*${totalQ}`),
    );

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T2-UP-09: Switching language on a language-exclusive tab auto-falls back to a valid visible tab with zero dead-end panel', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.langues);

    const assertActiveValidTab = async (lang: LanguageCode): Promise<void> => {
      await assertVisibleLanguageTabs(page, lang);
      const languesView = page.getByTestId('langues-view');
      const selectedTab = languesView.locator(
        '[data-testid^="lang-tab-"][aria-pressed="true"]:visible',
      );
      await expect(
        selectedTab,
        `Expected exactly 1 visible active tab (aria-pressed="true") after switching to "${lang}"`,
      ).toHaveCount(1);

      const testId = (await selectedTab.getAttribute('data-testid')) ?? '';
      const tabId = testId.replace('lang-tab-', '');
      expect(
        EXPECTED_LANGUAGE_TABS[lang] as readonly string[],
        `Auto-fallback tab "${tabId}" must be valid for language "${lang}"`,
      ).toContain(tabId);

      const panelText = (
        await languesView.locator('section[role="tabpanel"]').innerText()
      ).trim();
      expect(
        panelText.length,
        `Expected non-empty active panel after fallback to "${lang}:${tabId}"`,
      ).toBeGreaterThan(25);
    };

    // 1. EN `verbs` (EN-exclusive) -> switch to ES -> must auto-fallback
    await switchUpgradeLanguageAtelier(page, 'en', 'verbs');
    await selectLanguageInAteliers(page, 'es');
    await assertActiveValidTab('es');

    // 2. ES `audio` (absent in FR) -> switch to FR -> must auto-fallback
    await switchUpgradeLanguageAtelier(page, 'es', 'audio');
    await selectLanguageInAteliers(page, 'fr');
    await assertActiveValidTab('fr');

    // 3. FR `conjugation` (absent in EN) -> switch to EN -> must auto-fallback
    await switchUpgradeLanguageAtelier(page, 'fr', 'conjugation');
    await selectLanguageInAteliers(page, 'en');
    await assertActiveValidTab('en');

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });
});
