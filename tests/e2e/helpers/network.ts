import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { expect } from '@playwright/test';
import type { BrowserContext, ConsoleMessage, Page, Request, Route } from '@playwright/test';

export interface ExternalRequestRecord {
  url: string;
  method: string;
  resourceType: string;
  source: 'route' | 'listener';
}

export interface ZeroExternalNetworkGuardOptions {
  blockExternal?: boolean;
  extraAllowedHosts?: readonly string[];
}

export interface ZeroExternalNetworkGuard {
  getExternalRequests(): readonly ExternalRequestRecord[];
  assertZeroExternalRequests(): void;
  reset(): void;
  detach(): Promise<void>;
}

export interface RuntimeErrorRecord {
  type: 'pageerror' | 'console';
  message: string;
  stack?: string;
}

export interface RuntimeErrorGuardOptions {
  ignoreConsolePatterns?: readonly RegExp[];
}

export interface RuntimeErrorGuard {
  getErrors(): readonly RuntimeErrorRecord[];
  getPageErrors(): readonly string[];
  getConsoleErrors(): readonly string[];
  assertZeroRuntimeErrors(): void;
  reset(): void;
  detach(): void;
}

export interface ServiceWorkerReadyOptions {
  timeoutMs?: number;
  requireController?: boolean;
  requireCache?: boolean;
}

export interface ServiceWorkerReadyStatus {
  supported: boolean;
  registered: boolean;
  scope: string | null;
  state: string | null;
  controlled: boolean;
  cacheNames: string[];
}

export interface LocalServerFixtureOptions {
  cwd?: string;
  host?: string;
  port?: number;
  readyTimeoutMs?: number;
}

export interface LocalServerFixture {
  url: string;
  host: string;
  port: number;
  getStdout(): string;
  getStderr(): string;
  stop(): Promise<void>;
}

const LOCAL_HOSTS = new Set<string>(['127.0.0.1', 'localhost', '::1', '[::1]']);
const ALLOWED_INTERNAL_PROTOCOLS = new Set<string>([
  'data:',
  'about:',
  'chrome-extension:',
]);

function normalizeAllowedHost(entry: string): string | null {
  const trimmed = entry.trim().toLowerCase();
  if (trimmed.length === 0) {
    return null;
  }
  if (trimmed.includes('://')) {
    try {
      return new URL(trimmed).hostname.toLowerCase();
    } catch {
      return null;
    }
  }
  try {
    return new URL(`http://${trimmed}`).hostname.toLowerCase();
  } catch {
    if (trimmed.includes(':') && !trimmed.startsWith('[')) {
      try {
        return new URL(`http://[${trimmed}]`).hostname.toLowerCase();
      } catch {
        return null;
      }
    }
    return null;
  }
}

function isAllowedHttpUrl(
  parsed: URL,
  extraAllowedHosts?: readonly string[],
): boolean {
  const protocol = parsed.protocol.toLowerCase();
  if (protocol !== 'http:' && protocol !== 'https:') {
    return false;
  }

  const hostname = parsed.hostname.toLowerCase();
  if (LOCAL_HOSTS.has(hostname)) {
    return true;
  }

  if (extraAllowedHosts && extraAllowedHosts.length > 0) {
    for (const candidate of extraAllowedHosts) {
      const normalized = normalizeAllowedHost(candidate);
      if (normalized !== null && normalized === hostname) {
        return true;
      }
    }
  }

  return false;
}

export function isLocalOrInternalUrl(
  rawUrl: string,
  extraAllowedHosts?: readonly string[],
): boolean {
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  const protocol = parsed.protocol.toLowerCase();
  if (ALLOWED_INTERNAL_PROTOCOLS.has(protocol)) {
    return true;
  }

  if (protocol === 'blob:') {
    const inner = trimmed.slice('blob:'.length);
    const lowerInner = inner.toLowerCase();
    if (
      inner.length === 0 ||
      lowerInner.startsWith('null') ||
      lowerInner.startsWith('blob:')
    ) {
      return false;
    }
    try {
      const innerUrl = new URL(inner);
      return isAllowedHttpUrl(innerUrl, extraAllowedHosts);
    } catch {
      return false;
    }
  }

  return isAllowedHttpUrl(parsed, extraAllowedHosts);
}

