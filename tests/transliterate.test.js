import test from 'node:test';
import assert from 'node:assert/strict';
import {
  devanagariToKannada,
  getInitialGroupKey,
  sortPhrases,
} from '../public/shared/transliterate.js';

test('devanagariToKannada transliterates Sanskrit words and sentences accurately', () => {
  assert.equal(devanagariToKannada('नमस्ते'), 'ನಮಸ್ತೇ');
  assert.equal(devanagariToKannada('पुस्तकम्'), 'ಪುಸ್ತಕಮ್');
  assert.equal(devanagariToKannada('सूर्यः'), 'ಸೂರ್ಯಃ');
  assert.equal(devanagariToKannada('शुभं भवतु'), 'ಶುಭಂ ಭವತು');
  assert.equal(devanagariToKannada('क्षमा'), 'ಕ್ಷಮಾ');
  assert.equal(devanagariToKannada('ज्ञानम्'), 'ಜ್ಞಾನಮ್');
  assert.equal(devanagariToKannada('अहं पुस्तकं पठामि।'), 'ಅಹಂ ಪುಸ್ತಕಂ ಪಠಾಮಿ।');
  assert.equal(devanagariToKannada('सोऽहम्'), 'ಸೋಽಹಮ್');
  assert.equal(devanagariToKannada('ॐ शान्तिः'), 'ಓಂ ಶಾನ್ತಿಃ');
  assert.equal(devanagariToKannada('ॐ शांतिः'), 'ಓಂ ಶಾಂತಿಃ');
});

test('devanagariToKannada preserves punctuation and Latin text', () => {
  assert.equal(devanagariToKannada('नमस्ते, friend!'), 'ನಮಸ್ತೇ, friend!');
  assert.equal(devanagariToKannada(''), '');
});

test('sortPhrases sorts accurately by Sanskrit, Kannada, and Meaning without mutating', () => {
  const sample = [
    { id: 1, word_devanagari: 'सूर्यः', word_kannada: 'ಸೂರ್ಯಃ', meaning_english: 'Sun' },
    { id: 2, word_devanagari: 'अग्निः', word_kannada: 'ಅಗ್ನಿಃ', meaning_english: 'Fire' },
    { id: 3, word_devanagari: 'पुस्तकम्', word_kannada: 'ಪುಸ್ತಕಮ್', meaning_english: 'Book' },
  ];

  const bySanskrit = sortPhrases(sample, 'sanskrit');
  assert.deepEqual(
    bySanskrit.map((x) => x.word_devanagari),
    ['अग्निः', 'पुस्तकम्', 'सूर्यः']
  );

  const byKannada = sortPhrases(sample, 'kannada');
  assert.deepEqual(
    byKannada.map((x) => x.word_kannada),
    ['ಅಗ್ನಿಃ', 'ಪುಸ್ತಕಮ್', 'ಸೂರ್ಯಃ']
  );

  const byMeaning = sortPhrases(sample, 'meaning');
  assert.deepEqual(
    byMeaning.map((x) => x.meaning_english),
    ['Book', 'Fire', 'Sun']
  );

  // Ensure original array was not mutated
  assert.equal(sample[0].word_devanagari, 'सूर्यः');
});

test('getInitialGroupKey extracts clean group headers across scripts', () => {
  assert.equal(getInitialGroupKey('सूर्यः', 'sanskrit'), 'स');
  assert.equal(getInitialGroupKey('ಪುಸ್ತಕಮ್', 'kannada'), 'ಪ');
  assert.equal(getInitialGroupKey('book', 'meaning'), 'B');
});
