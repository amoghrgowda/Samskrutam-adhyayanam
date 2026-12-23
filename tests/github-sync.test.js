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

  assert.deepEqual(detectGitHubPagesRepo('example.com', '/'), {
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

import {
  getNextDraftTempId,
  enqueueDraftOp,
  applyPendingDraftsLocally,
  applyDraftOpsToList,
  buildBatchCommitMessage,
  publishBatchToGitHub,
} from '../public/js/github-sync.js';
import { validatePhraseFields, validateSentenceFields } from '../public/shared/phrase-schema.js';

function makePhrasePayload(word, overrides = {}) {
  return {
    word_devanagari: word,
    meaning_english: `Meaning of ${word}`,
    example_devanagari: `${word} उदाहरणम्।`,
    example_meaning: `Example for ${word}`,
    word_kannada: word,
    meaning_kannada: `ಕನ್ನಡ ${word}`,
    example_kannada: `${word} ಉದಾಹರಣಮ್।`,
    is_favorite: false,
    ...overrides,
  };
}

function makeSentencePayload(sentence, overrides = {}) {
  return {
    category: 'Linga & Vachana',
    sentence_devanagari: sentence,
    sentence_meaning: `Meaning of ${sentence}`,
    sentence_kannada: sentence,
    is_favorite: false,
    ...overrides,
  };
}

test('getNextDraftTempId generates strictly decreasing negative temporary IDs', () => {
  assert.equal(getNextDraftTempId([], []), -1);
  assert.equal(
    getNextDraftTempId(
      [
        { target: 'word', type: 'create', tempId: -1 },
        { target: 'sentence', type: 'create', tempId: -3 },
      ],
      [{ id: 1 }, { id: 2 }]
    ),
    -4
  );
  assert.equal(
    getNextDraftTempId([{ target: 'word', type: 'create', tempId: -2 }], [{ id: 1 }, { id: -5 }]),
    -6
  );
});

test('enqueueDraftOp coalesces draft mutations and remote item updates/deletes independently', () => {
  let ops = [];

  // 1. Create a word draft, then edit it -> still a single create op with updated payload
  ops = enqueueDraftOp(ops, {
    target: 'word',
    type: 'create',
    id: -1,
    payload: makePhrasePayload('जलम्'),
    label: 'जलम्',
  });
  ops = enqueueDraftOp(ops, {
    target: 'word',
    type: 'update',
    id: -1,
    payload: makePhrasePayload('जलम्', { meaning_english: 'Sacred water' }),
    label: 'जलम् (updated)',
  });
  assert.equal(ops.length, 1);
  assert.equal(ops[0].tempId, -1);
  assert.equal(ops[0].payload.meaning_english, 'Sacred water');
  assert.equal(ops[0].label, 'जलम् (updated)');

  // 2. Create a sentence draft, then delete it -> completely cancelled out of queue
  ops = enqueueDraftOp(ops, {
    target: 'sentence',
    type: 'create',
    id: -2,
    payload: makeSentencePayload('अहं पठामि।'),
    label: 'अहं पठामि।',
  });
  assert.equal(ops.length, 2);
  ops = enqueueDraftOp(ops, {
    target: 'sentence',
    type: 'delete',
    id: -2,
  });
  assert.equal(ops.length, 1);
  assert.equal(ops[0].target, 'word');

  // 3. Repeated edits on the same remote ID coalesce into one update op
  ops = enqueueDraftOp(ops, {
    target: 'word',
    type: 'update',
    id: 5,
    payload: makePhrasePayload('वायुः', { meaning_english: 'Wind' }),
    label: 'वायुः',
  });
  ops = enqueueDraftOp(ops, {
    target: 'word',
    type: 'update',
    id: 5,
    payload: makePhrasePayload('वायुः', { meaning_english: 'Air / Wind' }),
    label: 'वायुः',
  });
  assert.equal(ops.length, 2);
  assert.equal(ops[1].payload.meaning_english, 'Air / Wind');

  // 4. Editing same ID on sentence target remains separate; deleting word 5 drops word update only
  ops = enqueueDraftOp(ops, {
    target: 'sentence',
    type: 'update',
    id: 5,
    payload: makeSentencePayload('त्वं गच्छसि।'),
    label: 'त्वं गच्छसि।',
  });
  ops = enqueueDraftOp(ops, {
    target: 'word',
    type: 'delete',
    id: 5,
    label: 'वायुः',
  });
  assert.equal(ops.length, 3);
  assert.deepEqual(
    ops.map((o) => `${o.target}:${o.type}:${o.tempId ?? o.id}`),
    ['word:create:-1', 'sentence:update:5', 'word:delete:5']
  );
});

test('applyPendingDraftsLocally and applyDraftOpsToList preserve order, drafts, and tempId mapping', () => {
  const baseWords = [
    { id: 1, ...makePhrasePayload('अग्निः', { is_favorite: true }) },
    { id: 2, ...makePhrasePayload('पृथिवी', { is_favorite: false }) },
  ];

  const wordOps = [
    {
      target: 'word',
      type: 'update',
      id: 1,
      payload: { ...makePhrasePayload('अग्निः', { meaning_english: 'Fire / Flame' }), is_favorite: undefined },
    },
    { target: 'word', type: 'delete', id: 2 },
    {
      target: 'word',
      type: 'create',
      tempId: -1,
      payload: makePhrasePayload('आकाशः', { is_favorite: true }),
    },
  ];

  const localPreview = applyPendingDraftsLocally(
    baseWords,
    [...wordOps, { target: 'sentence', type: 'create', tempId: -2, payload: makeSentencePayload('इग्नोर') }],
    'word',
    validatePhraseFields
  );
  assert.equal(localPreview.length, 2);
  assert.equal(localPreview[0].id, 1);
  assert.equal(localPreview[0].meaning_english, 'Fire / Flame');
  assert.equal(localPreview[0].is_favorite, true);
  assert.equal(localPreview[0].isDraft, true);
  assert.equal(localPreview[1].id, -1);
  assert.equal(localPreview[1].word_devanagari, 'आकाशः');
  assert.equal(localPreview[1].isDraft, true);

  const published = applyDraftOpsToList(baseWords, wordOps, validatePhraseFields, 'Phrase');
  assert.equal(published.items.length, 2);
  assert.equal(published.items[0].id, 1);
  assert.equal(published.items[1].id, 2);
  assert.equal(published.items[1].word_devanagari, 'आकाशः');
  assert.equal(published.idMap.get(-1), 2);
});

test('buildBatchCommitMessage summarizes single and batch mutations clearly', () => {
  assert.equal(buildBatchCommitMessage([]), 'Update Sanskrit study data');
  assert.equal(
    buildBatchCommitMessage([{ target: 'word', type: 'create', label: 'वृक्षः' }]),
    'Add word: वृक्षः'
  );
  assert.equal(
    buildBatchCommitMessage([{ target: 'sentence', type: 'update', label: 'अहं गच्छामि।' }]),
    'Update sentence: अहं गच्छामि।'
  );
  assert.equal(
    buildBatchCommitMessage([
      { target: 'word', type: 'create' },
      { target: 'word', type: 'create' },
      { target: 'sentence', type: 'update' },
      { target: 'word', type: 'delete' },
    ]),
    'Batch update: 2 added, 1 updated, 1 deleted'
  );
});

test('publishBatchToGitHub commits words and sentences in ONE atomic commit and retries on 422', async () => {
  const initialWords = [{ id: 1, ...makePhrasePayload('अग्निः') }];
  let refAttempts = 0;
  let commitCreateCount = 0;
  let patchRefCount = 0;
  const createdBlobs = [];
  const createdTrees = [];

  const mockFetch = async (url, options = {}) => {
    const method = (options.method || 'GET').toUpperCase();
    const parsedBody = options.body ? JSON.parse(options.body) : null;

    if (method === 'GET' && url.includes('/git/ref/heads/main')) {
      refAttempts += 1;
      return new Response(JSON.stringify({ object: { sha: `head-${refAttempts}` } }), { status: 200 });
    }

    if (method === 'GET' && url.includes('/git/commits/head-')) {
      const n = url.endsWith('head-1') ? 1 : 2;
      return new Response(JSON.stringify({ tree: { sha: `base-tree-${n}` } }), { status: 200 });
    }

    if (method === 'GET' && url.includes('/contents/public/data/phrases.json')) {
      assert.ok(url.includes(`ref=head-${refAttempts}`));
      return new Response(
        JSON.stringify({
          sha: 'phrases-blob-sha',
          content: utf8ToBase64(JSON.stringify(initialWords)),
        }),
        { status: 200 }
      );
    }

    if (method === 'GET' && url.includes('/contents/public/data/sentences.json')) {
      return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
    }

    if (method === 'POST' && url.endsWith('/git/blobs')) {
      createdBlobs.push(parsedBody);
      return new Response(JSON.stringify({ sha: `blob-${createdBlobs.length}` }), { status: 201 });
    }

    if (method === 'POST' && url.endsWith('/git/trees')) {
      createdTrees.push(parsedBody);
      return new Response(JSON.stringify({ sha: `new-tree-${createdTrees.length}` }), { status: 201 });
    }

    if (method === 'POST' && url.endsWith('/git/commits')) {
      commitCreateCount += 1;
      return new Response(
        JSON.stringify({
          sha: `new-commit-${commitCreateCount}`,
          html_url: `https://github.com/u/r/commit/new-commit-${commitCreateCount}`,
        }),
        { status: 201 }
      );
    }

    if (method === 'PATCH' && url.includes('/git/refs/heads/main')) {
      patchRefCount += 1;
      if (patchRefCount === 1) {
        return new Response(JSON.stringify({ message: 'Update is not a fast forward' }), { status: 422 });
      }
      return new Response(JSON.stringify({ object: { sha: parsedBody.sha } }), { status: 200 });
    }

    throw new Error(`Unexpected request: ${method} ${url}`);
  };

  const pendingOps = [
    { target: 'word', type: 'create', tempId: -1, payload: makePhrasePayload('सूर्यः'), label: 'सूर्यः' },
    { target: 'word', type: 'create', tempId: -2, payload: makePhrasePayload('चन्द्रः'), label: 'चन्द्रः' },
    {
      target: 'sentence',
      type: 'create',
      tempId: -3,
      payload: makeSentencePayload('अहं गच्छामि।'),
      label: 'अहं गच्छामि।',
    },
  ];

  const result = await publishBatchToGitHub(
    {
      owner: 'amoghrg',
      repo: 'samskrutham-adhyayanam',
      branch: 'main',
      filePath: 'public/data/phrases.json',
      sentencesPath: 'public/data/sentences.json',
      token: 'test_token',
    },
    pendingOps,
    'Add 2 words and 1 sentence in one commit',
    mockFetch
  );

  assert.equal(refAttempts, 2);
  assert.equal(commitCreateCount, 2);
  assert.equal(patchRefCount, 2);
  assert.equal(createdTrees[1].base_tree, 'base-tree-2');
  assert.deepEqual(
    createdTrees[1].tree.map((entry) => entry.path),
    ['public/data/phrases.json', 'public/data/sentences.json']
  );

  const lastTwoBlobs = createdBlobs.slice(-2);
  const committedWords = JSON.parse(lastTwoBlobs[0].content);
  const committedSentences = JSON.parse(lastTwoBlobs[1].content);
  assert.equal(committedWords.length, 3);
  assert.equal(committedSentences.length, 1);

  assert.equal(result.phrasesResult.idMap.get(-1), 2);
  assert.equal(result.phrasesResult.idMap.get(-2), 3);
  assert.equal(result.sentencesResult.idMap.get(-3), 1);
  assert.equal(result.commitSha, 'new-commit-2');
  assert.equal(result.commitUrl, 'https://github.com/u/r/commit/new-commit-2');
  assert.equal(result.message, 'Add 2 words and 1 sentence in one commit');
});

test('publishBatchToGitHub only touches phrases.json when only word drafts exist', async () => {
  const fetchedUrls = [];
  let treeEntries = [];

  const mockFetch = async (url, options = {}) => {
    const method = (options.method || 'GET').toUpperCase();
    fetchedUrls.push(`${method} ${url}`);
    const body = options.body ? JSON.parse(options.body) : null;

    if (method === 'GET' && url.includes('/git/ref/heads/main')) {
      return new Response(JSON.stringify({ object: { sha: 'head-1' } }), { status: 200 });
    }
    if (method === 'GET' && url.includes('/git/commits/head-1')) {
      return new Response(JSON.stringify({ tree: { sha: 'tree-1' } }), { status: 200 });
    }
    if (method === 'GET' && url.includes('/contents/public/data/phrases.json')) {
      return new Response(JSON.stringify({ sha: 's1', content: utf8ToBase64('[]') }), { status: 200 });
    }
    if (method === 'POST' && url.endsWith('/git/blobs')) {
      return new Response(JSON.stringify({ sha: 'blob-only-words' }), { status: 201 });
    }
    if (method === 'POST' && url.endsWith('/git/trees')) {
      treeEntries = body.tree;
      return new Response(JSON.stringify({ sha: 'new-tree' }), { status: 201 });
    }
    if (method === 'POST' && url.endsWith('/git/commits')) {
      return new Response(JSON.stringify({ sha: 'commit-1', html_url: 'https://github.com/u/r/commit/1' }), {
        status: 201,
      });
    }
    if (method === 'PATCH' && url.includes('/git/refs/heads/main')) {
      return new Response(JSON.stringify({ object: { sha: 'commit-1' } }), { status: 200 });
    }

    throw new Error(`Unexpected request: ${method} ${url}`);
  };

  const result = await publishBatchToGitHub(
    { owner: 'u', repo: 'r', branch: 'main', token: 'tok' },
    [{ target: 'word', type: 'create', tempId: -1, payload: makePhrasePayload('हंसः'), label: 'हंसः' }],
    '',
    mockFetch
  );

  assert.equal(
    fetchedUrls.some((entry) => entry.includes('sentences.json')),
    false
  );
  assert.equal(treeEntries.length, 1);
  assert.equal(treeEntries[0].path, 'public/data/phrases.json');
  assert.equal(result.sentencesResult, null);
  assert.equal(result.message, 'Add word: हंसः');
});