function isClosedTargetError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  return /closed|disposed|not found|destroyed|invalid interceptionid|already handled|crashed|aborted/i.test(
    error.message,
  );
}

export async function attachZeroExternalNetworkGuard(
  target: Page | BrowserContext,
  options?: ZeroExternalNetworkGuardOptions,
): Promise<ZeroExternalNetworkGuard> {
  const blockExternal = options?.blockExternal !== false;
  const extraAllowedHosts = options?.extraAllowedHosts;

  const records: ExternalRequestRecord[] = [];
  const seenRequests = new WeakSet<Request>();
  const recentTimestamps = new Map<string, { ts: number; source: 'route' | 'listener' }>();
  let detached = false;

  const makeKey = (method: string, url: string, resourceType: string): string =>
    `${method}|${resourceType}|${url}`;

  const recordExternal = (
    request: Request,
    source: 'route' | 'listener',
  ): void => {
    const url = request.url();
    const method = request.method();
    const resourceType = request.resourceType();
    const key = makeKey(method, url, resourceType);
    const now = Date.now();

    if (seenRequests.has(request)) {
      const existing = recentTimestamps.get(key);
      if (existing !== undefined && existing.source !== source) {
        recentTimestamps.delete(key);
      }
      return;
    }

    const recent = recentTimestamps.get(key);
    if (recent !== undefined && recent.source !== source && now - recent.ts < 1_000) {
      seenRequests.add(request);
      recentTimestamps.delete(key);
      return;
    }

    seenRequests.add(request);
    recentTimestamps.set(key, { ts: now, source });
    records.push({ url, method, resourceType, source });
  };

  const requestListener = (request: Request): void => {
    if (detached) {
      return;
    }
    const url = request.url();
    if (!isLocalOrInternalUrl(url, extraAllowedHosts)) {
      recordExternal(request, 'listener');
    }
  };

  const routeHandler = async (route: Route): Promise<void> => {
    if (detached) {
      await route.fallback().catch(() => undefined);
      return;
    }

    const request = route.request();
    const url = request.url();
    if (!isLocalOrInternalUrl(url, extraAllowedHosts)) {
      recordExternal(request, 'route');
      try {
        await route.abort('blockedbyclient');
      } catch (error) {
        if (!isClosedTargetError(error)) {
          throw error;
        }
      }
      return;
    }

    try {
      await route.fallback();
    } catch (error) {
      if (!isClosedTargetError(error)) {
        throw error;
      }
    }
  };

  target.on('request', requestListener);
  if (blockExternal) {
    await target.route('**/*', routeHandler);
  }

  return {
    getExternalRequests(): readonly ExternalRequestRecord[] {
      return [...records];
    },
    assertZeroExternalRequests(): void {
      const summary = records
        .map((r) => `[${r.source}] ${r.method} (${r.resourceType}) ${r.url}`)
        .join('\n');
      expect(
        records,
        records.length > 0
          ? `Detected unexpected external network request(s):\n${summary}`
          : 'Expected zero external network requests',
      ).toEqual([]);
    },
    reset(): void {
      records.length = 0;
      recentTimestamps.clear();
    },
    async detach(): Promise<void> {
      if (detached) {
        return;
      }
      detached = true;
      try {
        target.off('request', requestListener);
      } catch (error) {
        if (!isClosedTargetError(error)) {
          throw error;
        }
      }
      if (blockExternal) {
        try {
          await target.unroute('**/*', routeHandler);
        } catch (error) {
          if (!isClosedTargetError(error)) {
            throw error;
          }
        }
      }
    },
  };
}

