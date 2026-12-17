import { expect } from '@playwright/test';
import {
  ROUTES,
  SUBJECT_IDS,
  assertNoHorizontalOverflow,
  assertZeroDailyScore20,
  disableWebSpeech,
  navigateByHash,
} from './helpers/app';
import {
  EXPLORER_TAB_COURS,
  EXPLORER_TAB_EXAMPLES,
  EXPLORER_TAB_GLOSSARY,
  EXPLORER_TAB_METHODS,
  WORD_COUNT_OK_REGEX,
  WORD_COUNT_OVER_REGEX,
  WORD_COUNT_UNDER_REGEX,
  assertScrollAtTop,
  assertZeroForbiddenLocalLeaks,
  clickExplorerTab,
  extractClozeExpectedWords,
  generateFrenchEssayText,
  getAtelierDrillTextInputs,
  getLanguageTabPanelText,
  installMockSpeechVoices,
  openControleBlancById,
  openExplorerChapter,
  openFreshApp,
  parseScore20,
  reachFlashcardRecallCard,
  reachKnownOrderCard,
  readClozeGradedFeedbackText,
  submitControleBlancHandlingConfirm,
  switchLanguageAtelier,
  test,
  waitNextAnimationFrame,
  wordCountRegex,
} from './helpers/overhaul-helpers';
import {
  GUIDED_PHASES,
  classifyFeedbackText,
  completeFullSession,
  getCurrentCardPhase,
  interactWithCurrentCard,
} from './helpers/session-driver';

