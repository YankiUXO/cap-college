import { expect } from '@playwright/test';
import type { Locator } from '@playwright/test';
import {
  ROUTES,
  assertNoHorizontalOverflow,
  isDarkModeActive,
  navigateByHash,
  setNotebookToggle,
  setTheme,
} from './helpers/app';
import type { SubjectId } from './helpers/app';
import {
  EXPLORER_TAB_COURS,
  EXPLORER_TAB_EXAMPLES,
  EXPLORER_TAB_GLOSSARY,
  EXPLORER_TAB_METHODS,
  assertZeroForbiddenLocalLeaks,
  clickControleBlancSubjectFilter,
  clickExplorerTab,
  extractClozeExpectedWords,
  extractReadinessPercent,
  getHomeShortcut,
  openControleBlancById,
  openExplorerChapter,
  openFreshApp,
  parseScore20,
  readClozeGradedFeedbackText,
  readExplorerMethodsBodyText,
  submitControleBlancHandlingConfirm,
  test,
  waitNextAnimationFrame,
} from './helpers/overhaul-helpers';
import {
  completePaperPencilCard,
  getCurrentCardPhase,
  interactWithCurrentCard,
} from './helpers/session-driver';
import { scheduleExam } from './helpers/sync-parent';
import { futureDateIso } from './fixtures/test-data';

async function moveRangeSlider(slider: Locator, targetValue: string): Promise<void> {
  await slider.evaluate((el, val) => {
    const input = el as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value',
    )?.set;
    if (setter) {
      setter.call(input, val);
    } else {
      input.value = val;
    }
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, targetValue);
}

async function readWorkedExampleHeadings(detail: Locator): Promise<string[]> {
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
  );
}

