import { expect } from '@playwright/test';
import type { Locator } from '@playwright/test';
import {
  ROUTES,
  SUBJECT_IDS,
  assertNoHorizontalOverflow,
  assertZeroDailyScore20,
  getNotebookToggleState,
  navigateByHash,
  navigateViaUi,
  readNumericStat,
} from './helpers/app';
import {
  ES_CONJ_CONTENT_REGEX,
  EXPLORER_TAB_EXAMPLES,
  EXPLORER_TAB_GLOSSARY,
  EXPLORER_TAB_METHODS,
  FAUX_AMIS_CONTENT_REGEX,
  FR_CONJ_TENSE_REGEX,
  NON_EN_GRAMMAR_BLEED_REGEX,
  VALEURS_DRILL_PROMPT_REGEX,
  VOCAB_REVEAL_BTN_REGEX,
  VOCAB_SRS_RATE_BTN_REGEX,
  WORD_COUNT_OK_REGEX,
  assertZeroForbiddenLocalLeaks,
  clickAtelierSubMode,
  clickControleBlancSubjectFilter,
  clickExplorerTab,
  extractReadinessPercent,
  fillEssayRubricMaxScores,
  generateFrenchEssayText,
  getAtelierDrillTextInputs,
  getHomeShortcut,
  getLanguageTabPanelText,
  installMockSpeechVoices,
  openControleBlancById,
  openExplorerChapter,
  openFreshApp,
  parseScore20,
  readHomePreviewMinutes,
  readSessionRemainingMinutes,
  selectSlowAudioRate075,
  submitControleBlancHandlingConfirm,
  switchLanguageAtelier,
  test,
  waitForIdbMetaKey,
  wordCountRegex,
} from './helpers/overhaul-helpers';
import {
  completeFullSession,
  getCurrentCardPhase,
  getCurrentCardSubject,
  interactWithCurrentCard,
} from './helpers/session-driver';
import {
  configureParentPin,
  exportParentHtmlReport,
  openBlockerAndSearch,
  scheduleExam,
  unlockParentWithPin,
} from './helpers/sync-parent';
import { futureDateIso } from './fixtures/test-data';

interface LangSrsMeta {
  enIrr?: Record<string, unknown>;
  vocab?: { en?: Record<string, unknown>; es?: Record<string, unknown> };
}

interface LangStatsMeta {
  conj?: { fr?: Record<string, unknown>; es?: Record<string, unknown> };
}

async function countWorkedExampleHeadings(detail: Locator): Promise<number> {
  const headingsRaw = await detail
    .locator('h3, h4, summary, button[aria-expanded]')
    .evaluateAll((els) =>
      els
        .filter((el) => !el.closest('[data-testid="explorer-lab-container"]'))
        .map((el) => (el.textContent ?? '').trim()),
    );
  return headingsRaw.filter(
    (h) =>
      h.length > 5 &&
      !/^exemples?(?:\s+(?:r[ée]solus?|corrig[ée]s?))?(?:\s*\(\d+\))?$/i.test(h) &&
      !/^labos?\s+interactifs/i.test(h),
  ).length;
}

