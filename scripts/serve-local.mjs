import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const NO_CACHE_FILES = new Set([
  'index.html',
  'sw.js',
  'registerSW.js',
  'manifest.webmanifest',
]);

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
};

const distDir = path.resolve(fileURLToPath(new URL('../dist', import.meta.url)));
const indexPath = path.join(distDir, 'index.html');

const host = process.env.HOST || '127.0.0.1';
let port = 4173;
if (process.env.PORT !== undefined) {
  const rawPort = process.env.PORT.trim();
  if (!/^\d+$/.test(rawPort)) {
    console.error(
      `Invalid PORT value: "${process.env.PORT}". Expected a decimal integer between 0 and 65535.`,
    );
    process.exit(1);
  }
  port = Number(rawPort);
  if (!Number.isSafeInteger(port) || port < 0 || port > 65535) {
    console.error(
      `Invalid PORT value: "${process.env.PORT}". Expected a decimal integer between 0 and 65535.`,
    );
    process.exit(1);
  }
}

let realDistDir;
try {
  await fs.access(indexPath);
  realDistDir = await fs.realpath(distDir);
} catch {
  console.error(`Missing built bundle at ${indexPath}. Run "npm run build" before starting the local server.`);
  process.exit(1);
}

function sendText(res, statusCode, body, extraHeaders = {}, method = 'GET') {
  const payload = Buffer.from(body, 'utf8');
  res.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': String(payload.byteLength),
    ...extraHeaders,
  });
  if (method === 'HEAD') {
    res.end();
  } else {
    res.end(payload);
  }
}

function cacheControlFor(relPath) {
  const normalized = relPath.replace(/\\/g, '/');
  const base = path.posix.basename(normalized);
  if (NO_CACHE_FILES.has(base)) {
    return 'no-cache';
  }
  if (normalized.startsWith('assets/') || normalized.startsWith('/assets/')) {
    return 'public, max-age=31536000, immutable';
  }
  return 'no-cache';
}

function isContained(parentDir, targetPath) {
  return targetPath === parentDir || targetPath.startsWith(parentDir + path.sep);
}

async function sendFile(res, method, filePath, relPath) {
  const realFile = await fs.realpath(filePath);
  if (!isContained(realDistDir, realFile)) {
    sendText(res, 403, 'Forbidden', {}, method);
    return;
  }

  const stat = await fs.stat(realFile);
  if (!stat.isFile()) {
    sendText(res, 404, 'Not Found', {}, method);
    return;
  }

  const ext = path.extname(realFile).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const headers = {
    ...SECURITY_HEADERS,
    'Content-Type': contentType,
    'Content-Length': String(stat.size),
    'Cache-Control': cacheControlFor(relPath),
  };

  if (method === 'HEAD') {
    res.writeHead(200, headers);
    res.end();
    return;
  }

  const data = await fs.readFile(realFile);
  res.writeHead(200, headers);
  res.end(data);
}

function extractSafePathname(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0) {
    return { status: 400, error: 'Bad Request' };
  }

  // Strip query string and fragment before URL normalization so raw '..' is never silently collapsed.
  const withoutFragment = rawUrl.split('#')[0] ?? '/';
  const rawPathname = withoutFragment.split('?')[0] ?? '/';

  if (!rawPathname.startsWith('/')) {
    return { status: 400, error: 'Bad Request' };
  }

  // Block raw or percent-encoded NUL bytes and backslashes.
  if (
    rawPathname.includes('\0') ||
    /%00/i.test(rawPathname) ||
    rawPathname.includes('\\') ||
    /%5c/i.test(rawPathname)
  ) {
    return { status: 400, error: 'Bad Request' };
  }

  // Block raw '..' path segments before decode.
  if (rawPathname.split('/').some((seg) => seg === '..')) {
    return { status: 403, error: 'Forbidden' };
  }

  let decoded;
  try {
    decoded = decodeURIComponent(rawPathname);
  } catch {
    return { status: 400, error: 'Bad Request' };
  }

  // Re-check decoded path for NUL, backslashes, or '..' segments (catches %2e%2e, %2e., etc.).
  if (decoded.includes('\0') || decoded.includes('\\')) {
    return { status: 400, error: 'Bad Request' };
  }
  if (decoded.split('/').some((seg) => seg === '..')) {
    return { status: 403, error: 'Forbidden' };
  }

  return { status: 200, pathname: decoded };
}

const server = http.createServer(async (req, res) => {
  const method = req.method || 'GET';
  try {
    if (method !== 'GET' && method !== 'HEAD') {
      sendText(res, 405, 'Method Not Allowed', { Allow: 'GET, HEAD' }, method);
      return;
    }

    const parsed = extractSafePathname(req.url ?? '/');
    if (parsed.status !== 200 || parsed.pathname === undefined) {
      sendText(res, parsed.status, parsed.error || 'Bad Request', {}, method);
      return;
    }

    const decodedPath = parsed.pathname;
    const candidate = path.resolve(distDir, '.' + decodedPath);
    if (!isContained(distDir, candidate)) {
      sendText(res, 403, 'Forbidden', {}, method);
      return;
    }

    let targetPath = candidate;
    let exists = false;
    let trailingSlashOnFile = false;
    try {
      const stat = await fs.stat(candidate);
      if (stat.isDirectory()) {
        const dirIndex = path.join(candidate, 'index.html');
        const idxStat = await fs.stat(dirIndex);
        if (idxStat.isFile()) {
          targetPath = dirIndex;
          exists = true;
        }
      } else if (stat.isFile()) {
        if (decodedPath.endsWith('/') && decodedPath !== '/') {
          trailingSlashOnFile = true;
        } else {
          exists = true;
        }
      }
    } catch {
      exists = false;
    }

    if (trailingSlashOnFile) {
      sendText(res, 404, 'Not Found', {}, method);
      return;
    }

    if (exists) {
      const relPath = path.relative(distDir, targetPath);
      await sendFile(res, method, targetPath, relPath);
      return;
    }

    // Missing file with an asset extension returns 404; extensionless navigation routes fall back to SPA index.html.
    if (path.extname(decodedPath) !== '') {
      sendText(res, 404, 'Not Found', {}, method);
      return;
    }

    await sendFile(res, method, indexPath, 'index.html');
  } catch (err) {
    console.error('Server error:', err);
    if (!res.headersSent) {
      sendText(res, 500, 'Internal Server Error', {}, method);
    } else {
      res.end();
    }
  }
});

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  const failsafe = setTimeout(() => process.exit(0), 2000);
  failsafe.unref();
  server.close(() => {
    clearTimeout(failsafe);
    process.exit(0);
  });
  if (typeof server.closeAllConnections === 'function') {
    server.closeAllConnections();
  }
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.on('error', (err) => {
  const code = err && typeof err === 'object' && 'code' in err ? String(err.code) : 'UNKNOWN';
  const message = err instanceof Error ? err.message : String(err);
  if (code === 'EADDRINUSE') {
    console.error(`Failed to bind ${host}:${port} — address already in use (EADDRINUSE).`);
  } else if (code === 'EACCES') {
    console.error(`Failed to bind ${host}:${port} — permission denied (EACCES).`);
  } else {
    console.error(`Failed to start server on ${host}:${port} (${code}): ${message}`);
  }
  process.exit(1);
});

server.listen(port, host, () => {
  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr !== null ? addr.port : port;
  const displayHost = host.includes(':') ? `[${host}]` : host;
  console.log(`Cap 4e local server ready at http://${displayHost}:${actualPort}`);
});
