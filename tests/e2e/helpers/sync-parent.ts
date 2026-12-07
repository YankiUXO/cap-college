import { Buffer } from 'node:buffer';
import { readFile } from 'node:fs/promises';
import { expect } from '@playwright/test';
import type { Dialog, Download, Locator, Page } from '@playwright/test';
import { ROUTES, navigateByHash, readInputOrText } from './app';
import type { SubjectId } from './app';
import { isLocalOrInternalUrl } from './network';
import { toJsonFilePayload } from '../fixtures/test-data';

export interface ScheduleExamOptions {
  subject: SubjectId;
  chapterQuery?: string;
  chapterId?: string;
  dateIso: string;
  title?: string;
  submit?: boolean;
}

export interface ScheduledExamSelection {
  chapterId: string | null;
  chapterText: string;
}

export interface OpenBlockerOptions {
  expectResults?: boolean;
}

export interface BlockerSearchResult {
  drawer: Locator;
  results: Locator;
  resultCount: number;
}

export interface UnlockParentPinOptions {
  expectSuccess?: boolean;
}

export interface UnlockParentPinResult {
  unlocked: boolean;
  errorText: string | null;
}

export interface AssertNoXssOptions {
  xssFlagName?: string;
  pollutedKeys?: readonly string[];
}

const SUBJECT_LABEL_PATTERNS: Readonly<Record<SubjectId, RegExp>> = {
  maths: /math/i,
  fr: /fran[çc]ais/i,
  phys: /physique/i,
  svt: /\bsvt\b/i,
  hg: /histoire|g[ée]o|\bhg\b/i,
  en: /anglais|english/i,
  es: /espagnol|espa[ñn]ol/i,
  tech: /techno/i,
};

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function readDownloadAsUtf8(download: Download): Promise<string> {
  const filePath = await download.path();
  if (filePath !== null) {
    return readFile(filePath, 'utf8');
  }
  const stream = await download.createReadStream();
  if (stream === null) {
    throw new Error(`Unable to read downloaded file "${download.suggestedFilename()}".`);
  }
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    if (Buffer.isBuffer(chunk)) {
      chunks.push(chunk);
    } else if (chunk instanceof Uint8Array) {
      chunks.push(Buffer.from(chunk));
    } else {
      chunks.push(Buffer.from(String(chunk), 'utf8'));
    }
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function scheduleExam(
  page: Page,
  options: ScheduleExamOptions,
): Promise<ScheduledExamSelection> {
  const modal = page.getByTestId('exam-modal');
  if (!(await modal.isVisible())) {
    await page.getByTestId('home-exam-shortcut').click();
    await expect(modal).toBeVisible();
  }

  const subjectControl = modal.getByTestId('exam-subject-select');
  await expect(subjectControl).toBeVisible();
  const subjectTag = await subjectControl.evaluate((el) => el.tagName.toUpperCase());

  if (subjectTag === 'SELECT') {
    await subjectControl.selectOption(options.subject);
  } else {
    const byAttr = subjectControl
      .locator(
        `[data-subject-id="${options.subject}"], [data-subject="${options.subject}"], [value="${options.subject}"]`,
      )
      .first();
    if ((await byAttr.count()) > 0) {
      await byAttr.click();
    } else {
      const byLabel = subjectControl
        .locator('button, [role="option"], [role="radio"], label')
        .filter({ hasText: SUBJECT_LABEL_PATTERNS[options.subject] })
        .first();
      await expect(byLabel).toBeVisible();
      await byLabel.click();
    }
  }

  if (options.chapterQuery !== undefined) {
    const searchInput = modal.getByTestId('exam-chapter-search');
    await expect(searchInput).toBeVisible();
    await searchInput.fill(options.chapterQuery);
  }

  const chapterOption =
    options.chapterId !== undefined
      ? modal
          .locator(`[data-testid="exam-chapter-option"][data-chapter-id="${options.chapterId}"]`)
          .first()
      : modal.locator('[data-testid="exam-chapter-option"]:visible').first();

  await expect(chapterOption).toBeVisible();
  const chapterId = await chapterOption.getAttribute('data-chapter-id');
  const chapterText = (await chapterOption.innerText()).trim();
  await chapterOption.click();

  const dateInput = modal.getByTestId('exam-date-input');
  await expect(dateInput).toBeVisible();
  await dateInput.fill(options.dateIso);

  if (options.title !== undefined) {
    const titleInput = modal.getByTestId('exam-title-input');
    if (await titleInput.isVisible()) {
      await titleInput.fill(options.title);
    }
  }

  if (options.submit !== false) {
    const submitBtn = modal.getByTestId('exam-submit-btn');
    await expect(submitBtn).toBeVisible();
    await submitBtn.click();
    await expect(modal).toBeHidden();
  }

  return { chapterId, chapterText };
}

export async function deleteScheduledExam(
  page: Page,
  indexOrTitle?: number | string,
): Promise<void> {
  const list = page.getByTestId('home-upcoming-exams');
  await expect(list).toBeVisible();

  const deleteButtons = list.getByTestId('exam-delete-btn');
  await expect(
    deleteButtons.first(),
    'Expected at least 1 scheduled exam delete button in [data-testid="home-upcoming-exams"]',
  ).toBeVisible();
  const beforeCount = await deleteButtons.count();

  let targetBtn: Locator | null = null;
  if (typeof indexOrTitle === 'string') {
    const candidateSelectors = [
      'li, article, tr, section, [role="listitem"]',
      ':scope > *',
      'div',
    ];
    const trimmedTitle = indexOrTitle.trim();
    const exactCaseWordRegex =
      trimmedTitle.length > 0
        ? new RegExp(
            `(?<![\\p{L}\\p{N}])${escapeRegex(trimmedTitle)}(?![\\p{L}\\p{N}])`,
            'u',
          )
        : null;
    const ciWordRegex =
      trimmedTitle.length > 0
        ? new RegExp(
            `(?<![\\p{L}\\p{N}])${escapeRegex(trimmedTitle)}(?![\\p{L}\\p{N}])`,
            'iu',
          )
        : null;

    let ciWordMatchBtn: Locator | null = null;
    let substringMatchBtn: Locator | null = null;

    for (const selector of candidateSelectors) {
      const candidates = list.locator(selector).filter({ hasText: indexOrTitle });
      const candidateCount = await candidates.count();
      for (let i = 0; i < candidateCount; i += 1) {
        const candidate = candidates.nth(i);
        const ownedDeleteBtns = candidate.getByTestId('exam-delete-btn');
        if ((await ownedDeleteBtns.count()) !== 1) {
          continue;
        }
        const btn = ownedDeleteBtns.first();
        if (substringMatchBtn === null) {
          substringMatchBtn = btn;
        }
        if (exactCaseWordRegex === null || ciWordRegex === null) {
          targetBtn = btn;
          break;
        }
        const rowText = await candidate.evaluate((el: Element): string => {
          const collectText = (skipDeleteBtn: boolean): string => {
            const parts: string[] = [];
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            let node: Node | null = walker.nextNode();
            while (node !== null) {
              const parent = node.parentElement;
              const tag = parent?.tagName.toUpperCase() ?? '';
              const isIgnoredTag =
                tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEMPLATE';
              const isInsideDeleteBtn =
                skipDeleteBtn &&
                parent !== null &&
                parent.closest('[data-testid="exam-delete-btn"]') !== null;
              if (!isIgnoredTag && !isInsideDeleteBtn) {
                const chunk = (node.nodeValue ?? '').trim();
                if (chunk.length > 0) {
                  parts.push(chunk);
                }
              }
              node = walker.nextNode();
            }
            return parts.join(' ').replace(/\s+/g, ' ').trim();
          };
          const withoutBtn = collectText(true);
          return withoutBtn.length > 0 ? withoutBtn : collectText(false);
        });

        if (exactCaseWordRegex.test(rowText)) {
          targetBtn = btn;
          break;
        }
        if (ciWordMatchBtn === null && ciWordRegex.test(rowText)) {
          ciWordMatchBtn = btn;
        }
      }
      if (targetBtn !== null) {
        break;
      }
    }

    targetBtn = targetBtn ?? ciWordMatchBtn ?? substringMatchBtn;
    if (targetBtn === null) {
      throw new Error(
        `Unable to find a unique exam row matching "${indexOrTitle}" owning exactly one [data-testid="exam-delete-btn"] inside [data-testid="home-upcoming-exams"].`,
      );
    }
  } else {
    targetBtn = deleteButtons.nth(indexOrTitle ?? 0);
  }

  await expect(targetBtn).toBeVisible();

  const onDialog = (dialog: Dialog): void => {
    void dialog.accept();
  };
  page.on('dialog', onDialog);
  try {
    await targetBtn.click();
  } finally {
    page.off('dialog', onDialog);
  }

  await expect(deleteButtons).toHaveCount(beforeCount - 1);
}

export async function openBlockerAndSearch(
  page: Page,
  query: string,
  options?: OpenBlockerOptions,
): Promise<BlockerSearchResult> {
  const drawer = page.getByTestId('blocker-drawer');
  if (!(await drawer.isVisible())) {
    await page.getByTestId('home-blocker-shortcut').click();
    await expect(drawer).toBeVisible();
  }

  const searchInput = drawer.getByTestId('blocker-search-input');
  await expect(searchInput).toBeVisible();
  await searchInput.fill(query);
  await expect(searchInput).toHaveValue(query);

  const results = drawer.getByTestId('blocker-result-card');
  if (options?.expectResults === true) {
    await expect(results.first()).toBeVisible();
  } else if (options?.expectResults === false) {
    await expect(results).toHaveCount(0);
  } else {
    await results
      .first()
      .waitFor({ state: 'visible', timeout: 1_500 })
      .catch(() => undefined);
  }

  const resultCount = await results.count();
  return { drawer, results, resultCount };
}

export async function generateSocraticPromptFromBlocker(
  page: Page,
  resultIndex = 0,
): Promise<{ promptText: string; copyBtn: Locator }> {
  const drawer = page.getByTestId('blocker-drawer');
  await expect(drawer).toBeVisible();

  const targetCard = drawer.getByTestId('blocker-result-card').nth(resultIndex);
  const cardBtn = targetCard.getByTestId('blocker-socratic-btn').first();

  if ((await cardBtn.count()) > 0 && (await cardBtn.isVisible())) {
    await cardBtn.click();
  } else {
    const drawerBtn = drawer.getByTestId('blocker-socratic-btn').first();
    await expect(drawerBtn).toBeVisible();
    await drawerBtn.click();
  }

  const anyVisiblePrompt = page.locator('[data-testid="socratic-prompt-box"]:visible').first();
  await expect(anyVisiblePrompt).toBeVisible();

  const scopedPrompt = targetCard.locator('[data-testid="socratic-prompt-box"]:visible');
  const drawerPrompt = drawer.locator('[data-testid="socratic-prompt-box"]:visible');
  const promptBox =
    (await scopedPrompt.count()) > 0
      ? scopedPrompt.first()
      : (await drawerPrompt.count()) > 0
        ? drawerPrompt.first()
        : anyVisiblePrompt;

  await expect(promptBox).toBeVisible();

  await expect
    .poll(async () => (await readInputOrText(promptBox)).length)
    .toBeGreaterThan(0);

  const promptText = await readInputOrText(promptBox);

  const scopedCopyBtn = targetCard.locator('[data-testid="socratic-copy-btn"]:visible');
  const drawerCopyBtn = drawer.locator('[data-testid="socratic-copy-btn"]:visible');
  const copyBtn =
    (await scopedCopyBtn.count()) > 0
      ? scopedCopyBtn.first()
      : (await drawerCopyBtn.count()) > 0
        ? drawerCopyBtn.first()
        : page.locator('[data-testid="socratic-copy-btn"]:visible').first();

  await expect(copyBtn).toBeVisible();

  return { promptText, copyBtn };
}

export async function launchPracticeFromBlocker(
  page: Page,
  resultIndex = 0,
): Promise<void> {
  const drawer = page.getByTestId('blocker-drawer');
  await expect(drawer).toBeVisible();

  const cardBtn = drawer
    .getByTestId('blocker-result-card')
    .nth(resultIndex)
    .getByTestId('blocker-practice-btn')
    .first();

  if ((await cardBtn.count()) > 0 && (await cardBtn.isVisible())) {
    await cardBtn.click();
  } else {
    const drawerBtn = drawer.getByTestId('blocker-practice-btn').first();
    await expect(drawerBtn).toBeVisible();
    await drawerBtn.click();
  }

  await expect(page.getByTestId('session-player')).toBeVisible();
}

export async function configureParentPin(page: Page, pin: string): Promise<void> {
  if (!(await page.getByTestId('parent-view').isVisible())) {
    await navigateByHash(page, ROUTES.parent);
  }

  const saveBtn = page.getByTestId('parent-pin-save-btn');
  if (!(await saveBtn.isVisible())) {
    const configBtn = page.getByTestId('parent-pin-config-btn');
    await expect(configBtn).toBeVisible();
    await configBtn.click();
    await expect(saveBtn).toBeVisible();
  }

  const pinInputs = page.locator('[data-testid="parent-pin-input"]:visible');
  await expect(
    pinInputs.first(),
    'Expected visible [data-testid="parent-pin-input"] to configure Parent PIN',
  ).toBeVisible();
  const pinInputCount = await pinInputs.count();

  for (let i = 0; i < pinInputCount; i += 1) {
    await pinInputs.nth(i).fill(pin);
  }

  // Fill optional secondary confirmation input in the same form/section if rendered without duplicate testid
  if (pinInputCount === 1) {
    const extraConfirmInput = page
      .getByTestId('parent-view')
      .locator(
        'input[type="password"]:visible:not([data-testid="parent-pin-input"]), input[inputmode="numeric"]:visible:not([data-testid="parent-pin-input"])',
      );
    const extraCount = await extraConfirmInput.count();
    for (let i = 0; i < extraCount; i += 1) {
      const candidate = extraConfirmInput.nth(i);
      const currentVal = await candidate.inputValue();
      if (currentVal.length === 0) {
        await candidate.fill(pin);
      }
    }
  }

  const clearBtn = page.getByTestId('parent-pin-clear-btn');
  const clearBtnWasVisible = await clearBtn.isVisible();
  await saveBtn.click();

  const settleDeadline = Date.now() + 2_500;
  let idleChecksAfterEnable = 0;
  while (Date.now() < settleDeadline) {
    if ((await page.locator('[data-testid="parent-pin-error"]:visible').count()) > 0) {
      break;
    }
    if (!(await saveBtn.isVisible())) {
      break;
    }
    if (!clearBtnWasVisible && (await clearBtn.isVisible())) {
      break;
    }
    if (await page.getByTestId('parent-pin-gate').isVisible()) {
      break;
    }
    if ((await pinInputs.count()) === 0) {
      break;
    }
    const firstVal = await pinInputs.first().inputValue().catch(() => null);
    if (firstVal === '') {
      break;
    }
    const saveDisabled = await saveBtn.isDisabled().catch(() => false);
    if (!saveDisabled) {
      idleChecksAfterEnable += 1;
      if (idleChecksAfterEnable >= 4) {
        break;
      }
    } else {
      idleChecksAfterEnable = 0;
    }
    await page.waitForTimeout(80);
  }

  await expect(
    page.locator('[data-testid="parent-pin-error"]:visible'),
    'Configuring a valid Parent PIN must not display [data-testid="parent-pin-error"]',
  ).toHaveCount(0);
}

export async function unlockParentWithPin(
  page: Page,
  pin: string,
  options?: UnlockParentPinOptions,
): Promise<UnlockParentPinResult> {
  const gate = page.getByTestId('parent-pin-gate');
  await expect(gate).toBeVisible();

  const pinInput = gate.getByTestId('parent-pin-input');
  await expect(pinInput).toBeVisible();
  await pinInput.fill(pin);

  const submitBtn = gate.getByTestId('parent-pin-submit');
  await expect(submitBtn).toBeVisible();
  await submitBtn.click();

  if (options?.expectSuccess === false) {
    const anyVisibleError = page.locator('[data-testid="parent-pin-error"]:visible').first();
    await expect(anyVisibleError).toBeVisible();
    const gateError = gate.locator('[data-testid="parent-pin-error"]:visible');
    const errorEl = (await gateError.count()) > 0 ? gateError.first() : anyVisibleError;
    await expect(page.getByTestId('parent-digest')).toBeHidden();
    const errorText = (await errorEl.innerText()).trim();
    return { unlocked: false, errorText };
  }

  await expect(page.getByTestId('parent-digest')).toBeVisible();
  return { unlocked: true, errorText: null };
}

export async function clearParentPin(page: Page): Promise<void> {
  if (!(await page.getByTestId('parent-view').isVisible())) {
    await navigateByHash(page, ROUTES.parent);
  }

  const clearBtn = page.getByTestId('parent-pin-clear-btn');
  if (!(await clearBtn.isVisible())) {
    const configBtn = page.getByTestId('parent-pin-config-btn');
    await expect(configBtn).toBeVisible();
    await configBtn.click();
    await expect(clearBtn).toBeVisible();
  }

  await clearBtn.click();

  const settleDeadline = Date.now() + 2_500;
  let idleChecks = 0;
  let disabledChecks = 0;
  while (Date.now() < settleDeadline) {
    if (!(await clearBtn.isVisible())) {
      break;
    }
    if (await clearBtn.isDisabled().catch(() => false)) {
      idleChecks = 0;
      disabledChecks += 1;
      if (disabledChecks >= 8) {
        break;
      }
    } else {
      disabledChecks = 0;
      idleChecks += 1;
      if (idleChecks >= 4) {
        break;
      }
    }
    await page.waitForTimeout(80);
  }
}

export async function exportParentHtmlReport(
  page: Page,
): Promise<{ filename: string; html: string }> {
  const exportBtn = page.getByTestId('parent-export-html-btn');
  await expect(exportBtn).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    exportBtn.click(),
  ]);

  const filename = download.suggestedFilename();
  const html = await readDownloadAsUtf8(download);
  return { filename, html };
}

