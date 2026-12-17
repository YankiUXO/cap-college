import { expect } from '@playwright/test';
import {
  ROUTES,
  navigateByHash,
  assertNoHorizontalOverflow,
  assertZeroDailyScore20,
} from './helpers/app';
import {
  openControleBlancById,
  openExplorerChapter,
  openFreshApp,
  test,
} from './helpers/overhaul-helpers';

test.describe('Tier 1 — Pedagogical Overhaul Waves 1–5 (V4)', () => {
  test('T1-V4-01: 2-view course (Comprendre le cours + Fiche de révision), micro-checkpoints, class status sync with ParentView', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.explorer);

    // Split Maths chapters visible + collapsible 5e & annales shelves
    await page.getByTestId('explorer-subject-maths').click();
    await expect(
      page.locator('[data-testid="explorer-chapter-card"][data-chapter-id="m_frac"]'),
    ).toBeVisible();
    await expect(
      page.locator('[data-testid="explorer-chapter-card"][data-chapter-id="m_eq"]'),
    ).toBeVisible();
    await expect(
      page.locator('[data-testid="explorer-chapter-card"][data-chapter-id="m_proba"]'),
    ).toBeVisible();
    await expect(page.getByTestId('explorer-5e-shelf')).toBeVisible();
    await expect(page.getByTestId('explorer-annales-shelf')).toBeVisible();

    // Open m_pyth -> defaults directly to Comprendre le cours
    const detail = await openExplorerChapter(page, 'maths', 'm_pyth');
    await expect(detail.getByTestId('explorer-tab-cours')).toHaveAttribute('aria-selected', 'true');
    await expect(detail.getByTestId('explorer-tab-fiche')).toHaveAttribute('aria-selected', 'false');
    await expect(detail.getByTestId('explorer-tab-panel')).toBeVisible();

    // Interactive micro-checkpoint ("Vérifie que tu as compris")
    const checkpoint = detail.getByTestId('lesson-checkpoint').first();
    await expect(checkpoint).toBeVisible();
    await checkpoint.getByTestId('lesson-checkpoint-opt-0').click();
    await expect(checkpoint.getByTestId('lesson-checkpoint-feedback')).toBeVisible();

    // Class progression status selector ("En cours")
    const statusBar = detail.getByTestId('explorer-chapter-status-control');
    await expect(statusBar).toBeVisible();
    await statusBar.getByTestId('explorer-status-btn-current').click();
    await expect(statusBar.getByTestId('explorer-status-btn-current')).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Switch to Fiche de révision + Print button
    await detail.getByTestId('explorer-tab-fiche').click();
    await expect(detail.getByTestId('explorer-tab-fiche')).toHaveAttribute('aria-selected', 'true');
    await expect(detail.getByTestId('explorer-print-fiche-btn')).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // Navigate to ParentView and verify parent class status matrix shows the status & lets parent toggle it
    await navigateByHash(page, ROUTES.parent);
    const parentSection = page.getByTestId('parent-chapter-status-section');
    await expect(parentSection).toBeVisible();
    const pythRow = parentSection.getByTestId('parent-chapter-row-m_pyth');
    await expect(pythRow).toBeVisible();
    await expect(pythRow.getByTestId('parent-status-m_pyth-current')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await pythRow.getByTestId('parent-status-m_pyth-done').click();
    await expect(pythRow.getByTestId('parent-status-m_pyth-done')).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-V4-02: 25-min 3-Act daily session, duration selector (15/25/35), revision_sheet cards, zero /20', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.home);

    // Default 25 min duration selector
    const durSelector = page.getByTestId('home-duration-selector');
    await expect(durSelector).toBeVisible();
    await expect(durSelector.getByTestId('home-duration-25')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const launchBtn = page.getByTestId('home-launch-btn');
    await expect(launchBtn).toContainText(/~(2[0-9]|1[89])\s*min/i);

    // Switch to 15 min, verify CTA updates to a shorter duration, then back to 25 min
    await durSelector.getByTestId('home-duration-15').click();
    await expect(durSelector.getByTestId('home-duration-15')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(launchBtn).toContainText(/~(1[0-8])\s*min/i);
    await durSelector.getByTestId('home-duration-25').click();

    // Launch session and inspect 3-Act bar
    await launchBtn.click();
    await expect(page.getByTestId('session-player')).toBeVisible();
    const actsBar = page.getByTestId('session-acts-bar');
    await expect(actsBar).toBeVisible();
    await expect(actsBar).toContainText(/Échauffement/i);
    await expect(actsBar).toContainText(/Cœur\s*&\s*Fiches/i);
    await expect(actsBar).toContainText(/Transfert\s*&\s*Défi/i);

    await assertZeroDailyScore20(page);
    await assertNoHorizontalOverflow(page);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-V4-03: Automatic Collège calculator in Contrôle Blanc (Cosinus allowed + interactive computation)', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.controleBlanc);

    // Open Cosinus DST (m4_annales_ie:dst13) where calculator is automatically allowed
    await openControleBlancById(page, 'm4_annales_ie:dst13');

    // Open embedded college calculator on the first allowed question
    const calcToggle = page.getByTestId('calc-toggle-btn').first();
    await expect(calcToggle).toBeVisible();
    await calcToggle.click();

    const calcPanel = page.getByTestId('college-calculator').first();
    await expect(calcPanel).toBeVisible();

    // Compute cos(60) = 0,5 in DEG mode using calculator keys
    await calcPanel.getByRole('button', { name: 'cos(', exact: true }).click();
    await calcPanel.getByRole('button', { name: '6', exact: true }).click();
    await calcPanel.getByRole('button', { name: '0', exact: true }).click();
    await calcPanel.getByRole('button', { name: ')', exact: true }).click();
    await calcPanel.getByTestId('college-calculator-equals').click();
    await expect(calcPanel.getByTestId('college-calculator-result')).toContainText(/0[,.]5/);

    await assertNoHorizontalOverflow(page);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-V4-04: New Wave 5 interactive labs render cleanly across Maths, Physique, Français & Techno', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.explorer);

    const labChecks = [
      { subject: 'maths' as const, chapter: 'm_rel', expectSvg: true },
      { subject: 'maths' as const, chapter: 'm_frac', expectSvg: true },
      { subject: 'maths' as const, chapter: 'm_eq', expectSvg: true },
      { subject: 'phys' as const, chapter: 'p_tens', expectSvg: true },
      { subject: 'fr' as const, chapter: 'f4_phrase', expectSvg: false },
      { subject: 'tech' as const, chapter: 't_prog', expectSvg: true },
    ];

    for (const { subject, chapter, expectSvg } of labChecks) {
      const detail = await openExplorerChapter(page, subject, chapter);
      const lab = detail.getByTestId('interactive-lab').first();
      await expect(
        lab,
        `Expected interactive-lab in ${subject}/${chapter}`,
      ).toBeVisible();
      if (expectSvg) {
        await expect(lab.locator('svg').first()).toBeVisible();
      } else {
        await expect(lab.locator('button').first()).toBeVisible();
      }
      await assertNoHorizontalOverflow(page);
    }

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });

  test('T1-V4-05: V5 Polish — storyHook banner, full-width stacked dual SVGs (never side-by-side), and lightbox zoom', async ({
    page,
    runtimeGuard,
    networkGuard,
  }) => {
    await openFreshApp(page, ROUTES.explorer);

    // 1. Technologie t_res shows storyHook + progressive bits/octets intuition
    const tResDetail = await openExplorerChapter(page, 'tech', 't_res');
    const storyHook = tResDetail.getByTestId('explorer-story-hook');
    await expect(storyHook).toBeVisible();
    await expect(storyHook).toContainText(/Pourquoi ce chapitre/i);
    await expect(tResDetail).toContainText(/interrupteur/i);

    // 2. Dual-figure chapter (m_geo) stacks fig + fig2 vertically at full width (never cramped side-by-side)
    const mGeoDetail = await openExplorerChapter(page, 'maths', 'm_geo');
    await expect(mGeoDetail.getByTestId('explorer-story-hook')).toBeVisible();
    const fig1 = mGeoDetail.locator('[data-testid^="explorer-lesson-fig-"]').first();
    const fig2 = mGeoDetail.locator('[data-testid^="explorer-lesson-fig2-"]').first();
    await expect(fig1).toBeVisible();
    await expect(fig2).toBeVisible();
    const box1 = await fig1.boundingBox();
    const box2 = await fig2.boundingBox();
    expect(box1).not.toBeNull();
    expect(box2).not.toBeNull();
    expect(box2!.y).toBeGreaterThanOrEqual(box1!.y + box1!.height - 4);

    // 3. Lightbox zoom opens cleanly and closes on Escape
    const zoomBtn = mGeoDetail.getByTestId('svg-zoom-btn').first();
    await expect(zoomBtn).toBeVisible();
    await zoomBtn.click();
    const lightbox = page.getByTestId('svg-lightbox');
    await expect(lightbox).toBeVisible();
    await expect(lightbox.locator('svg').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(lightbox).toBeHidden();

    await assertNoHorizontalOverflow(page);

    networkGuard.assertZeroExternalRequests();
    runtimeGuard.assertZeroRuntimeErrors();
  });
});
