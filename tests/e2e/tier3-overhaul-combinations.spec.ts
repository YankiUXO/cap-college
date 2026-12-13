import { expect } from '@playwright/test';
import {
  ROUTES,
  assertNoHorizontalOverflow,
  assertZeroDailyScore20,
  isDarkModeActive,
  navigateByHash,
  openApp,
  setNotebookToggle,
  setTheme,
} from './helpers/app';
import { withOfflineContext } from './helpers/network';
import {
  EXPLORER_TAB_COURS,
  EXPLORER_TAB_EXAMPLES,
  EXPLORER_TAB_GLOSSARY,
  EXPLORER_TAB_METHODS,
  VOCAB_REVEAL_BTN_REGEX,
  VOCAB_SRS_RATE_BTN_REGEX,
  assertControleBlancTimerActivates,
  clickControleBlancSubjectFilter,
  clickExplorerTab,
  extractReadinessPercent,
  fillEssayRubricMaxScores,
  generateFrenchEssayText,
  getAtelierDrillTextInputs,
  getHomeShortcut,
  openExplorerChapter,
  openFreshApp,
  parseScore20,
  readIdbMetaKey,
  submitControleBlancHandlingConfirm,
  switchLanguageAtelier,
  test,
  waitForIdbMetaKey,
  waitNextAnimationFrame,
} from './helpers/overhaul-helpers';
import {
  getCurrentCardPhase,
  getCurrentCardSubject,
  interactWithCurrentCard,
} from './helpers/session-driver';
import {
  applySyncCode,
  exportJsonBackup,
  generateSyncCodeAndQr,
  openBlockerAndSearch,
  scheduleExam,
  uploadJsonFile,
} from './helpers/sync-parent';
import { futureDateIso } from './fixtures/test-data';

interface LangSrsMeta {
  enIrr?: Record<string, unknown>;
  vocab?: { en?: Record<string, unknown>; es?: Record<string, unknown> };
}

interface LangStatsMeta {
  conj?: { fr?: Record<string, unknown>; es?: Record<string, unknown> };
}

