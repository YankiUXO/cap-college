import {
  EXPLORER_TAB_COURS,
  EXPLORER_TAB_EXAMPLES,
  EXPLORER_TAB_GLOSSARY,
  EXPLORER_TAB_METHODS,
  ROUTES,
  answerCurrentSessionCard,
  answerQuestionInContainer,
  assertExplorerBrowseChromeHidden,
  assertNoHorizontalOverflow,
  assertSvgTextsNonOverlappingAndInBounds,
  assertVisibleLanguageTabs,
  clickExplorerTab,
  createDeviceBContext,
  decodeCap4eSyncCode,
  expect,
  getCurrentCardPhase,
  interactWithCurrentCard,
  isMobileViewport,
  navigateByHash,
  openFreshApp,
  openUpgradeControleBlancById,
  openUpgradeExplorerChapter,
  readExplorerGlossaryHeaderAndTabCounts,
  readIdbMetaKey,
  readIdbVersion,
  resetControleBlancFilters,
  seedIdbEntry,
  selectLanguageInAteliers,
  submitControleBlancViaCustomModal,
  switchUpgradeLanguageAtelier,
  test,
} from './helpers/upgrade-helpers';
import type { ControleBlancResultRecord } from './helpers/upgrade-helpers';
import {
  applySyncCode,
  exportJsonBackup,
  generateSyncCodeAndQr,
  scheduleExam,
  uploadJsonFile,
} from './helpers/sync-parent';
import type { Locator, Page } from '@playwright/test';
import { futureDateIso } from './fixtures/test-data';

function normalizePromptText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().toLowerCase();
}

const DIALOG_FOCUSABLE_SELECTOR =
  'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

