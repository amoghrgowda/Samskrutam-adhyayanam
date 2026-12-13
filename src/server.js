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
 * Creates the HTTP server and SQLite repository.
 */
export function createApp({
  dbPath = process.env.DB_PATH || path.join(ROOT_DIR, 'data', 'samskrutham.db'),
  seed = true,
} = {}) {
  const repo = createDatabase(dbPath, { seed });

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = url.pathname;
      const method = (req.method || 'GET').toUpperCase();

      // API Routes
      if (pathname === '/api/health' && method === 'GET') {
        sendJson(res, 200, { ok: true, stats: repo.getStats() });
        return;
      }

      if (pathname === '/api/phrases' && method === 'GET') {
        const sort = url.searchParams.get('sort') || 'sanskrit';
        const favoritesOnly = url.searchParams.get('favorites') === '1';
        const query = url.searchParams.get('q') || '';
        const phrases = repo.listPhrases({ sort, favoritesOnly, query });
        sendJson(res, 200, {
          phrases,
          stats: repo.getStats(),
        });
        return;
      }

      if (pathname === '/api/phrases/random' && method === 'GET') {
        const favoritesOnly = url.searchParams.get('favorites') === '1';
        const excludeId = url.searchParams.get('excludeId');
        const phrase = repo.getRandomPhrase({ favoritesOnly, excludeId });
        if (!phrase) {
          sendJson(res, 404, { error: 'No matching phrases available.' });
          return;
        }
        sendJson(res, 200, { phrase, stats: repo.getStats() });
        return;
      }

      if (pathname === '/api/phrases' && method === 'POST') {
        const body = await readJsonBody(req);
        const created = repo.createPhrase(body);
        sendJson(res, 201, { phrase: created, stats: repo.getStats() });
        return;
      }

      const favoriteMatch = pathname.match(/^\/api\/phrases\/([^/]+)\/favorite$/);
      if (favoriteMatch && (method === 'PATCH' || method === 'POST')) {
        const id = parsePositiveId(favoriteMatch[1]);
        if (!id) {
          sendJson(res, 400, { error: 'Invalid phrase ID.' });
          return;
        }
        const body = await readJsonBody(req);
        const explicitValue =
          typeof body.is_favorite === 'boolean' ? body.is_favorite : undefined;
        const updated = repo.toggleFavorite(id, explicitValue);
        if (!updated) {
          sendJson(res, 404, { error: 'Phrase not found.' });
          return;
        }
        sendJson(res, 200, { phrase: updated, stats: repo.getStats() });
        return;
      }

      const itemMatch = pathname.match(/^\/api\/phrases\/([^/]+)$/);
      if (itemMatch) {
        const id = parsePositiveId(itemMatch[1]);
        if (!id) {
          sendJson(res, 400, { error: 'Invalid phrase ID.' });
          return;
        }

        if (method === 'GET') {
          const phrase = repo.getPhraseById(id);
          if (!phrase) {
            sendJson(res, 404, { error: 'Phrase not found.' });
            return;
          }
          sendJson(res, 200, { phrase });
          return;
        }

        if (method === 'PUT') {
          const body = await readJsonBody(req);
          const updated = repo.updatePhrase(id, body);
          if (!updated) {
            sendJson(res, 404, { error: 'Phrase not found.' });
            return;
          }
          sendJson(res, 200, { phrase: updated, stats: repo.getStats() });
          return;
        }

        if (method === 'DELETE') {
          const deleted = repo.deletePhrase(id);
          if (!deleted) {
            sendJson(res, 404, { error: 'Phrase not found.' });
            return;
          }
          sendJson(res, 200, { ok: true, stats: repo.getStats() });
          return;
        }
      }

      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: 'API endpoint not found.' });
        return;
      }

      // Static frontend assets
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
