import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyStaticPhraseMutation,
  applyStaticSentenceMutation,
  base64ToUtf8,
  detectGitHubPagesRepo,
  mergeFavoritesWithOverrides,
  mutateRepoPhrasesOnGitHub,
  utf8ToBase64,
} from '../public/js/github-sync.js';

test('utf8ToBase64 and base64ToUtf8 round-trip Devanagari and Kannada JSON cleanly', () => {
  const sample = JSON.stringify([
    {
      id: 1,
      word_devanagari: 'शुभं भवतु',
      word_kannada: 'ಶುಭಂ ಭವತು',
      example_devanagari: 'तव नूतनं कार्यं शुभं भवतु।',
      example_kannada: 'ತವ ನೂತನಂ ಕಾರ್ಯಂ ಶುಭಂ ಭವತು।',
    },
  ]);

  const encoded = utf8ToBase64(sample);
  // GitHub API wraps base64 lines with newlines; ensure decoder ignores whitespace
  const wrapped = `${encoded.slice(0, 20)}\n${encoded.slice(20)}\n`;
  assert.equal(base64ToUtf8(wrapped), sample);
});

test('detectGitHubPagesRepo detects project and root GitHub Pages URLs', () => {
  assert.deepEqual(
    detectGitHubPagesRepo('amoghrg.github.io', '/samskrutham-adhyayanam/'),
    {
      owner: 'amoghrg',
      repo: 'samskrutham-adhyayanam',
      branch: 'main',
      filePath: 'public/data/phrases.json',
      sentencesPath: 'public/data/sentences.json',
    }
  );

  assert.deepEqual(detectGitHubPagesRepo('amoghrg.github.io', '/'), {
    owner: 'amoghrg',
    repo: 'amoghrg.github.io',
    branch: 'main',
    filePath: 'public/data/phrases.json',
    sentencesPath: 'public/data/sentences.json',
  });

  assert.deepEqual(detectGitHubPagesRepo('127.0.0.1', '/'), {
    owner: '',
    repo: '',
    branch: 'main',
    filePath: 'public/data/phrases.json',
    sentencesPath: 'public/data/sentences.json',
  });
});

test('mergeFavoritesWithOverrides preserves defaults and applies learner overrides', () => {
  const phrases = [
    { id: 1, is_favorite: false },
    { id: 2, is_favorite: true },
  ];
  const merged = mergeFavoritesWithOverrides(phrases, { '1': true, '2': false });
  assert.deepEqual(merged, [
    { id: 1, is_favorite: true },
    { id: 2, is_favorite: false },
  ]);
});

test('applyStaticPhraseMutation and applyStaticSentenceMutation operate independently', () => {
  const base = [
    {
      id: 7,
      word_devanagari: 'नमस्ते',
      meaning_english: 'Hello',
      example_devanagari: 'नमस्ते मित्र।',
      example_meaning: 'Hello friend.',
      word_kannada: 'ನಮಸ್ತೇ',
      meaning_kannada: 'ನಮಸ್ಕಾರ',
      example_kannada: 'ನಮಸ್ತೇ ಮಿತ್ರ।',
      is_favorite: false,
    },
  ];

  assert.throws(
    () => applyStaticPhraseMutation(base, { type: 'create', payload: { word_devanagari: 'जलम्' } }),
    /Missing required fields/
  );

  const created = applyStaticPhraseMutation(base, {
    type: 'create',
    payload: {
      word_devanagari: 'जलम्',
      meaning_english: 'Water',
      example_devanagari: 'स्वच्छं जलं पिबतु।',
      example_meaning: 'Drink clean water.',
      word_kannada: 'ಜಲಮ್',
      meaning_kannada: 'ನೀರು',
      example_kannada: 'ಸ್ವಚ್ಛಂ ಜಲಂ ಪಿಬತು।',
      is_favorite: false,
    },
  });
  assert.equal(created.target.id, 8);
  assert.equal(created.phrases.length, 2);

  const updated = applyStaticPhraseMutation(created.phrases, {
    type: 'update',
    id: 8,
    payload: {
      ...created.target,
      meaning_english: 'Pure Water',
      is_favorite: undefined,
    },
  });
  assert.equal(updated.target.meaning_english, 'Pure Water');
  assert.equal(updated.target.is_favorite, false);

  const deleted = applyStaticPhraseMutation(updated.phrases, { type: 'delete', id: 7 });
  assert.equal(deleted.phrases.length, 1);
  assert.equal(deleted.phrases[0].id, 8);

  const createdSent = applyStaticSentenceMutation([], {
    type: 'create',
    payload: {
      category: 'Category 1: Gach Root',
      sentence_devanagari: 'अहं गच्छामि।',
      sentence_meaning: 'I go',
      sentence_kannada: 'ಅಹಂ ಗಚ್ಛಾಮಿ।',
      is_favorite: false,
    },
  });
  assert.equal(createdSent.target.id, 1);
  assert.equal(createdSent.target.category, 'Category 1: Gach Root');
  assert.equal(createdSent.sentences.length, 1);
});

