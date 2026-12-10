import {
  EXPECTED_SUBJECT_DST_COUNTS,
  EXPECTED_TOTAL_DST_COUNT,
  ROUTES,
  answerQuestionInContainer,
  expect,
  generateChapterControleBlanc,
  openFreshApp,
  openUpgradeControleBlancById,
  openUpgradeExplorerChapter,
  readAllIdbStoreEntries,
  resetControleBlancFilters,
  submitControleBlancViaCustomModal,
  sumDisplayedQuestionPointsInActiveDst,
  test,
} from './helpers/upgrade-helpers';
import type { Locator } from '@playwright/test';

async function readQuestionCountFromCatalogCard(card: Locator): Promise<number> {
  const text = await card.innerText();
  const match = text.match(/(\d+)\s*(?:questions?|q\b)/i);
  expect(
    match,
    `Expected question count label (e.g. "12 questions" or "12 Q") in catalog card: ${text}`,
  ).not.toBeNull();
  return Number.parseInt(match![1]!, 10);
}

async function hasNonEssaySourceInActiveDst(view: Locator): Promise<boolean> {
  return view.evaluate((root) => {
    const sourceBoxes = Array.from(
      root.querySelectorAll('[data-testid="essay-source"]'),
    );
    for (const box of sourceBoxes) {
      let card: HTMLElement | null = box.parentElement;
      while (card && card !== root) {
        if (card.querySelector('[data-testid="card-input-area"]')) {
          const hasTextarea =
            card.querySelector('textarea[data-testid="card-text-input"]') !== null;
          if (!hasTextarea) return true;
          break;
        }
        card = card.parentElement;
      }
    }
    return false;
  });
}