test.describe('Tier 1 — Wave 3 & Wave 4 Overhaul (F19–F31)', () => {
  test('T1-OV-F19-F20: Exploratory 4-tab ExplorerView exposes lessons, rules, all workedExamples, glossary, timeline, and dark-mode semantic CSS', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.explorer);

    const pythDetail = await openExplorerChapter(page, 'maths', 'm_pyth');

    // Preserved Hard Invariant #5: CTA, synth SVG, and lab container immediately visible on open
    await expect(
      pythDetail.getByTestId('explorer-chapter-practice-btn'),
    ).toBeVisible();
    await expect(
      pythDetail.getByTestId('explorer-method-practice-btn').first(),
    ).toBeVisible();
    const synthFig = pythDetail.getByTestId('card-svg-figure').first();
    await expect(synthFig).toBeVisible();
    const figBox = await synthFig.boundingBox();
    expect(figBox && figBox.width >= 40 && figBox.height >= 40).toBe(true);
    await expect(pythDetail.getByTestId('explorer-lab-container')).toBeVisible();

    // Tab 1: Comprendre / Cours (lesson accordions + synth.rules)
    await clickExplorerTab(pythDetail, EXPLORER_TAB_COURS);
    const lessonAccordions = pythDetail.locator('details, button[aria-expanded]');
    expect(
      await lessonAccordions.count(),
      'Expected collapsible lesson accordions in Comprendre/Cours tab of m_pyth',
    ).toBeGreaterThanOrEqual(4);

    // Open first accordion ONLY if collapsed and verify lesson-exclusive content renders
    const firstAccordion = lessonAccordions.first();
    const tag = await firstAccordion.evaluate((el) => el.tagName.toLowerCase());
    if (tag === 'details') {
      const isOpen = await firstAccordion.evaluate(
        (el) => (el as HTMLDetailsElement).open,
      );
      if (!isOpen) {
        const summary = firstAccordion.locator('summary').first();
        if (await summary.isVisible().catch(() => false)) {
          await summary.click();
        }
      }
    } else {
      const expanded = await firstAccordion.getAttribute('aria-expanded');
      if (expanded === 'false') {
        await firstAccordion.click();
      }
    }
    await expect(pythDetail).toContainText(
      /carr[ée]s?\s+parfaits?|contrapos[ée]e|r[ée]daction\s+officielle|encadrement|somme\s+des\s+carr[ée]s/i,
    );

    // Tab 2: Méthodes
    await clickExplorerTab(pythDetail, EXPLORER_TAB_METHODS);
    await expect(
      pythDetail.getByTestId('explorer-chapter-practice-btn'),
    ).toHaveCount(1);
    expect(
      await pythDetail.getByTestId('explorer-method-practice-btn').count(),
    ).toBeGreaterThanOrEqual(4);

    // Tab 3: Exemples — ALL 7 workedExamples of m_pyth (NOT truncated to 3!)
    await clickExplorerTab(pythDetail, EXPLORER_TAB_EXAMPLES);
    const exText = await pythDetail.innerText();
    const exHeadings = await readWorkedExampleHeadings(pythDetail);
    expect(
      exHeadings.length,
      'Expected all 7 workedExamples of m_pyth (no .slice(0, 3) truncation)',
    ).toBeGreaterThanOrEqual(7);
    expect(exText.length).toBeGreaterThan(400);

    // Tab 4: Glossaire & Repères — glossary-exclusive terms (absent from <h2> title and LaboPythagore)
    await clickExplorerTab(pythDetail, EXPLORER_TAB_GLOSSARY);
    await expect(pythDetail).toContainText(/triplet\s+pythagoricien/i);
    await expect(pythDetail).toContainText(
      /contrapos[ée]e|carr[ée]\s+parfait|valeur\s+exacte/i,
    );

    // Verify hg/h_rev exposes lessons + 13-event timeline
    const revDetail = await openExplorerChapter(page, 'hg', 'h_rev');
    await clickExplorerTab(revDetail, EXPLORER_TAB_GLOSSARY);
    await expect(revDetail).toContainText(/1789/);
    await expect(revDetail).toContainText(/1815|1799|1792/);

    // F19: Dark-mode semantic lesson CSS with zero horizontal overflow
    await navigateByHash(page, ROUTES.settings);
    await setTheme(page, 'dark');
    expect(await isDarkModeActive(page)).toBe(true);

    const pythDark = await openExplorerChapter(page, 'maths', 'm_pyth');
    await clickExplorerTab(pythDark, EXPLORER_TAB_COURS);
    await waitNextAnimationFrame(page);
    await assertNoHorizontalOverflow(page);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-OV-F21: Editorial pass expands opaque abbreviations and adds concrete inline examples across all 8 subjects', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    test.slow();
    await openFreshApp(page, ROUTES.explorer);

    const checks: ReadonlyArray<{
      subjectId: SubjectId;
      chapterId: string;
      expectedExpansions: readonly RegExp[];
    }> = [
      {
        subjectId: 'en',
        chapterId: 'a_past',
        expectedExpansions: [/base\s+verbale/i],
      },
      {
        subjectId: 'en',
        chapterId: 'a_pres',
        expectedExpansions: [/consonne[\s–—,-]+voyelle[\s–—,-]+consonne/i],
      },
      {
        subjectId: 'en',
        chapterId: 'a_perf',
        expectedExpansions: [/participe\s+pass[ée]/i],
      },
      {
        subjectId: 'tech',
        chapterId: 't_5e',
        expectedExpansions: [
          /cahier\s+des\s+charges/i,
          /conception\s+assist[ée]e\s+par\s+ordinateur/i,
          /analyse\s+d[eu]\s+cycle\s+de\s+vie/i,
        ],
      },
      {
        subjectId: 'hg',
        chapterId: 'g_urb',
        expectedExpansions: [
          /firmes?\s+transnationales?/i,
          /central\s+business\s+district|centre\s+d['’]affaires/i,
        ],
      },
      {
        subjectId: 'svt',
        chapterId: 's_rep',
        expectedExpansions: [
          /hormone/i,
          /infections?\s+sexuellement\s+transmissibles?/i,
        ],
      },
      {
        subjectId: 'svt',
        chapterId: 's4_risques',
        expectedExpansions: [/plans?\s+de\s+pr[ée]vention\s+des\s+risques/i],
      },
      {
        subjectId: 'phys',
        chapterId: 'p_tens',
        expectedExpansions: [/diodes?\s+[ée]lectro-?luminescentes?/i],
      },
      {
        subjectId: 'maths',
        chapterId: 'm4_grandeurs',
        expectedExpansions: [/coefficients?\s+multiplicateurs?/i],
      },
      {
        subjectId: 'fr',
        chapterId: 'f_gram',
        expectedExpansions: [
          /groupes?\s+nomin(?:al|aux)/i,
          /compl[ée]ments?\s+d['’]objet\s+direct/i,
        ],
      },
      {
        subjectId: 'es',
        chapterId: 'e_ser',
        expectedExpansions: [],
      },
    ];

    for (const check of checks) {
      const detail = await openExplorerChapter(
        page,
        check.subjectId,
        check.chapterId,
      );
      await clickExplorerTab(detail, EXPLORER_TAB_METHODS);
      const methodsText = await readExplorerMethodsBodyText(detail);
      for (const regex of check.expectedExpansions) {
        expect(
          methodsText,
          `Expected expanded acronym matching ${regex} in ${check.subjectId}/${check.chapterId} methods`,
        ).toMatch(regex);
      }
      expect(
        methodsText,
        `Expected concrete inline example in ${check.subjectId}/${check.chapterId} methods`,
      ).toMatch(/exemple|\bex\s*[.:]/i);
    }

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-OV-F22: WorkedExamples headings are deduplicated and gap chapters have worked examples and practice questions', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.explorer);

    // 1. m_pyth has 7 workedExamples with 7 distinct headings (0 duplicates)
    const pythDetail = await openExplorerChapter(page, 'maths', 'm_pyth');
    await clickExplorerTab(pythDetail, EXPLORER_TAB_EXAMPLES);

    const cleanedHeadings = await readWorkedExampleHeadings(pythDetail);
    expect(cleanedHeadings.length).toBeGreaterThanOrEqual(7);
    const uniqueHeadings = new Set(cleanedHeadings.map((h) => h.toLowerCase()));
    expect(
      uniqueHeadings.size,
      `Duplicate workedExample headings found in m_pyth: [${cleanedHeadings.join(' | ')}]`,
    ).toBe(cleanedHeadings.length);

    // 2. Gap-filled workedExamples in f_paragraphe_argumente_202611 and a_kill_rumours_202611
    for (const [sub, chId] of [
      ['fr', 'f_paragraphe_argumente_202611'],
      ['en', 'a_kill_rumours_202611'],
    ] as const) {
      const detail = await openExplorerChapter(page, sub, chId);
      await clickExplorerTab(detail, EXPLORER_TAB_EXAMPLES);
      const tabText = await detail.innerText();
      expect(
        tabText,
        `Expected >= 1 worked example in ${sub}/${chId}`,
      ).not.toMatch(/aucun\s+exemple/i);
      const gapHeadings = await readWorkedExampleHeadings(detail);
      expect(
        gapHeadings.length,
        `Expected >= 1 rendered workedExample heading in ${sub}/${chId}, found: [${gapHeadings.join(' | ')}]`,
      ).toBeGreaterThanOrEqual(1);
    }

    // 3. Gap-filled static questions in m4_annales_dst and m4_annales_ie launch practice cleanly
    for (const annalesId of ['m4_annales_dst', 'm4_annales_ie'] as const) {
      const detail = await openExplorerChapter(page, 'maths', annalesId);
      await detail.getByTestId('explorer-chapter-practice-btn').click();
      await expect(page.getByTestId('session-player')).toBeVisible();
      await expect(page.getByTestId('session-card')).toBeVisible();
    }

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-OV-F23: Zero local 4e2, IE n°, DST n°, Cours Stan, or handout references across Explorer and ControleBlanc', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    test.slow();
    await openFreshApp(page, ROUTES.explorer);

    const previouslyLeakingChapters: ReadonlyArray<{
      subjectId: SubjectId;
      chapterId: string;
    }> = [
      { subjectId: 'maths', chapterId: 'm4_annales_dst' },
      { subjectId: 'maths', chapterId: 'm4_annales_ie' },
      { subjectId: 'maths', chapterId: 'm_pyth' },
      { subjectId: 'maths', chapterId: 'm4_cosinus' },
      { subjectId: 'maths', chapterId: 'm4_grandeurs' },
      { subjectId: 'phys', chapterId: 'p_int' },
      { subjectId: 'en', chapterId: 'a_kill_rumours_202611' },
    ];

    // Check subject list & descriptions in Explorer first
    for (const sub of ['maths', 'phys', 'en'] as const) {
      await page.getByTestId(`explorer-subject-${sub}`).click();
      const catalogText = await page.getByTestId('explorer-view').innerText();
      assertZeroForbiddenLocalLeaks(
        catalogText,
        `Explorer subject catalog (${sub})`,
      );
    }

    // Check each previously leaking chapter's detail + methods + examples
    for (const target of previouslyLeakingChapters) {
      const detail = await openExplorerChapter(
        page,
        target.subjectId,
        target.chapterId,
      );
      assertZeroForbiddenLocalLeaks(
        await detail.innerText(),
        `Explorer ${target.subjectId}/${target.chapterId} initial view`,
      );
      await clickExplorerTab(detail, EXPLORER_TAB_METHODS);
      assertZeroForbiddenLocalLeaks(
        await detail.innerText(),
        `Explorer ${target.subjectId}/${target.chapterId} Méthodes`,
      );
      await clickExplorerTab(detail, EXPLORER_TAB_EXAMPLES);
      assertZeroForbiddenLocalLeaks(
        await detail.innerText(),
        `Explorer ${target.subjectId}/${target.chapterId} Exemples`,
      );
    }

    // Check full ControleBlanc catalog
    await navigateByHash(page, ROUTES.controleBlanc);
    const cbCatalogText = await page
      .getByTestId('controle-blanc-view')
      .innerText();
    assertZeroForbiddenLocalLeaks(cbCatalogText, 'ControleBlanc catalog');

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-OV-F24: Interactive SVG Labs render dynamic SVGs, French commas, circuit controls, SVT hotspots, and world map markers', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.explorer);

    // 1. LaboPythagore (maths/m_pyth): dynamic SVG + slider + French commas
    await openExplorerChapter(page, 'maths', 'm_pyth');
    const pythLab = page.locator(
      '[data-testid="interactive-lab"][data-lab-type="labo_pythagore"]',
    );
    await expect(pythLab).toBeVisible();
    await expect(pythLab.locator('svg').first()).toBeVisible();
    const pythBefore = await pythLab.innerText();
    expect(pythBefore).not.toMatch(/\b\d+\.\d{2}\b/);
    const pythSlider = pythLab.locator('input[type="range"]').first();
    await expect(pythSlider).toBeVisible();
    await moveRangeSlider(pythSlider, '8');
    await expect
      .poll(async () => pythLab.innerText())
      .not.toBe(pythBefore);
    expect(await pythLab.innerText()).not.toMatch(/\b\d+\.\d{2}\b/);

    // 2. LaboCircuit (phys/p_int): dynamic SVG + voltage slider + série/dérivation & switch/fault controls
    await openExplorerChapter(page, 'phys', 'p_int');
    const circuitLab = page.locator(
      '[data-testid="interactive-lab"][data-lab-type="labo"]',
    );
    await expect(circuitLab).toBeVisible();
    await expect(circuitLab.locator('svg').first()).toBeVisible();
    expect(
      await circuitLab.locator('input[type="range"]').count(),
    ).toBeGreaterThanOrEqual(1);
    const circuitButtons = circuitLab.getByRole('button');
    expect(await circuitButtons.count()).toBeGreaterThanOrEqual(2);
    const circuitBefore = await circuitLab.innerText();
    const specificToggle = circuitLab
      .getByRole('button', {
        name: /d[ée]rivation|interrupteur|ouvert|griller|panne/i,
      })
      .first();
    const inactiveToggle = circuitLab
      .locator('button[aria-pressed="false"]')
      .first();
    const targetCircuitBtn = (await specificToggle.isVisible().catch(() => false))
      ? specificToggle
      : (await inactiveToggle.isVisible().catch(() => false))
        ? inactiveToggle
        : circuitButtons.nth(1);
    await targetCircuitBtn.click();
    await expect
      .poll(async () => circuitLab.innerText())
      .not.toBe(circuitBefore);

    // 3. LaboOhm (phys/p_tens): dynamic SVG + French commas
    await openExplorerChapter(page, 'phys', 'p_tens');
    const ohmLab = page.locator(
      '[data-testid="interactive-lab"][data-lab-type="labo_ohm"]',
    );
    await expect(ohmLab).toBeVisible();
    await expect(ohmLab.locator('svg').first()).toBeVisible();
    expect(await ohmLab.innerText()).not.toMatch(/\b\d+\.\d{2}\b/);

    // 4. LaboSchemaSvt (svt/s_geo tectonique & svt/s_nerf arc_reflexe): dedicated SVG + interactive hotspots (Auditor Violation #2 fix)
    for (const svtChapter of ['s_geo', 's_nerf'] as const) {
      await openExplorerChapter(page, 'svt', svtChapter);
      const svtLab = page.locator(
        '[data-testid="interactive-lab"][data-lab-type="labo_schema_svt"]',
      );
      await expect(svtLab).toBeVisible();
      await expect(svtLab.locator('svg').first()).toBeVisible();
      const clickableHotspots = svtLab.locator(
        'button, [role="button"], svg g[tabindex]',
      );
      expect(
        await clickableHotspots.count(),
        `Expected >= 2 interactive hotspots in LaboSchemaSvt (svt/${svtChapter})`,
      ).toBeGreaterThanOrEqual(2);

      const beforeSvt = await svtLab.innerText();
      await clickableHotspots.nth(0).click();
      await waitNextAnimationFrame(page);
      if ((await svtLab.innerText()) === beforeSvt) {
        // Hotspot 0 may be pre-selected by default; clicking hotspot 1 must update displayed zone info
        await clickableHotspots.nth(1).click();
      }
      await expect
        .poll(async () => svtLab.innerText(), {
          message: `Expected clicking SVT hotspot in svt/${svtChapter} to change displayed zone info`,
        })
        .not.toBe(beforeSvt);
    }

    // 5. LaboCarteReperes (hg/g_mer monde): dedicated SVG world map + interactive markers
    await openExplorerChapter(page, 'hg', 'g_mer');
    const mapLab = page.locator(
      '[data-testid="interactive-lab"][data-lab-type="labo_carte_reperes"]',
    );
    await expect(mapLab).toBeVisible();
    await expect(mapLab.locator('svg').first()).toBeVisible();
    const mapMarkers = mapLab.locator(
      'button, [role="button"], svg g[tabindex]',
    );
    expect(
      await mapMarkers.count(),
      'Expected interactive world-map markers in LaboCarteReperes (monde)',
    ).toBeGreaterThanOrEqual(4);
    const beforeMap = await mapLab.innerText();
    await mapMarkers.nth(0).click();
    await waitNextAnimationFrame(page);
    if ((await mapLab.innerText()) === beforeMap) {
      await mapMarkers.nth(1).click();
    }
    await expect
      .poll(async () => mapLab.innerText(), {
        message:
          'Expected clicking a world-map marker in LaboCarteReperes to update displayed info',
      })
      .not.toBe(beforeMap);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-OV-F25: Multi-item Labs, chemistry equation balancer (no pH slider), word-consuming builder, topic banks, and full-set LaboFrise', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.explorer);

    // 1. LaboChimie (phys/p_mat, tab:"eq"): interactive equation balancer, ZERO pH slider
    await openExplorerChapter(page, 'phys', 'p_mat');
    const chimieLab = page.locator(
      '[data-testid="interactive-lab"][data-lab-type="labo_chimie"]',
    );
    await expect(chimieLab).toBeVisible();
    const chimieText = await chimieLab.innerText();
    expect(
      chimieText,
      'LaboChimie in tab:"eq" (4e equations) must NOT render the 3e pH slider',
    ).not.toMatch(/\bpH\b/);
    expect(chimieText).toMatch(/CH|O2|CO2|H2O|équilibr|réactif|produit/i);

    // 2. LaboSyntaxe (fr/f_gram) & LaboReecriture (fr/f_conj): multi-item 1/2 -> 2/2 + mandatory hint (Auditor Violation #4 fix)
    await openExplorerChapter(page, 'fr', 'f_gram');
    const syntaxeLab = page.locator(
      '[data-testid="interactive-lab"][data-lab-type="labo_syntaxe"]',
    );
    await expect(syntaxeLab).toBeVisible();
    await expect(syntaxeLab).toContainText(/1\s*\/\s*2/);
    const nextSyntaxeBtn = syntaxeLab
      .getByRole('button', { name: /suivant|→|2/i })
      .first();
    await expect(nextSyntaxeBtn).toBeVisible();
    await nextSyntaxeBtn.click();
    await expect(syntaxeLab).toContainText(/2\s*\/\s*2/);

    await openExplorerChapter(page, 'fr', 'f_conj');
    const reecLab = page.locator(
      '[data-testid="interactive-lab"][data-lab-type="labo_reecriture"]',
    );
    await expect(reecLab).toBeVisible();
    await expect(reecLab).toContainText(/1\s*\/\s*2/);
    const hintBtn = reecLab
      .locator('button, summary')
      .filter({ hasText: /indice|aide/i })
      .first();
    await expect(
      hintBtn,
      'Expected clickable Indice/Aide control in LaboReecriture (F25)',
    ).toBeVisible();
    const beforeHint = await reecLab.innerText();
    await hintBtn.click();
    await expect
      .poll(async () => (await reecLab.innerText()).length, {
        message:
          'Expected clicking LaboReecriture hint control to reveal hint text',
      })
      .toBeGreaterThan(beforeHint.length);
    const nextReecBtn = reecLab
      .getByRole('button', { name: /suivant|→/i })
      .first();
    await expect(nextReecBtn).toBeVisible();
    await nextReecBtn.click();
    await expect(reecLab).toContainText(/2\s*\/\s*2/);

    // 3. LaboLangBuilder (en/a_past): multi-item 1/3 -> 2/3, clicking word chip genuinely consumes it from pool
    await openExplorerChapter(page, 'en', 'a_past');
    const builderLab = page.locator(
      '[data-testid="interactive-lab"][data-lab-type="labo_lang_builder"]',
    );
    await expect(builderLab).toBeVisible();
    await expect(builderLab).toContainText(/1\s*\/\s*3/);

    const builderControlRegex =
      /v[ée]rifier|valider|corriger|effacer|r[ée]initialiser|recommencer|suivant|pr[ée]c[ée]dent|indice|aide|[ée]couter|🔊|→|←/i;
    const wordChips = builderLab.locator('button:not([disabled])').filter({
      hasNotText: builderControlRegex,
    });
    const initialChips = (await wordChips.allInnerTexts())
      .map((t) => t.trim())
      .filter(Boolean);
    expect(initialChips.length).toBeGreaterThanOrEqual(4);

    const firstWord = initialChips[0]!;
    const cleanWord = firstWord
      .replace(/^[+]\s*/, '')
      .replace(/\s*[✕×]$/, '')
      .trim();
    const escapedFirstWord = firstWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    const beforeSameWordPoolCount = await builderLab
      .locator('button:not([disabled])')
      .filter({ hasNotText: builderControlRegex })
      .filter({ hasText: new RegExp(`^${escapedFirstWord}$`) })
      .count();
    const beforeDisabledCount = await builderLab
      .locator('button[disabled]')
      .count();
    const beforeRemoveCount = await builderLab
      .locator('button', { hasText: /✕|×/ })
      .count();

    await wordChips.first().click();

    const afterText = await builderLab.innerText();
    expect(afterText).toContain(cleanWord);
    const remainingActiveSameWord = await builderLab
      .locator('button:not([disabled])')
      .filter({ hasNotText: builderControlRegex })
      .filter({ hasText: new RegExp(`^${escapedFirstWord}$`) })
      .count();
    const afterDisabledCount = await builderLab
      .locator('button[disabled]')
      .count();
    const afterRemoveCount = await builderLab
      .locator('button', { hasText: /✕|×/ })
      .count();
    expect(
      remainingActiveSameWord < beforeSameWordPoolCount ||
        afterDisabledCount > beforeDisabledCount ||
        afterRemoveCount > beforeRemoveCount,
      `Expected LaboLangBuilder to genuinely consume/disable/move clicked token "${firstWord}"`,
    ).toBe(true);

    // Advance to item 2/3
    const nextBuilderBtn = builderLab
      .getByRole('button', { name: /suivant|→/i })
      .first();
    await expect(nextBuilderBtn).toBeVisible();
    await nextBuilderBtn.click();
    await expect(builderLab).toContainText(/2\s*\/\s*3/);

    // 4. LaboLangChoice: EN for_since vs ES por_para distinct banks
    await openExplorerChapter(page, 'en', 'a_perf');
    const enChoiceLab = page.locator(
      '[data-testid="interactive-lab"][data-lab-type="labo_lang_choice"]',
    );
    await expect(enChoiceLab).toBeVisible();
    await expect(enChoiceLab).toContainText(/\bfor\b/i);
    await expect(enChoiceLab).toContainText(/\bsince\b/i);

    await openExplorerChapter(page, 'es', 'e4_imp_por');
    const esChoiceLab = page.locator(
      '[data-testid="interactive-lab"][data-lab-type="labo_lang_choice"]',
    );
    await expect(esChoiceLab).toBeVisible();
    await expect(esChoiceLab).toContainText(/\bpor\b/i);
    await expect(esChoiceLab).toContainText(/\bpara\b/i);
    expect(await esChoiceLab.innerText()).not.toMatch(/\bsince\b/i);

    // 5. LaboFrise (hg/h_rev): reveal dates if masked, then assert > 6 unique years AND > 6 events
    await openExplorerChapter(page, 'hg', 'h_rev');
    const friseLab = page.locator(
      '[data-testid="interactive-lab"][data-lab-type="labo_frise"]',
    );
    await expect(friseLab).toBeVisible();

    const revealDatesBtn = friseLab
      .getByRole('button', {
        name: /r[ée]v[ée]ler|afficher\s+les\s+dates|tout\s+voir/i,
      })
      .first();
    if (await revealDatesBtn.isVisible().catch(() => false)) {
      await revealDatesBtn.click();
    }

    const friseText = await friseLab.innerText();
    const yearMatches = friseText.match(/\b17\d\d\b|\b18\d\d\b/g) ?? [];
    const uniqueYears = new Set(yearMatches);
    expect(
      uniqueYears.size,
      `Expected LaboFrise on h_rev to expose > 6 unique years after revealing dates, found: [${Array.from(uniqueYears).join(', ')}]`,
    ).toBeGreaterThan(6);

    const knownHRevEvents = [
      /États généraux/i,
      /Jeu de paume/i,
      /Bastille/i,
      /privil[èe]ges/i,
      /DDHC/i,
      /Monarchie constitutionnelle/i,
      /Proclamation de la R[ée]publique/i,
      /Louis XVI/i,
      /Robespierre/i,
      /Bonaparte/i,
      /Napol[ée]on/i,
      /Austerlitz/i,
      /Waterloo/i,
    ];
    const renderedEventCount = knownHRevEvents.filter((rx) =>
      rx.test(friseText),
    ).length;
    expect(
      renderedEventCount,
      `Expected > 6 timeline events rendered in LaboFrise (h_rev), found ${renderedEventCount}`,
    ).toBeGreaterThan(6);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-OV-F26: Exam Readiness % is strictly unified across HomeView, ProgressView, and ParentView', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.home);

    await scheduleExam(page, {
      subject: 'maths',
      chapterId: 'm_pyth',
      dateIso: futureDateIso(7),
      title: 'Contrôle Pythagore Unifié',
    });

    // Complete 4 cards of targeted practice on m_pyth to generate real non-trivial mastery state
    const detail = await openExplorerChapter(page, 'maths', 'm_pyth');
    await detail.getByTestId('explorer-chapter-practice-btn').click();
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

    // 1. Read readiness % on HomeView
    await navigateByHash(page, ROUTES.home);
    const homePct = await extractReadinessPercent(
      page.getByTestId('home-upcoming-exams'),
    );

    // 2. Read readiness % on ProgressView
    await navigateByHash(page, ROUTES.progress);
    const progressPct = await extractReadinessPercent(
      page.getByTestId('progress-exam-readiness'),
    );

    // 3. Read readiness % on ParentView
    await navigateByHash(page, ROUTES.parent);
    const parentPct = await extractReadinessPercent(
      page.getByTestId('parent-exam-readiness'),
    );

    expect(
      homePct,
      `Home (${homePct}%) must match Progress (${progressPct}%)`,
    ).toBe(progressPct);
    expect(
      progressPct,
      `Progress (${progressPct}%) must match Parent (${parentPct}%)`,
    ).toBe(parentPct);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-OV-F27: Parent /20 estimate suppresses premature scores below threshold and unlocks calibrated /20 after 1 Controle Blanc', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.parent);

    // 1. Fresh DB (0 attempts, 0 DSTs): must NOT display premature numeric X.X / 20
    const scoreBox = page.getByTestId('parent-score20-estimate');
    await expect(scoreBox).toBeVisible();
    const coldText = await scoreBox.innerText();
    expect(
      coldText,
      `Expected calibrating/pending state on cold start, got premature numeric score: ${coldText}`,
    ).not.toMatch(/\b\d+(?:[.,]\d+)?\s*\/\s*20\b/);

    // 2. Low sample (2 cards in daily session, < 10 attempts, 0 DSTs): still calibrating
    await navigateByHash(page, ROUTES.home);
    await page.getByTestId('home-launch-btn').click();
    await expect(page.getByTestId('session-player')).toBeVisible();
    for (let i = 0; i < 2; i += 1) {
      await interactWithCurrentCard(page, { confidence: 'sure' });
    }

    await navigateByHash(page, ROUTES.parent);
    const lowSampleText = await scoreBox.innerText();
    expect(
      lowSampleText,
      `Expected no premature /20 after only 2 cards (< 10 attempts, 0 DSTs), got: ${lowSampleText}`,
    ).not.toMatch(/\b\d+(?:[.,]\d+)?\s*\/\s*20\b/);

    // 3. Complete 1 Contrôle Blanc -> unlocks calibrated numeric X.X / 20 immediately
    await openControleBlancById(page, 'm4_annales_dst:dst0');
    const firstInput = page.getByTestId('card-text-input').first();
    if (await firstInput.isVisible().catch(() => false)) {
      await firstInput.fill('4');
    }
    await submitControleBlancHandlingConfirm(page);

    await navigateByHash(page, ROUTES.parent);
    const calibratedScore = await parseScore20(scoreBox);
    expect(calibratedScore).toBeGreaterThanOrEqual(0);
    expect(calibratedScore).toBeLessThanOrEqual(20);

    // Digest distinguishes accuracy from coverage
    const digestText = await page.getByTestId('parent-digest').innerText();
    expect(digestText).toMatch(
      /r[ée]ussite|pr[ée]cision|couverture|programme/i,
    );

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-OV-F28: HomeView provides direct shortcuts to Language Ateliers and Controle Blanc plus non-breaking space in 30 s', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.home);

    // Micro-polish: non-breaking space (\u00A0 or narrow \u202F) between 30 and s in home-blocker-shortcut
    const blockerShortcutText = await page
      .getByTestId('home-blocker-shortcut')
      .innerText();
    expect(
      blockerShortcutText,
      `Expected non-breaking space "30\\u00A0s" in home-blocker-shortcut, got: ${JSON.stringify(blockerShortcutText)}`,
    ).toMatch(/30[\u00A0\u202F]s/);

    // Direct shortcut from Home to Language Ateliers (#/langues) — supports <button> or <a>
    const homeLangShortcut = getHomeShortcut(
      page,
      /ateliers?\s+langues|langues/i,
    );
    await expect(homeLangShortcut).toBeVisible();
    await homeLangShortcut.click();
    await expect(page.getByTestId('langues-view')).toBeVisible();

    // Direct shortcut from Home to Contrôle Blanc (#/controle-blanc) — supports <button> or <a>
    await navigateByHash(page, ROUTES.home);
    const homeCbShortcut = getHomeShortcut(page, /contr[ôo]le\s+blanc/i);
    await expect(homeCbShortcut).toBeVisible();
    await homeCbShortcut.click();
    await expect(page.getByTestId('controle-blanc-view')).toBeVisible();

    // Preserved Explorer spotlight shortcuts still work
    await navigateByHash(page, ROUTES.explorer);
    await expect(page.getByTestId('explorer-open-langues')).toBeVisible();
    await expect(page.getByTestId('explorer-open-controle-blanc')).toBeVisible();

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-OV-F29: Standalone replacement EN mock exams have zero handout leaks, interactive wordBank/mixed questions, and clean grading', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    test.slow();
    await openFreshApp(page, ROUTES.controleBlanc);
    const view = page.getByTestId('controle-blanc-view');

    await clickControleBlancSubjectFilter(view, 'en');

    const enCards = page.getByTestId('controle-blanc-card');
    expect(await enCards.count()).toBeGreaterThanOrEqual(3);
    assertZeroForbiddenLocalLeaks(await view.innerText(), 'EN ControleBlanc list');

    // Verify ALL 3 standalone EN DSTs (dst1, dst2, dst0) for zero "trois feuilles" & playable controls
    for (const dstId of [
      'a_kill_rumours_202611:dst1',
      'a_kill_rumours_202611:dst2',
    ] as const) {
      await openControleBlancById(page, dstId);
      const dstText = await view.innerText();
      assertZeroForbiddenLocalLeaks(dstText, `EN ControleBlanc ${dstId}`);
      expect(dstText).not.toMatch(/trois\s+feuilles/i);
      const interactiveCount =
        (await view.locator('input[aria-label^="Trou"]').count()) +
        (await view.getByTestId('card-option-0').count()) +
        (await view.getByTestId('card-text-input').count()) +
        (await view.locator('[data-testid="card-input-area"] select').count());
      expect(
        interactiveCount,
        `Expected interactive questions in standalone EN DST ${dstId}`,
      ).toBeGreaterThanOrEqual(1);
    }

    // Open dst0 -> 2-pass verification ensuring non-vacuous positive grading (> 0/20)
    await openControleBlancById(page, 'a_kill_rumours_202611:dst0');
    const dst0Text = await view.innerText();
    assertZeroForbiddenLocalLeaks(dst0Text, 'EN ControleBlanc dst0');
    expect(dst0Text).not.toMatch(/trois\s+feuilles/i);

    const gaps = view.locator('input[aria-label^="Trou"]');
    const gapCount = await gaps.count();
    expect(
      gapCount,
      'Expected >= 2 cloze gaps in standalone EN dst0',
    ).toBeGreaterThanOrEqual(2);

    // Pass 1: fill all gaps wrong to reveal per-gap expected word
    for (let i = 0; i < gapCount; i += 1) {
      await gaps.nth(i).fill('wrong_placeholder_zzz');
    }
    await submitControleBlancHandlingConfirm(page);

    const pass1Feedback = await readClozeGradedFeedbackText(view);
    const revealedWords = extractClozeExpectedWords(pass1Feedback);
    expect(
      revealedWords.length,
      `Expected per-gap correction to reveal expected word in dst0: ${pass1Feedback.slice(0, 500)}`,
    ).toBeGreaterThanOrEqual(1);

    // Pass 2: restart, enter revealed word in gap 0 (and answer any QCMs), assert strictly > 0/20
    await view.getByRole('button', { name: /recommencer/i }).first().click();
    await expect(page.getByTestId('controle-blanc-submit-btn')).toBeVisible();
    const resetGaps = view.locator('input[aria-label^="Trou"]');
    await resetGaps.nth(0).fill(revealedWords[0]!);
    const qcmOpt0 = view.getByTestId('card-option-0');
    for (let i = 0; i < (await qcmOpt0.count()); i += 1) {
      await qcmOpt0.nth(i).click();
    }

    await submitControleBlancHandlingConfirm(page);
    const score = await parseScore20(page.getByTestId('controle-blanc-score20'));
    expect(
      score,
      `Expected non-vacuous positive score (> 0/20) on standalone EN dst0 after answering gap 1 ("${revealedWords[0]}")`,
    ).toBeGreaterThan(0);
    expect(score).toBeLessThanOrEqual(20);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-OV-F30: ControleBlanc catalog covers all 8 subjects with authentic 4e DSTs and 150-220 word French essay bounds', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.controleBlanc);
    const view = page.getByTestId('controle-blanc-view');

    const subjectMinimums: ReadonlyArray<{
      subject: SubjectId;
      minCount: number;
    }> = [
      { subject: 'maths', minCount: 1 },
      { subject: 'fr', minCount: 4 },
      { subject: 'phys', minCount: 6 },
      { subject: 'svt', minCount: 3 },
      { subject: 'hg', minCount: 3 },
      { subject: 'en', minCount: 3 },
      { subject: 'es', minCount: 2 },
      { subject: 'tech', minCount: 2 },
    ];

    for (const req of subjectMinimums) {
      await clickControleBlancSubjectFilter(view, req.subject);
      const count = await page.getByTestId('controle-blanc-card').count();
      expect(
        count,
        `Expected >= ${req.minCount} DSTs for subject ${req.subject}, found ${count}`,
      ).toBeGreaterThanOrEqual(req.minCount);
    }

    // Open a new SVT DST and verify it runs and grades end-to-end
    await clickControleBlancSubjectFilter(view, 'svt');
    await page
      .getByTestId('controle-blanc-card')
      .first()
      .getByTestId('controle-blanc-start-btn')
      .click();
    await expect(page.getByTestId('controle-blanc-submit-btn')).toBeVisible();
    const svtQcm0 = view.getByTestId('card-option-0');
    for (let i = 0; i < (await svtQcm0.count()); i += 1) {
      await svtQcm0.nth(i).click();
    }
    await submitControleBlancHandlingConfirm(page);
    await expect(page.getByTestId('controle-blanc-score20')).toBeVisible();

    // Verify FR essay DST exposes 150–220 word target
    await openControleBlancById(page, 'f_paragraphe_argumente_202611:dst0');
    await expect(view).toContainText(/150.*220/);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-OV-F31: Previously un-enriched chapters serve genuine fading and concrete paper-pencil cards with 3-item rubrics', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    test.slow();
    await openFreshApp(page, ROUTES.home);
    await setNotebookToggle(page, true);

    const targets: ReadonlyArray<{ subjectId: SubjectId; chapterId: string }> = [
      { subjectId: 'en', chapterId: 'a_past' },
      { subjectId: 'es', chapterId: 'e_ser' },
      { subjectId: 'maths', chapterId: 'm_pow' },
      { subjectId: 'svt', chapterId: 's_rep' },
    ];

    let sawGenuineFading = 0;
    let sawGenuinePaperPencil = 0;

    for (const target of targets) {
      const detail = await openExplorerChapter(
        page,
        target.subjectId,
        target.chapterId,
      );
      await detail.getByTestId('explorer-chapter-practice-btn').click();
      await expect(page.getByTestId('session-player')).toBeVisible();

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
        if (phase === 'fading') {
          const inputs = page.locator('[data-testid="card-input-area"] input');
          expect(await inputs.count()).toBeGreaterThanOrEqual(1);
          sawGenuineFading += 1;
        } else if (phase === 'paper_pencil') {
          const ppCard = page.getByTestId('paper-pencil-card');
          const ppText = await ppCard.innerText();
          expect(
            ppText,
            `Chapter ${target.subjectId}/${target.chapterId} still uses generic synthetic paper-pencil prompt`,
          ).not.toMatch(
            /r[ée]dige les [ée]tapes de la m[ée]thode puis applique-la sur un exemple/i,
          );
          await completePaperPencilCard(page, [0, 1, 2], {
            checkConfidenceInvariant: true,
          });
          sawGenuinePaperPencil += 1;
          continue;
        }

        await interactWithCurrentCard(page, {
          confidence: 'hesitant',
          skipGuidedToTest: false,
        });
      }
    }

    expect(
      sawGenuineFading,
      'Expected genuine fading cards across previously un-enriched chapters (en/es/maths/svt)',
    ).toBeGreaterThanOrEqual(2);
    expect(
      sawGenuinePaperPencil,
      'Expected genuine concrete paper-pencil cards across previously un-enriched chapters (en/es/maths/svt)',
    ).toBeGreaterThanOrEqual(2);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });
});
