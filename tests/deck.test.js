import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceDeck,
  CATEGORY_ALL,
  CATEGORY_UNCATEGORIZED,
  createDeckState,
  getCategorySummary,
  rebuildDeck,
  requeueCurrentCardSoon,
  stepBackDeck,
  syncDeckWithPhrases,
} from '../public/js/deck.js';

const SAMPLE_PHRASES = [
  { id: 1, category: 'Gach Root', is_favorite: false },
  { id: 2, category: 'Gach Root', is_favorite: true },
  { id: 3, category: 'Gach Root', is_favorite: false },
  { id: 4, category: 'Greetings', is_favorite: true },
  { id: 5, category: '', is_favorite: false },
];

test('rebuildDeck and advanceDeck visit every card before reshuffling', () => {
  const deck = createDeckState();
  rebuildDeck(deck, SAMPLE_PHRASES);
  assert.equal(deck.order.length, 5);
  assert.equal(deck.index, 0);

  const visited = [deck.order[deck.index]];
  for (let i = 0; i < 4; i += 1) {
    const res = advanceDeck(deck);
    assert.equal(res.wrapped, false);
    visited.push(deck.order[deck.index]);
  }
  assert.equal(new Set(visited).size, 5);

  const lastShown = deck.order[deck.index];
  const wrapRes = advanceDeck(deck);
  assert.equal(wrapRes.wrapped, true);
  assert.equal(deck.index, 0);
  assert.notEqual(deck.order[0], lastShown);
});

test('category filtering and getCategorySummary group sentences accurately', () => {
  const summary = getCategorySummary(SAMPLE_PHRASES);
  assert.deepEqual(summary, {
    categories: [
      { name: 'Gach Root', count: 3 },
      { name: 'Greetings', count: 1 },
    ],
    uncategorizedCount: 1,
  });

  const deck = createDeckState();
  deck.category = 'Gach Root';
  rebuildDeck(deck, SAMPLE_PHRASES);
  assert.equal(deck.order.length, 3);
  assert.deepEqual([...deck.order].sort((a, b) => a - b), [1, 2, 3]);

  deck.category = CATEGORY_UNCATEGORIZED;
  rebuildDeck(deck, SAMPLE_PHRASES);
  assert.deepEqual(deck.order, [5]);

  deck.category = CATEGORY_ALL;
  rebuildDeck(deck, SAMPLE_PHRASES);
  assert.equal(deck.order.length, 5);
});

test('requeueCurrentCardSoon schedules current card later without repeating immediately', () => {
  const deck = { mode: 'all', category: CATEGORY_ALL, order: [1, 2, 3, 4, 5], index: 0, isFlipped: true };
  const firstMove = requeueCurrentCardSoon(deck, 3);
  assert.deepEqual(firstMove, { requeued: true, offset: 3 });
  assert.deepEqual(deck.order, [2, 3, 4, 1, 5]);
  assert.equal(deck.index, 0);
  assert.equal(deck.isFlipped, false);

  const endDeck = { mode: 'all', category: CATEGORY_ALL, order: [1, 2, 3, 4, 5], index: 4, isFlipped: true };
  const endMove = requeueCurrentCardSoon(endDeck, 3);
  assert.deepEqual(endMove, { requeued: true, offset: 3 });
  assert.deepEqual(endDeck.order, [1, 2, 3, 5, 4]);
  assert.equal(endDeck.index, 0);
  assert.equal(endDeck.isFlipped, false);
});

test('stepBackDeck and syncDeckWithPhrases handle favorites and categories cleanly', () => {
  const deck = { mode: 'favorites', category: CATEGORY_ALL, order: [2, 4], index: 0, isFlipped: true };
  stepBackDeck(deck);
  assert.equal(deck.index, 1);
  assert.equal(deck.isFlipped, false);

  const updatedPhrases = SAMPLE_PHRASES.map((p) => (p.id === 4 ? { ...p, is_favorite: false } : p));
  syncDeckWithPhrases(deck, updatedPhrases);
  assert.deepEqual(deck.order, [2]);
  assert.equal(deck.index, 0);
});