export function attachRuntimeErrorGuard(
  page: Page,
  options?: RuntimeErrorGuardOptions,
): RuntimeErrorGuard {
  const ignorePatterns = options?.ignoreConsolePatterns ?? [];
  const errors: RuntimeErrorRecord[] = [];
  let detached = false;

  const onPageError = (error: Error): void => {
    if (detached) {
      return;
    }
    const entry: RuntimeErrorRecord = {
      type: 'pageerror',
      message: error.message || String(error),
      ...(error.stack ? { stack: error.stack } : {}),
    };
    errors.push(entry);
  };

  const onConsole = (message: ConsoleMessage): void => {
    if (detached || message.type() !== 'error') {
      return;
    }
    const text = message.text();
    for (const pattern of ignorePatterns) {
      if (pattern.test(text)) {
        return;
      }
    }
    errors.push({
      type: 'console',
      message: text,
    });
  };

  page.on('pageerror', onPageError);
  page.on('console', onConsole);

  return {
    getErrors(): readonly RuntimeErrorRecord[] {
      return [...errors];
    },
    getPageErrors(): readonly string[] {
      return errors.filter((e) => e.type === 'pageerror').map((e) => e.message);
    },
    getConsoleErrors(): readonly string[] {
      return errors.filter((e) => e.type === 'console').map((e) => e.message);
    },
    assertZeroRuntimeErrors(): void {
      const formatted = errors
        .map((e) => `[${e.type}] ${e.message}${e.stack ? `\n${e.stack}` : ''}`)
        .join('\n---\n');
      expect(
        errors,
        errors.length > 0
          ? `Detected unexpected runtime error(s):\n${formatted}`
          : 'Expected zero runtime errors',
      ).toEqual([]);
    },
    reset(): void {
      errors.length = 0;
    },
    detach(): void {
      if (detached) {
        return;
      }
      detached = true;
      page.off('pageerror', onPageError);
      page.off('console', onConsole);
    },
  };
}

interface RawSwSnapshot {
  supported: boolean;
  registered: boolean;
  scope: string | null;
  state: string | null;
  controlled: boolean;
  cacheNames: string[];
  nonEmptyCacheCount: number;
}

async function readServiceWorkerSnapshot(
  page: Page,
  waitMs: number,
): Promise<RawSwSnapshot> {
  return page.evaluate(async (timeoutMs: number): Promise<RawSwSnapshot> => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return {
        supported: false,
        registered: false,
        scope: null,
        state: null,
        controlled: false,
        cacheNames: [],
        nonEmptyCacheCount: 0,
      };
    }

    const readyOrTimeout = await Promise.race<ServiceWorkerRegistration | null>([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => {
        window.setTimeout(() => resolve(null), Math.max(100, timeoutMs));
      }),
    ]);

    const reg =
      readyOrTimeout ?? (await navigator.serviceWorker.getRegistration()) ?? null;
    const worker = reg?.active ?? reg?.waiting ?? reg?.installing ?? null;

    let cacheNames: string[] = [];
    let nonEmptyCacheCount = 0;
    if (typeof caches !== 'undefined') {
      try {
        cacheNames = await caches.keys();
        for (const name of cacheNames) {
          const cache = await caches.open(name);
          const keys = await cache.keys();
          if (keys.length > 0) {
            nonEmptyCacheCount += 1;
          }
        }
      } catch {
        cacheNames = [];
        nonEmptyCacheCount = 0;
      }
    }

    return {
      supported: true,
      registered: reg !== null,
      scope: reg ? reg.scope : null,
      state: worker ? worker.state : null,
      controlled: navigator.serviceWorker.controller !== null,
      cacheNames,
      nonEmptyCacheCount,
    };
  }, waitMs);
}

