// Serves the staged site (.output/site, from `pnpm build:site`). No Cloudflare credentials.
// Routing matches Cloudflare html_handling "auto-trailing-slash":
// /start.html redirects to /start, and /start serves start.html, so the
// pages' relative CSS and font links keep working. Directory indexes use /docs/.
// A path that names nothing is a 404 as it stands, trailing slash or not.

import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// SITE_DIR serves another staged copy, e.g. one a test wrote with `stage-site.mjs --out`.
const root = process.env.SITE_DIR
  ? resolve(process.env.SITE_DIR)
  : fileURLToPath(new URL('../.output/site/', import.meta.url));
const rootDir = resolve(root);
if (!existsSync(join(rootDir, 'index.html'))) {
  process.stderr.write(`site:dev: nothing staged at ${rootDir}. Run pnpm build:site first.\n`);
  process.exit(1);
}
const host = '127.0.0.1';
const port = Number(process.env.PORT ?? 4173);

const types = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

function inside(rel) {
  const full = resolve(rootDir, rel);
  if (full === rootDir || full.startsWith(rootDir + sep)) return full;
  return null;
}

async function isFile(path) {
  if (!path) return false;
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

const server = createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { allow: 'GET, HEAD' });
    res.end();
    return;
  }

  let url;
  try {
    url = new URL(req.url ?? '/', `http://${host}`);
  } catch {
    await send(res, 400, null);
    return;
  }

  const search = url.search;
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    await sendMissing(res);
    return;
  }

  // Directory indexes retain a trailing slash, matching Cloudflare assets.
  const indexPath = pathname.replace(/^\/+|\/+$/g, '').replace(/\/index(?:\.html)?$/, '');
  if (indexPath && await isFile(inside(`${indexPath}/index.html`))) {
    if (pathname !== `/${indexPath}/`) {
      redirect(res, `/${indexPath}/` + search);
      return;
    }
    await sendFile(res, inside(`${indexPath}/index.html`), 200);
    return;
  }

  // /docs/checks/ goes to /docs/checks only when that page exists; anything else is missing.
  if (pathname.length > 1 && pathname.endsWith('/')) {
    const bare = pathname.replace(/\/+$/, '');
    if (bare && await isFile(inside(`${bare.slice(1)}.html`))) redirect(res, bare + search);
    else await sendMissing(res);
    return;
  }

  if (pathname === '/' || pathname === '/index' || pathname === '/index.html') {
    if (pathname !== '/') {
      redirect(res, '/' + search);
      return;
    }
    await sendFile(res, inside('index.html'), 200);
    return;
  }

  const rel = pathname.replace(/^\/+/, '');
  if (pathname.endsWith('.html')) {
    const html = inside(rel);
    if (await isFile(html)) {
      redirect(res, pathname.slice(0, -'.html'.length) + search);
      return;
    }
    await sendMissing(res);
    return;
  }

  const exact = inside(rel);
  if (await isFile(exact)) {
    await sendFile(res, exact, 200);
    return;
  }

  if (!extname(pathname)) {
    const html = inside(`${rel}.html`);
    if (await isFile(html)) {
      await sendFile(res, html, 200);
      return;
    }
  }

  await sendMissing(res);
});

function redirect(res, location) {
  res.writeHead(307, { location });
  res.end();
}

async function sendMissing(res) {
  const missing = inside('404.html');
  if (await isFile(missing)) {
    await sendFile(res, missing, 404);
    return;
  }
  await send(res, 404, 'Not found');
}

async function sendFile(res, path, status) {
  if (!path) {
    send(res, 404, 'Not found');
    return;
  }
  try {
    const body = await readFile(path);
    send(res, status, body, types[extname(path)] ?? 'application/octet-stream');
  } catch {
    if (!res.headersSent) send(res, 404, 'Not found');
  }
}

function send(res, status, body, contentType = 'text/plain; charset=utf-8') {
  const payload = body ?? '';
  const length = Buffer.isBuffer(payload) ? payload.length : Buffer.byteLength(payload);
  res.writeHead(status, {
    'content-type': contentType,
    'content-length': length,
    'cache-control': 'no-store',
  });
  res.end(res.req?.method === 'HEAD' ? undefined : payload);
}

server.listen(port, host, () => {
  const address = server.address();
  const url = `http://${host}:${address.port}`;
  process.stdout.write(`GRAMMARFREE_SITE_URL=${url}\n`);
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    process.stderr.write(`site:dev: ${host}:${port} is already in use.\n`);
  } else {
    process.stderr.write(`site:dev: ${error.message}\n`);
  }
  process.exit(1);
});
