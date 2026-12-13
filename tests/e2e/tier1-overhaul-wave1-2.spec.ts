import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import {
  ROUTES,
  assertZeroDailyScore20,
  navigateByHash,
  navigateViaUi,
  setNotebookToggle,
} from './helpers/app';
import {
  ES_CONJ_CONTENT_REGEX,
  EXPLORER_TAB_METHODS,
  FAUX_AMIS_CONTENT_REGEX,
  FR_CONJ_COMPACT_RE,
  FR_CONJ_PRIMARY_RE,
  FR_CONJ_TENSE_REGEX,
  NON_EN_GRAMMAR_BLEED_REGEX,
  VALEURS_DRILL_PROMPT_REGEX,
  VISIBLE_LANGUAGE_TABS,
  VOCAB_REVEAL_BTN_REGEX,
  VOCAB_SRS_RATE_BTN_REGEX,
  WORD_COUNT_OK_REGEX,
  WORD_COUNT_UNDER_REGEX,
  assertControleBlancTimerActivates,
  assertScrollAtTop,
  clickAtelierSubMode,
  clickControleBlancSubjectFilter,
  clickExplorerTab,
  conjugateFrPresentWithPronoun,
  extractClozeExpectedWords,
  fillEssayRubricMaxScores,
  findConjugationDrillRow,
  findInnermostTfCard,
  generateFrenchEssayText,
  getAtelierDrillTextInputs,
  getLanguageTabPanelText,
  installMockSpeechVoices,
  isToggleCollapsed,
  openControleBlancById,
  openExplorerChapter,
  openFreshApp,
  parseScore20,
  reachFlashcardRecallCard,
  reachKnownOrderCard,
  readClozeGradedFeedbackText,
  readHomePreviewMinutes,
  readSessionRemainingMinutes,
  selectFrPresentTense,
  selectSlowAudioRate075,
  submitControleBlancHandlingConfirm,
  switchLanguageAtelier,
  test,
  waitForIdbMetaKey,
  waitNextAnimationFrame,
  wordCountRegex,
} from './helpers/overhaul-helpers';
import {
  classifyFeedbackText,
  getCurrentCardPhase,
  getCurrentCardSubject,
  interactWithCurrentCard,
} from './helpers/session-driver';
import { openBlockerAndSearch } from './helpers/sync-parent';

interface LangSrsMeta {
  enIrr?: Record<string, unknown>;
  vocab?: {
    en?: Record<string, unknown>;
    es?: Record<string, unknown>;
  };
  grammar?: Record<string, unknown>;
}

interface LangStatsMeta {
  conj?: {
    fr?: Record<string, unknown>;
    es?: Record<string, unknown>;
  };
}

const F1_INVARIABLE_SLICE_10: ReadonlySet<string> = new Set([
  'bet',
  'burst',
  'cost',
  'cut',
  'hit',
  'hurt',
  'let',
  'put',
  'quit',
  'read',
]);

const KNOWN_MULTI_FAMILY_VERBS: readonly string[] = [
  'arise',
  'become',
  'begin',
  'break',
  'bring',
  'build',
  'buy',
  'catch',
  'choose',
  'come',
  'draw',
  'drink',
  'drive',
  'eat',
  'fall',
  'feel',
  'fight',
  'find',
  'fly',
  'forget',
  'freeze',
  'give',
  'go',
  'grow',
  'hear',
  'hide',
  'hold',
  'keep',
  'know',
  'leave',
  'lose',
  'make',
  'meet',
  'ride',
  'ring',
  'rise',
  'run',
  'see',
  'sell',
  'send',
  'sing',
  'sit',
  'sleep',
  'speak',
  'spend',
  'stand',
  'steal',
  'swim',
  'take',
  'teach',
  'tell',
  'think',
  'throw',
  'understand',
  'wake',
  'wear',
  'win',
  'write',
];

const KNOWN_EN_GRAMMAR_TF: ReadonlyArray<{
  pattern: RegExp;
  expected: 'Vrai' | 'Faux';
}> = [
  { pattern: /where did you went/i, expected: 'Faux' },
  { pattern: /while i was reading, my brother was listening/i, expected: 'Vrai' },
  { pattern: /i am knowing the answer/i, expected: 'Faux' },
  { pattern: /what are you doing this evening/i, expected: 'Vrai' },
  { pattern: /i have seen this film yesterday/i, expected: 'Faux' },
  { pattern: /i have never eaten sushi/i, expected: 'Vrai' },
  { pattern: /he musts finish/i, expected: 'Faux' },
  { pattern: /may i open the window/i, expected: 'Vrai' },
  { pattern: /she will to come tomorrow/i, expected: 'Faux' },
  { pattern: /i am meeting paul at 6/i, expected: 'Vrai' },
];

async function readDstQcmOption0List(page: Page): Promise<string[]> {
  const opt0s = page.getByTestId('card-option-0');
  const count = await opt0s.count();
  const texts: string[] = [];
  for (let i = 0; i < count; i += 1) {
    texts.push((await opt0s.nth(i).innerText()).trim());
  }
  return texts;
}

async function readMatchSelectOptions(page: Page): Promise<string[][]> {
  const selects = page.locator('[data-testid="card-input-area"] select');
  const count = await selects.count();
  const lists: string[][] = [];
  for (let i = 0; i < count; i += 1) {
    const opts = await selects.nth(i).locator('option').allInnerTexts();
    lists.push(
      opts.map((o) => o.trim()).filter((o) => o && !/^choisir/i.test(o)),
    );
  }
  return lists;
}