export async function waitForServiceWorkerReady(
  page: Page,
  options?: ServiceWorkerReadyOptions,
): Promise<ServiceWorkerReadyStatus> {
  const timeoutMs = options?.timeoutMs ?? 15_000;
  const requireController = options?.requireController !== false;
  const requireCache = options?.requireCache !== false;
  const deadline = Date.now() + timeoutMs;

  let snapshot = await readServiceWorkerSnapshot(
    page,
    Math.min(5_000, Math.max(500, deadline - Date.now())),
  );

  if (!snapshot.supported) {
    const status: ServiceWorkerReadyStatus = {
      supported: false,
      registered: false,
      scope: null,
      state: null,
      controlled: false,
      cacheNames: [],
    };
    if (requireController || requireCache) {
      throw new Error('navigator.serviceWorker is not supported in this browser context.');
    }
    return status;
  }

  let controllerReloads = 0;
  const maxControllerReloads = 2;

  while (Date.now() < deadline) {
    const activatedOk = snapshot.registered && snapshot.state === 'activated';
    const controllerOk = !requireController || snapshot.controlled;
    const cacheOk = !requireCache || snapshot.nonEmptyCacheCount > 0;

    if (activatedOk && controllerOk && cacheOk) {
      break;
    }

    // Trigger controller acquisition / reload ONLY after the Service Worker is activated
    if (
      requireController &&
      activatedOk &&
      !snapshot.controlled &&
      controllerReloads < maxControllerReloads &&
      Date.now() < deadline
    ) {
      const remainingForEvent = Math.min(1_500, Math.max(200, deadline - Date.now()));
      const claimed = await page.evaluate(async (waitMs: number): Promise<boolean> => {
        if (navigator.serviceWorker.controller !== null) {
          return true;
        }
        return new Promise<boolean>((resolve) => {
          const timer = window.setTimeout(() => {
            navigator.serviceWorker.removeEventListener('controllerchange', onChange);
            resolve(navigator.serviceWorker.controller !== null);
          }, waitMs);
          const onChange = (): void => {
            window.clearTimeout(timer);
            navigator.serviceWorker.removeEventListener('controllerchange', onChange);
            resolve(true);
          };
          navigator.serviceWorker.addEventListener('controllerchange', onChange);
        });
      }, remainingForEvent);

      if (!claimed && Date.now() < deadline) {
        controllerReloads += 1;
        await page.reload({ waitUntil: 'domcontentloaded' });
      }
      snapshot = await readServiceWorkerSnapshot(
        page,
        Math.min(3_000, Math.max(300, deadline - Date.now())),
      );
      continue;
    }

    await new Promise<void>((resolve) => {
      setTimeout(resolve, 200);
    });
    snapshot = await readServiceWorkerSnapshot(
      page,
      Math.min(2_000, Math.max(200, deadline - Date.now())),
    );
  }

  const status: ServiceWorkerReadyStatus = {
    supported: snapshot.supported,
    registered: snapshot.registered,
    scope: snapshot.scope,
    state: snapshot.state,
    controlled: snapshot.controlled,
    cacheNames: snapshot.cacheNames,
  };

  if (requireController && (!status.registered || !status.controlled)) {
    throw new Error(
      `Service Worker did not become controlling within ${timeoutMs}ms: ${JSON.stringify(status)}`,
    );
  }

  if (requireCache && snapshot.nonEmptyCacheCount === 0) {
    throw new Error(
      `Service Worker cache remained empty within ${timeoutMs}ms: ${JSON.stringify(status)}`,
    );
  }

  return status;
}

const KNOWN_FORBIDDEN_ASSET_HOST_PATTERNS: readonly RegExp[] = [
  /(?:^|\.)fonts\.googleapis\.com$/i,
  /(?:^|\.)fonts\.gstatic\.com$/i,
  /(?:^|\.)cdn\./i,
  /(?:^|\.)unpkg\.com$/i,
  /(?:^|\.)jsdelivr\.net$/i,
  /(?:^|\.)cdnjs\.cloudflare\.com$/i,
];

const KNOWN_FORBIDDEN_ASSET_SUBSTRING_REGEX =
  /fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com/i;

function extractEffectiveHostname(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol.toLowerCase() === 'blob:') {
      const inner = rawUrl.trim().slice('blob:'.length);
      return new URL(inner).hostname.toLowerCase();
    }
    return parsed.hostname.toLowerCase();
  } catch {
    return null;
  }
}

function extractCssUrls(cssText: string): string[] {
  const urls: string[] = [];
  const urlPattern = /url\(\s*(?:"([^"]+)"|'([^']+)'|([^)"'\s]+))\s*\)/gi;
  let match: RegExpExecArray | null = urlPattern.exec(cssText);
  while (match !== null) {
    const raw = match[1] ?? match[2] ?? match[3];
    if (raw !== undefined && raw.trim().length > 0) {
      urls.push(raw.trim());
    }
    match = urlPattern.exec(cssText);
  }

  const importPattern = /@import\s+(?:"([^"]+)"|'([^']+)')/gi;
  let importMatch: RegExpExecArray | null = importPattern.exec(cssText);
  while (importMatch !== null) {
    const raw = importMatch[1] ?? importMatch[2];
    if (raw !== undefined && raw.trim().length > 0) {
      urls.push(raw.trim());
    }
    importMatch = importPattern.exec(cssText);
  }
  return urls;
}

