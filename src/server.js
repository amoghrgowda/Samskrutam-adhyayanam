import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createDatabase } from './db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const MAX_BODY_BYTES = 1024 * 1024; // 1 MB

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    totalBytes += chunk.length;
    if (totalBytes > MAX_BODY_BYTES) {
      const err = new Error('Request payload too large.');
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};

  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error('Invalid JSON in request body.');
    err.status = 400;
    throw err;
  }
}

async function serveStaticFile(res, baseDir, relativePath) {
  const resolvedBase = path.resolve(baseDir);
  const safeTarget = path.resolve(resolvedBase, relativePath);
  if (!safeTarget.startsWith(resolvedBase + path.sep) && safeTarget !== resolvedBase) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }

  try {
    const stat = await fs.stat(safeTarget);
    if (!stat.isFile()) {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }
    const ext = path.extname(safeTarget).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const content = await fs.readFile(safeTarget);
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': content.length,
    });
    res.end(content);
  } catch (error) {
    if (error.code === 'ENOENT') {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }
    throw error;
  }
}

function parsePositiveId(rawId) {
  if (!/^\d+$/.test(rawId)) return null;
  const id = Number(rawId);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/**
 * Shared REST handler for independent collections (`/api/phrases` and `/api/sentences`).
 */
async function handleCollectionRoute(req, res, url, pathname, method, repo, spec) {
  const {
    prefix,
    listKey,
    itemKey,
    singularLabel,
    pluralLabel,
    list,
    getRandom,
    create,
    getById,
    update,
    toggleFavorite,
    remove,
  } = spec;

  if (pathname === prefix && method === 'GET') {
    const sort = url.searchParams.get('sort') || 'sanskrit';
    const favoritesOnly = url.searchParams.get('favorites') === '1';
    const category = url.searchParams.get('category') || '';
    const query = url.searchParams.get('q') || '';
    const items = list({ sort, favoritesOnly, category, query });
    sendJson(res, 200, { [listKey]: items, stats: repo.getStats() });
    return true;
  }

  if (pathname === `${prefix}/random` && method === 'GET') {
    const favoritesOnly = url.searchParams.get('favorites') === '1';
    const excludeId = url.searchParams.get('excludeId');
    const item = getRandom({ favoritesOnly, excludeId });
    if (!item) {
      sendJson(res, 404, { error: `No matching ${pluralLabel} available.` });
      return true;
    }
    sendJson(res, 200, { [itemKey]: item, stats: repo.getStats() });
    return true;
  }

  if (pathname === prefix && method === 'POST') {
    const body = await readJsonBody(req);
    const created = create(body);
    sendJson(res, 201, { [itemKey]: created, stats: repo.getStats() });
    return true;
  }

  const favPattern = new RegExp(`^${prefix}/([^/]+)/favorite$`);
  const favoriteMatch = pathname.match(favPattern);
  if (favoriteMatch && (method === 'PATCH' || method === 'POST')) {
    const id = parsePositiveId(favoriteMatch[1]);
    if (!id) {
      sendJson(res, 400, { error: `Invalid ${singularLabel} ID.` });
      return true;
    }
    const body = await readJsonBody(req);
    const explicitValue = typeof body.is_favorite === 'boolean' ? body.is_favorite : undefined;
    const updated = toggleFavorite(id, explicitValue);
    if (!updated) {
      sendJson(res, 404, { error: `${singularLabel} not found.` });
      return true;
    }
    sendJson(res, 200, { [itemKey]: updated, stats: repo.getStats() });
    return true;
  }

  const itemPattern = new RegExp(`^${prefix}/([^/]+)$`);
  const itemMatch = pathname.match(itemPattern);
  if (itemMatch) {
    const id = parsePositiveId(itemMatch[1]);
    if (!id) {
      sendJson(res, 400, { error: `Invalid ${singularLabel} ID.` });
      return true;
    }

    if (method === 'GET') {
      const item = getById(id);
      if (!item) {
        sendJson(res, 404, { error: `${singularLabel} not found.` });
        return true;
      }
      sendJson(res, 200, { [itemKey]: item });
      return true;
    }

    if (method === 'PUT') {
      const body = await readJsonBody(req);
      const updated = update(id, body);
      if (!updated) {
        sendJson(res, 404, { error: `${singularLabel} not found.` });
        return true;
      }
      sendJson(res, 200, { [itemKey]: updated, stats: repo.getStats() });
      return true;
    }

    if (method === 'DELETE') {
      const deleted = remove(id);
      if (!deleted) {
        sendJson(res, 404, { error: `${singularLabel} not found.` });
        return true;
      }
      sendJson(res, 200, { ok: true, stats: repo.getStats() });
      return true;
    }
  }

  return false;
}

/**
 * Creates the HTTP server and SQLite repository.
 */
export function createApp({
  dbPath = process.env.DB_PATH || path.join(ROOT_DIR, 'data', 'samskrutham.db'),
  seed = true,
} = {}) {
  const repo = createDatabase(dbPath, { seed });

  const collections = [
    {
      prefix: '/api/phrases',
      listKey: 'phrases',
      itemKey: 'phrase',
      singularLabel: 'Phrase',
      pluralLabel: 'phrases',
      list: (opts) => repo.listPhrases(opts),
      getRandom: (opts) => repo.getRandomPhrase(opts),
      create: (body) => repo.createPhrase(body),
      getById: (id) => repo.getPhraseById(id),
      update: (id, body) => repo.updatePhrase(id, body),
      toggleFavorite: (id, val) => repo.toggleFavorite(id, val),
      remove: (id) => repo.deletePhrase(id),
    },
    {
      prefix: '/api/sentences',
      listKey: 'sentences',
      itemKey: 'sentence',
      singularLabel: 'Sentence',
      pluralLabel: 'sentences',
      list: (opts) => repo.listSentences(opts),
      getRandom: (opts) => repo.getRandomSentence(opts),
      create: (body) => repo.createSentence(body),
      getById: (id) => repo.getSentenceById(id),
      update: (id, body) => repo.updateSentence(id, body),
      toggleFavorite: (id, val) => repo.toggleSentenceFavorite(id, val),
      remove: (id) => repo.deleteSentence(id),
    },
  ];

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = url.pathname;
      const method = (req.method || 'GET').toUpperCase();

      if (pathname === '/api/health' && method === 'GET') {
        sendJson(res, 200, { ok: true, stats: repo.getStats() });
        return;
      }

      for (const spec of collections) {
        if (await handleCollectionRoute(req, res, url, pathname, method, repo, spec)) {
          return;
        }
      }

      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: 'API endpoint not found.' });
        return;
      }

      if (method === 'GET' || method === 'HEAD') {
        const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
        await serveStaticFile(res, PUBLIC_DIR, rel);
        return;
      }

      sendJson(res, 405, { error: 'Method not allowed.' });
    } catch (error) {
      const status = error.status || 500;
      const message = status >= 500 ? 'Internal server error.' : error.message;
      if (status >= 500) {
        console.error('[server error]', error);
      }
      sendJson(res, status, { error: message });
    }
  });

  return {
    server,
    repo,
    close() {
      return new Promise((resolve) => {
        server.close(() => {
          repo.close();
          resolve();
        });
      });
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '127.0.0.1';
  const app = createApp();

  app.server.listen(port, host, () => {
    const addr = app.server.address();
    console.log(`Samskrutham Adhyayanam running at http://${addr.address}:${addr.port}`);
  });

  const shutdown = async () => {
    await app.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
