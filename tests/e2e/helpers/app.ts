import { expect } from '@playwright/test';
import type { BrowserContext, Locator, Page } from '@playwright/test';
import { attachZeroExternalNetworkGuard } from './network';
import type { ZeroExternalNetworkGuard } from './network';

export const ROUTES = {
  home: '#/',
  session: '#/session',
  explorer: '#/explorer',
  langues: '#/langues',
  controleBlanc: '#/controle-blanc',
  progress: '#/progress',
  parent: '#/parent',
  settings: '#/settings',
} as const;

export type RouteKey = keyof typeof ROUTES;

export const SUBJECT_IDS = [
  'maths',
  'fr',
  'phys',
  'svt',
  'hg',
  'en',
  'es',
  'tech',
] as const;

export type SubjectId = (typeof SUBJECT_IDS)[number];

export type UiNavTarget = 'session' | 'explorer' | 'progress' | 'parent' | 'settings';

export interface OpenAppOptions {
  attachNetworkGuard?: boolean;
  baseUrl?: string;
  resetData?: boolean;
}

export interface AssertZeroDailyScore20Options {
  excludeQuestionPrompt?: boolean;
  excludeExerciseContent?: boolean;
}

export const DAILY_SCORE20_REGEX =
  /(?:(?<![\p{L}\p{N}_]|\d[ \t\u00A0\u202F]*\/[ \t\u00A0\u202F]*|https?:\/\/\S*)\d+[.,]\d+[ \t\u00A0\u202F]*\/[ \t\u00A0\u202F]*20|(?<![\p{L}\p{N}_.,]|\d[ \t\u00A0\u202F]*\/[ \t\u00A0\u202F]*|https?:\/\/\S*)\d+[ \t\u00A0\u202F]*\/[ \t\u00A0\u202F]*20(?![ \u00A0\u202F]+(?:m[ée]thodes?|jours?|min(?:utes?)?|h(?:eures?)?|semaines?|mois|ans?|cartes?|s[ée]ances?|questions?|exercices?|chapitres?|notions?|mots?|verbes?|cm|mm|m|km)(?![\p{L}\p{N}_]))|(?<![\p{L}\p{N}_]|https?:\/\/\S*)(?:note|score|estimation|moyenne|\u2014|\u2013|-{1,3}|\?|\u2026|\.\.\.|_{2,}|x)[ \t\u00A0\u202F]*\/[ \t\u00A0\u202F]*20|(?<=^|[\s(:«"'\[\u2014\u2013-])(?<!https?:\/\/\S*|\d[ \t\u00A0\u202F]*)\/[ \t\u00A0\u202F]*20|(?<![\p{L}\p{N}_])\d+[.,]\d+[ \t\u00A0\u202F]+sur[ \t\u00A0\u202F]+20|(?<![\p{L}\p{N}_.,])(?:\d+[ \t\u00A0\u202F]+)?sur[ \t\u00A0\u202F]+20(?![ \u00A0\u202F]+(?:m[ée]thodes?|jours?|min(?:utes?)?|h(?:eures?)?|semaines?|mois|ans?|cartes?|s[ée]ances?|questions?|exercices?|chapitres?|notions?|mots?|verbes?|cm|mm|m|km)(?![\p{L}\p{N}_])))(?![\p{L}\p{N}_]|[ \t\u00A0\u202F]*\/[ \t\u00A0\u202F]*\d)(?![ \t\u00A0\u202F]*%)/giu;

const ROUTE_ROOT_TESTID: Readonly<Record<string, string>> = {
  '#/': 'home-launch-btn',
  '#/session': 'session-player',
  '#/explorer': 'explorer-view',
  '#/langues': 'langues-view',
  '#/controle-blanc': 'controle-blanc-view',
  '#/progress': 'progress-view',
  '#/parent': 'parent-view',
  '#/settings': 'settings-view',
};

function normalizeHashRoute(rawRoute: string): string {
  const trimmed = rawRoute.trim();
  if (trimmed === '' || trimmed === '/' || trimmed === '#' || trimmed === '#/') {
    return '#/';
  }
  if (trimmed.startsWith('#/')) {
    return trimmed;
  }
  if (trimmed.startsWith('#')) {
    return `#/${trimmed.slice(1)}`;
  }
  if (trimmed.startsWith('/')) {
    return `#${trimmed}`;
  }
  return `#/${trimmed}`;
}

function hashMatchesExpected(actualRaw: string, expectedNormalized: string): boolean {
  const actual = normalizeHashRoute(actualRaw);
  return actual === expectedNormalized;
}

async function waitForRouteRoot(page: Page, normalizedHash: string): Promise<void> {
  await expect(page.getByTestId('app-shell')).toBeVisible();
  const rootTestId = ROUTE_ROOT_TESTID[normalizedHash];
  if (rootTestId !== undefined) {
    await expect(page.getByTestId(rootTestId)).toBeVisible();
  }
}

export async function isMobileViewport(page: Page): Promise<boolean> {
  const viewport = page.viewportSize();
  if (viewport !== null && viewport.width < 768) {
    return true;
  }
  return page.getByTestId('mobile-bottom-nav').isVisible();
}

export async function resetBrowserData(page: Page): Promise<void> {
  const currentUrl = page.url();
  if (!currentUrl.startsWith('http://') && !currentUrl.startsWith('https://')) {
    return;
  }

  await page.evaluate(async (): Promise<void> => {
    try {
      window.localStorage.clear();
    } catch {
      // Ignore restricted storage contexts
    }
    try {
      window.sessionStorage.clear();
    } catch {
      // Ignore restricted storage contexts
    }

    if (typeof indexedDB === 'undefined') {
      return;
    }

    const dbNames = new Set<string>(['cap_college_db']);
    if (typeof indexedDB.databases === 'function') {
      try {
        const listed = await indexedDB.databases();
        for (const info of listed) {
          if (info.name) {
            dbNames.add(info.name);
          }
        }
      } catch {
        // Fallback to deleting cap_college_db only
      }
    }

    const deleteDbWithTimeout = (name: string): Promise<void> =>
      new Promise<void>((resolve) => {
        let settled = false;
        const finish = (): void => {
          if (!settled) {
            settled = true;
            window.clearTimeout(timer);
            resolve();
          }
        };
        const timer = window.setTimeout(finish, 3_000);
        try {
          const req = indexedDB.deleteDatabase(name);
          req.onsuccess = finish;
          req.onerror = finish;
          req.onblocked = (): void => {
            window.setTimeout(finish, 500);
          };
        } catch {
          finish();
        }
      });

    for (const dbName of dbNames) {
      await deleteDbWithTimeout(dbName);
    }
  });
}

export async function openApp(
  page: Page,
  hashRoute: string = ROUTES.home,
  options?: OpenAppOptions,
): Promise<ZeroExternalNetworkGuard | null> {
  const normalizedHash = normalizeHashRoute(hashRoute);
  const guard =
    options?.attachNetworkGuard === false
      ? null
      : await attachZeroExternalNetworkGuard(page);

  const basePrefix = options?.baseUrl ? options.baseUrl.replace(/\/+$/, '') : '';
  const targetUrl = `${basePrefix}/${normalizedHash}`;

  await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });

  if (options?.resetData) {
    await resetBrowserData(page);
    await page.reload({ waitUntil: 'domcontentloaded' });
    const currentHash = await page.evaluate(() => window.location.hash || '#/');
    if (!hashMatchesExpected(currentHash, normalizedHash)) {
      await page.evaluate((nextHash: string) => {
        window.location.hash = nextHash;
      }, normalizedHash);
    }
  }

  await waitForRouteRoot(page, normalizedHash);
  return guard;
}

export async function navigateViaUi(
  page: Page,
  target: UiNavTarget,
): Promise<void> {
  await expect(page.getByTestId('app-shell')).toBeVisible();
  const testId = `nav-${target}`;
  const mobileNav = page.getByTestId('mobile-bottom-nav');
  let targetLocator: Locator;

  if (await mobileNav.isVisible()) {
    const mobileCandidate = mobileNav.locator(`[data-testid="${testId}"]:visible`);
    if ((await mobileCandidate.count()) > 0) {
      targetLocator = mobileCandidate;
    } else {
      targetLocator = page.locator(`[data-testid="${testId}"]:visible`);
    }
  } else {
    targetLocator = page.locator(`[data-testid="${testId}"]:visible`);
  }

  await expect(
    targetLocator.first(),
    `Expected at least 1 visible navigation control for [data-testid="${testId}"]`,
  ).toBeVisible();

  await targetLocator.first().click();

  if (target === 'session') {
    await expect
      .poll(async () => {
        const hash = await page.evaluate(() => window.location.hash || '#/');
        const normalized = normalizeHashRoute(hash);
        return normalized === '#/' || normalized === '#/session';
      })
      .toBe(true);
    await expect(
      page.locator('[data-testid="home-launch-btn"], [data-testid="session-player"]').first(),
    ).toBeVisible();
    return;
  }

  const expectedHash = `#/${target}`;
  await expect
    .poll(async () => {
      const hash = await page.evaluate(() => window.location.hash || '#/');
      return hashMatchesExpected(hash, expectedHash);
    })
    .toBe(true);

  await waitForRouteRoot(page, expectedHash);
}

export async function navigateByHash(page: Page, hashRoute: string): Promise<void> {
  const normalizedHash = normalizeHashRoute(hashRoute);
  const currentUrl = page.url();

  if (!currentUrl.startsWith('http://') && !currentUrl.startsWith('https://')) {
    await page.goto(`/${normalizedHash}`, { waitUntil: 'domcontentloaded' });
  } else {
    await page.evaluate((nextHash: string) => {
      window.location.hash = nextHash;
    }, normalizedHash);
  }

  await expect
    .poll(async () => {
      const hash = await page.evaluate(() => window.location.hash || '#/');
      return hashMatchesExpected(hash, normalizedHash);
    })
    .toBe(true);

  await waitForRouteRoot(page, normalizedHash);
}

export function findDailyScore20Matches(text: string): string[] {
  const matcher = new RegExp(DAILY_SCORE20_REGEX.source, 'giu');
  const matches: string[] = [];
  let result: RegExpExecArray | null = matcher.exec(text);
  while (result !== null) {
    const matchedText = result[0];
    if (matchedText !== undefined && matchedText.trim().length > 0) {
      matches.push(matchedText.trim());
    }
    if (matcher.lastIndex === result.index) {
      matcher.lastIndex += 1;
    }
    result = matcher.exec(text);
  }
  return matches;
}

export async function assertZeroDailyScore20(
  page: Page,
  containerTestId?: string,
  options?: AssertZeroDailyScore20Options,
): Promise<void> {
  const scope = containerTestId
    ? page.getByTestId(containerTestId)
    : page.getByTestId('app-shell');
  await expect(scope).toBeVisible();

  await expect(
    scope.locator('[data-testid="controle-blanc-score20"]:visible'),
    'controle-blanc-score20 must NEVER be visible in daily student scope',
  ).toHaveCount(0);

  await expect(
    scope.locator('[data-testid="parent-score20-estimate"]:visible'),
    'parent-score20-estimate must NEVER be visible in daily student scope',
  ).toHaveCount(0);

  const excludeExercise =
    options?.excludeQuestionPrompt === true || options?.excludeExerciseContent === true;

  const renderedText = await scope.evaluate(
    (rootEl: Element, skipExerciseContent: boolean): string => {
      if (!skipExerciseContent) {
        return rootEl instanceof HTMLElement ? rootEl.innerText : (rootEl.textContent ?? '');
      }

      const excludedSelector = [
        '[data-testid="card-question-prompt"]',
        '[data-testid="card-input-area"]',
        '[data-testid="card-svg-figure"]',
        '[data-testid="paper-model-solution"]',
        '[data-testid="flashcard-back"]',
      ].join(', ');

      const isVisibleNode = (el: Element): boolean => {
        const ownStyle = window.getComputedStyle(el);
        if (ownStyle.display === 'none' || ownStyle.visibility === 'hidden') {
          return false;
        }
        if (ownStyle.display !== 'contents' && el.getClientRects().length === 0) {
          return false;
        }
        let cursor: Element | null = el.parentElement;
        while (cursor !== null) {
          const style = window.getComputedStyle(cursor);
          if (style.display === 'none' || style.visibility === 'hidden') {
            return false;
          }
          if (cursor === rootEl) {
            break;
          }
          cursor = cursor.parentElement;
        }
        return true;
      };

      const getNearestBlockAncestor = (el: Element): Element => {
        let cursor: Element | null = el;
        while (cursor !== null && cursor !== rootEl) {
          const display = window.getComputedStyle(cursor).display;
          if (!display.startsWith('inline') && display !== 'contents') {
            return cursor;
          }
          cursor = cursor.parentElement;
        }
        return rootEl;
      };

      const parts: string[] = [];
      let lastBlockAncestor: Element | null = null;
      let forceNewline = false;
      const walker = document.createTreeWalker(
        rootEl,
        NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
      );
      let current: Node | null = walker.nextNode();
      while (current !== null) {
        if (current.nodeType === Node.ELEMENT_NODE) {
          const element = current as Element;
          if (isVisibleNode(element)) {
            const tag = element.tagName.toUpperCase();
            const display = window.getComputedStyle(element).display;
            if (
              tag === 'BR' ||
              (display !== 'none' && !display.startsWith('inline') && display !== 'contents')
            ) {
              forceNewline = true;
            }
          }
          current = walker.nextNode();
          continue;
        }

        const parent = current.parentElement;
        if (parent !== null) {
          const tag = parent.tagName.toUpperCase();
          const inExcludedTag =
            tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEMPLATE';
          const inExcludedExercise = parent.closest(excludedSelector) !== null;
          if (!inExcludedTag && !inExcludedExercise && isVisibleNode(parent)) {
            const value = current.nodeValue;
            if (value && value.trim().length > 0) {
              const blockAncestor = getNearestBlockAncestor(parent);
              if (parts.length > 0) {
                parts.push(
                  forceNewline || blockAncestor !== lastBlockAncestor ? '\n' : ' ',
                );
              }
              parts.push(value.trim());
              lastBlockAncestor = blockAncestor;
              forceNewline = false;
            }
          }
        }
        current = walker.nextNode();
      }
      return parts.join('');
    },
    excludeExercise,
  );

  const violations = findDailyScore20Matches(renderedText);
  expect(
    violations,
    violations.length > 0
      ? `Forbidden daily "/20" score text found inside [${containerTestId ?? 'app-shell'}]: ${JSON.stringify(violations)}\nExcerpt: ${renderedText.slice(0, 600)}`
      : `Expected zero daily "/20" score text inside [${containerTestId ?? 'app-shell'}]`,
  ).toEqual([]);
}

export async function assertNoHorizontalOverflow(
  page: Page,
  tolerancePx = 1,
): Promise<void> {
  const report = await page.evaluate((tolerance: number) => {
    const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
    const scrollWidth = document.documentElement.scrollWidth;
    const offenders: string[] = [];

    if (scrollWidth > viewportWidth + tolerance) {
      const elements = Array.from(document.querySelectorAll<HTMLElement>('body *'));
      for (const el of elements) {
        if (offenders.length >= 8) {
          break;
        }
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') {
          continue;
        }
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) {
          continue;
        }
        if (rect.right > viewportWidth + tolerance) {
          let clippedByAncestor = false;
          let ancestor = el.parentElement;
          while (ancestor !== null && ancestor !== document.documentElement) {
            const aStyle = window.getComputedStyle(ancestor);
            if (
              aStyle.overflowX === 'hidden' ||
              aStyle.overflowX === 'clip' ||
              aStyle.overflowX === 'auto' ||
              aStyle.overflowX === 'scroll'
            ) {
              if (ancestor.getBoundingClientRect().right <= viewportWidth + tolerance) {
                clippedByAncestor = true;
                break;
              }
            }
            ancestor = ancestor.parentElement;
          }
          if (!clippedByAncestor) {
            const testId = el.getAttribute('data-testid');
            const idPart = el.id ? `#${el.id}` : '';
            const testIdPart = testId ? `[data-testid="${testId}"]` : '';
            offenders.push(
              `${el.tagName.toLowerCase()}${idPart}${testIdPart} (right=${Math.round(rect.right)}px > ${viewportWidth}px)`,
            );
          }
        }
      }
    }

    return { viewportWidth, scrollWidth, offenders };
  }, tolerancePx);

  expect(
    report.scrollWidth,
    `Horizontal overflow detected: scrollWidth=${report.scrollWidth}px > viewportWidth=${report.viewportWidth}px (+${tolerancePx}px).\nOffenders:\n${report.offenders.join('\n') || '(none isolated)'}`,
  ).toBeLessThanOrEqual(report.viewportWidth + tolerancePx);
}