test.describe('Tier 1 — Upgrade Vague 2: Contrôles Blancs 2.0 (F13–F26)', () => {
  test('T1-UP-F13: Sticky HUD, answered counter, and Q1..QN navigation grid stay sticky on scroll and jump to questions', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.controleBlanc);
    const view = await openUpgradeControleBlancById(page, 'p_int:dst3');

    const hud = view.getByTestId('controle-blanc-sticky-hud');
    const answeredCount = view.getByTestId('controle-blanc-answered-count');
    const qnavGrid = view.getByTestId('controle-blanc-qnav-grid');

    await expect(hud).toBeVisible();
    await expect(answeredCount).toBeVisible();
    await expect(qnavGrid).toBeVisible();

    const totalQ = await view.getByTestId('card-input-area').count();
    expect(totalQ).toBeGreaterThanOrEqual(10);

    await expect(answeredCount).toContainText(new RegExp(`0\\s*\\/\\s*${totalQ}`));
    await expect(view.getByTestId('controle-blanc-qnav-item-0')).toBeVisible();
    await expect(view.getByTestId(`controle-blanc-qnav-item-${totalQ - 1}`)).toBeVisible();

    // Capture unanswered styling/attributes of Q1 vs Q2 before answering
    const q1Nav = view.getByTestId('controle-blanc-qnav-item-0');
    const q1ClassBefore = (await q1Nav.getAttribute('class')) ?? '';
    const q1DataBefore = (await q1Nav.getAttribute('data-answered')) ?? '';

    // Answer Q1 and check counter & Q1 nav state update
    await answerQuestionInContainer(view.getByTestId('card-input-area').first());
    await expect(answeredCount).toContainText(new RegExp(`1\\s*\\/\\s*${totalQ}`));

    const q1ClassAfter = (await q1Nav.getAttribute('class')) ?? '';
    const q1DataAfter = (await q1Nav.getAttribute('data-answered')) ?? '';
    const q1AriaAfter = (await q1Nav.getAttribute('aria-label')) ?? '';
    expect(
      q1ClassAfter !== q1ClassBefore ||
        q1DataAfter !== q1DataBefore ||
        /r[ée]pondu/i.test(q1AriaAfter),
      'Expected Q1 nav grid item to visually/semantically reflect answered state',
    ).toBe(true);

    // Scroll down and verify viewport genuinely scrolled AND sticky HUD stays pinned near top
    await page.evaluate(() => window.scrollTo(0, 1200));
    await expect
      .poll(async () => page.evaluate(() => window.scrollY), {
        timeout: 5_000,
        message: 'Expected page to scroll past 400px before checking sticky HUD',
      })
      .toBeGreaterThan(400);
    await expect
      .poll(async () => {
        const box = await hud.boundingBox();
        return box !== null && box.y >= -4 && box.y <= 140;
      })
      .toBe(true);

    // Click Q10 in nav grid and verify Q10 scrolls near viewport
    const targetIdx = Math.min(9, totalQ - 1);
    await view.getByTestId(`controle-blanc-qnav-item-${targetIdx}`).click();
    const targetInput = view.getByTestId('card-input-area').nth(targetIdx);
    await expect(targetInput).toBeInViewport();

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-UP-F14: Auto-saved draft survives page.reload() and custom confirm modal replaces window.confirm', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.controleBlanc);
    const dstId = 'p_int:dst3';
    const view = await openUpgradeControleBlancById(page, dstId);
    const totalQ = await view.getByTestId('card-input-area').count();

    // Answer Q1 and Q2
    await answerQuestionInContainer(view.getByTestId('card-input-area').nth(0), {
      optionIndex: 0,
    });
    await answerQuestionInContainer(view.getByTestId('card-input-area').nth(1), {
      optionIndex: 0,
    });
    await expect(view.getByTestId('controle-blanc-answered-count')).toContainText(
      new RegExp(`2\\s*\\/\\s*${totalQ}`),
    );

    // Reload browser and wait for either active exam OR catalog cards to settle before branching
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
      await openUpgradeControleBlancById(page, dstId);
    }

    // Draft badge and restored answers count must be present
    await expect(
      view.getByTestId('controle-blanc-draft-badge'),
      'Expected [data-testid="controle-blanc-draft-badge"] after reloading mid-DST (F14)',
    ).toBeVisible();
    await expect(view.getByTestId('controle-blanc-answered-count')).toContainText(
      new RegExp(`2\\s*\\/\\s*${totalQ}`),
    );

    // Submit via custom confirmation modal (cancel once, then confirm) with ZERO native dialogs
    const { score20 } = await submitControleBlancViaCustomModal(page, {
      expectModal: true,
      cancelFirst: true,
    });
    expect(score20).toBeGreaterThanOrEqual(0);
    expect(score20).toBeLessThanOrEqual(20);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-UP-F15: Catalog history badge, status/format filters, and q.source unlocked on non-essay questions', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.controleBlanc);
    const dstId = 'p_int:dst3';

    // Complete one DST so history badge & status filters are active
    const view = await openUpgradeControleBlancById(page, dstId);
    await answerQuestionInContainer(view.getByTestId('card-input-area').first());
    await submitControleBlancViaCustomModal(page, { expectModal: true });

    // Return to catalog and inspect history badge
    await resetControleBlancFilters(page);
    const doneCard = view.locator(
      `[data-testid="controle-blanc-card"][data-dst-id="${dstId}"]`,
    );
    await expect(doneCard).toBeVisible();
    const badge = doneCard.getByTestId('controle-blanc-history-badge');
    await expect(badge).toBeVisible();
    await expect(badge).toContainText(/fait/i);
    await expect(badge).toContainText(/\/\s*20/);

    // Status filter: Déjà faits
    await view.getByTestId('controle-blanc-status-done').click();
    await expect(view.getByTestId('controle-blanc-card')).toHaveCount(1);
    await expect(doneCard).toBeVisible();

    // Status filter: À faire
    await view.getByTestId('controle-blanc-status-todo').click();
    await expect(doneCard).toBeHidden();
    const todoCount = await view.getByTestId('controle-blanc-card').count();
    expect(todoCount).toBe(EXPECTED_TOTAL_DST_COUNT - 1);

    // Status filter: Tous + Format filters: Court vs Bilan
    await view.getByTestId('controle-blanc-status-all').click();
    const allCount = await view.getByTestId('controle-blanc-card').count();
    expect(allCount).toBe(EXPECTED_TOTAL_DST_COUNT);

    await view.getByTestId('controle-blanc-format-court').click();
    const courtCount = await view.getByTestId('controle-blanc-card').count();
    expect(courtCount).toBeGreaterThanOrEqual(10);

    await view.getByTestId('controle-blanc-format-bilan').click();
    const bilanCount = await view.getByTestId('controle-blanc-card').count();
    expect(bilanCount).toBeGreaterThanOrEqual(20);
    expect(courtCount + bilanCount).toBe(allCount);

    // Unlock q.source on non-essay questions: inspect f_paragraphe_argumente_202611:dst0 first,
    // then h_rev:dst0 and up to 2 additional FR/HG Bilan cards if essay-source is only on essay in dst0
    const checkedDstIds = new Set<string>(['f_paragraphe_argumente_202611:dst0']);
    await openUpgradeControleBlancById(page, 'f_paragraphe_argumente_202611:dst0');
    const sources = view.getByTestId('essay-source');
    const sourceCount = await sources.count();
    expect(
      sourceCount,
      'Expected at least one [data-testid="essay-source"] document box in FR DNB Bilan',
    ).toBeGreaterThanOrEqual(1);

    let nonEssayHasSource = await hasNonEssaySourceInActiveDst(view);

    if (!nonEssayHasSource) {
      checkedDstIds.add('h_rev:dst0');
      await openUpgradeControleBlancById(page, 'h_rev:dst0');
      nonEssayHasSource = await hasNonEssaySourceInActiveDst(view);
    }

    if (!nonEssayHasSource) {
      let extraChecked = 0;
      for (const sub of ['fr', 'hg'] as const) {
        if (nonEssayHasSource || extraChecked >= 2) break;
        await resetControleBlancFilters(page);
        await view.getByTestId('controle-blanc-format-bilan').click();
        await view.getByTestId(`controle-blanc-filter-${sub}`).click();
        const candidateIds = await view
          .getByTestId('controle-blanc-card')
          .evaluateAll((els) =>
            els
              .map((el) => el.getAttribute('data-dst-id') ?? '')
              .filter((id) => id.length > 0),
          );
        for (const candId of candidateIds) {
          if (checkedDstIds.has(candId)) continue;
          checkedDstIds.add(candId);
          extraChecked += 1;
          await openUpgradeControleBlancById(page, candId);
          nonEssayHasSource = await hasNonEssaySourceInActiveDst(view);
          if (nonEssayHasSource || extraChecked >= 2) break;
        }
      }
    }

    expect(
      nonEssayHasSource,
      'Expected [data-testid="essay-source"] to render on at least one non-essay question across FR/HG Bilans (F15)',
    ).toBe(true);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-UP-F16: Explorer chapter detail links directly to Contrôles blancs and chapter generator', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.explorer);

    // 1. Direct chapterId DST match (s_geo)
    const sGeoDetail = await openUpgradeExplorerChapter(page, 'svt', 's_geo');
    const linkedSection = sGeoDetail.getByTestId('explorer-linked-dsts');
    await expect(linkedSection).toBeVisible();

    const launchBtn = linkedSection.getByTestId('explorer-launch-dst-btn').first();
    await expect(launchBtn).toBeVisible();
    await expect(sGeoDetail.getByTestId('explorer-generate-dst-btn')).toBeVisible();

    await launchBtn.click();
    await expect(page.getByTestId('controle-blanc-view')).toBeVisible();
    await expect(page.getByTestId('controle-blanc-submit-btn')).toBeVisible();
    const launchedQCount = await page
      .getByTestId('controle-blanc-view')
      .getByTestId('card-input-area')
      .count();
    expect(launchedQCount).toBeGreaterThanOrEqual(10);

    // 2. Notion-overlap match & on-the-fly generate bridge (m_pyth)
    const pythDetail = await openUpgradeExplorerChapter(page, 'maths', 'm_pyth');
    await expect(pythDetail.getByTestId('explorer-linked-dsts')).toBeVisible();
    const generateBtn = pythDetail.getByTestId('explorer-generate-dst-btn');
    await expect(generateBtn).toBeVisible();
    await generateBtn.click();

    await expect(page.getByTestId('controle-blanc-view')).toBeVisible();
    await expect(page.getByTestId('controle-blanc-submit-btn')).toBeVisible();
    const genQCount = await page
      .getByTestId('controle-blanc-view')
      .getByTestId('card-input-area')
      .count();
    expect(genQCount).toBeGreaterThanOrEqual(10);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-UP-F17: Post-DST remediation displays per-notion recap, injects errors into db.fsrs & db.notions, and launches targeted mini-session', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.controleBlanc);
    const view = await openUpgradeControleBlancById(page, 'm4_annales_ie:dst5');

    // Submit with intentionally wrong/unanswered questions to trigger errors
    await answerQuestionInContainer(view.getByTestId('card-input-area').first(), {
      wrongAnswer: true,
      numValue: '999999',
      textValue: 'zzz_wrong_dst',
    });
    await submitControleBlancViaCustomModal(page, { expectModal: true });

    // Per-notion recap must be visible
    const recap = view.getByTestId('controle-blanc-notion-recap');
    await expect(recap).toBeVisible();
    expect((await recap.innerText()).trim().length).toBeGreaterThan(10);

    // Errors must be injected into BOTH IndexedDB fsrs & notions stores (with attempts >= 1)
    await expect
      .poll(
        async () => {
          const fsrsEntries = await readAllIdbStoreEntries<{ lapses?: number }>(
            page,
            'fsrs',
          );
          const notionEntries = await readAllIdbStoreEntries<{ attempts?: number }>(
            page,
            'notions',
          );
          return (
            fsrsEntries.length >= 1 &&
            notionEntries.length >= 1 &&
            notionEntries.some((e) => (e.value.attempts ?? 0) >= 1)
          );
        },
        {
          timeout: 8_000,
          message:
            'Expected post-DST remediation to inject errors into BOTH db.fsrs and db.notions (attempts >= 1)',
        },
      )
      .toBe(true);

    // Click remediation button -> launches targeted mini-session in SessionPlayer
    const remediateBtn = view.getByTestId('controle-blanc-remediate-btn');
    await expect(remediateBtn).toBeVisible();
    await remediateBtn.click();

    await expect(page.getByTestId('session-player')).toBeVisible();
    await expect(page.getByTestId('session-card')).toBeVisible();

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-UP-F18: On-the-fly chapter DST generator builds Court (10–12 Q) and Bilan (16–20 Q) 20-pt exams', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.controleBlanc);

    // 1. Court format (10–12 Q, 20 pts)
    const courtView = await generateChapterControleBlanc(page, {
      subjectId: 'maths',
      chapterId: 'm_pyth',
      format: 'court',
    });
    const courtCount = await courtView.getByTestId('card-input-area').count();
    expect(courtCount).toBeGreaterThanOrEqual(10);
    expect(courtCount).toBeLessThanOrEqual(12);
    const courtPoints = await sumDisplayedQuestionPointsInActiveDst(courtView);
    expect(courtPoints).toBe(20);

    // 2. Bilan format (16–20 Q, 20 pts)
    const bilanView = await generateChapterControleBlanc(page, {
      subjectId: 'maths',
      chapterId: 'm_pyth',
      format: 'bilan',
    });
    const bilanCount = await bilanView.getByTestId('card-input-area').count();
    expect(bilanCount).toBeGreaterThanOrEqual(16);
    expect(bilanCount).toBeLessThanOrEqual(20);
    const bilanPoints = await sumDisplayedQuestionPointsInActiveDst(bilanView);
    expect(bilanPoints).toBe(20);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-UP-F19-22: Sciences & Tech DST catalog counts (Maths 26, Phys 12, SVT 10, Tech 6), >=10 Q, sticky-fig anchors, SVGs & SVT essay', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.controleBlanc);
    const view = await resetControleBlancFilters(page);

    const sciSubjects = ['maths', 'phys', 'svt', 'tech'] as const;
    for (const sub of sciSubjects) {
      await view.getByTestId(`controle-blanc-filter-${sub}`).click();
      const cards = view.getByTestId('controle-blanc-card');
      await expect(
        cards,
        `Expected ${EXPECTED_SUBJECT_DST_COUNTS[sub]} DSTs for subject "${sub}"`,
      ).toHaveCount(EXPECTED_SUBJECT_DST_COUNTS[sub]);

      const count = await cards.count();
      for (let i = 0; i < count; i += 1) {
        const qCount = await readQuestionCountFromCatalogCard(cards.nth(i));
        expect(
          qCount,
          `Expected DST #${i} in "${sub}" to have >= 10 questions`,
        ).toBeGreaterThanOrEqual(10);
      }
    }

    // Preserved anchor: m4_annales_ie:dst5 keeps Q1–Q3 sticky fig & >= 10 Q
    await openUpgradeControleBlancById(page, 'm4_annales_ie:dst5');
    expect(await view.getByTestId('card-input-area').count()).toBeGreaterThanOrEqual(10);
    const dst5Sticky = view.getByTestId('dst-sticky-fig').first();
    await expect(dst5Sticky).toBeVisible();
    await expect(dst5Sticky).toContainText(/Q1\s*[–-]\s*Q3/i);

    // Preserved anchor: m4_annales_ie:dst13 keeps 0 sticky figs & >= 10 Q
    await openUpgradeControleBlancById(page, 'm4_annales_ie:dst13');
    expect(await view.getByTestId('card-input-area').count()).toBeGreaterThanOrEqual(10);
    await expect(view.getByTestId('dst-sticky-fig')).toHaveCount(0);

    // Tech DST: >= 10 Q + SVG schema
    await resetControleBlancFilters(page);
    await view.getByTestId('controle-blanc-filter-tech').click();
    await view.getByTestId('controle-blanc-card').first().getByTestId('controle-blanc-start-btn').click();
    await expect(view.getByTestId('controle-blanc-submit-btn')).toBeVisible();
    expect(await view.getByTestId('card-input-area').count()).toBeGreaterThanOrEqual(10);
    expect(await view.locator('svg').count()).toBeGreaterThanOrEqual(1);

    // SVT Bilan DST: >= 14 Q + SVG schema + short essay textarea
    await resetControleBlancFilters(page);
    await view.getByTestId('controle-blanc-filter-svt').click();
    await view.getByTestId('controle-blanc-format-bilan').click();
    await view.getByTestId('controle-blanc-card').first().getByTestId('controle-blanc-start-btn').click();
    await expect(view.getByTestId('controle-blanc-submit-btn')).toBeVisible();
    expect(await view.getByTestId('card-input-area').count()).toBeGreaterThanOrEqual(14);
    expect(await view.locator('svg').count()).toBeGreaterThanOrEqual(1);
    expect(
      await view.locator('textarea[data-testid="card-text-input"]').count(),
    ).toBeGreaterThanOrEqual(1);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-UP-F23-26: Humanités & Langues DST catalog counts (FR 12, HG 14, EN 10, ES 8 = 98 total), audio bars, essays & a_kill_rumours cloze anchor', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.controleBlanc);
    const view = await resetControleBlancFilters(page);

    // Total across all 8 subjects === 98
    await expect(view.getByTestId('controle-blanc-card')).toHaveCount(
      EXPECTED_TOTAL_DST_COUNT,
    );

    const humSubjects = ['fr', 'hg', 'en', 'es'] as const;
    for (const sub of humSubjects) {
      await view.getByTestId(`controle-blanc-filter-${sub}`).click();
      const cards = view.getByTestId('controle-blanc-card');
      await expect(
        cards,
        `Expected ${EXPECTED_SUBJECT_DST_COUNTS[sub]} DSTs for subject "${sub}"`,
      ).toHaveCount(EXPECTED_SUBJECT_DST_COUNTS[sub]);

      const count = await cards.count();
      for (let i = 0; i < count; i += 1) {
        const qCount = await readQuestionCountFromCatalogCard(cards.nth(i));
        expect(
          qCount,
          `Expected DST #${i} in "${sub}" to have >= 10 questions`,
        ).toBeGreaterThanOrEqual(10);
      }
    }

    // EN anchor: a_kill_rumours_202611:dst0 preserves Q0 6-gap cloze + wordBank + audio + essay rubric
    await openUpgradeControleBlancById(page, 'a_kill_rumours_202611:dst0');
    expect(await view.getByTestId('card-input-area').count()).toBeGreaterThanOrEqual(12);
    const firstArea = view.getByTestId('card-input-area').first();
    expect(await firstArea.locator('[data-testid^="cloze-gap-"]').count()).toBe(6);
    await expect(firstArea.getByTestId('cloze-word-bank')).toBeVisible();
    await expect(view.getByTestId('dst-audio-bar').first()).toBeVisible();
    await expect(view.getByTestId('essay-rubric').first()).toBeVisible();

    // ES DST: audio bar + essay rubric
    await resetControleBlancFilters(page);
    await view.getByTestId('controle-blanc-filter-es').click();
    await view.getByTestId('controle-blanc-card').first().getByTestId('controle-blanc-start-btn').click();
    await expect(view.getByTestId('controle-blanc-submit-btn')).toBeVisible();
    expect(await view.getByTestId('card-input-area').count()).toBeGreaterThanOrEqual(10);
    await expect(view.getByTestId('dst-audio-bar').first()).toBeVisible();
    await expect(view.getByTestId('essay-rubric').first()).toBeVisible();

    // FR DNB Bilan: essay source + rubric
    await openUpgradeControleBlancById(page, 'f_paragraphe_argumente_202611:dst0');
    expect(await view.getByTestId('card-input-area').count()).toBeGreaterThanOrEqual(10);
    await expect(view.getByTestId('essay-source').first()).toBeVisible();
    await expect(view.getByTestId('essay-rubric').first()).toBeVisible();

    // HG DST: >= 10 Q + essay rubric
    await openUpgradeControleBlancById(page, 'h_rev:dst0');
    expect(await view.getByTestId('card-input-area').count()).toBeGreaterThanOrEqual(10);
    await expect(view.getByTestId('essay-rubric').first()).toBeVisible();

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });
});