test.describe('Tier 2 — Overhaul Boundary & Corner Cases (BVA)', () => {
  test('T2-OV-01: Empty ControleBlanc submission triggers confirmation guard and grades 0.0 / 20 cleanly when confirmed', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.controleBlanc);
    await openControleBlancById(page, 'm4_annales_dst:dst0');

    const { sawConfirm } = await submitControleBlancHandlingConfirm(page);
    expect(
      sawConfirm,
      'Expected empty-answer confirmation guard when submitting an unanswered ControleBlanc',
    ).toBe(true);

    const score = await parseScore20(page.getByTestId('controle-blanc-score20'));
    expect(score).toBe(0);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T2-OV-02: Essay word-count boundaries (0, 40, 175, 260 words) transition accurately in ControleBlancView and LanguageAteliersView', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    // Part A: LanguageAteliersView FR writing (target 150-220 words)
    await openFreshApp(page, ROUTES.langues);
    const langView = await switchLanguageAtelier(page, 'fr', 'writing');
    const langTextarea = langView.locator('textarea').first();
    await expect(langTextarea).toBeVisible();

    // 0 words -> empty
    await langTextarea.fill('');
    expect(await getLanguageTabPanelText(langView)).toMatch(wordCountRegex(0));

    // 40 words -> too short (< 150)
    await langTextarea.fill(generateFrenchEssayText(40));
    const shortLangText = await getLanguageTabPanelText(langView);
    expect(shortLangText).toMatch(wordCountRegex(40));
    expect(shortLangText).toMatch(WORD_COUNT_UNDER_REGEX);
    expect(shortLangText).not.toMatch(WORD_COUNT_OK_REGEX);

    // 175 words -> valid in range [150, 220] (never stuck on "En cours")
    await langTextarea.fill(generateFrenchEssayText(175));
    const okLangText = await getLanguageTabPanelText(langView);
    expect(okLangText).toMatch(wordCountRegex(175));
    expect(okLangText).toMatch(WORD_COUNT_OK_REGEX);
    expect(okLangText).not.toMatch(/en\s+cours|trop\s+court|trop\s+long/i);

    // 260 words -> too long (> 220)
    await langTextarea.fill(generateFrenchEssayText(260));
    const longLangText = await getLanguageTabPanelText(langView);
    expect(longLangText).toMatch(wordCountRegex(260));
    expect(longLangText).toMatch(WORD_COUNT_OVER_REGEX);
    expect(longLangText).not.toMatch(WORD_COUNT_OK_REGEX);

    // Part B: ControleBlancView FR essay DST (f_paragraphe_argumente_202611:dst0, 150-220)
    await openControleBlancById(page, 'f_paragraphe_argumente_202611:dst0');
    const cbView = page.getByTestId('controle-blanc-view');
    const cbTextarea = cbView.getByTestId('card-text-input').first();
    await expect(cbTextarea).toBeVisible();
    const essayCard = cbView
      .locator('[id^="dst-q-"]')
      .filter({ has: page.getByTestId('card-text-input') })
      .first();
    await expect(essayCard).toBeVisible();

    await cbTextarea.fill('');
    await expect(essayCard).toContainText(wordCountRegex(0));

    await cbTextarea.fill(generateFrenchEssayText(40));
    const shortCbText = await essayCard.innerText();
    expect(shortCbText).toMatch(wordCountRegex(40));
    expect(shortCbText).toMatch(WORD_COUNT_UNDER_REGEX);
    expect(shortCbText).not.toMatch(WORD_COUNT_OK_REGEX);

    await cbTextarea.fill(generateFrenchEssayText(175));
    const okCbText = await essayCard.innerText();
    expect(okCbText).toMatch(wordCountRegex(175));
    expect(okCbText).toMatch(WORD_COUNT_OK_REGEX);
    expect(okCbText).not.toMatch(/en\s+cours|trop\s+court|trop\s+long/i);

    await cbTextarea.fill(generateFrenchEssayText(260));
    const longCbText = await essayCard.innerText();
    expect(longCbText).toMatch(wordCountRegex(260));
    expect(longCbText).toMatch(WORD_COUNT_OVER_REGEX);
    expect(longCbText).not.toMatch(WORD_COUNT_OK_REGEX);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T2-OV-03: Cloze partial scoring boundaries (0/N wrong -> 0/20, partial K/N -> strictly between 0 and 20, all N/N higher)', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.controleBlanc);
    await openControleBlancById(page, 'a_kill_rumours_202611:dst0');

    const view = page.getByTestId('controle-blanc-view');
    const gaps = view.locator('input[aria-label^="Trou"]');
    const gapCount = await gaps.count();
    expect(gapCount).toBeGreaterThanOrEqual(2);

    // 1. Boundary 0/N: fill every gap with guaranteed wrong token
    for (let i = 0; i < gapCount; i += 1) {
      await gaps.nth(i).fill('zzzz_wrong_token');
    }
    await submitControleBlancHandlingConfirm(page);
    const zeroScore = await parseScore20(
      page.getByTestId('controle-blanc-score20'),
    );
    expect(zeroScore).toBe(0);

    const feedbackText = await readClozeGradedFeedbackText(view);
    const gapMatches = extractClozeExpectedWords(feedbackText);
    expect(
      gapMatches.length,
      `Expected per-gap corrections to reveal >= 2 expected words in: ${feedbackText.slice(0, 500)}`,
    ).toBeGreaterThanOrEqual(2);

    // 2. Boundary partial 1/N: only gap 0 correct
    await view.getByRole('button', { name: /recommencer/i }).first().click();
    await expect(page.getByTestId('controle-blanc-submit-btn')).toBeVisible();
    const resetGaps1 = view.locator('input[aria-label^="Trou"]');
    await resetGaps1.nth(0).fill(gapMatches[0]!);
    for (let i = 1; i < (await resetGaps1.count()); i += 1) {
      await resetGaps1.nth(i).fill('zzzz_wrong_token');
    }
    await submitControleBlancHandlingConfirm(page);
    const partial1Score = await parseScore20(
      page.getByTestId('controle-blanc-score20'),
    );
    expect(partial1Score).toBeGreaterThan(0);
    expect(partial1Score).toBeLessThan(20);

    // 3. Boundary higher partial K/N: fill first min(gapCount, gapMatches.length) gaps correctly
    await view.getByRole('button', { name: /recommencer/i }).first().click();
    await expect(page.getByTestId('controle-blanc-submit-btn')).toBeVisible();
    const resetGaps2 = view.locator('input[aria-label^="Trou"]');
    const fillCount = Math.min(await resetGaps2.count(), gapMatches.length);
    for (let i = 0; i < fillCount; i += 1) {
      await resetGaps2.nth(i).fill(gapMatches[i]!);
    }
    await submitControleBlancHandlingConfirm(page);
    const higherScore = await parseScore20(
      page.getByTestId('controle-blanc-score20'),
    );
    expect(higherScore).toBeGreaterThan(partial1Score);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T2-OV-04: Order question boundaries — item removal/re-order, wrong reversed order graded incorrect with expectedDisplay', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    test.slow();
    await openFreshApp(page, ROUTES.explorer);
    const canonicalSeq = await reachKnownOrderCard(page);
    expect(canonicalSeq).not.toBeNull();
    expect(await getCurrentCardPhase(page)).toBe('autonomy');

    const inputArea = page.getByTestId('card-input-area');

    // Click first item, then click it in chosen list (aria-pressed="true") to verify removal back to pool
    const firstPoolBtn = inputArea
      .locator('button[aria-pressed="false"]')
      .filter({ hasText: canonicalSeq![0]! })
      .first();
    await firstPoolBtn.click();
    const chosenBtn = inputArea.locator('button[aria-pressed="true"]').first();
    await expect(chosenBtn).toBeVisible();
    await chosenBtn.click();
    await expect(inputArea.locator('button[aria-pressed="true"]')).toHaveCount(0);

    // Now intentionally enter the REVERSED (wrong) order
    const reversed = [...canonicalSeq!].reverse();
    for (const itemText of reversed) {
      await inputArea
        .locator('button[aria-pressed="false"]')
        .filter({ hasText: itemText })
        .first()
        .click();
    }

    // Hard Invariant #2: confidence group strictly required on autonomy order card
    await expect(page.getByTestId('card-confidence-group')).toBeVisible();
    await page.getByTestId('confidence-hesitant').click();
    await page.getByTestId('card-submit-btn').click();

    const feedback = page.getByTestId('card-feedback');
    await expect(feedback).toBeVisible();
    const fbText = await feedback.innerText();
    expect(
      classifyFeedbackText(fbText),
      `Reversed order [${reversed.join(' -> ')}] should be graded incorrect, got: ${fbText}`,
    ).toBe(true);
    expect(fbText).toMatch(/attendu|ordre|r[ée]ponse/i);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T2-OV-05: Parent /20 threshold boundary (0 attempts -> calibrating, <10 attempts -> calibrating, 1 DST -> numeric /20)', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.parent);
    const scoreBox = page.getByTestId('parent-score20-estimate');

    // Boundary 0: 0 attempts
    await expect(scoreBox).toBeVisible();
    expect(await scoreBox.innerText()).not.toMatch(
      /\b\d+(?:[.,]\d+)?\s*\/\s*20\b/,
    );

    // Boundary < 10: 4 cards completed (still below 10 graded attempts, 0 DSTs)
    await navigateByHash(page, ROUTES.home);
    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();
    for (let i = 0; i < 4; i += 1) {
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

    await navigateByHash(page, ROUTES.parent);
    expect(await scoreBox.innerText()).not.toMatch(
      /\b\d+(?:[.,]\d+)?\s*\/\s*20\b/,
    );

    // Boundary DST = 1: completing 1 Controle Blanc unlocks numeric /20 immediately
    await openControleBlancById(page, 'm4_annales_dst:dst0');
    await submitControleBlancHandlingConfirm(page);

    await navigateByHash(page, ROUTES.parent);
    const unlockedScore = await parseScore20(scoreBox);
    expect(unlockedScore).toBeGreaterThanOrEqual(0);
    expect(unlockedScore).toBeLessThanOrEqual(20);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T2-OV-06: Audio transcript auto-expands immediately when Web Speech has no voices (headless fallback invariant)', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await disableWebSpeech(page);
    await openFreshApp(page, ROUTES.langues);
    await switchLanguageAtelier(page, 'en', 'audio');

    // Preserved Hard Invariant #5: auto-expanded when !hasVoice
    await expect(page.getByTestId('audio-transcript')).toBeVisible();

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T2-OV-07: Audio transcript collapses by default when TTS voices exist and opens cleanly on toggle', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await installMockSpeechVoices(page);
    await openFreshApp(page, ROUTES.langues);
    const view = await switchLanguageAtelier(page, 'en', 'audio');

    const transcript = page.getByTestId('audio-transcript');
    await expect(transcript).toBeHidden();

    const toggleBtn = view
      .locator('button:not([data-testid^="lang-tab-"]), summary')
      .filter({
        hasText: /transcription|afficher\s+le\s+texte|voir\s+le\s+texte/i,
      })
      .first();
    await expect(toggleBtn).toBeVisible();
    await toggleBtn.click();
    await expect(transcript).toBeVisible();

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T2-OV-08: Language switching clears dirty inputs and stale feedback across Grammar, Conjugation, and Writing', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.langues);

    // 1. Grammar: guarantee real EN grammar mutation (text OR choice) and strictly verify ES reset (Auditor Violation #5 fix)
    const view = await switchLanguageAtelier(page, 'en', 'grammar');
    let mutatedEnGrammar: 'text' | 'choice' | null = null;
    const enInputs = getAtelierDrillTextInputs(view);
    if ((await enInputs.count()) > 0) {
      await enInputs.first().fill('dirty_en_token_123');
      await expect(enInputs.first()).toHaveValue('dirty_en_token_123');
      mutatedEnGrammar = 'text';
    } else {
      const answerBtn = view
        .locator('section button, [role="tabpanel"] button')
        .filter({
          hasNotText:
            /nouvelle\s+s[ée]rie|le[çc]on|r[èe]gle|cours|formule|v[ée]rifier|valider|corriger/i,
        })
        .first();
      await expect(
        answerBtn,
        'Expected at least one interactive EN grammar choice button',
      ).toBeVisible();
      const beforeClickText = await getLanguageTabPanelText(view);
      await answerBtn.click();
      const verifyBtn = view
        .getByRole('button', { name: /v[ée]rifier|valider|corriger/i })
        .first();
      if (await verifyBtn.isVisible().catch(() => false)) {
        await verifyBtn.click();
      }
      const afterClickText = await getLanguageTabPanelText(view);
      const isPressed = (await answerBtn.getAttribute('aria-pressed')) === 'true';
      expect(
        afterClickText !== beforeClickText || isPressed,
        'Expected EN grammar choice interaction to visibly mutate state before switching to ES',
      ).toBe(true);
      mutatedEnGrammar = 'choice';
    }
    expect(
      mutatedEnGrammar,
      'Expected actual EN grammar mutation before switching to ES',
    ).not.toBeNull();

    await switchLanguageAtelier(page, 'es', 'grammar');
    const esInputs = getAtelierDrillTextInputs(view);
    const esInputCount = await esInputs.count();
    for (let i = 0; i < esInputCount; i += 1) {
      expect(await esInputs.nth(i).inputValue()).toBe('');
    }
    const esPanelText = await getLanguageTabPanelText(view);
    expect(esPanelText).not.toContain('dirty_en_token_123');
    expect(esPanelText).not.toMatch(/attendu\s*:/i);

    // Scope grading feedback check strictly to exercise rows (text inputs, Vrai/Faux, and QCM),
    // bounding ancestor climbs so single-item drills never escape into <section> or static rule lessons.
    const esExerciseRowsText = await view.evaluate((root) => {
      const isDrillInput = (el: Element): boolean => {
        const meta = `${el.getAttribute('placeholder') ?? ''} ${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('name') ?? ''}`;
        return (
          !/recherch|search/i.test(meta) &&
          (el as HTMLElement).offsetParent !== null
        );
      };
      const isFauxBtn = (b: Element): boolean =>
        (b as HTMLElement).offsetParent !== null &&
        /^faux$/i.test((b.textContent ?? '').trim());
      const isVerifyBtn = (b: Element): boolean =>
        (b as HTMLElement).offsetParent !== null &&
        /^(?:v[ée]rifier|valider|corriger)\b/i.test(
          (b.textContent ?? '').trim(),
        );
      const isQcmChoiceBtn = (b: Element): boolean => {
        const btn = b as HTMLButtonElement;
        if (btn.offsetParent === null) return false;
        if (btn.matches('[data-testid^="lang-tab-"], [role="tab"]')) {
          return false;
        }
        if (btn.closest('header, nav, details') !== null) return false;
        const txt = (btn.textContent ?? '').trim();
        if (!txt || !/[A-Za-zÀ-ÿ0-9]/.test(txt)) return false;
        if (
          /^(?:(?:🇬🇧|🇪🇸|🇫🇷)\s*)?(?:anglais|espagnol|fran[çc]ais)$/i.test(
            txt,
          ) ||
          /^(?:tous|toutes|6e|5e|4e|3e|all)$/i.test(txt) ||
          /^(?:vrai|faux)$/i.test(txt) ||
          /^(?:v[ée]rifier|valider|corriger|suivant|pr[ée]c[ée]dent)\b/i.test(
            txt,
          ) ||
          /nouvelle\s+s[ée]rie|autre\s+s[ée]rie|r[ée]initialiser|recommencer/i.test(
            txt,
          ) ||
          /le[çc]on|r[èe]gle|rappel|cours|formule|fiche|m[ée]mo|indice|astuce|masquer|afficher|fermer|retour/i.test(
            txt,
          ) ||
          /^(?:exercices?|entra[îi]nement|grammaire|conjugaison|vocabulaire|verbes|[ée]coute|expression)$/i.test(
            txt,
          )
        ) {
          return false;
        }
        return true;
      };
      const isSafeRowContainer = (el: Element): boolean => {
        if (el === root) return false;
        if (el.closest('details') !== null) return false;
        if (el.matches('section, [role="tabpanel"]')) return false;
        if (el.querySelector('h1, h2, h3, select, details') !== null) {
          return false;
        }
        const allBtns = Array.from(el.querySelectorAll('button'));
        if (allBtns.length > 6) return false;
        const drillInps = Array.from(
          el.querySelectorAll('input:not([type]), input[type="text"]'),
        ).filter(isDrillInput).length;
        if (drillInps > 1) return false;
        if (allBtns.filter(isFauxBtn).length > 1) return false;
        if (allBtns.filter(isVerifyBtn).length > 1) return false;
        return true;
      };

      const rows = new Set<Element>();

      // 1. Text-input exercise rows (bounded climb: depth < 3)
      const inputs = Array.from(
        root.querySelectorAll('input:not([type]), input[type="text"]'),
      ).filter(isDrillInput);
      for (const inp of inputs) {
        let cur: Element | null = inp.parentElement;
        let best: Element | null = null;
        let depth = 0;
        while (cur && cur !== root && depth < 3) {
          if (!isSafeRowContainer(cur)) break;
          const inpCount = Array.from(
            cur.querySelectorAll('input:not([type]), input[type="text"]'),
          ).filter(isDrillInput).length;
          if (inpCount === 1) {
            best = cur;
            cur = cur.parentElement;
            depth += 1;
          } else {
            break;
          }
        }
        if (best) rows.add(best);
      }

      // 2. Vrai/Faux exercise rows (bounded climb: depth < 3)
      const fauxBtns = Array.from(root.querySelectorAll('button')).filter(
        isFauxBtn,
      );
      for (const btn of fauxBtns) {
        let cur: Element | null = btn.parentElement;
        let best: Element | null = null;
        let depth = 0;
        while (cur && cur !== root && depth < 3) {
          if (!isSafeRowContainer(cur)) break;
          const cnt = Array.from(cur.querySelectorAll('button')).filter(
            isFauxBtn,
          ).length;
          if (cnt === 1) {
            best = cur;
            cur = cur.parentElement;
            depth += 1;
          } else {
            break;
          }
        }
        if (best) rows.add(best);
      }

      // 3. QCM exercise rows (containers holding >= 2 enabled choice buttons, outside <details>/section)
      const isAlreadyCovered = (el: Element): boolean =>
        Array.from(rows).some((r) => r === el || r.contains(el));
      const choiceBtns = Array.from(root.querySelectorAll('button')).filter(
        (b) => isQcmChoiceBtn(b) && !isAlreadyCovered(b),
      );
      for (const btn of choiceBtns) {
        if (isAlreadyCovered(btn)) continue;
        // Find lowest safe container within 2 steps holding >= 2 choice buttons
        let cur: Element | null = btn.parentElement;
        let group: Element | null = null;
        let groupChoiceCount = 0;
        let depth = 0;
        while (cur && cur !== root && depth < 2) {
          if (!isSafeRowContainer(cur)) break;
          const cnt = Array.from(cur.querySelectorAll('button')).filter(
            isQcmChoiceBtn,
          ).length;
          if (cnt >= 2) {
            group = cur;
            groupChoiceCount = cnt;
            break;
          }
          cur = cur.parentElement;
          depth += 1;
        }
        if (!group) continue;
        // Climb up to 2 more steps (total depth < 3) while choice count stays identical (captures sibling prompt + feedback)
        let best: Element = group;
        cur = group.parentElement;
        let climbDepth = depth + 1;
        while (cur && cur !== root && climbDepth < 3) {
          if (!isSafeRowContainer(cur)) break;
          const cnt = Array.from(cur.querySelectorAll('button')).filter(
            isQcmChoiceBtn,
          ).length;
          if (cnt === groupChoiceCount) {
            best = cur;
            cur = cur.parentElement;
            climbDepth += 1;
          } else {
            break;
          }
        }
        rows.add(best);
      }

      // Deduplicate nested rows (keep outermost safe row if one wraps another)
      const rowList = Array.from(rows);
      const topRows = rowList.filter(
        (el) => !rowList.some((other) => other !== el && other.contains(el)),
      );
      return topRows
        .map((r) => (r as HTMLElement).innerText ?? '')
        .join('\n');
    });
    expect(
      esExerciseRowsText.trim().length,
      'Expected >= 1 ES grammar exercise row to inspect for stale feedback',
    ).toBeGreaterThan(0);
    expect(
      esExerciseRowsText,
      'Expected zero stale grading feedback inside ES grammar exercise rows after switching from EN',
    ).not.toMatch(/✓|✗|bonne\s+r[ée]ponse|pas\s+tout\s+[àa]\s+fait/i);
    if (mutatedEnGrammar === 'choice') {
      await expect(
        view
          .locator(
            'section button[aria-pressed="true"], [role="tabpanel"] button[aria-pressed="true"]',
          )
          .filter({ hasNotText: /toutes|4e|5e|6e|3e|all/i }),
      ).toHaveCount(0);
    }

    // 2. Conjugation: dirty input on FR cleared when switching to ES (mandatory >= 1 input guard)
    await switchLanguageAtelier(page, 'fr', 'conjugation');
    const frConjInputs = getAtelierDrillTextInputs(view);
    await expect(frConjInputs.first()).toBeVisible();
    await frConjInputs.first().fill('dirty_fr_conj_456');
    await expect(frConjInputs.first()).toHaveValue('dirty_fr_conj_456');

    await switchLanguageAtelier(page, 'es', 'conjugation');
    const esConjInputs = getAtelierDrillTextInputs(view);
    const esConjCount = await esConjInputs.count();
    expect(
      esConjCount,
      'Expected ES conjugation to render >= 1 drill text input',
    ).toBeGreaterThanOrEqual(1);
    for (let i = 0; i < esConjCount; i += 1) {
      expect(await esConjInputs.nth(i).inputValue()).toBe('');
    }

    // 3. Writing: dirty essay text on FR cleared when switching to EN
    await switchLanguageAtelier(page, 'fr', 'writing');
    const frWritingTa = view.locator('textarea').first();
    await expect(frWritingTa).toBeVisible();
    await frWritingTa.fill('dirty_fr_essay_789');
    await expect(frWritingTa).toHaveValue('dirty_fr_essay_789');

    await switchLanguageAtelier(page, 'en', 'writing');
    const enWritingTa = view.locator('textarea').first();
    await expect(enWritingTa).toBeVisible();
    await expect(enWritingTa).toHaveValue('');

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T2-OV-09: Responsive layout has zero horizontal overflow and per-language filtered tabs across Explorer, Labs, Langues (EN/ES/FR), and ControleBlanc', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.explorer);

    // Explorer 2-view tabs (Comprendre le cours + Fiche de révision) + SVG labs
    const pythDetail = await openExplorerChapter(page, 'maths', 'm_pyth');
    for (const tabRegex of [
      EXPLORER_TAB_COURS,
      /fiche(?:\s+de\s+r[ée]vision)?/i,
    ]) {
      await clickExplorerTab(pythDetail, tabRegex);
      await waitNextAnimationFrame(page);
      await assertNoHorizontalOverflow(page);
    }

    await openExplorerChapter(page, 'phys', 'p_int');
    await assertNoHorizontalOverflow(page);

    await openExplorerChapter(page, 'hg', 'g_mer');
    await assertNoHorizontalOverflow(page);

    // Language Ateliers: per-language filtered lang-tab-* + zero overflow across EN, ES, FR
    await navigateByHash(page, ROUTES.langues);
    for (const [lang, firstTab] of [
      ['en', 'verbs'],
      ['es', 'conjugation'],
      ['fr', 'writing'],
    ] as const) {
      await switchLanguageAtelier(page, lang, firstTab);
      await assertNoHorizontalOverflow(page);
    }

    // Contrôle Blanc: zero overflow & scroll reset
    await navigateByHash(page, ROUTES.controleBlanc);
    await assertNoHorizontalOverflow(page);
    await openControleBlancById(page, 'f_paragraphe_argumente_202611:dst0');
    await assertScrollAtTop(page, 16);
    await assertNoHorizontalOverflow(page);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T2-OV-10: Hard invariant — zero /20 text in Home, SessionPlayer, and ProgressView while /20 renders in ControleBlanc and calibrated ParentView', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    test.slow();
    await openFreshApp(page, ROUTES.home);
    await assertZeroDailyScore20(page);

    // SessionPlayer (all phases + recap)
    await page.getByTestId('home-launch-btn').click();
    await completeFullSession(page, {
      confidence: 'hesitant',
      assertZeroScore20: true,
      maxSteps: 30,
    });
    await assertZeroDailyScore20(page);

    // ProgressView
    await navigateByHash(page, ROUTES.progress);
    await assertZeroDailyScore20(page);

    // ControleBlancView: /20 IS allowed and rendered
    await openControleBlancById(page, 'm4_annales_dst:dst0');
    await submitControleBlancHandlingConfirm(page);
    await expect(page.getByTestId('controle-blanc-score20')).toBeVisible();

    // Calibrated ParentView: /20 IS allowed and rendered
    await navigateByHash(page, ROUTES.parent);
    const parentScore = await parseScore20(
      page.getByTestId('parent-score20-estimate'),
    );
    expect(parentScore).toBeGreaterThanOrEqual(0);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T2-OV-11: Confidence calibration boundary — strictly absent on guided phases and strictly required on autonomy and flashcard_recall', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    test.slow();
    await openFreshApp(page, ROUTES.home);

    let checkedGuided = 0;
    let checkedAutonomy = false;
    let checkedFlashcard = false;

    // Deterministic 2-session maths/m_lit Method #0 flow verifying all guided phases, autonomy, and flashcard_recall
    await reachFlashcardRecallCard(page, {
      checkConfidenceInvariant: true,
      onPhaseSeen: async (phase) => {
        if (GUIDED_PHASES.includes(phase)) {
          await expect(page.getByTestId('card-confidence-group')).toHaveCount(0);
          checkedGuided += 1;
        } else if (phase === 'autonomy' && !checkedAutonomy) {
          await expect(page.getByTestId('card-confidence-group')).toBeVisible();
          await expect(page.getByTestId('card-submit-btn')).toBeDisabled();
          checkedAutonomy = true;
        }
      },
    });

    // Strictly verify flashcard_recall pre-flip confidence calibration gate
    expect(await getCurrentCardPhase(page)).toBe('flashcard_recall');
    await expect(page.getByTestId('card-confidence-group')).toBeVisible();
    const flipBtn = page.getByTestId('flashcard-flip-btn');
    await expect(flipBtn).toBeDisabled();
    await page.getByTestId('confidence-hesitant').click();
    await expect(flipBtn).toBeEnabled();
    checkedFlashcard = true;

    expect(checkedGuided).toBeGreaterThanOrEqual(3);
    expect(checkedAutonomy).toBe(true);
    expect(checkedFlashcard).toBe(true);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T2-OV-12: Zero-tolerance sweep for forbidden local class/handout leaks across all 8 Explorer subjects and ControleBlanc catalog', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.explorer);

    for (const subjectId of SUBJECT_IDS) {
      await page.getByTestId(`explorer-subject-${subjectId}`).click();
      const explorerText = await page.getByTestId('explorer-view').innerText();
      assertZeroForbiddenLocalLeaks(
        explorerText,
        `Explorer subject=${subjectId}`,
      );
    }

    await navigateByHash(page, ROUTES.controleBlanc);
    const cbText = await page.getByTestId('controle-blanc-view').innerText();
    assertZeroForbiddenLocalLeaks(cbText, 'ControleBlanc full catalog');

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });
});
