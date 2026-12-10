import {
  EXPECTED_SUBJECT_DST_COUNTS,
  EXPECTED_TOTAL_DST_COUNT,
  ROUTES,
  SUBJECT_IDS,
  answerQuestionInContainer,
  assertZeroDailyScore20,
  completeOneLanguageAtelierExercise,
  decodeCap4eSyncCode,
  expect,
  getCurrentCardPhase,
  interactWithCurrentCard,
  navigateByHash,
  openFreshApp,
  openUpgradeControleBlancById,
  openUpgradeExplorerChapter,
  readIdbMetaKey,
  readIdbStoreEntry,
  readNumericStat,
  resetControleBlancFilters,
  setStudyPaceInSettings,
  submitControleBlancViaCustomModal,
  test,
  toggleHomeStudyPace,
} from './helpers/upgrade-helpers';
import {
  exportParentHtmlReport,
  generateSyncCodeAndQr,
} from './helpers/sync-parent';

test.describe('Tier 1 — Upgrade Vague 3: Parcours Bon Élève / Défi & Effort Unification (F27–F30)', () => {
  test('T1-UP-F27: Rhythm toggle persists across reload, syncs via CAP4E1:, and starts unseen notions in autonomy positioning test', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.home);

    // HomeView exposes rhythm toggle
    const homeToggle = page.getByTestId('home-rhythm-toggle');
    await expect(homeToggle).toBeVisible();

    // Switch to fast pace via SettingsView
    await setStudyPaceInSettings(page, 'fast');

    // Verify persistence across reload
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('app-shell')).toBeVisible();

    const persistedSettings = await readIdbStoreEntry<{ studyPace?: string }>(
      page,
      'settings',
      'userSettings',
    );
    expect(persistedSettings?.studyPace).toBe('fast');

    // Verify CAP4E1: sync payload includes studyPace: 'fast'
    await navigateByHash(page, ROUTES.settings);
    const { code } = await generateSyncCodeAndQr(page);
    const decoded = decodeCap4eSyncCode(code);
    expect(decoded.settings.studyPace).toBe('fast');

    // Verify HomeView toggle reflects fast mode, then exercise it interactively (fast -> standard -> fast)
    await navigateByHash(page, ROUTES.home);
    await expect(homeToggle).toBeVisible();
    const fastToggleText = await homeToggle.innerText();
    const fastTogglePressed = await homeToggle.getAttribute('aria-pressed');
    expect(
      /rapide|d[ée]fi/i.test(fastToggleText) || fastTogglePressed === 'true',
      `Expected home-rhythm-toggle to reflect fast/défi mode: text="${fastToggleText}", aria-pressed="${String(fastTogglePressed)}"`,
    ).toBe(true);

    // Click home-rhythm-toggle directly to switch fast -> standard & verify IDB persistence
    await toggleHomeStudyPace(page, 'standard');
    const afterHomeStandard = await readIdbStoreEntry<{ studyPace?: string }>(
      page,
      'settings',
      'userSettings',
    );
    expect(afterHomeStandard?.studyPace).toBe('standard');

    // Click home-rhythm-toggle again to switch standard -> fast & verify IDB persistence
    await toggleHomeStudyPace(page, 'fast');
    const afterHomeFast = await readIdbStoreEntry<{ studyPace?: string }>(
      page,
      'settings',
      'userSettings',
    );
    expect(afterHomeFast?.studyPace).toBe('fast');

    // Launch practice on an unseen chapter in fast mode -> must start directly in 'autonomy'
    const pythDetail = await openUpgradeExplorerChapter(page, 'maths', 'm_pyth');
    await pythDetail.getByTestId('explorer-chapter-practice-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();

    const firstPhaseFast = await getCurrentCardPhase(page);
    expect(
      firstPhaseFast,
      'In studyPace="fast", an unseen notion must start directly in autonomy positioning test (F27)',
    ).toBe('autonomy');

    // Switch back to standard pace and verify unseen chapter starts in guided phase
    await setStudyPaceInSettings(page, 'standard');
    const sGeoDetail = await openUpgradeExplorerChapter(page, 'svt', 's_geo');
    await sGeoDetail.getByTestId('explorer-chapter-practice-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();

    const firstPhaseStandard = await getCurrentCardPhase(page);
    expect(
      firstPhaseStandard,
      'In studyPace="standard", an unseen notion must start in a guided phase (amorce/worked_example)',
    ).not.toBe('autonomy');

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-UP-F28: Mode Défi transversal launches challenge cards with card-defi-badge and 2-level progressive hints', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.home);

    const challengeBtn = page.getByTestId('home-challenge-btn');
    await expect(challengeBtn).toBeVisible();
    await challengeBtn.click();

    await expect(page.getByTestId('session-player')).toBeVisible();
    const card = page.getByTestId('session-card');
    await expect(card).toBeVisible();

    // Challenge card displays card-defi-badge
    await expect(
      card.getByTestId('card-defi-badge'),
      'Expected [data-testid="card-defi-badge"] in Mode Défi session (F28)',
    ).toBeVisible();

    // Verify 2-level progressive hints (level 1 -> level 2) on a challenge card
    let verifiedTwoLevelHints = false;
    for (let step = 0; step < 6 && !verifiedTwoLevelHints; step += 1) {
      if (
        await page
          .getByTestId('session-recap')
          .isVisible()
          .catch(() => false)
      ) {
        break;
      }

      const hintBtn = card.getByTestId('card-hint-btn');
      if (await hintBtn.isVisible().catch(() => false)) {
        // Reveal level 1 hint
        await hintBtn.click();
        const hintBox = card.getByTestId('card-hint-box');
        await expect(hintBox).toBeVisible();
        const level1Text = (await hintBox.innerText()).trim();
        expect(level1Text.length).toBeGreaterThanOrEqual(8);

        // Reveal level 2 hint (supports both append and replace hint UIs)
        if (
          (await hintBtn.isVisible().catch(() => false)) &&
          (await hintBtn.isEnabled().catch(() => false))
        ) {
          await hintBtn.click();
          await expect
            .poll(async () => {
              const afterText = (await hintBox.innerText()).trim();
              return afterText !== level1Text && afterText.length >= 8;
            })
            .toBe(true);
          verifiedTwoLevelHints = true;
          break;
        }
      }

      await interactWithCurrentCard(page, {
        confidence: 'hesitant',
        skipGuidedToTest: false,
      });
    }

    expect(
      verifiedTwoLevelHints,
      'Expected at least one Mode Défi card to expose 2-level progressive hints (card-hint-btn -> card-hint-box)',
    ).toBe(true);

    // Zero /20 leak in SessionPlayer during Mode Défi
    await assertZeroDailyScore20(page, 'session-player', {
      excludeExerciseContent: true,
    });

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-UP-F29: Effort unification feeds streak, ProgressView (strict zero /20), and ParentView 8-subject breakdown + HTML export', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.home);

    // 1. Complete a Contrôle blanc
    const cbView = await openUpgradeControleBlancById(page, 'p_int:dst3');
    await answerQuestionInContainer(cbView.getByTestId('card-input-area').first());
    await submitControleBlancViaCustomModal(page, { expectModal: true });

    // 2. Complete a Language Atelier exercise (EN)
    await completeOneLanguageAtelierExercise(page, 'en');

    // Verify db.streak updated in IndexedDB
    await expect
      .poll(async () => {
        const streak = await readIdbMetaKey<{ current?: number }>(page, 'streak');
        return streak?.current ?? 0;
      })
      .toBeGreaterThanOrEqual(1);

    // 3. Verify ProgressView summaries & strict ZERO /20
    await navigateByHash(page, ROUTES.progress);
    const streakVal = await readNumericStat(page.getByTestId('progress-streak-value'));
    expect(streakVal).toBeGreaterThanOrEqual(1);

    const dstSummary = page.getByTestId('progress-dst-summary');
    await expect(dstSummary).toBeVisible();
    expect((await dstSummary.innerText()).trim().length).toBeGreaterThan(5);

    const langSummary = page.getByTestId('progress-lang-summary');
    await expect(langSummary).toBeVisible();
    expect((await langSummary.innerText()).trim().length).toBeGreaterThan(5);

    await assertZeroDailyScore20(page, 'progress-view');

    // 4. Verify ParentView 8-subject breakdown, Ateliers + DST summary, and HTML export
    await navigateByHash(page, ROUTES.parent);
    const breakdown = page.getByTestId('parent-subject-breakdown');
    await expect(breakdown).toBeVisible();

    for (const subjectId of SUBJECT_IDS) {
      const subCard = page.getByTestId(`parent-subject-card-${subjectId}`);
      await expect(
        subCard,
        `Expected ParentView per-subject card [data-testid="parent-subject-card-${subjectId}"] (F29)`,
      ).toBeVisible();
    }

    const ateliersDstSummary = page.getByTestId('parent-ateliers-dst-summary');
    await expect(ateliersDstSummary).toBeVisible();
    const summaryText = await ateliersDstSummary.innerText();
    expect(summaryText).toMatch(/contr[ôo]le|dst/i);
    expect(summaryText).toMatch(/atelier|langue|anglais|grammaire|vocab/i);

    // Printable HTML export includes per-subject breakdown
    const { html } = await exportParentHtmlReport(page);
    expect(html).toMatch(/Math[ée]matiques/i);
    expect(html).toMatch(/Physique/i);
    expect(html).toMatch(/\/\s*20/);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-UP-F30: Final curriculum lock verifies 98 DSTs across all 8 subjects, >=10 Q each, and both Court & Bilan formats', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.explorer);

    // Explorer shortcut advertises 98 subjects
    await expect(page.getByTestId('explorer-open-controle-blanc')).toContainText('98');

    // Catalog totals exactly 98 DSTs
    const view = await resetControleBlancFilters(page);
    const allCards = view.getByTestId('controle-blanc-card');
    await expect(allCards).toHaveCount(EXPECTED_TOTAL_DST_COUNT);

    // Every single one of the 98 catalog cards has >= 10 questions
    const cardQuestionCounts = await allCards.evaluateAll((cards) =>
      cards.map((el) => {
        const id = el.getAttribute('data-dst-id') ?? 'unknown';
        const text = (el.textContent ?? '').trim();
        const m = text.match(/(\d+)\s*(?:questions?|q\b)/i);
        return {
          id,
          qCount: m?.[1] ? Number.parseInt(m[1], 10) : -1,
        };
      }),
    );

    const under10 = cardQuestionCounts.filter((c) => c.qCount < 10);
    expect(
      under10,
      `Found DSTs with < 10 questions in final 98-DST catalog: ${JSON.stringify(under10)}`,
    ).toEqual([]);

    // Exact per-subject counts sum to 98
    let sumPerSubject = 0;
    for (const sub of SUBJECT_IDS) {
      await view.getByTestId(`controle-blanc-filter-${sub}`).click();
      const count = await view.getByTestId('controle-blanc-card').count();
      expect(
        count,
        `Subject "${sub}" must have exactly ${EXPECTED_SUBJECT_DST_COUNTS[sub]} DSTs`,
      ).toBe(EXPECTED_SUBJECT_DST_COUNTS[sub]);
      sumPerSubject += count;
    }
    expect(sumPerSubject).toBe(EXPECTED_TOTAL_DST_COUNT);

    // Both Court & Bilan formats populated and partition all 98 DSTs
    await view.getByTestId('controle-blanc-filter-all').click();
    await view.getByTestId('controle-blanc-format-court').click();
    const courtCount = await view.getByTestId('controle-blanc-card').count();
    expect(courtCount).toBeGreaterThanOrEqual(10);

    await view.getByTestId('controle-blanc-format-bilan').click();
    const bilanCount = await view.getByTestId('controle-blanc-card').count();
    expect(bilanCount).toBeGreaterThanOrEqual(20);
    expect(courtCount + bilanCount).toBe(EXPECTED_TOTAL_DST_COUNT);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });
});
