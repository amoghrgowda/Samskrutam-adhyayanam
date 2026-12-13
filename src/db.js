import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { sortPhrases } from '../public/shared/transliterate.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SEED_FILE_PATH = path.resolve(__dirname, '../public/data/phrases.json');

function loadSeedPhrases() {
  const raw = fs.readFileSync(SEED_FILE_PATH, 'utf8');
  return JSON.parse(raw);
}

const REQUIRED_FIELDS = [
  ['word_devanagari', 'Sanskrit word (Devanagari)'],
  ['meaning_english', 'Meaning of the word'],
  ['example_devanagari', 'Example sentence/usage (Devanagari)'],
  ['word_kannada', 'Kannada transliteration of the word'],
  ['meaning_kannada', 'Kannada meaning / transliteration'],
  ['example_kannada', 'Kannada transliteration of the example sentence'],
];

function serializeRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    word_devanagari: row.word_devanagari,
    meaning_english: row.meaning_english,
    example_devanagari: row.example_devanagari,
    word_kannada: row.word_kannada,
    meaning_kannada: row.meaning_kannada,
    example_kannada: row.example_kannada,
    is_favorite: Boolean(row.is_favorite),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/**
 * Validates and normalizes an incoming phrase payload.
 * Throws an Error with `.status = 400` if required fields are missing or invalid.
 */
export function validatePhraseInput(payload) {
  if (!payload || typeof payload !== 'object') {
    const err = new Error('Request body must be a JSON object.');
    err.status = 400;
    throw err;
  }

  const cleaned = {};
  const missing = [];

  for (const [key, label] of REQUIRED_FIELDS) {
    const raw = payload[key];
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (!value) {
      missing.push(label);
    }
    cleaned[key] = value;
  }

  if (missing.length > 0) {
    const err = new Error(`Missing required fields: ${missing.join(', ')}`);
    err.status = 400;
    err.missingFields = missing;
    throw err;
  }

  cleaned.is_favorite = payload.is_favorite ? 1 : 0;
  return cleaned;
}

/**
 * Opens the SQLite database, ensures schema exists, seeds initial words if empty,
 * and returns a clean repository API.
 */
export function createDatabase(dbPath = path.resolve('data/samskrutham.db'), { seed = true } = {}) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS phrases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      word_devanagari TEXT NOT NULL,
      meaning_english TEXT NOT NULL,
      example_devanagari TEXT NOT NULL,
      word_kannada TEXT NOT NULL,
      meaning_kannada TEXT NOT NULL,
      example_kannada TEXT NOT NULL,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const countRow = db.prepare('SELECT COUNT(*) AS count FROM phrases').get();
  if (seed && countRow.count === 0) {
    const insertStmt = db.prepare(`
      INSERT INTO phrases (
        word_devanagari,
        meaning_english,
        example_devanagari,
        word_kannada,
        meaning_kannada,
        example_kannada,
        is_favorite
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec('BEGIN');
    try {
      for (const item of loadSeedPhrases()) {
        insertStmt.run(
          item.word_devanagari,
          item.meaning_english,
          item.example_devanagari,
          item.word_kannada,
          item.meaning_kannada,
          item.example_kannada,
          item.is_favorite ? 1 : 0
        );
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  const selectAllStmt = db.prepare('SELECT * FROM phrases');
  const selectByIdStmt = db.prepare('SELECT * FROM phrases WHERE id = ?');
  const insertPhraseStmt = db.prepare(`
    INSERT INTO phrases (
      word_devanagari,
      meaning_english,
      example_devanagari,
      word_kannada,
      meaning_kannada,
      example_kannada,
      is_favorite
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const updatePhraseStmt = db.prepare(`
    UPDATE phrases
    SET
      word_devanagari = ?,
      meaning_english = ?,
      example_devanagari = ?,
      word_kannada = ?,
      meaning_kannada = ?,
      example_kannada = ?,
      is_favorite = ?,
      updated_at = datetime('now')
    WHERE id = ?
  `);
  const setFavoriteStmt = db.prepare(`
    UPDATE phrases
    SET is_favorite = ?, updated_at = datetime('now')
    WHERE id = ?
  `);
  const deletePhraseStmt = db.prepare('DELETE FROM phrases WHERE id = ?');

  return {
    listPhrases({ sort = 'sanskrit', favoritesOnly = false, query = '' } = {}) {
      let rows = selectAllStmt.all().map(serializeRow);

      if (favoritesOnly) {
        rows = rows.filter((item) => item.is_favorite);
      }

      const q = query.trim().toLowerCase();
      if (q) {
        rows = rows.filter((item) =>
          item.word_devanagari.toLowerCase().includes(q) ||
          item.meaning_english.toLowerCase().includes(q) ||
          item.example_devanagari.toLowerCase().includes(q) ||
          item.word_kannada.toLowerCase().includes(q) ||
          item.meaning_kannada.toLowerCase().includes(q) ||
          item.example_kannada.toLowerCase().includes(q)
        );
      }

      return sortPhrases(rows, sort);
    },

    getPhraseById(id) {
      return serializeRow(selectByIdStmt.get(id));
    },

    getRandomPhrase({ favoritesOnly = false, excludeId = null } = {}) {
      let rows = selectAllStmt.all().map(serializeRow);
      if (favoritesOnly) {
        rows = rows.filter((item) => item.is_favorite);
      }
      if (rows.length === 0) return null;
      if (rows.length > 1 && excludeId !== null && excludeId !== undefined) {
        const filtered = rows.filter((item) => item.id !== Number(excludeId));
        if (filtered.length > 0) {
          rows = filtered;
        }
      }
      const index = Math.floor(Math.random() * rows.length);
      return rows[index];
    },

    createPhrase(payload) {
      const cleaned = validatePhraseInput(payload);
      const info = insertPhraseStmt.run(
        cleaned.word_devanagari,
        cleaned.meaning_english,
        cleaned.example_devanagari,
        cleaned.word_kannada,
        cleaned.meaning_kannada,
        cleaned.example_kannada,
        cleaned.is_favorite
      );
      return serializeRow(selectByIdStmt.get(info.lastInsertRowid));
    },

    updatePhrase(id, payload) {
      const existing = selectByIdStmt.get(id);
      if (!existing) return null;
      const cleaned = validatePhraseInput(payload);
      const favoriteValue =
        payload.is_favorite === undefined ? existing.is_favorite : cleaned.is_favorite;
      updatePhraseStmt.run(
        cleaned.word_devanagari,
        cleaned.meaning_english,
        cleaned.example_devanagari,
        cleaned.word_kannada,
        cleaned.meaning_kannada,
        cleaned.example_kannada,
        favoriteValue,
        id
      );
      return serializeRow(selectByIdStmt.get(id));
    },

    toggleFavorite(id, explicitValue = undefined) {
      const existing = selectByIdStmt.get(id);
      if (!existing) return null;
      const nextValue =
        explicitValue === undefined ? (existing.is_favorite ? 0 : 1) : (explicitValue ? 1 : 0);
      setFavoriteStmt.run(nextValue, id);
      return serializeRow(selectByIdStmt.get(id));
    },

    deletePhrase(id) {
      const info = deletePhraseStmt.run(id);
      return info.changes > 0;
    },

    getStats() {
      const total = db.prepare('SELECT COUNT(*) AS count FROM phrases').get().count;
      const favorites = db
        .prepare('SELECT COUNT(*) AS count FROM phrases WHERE is_favorite = 1')
        .get().count;
      return { total, favorites };
    },

    close() {
      db.close();
    },
  };
}