test.describe('Tier 4 — Real-World 4e Student Application Scenarios', () => {
  test('T4-OV-01: Daily 4e student routine — Home shortcuts, Blocker prereq, 4e-first mini-block session, recap, and Progress check', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    test.slow();
    await openFreshApp(page, ROUTES.home);
    await assertZeroDailyScore20(page);

    // Verify Home polish & default notebook ON
    expect(await getNotebookToggleState(page)).toBe(true);
    expect(await page.getByTestId('home-blocker-shortcut').innerText()).toMatch(
      /30[\u00A0\u202F]s/,
    );
    await expect(
      getHomeShortcut(page, /ateliers?\s+langues|langues/i),
    ).toBeVisible();
    await expect(getHomeShortcut(page, /contr[ôo]le\s+blanc/i)).toBeVisible();

    // Student hits a homework snag -> opens BlockerDrawer & clicks a prerequisite -> verify close & transition
    await openBlockerAndSearch(page, 'Pythagore');
    const firstResult = page.getByTestId('blocker-result-card').first();
    const prereqBtn = firstResult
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

    // Return home, compare preview minutes with SessionPlayer Card 1, and complete daily session
    await navigateByHash(page, ROUTES.home);
    const homeMin = await readHomePreviewMinutes(page);
    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();
    expect(await readSessionRemainingMinutes(page)).toBe(homeMin);

    // Card 1 is 4e (not Rappels de 5e)
    expect(await page.getByTestId('session-card').innerText()).not.toMatch(
      /rappels?\s+de\s+5e/i,
    );

    // Inspect first 4 cards for mini-block subject continuity & concrete paper-pencil
    const seenSubjects: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      if (
        await page
          .getByTestId('session-recap')
          .isVisible()
          .catch(() => false)
      ) {
        break;
      }
      seenSubjects.push(await getCurrentCardSubject(page));
      const phase = await getCurrentCardPhase(page);
      if (phase === 'paper_pencil') {
        expect(await page.getByTestId('paper-pencil-card').innerText()).not.toMatch(
          /r[ée]dige les [ée]tapes de la m[ée]thode puis applique-la sur un exemple/i,
        );
      }
      await interactWithCurrentCard(page, {
        confidence: 'hesitant',
        checkConfidenceInvariant: true,
      });
    }
    expect(seenSubjects.some((s, idx) => idx > 0 && s === seenSubjects[idx - 1])).toBe(
      true,
    );

    // Finish remaining cards in session & verify recap + ProgressView (zero /20)
    await completeFullSession(page, {
      confidence: 'hesitant',
      assertZeroScore20: true,
      maxSteps: 30,
    });
    await page.getByTestId('session-finish-btn').click();
    await expect(page.getByTestId('home-launch-btn')).toBeVisible();

    await navigateViaUi(page, 'progress');
    await assertZeroDailyScore20(page);
    const streak = await readNumericStat(
      page.getByTestId('progress-streak-value'),
    );
    expect(streak).toBeGreaterThanOrEqual(1);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T4-OV-02: Complete multilingual study session across EN, ES, and FR with SRS persistence across reload', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    test.slow();
    await installMockSpeechVoices(page);
    await openFreshApp(page, ROUTES.home);

    // Open Language Ateliers directly from Home shortcut (button or link)
    const homeLangShortcut = getHomeShortcut(
      page,
      /ateliers?\s+langues|langues/i,
    );
    await expect(homeLangShortcut).toBeVisible();
    await homeLangShortcut.click();
    await expect(page.getByTestId('langues-view')).toBeVisible();

    // --- ENGLISH ---
    const view = await switchLanguageAtelier(page, 'en', 'verbs');
    const enVerbInputs = getAtelierDrillTextInputs(view);
    expect(await enVerbInputs.count()).toBeGreaterThanOrEqual(2);
    await enVerbInputs.nth(0).fill('wrote');
    await enVerbInputs.nth(1).fill('written');
    await view
      .getByRole('button', { name: /v[ée]rifier|valider|corriger/i })
      .first()
      .click();

    await switchLanguageAtelier(page, 'en', 'grammar');
    expect(await getLanguageTabPanelText(view)).not.toMatch(
      NON_EN_GRAMMAR_BLEED_REGEX,
    );

    await switchLanguageAtelier(page, 'en', 'vocab');
    expect(await getLanguageTabPanelText(view)).not.toContain('undefined');
    const practiceTrigger = view
      .locator('button:not([data-testid^="lang-tab-"]), [role="tab"]:not([data-testid^="lang-tab-"])')
      .filter({ hasText: /2\.\s*s['’]entra[îi]ner|me\s+tester\s+sur\s+cette\s+liste/i })
      .first();
    if (await practiceTrigger.isVisible().catch(() => false)) {
      await practiceTrigger.click();
    }
    const revealBtns = view
      .locator('button:not([data-testid^="lang-tab-"])')
      .filter({ hasText: VOCAB_REVEAL_BTN_REGEX });
    const beforeReveal = await revealBtns.count();
    expect(beforeReveal).toBeGreaterThanOrEqual(2);
    await revealBtns.first().click();
    expect(await revealBtns.count()).toBe(beforeReveal - 1);
    const rateBtn = view
      .locator('button:not([data-testid^="lang-tab-"])')
      .filter({ hasText: VOCAB_SRS_RATE_BTN_REGEX })
      .first();
    await expect(rateBtn).toBeVisible();
    await rateBtn.click();
    await clickAtelierSubMode(view, /faux[- ]?amis/i);
    expect(await getLanguageTabPanelText(view)).toMatch(FAUX_AMIS_CONTENT_REGEX);

    await switchLanguageAtelier(page, 'en', 'audio');
    expect(await view.locator('h3').first().innerText()).not.toMatch(
      /Meeting a New Classmate/i,
    );
    await expect(page.getByTestId('audio-transcript')).toBeHidden();
    await view
      .locator('button:not([data-testid^="lang-tab-"]), summary')
      .filter({
        hasText: /transcription|afficher\s+le\s+texte|voir\s+le\s+texte/i,
      })
      .first()
      .click();
    await expect(page.getByTestId('audio-transcript')).toBeVisible();
    await selectSlowAudioRate075(view);

    // --- SPANISH ---
    await switchLanguageAtelier(page, 'es', 'conjugation');
    const esConjPanel = await getLanguageTabPanelText(view);
    expect(esConjPanel).not.toMatch(FR_CONJ_TENSE_REGEX);
    expect(esConjPanel).toMatch(ES_CONJ_CONTENT_REGEX);

    await switchLanguageAtelier(page, 'es', 'audio');
    const esAudioHeading = await view.locator('h3').first().innerText();
    expect(esAudioHeading).not.toMatch(/¡Hola!\s*Me presento/i);
    expect(esAudioHeading).toMatch(
      /Recuerdos\s+de\s+Valencia|Campa[ñn]a\s+ecol[óo]gica/i,
    );

    // --- FRENCH ---
    await switchLanguageAtelier(page, 'fr', 'conjugation');
    await getAtelierDrillTextInputs(view).first().fill('je parle');
    await view
      .getByRole('button', { name: /v[ée]rifier|valider|corriger/i })
      .first()
      .click();
    await clickAtelierSubMode(view, /valeurs\s+des\s+temps/i);
    const valPanelText = await getLanguageTabPanelText(view);
    expect(
      valPanelText,
      'Expected actual Valeurs des temps drill prompt (« ... ») — not just open FR memos or tense descriptions',
    ).toMatch(VALEURS_DRILL_PROMPT_REGEX);
    expect(valPanelText).toMatch(
      /v[ée]rit[ée]\s+g[ée]n[ée]rale|arri[èe]re-plan|premier\s+plan|habitude|description|narration|[ée]nonciation|action\s+ponctuelle|ant[ée]rieure|hypoth[èe]se|politesse|quelle\s+est\s+la\s+valeur/i,
    );

    await switchLanguageAtelier(page, 'fr', 'writing');
    expect(await getLanguageTabPanelText(view)).toMatch(
      /La raison du plus fort/i,
    );
    await view.locator('textarea').first().fill(generateFrenchEssayText(175));
    const writingText175 = await getLanguageTabPanelText(view);
    expect(writingText175).toMatch(wordCountRegex(175));
    expect(writingText175).toMatch(WORD_COUNT_OK_REGEX);
    expect(writingText175).not.toMatch(/en\s+cours|trop\s+court|trop\s+long/i);

    // Verify IndexedDB commit and persistence across full page reload
    await waitForIdbMetaKey<LangSrsMeta>(page, 'langSRS', (v) =>
      Boolean(
        v?.enIrr &&
          Object.keys(v.enIrr).length > 0 &&
          v?.vocab?.en &&
          Object.keys(v.vocab.en).length > 0,
      ),
    );
    await waitForIdbMetaKey<LangStatsMeta>(page, 'langStats', (v) =>
      Boolean(v?.conj?.fr && Object.keys(v.conj.fr).length > 0),
    );

    await page.reload();
    await expect(page.getByTestId('langues-view')).toBeVisible();
    const persistedSrs = await waitForIdbMetaKey<LangSrsMeta>(
      page,
      'langSRS',
      (v) => Boolean(v?.enIrr && Object.keys(v.enIrr).length > 0),
    );
    expect(Object.keys(persistedSrs?.enIrr ?? {}).length).toBeGreaterThan(0);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T4-OV-03: Deep exploratory revision across Sciences and Humanities — 4 tabs, RichText, SVG labs, expanded acronyms, zero leaks', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    test.slow();
    await openFreshApp(page, ROUTES.explorer);

    // 1. maths/m_pow: RichText <sup> + all 6 worked examples
    const powDetail = await openExplorerChapter(page, 'maths', 'm_pow');
    await clickExplorerTab(powDetail, EXPLORER_TAB_METHODS);
    expect(await powDetail.locator('sup').count()).toBeGreaterThanOrEqual(4);
    await clickExplorerTab(powDetail, EXPLORER_TAB_EXAMPLES);
    expect(await countWorkedExampleHeadings(powDetail)).toBeGreaterThanOrEqual(6);

    // 2. maths/m_pyth: all 7 unique worked examples + dynamic SVG lab + glossary
    const pythDetail = await openExplorerChapter(page, 'maths', 'm_pyth');
    const pythLab = page.locator(
      '[data-testid="interactive-lab"][data-lab-type="labo_pythagore"]',
    );
    await expect(pythLab.locator('svg').first()).toBeVisible();
    expect(await pythLab.innerText()).not.toMatch(/\b\d+\.\d{2}\b/);
    await clickExplorerTab(pythDetail, EXPLORER_TAB_EXAMPLES);
    expect(await countWorkedExampleHeadings(pythDetail)).toBeGreaterThanOrEqual(
      7,
    );
    await clickExplorerTab(pythDetail, EXPLORER_TAB_GLOSSARY);
    await expect(pythDetail).toContainText(/triplet\s+pythagoricien/i);
    await expect(pythDetail).toContainText(
      /contrapos[ée]e|carr[ée]\s+parfait|valeur\s+exacte/i,
    );
    assertZeroForbiddenLocalLeaks(
      await pythDetail.innerText(),
      'T4-OV-03 maths/m_pyth',
    );

    // 3. phys/p_int: dynamic SVG LaboCircuit + zero local leaks
    const pIntDetail = await openExplorerChapter(page, 'phys', 'p_int');
    await expect(
      page
        .locator('[data-testid="interactive-lab"][data-lab-type="labo"] svg')
        .first(),
    ).toBeVisible();
    assertZeroForbiddenLocalLeaks(
      await pIntDetail.innerText(),
      'T4-OV-03 phys/p_int',
    );

    // 4. phys/p_mat: LaboChimie equation balancer (no pH slider!) + <sub>
    const pMatDetail = await openExplorerChapter(page, 'phys', 'p_mat');
    const chimieLab = page.locator(
      '[data-testid="interactive-lab"][data-lab-type="labo_chimie"]',
    );
    await expect(chimieLab).toBeVisible();
    expect(await chimieLab.innerText()).not.toMatch(/\bpH\b/);
    await clickExplorerTab(pMatDetail, EXPLORER_TAB_METHODS);
    expect(await pMatDetail.locator('sub').count()).toBeGreaterThanOrEqual(3);

    // 5. svt/s_geo: tectonic SVG + hotspots
    await openExplorerChapter(page, 'svt', 's_geo');
    const svtLab = page.locator(
      '[data-testid="interactive-lab"][data-lab-type="labo_schema_svt"]',
    );
    await expect(svtLab.locator('svg').first()).toBeVisible();

    // 6. hg/g_mer: SVG world map markers
    await openExplorerChapter(page, 'hg', 'g_mer');
    const mapLab = page.locator(
      '[data-testid="interactive-lab"][data-lab-type="labo_carte_reperes"]',
    );
    await expect(mapLab.locator('svg').first()).toBeVisible();

    // 7. en/a_past: LaboLangBuilder multi-item + expanded BV acronym
    const aPastDetail = await openExplorerChapter(page, 'en', 'a_past');
    const builderLab = page.locator(
      '[data-testid="interactive-lab"][data-lab-type="labo_lang_builder"]',
    );
    await expect(builderLab).toContainText(/1\s*\/\s*3/);
    await clickExplorerTab(aPastDetail, EXPLORER_TAB_METHODS);
    await expect(aPastDetail).toContainText(/base\s+verbale/i);

    await assertNoHorizontalOverflow(page);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T4-OV-04: Exam prep across all 8 subjects, standalone EN & FR essay DSTs, Parent PIN gate, calibrated /20, unified readiness, and HTML export', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    test.slow();
    await openFreshApp(page, ROUTES.home);

    // 1. Schedule upcoming Maths exam and complete 3 practice cards
    await scheduleExam(page, {
      subject: 'maths',
      chapterId: 'm_pyth',
      dateIso: futureDateIso(6),
      title: 'Brevet blanc Pythagore',
    });
    const pythDetail = await openExplorerChapter(page, 'maths', 'm_pyth');
    await pythDetail.getByTestId('explorer-method-practice-btn').first().click();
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

    // 2. Open Contrôle Blanc via Home direct shortcut and verify all 8 subjects + zero leaks
    await navigateByHash(page, ROUTES.home);
    const homeCbShortcut = getHomeShortcut(page, /contr[ôo]le\s+blanc/i);
    await expect(homeCbShortcut).toBeVisible();
    await homeCbShortcut.click();
    const cbView = page.getByTestId('controle-blanc-view');
    await expect(cbView).toBeVisible();
    assertZeroForbiddenLocalLeaks(
      await cbView.innerText(),
      'T4-OV-04 ControleBlanc catalog',
    );

    for (const subject of SUBJECT_IDS) {
      await clickControleBlancSubjectFilter(cbView, subject);
      expect(
        await page.getByTestId('controle-blanc-card').count(),
        `Expected >= 1 DST for subject ${subject}`,
      ).toBeGreaterThanOrEqual(1);
    }

    // 3. Complete standalone EN mock exam (zero "trois feuilles", >= 2 cloze gaps)
    await openControleBlancById(page, 'a_kill_rumours_202611:dst0');
    const enDstText = await cbView.innerText();
    assertZeroForbiddenLocalLeaks(enDstText, 'T4-OV-04 EN dst0');
    expect(enDstText).not.toMatch(/trois\s+feuilles/i);
    const gaps = cbView.locator('input[aria-label^="Trou"]');
    const gapCount = await gaps.count();
    expect(
      gapCount,
      'Expected >= 2 cloze gaps in standalone EN DST',
    ).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < gapCount; i += 1) {
      await gaps.nth(i).fill('saw');
    }
    await submitControleBlancHandlingConfirm(page);
    await expect(page.getByTestId('controle-blanc-score20')).toBeVisible();

    // 4. Complete FR La Fontaine essay with 175 words + rubric self-eval (> 0/20)
    await openControleBlancById(page, 'f_paragraphe_argumente_202611:dst0');
    await cbView
      .getByTestId('card-text-input')
      .first()
      .fill(generateFrenchEssayText(175));
    await fillEssayRubricMaxScores(cbView);
    await submitControleBlancHandlingConfirm(page);
    expect(
      await parseScore20(page.getByTestId('controle-blanc-score20')),
    ).toBeGreaterThan(0);

    // 5. Parent check-in: configure PIN, lock by navigating away, unlock with PIN, check calibrated /20, unified readiness, and HTML export
    await navigateByHash(page, ROUTES.parent);
    await configureParentPin(page, '2468');

    await navigateByHash(page, ROUTES.home);
    const homePct = await extractReadinessPercent(
      page.getByTestId('home-upcoming-exams'),
    );

    await navigateByHash(page, ROUTES.progress);
    const progressPct = await extractReadinessPercent(
      page.getByTestId('progress-exam-readiness'),
    );

    await navigateByHash(page, ROUTES.parent);
    await unlockParentWithPin(page, '2468');
    await expect(page.getByTestId('parent-digest')).toBeVisible();

    const parentScore = await parseScore20(
      page.getByTestId('parent-score20-estimate'),
    );
    expect(parentScore).toBeGreaterThanOrEqual(0);
    expect(parentScore).toBeLessThanOrEqual(20);

    const parentPct = await extractReadinessPercent(
      page.getByTestId('parent-exam-readiness'),
    );
    expect(homePct).toBe(progressPct);
    expect(progressPct).toBe(parentPct);

    const report = await exportParentHtmlReport(page);
    expect(report.filename).toMatch(/\.html$/i);
    expect(report.html.length).toBeGreaterThan(200);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });
});
