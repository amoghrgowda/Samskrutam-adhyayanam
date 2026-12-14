import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import {
  normalizeCategory,
  validatePhraseFields,
  validateSentenceFields,
} from '../public/shared/phrase-schema.js';
import { sortPhrases } from '../public/shared/transliterate.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PHRASES_SEED_PATH = path.resolve(__dirname, '../public/data/phrases.json');
const SENTENCES_SEED_PATH = path.resolve(__dirname, '../public/data/sentences.json');

function loadSeedJson(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf8');
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : [];
}

function serializePhraseRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    word_devanagari: row.word_devanagari,
    meaning_english: row.meaning_english,
    example_devanagari: row.example_devanagari,
    example_meaning: row.example_meaning || '',
    word_kannada: row.word_kannada,
    meaning_kannada: row.meaning_kannada,
    example_kannada: row.example_kannada,
    is_favorite: Boolean(row.is_favorite),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function serializeSentenceRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    category: row.category || '',
    sentence_devanagari: row.sentence_devanagari,
    sentence_meaning: row.sentence_meaning,
    sentence_kannada: row.sentence_kannada,
    is_favorite: Boolean(row.is_favorite),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function validatePhraseInput(payload) {
  const cleaned = validatePhraseFields(payload);
  cleaned.is_favorite = payload.is_favorite ? 1 : 0;
  return cleaned;
}

export function validateSentenceInput(payload) {
  const cleaned = validateSentenceFields(payload);
  cleaned.is_favorite = payload.is_favorite ? 1 : 0;
  return cleaned;
}

function pickRandomRow(rows, { favoritesOnly = false, excludeId = null } = {}) {
  let pool = favoritesOnly ? rows.filter((item) => item.is_favorite) : rows;
  if (pool.length === 0) return null;
  if (pool.length > 1 && excludeId !== null && excludeId !== undefined) {
    const filtered = pool.filter((item) => item.id !== Number(excludeId));
    if (filtered.length > 0) {
      pool = filtered;
    }
  }
  return pool[Math.floor(Math.random() * pool.length)];
}