export async function getNotebookToggleState(page: Page): Promise<boolean> {
  const toggle = page.getByTestId('home-notebook-toggle');
  await expect(toggle).toBeVisible();

  const state = await toggle.evaluate((el: Element): boolean | null => {
    const ariaPressed = el.getAttribute('aria-pressed');
    if (ariaPressed === 'true') return true;
    if (ariaPressed === 'false') return false;

    const ariaChecked = el.getAttribute('aria-checked');
    if (ariaChecked === 'true') return true;
    if (ariaChecked === 'false') return false;

    if (el instanceof HTMLInputElement && el.type === 'checkbox') {
      return el.checked;
    }

    const nestedCheckbox = el.querySelector<HTMLInputElement>('input[type="checkbox"]');
    if (nestedCheckbox !== null) {
      return nestedCheckbox.checked;
    }

    const nestedAria = el.querySelector('[aria-pressed], [aria-checked]');
    if (nestedAria !== null) {
      const pressed = nestedAria.getAttribute('aria-pressed');
      if (pressed === 'true') return true;
      if (pressed === 'false') return false;
      const checked = nestedAria.getAttribute('aria-checked');
      if (checked === 'true') return true;
      if (checked === 'false') return false;
    }

    const text = (el instanceof HTMLElement ? el.innerText : (el.textContent ?? '')).trim();
    if (/sans\s+cahier/i.test(text)) return false;
    if (/avec\s+cahier/i.test(text)) return true;

    return null;
  });

  if (state === null) {
    throw new Error(
      'Unable to determine notebook toggle state from [data-testid="home-notebook-toggle"].',
    );
  }

  return state;
}

