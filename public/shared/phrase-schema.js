export const REQUIRED_PHRASE_FIELDS = [
  ['word_devanagari', 'Sanskrit word (Devanagari)'],
  ['meaning_english', 'Meaning of the word'],
  ['example_devanagari', 'Example sentence/usage (Devanagari)'],
  ['example_meaning', 'Meaning of the example sentence/usage'],
  ['word_kannada', 'Kannada transliteration of the word'],
  ['meaning_kannada', 'Kannada meaning / transliteration'],
  ['example_kannada', 'Kannada transliteration of the example sentence'],
];

export const REQUIRED_SENTENCE_FIELDS = [
  ['sentence_devanagari', 'Sanskrit sentence (Devanagari)'],
  ['sentence_meaning', 'Meaning of the sentence'],
  ['sentence_kannada', 'Kannada transliteration of the sentence'],
];

export function normalizeCategory(value) {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/\s+/g, ' ');
}

function validateRequiredFields(payload, requiredFields) {
  if (!payload || typeof payload !== 'object') {
    const err = new Error('Request body must be a JSON object.');
    err.status = 400;
    throw err;
  }

  const cleaned = {};
  const missing = [];

  for (const [key, label] of requiredFields) {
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

/**
 * Validates and trims all required Word Flashcard fields.
 */
export function validatePhraseFields(payload) {
  return validateRequiredFields(payload, REQUIRED_PHRASE_FIELDS);
}

/**
 * Validates and trims all required Random Sentence fields plus optional category.
 */
export function validateSentenceFields(payload) {
  const cleaned = validateRequiredFields(payload, REQUIRED_SENTENCE_FIELDS);
  cleaned.category = normalizeCategory(payload.category);
  return cleaned;
}