/**
 * Opens the SQLite database, ensures independent `phrases` and `sentences` tables exist,
 * seeds from JSON if empty, and returns a clean repository API.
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
      example_meaning TEXT NOT NULL DEFAULT '',
      word_kannada TEXT NOT NULL,
      meaning_kannada TEXT NOT NULL,
      example_kannada TEXT NOT NULL,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sentences (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL DEFAULT '',
      sentence_devanagari TEXT NOT NULL,
      sentence_meaning TEXT NOT NULL,
      sentence_kannada TEXT NOT NULL,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const phraseColumns = db.prepare('PRAGMA table_info(phrases)').all();
  if (!phraseColumns.some((col) => col.name === 'example_meaning')) {
    db.exec("ALTER TABLE phrases ADD COLUMN example_meaning TEXT NOT NULL DEFAULT '';");
  }

  const phraseCount = db.prepare('SELECT COUNT(*) AS count FROM phrases').get().count;
  const seedPhrases = seed && phraseCount === 0 ? loadSeedJson(PHRASES_SEED_PATH) : [];
  if (seedPhrases.length > 0) {
    const insertSeedPhrase = db.prepare(`
      INSERT INTO phrases (
        word_devanagari,
        meaning_english,
        example_devanagari,
        example_meaning,
        word_kannada,
        meaning_kannada,
        example_kannada,
        is_favorite
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    db.exec('BEGIN');
    try {
      for (const item of seedPhrases) {
        insertSeedPhrase.run(
          item.word_devanagari,
          item.meaning_english,
          item.example_devanagari,
          item.example_meaning || '',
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

  const sentenceCount = db.prepare('SELECT COUNT(*) AS count FROM sentences').get().count;
  const seedSentences = seed && sentenceCount === 0 ? loadSeedJson(SENTENCES_SEED_PATH) : [];
  if (seedSentences.length > 0) {
    const insertSeedSentence = db.prepare(`
      INSERT INTO sentences (
        category,
        sentence_devanagari,
        sentence_meaning,
        sentence_kannada,
        is_favorite
      ) VALUES (?, ?, ?, ?, ?)
    `);
    db.exec('BEGIN');
    try {
      for (const item of seedSentences) {
        insertSeedSentence.run(
          normalizeCategory(item.category),
          item.sentence_devanagari,
          item.sentence_meaning,
          item.sentence_kannada,
          item.is_favorite ? 1 : 0
        );
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  // Phrases statements
  const selectAllPhrasesStmt = db.prepare('SELECT * FROM phrases');
  const selectPhraseByIdStmt = db.prepare('SELECT * FROM phrases WHERE id = ?');
  const insertPhraseStmt = db.prepare(`
    INSERT INTO phrases (
      word_devanagari,
      meaning_english,
      example_devanagari,
      example_meaning,
      word_kannada,
      meaning_kannada,
      example_kannada,
      is_favorite
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const updatePhraseStmt = db.prepare(`
    UPDATE phrases
    SET
      word_devanagari = ?,
      meaning_english = ?,
      example_devanagari = ?,
      example_meaning = ?,
      word_kannada = ?,
      meaning_kannada = ?,
      example_kannada = ?,
      is_favorite = ?,
      updated_at = datetime('now')
    WHERE id = ?
  `);
  const setPhraseFavoriteStmt = db.prepare(`
    UPDATE phrases
    SET is_favorite = ?, updated_at = datetime('now')
    WHERE id = ?
  `);
  const deletePhraseStmt = db.prepare('DELETE FROM phrases WHERE id = ?');

  // Sentences statements
  const selectAllSentencesStmt = db.prepare('SELECT * FROM sentences ORDER BY id DESC');
  const selectSentenceByIdStmt = db.prepare('SELECT * FROM sentences WHERE id = ?');
  const insertSentenceStmt = db.prepare(`
    INSERT INTO sentences (
      category,
      sentence_devanagari,
      sentence_meaning,
      sentence_kannada,
      is_favorite
    ) VALUES (?, ?, ?, ?, ?)
  `);
  const updateSentenceStmt = db.prepare(`
    UPDATE sentences
    SET
      category = ?,
      sentence_devanagari = ?,
      sentence_meaning = ?,
      sentence_kannada = ?,
      is_favorite = ?,
      updated_at = datetime('now')
    WHERE id = ?
  `);
  const setSentenceFavoriteStmt = db.prepare(`
    UPDATE sentences
    SET is_favorite = ?, updated_at = datetime('now')
    WHERE id = ?
  `);
  const deleteSentenceStmt = db.prepare('DELETE FROM sentences WHERE id = ?');

  return {
    // Independent Word Flashcards API
    listPhrases({ sort = 'sanskrit', favoritesOnly = false, query = '' } = {}) {
      let rows = selectAllPhrasesStmt.all().map(serializePhraseRow);
      if (favoritesOnly) {
        rows = rows.filter((item) => item.is_favorite);
      }
      const q = query.trim().toLowerCase();
      if (q) {
        rows = rows.filter(
          (item) =>
            item.word_devanagari.toLowerCase().includes(q) ||
            item.meaning_english.toLowerCase().includes(q) ||
            item.example_devanagari.toLowerCase().includes(q) ||
            item.example_meaning.toLowerCase().includes(q) ||
            item.word_kannada.toLowerCase().includes(q) ||
            item.meaning_kannada.toLowerCase().includes(q) ||
            item.example_kannada.toLowerCase().includes(q)
        );
      }
      return sortPhrases(rows, sort);
    },

    getPhraseById(id) {
      return serializePhraseRow(selectPhraseByIdStmt.get(id));
    },

    getRandomPhrase(options) {
      return pickRandomRow(selectAllPhrasesStmt.all().map(serializePhraseRow), options);
    },

    createPhrase(payload) {
      const cleaned = validatePhraseInput(payload);
      const info = insertPhraseStmt.run(
        cleaned.word_devanagari,
        cleaned.meaning_english,
        cleaned.example_devanagari,
        cleaned.example_meaning,
        cleaned.word_kannada,
        cleaned.meaning_kannada,
        cleaned.example_kannada,
        cleaned.is_favorite
      );
      return serializePhraseRow(selectPhraseByIdStmt.get(info.lastInsertRowid));
    },

    updatePhrase(id, payload) {
      const existing = selectPhraseByIdStmt.get(id);
      if (!existing) return null;
      const cleaned = validatePhraseInput(payload);
      const favoriteValue =
        payload.is_favorite === undefined ? existing.is_favorite : cleaned.is_favorite;
      updatePhraseStmt.run(
        cleaned.word_devanagari,
        cleaned.meaning_english,
        cleaned.example_devanagari,
        cleaned.example_meaning,
        cleaned.word_kannada,
        cleaned.meaning_kannada,
        cleaned.example_kannada,
        favoriteValue,
        id
      );
      return serializePhraseRow(selectPhraseByIdStmt.get(id));
    },

    toggleFavorite(id, explicitValue = undefined) {
      const existing = selectPhraseByIdStmt.get(id);
      if (!existing) return null;
      const nextValue =
        explicitValue === undefined ? (existing.is_favorite ? 0 : 1) : (explicitValue ? 1 : 0);
      setPhraseFavoriteStmt.run(nextValue, id);
      return serializePhraseRow(selectPhraseByIdStmt.get(id));
    },

    deletePhrase(id) {
      return deletePhraseStmt.run(id).changes > 0;
    },

    // Independent Random Sentences API
    listSentences({ favoritesOnly = false, category = '', query = '' } = {}) {
      let rows = selectAllSentencesStmt.all().map(serializeSentenceRow);
      if (favoritesOnly) {
        rows = rows.filter((item) => item.is_favorite);
      }
      if (category) {
        rows = rows.filter((item) => item.category === category);
      }
      const q = query.trim().toLowerCase();
      if (q) {
        rows = rows.filter(
          (item) =>
            item.category.toLowerCase().includes(q) ||
            item.sentence_devanagari.toLowerCase().includes(q) ||
            item.sentence_meaning.toLowerCase().includes(q) ||
            item.sentence_kannada.toLowerCase().includes(q)
        );
      }
      return rows;
    },

    getSentenceById(id) {
      return serializeSentenceRow(selectSentenceByIdStmt.get(id));
    },

    getRandomSentence(options) {
      return pickRandomRow(selectAllSentencesStmt.all().map(serializeSentenceRow), options);
    },

    createSentence(payload) {
      const cleaned = validateSentenceInput(payload);
      const info = insertSentenceStmt.run(
        cleaned.category,
        cleaned.sentence_devanagari,
        cleaned.sentence_meaning,
        cleaned.sentence_kannada,
        cleaned.is_favorite
      );
      return serializeSentenceRow(selectSentenceByIdStmt.get(info.lastInsertRowid));
    },

    updateSentence(id, payload) {
      const existing = selectSentenceByIdStmt.get(id);
      if (!existing) return null;
      const cleaned = validateSentenceInput(payload);
      const favoriteValue =
        payload.is_favorite === undefined ? existing.is_favorite : cleaned.is_favorite;
      updateSentenceStmt.run(
        cleaned.category,
        cleaned.sentence_devanagari,
        cleaned.sentence_meaning,
        cleaned.sentence_kannada,
        favoriteValue,
        id
      );
      return serializeSentenceRow(selectSentenceByIdStmt.get(id));
    },

    toggleSentenceFavorite(id, explicitValue = undefined) {
      const existing = selectSentenceByIdStmt.get(id);
      if (!existing) return null;
      const nextValue =
        explicitValue === undefined ? (existing.is_favorite ? 0 : 1) : (explicitValue ? 1 : 0);
      setSentenceFavoriteStmt.run(nextValue, id);
      return serializeSentenceRow(selectSentenceByIdStmt.get(id));
    },

    deleteSentence(id) {
      return deleteSentenceStmt.run(id).changes > 0;
    },

    getStats() {
      const total = db.prepare('SELECT COUNT(*) AS count FROM phrases').get().count;
      const favorites = db
        .prepare('SELECT COUNT(*) AS count FROM phrases WHERE is_favorite = 1')
        .get().count;
      const totalSentences = db.prepare('SELECT COUNT(*) AS count FROM sentences').get().count;
      const favoriteSentences = db
        .prepare('SELECT COUNT(*) AS count FROM sentences WHERE is_favorite = 1')
        .get().count;
      return {
        total,
        favorites,
        totalWords: total,
        favoriteWords: favorites,
        totalSentences,
        favoriteSentences,
      };
    },

    close() {
      db.close();
    },
  };
}