export async function setNotebookToggle(
  page: Page,
  withNotebook: boolean,
): Promise<boolean> {
  const current = await getNotebookToggleState(page);
  if (current === withNotebook) {
    return current;
  }

  const toggle = page.getByTestId('home-notebook-toggle');
  const tagName = await toggle.evaluate((el) => el.tagName.toUpperCase());

  if (tagName === 'BUTTON' || tagName === 'INPUT' || tagName === 'LABEL') {
    await toggle.click();
  } else {
    const nestedInteractive = toggle
      .locator('button:visible, [role="switch"]:visible, label:visible')
      .first();
    const nestedCheckbox = toggle.locator('input[type="checkbox"]').first();
    if ((await nestedInteractive.count()) > 0) {
      await nestedInteractive.click();
    } else if ((await nestedCheckbox.count()) > 0) {
      await nestedCheckbox.click({ force: true });
    } else {
      await toggle.click();
    }
  }

  await expect.poll(() => getNotebookToggleState(page)).toBe(withNotebook);
  return withNotebook;
}

export async function readInputOrText(locator: Locator): Promise<string> {
  const tagName = await locator.evaluate((el) => el.tagName.toUpperCase());
  if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') {
    return (await locator.inputValue()).trim();
  }

  const nestedField = locator
    .locator(
      'textarea, input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), select',
    )
    .first();
  const nestedVal =
    (await nestedField.count()) > 0
      ? (await nestedField.inputValue().catch(() => '')).trim()
      : '';

  const inner = (await locator.innerText().catch(() => '')).trim();
  if (inner.length > 0) {
    if (nestedVal.length > 0 && !inner.includes(nestedVal)) {
      return `${inner}\n${nestedVal}`;
    }
    return inner;
  }

  if (nestedVal.length > 0) {
    return nestedVal;
  }

  return ((await locator.textContent()) ?? '').trim();
}