export async function generateSyncCodeAndQr(
  page: Page,
): Promise<{ code: string; qrSvgHtml: string }> {
  if (!(await page.getByTestId('settings-view').isVisible())) {
    await navigateByHash(page, ROUTES.settings);
  }

  const generateBtn = page.getByTestId('settings-sync-generate-btn');
  await expect(generateBtn).toBeVisible();
  await generateBtn.click();

  const codeOutput = page.getByTestId('settings-sync-code-output');
  await expect(codeOutput).toBeVisible();

  await expect
    .poll(async () => {
      const value = await readInputOrText(codeOutput);
      return /CAP4E1:\S+/.test(value);
    })
    .toBe(true);

  const rawCodeText = await readInputOrText(codeOutput);
  const codeMatch = /(CAP4E1:\S+)/.exec(rawCodeText);
  if (!codeMatch || codeMatch[1] === undefined) {
    throw new Error(`Expected CAP4E1: sync code in settings-sync-code-output, got: "${rawCodeText}"`);
  }
  const code = codeMatch[1];

  const qrContainer = page.getByTestId('settings-sync-qr-svg');
  await expect(qrContainer).toBeVisible();

  const qrSvgHtml = await qrContainer.evaluate((el: Element): string => {
    if (el.tagName.toLowerCase() === 'svg') {
      return el.outerHTML;
    }
    const nestedSvg = el.querySelector('svg');
    return nestedSvg ? nestedSvg.outerHTML : '';
  });

  expect(
    qrSvgHtml,
    'Expected offline client-side <svg> markup in [data-testid="settings-sync-qr-svg"]',
  ).toContain('<svg');
  expect(
    /<(?:rect|path)\b/i.test(qrSvgHtml),
    'Expected QR <svg> to contain geometric <rect> or <path> modules',
  ).toBe(true);

  // Strip standard XML namespace URIs before asserting zero external network URLs inside SVG
  const withoutXmlNs = qrSvgHtml
    .replace(/xmlns(?::[a-z0-9_-]+)?="https?:\/\/www\.w3\.org\/[^"]*"/gi, '')
    .replace(/xmlns(?::[a-z0-9_-]+)?='https?:\/\/www\.w3\.org\/[^']*'/gi, '');

  expect(
    /https?:\/\//i.test(withoutXmlNs),
    `Offline QR <svg> must contain zero external URLs, found:\n${qrSvgHtml.slice(0, 400)}`,
  ).toBe(false);

  return { code, qrSvgHtml };
}

