import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.js';

async function startTestServer() {
  const app = createApp({ dbPath: ':memory:', seed: true });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const addr = app.server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return { app, baseUrl };
}

test('API full CRUD, favorites, random flashcards, alphabetical sorting, and static assets', async (t) => {
  const { app, baseUrl } = await startTestServer();
  t.after(() => app.close());

  // 1. Health & initial seeded dataset (0 default favorites)
  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.ok, true);
  assert.equal(health.stats.total, 14);
  assert.equal(health.stats.favorites, 0);

  // 2. Alphabetical list in Sanskrit Varnamala order
  const listRes = await fetch(`${baseUrl}/api/phrases?sort=sanskrit`);
  assert.equal(listRes.status, 200);
  const listData = await listRes.json();
  assert.equal(listData.phrases.length, 14);
  assert.equal(listData.phrases[0].word_devanagari, 'अग्निः');
  assert.ok(listData.phrases[0].example_meaning.length > 0);
  assert.equal(listData.phrases[listData.phrases.length - 1].word_devanagari, 'सूर्यः');

  // 3. Validation rejects incomplete phrase
  const badCreate = await fetch(`${baseUrl}/api/phrases`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ word_devanagari: 'वृक्षः' }),
  });
  assert.equal(badCreate.status, 400);
  const badBody = await badCreate.json();
  assert.match(badBody.error, /Missing required fields/);

  // 4. Create new phrase with all 7 required fields (including example_meaning)
  const newPayload = {
    word_devanagari: 'आकाशः',
    meaning_english: 'Sky / Space',
    example_devanagari: 'निर्मले आकाशे नक्षत्राणि शोभन्ते।',
    example_meaning: 'Stars shine brightly in the clear sky.',
    word_kannada: 'ಆಕಾಶಃ',
    meaning_kannada: 'ಆಕಾಶ / ಗಗನ',
    example_kannada: 'ನಿರ್ಮಲೇ ಆಕಾಶೇ ನಕ್ಷತ್ರಾಣಿ ಶೋಭಂತೇ।',
    is_favorite: false,
  };

  const createRes = await fetch(`${baseUrl}/api/phrases`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(newPayload),
  });
  assert.equal(createRes.status, 201);
  const createdData = await createRes.json();
  const createdId = createdData.phrase.id;
  assert.equal(createdData.phrase.word_devanagari, 'आकाशः');
  assert.equal(createdData.phrase.example_meaning, 'Stars shine brightly in the clear sky.');
  assert.equal(createdData.phrase.word_kannada, 'ಆಕಾಶಃ');
  assert.equal(createdData.phrase.is_favorite, false);
  assert.equal(createdData.stats.total, 15);

  // Verify it appears in proper alphabetical order right before आनन्दः
  const afterAddRes = await fetch(`${baseUrl}/api/phrases?sort=sanskrit`);
  const afterAddData = await afterAddRes.json();
  const words = afterAddData.phrases.map((p) => p.word_devanagari);
  const akashaIdx = words.indexOf('आकाशः');
  const anandaIdx = words.indexOf('आनन्दः');
  assert.ok(akashaIdx !== -1 && anandaIdx !== -1 && akashaIdx < anandaIdx);

  // 5. Toggle favorite on newly added phrase and an existing phrase
  const favRes = await fetch(`${baseUrl}/api/phrases/${createdId}/favorite`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(favRes.status, 200);
  const favData = await favRes.json();
  assert.equal(favData.phrase.is_favorite, true);
  assert.equal(favData.stats.favorites, 1);

  await fetch(`${baseUrl}/api/phrases/1/favorite`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });

  // Filter favorites only
  const favListRes = await fetch(`${baseUrl}/api/phrases?favorites=1`);
  const favListData = await favListRes.json();
  assert.equal(favListData.phrases.length, 2);
  assert.ok(favListData.phrases.some((p) => p.id === createdId));

  // 6. Random flashcard endpoint excludes given ID & honors favorites filter
  const randRes = await fetch(`${baseUrl}/api/phrases/random?favorites=1&excludeId=${createdId}`);
  assert.equal(randRes.status, 200);
  const randData = await randRes.json();
  assert.equal(randData.phrase.is_favorite, true);
  assert.notEqual(randData.phrase.id, createdId);

  // 7. Update phrase via PUT without is_favorite preserves existing favorite status
  const { is_favorite: _omitted, ...editableFields } = newPayload;
  const updateRes = await fetch(`${baseUrl}/api/phrases/${createdId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...editableFields,
      meaning_english: 'The Sky / Firmament',
    }),
  });
  assert.equal(updateRes.status, 200);
  const updatedData = await updateRes.json();
  assert.equal(updatedData.phrase.meaning_english, 'The Sky / Firmament');
  assert.equal(updatedData.phrase.is_favorite, true);

  // 8. Delete phrase via DELETE
  const delRes = await fetch(`${baseUrl}/api/phrases/${createdId}`, { method: 'DELETE' });
  assert.equal(delRes.status, 200);
  const getDeleted = await fetch(`${baseUrl}/api/phrases/${createdId}`);
  assert.equal(getDeleted.status, 404);

  // 9. Static assets serve properly
  for (const assetPath of [
    '/',
    '/css/styles.css',
    '/js/app.js',
    '/js/deck.js',
    '/js/github-sync.js',
    '/shared/transliterate.js',
    '/data/phrases.json',
  ]) {
    const res = await fetch(`${baseUrl}${assetPath}`);
    assert.equal(res.status, 200, `Expected 200 for ${assetPath}`);
  }
});