test.describe('Tier 3 — Cross-Feature Pairwise Interactions', () => {
  test('T3-OV-01: Explorer targeted method practice + Blocker prerequisite jump + Unified Exam Readiness across Home, Progress, and Parent', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.home);

    await scheduleExam(page, {
      subject: 'maths',
      chapterId: 'm_pyth',
      dateIso: futureDateIso(5),
      title: 'DST Pythagore Pairwise',
    });

    // Launch method #2 targeted practice from Explorer
    const detail = await openExplorerChapter(page, 'maths', 'm_pyth');
    await clickExplorerTab(detail, EXPLORER_TAB_METHODS);
    await detail.getByTestId('explorer-method-practice-btn').nth(1).click();
    await expect(page.getByTestId('session-player')).toBeVisible();

    for (let i = 0; i < 3; i += 1) {
      if (
        await page
          .getByTestId('session-recap')
          .isVisible()
          .catch(() => false)
      ) {
        break;
      }
      await interactWithCurrentCard(page, { confidence: 'hesitant' });
    }

    // Open BlockerDrawer from Home, search Pythagore, and click a prerequisite button -> verify close & transition
    await navigateByHash(page, ROUTES.home);
    await openBlockerAndSearch(page, 'Pythagore');
    const firstCard = page.getByTestId('blocker-result-card').first();
    const prereqBtn = firstCard
      .locator(
        'button:not([data-testid="blocker-practice-btn"]):not([data-testid="blocker-socratic-btn"]):not([data-testid="socratic-copy-btn"])',
      )
      .first();
    await expect(prereqBtn).toBeVisible();
    await prereqBtn.click();
    await expect(page.getByTestId('blocker-drawer')).toBeHidden();
    await expect
      .poll(async () => {
        const inSession = await page
          .getByTestId('session-player')
          .isVisible()
          .catch(() => false);
        const inExplorer = await page
          .getByTestId('explorer-chapter-detail')
          .isVisible()
          .catch(() => false);
        return inSession || inExplorer;
      })
      .toBe(true);

    // Verify unified Exam Readiness % across Home, Progress, and Parent
    await navigateByHash(page, ROUTES.home);
    const homePct = await extractReadinessPercent(
      page.getByTestId('home-upcoming-exams'),
    );

    await navigateByHash(page, ROUTES.progress);
    const progressPct = await extractReadinessPercent(
      page.getByTestId('progress-exam-readiness'),
    );

    await navigateByHash(page, ROUTES.parent);
    const parentPct = await extractReadinessPercent(
      page.getByTestId('parent-exam-readiness'),
    );

    expect(homePct).toBe(progressPct);
    expect(progressPct).toBe(parentPct);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T3-OV-02: Language Ateliers multi-tab SRS persists across reload, CAP4E1 sync code, and JSON export/import', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    test.slow();
    await openFreshApp(page, ROUTES.langues);

    // 1. Complete exercises across 3 language tabs (EN verbs, EN vocab, FR conjugation)
    const view = await switchLanguageAtelier(page, 'en', 'verbs');
    const verbInputs = getAtelierDrillTextInputs(view);
    for (let i = 0; i < Math.min(await verbInputs.count(), 2); i += 1) {
      await verbInputs.nth(i).fill('spoke');
    }
    await view
      .getByRole('button', { name: /v[ée]rifier|valider|corriger/i })
      .first()
      .click();
    await waitForIdbMetaKey<LangSrsMeta>(page, 'langSRS', (v) =>
      Boolean(v?.enIrr && Object.keys(v.enIrr).length > 0),
    );

    await switchLanguageAtelier(page, 'en', 'vocab');
    const practiceTrigger = view
      .locator('button:not([data-testid^="lang-tab-"]), [role="tab"]:not([data-testid^="lang-tab-"])')
      .filter({ hasText: /2\.\s*s['’]entra[îi]ner|me\s+tester\s+sur\s+cette\s+liste/i })
      .first();
    if (await practiceTrigger.isVisible().catch(() => false)) {
      await practiceTrigger.click();
    }
    const revealBtn = view
      .locator('button:not([data-testid^="lang-tab-"])')
      .filter({ hasText: VOCAB_REVEAL_BTN_REGEX })
      .first();
    if (await revealBtn.isVisible().catch(() => false)) {
      await revealBtn.click();
    }
    const rateBtn = view
      .locator('button:not([data-testid^="lang-tab-"])')
      .filter({ hasText: VOCAB_SRS_RATE_BTN_REGEX })
      .first();
    await expect(rateBtn).toBeVisible();
    await rateBtn.click();
    await waitForIdbMetaKey<LangSrsMeta>(page, 'langSRS', (v) =>
      Boolean(v?.vocab?.en && Object.keys(v.vocab.en).length > 0),
    );

    await switchLanguageAtelier(page, 'fr', 'conjugation');
    await getAtelierDrillTextInputs(view).first().fill('je parle');
    await view
      .getByRole('button', { name: /v[ée]rifier|valider|corriger/i })
      .first()
      .click();
    await waitForIdbMetaKey<LangStatsMeta>(page, 'langStats', (v) =>
      Boolean(v?.conj?.fr && Object.keys(v.conj.fr).length > 0),
    );

    // 2. Reload persistence check
    await page.reload();
    await expect(page.getByTestId('langues-view')).toBeVisible();
    const afterReloadSrs = await waitForIdbMetaKey<LangSrsMeta>(
      page,
      'langSRS',
      (v) =>
        Boolean(
          v?.enIrr &&
            Object.keys(v.enIrr).length > 0 &&
            v?.vocab?.en &&
            Object.keys(v.vocab.en).length > 0,
        ),
    );
    expect(Object.keys(afterReloadSrs?.enIrr ?? {}).length).toBeGreaterThan(0);

    // 3. Export CAP4E1 sync code and JSON backup on Device A
    await navigateByHash(page, ROUTES.settings);
    const { code } = await generateSyncCodeAndQr(page);
    const backup = await exportJsonBackup(page);
    expect(code).toMatch(/^CAP4E1:/);
    expect(backup.raw.length).toBeGreaterThan(50);

    // 4. Clean reset (Device B) -> apply CAP4E1 sync code -> verify langSRS & langStats transferred
    await openApp(page, ROUTES.settings, {
      attachNetworkGuard: false,
      resetData: true,
    });
    const emptyCheck = await readIdbMetaKey<LangSrsMeta>(page, 'langSRS');
    expect(Object.keys(emptyCheck?.enIrr ?? {}).length).toBe(0);

    await applySyncCode(page, code);
    await waitForIdbMetaKey<LangSrsMeta>(
      page,
      'langSRS',
      (v) =>
        Boolean(
          v?.enIrr &&
            Object.keys(v.enIrr).length > 0 &&
            v?.vocab?.en &&
            Object.keys(v.vocab.en).length > 0,
        ),
      { message: 'Expected CAP4E1 sync code to transfer langSRS' },
    );
    await waitForIdbMetaKey<LangStatsMeta>(
      page,
      'langStats',
      (v) => Boolean(v?.conj?.fr && Object.keys(v.conj.fr).length > 0),
      { message: 'Expected CAP4E1 sync code to transfer langStats' },
    );

    // 5. Clean reset (Device C) -> import JSON backup -> verify langSRS & langStats restored
    await openApp(page, ROUTES.settings, {
      attachNetworkGuard: false,
      resetData: true,
    });
    await uploadJsonFile(
      page.getByTestId('settings-import-json-input'),
      backup.filename,
      backup.raw,
    );
    await waitForIdbMetaKey<LangSrsMeta>(
      page,
      'langSRS',
      (v) => Boolean(v?.enIrr && Object.keys(v.enIrr).length > 0),
      { message: 'Expected JSON import to restore langSRS' },
    );

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T3-OV-03: ControleBlanc filter + search + timer + FR essay rubric unlocks calibrated Parent /20', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    test.slow();
    await openFreshApp(page, ROUTES.parent);

    // Cold-start Parent /20 is hidden/calibrating
    const parentScoreBox = page.getByTestId('parent-score20-estimate');
    await expect(parentScoreBox).toBeVisible();
    expect(await parentScoreBox.innerText()).not.toMatch(
      /\b\d+(?:[.,]\d+)?\s*\/\s*20\b/,
    );

    // Filter Français + search "Loup" -> open La Fontaine essay -> activate timer -> write 175 words + rubric -> grade
    await navigateByHash(page, ROUTES.controleBlanc);
    const view = page.getByTestId('controle-blanc-view');
    await clickControleBlancSubjectFilter(view, 'fr');
    const searchInput = view
      .locator('input[type="search"], input[placeholder*="Recherch" i]')
      .first();
    await searchInput.fill('Loup');

    const loupCard = page.locator(
      '[data-testid="controle-blanc-card"][data-dst-id="f_paragraphe_argumente_202611:dst0"]',
    );
    await expect(loupCard).toBeVisible();
    await loupCard.getByTestId('controle-blanc-start-btn').click();
    await expect(page.getByTestId('controle-blanc-submit-btn')).toBeVisible();

    await assertControleBlancTimerActivates(view);

    await view
      .getByTestId('card-text-input')
      .first()
      .fill(generateFrenchEssayText(175));
    await fillEssayRubricMaxScores(view);

    await submitControleBlancHandlingConfirm(page);
    const dstScore = await parseScore20(
      page.getByTestId('controle-blanc-score20'),
    );
    expect(dstScore).toBeGreaterThan(0);

    // Return to ParentView -> /20 is now unlocked and calibrated
    await navigateByHash(page, ROUTES.parent);
    const calibratedParentScore = await parseScore20(parentScoreBox);
    expect(calibratedParentScore).toBeGreaterThan(0);
    expect(calibratedParentScore).toBeLessThanOrEqual(20);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T3-OV-04: 4e-first daily session + notebook toggle OFF + mini-blocks + RichText sup inside SessionPlayer', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.home);
    await setNotebookToggle(page, true);
    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();

    // 4e-first & mini-block grouping
    expect(await page.getByTestId('session-card').innerText()).not.toMatch(
      /rappels?\s+de\s+5e/i,
    );
    const subjects: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      if (
        await page
          .getByTestId('session-recap')
          .isVisible()
          .catch(() => false)
      ) {
        break;
      }
      subjects.push(await getCurrentCardSubject(page));
      await interactWithCurrentCard(page, { confidence: 'hesitant' });
    }
    expect(subjects.some((s, idx) => idx > 0 && s === subjects[idx - 1])).toBe(
      true,
    );

    // Switch notebook OFF -> practice maths/m_pow -> zero paper_pencil cards + genuine <sup> in worked_example
    await navigateByHash(page, ROUTES.home);
    await setNotebookToggle(page, false);

    const powDetail = await openExplorerChapter(page, 'maths', 'm_pow');
    await powDetail.getByTestId('explorer-chapter-practice-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();

    let sawSupInSession = false;
    for (let step = 0; step < 12; step += 1) {
      if (
        await page
          .getByTestId('session-recap')
          .isVisible()
          .catch(() => false)
      ) {
        break;
      }
      const phase = await getCurrentCardPhase(page);
      expect(
        phase,
        'With notebook toggle OFF, SessionPlayer must not serve paper_pencil cards',
      ).not.toBe('paper_pencil');

      if (phase === 'worked_example') {
        const supCount = await page
          .locator('[data-testid="session-card"] sup')
          .count();
        if (supCount > 0) {
          sawSupInSession = true;
        }
      }
      await assertZeroDailyScore20(page, 'session-player', {
        excludeExerciseContent: true,
      });
      await interactWithCurrentCard(page, { confidence: 'hesitant' });
    }
    expect(
      sawSupInSession,
      'Expected genuine <sup> RichText inside maths/m_pow worked_example session card',
    ).toBe(true);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T3-OV-05: Explorer 4 tabs + Dark mode semantic CSS + SVG Lab interaction + method practice handoff', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.settings);
    await setTheme(page, 'dark');
    expect(await isDarkModeActive(page)).toBe(true);

    // 1. phys/p_mat in dark mode: LaboChimie eq balancer without pH slider
    await openExplorerChapter(page, 'phys', 'p_mat');
    const chimieLab = page.locator(
      '[data-testid="interactive-lab"][data-lab-type="labo_chimie"]',
    );
    await expect(chimieLab).toBeVisible();
    expect(await chimieLab.innerText()).not.toMatch(/\bpH\b/);
    await assertNoHorizontalOverflow(page);

    // 2. maths/m_pyth in dark mode: browse all 4 tabs + SVG lab + launch method practice
    const pythDetail = await openExplorerChapter(page, 'maths', 'm_pyth');
    const pythLab = page.locator(
      '[data-testid="interactive-lab"][data-lab-type="labo_pythagore"]',
    );
    await expect(pythLab.locator('svg').first()).toBeVisible();

    for (const tabRegex of [
      EXPLORER_TAB_COURS,
      EXPLORER_TAB_EXAMPLES,
      EXPLORER_TAB_GLOSSARY,
      EXPLORER_TAB_METHODS,
    ]) {
      await clickExplorerTab(pythDetail, tabRegex);
      await waitNextAnimationFrame(page);
      await assertNoHorizontalOverflow(page);
    }

    await pythDetail.getByTestId('explorer-method-practice-btn').nth(0).click();
    await expect(page.getByTestId('session-player')).toBeVisible();
    expect(await isDarkModeActive(page)).toBe(true);
    await assertNoHorizontalOverflow(page);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T3-OV-06: Offline mode supports Home shortcuts, Language Ateliers (per-language filtered tabs), Explorer 4-tab view + SVG labs, and ControleBlanc filters', async ({
    page,
    context,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.home);

    await withOfflineContext(context, async () => {
      // Navigate to Language Ateliers via Home shortcut (button or link) while offline
      const homeLangBtn = getHomeShortcut(page, /ateliers?\s+langues|langues/i);
      await expect(homeLangBtn).toBeVisible();
      await homeLangBtn.click();
      await expect(page.getByTestId('langues-view')).toBeVisible();

      await switchLanguageAtelier(page, 'en', 'vocab');
      await switchLanguageAtelier(page, 'fr', 'conjugation');

      // Navigate to Explorer 4-tab view + SVG lab while offline
      const pythDetail = await openExplorerChapter(page, 'maths', 'm_pyth');
      await expect(
        page
          .locator(
            '[data-testid="interactive-lab"][data-lab-type="labo_pythagore"] svg',
          )
          .first(),
      ).toBeVisible();
      await clickExplorerTab(pythDetail, EXPLORER_TAB_EXAMPLES);

      // Navigate to Contrôle Blanc and filter subjects while offline
      await navigateByHash(page, ROUTES.controleBlanc);
      const cbView = page.getByTestId('controle-blanc-view');
      await clickControleBlancSubjectFilter(cbView, 'svt');
      expect(
        await page.getByTestId('controle-blanc-card').count(),
      ).toBeGreaterThanOrEqual(3);
    });

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });
});