export async function assertNoGoogleFontsOrExternalAssets(page: Page): Promise<void> {
  const collected = await page.evaluate(() => {
    const baseHref = window.location.href;
    const items: Array<{ source: string; rawUrl: string; resolvedUrl: string }> = [];

    const pushUrl = (source: string, rawUrl: string | null): void => {
      if (!rawUrl || rawUrl.trim().length === 0) {
        return;
      }
      const trimmed = rawUrl.trim();
      let resolvedUrl = trimmed;
      try {
        resolvedUrl = new URL(trimmed, baseHref).href;
      } catch {
        resolvedUrl = trimmed;
      }
      items.push({ source, rawUrl: trimmed, resolvedUrl });
    };

    for (const link of Array.from(document.querySelectorAll('link[href]'))) {
      pushUrl(`link[rel="${link.getAttribute('rel') ?? ''}"]`, link.getAttribute('href'));
    }
    for (const script of Array.from(document.querySelectorAll('script[src]'))) {
      pushUrl('script[src]', script.getAttribute('src'));
    }
    for (const img of Array.from(document.querySelectorAll('img[src]'))) {
      pushUrl('img[src]', img.getAttribute('src'));
    }
    for (const iframe of Array.from(document.querySelectorAll('iframe[src]'))) {
      pushUrl('iframe[src]', iframe.getAttribute('src'));
    }

    const cssSnippets: Array<{ source: string; cssText: string; base: string }> = [];

    for (const styleEl of Array.from(document.querySelectorAll('style'))) {
      if (styleEl.textContent) {
        cssSnippets.push({
          source: 'inline-style',
          cssText: styleEl.textContent,
          base: baseHref,
        });
      }
    }

    for (const styledEl of Array.from(document.querySelectorAll('[style]'))) {
      const styleAttr = styledEl.getAttribute('style');
      if (styleAttr && styleAttr.trim().length > 0) {
        cssSnippets.push({
          source: 'style-attr',
          cssText: styleAttr,
          base: baseHref,
        });
      }
    }

    for (const sheet of Array.from(document.styleSheets)) {
      if (sheet.href) {
        pushUrl('styleSheet.href', sheet.href);
      }
      try {
        const rules = Array.from(sheet.cssRules);
        for (const rule of rules) {
          if ('href' in rule && typeof (rule as CSSImportRule).href === 'string') {
            pushUrl('@import', (rule as CSSImportRule).href);
          }
          if (rule.cssText.includes('url(') || rule.cssText.includes('@import')) {
            cssSnippets.push({
              source: sheet.href ? `cssRule(${sheet.href})` : 'cssRule(inline)',
              cssText: rule.cssText,
              base: sheet.href ?? baseHref,
            });
          }
        }
      } catch {
        if (sheet.href) {
          pushUrl('styleSheet.inaccessible', sheet.href);
        }
      }
    }

    return { items, cssSnippets };
  });

  const violations: string[] = [];

  const inspectUrl = (source: string, rawUrl: string, baseForResolve?: string): void => {
    if (rawUrl.startsWith('#')) {
      return;
    }
    let resolved = rawUrl;
    if (baseForResolve) {
      try {
        resolved = new URL(rawUrl, baseForResolve).href;
      } catch {
        resolved = rawUrl;
      }
    }

    const effectiveHost = extractEffectiveHostname(resolved);
    const hasForbiddenHost =
      (effectiveHost !== null &&
        KNOWN_FORBIDDEN_ASSET_HOST_PATTERNS.some((pattern) => pattern.test(effectiveHost))) ||
      KNOWN_FORBIDDEN_ASSET_SUBSTRING_REGEX.test(resolved);

    if (!isLocalOrInternalUrl(resolved) || hasForbiddenHost) {
      const reason = hasForbiddenHost ? ' (forbidden font/CDN host)' : '';
      violations.push(`${source}${reason}: ${resolved}`);
    }
  };

  for (const item of collected.items) {
    inspectUrl(item.source, item.resolvedUrl);
  }

  for (const snippet of collected.cssSnippets) {
    for (const cssUrl of extractCssUrls(snippet.cssText)) {
      inspectUrl(snippet.source, cssUrl, snippet.base);
    }
  }

  expect(
    violations,
    violations.length > 0
      ? `Found external or forbidden font/asset reference(s):\n${violations.join('\n')}`
      : 'Expected zero Google Fonts or external DOM/CSS assets',
  ).toEqual([]);
}