test.describe('Tier 1 — Wave 1 & Wave 2 Overhaul (F01–F18)', () => {
  test('T1-OV-F01: QCM and match options are dynamically shuffled without answer-A bias', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.controleBlanc);

    // Run 1 of QCM-heavy + match DST (p_int:dst0 has 22 QCMs + 1 match with 8 choices)
    await openControleBlancById(page, 'p_int:dst0');
    const run1Opt0 = await readDstQcmOption0List(page);
    const run1MatchOpts = await readMatchSelectOptions(page);
    expect(run1Opt0.length).toBeGreaterThanOrEqual(15);
    expect(run1MatchOpts.length).toBeGreaterThanOrEqual(2);

    // Run 2 of the exact same DST to verify dynamic permutation via prepareQuestion()
    await openControleBlancById(page, 'p_int:dst0');
    const run2Opt0 = await readDstQcmOption0List(page);
    const run2MatchOpts = await readMatchSelectOptions(page);
    expect(run2Opt0.length).toBe(run1Opt0.length);

    let differentOption0Count = 0;
    for (let i = 0; i < run1Opt0.length; i += 1) {
      if (run1Opt0[i] !== run2Opt0[i]) {
        differentOption0Count += 1;
      }
    }
    expect(
      differentOption0Count,
      `Expected prepareQuestion() to permute QCM options across runs (only ${differentOption0Count}/${run1Opt0.length} option-0 labels changed)`,
    ).toBeGreaterThanOrEqual(5);

    // Match dropdown options must also be shuffled across runs
    const run1MatchFirst = (run1MatchOpts[0] ?? []).join('|');
    const run2MatchFirst = (run2MatchOpts[0] ?? []).join('|');
    let matchOrderChanged = run1MatchFirst !== run2MatchFirst;
    if (!matchOrderChanged) {
      await openControleBlancById(page, 'p_int:dst0');
      const run3MatchOpts = await readMatchSelectOptions(page);
      matchOrderChanged = (run3MatchOpts[0] ?? []).join('|') !== run1MatchFirst;
    }
    expect(
      matchOrderChanged,
      'Expected match <select> choices to be shuffled via _c across runs',
    ).toBe(true);

    // Selecting option A (card-option-0) on every QCM must NOT produce the old 85–100% score
    const allOpt0 = page.getByTestId('card-option-0');
    const opt0Count = await allOpt0.count();
    for (let i = 0; i < opt0Count; i += 1) {
      await allOpt0.nth(i).click();
    }
    await submitControleBlancHandlingConfirm(page);
    const scoreA = await parseScore20(page.getByTestId('controle-blanc-score20'));
    expect(
      scoreA,
      `Selecting option A on every QCM yielded ${scoreA}/20 — answer-A bias still present`,
    ).toBeLessThan(15);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-OV-F02: Order questions grade canonical sequence as correct (fixing string[] bug)', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    test.slow();
    await openFreshApp(page, ROUTES.explorer);

    const canonicalSeq = await reachKnownOrderCard(page);
    expect(
      canonicalSeq,
      'Expected to reach a chapter order autonomy question in f_recit / s4_risques / emc4_lib / s_nerf',
    ).not.toBeNull();
    expect(await getCurrentCardPhase(page)).toBe('autonomy');

    const inputArea = page.getByTestId('card-input-area');
    for (const itemText of canonicalSeq!) {
      const btn = inputArea
        .locator('button[aria-pressed="false"]')
        .filter({ hasText: itemText })
        .first();
      await expect(
        btn,
        `Expected unchosen order item button containing "${itemText}"`,
      ).toBeVisible();
      await btn.click();
    }

    // Hard Invariant #2: confidence calibration strictly required on autonomy order card
    await expect(page.getByTestId('card-confidence-group')).toBeVisible();
    await page.getByTestId('confidence-sure').click();

    await page.getByTestId('card-submit-btn').click();
    const feedback = page.getByTestId('card-feedback');
    await expect(feedback).toBeVisible();

    const feedbackText = await feedback.innerText();
    expect(
      classifyFeedbackText(feedbackText),
      `Canonical order [${canonicalSeq!.join(' -> ')}] was wrongly graded incorrect: ${feedbackText}`,
    ).toBe(false);
    expect(feedbackText).toMatch(/✓|bien\s+jou[ée]|bravo|correct|exact/i);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-OV-F03: Wrong answers systematically display expectedDisplay in SessionPlayer and ControleBlancView', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.home);

    // Part A: SessionPlayer wrong autonomy answer shows expected answer
    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();

    let sawWrongFeedbackWithExpected = false;
    for (let step = 0; step < 16; step += 1) {
      if (
        await page
          .getByTestId('session-recap')
          .isVisible()
          .catch(() => false)
      ) {
        break;
      }
      const phase = await getCurrentCardPhase(page);
      if (
        phase === 'amorce' ||
        phase === 'worked_example' ||
        phase === 'fading'
      ) {
        const skipBtn = page.getByTestId('card-skip-to-test-btn');
        if (await skipBtn.isVisible().catch(() => false)) {
          await skipBtn.click();
          await expect(page.getByTestId('card-phase-badge')).toHaveAttribute(
            'data-phase',
            'autonomy',
          );
        }
      }

      const activePhase = await getCurrentCardPhase(page);
      if (activePhase === 'autonomy') {
        const res = await interactWithCurrentCard(page, {
          confidence: 'hesitant',
          preferWrong: true,
          stopAfterSubmit: true,
          checkConfidenceInvariant: true,
        });
        if (res.wasIncorrect) {
          const fbText = res.feedbackText;
          expect(
            fbText,
            `Expected expectedDisplay in wrong SessionPlayer feedback, got: ${fbText}`,
          ).toMatch(
            /attendu|r[ée]ponse\s+attendue|bonne\s+r[ée]ponse|r[ée]ponse\s*:/i,
          );
          sawWrongFeedbackWithExpected = true;
          break;
        }
        await page.getByTestId('card-next-btn').click();
        continue;
      }

      await interactWithCurrentCard(page, {
        confidence: 'hesitant',
        skipGuidedToTest: false,
      });
    }
    expect(
      sawWrongFeedbackWithExpected,
      'Expected at least one wrong autonomy answer displaying expectedDisplay',
    ).toBe(true);

    // Part B: ControleBlancView wrong answer shows expectedDisplay (excluding static "Copie corrigée")
    await openControleBlancById(page, 'm4_annales_dst:dst0');
    const firstInput = page.getByTestId('card-text-input').first();
    await expect(firstInput).toBeVisible();
    await firstInput.fill('-999999');

    await submitControleBlancHandlingConfirm(page);
    const cbText = await page.getByTestId('controle-blanc-view').innerText();
    expect(
      cbText,
      'Expected wrong ControleBlanc answer to display expectedDisplay',
    ).toMatch(/attendu|r[ée]ponse\s+attendue|bonne\s+r[ée]ponse/i);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-OV-F04: EN cloze DST supports interactive wordBank, partial scoring, and per-gap feedback', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.controleBlanc);

    await openControleBlancById(page, 'a_kill_rumours_202611:dst0');
    const view = page.getByTestId('controle-blanc-view');
    const initialText = await view.innerText();

    // Must not depend on paper handouts ("trois feuilles")
    expect(initialText).not.toMatch(/trois\s+feuilles/i);

    // Scope strictly to the cloze card-input-area containing gap inputs
    const clozeInputArea = view
      .locator('[data-testid="card-input-area"]')
      .filter({ has: page.locator('input[aria-label^="Trou"]') })
      .first();
    await expect(clozeInputArea).toBeVisible();

    const clozeInputs = clozeInputArea.locator('input[aria-label^="Trou"]');
    const gapCount = await clozeInputs.count();
    expect(
      gapCount,
      'Expected standalone EN cloze DST to render interactive gap inputs',
    ).toBeGreaterThanOrEqual(2);

    // Verify interactive wordBank chips exist inside cloze area and clicking one places a word into gap 1
    const wordBankButtons = clozeInputArea
      .locator('button:visible:enabled:not([data-testid^="card-option-"])')
      .filter({
        hasNotText:
          /r[ée]initialiser|effacer|vider|[ée]couter|audio|indice|aide/i,
      });
    const chipCount = await wordBankButtons.count();
    expect(
      chipCount,
      'Expected interactive wordBank buttons/chips in EN cloze DST',
    ).toBeGreaterThanOrEqual(2);

    // Focus gap 1 first (supports both active-gap-on-focus and first-empty-gap implementations)
    await clozeInputs.first().click();
    const firstChipText = (await wordBankButtons.first().innerText())
      .replace(/^[+•]\s*/, '')
      .trim();
    await wordBankButtons.first().click();
    await expect
      .poll(async () => {
        const vals: string[] = [];
        for (let i = 0; i < Math.min(gapCount, 6); i += 1) {
          vals.push((await clozeInputs.nth(i).inputValue()).trim());
        }
        return vals.some(
          (v) =>
            v.length > 0 &&
            firstChipText.toLowerCase().includes(v.toLowerCase()),
        );
      })
      .toBe(true);

    // Submit with wrong answers in every gap to inspect per-gap correction feedback
    for (let i = 0; i < gapCount; i += 1) {
      await clozeInputs.nth(i).fill('wrong_placeholder_zzz');
    }
    await submitControleBlancHandlingConfirm(page);

    const gradedText = await readClozeGradedFeedbackText(view);
    expect(
      gradedText,
      'Expected per-gap cloze correction feedback after submitting',
    ).toMatch(/trou\s*\(?1\)?|#1|\(1\)|attendu|✗/i);

    const extractedWords = extractClozeExpectedWords(gradedText);
    expect(
      extractedWords.length,
      `Expected per-gap correction to reveal expected word for gap 1 in: ${gradedText.slice(0, 600)}`,
    ).toBeGreaterThanOrEqual(1);
    const revealedCorrectWord = extractedWords[0]!;

    // Restart DST and answer ONLY gap 1 correctly while filling the rest wrong -> partial score!
    const restartBtn = view
      .getByRole('button', { name: /recommencer/i })
      .first();
    await expect(restartBtn).toBeVisible();
    await restartBtn.click();
    await expect(page.getByTestId('controle-blanc-submit-btn')).toBeVisible();

    const resetGaps = view.locator('input[aria-label^="Trou"]');
    await resetGaps.nth(0).fill(revealedCorrectWord);
    for (let i = 1; i < (await resetGaps.count()); i += 1) {
      await resetGaps.nth(i).fill('wrong_placeholder_zzz');
    }

    await submitControleBlancHandlingConfirm(page);
    const partialScore = await parseScore20(
      page.getByTestId('controle-blanc-score20'),
    );
    expect(
      partialScore,
      `Expected strictly positive partial score (0 < score < 20) when gap 1 ("${revealedCorrectWord}") is correct and others are wrong`,
    ).toBeGreaterThan(0);
    expect(partialScore).toBeLessThan(20);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-OV-F05: ControleBlancView exposes filters, search, q.context, timer, singular count, and full FR essay rubric grading', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.controleBlanc);
    const view = page.getByTestId('controle-blanc-view');

    const totalCards = await page.getByTestId('controle-blanc-card').count();
    expect(totalCards).toBeGreaterThanOrEqual(20);

    // Subject filter pills reduce displayed DST list (emoji-tolerant)
    await clickControleBlancSubjectFilter(view, 'fr');
    const frCardsCount = await page.getByTestId('controle-blanc-card').count();
    expect(frCardsCount).toBeGreaterThanOrEqual(3);
    expect(frCardsCount).toBeLessThan(totalCards);

    // Search input filters DST catalog
    const searchInput = view
      .locator('input[type="search"], input[placeholder*="Recherch" i]')
      .first();
    await expect(searchInput).toBeVisible();
    await searchInput.fill('Loup');
    const loupCard = page.locator(
      '[data-testid="controle-blanc-card"][data-dst-id="f_paragraphe_argumente_202611:dst0"]',
    );
    await expect(loupCard).toBeVisible();
    const loupCardText = await loupCard.innerText();
    // Upgraded M4 (F23/F30) DNB Bilan renders plural multi-question count (12 questions / 12 q.), never "1 questions"
    expect(loupCardText).toMatch(/\b1[0-9]\s+(?:q\.|questions\b)/i);
    expect(loupCardText).not.toMatch(/\b1\s+questions\b/i);

    // Clear search and test q.context on m4_annales_dst:dst0
    await searchInput.fill('');
    await openControleBlancById(page, 'm4_annales_dst:dst0');
    const mathsDstText = await view.innerText();
    expect(mathsDstText).toMatch(/a\s*=\s*[−-]3/);
    expect(mathsDstText).toMatch(/b\s*=\s*[−-]1/);
    expect(mathsDstText).toMatch(/c\s*=\s*[−-]2/);

    // Optional timer control exists and starts a live MM:SS countdown or running state
    await assertControleBlancTimerActivates(view);

    // Open FR DNB Bilan DST (Le Loup et l'Agneau) — active DST header renders upgraded plural count (12 questions)
    await openControleBlancById(page, 'f_paragraphe_argumente_202611:dst0');
    const essayViewText = await view.innerText();
    expect(essayViewText).toMatch(/\b1[0-9]\s+questions\b/i);
    expect(essayViewText).not.toMatch(/\b1\s+questions\b/i);
    expect(essayViewText).toMatch(/raison du plus fort/i);

    // Type 175 words and verify live word counter updates
    const textarea = view.getByTestId('card-text-input').first();
    await expect(textarea).toBeVisible();
    await textarea.fill(generateFrenchEssayText(175));
    await expect(view).toContainText(wordCountRegex(175));

    // Self-evaluate rubric criteria via shared resilient helper
    await fillEssayRubricMaxScores(view);

    await submitControleBlancHandlingConfirm(page);
    const essayScore = await parseScore20(
      page.getByTestId('controle-blanc-score20'),
    );
    expect(
      essayScore,
      'Expected FR essay with non-zero rubric self-evaluation to score > 0.0 / 20',
    ).toBeGreaterThan(0);

    const postEssayText = await view.innerText();
    expect(postEssayText).toMatch(
      /mod[èe]le|corrig[ée]\s+r[ée]dig[ée]|proposition/i,
    );
    expect(postEssayText).toMatch(
      /analyse|erreurs?\s+[àa]\s+[ée]viter|pi[èe]ge/i,
    );

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-OV-F06: Method sheets render genuine RichText sup/sub DOM in ExplorerView and BlockerDrawer', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.explorer);

    // maths/m_pow: 10^8, 2^9 must use <sup>, never flattened raw "108" / "calculer 29"
    const mPowDetail = await openExplorerChapter(page, 'maths', 'm_pow');
    await clickExplorerTab(mPowDetail, EXPLORER_TAB_METHODS);
    expect(await mPowDetail.locator('sup').count()).toBeGreaterThanOrEqual(4);
    const mPowHtml = await mPowDetail.innerHTML();
    expect(mPowHtml).toMatch(/10<sup>8<\/sup>/);
    expect(mPowHtml).toMatch(/2<sup>9<\/sup>/);
    expect(mPowHtml).not.toMatch(/3\s*×\s*108/);
    expect(mPowHtml).not.toMatch(/calculer\s+29\b/i);

    // phys/p_sig: 9,46 × 10^12 must use <sup>, never flattened "1012"
    const pSigDetail = await openExplorerChapter(page, 'phys', 'p_sig');
    await clickExplorerTab(pSigDetail, EXPLORER_TAB_METHODS);
    expect(await pSigDetail.locator('sup').count()).toBeGreaterThanOrEqual(1);
    const pSigHtml = await pSigDetail.innerHTML();
    expect(pSigHtml).toMatch(/9,46\s*×\s*10<sup>12<\/sup>/);
    expect(pSigHtml).not.toMatch(/9,46\s*×\s*1012/);

    // phys/p_tens: U_R = U_G - U_DEL must use <sub>, never flattened "UR = UG − UDEL"
    const pTensDetail = await openExplorerChapter(page, 'phys', 'p_tens');
    await clickExplorerTab(pTensDetail, EXPLORER_TAB_METHODS);
    expect(await pTensDetail.locator('sub').count()).toBeGreaterThanOrEqual(3);
    const pTensHtml = await pTensDetail.innerHTML();
    expect(pTensHtml).toMatch(/U<sub>R<\/sub>/);
    expect(pTensHtml).not.toMatch(/UR\s*=\s*UG\s*[−-]\s*UDEL/);

    // phys/p_mat: H_2O / H_4O_2 must use <sub>, never flattened "H4O2"
    const pMatDetail = await openExplorerChapter(page, 'phys', 'p_mat');
    await clickExplorerTab(pMatDetail, EXPLORER_TAB_METHODS);
    expect(await pMatDetail.locator('sub').count()).toBeGreaterThanOrEqual(3);
    const pMatHtml = await pMatDetail.innerHTML();
    expect(pMatHtml).toMatch(/H<sub>4<\/sub>O<sub>2<\/sub>/);
    expect(pMatHtml).not.toMatch(/\bH4O2\b/);

    // BlockerDrawer method text also renders genuine <sup>
    await navigateByHash(page, ROUTES.home);
    await openBlockerAndSearch(page, 'puissance');
    const blockerDrawer = page.getByTestId('blocker-drawer');
    expect(
      await blockerDrawer
        .locator('[data-testid="blocker-method-text"] sup')
        .count(),
    ).toBeGreaterThanOrEqual(1);
    expect(await blockerDrawer.innerHTML()).not.toMatch(/3\s*×\s*108/);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-OV-F07: Scroll resets to top on SessionPlayer card change, ControleBlanc DST open, and route navigation', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.controleBlanc);

    // 1. ControleBlancView: scroll down the long DST list, open a DST -> scrollY resets to 0
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await waitNextAnimationFrame(page);
    const scrolledBeforeDst = await page.evaluate(() => window.scrollY);
    expect(scrolledBeforeDst).toBeGreaterThan(100);

    const lastCard = page.getByTestId('controle-blanc-card').last();
    await lastCard.getByTestId('controle-blanc-start-btn').click();
    await expect(page.getByTestId('controle-blanc-submit-btn')).toBeVisible();
    await assertScrollAtTop(
      page,
      16,
      'Expected scroll reset on ControleBlanc DST open',
    );

    // 2. Route navigation: scroll down on Explorer, navigate to Progress -> scrollY resets
    await navigateByHash(page, ROUTES.explorer);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await waitNextAnimationFrame(page);
    await navigateViaUi(page, 'progress');
    await assertScrollAtTop(
      page,
      16,
      'Expected scroll reset on route navigation',
    );

    // 3. SessionPlayer card transition: inject tall viewport scroll on card 1, advance -> scrollY resets
    await navigateByHash(page, ROUTES.home);
    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();

    await page.evaluate(() => {
      document.body.style.minHeight = '2200px';
      window.scrollTo(0, 600);
    });
    await waitNextAnimationFrame(page);
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(200);

    await interactWithCurrentCard(page, { confidence: 'hesitant' });
    await assertScrollAtTop(
      page,
      16,
      'Expected scroll reset on SessionPlayer card transition',
    );

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-OV-F08: Session UX polish — matching preview/session minutes, fading hint toggle, flashcard pre-flip confidence gate', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    test.slow();
    await openFreshApp(page, ROUTES.home);

    // 1. Home preview minutes match SessionPlayer Card 1 remaining minutes exactly
    const homeMin = await readHomePreviewMinutes(page);
    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();
    const sessionMin = await readSessionRemainingMinutes(page);
    expect(
      sessionMin,
      `Expected SessionPlayer Card 1 (~${sessionMin} min) to match Home preview (~${homeMin} min)`,
    ).toBe(homeMin);

    // 2 & 3. Deterministic maths/m_lit Method #0 mastery flow:
    //    - Session 1 verifies fading card UX (no old .slice(0,24) truncated hints + clickable Indice toggle)
    //    - Completing Session 1 reaches masteryScore >= 45 -> Session 2 deterministically lands on flashcard_recall
    let checkedFading = false;
    await reachFlashcardRecallCard(page, {
      onFadingCard: async () => {
        if (checkedFading) return;
        const inputs = page.locator('[data-testid="card-input-area"] input');
        const inputCount = await inputs.count();
        expect(inputCount).toBeGreaterThanOrEqual(1);
        const placeholders: string[] = [];
        for (let i = 0; i < inputCount; i += 1) {
          const ph = ((await inputs.nth(i).getAttribute('placeholder')) ?? '').trim();
          placeholders.push(ph);
          expect(
            ph,
            `Fading input placeholder still uses old 24-char truncated hint fragment: "${ph}"`,
          ).not.toMatch(
            /^(?:Un n[ée]gatif multipli[ée] par|Attention [àa] la r[èe]gle des|Regroupe 5x avec le term)$/i,
          );
        }

        const hintBtn = page
          .getByTestId('session-card')
          .getByRole('button', { name: /indice/i })
          .first();
        await expect(
          hintBtn,
          'Expected clickable Indice toggle button on fading card',
        ).toBeVisible();
        const beforeText = await page.getByTestId('session-card').innerText();
        await hintBtn.click();
        await expect
          .poll(
            async () => (await page.getByTestId('session-card').innerText()).length,
          )
          .toBeGreaterThan(beforeText.length);
        const afterText = await page.getByTestId('session-card').innerText();
        for (const ph of placeholders) {
          if (ph.length >= 16) {
            const escapedPh = ph.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            expect(
              afterText,
              `Fading placeholder "${ph}" appears to be a truncated prefix of the revealed hint`,
            ).not.toMatch(new RegExp(`${escapedPh}[A-Za-zÀ-ÿ0-9\\s,;:]+`, 'i'));
          }
        }
        checkedFading = true;
      },
    });

    // Now strictly positioned on `flashcard_recall` in Session 2
    expect(await getCurrentCardPhase(page)).toBe('flashcard_recall');
    await expect(page.getByTestId('card-confidence-group')).toBeVisible();
    const flipBtn = page.getByTestId('flashcard-flip-btn');
    await expect(flipBtn).toBeVisible();
    await expect(
      flipBtn,
      'Expected flashcard-flip-btn to be disabled until confidence is chosen',
    ).toBeDisabled();

    await page.getByTestId('confidence-hesitant').click();
    await expect(flipBtn).toBeEnabled();
    await flipBtn.click();
    await expect(page.getByTestId('flashcard-back')).toBeVisible();
    await page.getByTestId('flashcard-rate-good').click();

    expect(checkedFading, 'Expected to verify fading card UX').toBe(true);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-OV-F09: Daily session starts on 4e before 5e, groups subject mini-blocks, targets clicked method, and avoids generic paper-pencil prompt', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.home);
    await setNotebookToggle(page, true);

    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();

    // 1. Fresh DB daily session starts on a 4e chapter (NOT Rappels de 5e)
    const card1Text = await page.getByTestId('session-card').innerText();
    expect(
      card1Text,
      `Daily session must start on 4e content before 5e review, got: ${card1Text.slice(0, 200)}`,
    ).not.toMatch(/rappels?\s+de\s+5e/i);

    // 2. Mini-block grouping: Cards 1..5 must keep consecutive cards in same subject (not 1-by-1 alternating)
    const observedSubjects: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      if (
        await page
          .getByTestId('session-recap')
          .isVisible()
          .catch(() => false)
      ) {
        break;
      }
      observedSubjects.push(await getCurrentCardSubject(page));
      await interactWithCurrentCard(page, {
        confidence: 'hesitant',
        skipGuidedToTest: false,
      });
    }
    expect(observedSubjects.length).toBeGreaterThanOrEqual(3);
    const hasConsecutiveSameSubject = observedSubjects.some(
      (subj, idx) => idx > 0 && subj === observedSubjects[idx - 1],
    );
    expect(
      hasConsecutiveSameSubject,
      `Expected 2–3 card mini-blocks in same subject, but saw strict 1-by-1 alternation: [${observedSubjects.join(', ')}]`,
    ).toBe(true);

    // 3. Method targeting: clicking "Pratiquer cette méthode →" on method #2 targets that exact method
    const pythDetail = await openExplorerChapter(page, 'maths', 'm_pyth');
    await clickExplorerTab(pythDetail, EXPLORER_TAB_METHODS);
    await expect(
      pythDetail.getByTestId('explorer-chapter-practice-btn'),
    ).toBeVisible();
    const practiceBtns = pythDetail.getByTestId('explorer-method-practice-btn');
    const btnCount = await practiceBtns.count();
    expect(btnCount).toBeGreaterThanOrEqual(2); // >= 2 per-method practice buttons

    // index 0 is method #1 (m_pyth:m0), index 1 is method #2 (m_pyth:m1)
    const method2Btn = practiceBtns.nth(1);
    const method2ContainerText = await method2Btn
      .locator(
        'xpath=ancestor::*[self::article or self::div][string-length(normalize-space(.)) > 40][1]',
      )
      .innerText();
    await method2Btn.click();
    await expect(page.getByTestId('session-player')).toBeVisible();

    let sawTargetedWorkedExample = false;
    for (let step = 0; step < 6; step += 1) {
      const phase = await getCurrentCardPhase(page);
      if (phase === 'worked_example') {
        const wePrompt = (
          await page.getByTestId('card-question-prompt').innerText()
        ).trim();
        const normalizedPrompt = wePrompt
          .replace(/\s+/g, ' ')
          .slice(0, 30)
          .toLowerCase();
        const normalizedMethod2 = method2ContainerText
          .replace(/\s+/g, ' ')
          .toLowerCase();
        expect(
          normalizedMethod2.includes(normalizedPrompt) ||
            wePrompt.toLowerCase().includes(normalizedMethod2.slice(0, 24)),
          `Expected targeted worked_example ("${wePrompt}") to match clicked method #2 ("${method2ContainerText.slice(0, 100)}")`,
        ).toBe(true);
        sawTargetedWorkedExample = true;
        break;
      }
      await interactWithCurrentCard(page, {
        confidence: 'hesitant',
        skipGuidedToTest: false,
      });
    }
    expect(sawTargetedWorkedExample).toBe(true);

    // 4. Concrete paper-pencil prompt (strictly asserted — guaranteed with hasNotebook=true on m_pyth:m1)
    let sawPaperPencil = false;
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
      if (phase === 'paper_pencil') {
        const ppText = await page.getByTestId('paper-pencil-card').innerText();
        expect(ppText).not.toMatch(
          /r[ée]dige les [ée]tapes de la m[ée]thode puis applique-la sur un exemple/i,
        );
        expect(ppText.trim().length).toBeGreaterThan(60);
        sawPaperPencil = true;
        break;
      }
      await interactWithCurrentCard(page, {
        confidence: 'hesitant',
        skipGuidedToTest: false,
      });
    }
    expect(
      sawPaperPencil,
      'Expected T1-OV-F09 Part 4 to reach a concrete paper_pencil card when hasNotebook=true',
    ).toBe(true);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-OV-F10: BlockerDrawer renders clickable prerequisite buttons that jump/launch practice', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.home);
    await openBlockerAndSearch(page, 'Pythagore');

    const firstCard = page.getByTestId('blocker-result-card').first();
    await expect(firstCard).toBeVisible();

    const prereqBtns = firstCard.locator(
      'button:not([data-testid="blocker-practice-btn"]):not([data-testid="blocker-socratic-btn"]):not([data-testid="socratic-copy-btn"])',
    );
    const prereqCount = await prereqBtns.count();
    expect(
      prereqCount,
      'Expected BlockerDrawer result card to render clickable prerequisite <button> elements',
    ).toBeGreaterThanOrEqual(1);

    const beforeCardText = await firstCard.innerText();
    await prereqBtns.first().click();

    await expect
      .poll(async () => {
        if (
          await page
            .getByTestId('session-player')
            .isVisible()
            .catch(() => false)
        ) {
          return 'session';
        }
        if (
          await page
            .getByTestId('explorer-chapter-detail')
            .isVisible()
            .catch(() => false)
        ) {
          return 'explorer';
        }
        const afterText = await page
          .getByTestId('blocker-result-card')
          .first()
          .innerText()
          .catch(() => '');
        if (afterText && afterText !== beforeCardText) {
          return 'drawer_updated';
        }
        return 'unchanged';
      })
      .not.toBe('unchanged');

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-OV-F11: IndexedDB persists langSRS and langStats across page reloads', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.langues);

    // 1. Record an EN irregular verb attempt
    const view = await switchLanguageAtelier(page, 'en', 'verbs');
    const verbInputs = getAtelierDrillTextInputs(view);
    await expect(verbInputs.first()).toBeVisible();
    const vCount = await verbInputs.count();
    for (let i = 0; i < Math.min(vCount, 2); i += 1) {
      await verbInputs.nth(i).fill('went');
    }
    await view
      .getByRole('button', { name: /v[ée]rifier|valider|corriger/i })
      .first()
      .click();

    await waitForIdbMetaKey<LangSrsMeta>(
      page,
      'langSRS',
      (val) => Boolean(val?.enIrr && Object.keys(val.enIrr).length > 0),
      { message: 'Expected langSRS.enIrr to persist in IndexedDB meta store' },
    );

    // 2. Record an EN vocab rating
    await switchLanguageAtelier(page, 'en', 'vocab');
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

    await waitForIdbMetaKey<LangSrsMeta>(
      page,
      'langSRS',
      (val) => Boolean(val?.vocab?.en && Object.keys(val.vocab.en).length > 0),
      { message: 'Expected langSRS.vocab.en to persist in IndexedDB meta store' },
    );

    // 3. Record a FR conjugation attempt
    await switchLanguageAtelier(page, 'fr', 'conjugation');
    const conjInput = getAtelierDrillTextInputs(view).first();
    await expect(conjInput).toBeVisible();
    await conjInput.fill('je parle');
    await view
      .getByRole('button', { name: /v[ée]rifier|valider|corriger/i })
      .first()
      .click();

    await waitForIdbMetaKey<LangStatsMeta>(
      page,
      'langStats',
      (val) => Boolean(val?.conj?.fr && Object.keys(val.conj.fr).length > 0),
      {
        message:
          'Expected langStats.conj.fr to persist in IndexedDB meta store',
      },
    );

    // Reload and verify IndexedDB persistence survives cleanly
    await page.reload();
    await expect(page.getByTestId('langues-view')).toBeVisible();

    const persistedSrs = await waitForIdbMetaKey<LangSrsMeta>(
      page,
      'langSRS',
      (val) =>
        Boolean(
          val?.enIrr &&
            Object.keys(val.enIrr).length > 0 &&
            val?.vocab?.en &&
            Object.keys(val.vocab.en).length > 0,
        ),
    );
    const persistedStats = await waitForIdbMetaKey<LangStatsMeta>(
      page,
      'langStats',
      (val) => Boolean(val?.conj?.fr && Object.keys(val.conj.fr).length > 0),
    );

    expect(Object.keys(persistedSrs?.enIrr ?? {}).length).toBeGreaterThan(0);
    expect(Object.keys(persistedSrs?.vocab?.en ?? {}).length).toBeGreaterThan(0);
    expect(Object.keys(persistedStats?.conj?.fr ?? {}).length).toBeGreaterThan(
      0,
    );

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-OV-F12-F13: Atelier Verbes irréguliers uses buildIrregularDrill (non-F1 4e verbs), dual pret/PP inputs, filters, 115-verb table, and EN-only guard', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.langues);
    const view = await switchLanguageAtelier(page, 'en', 'verbs');

    const panelText = await getLanguageTabPanelText(view);
    const drillInputs = getAtelierDrillTextInputs(view);
    expect(
      await drillInputs.count(),
      'Expected dual Prétérit + Participe passé inputs in irregular verbs atelier',
    ).toBeGreaterThanOrEqual(2);

    // Must expose BOTH Prétérit and Participe passé (in panel text or drill input placeholder/aria-label)
    const inputLabels = await drillInputs.evaluateAll((els) =>
      els
        .map(
          (el) =>
            `${el.getAttribute('placeholder') ?? ''} ${el.getAttribute('aria-label') ?? ''}`,
        )
        .join(' '),
    );
    const drillTextWithLabels = `${panelText}\n${inputLabels}`;
    expect(drillTextWithLabels).toMatch(/pr[ée]t[ée]rit/i);
    expect(drillTextWithLabels).toMatch(/participe\s+pass[ée]/i);

    // Must NOT be stuck on the 10 F1_aaa invariables (exclude any pre-rendered 115-verb reference <table>)
    const activeDrillOnlyText = (
      await getLanguageTabPanelText(view, { excludeTables: true })
    ).toLowerCase();
    const f1Hits = Array.from(F1_INVARIABLE_SLICE_10).filter((v) =>
      new RegExp(`\\b${v}\\b`, 'i').test(activeDrillOnlyText),
    );
    expect(
      f1Hits.length,
      `Irregular verbs drill appears stuck on F1_aaa invariables: [${f1Hits.join(', ')}]`,
    ).toBeLessThan(5);

    // Verify filters (family/level/mode) and "Nouvelle série" button exist
    const selectsCount = await view.locator('select').count();
    const filterButtonsCount = await view
      .locator(
        'button:not([data-testid^="lang-tab-"]), [role="tab"]:not([data-testid^="lang-tab-"])',
      )
      .filter({ hasText: /famille|4e|mode|niveau|tous/i })
      .count();
    expect(selectsCount + filterButtonsCount).toBeGreaterThanOrEqual(2);

    const newSeriesBtn = view
      .getByRole('button', { name: /nouvelle\s+s[ée]rie/i })
      .first();
    await expect(newSeriesBtn).toBeVisible();

    // Verify 115-verb reference table genuinely renders verb rows + IPA + family labels
    const beforeTableText = await getLanguageTabPanelText(view);
    const refTableToggle = view
      .locator(
        'button:not([data-testid^="lang-tab-"]), [role="tab"]:not([data-testid^="lang-tab-"]), summary',
      )
      .filter({
        hasText:
          /tableau|115|tous\s+les\s+verbes|r[ée]f[ée]rence|liste\s+compl[èe]te/i,
      })
      .first();
    const hadTableAlready = (await view.locator('table tbody tr').count()) >= 15;
    let clickedTableToggle = false;
    if (!hadTableAlready) {
      await expect(
        refTableToggle,
        'Expected 115-verb reference table toggle (button/tab/summary) or pre-rendered table',
      ).toBeVisible();
      if (await isToggleCollapsed(refTableToggle)) {
        await refTableToggle.click();
        clickedTableToggle = true;
      }
    }

    const afterTableText = await getLanguageTabPanelText(view);
    if (clickedTableToggle) {
      expect(
        afterTableText,
        'Opening 115-verb reference table must update active panel content',
      ).not.toBe(beforeTableText);
    }
    const tableRows = await view.locator('table tbody tr').count();
    const lowerTable = afterTableText.toLowerCase();
    const matchedVerbs = KNOWN_MULTI_FAMILY_VERBS.filter((v) =>
      new RegExp(`\\b${v}\\b`).test(lowerTable),
    );
    expect(
      tableRows >= 15 || matchedVerbs.length >= 6,
      `Expected genuine verb rows in reference table (tableRows=${tableRows}, matchedVerbs=${matchedVerbs.length})`,
    ).toBe(true);
    expect(afterTableText).toMatch(/\/[^/\n]{2,30}\//);
    expect(afterTableText).toMatch(
      /invariables|alternance|terminaison|pr[ée]t[ée]rit\s*=\s*participe|piliers|A-A-A|A-B-B|A-B-C|F[1-8]/i,
    );

    // F09: Switching from EN (verbs tab) to ES hides lang-tab-verbs and auto-falls back to a valid ES tab
    await view.getByRole('button', { name: /espagnol/i }).first().click();
    await expect(page.getByTestId('lang-tab-verbs')).toHaveCount(0);
    for (const esTab of VISIBLE_LANGUAGE_TABS.es) {
      await expect(page.getByTestId(`lang-tab-${esTab}`)).toBeVisible();
    }
    const activeEsTab = view.locator('[data-testid^="lang-tab-"][aria-pressed="true"]');
    await expect(activeEsTab).toHaveCount(1);
    const esFallbackPanelText = await getLanguageTabPanelText(view);
    expect(esFallbackPanelText.trim().length).toBeGreaterThan(20);
    expect(esFallbackPanelText).not.toMatch(/base\s*→\s*pr[ée]t[ée]rit/i);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-OV-F14: Atelier Grammaire enforces strict language isolation, fixes boolean Vrai/Faux grading, shows lessons, and resets on language switch', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.langues);
    const view = await switchLanguageAtelier(page, 'en', 'grammar');

    // Zero ES/FR grammar bleed when activeLang === 'en'
    const enGrammarPanel = await getLanguageTabPanelText(view);
    expect(enGrammarPanel).not.toMatch(NON_EN_GRAMMAR_BLEED_REGEX);

    // Locate the rule <select> specifically (never hijacked by a preceding level <select>)
    const allSelects = view.locator('select');
    const selectCount = await allSelects.count();
    let ruleSelect: Locator = allSelects.first();
    for (let s = 0; s < selectCount; s += 1) {
      const candidate = allSelects.nth(s);
      const hasPastSimp =
        (await candidate.locator('option[value="en_past_simp_cont"]').count()) >
          0 ||
        (await candidate
          .locator('option')
          .filter({ hasText: /past\s+simple/i })
          .count()) > 0;
      if (hasPastSimp) {
        ruleSelect = candidate;
        break;
      }
    }

    if (await ruleSelect.isVisible().catch(() => false)) {
      if (
        (await ruleSelect.locator('option[value="en_past_simp_cont"]').count()) >
        0
      ) {
        await ruleSelect.selectOption('en_past_simp_cont');
      } else {
        const pastOpt = ruleSelect
          .locator('option')
          .filter({ hasText: /past\s+simple/i })
          .first();
        if ((await pastOpt.count()) > 0) {
          const val = await pastOpt.getAttribute('value');
          if (val !== null) {
            await ruleSelect.selectOption(val);
          }
        } else {
          const optCount = await ruleSelect.locator('option').count();
          if (optCount > 1) {
            await ruleSelect.selectOption({ index: 1 });
          }
        }
      }
    }

    // Rule lessons (formula/examples/trap) are genuinely rendered — never collapse an already-open lesson
    const LESSON_BODY_REGEX =
      /was\/were\s*\+\s*v-ing|have\s*\/\s*has\s*\+|didn['’]t\s+went|pi[èe]ge|exemples?\s*:|[àa]\s+retenir|formule\s*:/i;
    const beforeLessonText = await getLanguageTabPanelText(view);
    const lessonToggle = view
      .locator('button:not([data-testid^="lang-tab-"]), summary')
      .filter({
        hasText:
          /le[çc]on|voir\s+la\s+r[èe]gle|afficher\s+la\s+r[èe]gle|rappel|cours|formule|fiche/i,
      })
      .first();
    const hasLessonToggle = await lessonToggle.isVisible().catch(() => false);
    if (
      hasLessonToggle &&
      !LESSON_BODY_REGEX.test(beforeLessonText) &&
      (await isToggleCollapsed(lessonToggle))
    ) {
      await lessonToggle.click();
      const afterLessonText = await getLanguageTabPanelText(view);
      expect(
        afterLessonText,
        'Clicking grammar lesson toggle must reveal/switch to rule lesson content',
      ).not.toBe(beforeLessonText);
      expect(afterLessonText).toMatch(LESSON_BODY_REGEX);
    } else {
      expect(
        beforeLessonText,
        'Expected rendered grammar rule lesson body (formule: / piège / exemple: / à retenir / was/were + V-ing)',
      ).toMatch(LESSON_BODY_REGEX);
    }

    // Locate a known boolean Vrai/Faux exercise using innermost card scoping (no outer <section> match!)
    let verifiedBooleanTf = false;
    const candidateRules = [
      'en_past_simp_cont',
      'en_pres_simp_cont',
      'en_pres_perf',
      'en_modals',
    ];

    for (let attempt = 0; attempt < 6 && !verifiedBooleanTf; attempt += 1) {
      if (
        attempt < candidateRules.length &&
        (await ruleSelect.isVisible().catch(() => false))
      ) {
        const hasOpt = await ruleSelect
          .locator(`option[value="${candidateRules[attempt]}"]`)
          .count();
        if (hasOpt > 0) {
          await ruleSelect.selectOption(candidateRules[attempt]!);
        }
      } else {
        const nextSeries = view
          .getByRole('button', { name: /nouvelle\s+s[ée]rie/i })
          .first();
        if (await nextSeries.isVisible().catch(() => false)) {
          await nextSeries.click();
        }
      }

      const fauxBtns = view.getByRole('button', { name: /^faux$/i });
      const fauxCount = await fauxBtns.count();
      for (let idx = 0; idx < fauxCount; idx += 1) {
        const card = await findInnermostTfCard(fauxBtns.nth(idx));
        if (!card) continue;
        const text = await card.innerText();
        const known = KNOWN_EN_GRAMMAR_TF.find((k) => k.pattern.test(text));
        if (!known) continue;

        const targetBtn = card
          .getByRole('button', { name: new RegExp(`^${known.expected}$`, 'i') })
          .first();
        await targetBtn.click();

        const verifyBtn = card
          .getByRole('button', { name: /v[ée]rifier|valider/i })
          .first();
        if (await verifyBtn.isVisible().catch(() => false)) {
          await verifyBtn.click();
        } else {
          const globalVerify = view
            .getByRole('button', { name: /v[ée]rifier|valider|corriger/i })
            .first();
          if (await globalVerify.isVisible().catch(() => false)) {
            await globalVerify.click();
          }
        }

        const gradedCardText = await card.innerText();
        expect(
          classifyFeedbackText(gradedCardText),
          `Boolean TF "${text.slice(0, 80)}" answered "${known.expected}" was wrongly graded incorrect: ${gradedCardText}`,
        ).toBe(false);
        expect(gradedCardText).toMatch(/✓|correct|exact|bien\s+jou[ée]|bravo/i);
        verifiedBooleanTf = true;
        break;
      }
    }

    expect(
      verifiedBooleanTf,
      'Expected to encounter and accurately grade an EN boolean Vrai/Faux grammar exercise',
    ).toBe(true);

    // Persists grammar results in IndexedDB
    await waitForIdbMetaKey<LangSrsMeta>(
      page,
      'langSRS',
      (val) => Boolean(val?.grammar && Object.keys(val.grammar).length > 0),
      {
        message:
          'Expected langSRS.grammar to persist after answering grammar exercise',
      },
    );

    // Switching to ES resets stale feedback and serves genuine Spanish grammar (no header leak!)
    await switchLanguageAtelier(page, 'es', 'grammar');
    const esGrammarPanel = await getLanguageTabPanelText(view);
    expect(esGrammarPanel).toMatch(
      /\b(?:ser|estar|por|para|gustar|diphtongue|tener\s+que|hay\s+que|muy|mucho|subjuntivo|enclise)\b/i,
    );
    expect(esGrammarPanel).not.toMatch(/where did you went/i);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-OV-F15: Atelier Vocabulaire renders non-empty cards, reveals cards independently, and exposes Faux-amis & Connecteurs', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.langues);
    const view = await switchLanguageAtelier(page, 'en', 'vocab');

    // No blank/undefined study cards in 1. Fiches & Listes
    const vocabPanelText = await getLanguageTabPanelText(view);
    expect(vocabPanelText).not.toContain('undefined');
    expect(vocabPanelText.trim().length).toBeGreaterThan(40);

    // Switch from 1. Fiches & Listes into 2. S'entraîner
    const practiceTrigger = view
      .locator('button:not([data-testid^="lang-tab-"]), [role="tab"]:not([data-testid^="lang-tab-"])')
      .filter({ hasText: /2\.\s*s['’]entra[îi]ner|me\s+tester\s+sur\s+cette\s+liste/i })
      .first();
    if (await practiceTrigger.isVisible().catch(() => false)) {
      await practiceTrigger.click();
    }

    // Revealing card #1 must NOT reveal all other cards simultaneously
    const revealBtns = view
      .locator('button:not([data-testid^="lang-tab-"])')
      .filter({ hasText: VOCAB_REVEAL_BTN_REGEX });
    const initialRevealCount = await revealBtns.count();
    expect(
      initialRevealCount,
      'Expected multiple unrevealed vocab cards in practice mode',
    ).toBeGreaterThanOrEqual(2);

    await revealBtns.first().click();
    const afterRevealCount = await revealBtns.count();
    expect(
      afterRevealCount,
      `Clicking reveal on card 1 revealed too many cards (${initialRevealCount} -> ${afterRevealCount}); duplicate undefined key bug?`,
    ).toBe(initialRevealCount - 1);

    // Mastery rating controls appear after revealing card #1
    const srsRateBtn = view
      .locator('button:not([data-testid^="lang-tab-"])')
      .filter({ hasText: VOCAB_SRS_RATE_BTN_REGEX })
      .first();
    await expect(srsRateBtn).toBeVisible();

    // Theme/level/mode selectors present (support <select> or filter buttons)
    const selectCount = await view.locator('select').count();
    const filterBtnCount = await view
      .locator(
        'button:not([data-testid^="lang-tab-"]), [role="tab"]:not([data-testid^="lang-tab-"])',
      )
      .filter({ hasText: /th[èe]me|niveau|4e|mode|qcm|tous\s+les\s+th[èe]mes/i })
      .count();
    expect(selectCount + filterBtnCount).toBeGreaterThanOrEqual(1);

    // Faux-amis sub-mode accessible on EN with genuine false-friend content (word-bounded, no FR homographs)
    await clickAtelierSubMode(view, /faux[- ]?amis/i);
    const ffPanelText = await getLanguageTabPanelText(view);
    expect(ffPanelText).toMatch(FAUX_AMIS_CONTENT_REGEX);

    // Connecteurs logiques accessible on EN and FR with genuine connectors
    await clickAtelierSubMode(view, /connecteurs/i);
    const enConnPanelText = await getLanguageTabPanelText(view);
    expect(enConnPanelText).toMatch(
      /\b(?:first\s+of\s+all|however|moreover|therefore|because|although|finally|furthermore|nevertheless|consequently|in\s+addition|on\s+the\s+other\s+hand|despite|whereas|meanwhile|for\s+instance|to\s+conclude|besides|thus|yet|still|instead|otherwise|as\s+a\s+result|so\s+that|in\s+order\s+to|even\s+though|while|since)\b/i,
    );

    await switchLanguageAtelier(page, 'fr', 'vocab');
    const FR_CONNECTORS_REGEX =
      /\b(?:tout\s+d['’]abord|en\s+premier\s+lieu|de\s+plus|en\s+outre|cependant|n[ée]anmoins|toutefois|pourtant|en\s+revanche|par\s+cons[ée]quent|c['’]est\s+pourquoi|ainsi|en\s+effet|notamment|en\s+conclusion|enfin|pour\s+conclure|d['’]ailleurs|malgr[ée]|bien\s+que|tandis\s+que|puisque|afin\s+de)\b/i;
    let frVocabPanelText = await getLanguageTabPanelText(view);
    if (!FR_CONNECTORS_REGEX.test(frVocabPanelText)) {
      const frConnBtn = view
        .locator(
          'button:not([data-testid^="lang-tab-"]), [role="tab"]:not([data-testid^="lang-tab-"])',
        )
        .filter({ hasText: /connecteurs/i })
        .first();
      if (await frConnBtn.isVisible().catch(() => false)) {
        await clickAtelierSubMode(view, /connecteurs/i);
        frVocabPanelText = await getLanguageTabPanelText(view);
      }
    }
    expect(frVocabPanelText).toMatch(FR_CONNECTORS_REGEX);
    await expect(
      view.getByRole('tab', {
        name: /vocabulaire\s+(?:srs|par\s+th[èe]me)|mes\s+listes\s+perso|faux[- ]?amis/i,
      }),
    ).toHaveCount(0);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-OV-F16: Atelier Conjugaison accepts pronoun+verb forms, exposes Valeurs des temps, heatmap & memos, handles ES, and rejects silent EN->FR fallback', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.langues);
    const view = await switchLanguageAtelier(page, 'fr', 'conjugation');

    // Select Présent tense across any <select> or tense button
    await selectFrPresentTense(view);

    // Answer an unambiguous Présent item (je/j'/tu/nous/vous) with full pronoun+verb form
    let verifiedPronounVerbAccepted = false;
    for (
      let series = 0;
      series < 4 && !verifiedPronounVerbAccepted;
      series += 1
    ) {
      const inputs = getAtelierDrillTextInputs(view);
      const count = await inputs.count();
      for (let i = 0; i < count; i += 1) {
        const input = inputs.nth(i);
        const row = await findConjugationDrillRow(input);
        if (!row) continue;
        const promptText = await row.innerText();
        const match =
          promptText.match(FR_CONJ_PRIMARY_RE) ??
          promptText.match(FR_CONJ_COMPACT_RE);
        if (!match) continue;

        const verb = match[1]!;
        const pron = match[2]!;
        const withPronoun = conjugateFrPresentWithPronoun(verb, pron);
        if (!withPronoun) continue;

        await input.fill(withPronoun);
        const verifyBtn = row
          .getByRole('button', { name: /v[ée]rifier|valider/i })
          .first();
        if (await verifyBtn.isVisible().catch(() => false)) {
          await verifyBtn.click();
        } else {
          await view
            .getByRole('button', { name: /v[ée]rifier|valider|corriger/i })
            .first()
            .click();
        }

        const gradedText = await row.innerText();
        expect(
          classifyFeedbackText(gradedText),
          `Expected pronoun+verb form "${withPronoun}" for (${pron}, ${verb}) to be accepted, got: ${gradedText}`,
        ).toBe(false);
        expect(gradedText).toMatch(/✓|correct|exact|bien\s+jou[ée]|bravo/i);
        verifiedPronounVerbAccepted = true;
        break;
      }

      if (!verifiedPronounVerbAccepted) {
        const nextBtn = view
          .getByRole('button', { name: /nouvelle\s+s[ée]rie/i })
          .first();
        if (await nextBtn.isVisible().catch(() => false)) {
          await nextBtn.click();
        }
      }
    }
    expect(
      verifiedPronounVerbAccepted,
      'Expected to verify FR conjugation accepts full pronoun+verb answer from item.a[]',
    ).toBe(true);

    // Wait for langStats.conj.fr to persist so heatmap has >= 1 cell
    await waitForIdbMetaKey<LangStatsMeta>(
      page,
      'langStats',
      (val) => Boolean(val?.conj?.fr && Object.keys(val.conj.fr).length > 0),
      { message: 'Expected langStats.conj.fr to persist after FR conjugation' },
    );

    // Heatmap / accuracy tracking visible (F16) — no bare 100%/0%/précision false positive, never collapse <details open>
    const HEATMAP_REGEX =
      /heatmap|carte\s+de\s+(?:chaleur|ma[îi]trise|erreurs)|ma[îi]trise\s+(?:par|des)\s+verbes?|tableau\s+de\s+ma[îi]trise|matrice|suivi\s+(?:de\s+)?conjugaison|bilan\s+(?:de\s+)?conjugaison|statistiques?\s+(?:de\s+)?conjugaison|erreurs?\s+fr[ée]quentes?|points?\s+faibles?|cibler\s+mes\s+erreurs|verbes?\s+travaill[ée]s?/i;
    const heatmapToggle = view
      .locator(
        'button:not([data-testid^="lang-tab-"]), [role="tab"]:not([data-testid^="lang-tab-"]), summary',
      )
      .filter({
        hasText:
          /heatmap|carte\s+d|suivi|statistiques?|erreurs?\s+fr[ée]quentes?|progression|ma[îi]trise|bilan/i,
      })
      .first();
    const beforeHeatmapText = await getLanguageTabPanelText(view);
    let clickedHeatmapToggle = false;
    if (
      (await heatmapToggle.isVisible().catch(() => false)) &&
      (await isToggleCollapsed(heatmapToggle))
    ) {
      await heatmapToggle.click();
      clickedHeatmapToggle = true;
    }
    const heatmapText = await getLanguageTabPanelText(view);
    if (clickedHeatmapToggle) {
      expect(
        heatmapText,
        'Clicking FR conjugation heatmap toggle must render/update heatmap panel',
      ).not.toBe(beforeHeatmapText);
    }
    expect(
      heatmapText,
      'Expected FR conjugation heatmap / accuracy tracking (F16) to be visible after recording an attempt',
    ).toMatch(HEATMAP_REGEX);

    // Mandatory FR Conjugation Memos check BEFORE switching into Valeurs des temps (never collapse <details open>, no cross-tab length check)
    const FR_MEMO_CONTENT_REGEX =
      /les\s+trois\s+groupes\s+de\s+verbes|accord\s+du\s+participe\s+pass[ée]|suppression\s+du\s+-s|valeurs\s+des\s+temps\s+du\s+r[ée]cit|infinitif\s+en\s+-er/i;
    const memoToggle = view
      .locator(
        'button:not([data-testid^="lang-tab-"]), [role="tab"]:not([data-testid^="lang-tab-"]), summary',
      )
      .filter({ hasText: /m[ée]mos?|fiches?\s+m[ée]mo|rappels?/i })
      .first();

    let beforeMemoText = await getLanguageTabPanelText(view);
    if (
      !FR_MEMO_CONTENT_REGEX.test(beforeMemoText) &&
      !(await memoToggle.isVisible().catch(() => false))
    ) {
      const mainConjBtn = view
        .locator(
          'button:not([data-testid^="lang-tab-"]), [role="tab"]:not([data-testid^="lang-tab-"])',
        )
        .filter({ hasText: /exercices?|entra[îi]nement|conjuguer/i })
        .first();
      if (await mainConjBtn.isVisible().catch(() => false)) {
        await mainConjBtn.click();
        beforeMemoText = await getLanguageTabPanelText(view);
      }
    }

    if (FR_MEMO_CONTENT_REGEX.test(beforeMemoText)) {
      expect(beforeMemoText).toMatch(FR_MEMO_CONTENT_REGEX);
    } else if (await memoToggle.isVisible().catch(() => false)) {
      if (await isToggleCollapsed(memoToggle)) {
        await memoToggle.click();
      }
      await expect
        .poll(async () => getLanguageTabPanelText(view), {
          message:
            'Expected clicking FR conjugation memos toggle to render actual memo content (F16)',
        })
        .toMatch(FR_MEMO_CONTENT_REGEX);
      const afterMemoText = await getLanguageTabPanelText(view);
      expect(afterMemoText).not.toBe(beforeMemoText);
      expect(afterMemoText.trim().length).toBeGreaterThan(100);
    } else {
      expect(
        beforeMemoText,
        'Expected FR conjugation memos (F16) to be accessible via toggle or rendered inline',
      ).toMatch(FR_MEMO_CONTENT_REGEX);
    }

    // Valeurs des temps sub-mode accessible on FR with real drill prompts (never satisfied by open FR memos alone)
    const beforeValText = await getLanguageTabPanelText(view);
    await clickAtelierSubMode(view, /valeurs\s+des\s+temps/i);
    const valPanelText = await getLanguageTabPanelText(view);
    if (!VALEURS_DRILL_PROMPT_REGEX.test(beforeValText)) {
      expect(
        valPanelText,
        'Switching to Valeurs des temps must update the FR conjugation panel',
      ).not.toBe(beforeValText);
    }
    expect(
      valPanelText,
      'Expected actual Valeurs des temps drill prompt (« ... ») — not just open FR memos',
    ).toMatch(VALEURS_DRILL_PROMPT_REGEX);
    expect(valPanelText).toMatch(
      /v[ée]rit[ée]\s+g[ée]n[ée]rale|arri[èe]re-plan|premier\s+plan|habitude|description|narration|[ée]nonciation|action\s+ponctuelle|ant[ée]rieure|hypoth[èe]se|politesse|quelle\s+est\s+la\s+valeur/i,
    );

    // ES conjugation renders genuine Spanish drills (strict accented tú, zero FR tenses/pronoun cues!)
    await switchLanguageAtelier(page, 'es', 'conjugation');
    const esConjPanel = await getLanguageTabPanelText(view);
    expect(esConjPanel).not.toMatch(FR_CONJ_TENSE_REGEX);
    expect(esConjPanel).toMatch(ES_CONJ_CONTENT_REGEX);

    // F09: Switching from ES (conjugation tab) to EN hides lang-tab-conjugation, auto-falls back to a valid EN tab, and shows zero FR conjugation bleed
    await view.getByRole('button', { name: /anglais/i }).first().click();
    await expect(page.getByTestId('lang-tab-conjugation')).toHaveCount(0);
    for (const enTab of VISIBLE_LANGUAGE_TABS.en) {
      await expect(page.getByTestId(`lang-tab-${enTab}`)).toBeVisible();
    }
    const activeEnTab = view.locator('[data-testid^="lang-tab-"][aria-pressed="true"]');
    await expect(activeEnTab).toHaveCount(1);
    const enFallbackPanel = await getLanguageTabPanelText(view);
    expect(enFallbackPanel).not.toMatch(/Conjugue\s*«/i);
    expect(enFallbackPanel).not.toMatch(FR_CONJ_TENSE_REGEX);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-OV-F17: Atelier Écoute defaults to 4e drills, hides transcript behind toggle when TTS voices exist, exposes speed 0,75x and Dictée audio', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await installMockSpeechVoices(page);
    await openFreshApp(page, ROUTES.langues);
    const view = await switchLanguageAtelier(page, 'en', 'audio');

    // 1. Default EN audio drill must prioritize a 4e passage (NOT 6e "Meeting a New Classmate")
    const enAudioHeading = await view.locator('h3').first().innerText();
    expect(enAudioHeading).not.toMatch(/Meeting a New Classmate/i);
    expect(enAudioHeading).toMatch(/Science Museum|Speaking Up After Class/i);

    // With TTS voices available, audio-transcript must be collapsed by default
    const transcript = page.getByTestId('audio-transcript');
    await expect(transcript).toBeHidden();

    // Clicking reveal toggle (<button> or <summary>) makes audio-transcript visible
    const toggleTranscriptBtn = view
      .locator('button:not([data-testid^="lang-tab-"]), summary')
      .filter({
        hasText: /transcription|afficher\s+le\s+texte|voir\s+le\s+texte/i,
      })
      .first();
    await expect(toggleTranscriptBtn).toBeVisible();
    await toggleTranscriptBtn.click();
    await expect(transcript).toBeVisible();

    // Speed toggle 0,75x (<button> or <select>) invokes speechSynthesis with rate ≈ 0.75
    await selectSlowAudioRate075(view);
    await page.getByTestId('audio-play-btn').first().click();
    const spokenUtterances = await page.evaluate(() => {
      const list = (
        window as unknown as {
          __mockSpokenUtterances?: Array<{ rate: number }>;
        }
      ).__mockSpokenUtterances;
      return Array.isArray(list) ? list : [];
    });
    expect(spokenUtterances.length).toBeGreaterThanOrEqual(1);
    expect(
      spokenUtterances[spokenUtterances.length - 1]!.rate,
    ).toBeCloseTo(0.75, 2);

    // 2. Verify ES 4e Comprehension BEFORE entering Dictée sub-mode (avoids BLOCKER-10 sub-mode leak)
    await switchLanguageAtelier(page, 'es', 'audio');
    const esAudioHeading = await view.locator('h3').first().innerText();
    expect(esAudioHeading).not.toMatch(/¡Hola!\s*Me presento/i);
    expect(esAudioHeading).toMatch(
      /Recuerdos\s+de\s+Valencia|Campa[ñn]a\s+ecol[óo]gica/i,
    );

    // 3. Dictée audio sub-mode exists and renders audio play + input
    await switchLanguageAtelier(page, 'en', 'audio');
    await clickAtelierSubMode(view, /dict[ée]e/i);
    await expect(page.getByTestId('audio-play-btn').first()).toBeVisible();
    await expect(
      getAtelierDrillTextInputs(view).or(view.locator('textarea')).first(),
    ).toBeVisible();

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-OV-F18: Atelier Expression écrite exposes multi-prompt selector, fable source.lines, comprehensionQs, fixed word counter, rubric, and model', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.langues);
    const view = await switchLanguageAtelier(page, 'fr', 'writing');

    // Multi-prompt selector with >= 2 FR prompts
    const promptSelect = view.locator('select').first();
    if (await promptSelect.isVisible().catch(() => false)) {
      const optCount = await promptSelect.locator('option').count();
      expect(optCount).toBeGreaterThanOrEqual(2);
    } else {
      const promptBtns = view.getByRole('button', {
        name: /loup|corbeau|lion|nouvelle|r[ée]seaux/i,
      });
      expect(await promptBtns.count()).toBeGreaterThanOrEqual(2);
    }

    // Source fable lines and comprehensionQs visible in active panel (no title/fable "|agneau" leak)
    const initialPanelText = await getLanguageTabPanelText(view);
    expect(initialPanelText).toMatch(/La raison du plus fort/i);
    expect(initialPanelText).toMatch(
      /compr[ée]hension|en\s+aval|tonalit[ée]|oppose-t-il|vers\s+1/i,
    );

    // Word counter transitions properly from 40 words (under) to 175 words (ok — never "En cours")
    const textarea = view.locator('textarea').first();
    await expect(textarea).toBeVisible();

    await textarea.fill(generateFrenchEssayText(40));
    const text40 = await getLanguageTabPanelText(view);
    expect(text40).toMatch(wordCountRegex(40));
    expect(text40).toMatch(WORD_COUNT_UNDER_REGEX);
    expect(text40).not.toMatch(WORD_COUNT_OK_REGEX);

    await textarea.fill(generateFrenchEssayText(175));
    const text175 = await getLanguageTabPanelText(view);
    expect(text175).toMatch(wordCountRegex(175));
    expect(
      text175,
      'Word counter at 175 words (inside 150–220 target) must transition to ok/valid status (not stuck on "En cours")',
    ).toMatch(WORD_COUNT_OK_REGEX);
    expect(text175).not.toMatch(/en\s+cours|trop\s+court|trop\s+long/i);

    // Suggested connectors and rubric must BOTH be independently present
    expect(
      text175,
      'Expected suggested connectors (suggestedConnectorFns) in Expression écrite',
    ).toMatch(
      /connecteurs?|tout\s+d['’]abord|cependant|en\s+effet|en\s+premier\s+lieu|pour\s+conclure/i,
    );
    expect(
      text175,
      'Expected self-evaluation rubric (grille/critère/barème) in Expression écrite',
    ).toMatch(
      /grille|auto-[ée]valuation|crit[èe]re|bar[èe]me|r[ée]ponse\s+au\s+sujet/i,
    );

    // Toggleable model reveals genuinely new model/analysis/errors text (no pre-existing fable/La Fontaine match!)
    const beforeModelText = await getLanguageTabPanelText(view);
    const modelToggle = view
      .locator('button:not([data-testid^="lang-tab-"]), summary')
      .filter({ hasText: /mod[èe]le|corrig[ée]|exemple\s+r[ée]dig[ée]/i })
      .first();
    await expect(modelToggle).toBeVisible();
    await modelToggle.click();

    const afterModelText = await getLanguageTabPanelText(view);
    expect(
      afterModelText.length,
      'Clicking writing model toggle must reveal model/analysis text',
    ).toBeGreaterThan(beforeModelText.length + 40);
    expect(afterModelText).toMatch(
      /analyse|erreurs?\s+[àa]\s+[ée]viter|th[èe]se\s+nette|ne\s+pas\s+[ée]crire|la\s+force\s+ne\s+suffit\s+pas|raisonnement\s+concret|distinguer\s+force\s+et\s+justice/i,
    );

    // Hard invariant check: zero /20 leak on student daily views after returning home
    await navigateByHash(page, ROUTES.home);
    await assertZeroDailyScore20(page);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });
});
