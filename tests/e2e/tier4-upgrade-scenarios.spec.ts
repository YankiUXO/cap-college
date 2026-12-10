import {
  ROUTES,
  SUBJECT_IDS,
  answerCurrentSessionCard,
  answerQuestionInContainer,
  assertExplorerBrowseChromeHidden,
  assertNoHorizontalOverflow,
  assertSvgTextsNonOverlappingAndInBounds,
  assertVisibleLanguageTabs,
  assertZeroDailyScore20,
  completeOneLanguageAtelierExercise,
  createDeviceBContext,
  expect,
  fillEssayRubricMaxScores,
  generateFrenchEssayText,
  getCurrentCardPhase,
  interactWithCurrentCard,
  navigateByHash,
  openFreshApp,
  openUpgradeControleBlancById,
  openUpgradeExplorerChapter,
  readNumericStat,
  resetControleBlancFilters,
  selectLanguageInAteliers,
  setStudyPaceInSettings,
  submitControleBlancViaCustomModal,
  test,
} from './helpers/upgrade-helpers';
import {
  applySyncCode,
  exportParentHtmlReport,
  generateSyncCodeAndQr,
  scheduleExam,
} from './helpers/sync-parent';
import { futureDateIso } from './fixtures/test-data';

test.describe('Tier 4 — Upgrade Real-World End-to-End Student & Parent Scenarios (T4-UP-01..02)', () => {
  test('T4-UP-01: Strong 4e Student Exam Prep Week & Parent Multi-Device Sync Review', async ({
    page,
    browser,
    runtimeGuard,
    networkGuard,
  }) => {
    test.setTimeout(120_000);

    // 1. Setup: Schedule Maths exam from ProgressView empty state & enable Rythme rapide / Défi
    await openFreshApp(page, ROUTES.progress);
    await page.getByTestId('progress-add-exam-btn').click();
    await expect(page.getByTestId('exam-modal')).toBeVisible();
    const examTitle = 'DST Pythagore Semaine Prochaine';
    await scheduleExam(page, {
      subject: 'maths',
      chapterId: 'm_pyth',
      dateIso: futureDateIso(7),
      title: examTitle,
    });
    await expect(page.getByTestId('progress-exam-readiness')).toContainText(examTitle);

    await setStudyPaceInSettings(page, 'fast');

    // 2. Explorer -> DST Bridge: open m_pyth, verify F10 declutter, F04 LaboPythagore, F16 linked DST
    const pythDetail = await openUpgradeExplorerChapter(page, 'maths', 'm_pyth');
    await assertExplorerBrowseChromeHidden(page, true);

    const labSvg = pythDetail.locator(
      '[data-testid="interactive-lab"][data-lab-type="labo_pythagore"] svg[role="img"]',
    );
    await expect(labSvg).toHaveAttribute('viewBox', '0 0 320 215');
    await assertSvgTextsNonOverlappingAndInBounds(labSvg, {
      tolerancePx: 1,
      minTexts: 6,
    });

    const linkedDsts = pythDetail.getByTestId('explorer-linked-dsts');
    await expect(linkedDsts).toBeVisible();
    const firstLaunchBtn = linkedDsts.getByTestId('explorer-launch-dst-btn').first();
    await expect(firstLaunchBtn).toBeVisible();
    const linkedDstIdAttr = await firstLaunchBtn.getAttribute('data-dst-id');
    await firstLaunchBtn.click();

    // Active DST: test sticky HUD, Qnav jump, answer 2 questions, reload for draft restore
    const cbView = page.getByTestId('controle-blanc-view');
    await expect(cbView.getByTestId('controle-blanc-submit-btn')).toBeVisible();
    await expect(cbView.getByTestId('controle-blanc-sticky-hud')).toBeVisible();
    await expect(cbView.getByTestId('controle-blanc-qnav-grid')).toBeVisible();

    const totalQ = await cbView.getByTestId('card-input-area').count();
    expect(totalQ).toBeGreaterThanOrEqual(10);

    // Record active DST title <h2> (NOT static page <h1> "Contrôle blanc volontaire (4e)")
    const activeDstTitle = (
      await cbView.locator('h2').first().innerText()
    ).trim();

    await answerQuestionInContainer(cbView.getByTestId('card-input-area').nth(0), {
      wrongAnswer: true,
      numValue: '999999',
      textValue: 'zzz_wrong_t4',
    });
    await cbView.getByTestId('controle-blanc-qnav-item-2').click();
    await answerQuestionInContainer(cbView.getByTestId('card-input-area').nth(2), {
      optionIndex: 0,
    });
    await expect(cbView.getByTestId('controle-blanc-answered-count')).toContainText(
      new RegExp(`2\\s*\\/\\s*${totalQ}`),
    );

    // Reload mid-exam and wait for active exam OR catalog cards to settle before branching
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(cbView).toBeVisible();
    await expect(
      cbView
        .locator('[data-testid="controle-blanc-submit-btn"], [data-testid="controle-blanc-card"]')
        .first(),
    ).toBeVisible();
    if (
      !(await cbView
        .getByTestId('controle-blanc-submit-btn')
        .isVisible()
        .catch(() => false))
    ) {
      if (linkedDstIdAttr) {
        await openUpgradeControleBlancById(page, linkedDstIdAttr);
      } else {
        await resetControleBlancFilters(page);
        const matchingCard = cbView
          .getByTestId('controle-blanc-card')
          .filter({ hasText: activeDstTitle.slice(0, 24) })
          .first();
        await expect(matchingCard).toBeVisible();
        await matchingCard.getByTestId('controle-blanc-start-btn').click();
        await expect(cbView.getByTestId('controle-blanc-submit-btn')).toBeVisible();
      }
    }

    await expect(cbView.getByTestId('controle-blanc-draft-badge')).toBeVisible();
    await expect(cbView.getByTestId('controle-blanc-answered-count')).toContainText(
      new RegExp(`2\\s*\\/\\s*${totalQ}`),
    );

    // Submit via custom confirmation modal
    await submitControleBlancViaCustomModal(page, { expectModal: true });

    // 3. Post-DST Remediation mini-session with Enter key navigation
    await expect(cbView.getByTestId('controle-blanc-notion-recap')).toBeVisible();
    const remediateBtn = cbView.getByTestId('controle-blanc-remediate-btn');
    await expect(remediateBtn).toBeVisible();
    await remediateBtn.click();

    await expect(page.getByTestId('session-player')).toBeVisible();
    let advancedWithEnter = false;
    for (let step = 0; step < 5 && !advancedWithEnter; step += 1) {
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
        advance: true,
      });
      advancedWithEnter = true;
    }
    expect(advancedWithEnter).toBe(true);

    // 4. Mode Défi transversal with 2-level progressive hints
    await navigateByHash(page, ROUTES.home);
    await page.getByTestId('home-challenge-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();
    await expect(page.getByTestId('card-defi-badge')).toBeVisible();

    let sawProgressiveHints = false;
    for (let step = 0; step < 6 && !sawProgressiveHints; step += 1) {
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
          sawProgressiveHints = true;
          break;
        }
      }
      await interactWithCurrentCard(page, {
        confidence: 'hesitant',
        skipGuidedToTest: false,
      });
    }
    expect(sawProgressiveHints).toBe(true);

    // 5. Language Ateliers: verify F09 tab filtering across EN/ES/FR + complete 1 EN exercise
    await selectLanguageInAteliers(page, 'en');
    await assertVisibleLanguageTabs(page, 'en');
    await selectLanguageInAteliers(page, 'es');
    await assertVisibleLanguageTabs(page, 'es');
    await selectLanguageInAteliers(page, 'fr');
    await assertVisibleLanguageTabs(page, 'fr');
    await completeOneLanguageAtelierExercise(page, 'en');

    // 6. Unified Progress & STRICT ZERO /20 in HomeView and ProgressView
    await navigateByHash(page, ROUTES.progress);
    expect(
      await readNumericStat(page.getByTestId('progress-streak-value')),
    ).toBeGreaterThanOrEqual(1);
    await expect(page.getByTestId('progress-dst-summary')).toBeVisible();
    await expect(page.getByTestId('progress-lang-summary')).toBeVisible();
    await expect(page.getByTestId('progress-exam-readiness')).toContainText(examTitle);
    await assertZeroDailyScore20(page, 'progress-view');

    await navigateByHash(page, ROUTES.home);
    await assertZeroDailyScore20(page, 'app-shell');

    // 7. Parent Multi-Device Sync (Device A -> Device B) & Standalone Printable HTML Export
    await navigateByHash(page, ROUTES.settings);
    const { code } = await generateSyncCodeAndQr(page);

    const deviceB = await createDeviceBContext(browser, page);
    try {
      await openFreshApp(deviceB.page, ROUTES.home);
      await applySyncCode(deviceB.page, code);

      await navigateByHash(deviceB.page, ROUTES.parent);
      await expect(deviceB.page.getByTestId('parent-score20-estimate')).toContainText(
        /\/\s*20/,
      );
      await expect(deviceB.page.getByTestId('parent-subject-breakdown')).toBeVisible();
      for (const sub of SUBJECT_IDS) {
        await expect(
          deviceB.page.getByTestId(`parent-subject-card-${sub}`),
        ).toBeVisible();
      }
      await expect(deviceB.page.getByTestId('parent-ateliers-dst-summary')).toBeVisible();

      // Zero 1/1 fragile false positive
      const helpTextB = await deviceB.page.getByTestId('parent-help-points').innerText();
      expect(helpTextB).not.toMatch(/1\s*\/\s*1\s*r[ée]ussite/i);

      // Export standalone HTML report
      const { html } = await exportParentHtmlReport(deviceB.page);
      expect(html).toMatch(/Math[ée]matiques/i);
      expect(html).toMatch(/\/\s*20/);

      await assertNoHorizontalOverflow(deviceB.page);
      deviceB.networkGuard.assertZeroExternalRequests();
      deviceB.runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await deviceB.close();
    }

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T4-UP-02: Humanities & Languages Bilan DST Session (Audio + Cloze + Essay) with Catalog History & Parent Breakdown', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    test.setTimeout(120_000);

    await openFreshApp(page, ROUTES.controleBlanc);
    const view = await resetControleBlancFilters(page);

    // 1. Verify Bilan format filter on EN (>= 1 EN Bilan) & FR (f_paragraphe_argumente_202611:dst0),
    // then open Anglais LV1 anchor a_kill_rumours_202611:dst0 regardless of court/bilan tagging
    await view.getByTestId('controle-blanc-format-bilan').click();
    await view.getByTestId('controle-blanc-filter-en').click();
    expect(
      await view.getByTestId('controle-blanc-card').count(),
      'Expected at least 1 Anglais LV1 Bilan DST in catalog',
    ).toBeGreaterThanOrEqual(1);

    await view.getByTestId('controle-blanc-filter-fr').click();
    await expect(
      view.locator(
        '[data-testid="controle-blanc-card"][data-dst-id="f_paragraphe_argumente_202611:dst0"]',
      ),
      'Expected Français DNB Bilan f_paragraphe_argumente_202611:dst0 under Bilan filter',
    ).toBeVisible();

    await view.getByTestId('controle-blanc-filter-en').click();
    const enCard = view.locator(
      '[data-testid="controle-blanc-card"][data-dst-id="a_kill_rumours_202611:dst0"]',
    );
    if (await enCard.isVisible().catch(() => false)) {
      await enCard.getByTestId('controle-blanc-start-btn').click();
      await expect(view.getByTestId('controle-blanc-submit-btn')).toBeVisible();
    } else {
      await openUpgradeControleBlancById(page, 'a_kill_rumours_202611:dst0');
    }

    // Verify audio bar & transcript accessibility
    const audioBar = view.getByTestId('dst-audio-bar').first();
    await expect(audioBar).toBeVisible();
    const transcript = audioBar.getByTestId('dst-audio-transcript');
    if (!(await transcript.isVisible().catch(() => false))) {
      const toggleBtn = audioBar
        .getByRole('button', { name: /transcription/i })
        .first();
      if (await toggleBtn.isVisible().catch(() => false)) {
        await toggleBtn.click();
      }
    }
    await expect(transcript).toBeVisible();

    // Fill Q0 6-gap cloze
    const q0Cloze = view.getByTestId('card-input-area').first();
    expect(await q0Cloze.locator('[data-testid^="cloze-gap-"]').count()).toBe(6);
    await answerQuestionInContainer(q0Cloze, { textValue: 'rumour' });

    // Write English essay pressing Enter for paragraph break without premature submit
    const enEssay = view.locator('textarea[data-testid="card-text-input"]').first();
    await expect(enEssay).toBeVisible();
    await enEssay.click();
    await enEssay.fill('Yesterday at school, a strange rumour started spreading quickly.');
    await enEssay.press('Enter');
    await enEssay.type('My friends and I decided to check the facts and tell the truth.');
    expect(await enEssay.inputValue()).toContain('\n');
    await expect(view.getByTestId('controle-blanc-score20')).toBeHidden();

    // Self-evaluate essay rubric & submit via custom confirmation modal
    await fillEssayRubricMaxScores(view.getByTestId('essay-rubric').first());
    await submitControleBlancViaCustomModal(page, { expectModal: true });

    // 2. Check catalog history badge & "Déjà faits" filter
    await resetControleBlancFilters(page);
    await view.getByTestId('controle-blanc-status-done').click();
    await expect(enCard).toBeVisible();
    const historyBadge = enCard.getByTestId('controle-blanc-history-badge');
    await expect(historyBadge).toBeVisible();
    await expect(historyBadge).toContainText(/fait/i);
    await expect(historyBadge).toContainText(/\/\s*20/);

    // 3. Switch to Français DNB Bilan (f_paragraphe_argumente_202611:dst0)
    await openUpgradeControleBlancById(page, 'f_paragraphe_argumente_202611:dst0');
    await expect(view.getByTestId('essay-source').first()).toBeVisible();
    const frEssay = view.locator('textarea[data-testid="card-text-input"]').first();
    await expect(frEssay).toBeVisible();
    await frEssay.fill(generateFrenchEssayText(90));
    await fillEssayRubricMaxScores(view.getByTestId('essay-rubric').first());
    await submitControleBlancViaCustomModal(page, { expectModal: true });

    // 4. Verify ParentView per-subject cards for EN & FR and clean viewport layout
    await navigateByHash(page, ROUTES.parent);
    await expect(page.getByTestId('parent-subject-breakdown')).toBeVisible();
    await expect(page.getByTestId('parent-subject-card-en')).toContainText(/\/\s*20/);
    await expect(page.getByTestId('parent-subject-card-fr')).toContainText(/\/\s*20/);
    await assertNoHorizontalOverflow(page);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });
});