export async function assertPwaManifestAvailable(
  page: Page,
): Promise<{ manifestUrl: string; manifest: Record<string, unknown> }> {
  const manifestHref = await page.evaluate((): string | null => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (!link) {
      return null;
    }
    const rawHref = link.getAttribute('href');
    if (!rawHref) {
      return null;
    }
    return new URL(rawHref, window.location.href).href;
  });

  expect(manifestHref, 'Expected <link rel="manifest"> in document head').not.toBeNull();
  const manifestUrl = manifestHref as string;
  expect(
    isLocalOrInternalUrl(manifestUrl),
    `Expected local manifest URL, got: ${manifestUrl}`,
  ).toBe(true);

  const fetchResult = await page.evaluate(
    async (url: string): Promise<{ ok: boolean; status: number; body: string }> => {
      const response = await fetch(url);
      const body = await response.text();
      return { ok: response.ok, status: response.status, body };
    },
    manifestUrl,
  );

  expect(
    fetchResult.ok,
    `Manifest fetch failed with HTTP ${fetchResult.status} at ${manifestUrl}`,
  ).toBe(true);

  let parsed: unknown;
  try {
    parsed = JSON.parse(fetchResult.body) as unknown;
  } catch (error) {
    throw new Error(
      `PWA manifest at ${manifestUrl} is not valid JSON: ${String(error)}`,
    );
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(`PWA manifest at ${manifestUrl} must be a JSON object.`);
  }

  const manifest = parsed as Record<string, unknown>;
  const name = manifest['name'];
  const shortName = manifest['short_name'];
  expect(
    (typeof name === 'string' && name.trim().length > 0) ||
      (typeof shortName === 'string' && shortName.trim().length > 0),
    'PWA manifest must define non-empty name or short_name',
  ).toBe(true);

  const icons = manifest['icons'];
  if (Array.isArray(icons)) {
    for (const icon of icons) {
      if (typeof icon === 'object' && icon !== null) {
        const iconSrc = (icon as Record<string, unknown>)['src'];
        if (typeof iconSrc === 'string') {
          const resolvedIcon = new URL(iconSrc, manifestUrl).href;
          expect(
            isLocalOrInternalUrl(resolvedIcon),
            `Manifest icon must be local, got: ${resolvedIcon}`,
          ).toBe(true);
        }
      }
    }
  }

  return { manifestUrl, manifest };
}

export async function setOfflineMode(
  context: BrowserContext,
  offline: boolean,
): Promise<void> {
  await context.setOffline(offline);
}

export async function withOfflineContext<T>(
  context: BrowserContext,
  fn: () => Promise<T>,
): Promise<T> {
  await context.setOffline(true);
  try {
    return await fn();
  } finally {
    await context.setOffline(false);
  }
}

async function allocateFreePort(host: string): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once('error', (error) => {
      reject(error);
    });
    server.listen({ host, port: 0 }, () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        server.close(() => {
          reject(new Error('Failed to allocate ephemeral TCP port.'));
        });
        return;
      }
      const allocatedPort = address.port;
      server.close((closeErr) => {
        if (closeErr) {
          reject(closeErr);
        } else {
          resolve(allocatedPort);
        }
      });
    });
  });
}

async function waitForChildExit(child: ChildProcess, timeoutMs: number): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return true;
  }
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      child.off('exit', onExit);
      resolve(false);
    }, timeoutMs);
    const onExit = (): void => {
      clearTimeout(timer);
      child.off('exit', onExit);
      resolve(true);
    };
    child.once('exit', onExit);
  });
}

function sendGroupSignal(child: ChildProcess, signal: NodeJS.Signals): void {
  const pid = child.pid;
  if (pid !== undefined) {
    try {
      process.kill(-pid, signal);
      return;
    } catch {
      // Fall back to direct child kill when process group is already gone
    }
  }
  try {
    child.kill(signal);
  } catch {
    // Ignore ESRCH if process already exited
  }
}

