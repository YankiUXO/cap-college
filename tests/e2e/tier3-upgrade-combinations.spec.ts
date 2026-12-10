import {
  ROUTES,
  SUBJECT_IDS,
  answerCurrentSessionCard,
  answerQuestionInContainer,
  assertZeroDailyScore20,
  completeOneLanguageAtelierExercise,
  createDeviceBContext,
  expect,
  generateChapterControleBlanc,
  getCurrentCardPhase,
  interactWithCurrentCard,
  navigateByHash,
  openFreshApp,
  openUpgradeControleBlancById,
  openUpgradeExplorerChapter,
  readAllIdbStoreEntries,
  readIdbMetaKey,
  readNumericStat,
  setStudyPaceInSettings,
  submitControleBlancViaCustomModal,
  test,
} from './helpers/upgrade-helpers';
import type { ControleBlancResultRecord } from './helpers/upgrade-helpers';
import { applySyncCode, generateSyncCodeAndQr } from './helpers/sync-parent';

test.describe('Tier 3 — Upgrade Pairwise Cross-Feature Combinations (T3-UP-01..04)', () => {
  test('T3-UP-01: Explorer -> linked DST -> wrong submit -> FSRS remediation mini-session -> Enter key navigation', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.explorer);

    // 1. Open Explorer chapter with linked DSTs and launch directly
    const detail = await openUpgradeExplorerChapter(page, 'svt', 's_geo');
    const linked = detail.getByTestId('explorer-linked-dsts');
    await expect(linked).toBeVisible();
    await linked.getByTestId('explorer-launch-dst-btn').first().click();

    const cbView = page.getByTestId('controle-blanc-view');
    await expect(cbView.getByTestId('controle-blanc-submit-btn')).toBeVisible();

    // 2. Answer Q1 wrongly and submit via custom confirm modal to guarantee failed notions
    await answerQuestionInContainer(cbView.getByTestId('card-input-area').first(), {
      wrongAnswer: true,
      numValue: '999999',
      textValue: 'zzz_wrong_remediation',
    });
    await submitControleBlancViaCustomModal(page, { expectModal: true });

    await expect(cbView.getByTestId('controle-blanc-notion-recap')).toBeVisible();

    // 3. Launch targeted FSRS remediation mini-session
    const remediateBtn = cbView.getByTestId('controle-blanc-remediate-btn');
    await expect(remediateBtn).toBeVisible();
    await remediateBtn.click();

    await expect(page.getByTestId('session-player')).toBeVisible();
    await expect(page.getByTestId('session-card')).toBeVisible();

    // 4. Drive remediation session using Enter key submit & advance
    let completedWithEnter = false;
    for (let step = 0; step < 6 && !completedWithEnter; step += 1) {
      if (
        await page
          .getByTestId('session-recap')
          .isVisible()
          .catch(() => false)
      ) {
        break;
      }
      const phase = await getCurrentCardPhase(page);
      if (phase === 'worked_example' || phase === 'paper_pencil' || phase === 'flashcard_recall') {
        await interactWithCurrentCard(page, {
          confidence: 'hesitant',
          paperChecks: [0, 1, 2],
          flashcardRating: 'good',
          skipGuidedToTest: false,
        });
        continue;
      }

      await answerCurrentSessionCard(page, {
        viaEnterKey: true,
        confidence: 'hesitant',
        revealHints: true,
        advance: true,
      });
      completedWithEnter = true;
    }

    expect(
      completedWithEnter,
      'Expected to submit & advance at least one remediation card using Enter key',
    ).toBe(true);
    await assertZeroDailyScore20(page, 'session-player', {
      excludeExerciseContent: true,
    });

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T3-UP-02: Contrôle blanc + Language Ateliers -> unified streak & ProgressView (zero /20) -> CAP4E1: sync -> Device B ParentView breakdown', async ({
    page,
    browser,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.home);

    // 1. Device A: complete Contrôle blanc + Language Atelier
    const cbView = await openUpgradeControleBlancById(page, 'p_int:dst3');
    await answerQuestionInContainer(cbView.getByTestId('card-input-area').nth(0));
    await answerQuestionInContainer(cbView.getByTestId('card-input-area').nth(1));
    await submitControleBlancViaCustomModal(page, { expectModal: true });

    await completeOneLanguageAtelierExercise(page, 'es');

    // 2. Device A: verify unified streak & ProgressView summaries with ZERO /20
    await navigateByHash(page, ROUTES.progress);
    expect(
      await readNumericStat(page.getByTestId('progress-streak-value')),
    ).toBeGreaterThanOrEqual(1);
    await expect(page.getByTestId('progress-dst-summary')).toBeVisible();
    await expect(page.getByTestId('progress-lang-summary')).toBeVisible();
    await assertZeroDailyScore20(page, 'progress-view');

    // 3. Export CAP4E1: sync code on Device A
    await navigateByHash(page, ROUTES.settings);
    const { code } = await generateSyncCodeAndQr(page);

    // 4. Apply sync code on isolated Device B and verify ParentView 8-subject breakdown + summaries
    const deviceB = await createDeviceBContext(browser, page);
    try {
      await openFreshApp(deviceB.page, ROUTES.home);
      await applySyncCode(deviceB.page, code);

      await navigateByHash(deviceB.page, ROUTES.parent);
      const breakdownB = deviceB.page.getByTestId('parent-subject-breakdown');
      await expect(breakdownB).toBeVisible();
      for (const sub of SUBJECT_IDS) {
        await expect(
          deviceB.page.getByTestId(`parent-subject-card-${sub}`),
        ).toBeVisible();
      }

      const physCardB = deviceB.page.getByTestId('parent-subject-card-phys');
      await expect(physCardB).toContainText(/\/\s*20/);

      const ateliersSummaryB = deviceB.page.getByTestId('parent-ateliers-dst-summary');
      await expect(ateliersSummaryB).toBeVisible();
      await expect(ateliersSummaryB).toContainText(/contr[ôo]le|dst/i);
      await expect(ateliersSummaryB).toContainText(/atelier|langue|espagnol|grammaire|vocab/i);

      await expect(deviceB.page.getByTestId('parent-score20-estimate')).toContainText(
        /\/\s*20/,
      );

      deviceB.networkGuard.assertZeroExternalRequests();
      deviceB.runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await deviceB.close();
    }

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T3-UP-03: Fast pace positioning failure triggers guided support while Mode Défi serves transversal challenges with 2-level hints', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.home);

    // Enable Rythme rapide / Défi
    await setStudyPaceInSettings(page, 'fast');

    // Launch unseen chapter maths/m_pyth -> starts directly in autonomy positioning test
    const pythDetail = await openUpgradeExplorerChapter(page, 'maths', 'm_pyth');
    await pythDetail.getByTestId('explorer-chapter-practice-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();
    expect(await getCurrentCardPhase(page)).toBe('autonomy');

    // Fail a fast-pace positioning (autonomy) card genuinely (verify card-diagnostic / "Pas tout à fait")
    const card = page.getByTestId('session-card');
    let failedPositioning = false;
    for (let attempt = 0; attempt < 8 && !failedPositioning; attempt += 1) {
      if (
        await page
          .getByTestId('session-recap')
          .isVisible()
          .catch(() => false)
      ) {
        break;
      }
      const phase = await getCurrentCardPhase(page);
      if (phase !== 'autonomy') {
        await interactWithCurrentCard(page, {
          confidence: 'hesitant',
          paperChecks: [0, 1, 2],
          flashcardRating: 'good',
          skipGuidedToTest: false,
        });
        continue;
      }

      await answerQuestionInContainer(card.getByTestId('card-input-area'), {
        wrongAnswer: true,
        numValue: '999999',
        textValue: 'zzz_wrong_positioning',
      });
      await card.getByTestId('confidence-hesitant').click();
      await card.getByTestId('card-submit-btn').click();

      const feedback = page.getByTestId('card-feedback');
      await expect(feedback).toBeVisible();
      const diagVisible = await feedback
        .getByTestId('card-diagnostic')
        .isVisible()
        .catch(() => false);
      const feedbackText = await feedback.innerText();
      if (diagVisible || /pas tout [àa] fait/i.test(feedbackText)) {
        failedPositioning = true;
      }
      await page.getByTestId('card-next-btn').click();
    }

    expect(
      failedPositioning,
      'Expected at least one fast-pace autonomy positioning card to be genuinely graded wrong',
    ).toBe(true);

    // Observe subsequent cards in the current session for guided fallback
    const guidedPhases = ['amorce', 'worked_example', 'fading', 'paper_pencil'];
    const phasesAfterFail: string[] = [];
    for (let step = 0; step < 6; step += 1) {
      if (
        await page
          .getByTestId('session-recap')
          .isVisible()
          .catch(() => false)
      ) {
        break;
      }
      const p = await getCurrentCardPhase(page);
      phasesAfterFail.push(p);
      if (guidedPhases.includes(p)) {
        break;
      }
      await interactWithCurrentCard(page, {
        confidence: 'hesitant',
        paperChecks: [0, 1, 2],
        flashcardRating: 'good',
        skipGuidedToTest: false,
      });
    }

    let sawGuidedFallback = phasesAfterFail.some((p) => guidedPhases.includes(p));

    // If not yet observed inline, re-open m_pyth practice from Explorer to verify failed notion drops back to guided phase
    if (!sawGuidedFallback) {
      const retryDetail = await openUpgradeExplorerChapter(page, 'maths', 'm_pyth');
      await retryDetail.getByTestId('explorer-chapter-practice-btn').click();
      await expect(page.getByTestId('session-player')).toBeVisible();

      for (let step = 0; step < 5 && !sawGuidedFallback; step += 1) {
        if (
          await page
            .getByTestId('session-recap')
            .isVisible()
            .catch(() => false)
        ) {
          break;
        }
        const p = await getCurrentCardPhase(page);
        phasesAfterFail.push(`retry:${p}`);
        if (guidedPhases.includes(p)) {
          sawGuidedFallback = true;
          break;
        }
        await interactWithCurrentCard(page, {
          confidence: 'hesitant',
          paperChecks: [0, 1, 2],
          flashcardRating: 'good',
          skipGuidedToTest: false,
        });
      }
    }

    const notions = await readAllIdbStoreEntries<{
      attempts?: number;
      correct?: number;
      masteryScore?: number;
    }>(page, 'notions');
    expect(notions.length).toBeGreaterThanOrEqual(1);

    expect(
      sawGuidedFallback,
      `Expected fast-pace positioning failure to drop back to a guided phase (${guidedPhases.join('/')}); observed phases=${JSON.stringify(phasesAfterFail)}`,
    ).toBe(true);

    // Now launch Mode Défi transversal from HomeView and verify badge + 2-level hints
    await navigateByHash(page, ROUTES.home);
    await page.getByTestId('home-challenge-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();
    await expect(page.getByTestId('card-defi-badge')).toBeVisible();

    let sawTwoLevelHint = false;
    for (let step = 0; step < 6 && !sawTwoLevelHint; step += 1) {
      if (
        await page
          .getByTestId('session-recap')
          .isVisible()
          .catch(() => false)
      ) {
        break;
      }
      const hintBtn = page.getByTestId('card-hint-btn');
      if (await hintBtn.isVisible().catch(() => false)) {
        await hintBtn.click();
        const hintBox = page.getByTestId('card-hint-box');
        await expect(hintBox).toBeVisible();
        const level1Text = (await hintBox.innerText()).trim();
        expect(level1Text.length).toBeGreaterThanOrEqual(8);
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
          sawTwoLevelHint = true;
          break;
        }
      }
      await interactWithCurrentCard(page, {
        confidence: 'hesitant',
        skipGuidedToTest: false,
      });
    }

    expect(
      sawTwoLevelHint,
      'Expected Mode Défi transversal challenge card with 2-level progressive hints',
    ).toBe(true);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T3-UP-04: On-the-fly generated chapter DST -> answer half + reload draft restore -> custom modal submit -> ParentView subject score', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.controleBlanc);

    // 1. Generate a Court DST on maths/m_pyth
    const view = await generateChapterControleBlanc(page, {
      subjectId: 'maths',
      chapterId: 'm_pyth',
      format: 'court',
    });

    const totalQ = await view.getByTestId('card-input-area').count();
    expect(totalQ).toBeGreaterThanOrEqual(10);
    const half = Math.ceil(totalQ / 2);

    // 2. Answer half of the questions
    for (let i = 0; i < half; i += 1) {
      await answerQuestionInContainer(view.getByTestId('card-input-area').nth(i));
    }
    await expect(view.getByTestId('controle-blanc-answered-count')).toContainText(
      new RegExp(`${half}\\s*\\/\\s*${totalQ}`),
    );

    // 3. Reload mid-exam and wait for active exam OR catalog cards to settle before branching
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(view).toBeVisible();
    await expect(
      view
        .locator('[data-testid="controle-blanc-submit-btn"], [data-testid="controle-blanc-card"]')
        .first(),
    ).toBeVisible();

    if (
      !(await view
        .getByTestId('controle-blanc-submit-btn')
        .isVisible()
        .catch(() => false))
    ) {
      const resumeDraftBtn = view
        .getByRole('button', { name: /reprendre.*brouillon|reprendre ce contr[ôo]le|brouillon/i })
        .first();
      await expect(
        resumeDraftBtn,
        'Expected generated DST draft to be restored automatically or via a Resume Draft CTA after reload',
      ).toBeVisible();
      await resumeDraftBtn.click();
      await expect(view.getByTestId('controle-blanc-submit-btn')).toBeVisible();
    }

    await expect(view.getByTestId('controle-blanc-draft-badge')).toBeVisible();
    await expect(view.getByTestId('controle-blanc-answered-count')).toContainText(
      new RegExp(`${half}\\s*\\/\\s*${totalQ}`),
    );

    // 4. Submit via custom confirmation modal
    await submitControleBlancViaCustomModal(page, { expectModal: true });

    const saved = await readIdbMetaKey<ControleBlancResultRecord[]>(
      page,
      'controleBlancResults',
    );
    expect(saved?.some((r) => r.subjectId === 'maths')).toBe(true);

    // 5. Verify ParentView Maths subject card reflects the generated DST result
    await navigateByHash(page, ROUTES.parent);
    const mathsCard = page.getByTestId('parent-subject-card-maths');
    await expect(mathsCard).toBeVisible();
    await expect(mathsCard).toContainText(/\/\s*20/);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });
});