export async function setTheme(
  page: Page,
  theme: 'light' | 'dark' | 'system',
): Promise<void> {
  const control = page.getByTestId('settings-theme-select');
  await expect(control).toBeVisible();

  const tagName = await control.evaluate((el) => el.tagName.toUpperCase());
  if (tagName === 'SELECT') {
    const matchingValue = await control.evaluate(
      (selectEl: Element, desired: 'light' | 'dark' | 'system'): string | null => {
        if (!(selectEl instanceof HTMLSelectElement)) {
          return null;
        }
        const labelPatterns: Record<'light' | 'dark' | 'system', RegExp> = {
          light: /light|clair/i,
          dark: /dark|sombre/i,
          system: /system|syst[èe]me|auto/i,
        };
        for (const option of Array.from(selectEl.options)) {
          if (option.value.toLowerCase() === desired) {
            return option.value;
          }
        }
        for (const option of Array.from(selectEl.options)) {
          if (
            labelPatterns[desired].test(option.value) ||
            labelPatterns[desired].test(option.label) ||
            labelPatterns[desired].test(option.textContent ?? '')
          ) {
            return option.value;
          }
        }
        return null;
      },
      theme,
    );

    if (matchingValue === null) {
      throw new Error(`Theme option "${theme}" not found in [data-testid="settings-theme-select"].`);
    }
    await control.selectOption(matchingValue);
    return;
  }

  const labelRegexMap: Record<'light' | 'dark' | 'system', RegExp> = {
    light: /light|clair/i,
    dark: /dark|sombre/i,
    system: /system|syst[èe]me|auto/i,
  };
  const optionButton = control
    .locator('button, input[type="radio"], label')
    .filter({ hasText: labelRegexMap[theme] })
    .first();
  await expect(optionButton).toBeVisible();
  await optionButton.click();
}