export async function applySyncCode(page: Page, code: string): Promise<string> {
  if (!(await page.getByTestId('settings-view').isVisible())) {
    await navigateByHash(page, ROUTES.settings);
  }

  const codeInput = page.getByTestId('settings-sync-code-input');
  await expect(codeInput).toBeVisible();
  await codeInput.fill(code);

  const applyBtn = page.getByTestId('settings-sync-apply-btn');
  await expect(applyBtn).toBeVisible();

  const status = page.getByTestId('settings-sync-status');
  const previousStatus = (await status.isVisible())
    ? (await status.innerText()).trim()
    : '';

  await applyBtn.click();
  await expect(status).toBeVisible();

  let settledSameTextTicks = 0;
  let disabledStableTicks = 0;
  let lastDisabledText = '';

  await expect
    .poll(
      async () => {
        const currentText = (await status.innerText()).trim();
        const btnDisabled = await applyBtn.isDisabled().catch(() => false);

        if (btnDisabled) {
          settledSameTextTicks = 0;
          if (currentText.length === 0) {
            disabledStableTicks = 0;
            lastDisabledText = '';
            return false;
          }
          if (currentText === lastDisabledText) {
            disabledStableTicks += 1;
          } else {
            lastDisabledText = currentText;
            disabledStableTicks = 1;
          }

          const looksLikeLoadingStatus =
            /(?:en\s+cours|chargement|patientez|(?:\.\.\.|…)\s*$)/i.test(currentText);
          if (looksLikeLoadingStatus) {
            return false;
          }

          const inputCleared =
            code.trim().length > 0 &&
            (await codeInput.inputValue().catch(() => code)).trim().length === 0;

          if (inputCleared && (previousStatus.length === 0 || currentText !== previousStatus)) {
            return disabledStableTicks >= 2;
          }
          if (inputCleared && disabledStableTicks >= 3) {
            return true;
          }
          return disabledStableTicks >= 6;
        }

        disabledStableTicks = 0;
        lastDisabledText = '';

        if (currentText.length === 0) {
          settledSameTextTicks = 0;
          return false;
        }
        if (previousStatus.length === 0 || currentText !== previousStatus) {
          return true;
        }
        settledSameTextTicks += 1;
        return settledSameTextTicks >= 3;
      },
      { intervals: [100, 120, 150, 200, 250] },
    )
    .toBe(true);

  return (await status.innerText()).trim();
}

