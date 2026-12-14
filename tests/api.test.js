import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/server.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function startTestServer({ seed = false } = {}) {
  const app = createApp({ dbPath: ':memory:', seed });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const addr = app.server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return { app, baseUrl };
}

test('API seeds cleanly from phrases.json and sentences.json with 0 default favorites', async (t) => {
  const expectedPhrases = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, '../public/data/phrases.json'), 'utf8')
  );
  const expectedSentences = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, '../public/data/sentences.json'), 'utf8')
  );

  const { app, baseUrl } = await startTestServer({ seed: true });
  t.after(() => app.close());

  const health = await (await fetch(`${baseUrl}/api/health`)).json();
  assert.equal(health.ok, true);
  assert.equal(health.stats.totalWords, expectedPhrases.length);
  assert.equal(health.stats.totalSentences, expectedSentences.length);
  assert.equal(health.stats.favorites, 0);
  assert.equal(health.stats.favoriteSentences, 0);
});

test('API clean-sheet startup, independent phrases and categorized sentences, favorites, and static assets', async (t) => {
  const { app, baseUrl } = await startTestServer({ seed: false });
  t.after(() => app.close());

  // 1. Clean-sheet initial dataset (0 words, 0 sentences)
  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.ok, true);
  assert.equal(health.stats.totalWords, 0);
  assert.equal(health.stats.totalSentences, 0);

  assert.equal((await fetch(`${baseUrl}/api/phrases/random`)).status, 404);
  assert.equal((await fetch(`${baseUrl}/api/sentences/random`)).status, 404);

  // 2. Word Flashcard validation & creation (independent from sentences)
  const badPhrase = await fetch(`${baseUrl}/api/phrases`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ word_devanagari: 'आकाशः' }),
  });
  assert.equal(badPhrase.status, 400);

  const word1Res = await fetch(`${baseUrl}/api/phrases`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      word_devanagari: 'सूर्यः',
      meaning_english: 'The Sun',
      example_devanagari: 'सूर्यः उदेति।',
      example_meaning: 'The sun rises.',
      word_kannada: 'ಸೂರ್ಯಃ',
      meaning_kannada: 'ಸೂರ್ಯ',
      example_kannada: 'ಸೂರ್ಯಃ ಉದೇತಿ।',
    }),
  });
  assert.equal(word1Res.status, 201);
  const word1 = (await word1Res.json()).phrase;

  const word2Res = await fetch(`${baseUrl}/api/phrases`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      word_devanagari: 'अग्निः',
      meaning_english: 'Fire',
      example_devanagari: 'अग्निः प्रज्वलति।',
      example_meaning: 'Fire blazes.',
      word_kannada: 'ಅಗ್ನಿಃ',
      meaning_kannada: 'ಬೆಂಕಿ',
      example_kannada: 'ಅಗ್ನಿಃ ಪ್ರಜ್ವಲತಿ।',
    }),
  });
  assert.equal(word2Res.status, 201);
  const word2 = (await word2Res.json()).phrase;

  // Verify adding words did NOT add anything to sentences!
  const sentencesAfterWords = await (await fetch(`${baseUrl}/api/sentences`)).json();
  assert.equal(sentencesAfterWords.sentences.length, 0);

  // Verify Sanskrit alphabetical order for words
  const wordsList = await (await fetch(`${baseUrl}/api/phrases?sort=sanskrit`)).json();
  assert.deepEqual(
    wordsList.phrases.map((p) => p.word_devanagari),
    ['अग्निः', 'सूर्यः']
  );

  // 3. Independent Random Sentences validation & categorized creation
  const badSentence = await fetch(`${baseUrl}/api/sentences`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sentence_devanagari: 'अहं गच्छामि।' }),
  });
  assert.equal(badSentence.status, 400);

  const gachPayloads = [
    {
      category: 'Category 1: Gach Root',
      sentence_devanagari: 'अहं गच्छामि।',
      sentence_meaning: 'I go',
      sentence_kannada: 'ಅಹಂ ಗಚ್ಛಾಮಿ।',
    },
    {
      category: 'Category 1: Gach Root',
      sentence_devanagari: 'त्वं गच्छसि।',
      sentence_meaning: 'You go',
      sentence_kannada: 'ತ್ವಂ ಗಚ್ಛಸಿ।',
    },
    {
      category: 'Category 1: Gach Root',
      sentence_devanagari: 'सः गच्छति।',
      sentence_meaning: 'He goes',
      sentence_kannada: 'ಸಃ ಗಚ್ಛತಿ।',
    },
  ];

  const sentenceIds = [];
  for (const sPayload of gachPayloads) {
    const sRes = await fetch(`${baseUrl}/api/sentences`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sPayload),
    });
    assert.equal(sRes.status, 201);
    const sBody = await sRes.json();
    assert.equal(sBody.sentence.category, 'Category 1: Gach Root');
    sentenceIds.push(sBody.sentence.id);
  }

  // Verify adding sentences did NOT add anything to words!
  const wordsAfterSentences = await (await fetch(`${baseUrl}/api/phrases`)).json();
  assert.equal(wordsAfterSentences.phrases.length, 2);

  // 4. Independent favorite toggling on words & sentences
  await fetch(`${baseUrl}/api/phrases/${word1.id}/favorite`, { method: 'PATCH', body: '{}' });
  await fetch(`${baseUrl}/api/phrases/${word2.id}/favorite`, { method: 'PATCH', body: '{}' });
  const randWord = await (
    await fetch(`${baseUrl}/api/phrases/random?favorites=1&excludeId=${word1.id}`)
  ).json();
  assert.equal(randWord.phrase.id, word2.id);

  await fetch(`${baseUrl}/api/sentences/${sentenceIds[0]}/favorite`, {
    method: 'PATCH',
    body: '{}',
  });
  const favSentences = await (await fetch(`${baseUrl}/api/sentences?favorites=1`)).json();
  assert.equal(favSentences.sentences.length, 1);
  assert.equal(favSentences.sentences[0].id, sentenceIds[0]);

  // 5. Update & delete on independent sentence & word
  const updSent = await fetch(`${baseUrl}/api/sentences/${sentenceIds[0]}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      category: 'Gach Dhatu',
      sentence_devanagari: 'अहं गृहं गच्छामि।',
      sentence_meaning: 'I go home',
      sentence_kannada: 'ಅಹಂ ಗೃಹಂ ಗಚ್ಛಾಮಿ।',
    }),
  });
  assert.equal(updSent.status, 200);
  const updSentData = await updSent.json();
  assert.equal(updSentData.sentence.category, 'Gach Dhatu');
  assert.equal(updSentData.sentence.is_favorite, true);

  assert.equal(
    (await fetch(`${baseUrl}/api/sentences/${sentenceIds[0]}`, { method: 'DELETE' })).status,
    200
  );
  assert.equal((await fetch(`${baseUrl}/api/sentences/${sentenceIds[0]}`)).status, 404);
  assert.equal(
    (await fetch(`${baseUrl}/api/phrases/${word1.id}`, { method: 'DELETE' })).status,
    200
  );

  // 6. Static assets serve properly
  for (const assetPath of [
    '/',
    '/css/styles.css',
    '/js/app.js',
    '/js/deck.js',
    '/js/github-sync.js',
    '/shared/transliterate.js',
    '/shared/phrase-schema.js',
    '/data/phrases.json',
    '/data/sentences.json',
  ]) {
    const res = await fetch(`${baseUrl}${assetPath}`);
    assert.equal(res.status, 200, `Expected 200 for ${assetPath}`);
  }
});