async function assertDialogFocusTrapWrapAround(
  page: Page,
  dialog: Locator,
  label: string,
): Promise<void> {
  const focusableCount = await dialog.evaluate((dlg, selector) => {
    const getVisibleFocusables = (): HTMLElement[] => {
      const nodes = Array.from(dlg.querySelectorAll<HTMLElement>(selector));
      return nodes.filter((el) => {
        if (el.closest('[inert], [aria-hidden="true"]')) return false;
        const closedDetails = el.closest('details:not([open])');
        if (closedDetails && el.tagName.toUpperCase() !== 'SUMMARY') return false;
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      });
    };
    const focusables = getVisibleFocusables();
    if (focusables.length >= 2) {
      focusables[0]!.focus();
    }
    return focusables.length;
  }, DIALOG_FOCUSABLE_SELECTOR);

  expect(
    focusableCount,
    `Expected at least 2 visible enabled focusables inside ${label}`,
  ).toBeGreaterThanOrEqual(2);

  // First focusable + Shift+Tab -> must stay inside dialog AND wrap to last focusable
  await page.keyboard.press('Shift+Tab');
  const wrappedBackward = await dialog.evaluate((dlg, selector) => {
    const nodes = Array.from(dlg.querySelectorAll<HTMLElement>(selector)).filter((el) => {
      if (el.closest('[inert], [aria-hidden="true"]')) return false;
      const closedDetails = el.closest('details:not([open])');
      if (closedDetails && el.tagName.toUpperCase() !== 'SUMMARY') return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
    const last = nodes[nodes.length - 1] ?? null;
    const active = document.activeElement;
    return {
      inside: dlg.contains(active),
      isLast: last !== null && active === last,
    };
  }, DIALOG_FOCUSABLE_SELECTOR);
  expect(
    wrappedBackward.inside,
    `Shift+Tab from first focusable escaped ${label} focus trap`,
  ).toBe(true);
  expect(
    wrappedBackward.isLast,
    `Shift+Tab from first focusable must wrap to last focusable inside ${label}`,
  ).toBe(true);

  // Focus last focusable + Tab -> must stay inside dialog AND wrap to first focusable
  await dialog.evaluate((dlg, selector) => {
    const nodes = Array.from(dlg.querySelectorAll<HTMLElement>(selector)).filter((el) => {
      if (el.closest('[inert], [aria-hidden="true"]')) return false;
      const closedDetails = el.closest('details:not([open])');
      if (closedDetails && el.tagName.toUpperCase() !== 'SUMMARY') return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
    nodes[nodes.length - 1]?.focus();
  }, DIALOG_FOCUSABLE_SELECTOR);

  await page.keyboard.press('Tab');
  const wrappedForward = await dialog.evaluate((dlg, selector) => {
    const nodes = Array.from(dlg.querySelectorAll<HTMLElement>(selector)).filter((el) => {
      if (el.closest('[inert], [aria-hidden="true"]')) return false;
      const closedDetails = el.closest('details:not([open])');
      if (closedDetails && el.tagName.toUpperCase() !== 'SUMMARY') return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
    const first = nodes[0] ?? null;
    const active = document.activeElement;
    return {
      inside: dlg.contains(active),
      isFirst: first !== null && active === first,
    };
  }, DIALOG_FOCUSABLE_SELECTOR);
  expect(
    wrappedForward.inside,
    `Tab from last focusable escaped ${label} focus trap`,
  ).toBe(true);
  expect(
    wrappedForward.isFirst,
    `Tab from last focusable must wrap to first focusable inside ${label}`,
  ).toBe(true);
}

test.describe('Tier 1 — Upgrade Vague 1: QA Fixes, Sync P0 & UX Quick Wins (F01–F12)', () => {
  test('T1-UP-F01: Sync controleBlancResults via CAP4E1: & JSON with ID-dedup keeping highest updatedAt (DB_VERSION=1)', async ({
    page,
    browser,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.home);

    // F12 invariant: cap_college_db must stay at DB_VERSION = 1
    await expect
      .poll(async () => readIdbVersion(page), {
        timeout: 8_000,
        message: 'Expected cap_college_db to stay at DB_VERSION = 1',
      })
      .toBe(1);

    // Device A: complete a Contrôle blanc (p_int:dst3)
    const dstId = 'p_int:dst3';
    const cbView = await openUpgradeControleBlancById(page, dstId);
    const firstInputArea = cbView.getByTestId('card-input-area').first();
    await answerQuestionInContainer(firstInputArea, { optionIndex: 0 });
    await submitControleBlancViaCustomModal(page, { expectModal: true });

    const resultsA = await readIdbMetaKey<ControleBlancResultRecord[]>(
      page,
      'controleBlancResults',
    );
    expect(Array.isArray(resultsA)).toBe(true);
    expect(resultsA?.length ?? 0).toBeGreaterThanOrEqual(1);
    const savedA = resultsA!.find((r) => r.dstId === dstId);
    expect(savedA, `Expected saved result for ${dstId} in Device A IDB`).toBeDefined();

    // Generate CAP4E1: code on Device A & assert wire payload contains controleBlancResults
    await navigateByHash(page, ROUTES.settings);
    const { code } = await generateSyncCodeAndQr(page);
    const decoded = decodeCap4eSyncCode(code);
    expect(Array.isArray(decoded.controleBlancResults)).toBe(true);
    expect(
      decoded.controleBlancResults?.some((r) => r.id === savedA!.id),
      'Expected exported CAP4E1: payload to contain Device A controleBlancResults',
    ).toBe(true);

    // Export JSON backup and verify controleBlancResults is included
    const { parsed: exportedJson } = await exportJsonBackup(page);
    const exportedObj = exportedJson as { controleBlancResults?: ControleBlancResultRecord[] };
    expect(Array.isArray(exportedObj.controleBlancResults)).toBe(true);
    expect(
      exportedObj.controleBlancResults?.some((r) => r.id === savedA!.id),
      'Expected exported JSON backup to include controleBlancResults',
    ).toBe(true);

    // Device B: seed an OLDER copy of savedA.id + a distinct Device-B-only result, then merge CAP4E1:
    const deviceB = await createDeviceBContext(browser, page);
    try {
      await openFreshApp(deviceB.page, ROUTES.home);
      const staleDuplicate: ControleBlancResultRecord = {
        ...savedA!,
        score20: 1.5,
        earned: 1.5,
        updatedAt: Math.max(1, savedA!.updatedAt - 120_000),
      };
      const deviceBOnly: ControleBlancResultRecord = {
        id: 'cb_device_b_unique_01',
        dstId: 'm4_annales_ie:dst5',
        chapterId: 'm4_annales_ie',
        subjectId: 'maths',
        title: 'Contrôle court — Les deux murs',
        date: '2026-10-12',
        score20: 14.0,
        earned: 14,
        total: 20,
        updatedAt: savedA!.updatedAt - 60_000,
      };
      await seedIdbEntry(deviceB.page, 'meta', 'controleBlancResults', [
        staleDuplicate,
        deviceBOnly,
      ]);
      await deviceB.page.reload({ waitUntil: 'domcontentloaded' });
      await expect(deviceB.page.getByTestId('app-shell')).toBeVisible();

      // Apply Device A sync code on Device B
      await applySyncCode(deviceB.page, code);

      await expect
        .poll(async () => {
          const list = await readIdbMetaKey<ControleBlancResultRecord[]>(
            deviceB.page,
            'controleBlancResults',
          );
          const mergedShared = list?.find((r) => r.id === savedA!.id);
          const keptBOnly = list?.find((r) => r.id === deviceBOnly.id);
          return {
            countForSharedId: list?.filter((r) => r.id === savedA!.id).length ?? 0,
            sharedUpdatedAt: mergedShared?.updatedAt ?? 0,
            sharedScore20: mergedShared?.score20 ?? -1,
            hasBOnly: Boolean(keptBOnly),
          };
        })
        .toEqual({
          countForSharedId: 1,
          sharedUpdatedAt: savedA!.updatedAt,
          sharedScore20: savedA!.score20,
          hasBOnly: true,
        });

      // Verify JSON import also merges and keeps highest updatedAt for deviceBOnly
      const jsonUpgradePayload = {
        ...(exportedJson as Record<string, unknown>),
        controleBlancResults: [
          {
            ...deviceBOnly,
            score20: 18.5,
            earned: 18.5,
            updatedAt: savedA!.updatedAt + 300_000,
          },
        ],
      };
      await navigateByHash(deviceB.page, ROUTES.settings);
      await uploadJsonFile(
        deviceB.page.getByTestId('settings-import-json-input'),
        'upgrade-cb-merge.json',
        jsonUpgradePayload,
      );
      await expect(deviceB.page.getByTestId('settings-sync-status')).toContainText(
        /fusionn[ée]e|succ[èe]s/i,
      );

      await expect
        .poll(async () => {
          const list = await readIdbMetaKey<ControleBlancResultRecord[]>(
            deviceB.page,
            'controleBlancResults',
          );
          const upgraded = list?.find((r) => r.id === deviceBOnly.id);
          return upgraded?.score20;
        })
        .toBe(18.5);

      // Verify Device B catalog visibly displays history badge for the synced DST
      const cbViewB = await resetControleBlancFilters(deviceB.page);
      const syncedCardB = cbViewB.locator(
        `[data-testid="controle-blanc-card"][data-dst-id="${dstId}"]`,
      );
      await expect(syncedCardB).toBeVisible();
      await expect(
        syncedCardB.getByTestId('controle-blanc-history-badge'),
      ).toBeVisible();

      deviceB.networkGuard.assertZeroExternalRequests();
      deviceB.runtimeGuard.assertZeroRuntimeErrors();
    } finally {
      await deviceB.close();
    }

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-UP-F02: SessionPlayer wrong answer shows non-empty card-diagnostic without duplicate explanation paragraph', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.home);

    // Launch targeted practice on m_pyth so we quickly reach graded cards
    const detail = await openUpgradeExplorerChapter(page, 'maths', 'm_pyth');
    await detail.getByTestId('explorer-chapter-practice-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();

    let verifiedWrongDiagnostic = false;
    for (let step = 0; step < 14 && !verifiedWrongDiagnostic; step += 1) {
      if (
        await page
          .getByTestId('session-recap')
          .isVisible()
          .catch(() => false)
      ) {
        break;
      }

      const phase = await getCurrentCardPhase(page);
      if (phase === 'worked_example') {
        await page.getByTestId('card-next-btn').click();
        continue;
      }
      if (phase === 'paper_pencil' || phase === 'flashcard_recall') {
        await interactWithCurrentCard(page, {
          confidence: 'hesitant',
          paperChecks: [0, 1, 2],
          flashcardRating: 'good',
          skipGuidedToTest: false,
        });
        continue;
      }

      // Answer intentionally wrong
      const card = page.getByTestId('session-card');
      await answerQuestionInContainer(card.getByTestId('card-input-area'), {
        wrongAnswer: true,
        numValue: '999999',
        textValue: 'zzz_reponse_invalide_999',
      });
      if (phase === 'autonomy') {
        await card.getByTestId('confidence-hesitant').click();
      }
      await card.getByTestId('card-submit-btn').click();

      const feedback = page.getByTestId('card-feedback');
      await expect(feedback).toBeVisible();
      const feedbackText = await feedback.innerText();
      if (/pas tout [àa] fait/i.test(feedbackText)) {
        const diagnostic = feedback.getByTestId('card-diagnostic');
        await expect(
          diagnostic,
          'Expected [data-testid="card-diagnostic"] visible on wrong answer (F02)',
        ).toBeVisible();

        const { diagBody, siblingTexts } = await feedback.evaluate((fb) => {
          const diagEl = fb.querySelector('[data-testid="card-diagnostic"]');
          const diagFull = (diagEl?.textContent ?? '').replace(/\s+/g, ' ').trim();
          const body = diagFull.replace(/^Diagnostic cibl[ée]\s*/i, '').trim();

          const siblings: string[] = [];
          for (const child of Array.from(fb.children)) {
            if (child === diagEl || child.contains(diagEl as Node)) continue;
            if (child.getAttribute('data-testid') === 'card-expected-answer') continue;
            if (child.querySelector('[data-testid="card-next-btn"]')) continue;
            if (child.tagName.toUpperCase() === 'BUTTON') continue;
            const t = (child.textContent ?? '').replace(/\s+/g, ' ').trim();
            if (!t) continue;
            // Skip header status row ("✗ Pas tout à fait...")
            if (/pas tout [àa] fait/i.test(t)) continue;
            siblings.push(t);
          }
          return { diagBody: body, siblingTexts: siblings };
        });

        expect(
          diagBody.length,
          `Expected non-empty diagnostic body in card-diagnostic, got: "${diagBody}"`,
        ).toBeGreaterThanOrEqual(8);

        const normDiag = normalizePromptText(diagBody);
        for (const sib of siblingTexts) {
          const normSib = normalizePromptText(sib);
          expect(
            normSib === normDiag ||
              (normSib.length >= 20 && normDiag.includes(normSib)) ||
              (normDiag.length >= 20 && normSib.includes(normDiag)),
            `Detected duplicated explanation paragraph inside card-feedback: diagnostic="${diagBody}" vs sibling="${sib}"`,
          ).toBe(false);
        }

        if (phase === 'amorce' || phase === 'autonomy') {
          verifiedWrongDiagnostic = true;
          break;
        }
      }

      await page.getByTestId('card-next-btn').click();
    }

    expect(
      verifiedWrongDiagnostic,
      'Expected to trigger at least one wrong-answer card in amorce/autonomy phase to verify F02 deduplication',
    ).toBe(true);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-UP-F03: Explorer Maths m_5e Méthodes tab shows accurate inline examples for m_5e:m0..m3', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.explorer);
    const detail = await openUpgradeExplorerChapter(page, 'maths', 'm_5e');
    await clickExplorerTab(detail, EXPLORER_TAB_METHODS);

    const cards = detail.getByTestId('explorer-method-card');
    await expect(cards).toHaveCount(4);

    // m_5e:m0 — PGCD / fraction irréductible (NOT −4 + 9 / multiplication prioritaire)
    const m0Text = await cards.nth(0).innerText();
    expect(m0Text).not.toMatch(/[−-]4\s*\+\s*9|multiplication\s+prioritaire/i);
    expect(m0Text).toMatch(/pgcd|irr[ée]ductible|simplif|\d+\s*\/\s*\d+/i);

    // m_5e:m1 — Comparer des fractions (NOT 180° / triangle ABC)
    const m1Text = await cards.nth(1).innerText();
    expect(m1Text).not.toMatch(/180\s*°|triangle\s+abc/i);
    expect(m1Text).toMatch(/\d+\s*\/\s*\d+|d[ée]nominateur|fraction/i);

    // m_5e:m2 — Droites parallèles et angles (NOT symétrique A′(−2 ; −3))
    const m2Text = await cards.nth(2).innerText();
    expect(m2Text).not.toMatch(/A[′']\s*\(\s*[−-]2|sym[ée]trique/i);
    expect(m2Text).toMatch(/\/\/|parall[èe]le|alternes-internes|correspondants/i);

    // m_5e:m3 — Cercle / π (NOT triangle base 8 cm hauteur 5 cm)
    const m3Text = await cards.nth(3).innerText();
    expect(m3Text).not.toMatch(/base\s+8\s*cm|hauteur\s+5\s*cm/i);
    expect(m3Text).toMatch(/π|\bpi\b|rayon|diam[èe]tre|cercle|cylindre/i);

    // Also verify worked example preview for m_5e:m3 is visible and NOT an angles-in-triangle example
    const m3Toggle = cards.nth(3).getByTestId('explorer-method-example-toggle');
    await expect(
      m3Toggle,
      'Expected m_5e:m3 to expose worked-example toggle (workedExampleId: m_5e:ok5, F03)',
    ).toBeVisible();
    await m3Toggle.click();
    const preview = cards.nth(3).getByTestId('explorer-method-worked-example-preview');
    await expect(preview).toBeVisible();
    const previewText = await preview.innerText();
    expect(previewText).not.toMatch(/somme\s+des\s+angles.*180\s*°/i);
    expect(previewText).toMatch(/π|\bpi\b|rayon|diam[èe]tre|cercle|p[ée]rim[èe]tre|aire/i);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-UP-F04: LaboPythagore in m_pyth (a=4, b=3) has viewBox 0 0 320 215 and zero SVG text collisions', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.explorer);
    const detail = await openUpgradeExplorerChapter(page, 'maths', 'm_pyth');

    const lab = detail.locator(
      '[data-testid="interactive-lab"][data-lab-type="labo_pythagore"]',
    );
    await expect(lab).toBeVisible();

    const svg = lab.locator('svg[role="img"]');
    await expect(svg).toBeVisible();
    await expect(svg).toHaveAttribute('viewBox', '0 0 320 215');

    const report = await assertSvgTextsNonOverlappingAndInBounds(svg, {
      tolerancePx: 1,
      minTexts: 6,
    });

    const labels = report.texts.map((t) => t.text);
    expect(labels.some((l) => /53,1\s*°/.test(l))).toBe(true);
    expect(labels.some((l) => l === 'A')).toBe(true);
    expect(labels.some((l) => l === 'C')).toBe(true);
    expect(labels.some((l) => /AC\s*=\s*3\s*cm/i.test(l))).toBe(true);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-UP-F05: ParentView does NOT flag 1/1 notion as "Notion encore fragile" while still flagging 0/1 failures', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.home);

    const now = Date.now();
    // Seed a single 1/1 notion (masteryScore=18 < 60, 100% accuracy)
    await seedIdbEntry(page, 'notions', 'm.4.pyth_hyp', {
      notionId: 'm.4.pyth_hyp',
      chapterId: 'm_pyth',
      subjectId: 'maths',
      seen: true,
      attempts: 1,
      correct: 1,
      currentTier: 1,
      masteryScore: 18,
      updatedAt: now,
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await navigateByHash(page, ROUTES.parent);

    const helpPoints = page.getByTestId('parent-help-points');
    await expect(helpPoints).toBeVisible();
    const textWith1of1 = await helpPoints.innerText();
    expect(
      textWith1of1,
      `1/1 notion MUST NOT be flagged as "Notion encore fragile": ${textWith1of1}`,
    ).not.toMatch(/Notion encore fragile/i);
    expect(textWith1of1).not.toMatch(/1\s*\/\s*1\s*r[ée]ussite/i);

    // Now seed a genuine failing notion (0/1) alongside the 1/1 notion
    await seedIdbEntry(page, 'notions', 'm.4.pyth_side', {
      notionId: 'm.4.pyth_side',
      chapterId: 'm_pyth',
      subjectId: 'maths',
      seen: true,
      attempts: 1,
      correct: 0,
      currentTier: 1,
      masteryScore: 12,
      updatedAt: now + 1000,
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await navigateByHash(page, ROUTES.parent);

    await expect(helpPoints).toBeVisible();
    const textWith0of1 = await helpPoints.innerText();
    expect(
      textWith0of1,
      `Expected 0/1 failing notion to be flagged as "Notion encore fragile": ${textWith0of1}`,
    ).toMatch(/Notion encore fragile/i);
    expect(textWith0of1).toMatch(/0\s*\/\s*1/);
    expect(textWith0of1).not.toMatch(/1\s*\/\s*1/);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-UP-F06: Skip-to-direct-test replaces guided card with a distinct autonomy question without duplicating session cards', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.explorer);
    const detail = await openUpgradeExplorerChapter(page, 'maths', 'm_pyth');
    await detail.getByTestId('explorer-chapter-practice-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();

    // Advance until we see a guided card with card-skip-to-test-btn (usually card 1: amorce)
    const skipBtn = page.getByTestId('card-skip-to-test-btn');
    let foundSkipCard = false;
    for (let i = 0; i < 4; i += 1) {
      if (await skipBtn.isVisible().catch(() => false)) {
        foundSkipCard = true;
        break;
      }
      await interactWithCurrentCard(page, { skipGuidedToTest: false });
    }
    expect(foundSkipCard, 'Expected a guided card with card-skip-to-test-btn').toBe(true);

    const skippedPrompt = normalizePromptText(
      await page.getByTestId('card-question-prompt').innerText(),
    );
    await skipBtn.click();

    await expect(page.getByTestId('card-phase-badge')).toHaveAttribute(
      'data-phase',
      'autonomy',
    );
    const directPrompt = normalizePromptText(
      await page.getByTestId('card-question-prompt').innerText(),
    );
    expect(
      directPrompt,
      'Direct test question after skip must differ from skipped guided prompt (F06)',
    ).not.toBe(skippedPrompt);

    // Complete direct test card and check remaining autonomy cards in session for duplicates
    await answerCurrentSessionCard(page, { confidence: 'hesitant', advance: true });

    const siblingAutonomyPrompts: string[] = [];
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
      if (phase === 'autonomy') {
        const p = normalizePromptText(
          await page.getByTestId('card-question-prompt').innerText(),
        );
        siblingAutonomyPrompts.push(p);
      }
      await interactWithCurrentCard(page, {
        confidence: 'hesitant',
        skipGuidedToTest: false,
      });
    }

    expect(
      siblingAutonomyPrompts,
      'Direct test question must not duplicate another autonomy card in the same session (F06)',
    ).not.toContain(directPrompt);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-UP-F07: Enter key in SessionPlayer submits answered card and second Enter advances exactly one card', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.home);
    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();

    let testedEnterFlow = false;
    for (let step = 0; step < 6 && !testedEnterFlow; step += 1) {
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

      const progressIndicator = page.getByTestId('session-progress-indicator');
      const beforeNow = Number(await progressIndicator.getAttribute('aria-valuenow'));
      const maxCards = Number(await progressIndicator.getAttribute('aria-valuemax'));
      expect(
        beforeNow,
        `Expected card #${beforeNow} to precede final card #${maxCards} so Enter double-trigger guard is testable`,
      ).toBeLessThan(maxCards);

      await answerCurrentSessionCard(page, {
        viaEnterKey: true,
        confidence: 'hesitant',
        advance: true,
      });

      await expect(
        page.getByTestId('session-recap'),
        'Second Enter must advance by 1 card and must NOT jump straight to session-recap',
      ).toBeHidden();
      const afterNow = Number(await progressIndicator.getAttribute('aria-valuenow'));
      expect(
        afterNow,
        `Second Enter should advance by exactly 1 card (from ${beforeNow} to ${beforeNow + 1}, double-trigger guard)`,
      ).toBe(beforeNow + 1);
      testedEnterFlow = true;
    }

    expect(testedEnterFlow, 'Expected to test Enter submit+advance on a session card').toBe(true);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-UP-F08: ExamModal and BlockerDrawer close on Escape & backdrop click, trap focus, and restore trigger focus', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.home);
    const mobile = await isMobileViewport(page);

    // 1. ExamModal
    const examTrigger = page.getByTestId('home-exam-shortcut');
    await examTrigger.focus();
    await examTrigger.click();
    const examModal = page.getByTestId('exam-modal');
    const examDialog = page.locator('[role="dialog"][aria-labelledby="exam-modal-title"]');
    await expect(examModal).toBeVisible();

    // Focus trap BOTH-boundary wrap-around check inside ExamModal
    await assertDialogFocusTrapWrapAround(page, examDialog, 'ExamModal');

    // Escape closes modal and restores focus to trigger
    await page.keyboard.press('Escape');
    await expect(examModal).toBeHidden();
    const examFocusRestored = await examTrigger.evaluate(
      (btn) => document.activeElement === btn,
    );
    expect(examFocusRestored, 'Expected focus restored to home-exam-shortcut after Escape').toBe(
      true,
    );

    // Backdrop click closes ExamModal (both Desktop & Mobile have p-4 backdrop padding)
    await examTrigger.click();
    await expect(examModal).toBeVisible();
    await examDialog.click({ position: { x: 4, y: 4 } });
    await expect(examModal).toBeHidden();

    // 2. BlockerDrawer
    const blockerTrigger = page.getByTestId('home-blocker-shortcut');
    await blockerTrigger.focus();
    await blockerTrigger.click();
    const blockerDrawer = page.getByTestId('blocker-drawer');
    const blockerDialog = page.locator(
      '[role="dialog"][aria-labelledby="blocker-drawer-title"]',
    );
    await expect(blockerDrawer).toBeVisible();

    // Focus trap BOTH-boundary wrap-around check inside BlockerDrawer
    await assertDialogFocusTrapWrapAround(page, blockerDialog, 'BlockerDrawer');

    // Escape closes drawer and restores focus to trigger
    await page.keyboard.press('Escape');
    await expect(blockerDrawer).toBeHidden();
    const blockerFocusRestored = await blockerTrigger.evaluate(
      (btn) => document.activeElement === btn,
    );
    expect(
      blockerFocusRestored,
      'Expected focus restored to home-blocker-shortcut after Escape',
    ).toBe(true);

    // Backdrop click closes BlockerDrawer on Desktop (on 390px mobile drawer is full-width)
    if (!mobile) {
      await blockerTrigger.click();
      await expect(blockerDrawer).toBeVisible();
      await blockerDialog.click({ position: { x: 16, y: 120 } });
      await expect(blockerDrawer).toBeHidden();
    }

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-UP-F09: LanguageAteliersView strictly filters tabs per active language and hides FR Vocab dead-end sub-tabs', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.langues);

    // English: 5 tabs (verbs, grammar, vocab, audio, writing); conjugation hidden
    // Also prove non-vacuity of Vocab sub-tab role="tab" selectors in EN before testing FR
    const enLanguesView = await switchUpgradeLanguageAtelier(page, 'en', 'vocab');
    await expect(
      enLanguesView.getByRole('tab', { name: /vocabulaire\s+par\s+th[èe]me/i }),
      'Expected "Vocabulaire par thème" sub-tab (role="tab") visible for EN Vocab',
    ).toBeVisible();
    await expect(
      enLanguesView.getByRole('tab', { name: /faux-?amis/i }),
      'Expected "Faux-amis" sub-tab (role="tab") visible for EN Vocab',
    ).toBeVisible();

    // Spanish: 5 tabs (grammar, conjugation, vocab, audio, writing); verbs hidden
    await selectLanguageInAteliers(page, 'es');
    await assertVisibleLanguageTabs(page, 'es');

    // French: 4 tabs (grammar, conjugation, vocab, writing); verbs & audio hidden
    const languesView = await switchUpgradeLanguageAtelier(page, 'fr', 'vocab');

    // FR Vocab must hide dead-end sub-tabs ("Vocabulaire par thème", "Mes listes perso", "Faux-amis")
    await expect(
      languesView.getByRole('tab', { name: /vocabulaire\s+par\s+th[èe]me/i }),
    ).toBeHidden();
    await expect(
      languesView.getByRole('tab', { name: /mes\s+listes\s+perso/i }),
    ).toBeHidden();
    await expect(
      languesView.getByRole('tab', { name: /faux-?amis/i }),
    ).toBeHidden();

    // Panel still renders real French vocabulary content (not a dead-end empty warning)
    const panelText = await languesView.locator('section[role="tabpanel"]').innerText();
    expect(panelText.trim().length).toBeGreaterThan(40);
    expect(panelText).not.toMatch(/disponible uniquement pour l['’]anglais/i);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-UP-F10: ExplorerView hides browse chrome when chapter is open, separates header CTA, matches glossary counter & keeps mobile tabs compact', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.explorer);

    // Browse chrome visible initially
    await assertExplorerBrowseChromeHidden(page, false);

    // Open a rich chapter with glossary + flashcards (h_rev has timeline + glossary + flashcards)
    const detail = await openUpgradeExplorerChapter(page, 'hg', 'h_rev');

    // Browse chrome MUST be hidden while chapter is open
    await assertExplorerBrowseChromeHidden(page, true);

    // Header practice CTA uses dedicated testid (not duplicating per-method buttons)
    const headerPracticeBtn = detail.getByTestId('explorer-chapter-practice-btn');
    await expect(headerPracticeBtn).toHaveCount(1);
    await expect(headerPracticeBtn).toBeVisible();

    // Per-method buttons strictly inside method cards (no header duplicate)
    await clickExplorerTab(detail, EXPLORER_TAB_METHODS);
    const methodCards = detail.getByTestId('explorer-method-card');
    const methodCount = await methodCards.count();
    expect(methodCount).toBeGreaterThan(0);
    const allMethodPracticeBtns = detail.getByTestId('explorer-method-practice-btn');
    const insideCardPracticeBtns = detail.locator(
      '[data-testid="explorer-method-card"] [data-testid="explorer-method-practice-btn"]',
    );
    expect(await insideCardPracticeBtns.count()).toBe(methodCount);
    await expect(allMethodPracticeBtns).toHaveCount(methodCount);

    // Header pill counter matches Glossaire & Repères tab badge count
    const { headerCount, tabCount } = await readExplorerGlossaryHeaderAndTabCounts(page);
    expect(
      headerCount,
      `Expected header glossary/repères counter (${headerCount}) to match tab badge count (${tabCount})`,
    ).toBe(tabCount);

    // Check all 4 tab labels match regex contracts and stay unclipped within viewport
    const tabExpectations = [
      { testId: 'explorer-tab-methods', regex: EXPLORER_TAB_METHODS },
      { testId: 'explorer-tab-cours', regex: EXPLORER_TAB_COURS },
      { testId: 'explorer-tab-examples', regex: EXPLORER_TAB_EXAMPLES },
      { testId: 'explorer-tab-glossary', regex: EXPLORER_TAB_GLOSSARY },
    ] as const;

    const mobile = await isMobileViewport(page);
    for (const item of tabExpectations) {
      const tabBtn = detail.getByTestId(item.testId);
      await expect(tabBtn).toBeVisible();
      await expect(tabBtn).toHaveText(item.regex);
      if (mobile) {
        const box = await tabBtn.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.height).toBeLessThanOrEqual(64);
      }
    }

    await assertNoHorizontalOverflow(page);

    // Closing chapter restores browse chrome
    await detail.getByTestId('explorer-back-btn').click();
    await expect(detail).toBeHidden();
    await assertExplorerBrowseChromeHidden(page, false);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-UP-F11: ProgressView empty state has direct ExamModal add-exam CTA and clean mobile topbar/HomeView CTA layout', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.progress);

    const addExamBtn = page.getByTestId('progress-add-exam-btn');
    await expect(
      addExamBtn,
      'Expected [data-testid="progress-add-exam-btn"] in ProgressView empty state (F11)',
    ).toBeVisible();
    await addExamBtn.click();

    await expect(page.getByTestId('exam-modal')).toBeVisible();
    const examTitle = 'Contrôle Pythagore F11';
    await scheduleExam(page, {
      subject: 'maths',
      chapterId: 'm_pyth',
      dateIso: futureDateIso(6),
      title: examTitle,
    });

    const readiness = page.getByTestId('progress-exam-readiness');
    await expect(readiness).toContainText(examTitle);
    await assertNoHorizontalOverflow(page);

    // Check HomeView CTA & topbar clean layout (especially at 390px mobile)
    await navigateByHash(page, ROUTES.home);
    const launchBtn = page.getByTestId('home-launch-btn');
    await expect(launchBtn).toBeVisible();
    const vp = page.viewportSize();
    expect(vp).not.toBeNull();
    const launchBox = await launchBtn.boundingBox();
    expect(launchBox).not.toBeNull();
    expect(launchBox!.x + launchBox!.width).toBeLessThanOrEqual(vp!.width + 1);
    expect(launchBox!.height).toBeLessThanOrEqual(84);

    const header = page.locator('header').first();
    await expect(header).toBeVisible();
    const hBox = await header.boundingBox();
    expect(hBox).not.toBeNull();
    expect(hBox!.width).toBeLessThanOrEqual(vp!.width + 1);

    await assertNoHorizontalOverflow(page);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });
});