export async function exportJsonBackup(
  page: Page,
): Promise<{ filename: string; raw: string; parsed: unknown }> {
  if (!(await page.getByTestId('settings-view').isVisible())) {
    await navigateByHash(page, ROUTES.settings);
  }

  const exportBtn = page.getByTestId('settings-export-json-btn');
  await expect(exportBtn).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    exportBtn.click(),
  ]);

  const filename = download.suggestedFilename();
  const raw = await readDownloadAsUtf8(download);
  const parsed: unknown = JSON.parse(raw);

  return { filename, raw, parsed };
}

export async function uploadJsonFile(
  inputLocator: Locator,
  filename: string,
  content: string | object,
): Promise<void> {
  const tagName = await inputLocator.evaluate((el) => el.tagName.toUpperCase());
  const fileInput =
    tagName === 'INPUT'
      ? inputLocator
      : inputLocator.locator('input[type="file"]').first();

  await fileInput.setInputFiles(toJsonFilePayload(filename, content));
}

export async function assertNoXssOrPrototypePollution(
  page: Page,
  options?: AssertNoXssOptions,
): Promise<void> {
  const xssFlagName = options?.xssFlagName ?? '__xss_pwned';
  const pollutedKeys = options?.pollutedKeys ?? ['polluted'];

  const audit = await page.evaluate(
    ({ flag, keys }: { flag: string; keys: readonly string[] }) => {
      const winRecord = window as unknown as Record<string, unknown>;
      const xssTriggered = Boolean(winRecord[flag]);

      const protoObj = Object.prototype as Record<string, unknown>;
      const freshObj: Record<string, unknown> = {};
      const pollutedFound: string[] = [];

      for (const key of keys) {
        if (
          Object.prototype.hasOwnProperty.call(Object.prototype, key) ||
          protoObj[key] !== undefined ||
          freshObj[key] !== undefined
        ) {
          pollutedFound.push(key);
        }
      }

      const root = document.body;
      const dangerousDomNodes: string[] = [];
      const moduleScriptSrcs: string[] = [];

      if (root !== null) {
        const scripts = Array.from(root.querySelectorAll('script'));
        for (const script of scripts) {
          const scriptType = (script.getAttribute('type') ?? '').trim().toLowerCase();
          const rawSrc = (script.getAttribute('src') ?? '').trim();
          const inlineBody = (script.textContent ?? '').trim();

          if (scriptType === 'module' && rawSrc.length > 0 && inlineBody.length === 0) {
            let resolvedSrc = rawSrc;
            try {
              resolvedSrc = new URL(rawSrc, window.location.href).href;
            } catch {
              resolvedSrc = rawSrc;
            }
            moduleScriptSrcs.push(resolvedSrc);
          } else {
            const srcPart = rawSrc.length > 0 ? ` src="${rawSrc.slice(0, 60)}"` : '';
            dangerousDomNodes.push(
              `<script${srcPart}>${inlineBody.slice(0, 80)}`,
            );
          }
        }

        const uriAttrs = new Set<string>([
          'href',
          'src',
          'xlink:href',
          'formaction',
          'action',
          'data',
        ]);
        const allElements = Array.from(root.querySelectorAll('*'));
        for (const el of allElements) {
          if (dangerousDomNodes.length >= 10) {
            break;
          }
          const tagName = el.tagName.toLowerCase();
          for (const attr of Array.from(el.attributes)) {
            const attrName = attr.name.toLowerCase();
            const attrValue = attr.value.replace(/[\u0000-\u0020]+/g, '').toLowerCase();
            const isExecutableSvgContainerAttr =
              (tagName === 'iframe' && attrName === 'src') ||
              (tagName === 'object' && attrName === 'data') ||
              (tagName === 'embed' && attrName === 'src');
            if (attrName.startsWith('on')) {
              dangerousDomNodes.push(
                `<${tagName} ${attr.name}="${attr.value.slice(0, 60)}">`,
              );
            } else if (attrName === 'srcdoc') {
              dangerousDomNodes.push(
                `<${tagName} srcdoc="${attr.value.slice(0, 60)}">`,
              );
            } else if (
              (uriAttrs.has(attrName) &&
                (attrValue.startsWith('javascript:') ||
                  attrValue.startsWith('vbscript:') ||
                  attrValue.startsWith('data:text/html') ||
                  attrValue.startsWith('data:text/javascript') ||
                  attrValue.startsWith('data:application/javascript'))) ||
              (isExecutableSvgContainerAttr && attrValue.startsWith('data:image/svg+xml'))
            ) {
              dangerousDomNodes.push(
                `<${tagName} ${attr.name}="${attr.value.slice(0, 60)}">`,
              );
            }
          }
        }
      }

      return { xssTriggered, pollutedFound, dangerousDomNodes, moduleScriptSrcs };
    },
    { flag: xssFlagName, keys: pollutedKeys },
  );

  const dangerousNodes = [...audit.dangerousDomNodes];
  for (const scriptSrc of audit.moduleScriptSrcs) {
    let isAllowedModuleSrc = false;
    try {
      const parsed = new URL(scriptSrc);
      isAllowedModuleSrc =
        (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
        isLocalOrInternalUrl(scriptSrc);
    } catch {
      isAllowedModuleSrc = false;
    }
    if (!isAllowedModuleSrc) {
      dangerousNodes.push(`<script type="module" src="${scriptSrc}">`);
    }
  }

  expect(
    audit.xssTriggered,
    `XSS flag window["${xssFlagName}"] was triggered!`,
  ).toBe(false);
  expect(
    audit.pollutedFound,
    `Object.prototype pollution detected for key(s): ${JSON.stringify(audit.pollutedFound)}`,
  ).toEqual([]);
  expect(
    dangerousNodes,
    `Dangerous unsanitized DOM node(s)/attribute(s) detected:\n${dangerousNodes.join('\n')}`,
  ).toEqual([]);
}