async function isTcpPortOpen(host: string, port: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const socket = net.createConnection({ host, port });
    let settled = false;
    const finish = (open: boolean): void => {
      if (!settled) {
        settled = true;
        socket.destroy();
        resolve(open);
      }
    };
    socket.setTimeout(500);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

export async function startLocalServerFixture(
  options?: LocalServerFixtureOptions,
): Promise<LocalServerFixture> {
  const cwd = options?.cwd ?? process.cwd();
  const host = options?.host ?? '127.0.0.1';
  if (options?.port !== undefined && (await isTcpPortOpen(host, options.port))) {
    throw new Error(
      `Cannot start local server fixture: ${host}:${options.port} is already accepting connections.`,
    );
  }
  const port = options?.port ?? (await allocateFreePort(host));
  const readyTimeoutMs = options?.readyTimeoutMs ?? 15_000;
  const scriptPath = path.join(cwd, 'scripts', 'serve-local.mjs');
  const url = `http://${host}:${port}`;

  let stdout = '';
  let stderr = '';
  const procState: { spawnError: Error | null } = { spawnError: null };
  let stopped = false;

  const child = spawn(process.execPath, [scriptPath], {
    cwd,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      HOST: host,
      PORT: String(port),
    },
  });

  child.stdout?.on('data', (chunk: unknown) => {
    stdout += String(chunk);
  });
  child.stderr?.on('data', (chunk: unknown) => {
    stderr += String(chunk);
  });
  child.once('error', (error: Error) => {
    procState.spawnError = error;
  });

  const stop = async (): Promise<void> => {
    if (stopped) {
      return;
    }
    stopped = true;
    if (child.exitCode !== null || child.signalCode !== null) {
      return;
    }
    sendGroupSignal(child, 'SIGTERM');
    const exitedGracefully = await waitForChildExit(child, 3_000);
    if (!exitedGracefully) {
      sendGroupSignal(child, 'SIGKILL');
      await waitForChildExit(child, 1_500);
    }
  };

  const deadline = Date.now() + readyTimeoutMs;
  let ready = false;
  let lastProbeError = '';

  try {
    while (Date.now() < deadline) {
      if (procState.spawnError !== null) {
        throw new Error(
          `Failed to spawn local server (${scriptPath}): ${procState.spawnError.message}\nstdout:\n${stdout}\nstderr:\n${stderr}`,
        );
      }
      if (child.exitCode !== null || child.signalCode !== null) {
        throw new Error(
          `Local server exited prematurely (code=${String(child.exitCode)}, signal=${String(child.signalCode)}).\nstdout:\n${stdout}\nstderr:\n${stderr}`,
        );
      }

      try {
        const response = await fetch(`${url}/`, {
          signal: AbortSignal.timeout(1_500),
        });
        const status = response.status;
        await response.body?.cancel().catch(() => undefined);
        if (status === 200) {
          ready = true;
          break;
        }
        lastProbeError = `HTTP ${status}`;
      } catch (error) {
        lastProbeError = error instanceof Error ? error.message : String(error);
      }

      await new Promise<void>((resolve) => {
        setTimeout(resolve, 150);
      });
    }

    if (!ready) {
      throw new Error(
        `Local server at ${url}/ did not return HTTP 200 within ${readyTimeoutMs}ms (last probe: ${lastProbeError}).\nstdout:\n${stdout}\nstderr:\n${stderr}`,
      );
    }

    const probeConfirmedAt = Date.now();
    if (stdout.trim().length === 0) {
      const silentBootDeadline = probeConfirmedAt + 500;
      while (
        Date.now() < silentBootDeadline &&
        stdout.trim().length === 0 &&
        procState.spawnError === null &&
        child.exitCode === null &&
        child.signalCode === null
      ) {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 50);
        });
      }
    }

    if (
      procState.spawnError === null &&
      child.exitCode === null &&
      child.signalCode === null
    ) {
      const remainingMinGrace = 120 - (Date.now() - probeConfirmedAt);
      if (remainingMinGrace > 0) {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, remainingMinGrace);
        });
      }
    }

    if (
      procState.spawnError !== null ||
      child.exitCode !== null ||
      child.signalCode !== null
    ) {
      throw new Error(
        `Local server probe reached ${url}/, but spawned child did not remain running (code=${String(child.exitCode)}, signal=${String(child.signalCode)}, spawnError=${procState.spawnError?.message ?? 'none'}). Another process may already be bound to ${host}:${port}.\nstdout:\n${stdout}\nstderr:\n${stderr}`,
      );
    }
  } catch (error) {
    await stop();
    throw error;
  }

  return {
    url,
    host,
    port,
    getStdout(): string {
      return stdout;
    },
    getStderr(): string {
      return stderr;
    },
    stop,
  };
}