test('mutateRepoPhrasesOnGitHub reads SHA, writes UTF-8 JSON, and retries on 409 conflict', async () => {
  let getCount = 0;
  let putCount = 0;

  const initialPhrases = [
    {
      id: 1,
      word_devanagari: 'अग्निः',
      meaning_english: 'Fire',
      example_devanagari: 'अग्निः प्रज्वलति।',
      example_meaning: 'Fire blazes brightly.',
      word_kannada: 'ಅಗ್ನಿಃ',
      meaning_kannada: 'ಬೆಂಕಿ',
      example_kannada: 'ಅಗ್ನಿಃ ಪ್ರಜ್ವಲತಿ।',
      is_favorite: false,
    },
  ];

  const mockFetch = async (url, options = {}) => {
    const method = (options.method || 'GET').toUpperCase();
    if (method === 'GET') {
      getCount += 1;
      return new Response(
        JSON.stringify({
          sha: `sha-${getCount}`,
          content: utf8ToBase64(JSON.stringify(initialPhrases)),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (method === 'PUT') {
      putCount += 1;
      const body = JSON.parse(options.body);
      if (putCount === 1) {
        assert.equal(body.sha, 'sha-1');
        return new Response(JSON.stringify({ message: 'conflict' }), { status: 409 });
      }
      assert.equal(body.sha, 'sha-2');
      const decoded = JSON.parse(base64ToUtf8(body.content));
      assert.equal(decoded.length, 2);
      assert.equal(decoded[1].word_devanagari, 'सूर्यः');
      return new Response(
        JSON.stringify({ commit: { html_url: 'https://github.com/u/r/commit/123' } }),
        { status: 200 }
      );
    }

    throw new Error(`Unexpected method ${method}`);
  };

  const result = await mutateRepoPhrasesOnGitHub(
    {
      owner: 'amoghrg',
      repo: 'samskrutham-adhyayanam',
      branch: 'main',
      filePath: 'public/data/phrases.json',
      token: 'test_token',
    },
    {
      type: 'create',
      payload: {
        word_devanagari: 'सूर्यः',
        meaning_english: 'Sun',
        example_devanagari: 'सूर्यः उदेति।',
        example_meaning: 'The sun rises.',
        word_kannada: 'ಸೂರ್ಯಃ',
        meaning_kannada: 'ಸೂರ್ಯ',
        example_kannada: 'ಸೂರ್ಯಃ ಉದೇತಿ।',
        is_favorite: true,
      },
    },
    'Add phrase: सूर्यः',
    mockFetch
  );

  assert.equal(getCount, 2);
  assert.equal(putCount, 2);
  assert.equal(result.phrases.length, 2);
  assert.equal(result.commitUrl, 'https://github.com/u/r/commit/123');
});
