export const REQUIRED_PHRASE_FIELDS = [
  ['word_devanagari', 'Sanskrit word (Devanagari)'],
  ['meaning_english', 'Meaning of the word'],
  ['example_devanagari', 'Example sentence/usage (Devanagari)'],
  ['example_meaning', 'Meaning of the example sentence/usage'],
  ['word_kannada', 'Kannada transliteration of the word'],
  ['meaning_kannada', 'Kannada meaning / transliteration'],
  ['example_kannada', 'Kannada transliteration of the example sentence'],
];

/**
 * Validates and trims all required phrase fields.
 * Throws an Error with `.status = 400` when fields are missing or empty.
 */
export function validatePhraseFields(payload) {
  if (!payload || typeof payload !== 'object') {
    const err = new Error('Request body must be a JSON object.');
    err.status = 400;
    throw err;
  }

  const cleaned = {};
  const missing = [];

  for (const [key, label] of REQUIRED_PHRASE_FIELDS) {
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

  return cleaned;
}
