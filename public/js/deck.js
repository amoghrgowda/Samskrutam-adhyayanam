/**
 * Shared shuffled flashcard deck and category filtering utilities
 * for both Word Flashcards and Sentence Revision.
 */

export const CATEGORY_ALL = 'ALL';
export const CATEGORY_UNCATEGORIZED = '__UNCATEGORIZED__';

export function fisherYatesShuffle(items, avoidFirstId = null) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  if (arr.length > 1 && avoidFirstId !== null && arr[0] === avoidFirstId) {
    const swapIdx = 1 + Math.floor(Math.random() * (arr.length - 1));
    [arr[0], arr[swapIdx]] = [arr[swapIdx], arr[0]];
  }
  return arr;
}

export function createDeckState() {
  return {
    mode: 'all', // 'all' | 'favorites'
    category: CATEGORY_ALL,
    order: [],
    index: 0,
    isFlipped: false,
  };
}

export function matchesCategoryFilter(phrase, categoryFilter = CATEGORY_ALL) {
  if (!categoryFilter || categoryFilter === CATEGORY_ALL) return true;
  const cat = (phrase.category || '').trim();
  if (categoryFilter === CATEGORY_UNCATEGORIZED) return cat === '';
  return cat === categoryFilter;
}

export function getCategorySummary(allPhrases) {
  const counts = new Map();
  let uncategorizedCount = 0;

  for (const item of allPhrases) {
    const cat = (item.category || '').trim();
    if (!cat) {
      uncategorizedCount += 1;
    } else {
      counts.set(cat, (counts.get(cat) || 0) + 1);
    }
  }

  const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
  const categories = Array.from(counts.entries())
    .sort(([a], [b]) => collator.compare(a, b))
    .map(([name, count]) => ({ name, count }));

  return { categories, uncategorizedCount };
}

export function getPoolIds(allPhrases, mode, categoryFilter = CATEGORY_ALL) {
  return allPhrases
    .filter((p) => (mode === 'favorites' ? p.is_favorite : true))
    .filter((p) => matchesCategoryFilter(p, categoryFilter))
    .map((p) => p.id);
}

export function rebuildDeck(deck, allPhrases, { preserveCurrentId = null, resetIndex = true } = {}) {
  const poolIds = getPoolIds(allPhrases, deck.mode, deck.category);
  deck.order = fisherYatesShuffle(poolIds);

  if (preserveCurrentId !== null && deck.order.includes(preserveCurrentId)) {
    const idx = deck.order.indexOf(preserveCurrentId);
    [deck.order[0], deck.order[idx]] = [deck.order[idx], deck.order[0]];
    deck.index = 0;
  } else if (resetIndex) {
    deck.index = 0;
  } else {
    deck.index = Math.min(deck.index, Math.max(0, deck.order.length - 1));
  }
  deck.isFlipped = false;
}

export function getCurrentDeckPhrase(deck, allPhrases) {
  if (deck.order.length === 0) return null;
  const id = deck.order[deck.index];
  return allPhrases.find((p) => p.id === id) || null;
}

export function syncDeckWithPhrases(deck, allPhrases, newlyCreatedId = null) {
  const validIds = new Set(getPoolIds(allPhrases, deck.mode, deck.category));
  const currentId = getCurrentDeckPhrase(deck, allPhrases)?.id ?? null;

  deck.order = deck.order.filter((id) => validIds.has(id));
  for (const id of validIds) {
    if (!deck.order.includes(id)) {
      const insertAt = Math.min(deck.index + 1, deck.order.length);
      deck.order.splice(insertAt, 0, id);
    }
  }

  if (deck.order.length === 0) {
    deck.index = 0;
    deck.isFlipped = false;
  } else if (currentId !== null && deck.order.includes(currentId)) {
    deck.index = deck.order.indexOf(currentId);
  } else {
    deck.index = Math.min(deck.index, deck.order.length - 1);
    deck.isFlipped = false;
  }

  if (newlyCreatedId !== null && validIds.has(newlyCreatedId) && !deck.order.includes(newlyCreatedId)) {
    deck.order.push(newlyCreatedId);
  }
}

/**
 * Advances to the next card in the shuffled deck, reshuffling on wrap-around.
 * Returns `{ wrapped: boolean }`.
 */
export function advanceDeck(deck) {
  if (deck.order.length === 0) return { wrapped: false };
  if (deck.index + 1 < deck.order.length) {
    deck.index += 1;
    deck.isFlipped = false;
    return { wrapped: false };
  }
  const lastId = deck.order[deck.order.length - 1];
  deck.order = fisherYatesShuffle(deck.order, lastId);
  deck.index = 0;
  deck.isFlipped = false;
  return { wrapped: deck.order.length > 1 };
}

export function stepBackDeck(deck) {
  if (deck.order.length === 0) return;
  deck.index = (deck.index - 1 + deck.order.length) % deck.order.length;
  deck.isFlipped = false;
}

/**
 * Schedules the current card to appear again a few cards later in the same round
 * (for active recall when the learner needs another pass), then moves to the next card.
 * Returns `{ requeued: boolean, offset: number }`.
 */
export function requeueCurrentCardSoon(deck, offset = 3) {
  if (deck.order.length <= 1) {
    deck.isFlipped = false;
    return { requeued: false, offset: 0 };
  }

  const currentId = deck.order[deck.index];
  deck.order.splice(deck.index, 1);

  let nextIndex = deck.index;
  if (nextIndex >= deck.order.length) {
    nextIndex = 0;
  }

  const insertAt = Math.min(nextIndex + offset, deck.order.length);
  deck.order.splice(insertAt, 0, currentId);

  deck.index = nextIndex;
  deck.isFlipped = false;
  return { requeued: true, offset: insertAt - nextIndex };
}