export async function isDarkModeActive(page: Page): Promise<boolean> {
  return page.evaluate((): boolean => {
    const root = document.documentElement;
    const body = document.body;
    if (
      root.classList.contains('dark') ||
      body.classList.contains('dark') ||
      root.getAttribute('data-theme') === 'dark' ||
      body.getAttribute('data-theme') === 'dark'
    ) {
      return true;
    }
    if (
      root.classList.contains('light') ||
      body.classList.contains('light') ||
      root.getAttribute('data-theme') === 'light' ||
      body.getAttribute('data-theme') === 'light'
    ) {
      return false;
    }

    const candidates: Array<Element | null> = [
      document.querySelector('[data-testid="app-shell"]'),
      body,
      root,
    ];

    for (const candidate of candidates) {
      if (candidate === null) {
        continue;
      }
      const bg = window.getComputedStyle(candidate).backgroundColor;
      const match =
        /rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:\s*[,/]\s*([\d.]+))?\s*\)/.exec(bg);
      if (!match) {
        continue;
      }
      const alpha = match[4] !== undefined ? Number.parseFloat(match[4]) : 1;
      if (!Number.isFinite(alpha) || alpha === 0) {
        continue;
      }
      const r = Number(match[1] ?? 255);
      const g = Number(match[2] ?? 255);
      const b = Number(match[3] ?? 255);
      const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      return luminance < 90;
    }

    return false;
  });
}

export async function readNumericStat(locator: Locator): Promise<number> {
  const raw = await readInputOrText(locator);
  const match = /-?\d+(?:[.,]\d+)?/.exec(raw);
  if (!match || match[0] === undefined) {
    throw new Error(`Expected numeric stat in locator text, received: "${raw}"`);
  }
  const normalized = match[0].replace(',', '.');
  const parsed = Number.parseFloat(normalized);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Failed to parse finite number from "${raw}"`);
  }
  return parsed;
}

export async function disableWebSpeech(target: Page | BrowserContext): Promise<void> {
  await target.addInitScript(() => {
    try {
      Object.defineProperty(window, 'speechSynthesis', {
        value: undefined,
        configurable: true,
        writable: true,
      });
    } catch {
      // Ignore if non-configurable
    }
    try {
      Object.defineProperty(window, 'SpeechSynthesisUtterance', {
        value: undefined,
        configurable: true,
        writable: true,
      });
    } catch {
      // Ignore if non-configurable
    }
  });
}
