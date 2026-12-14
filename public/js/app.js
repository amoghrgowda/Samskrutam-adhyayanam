import { validatePhraseFields, validateSentenceFields } from '../shared/phrase-schema.js';
import {
  devanagariToKannada,
  getInitialGroupKey,
  sortPhrases,
} from '../shared/transliterate.js';
import {
  advanceDeck,
  CATEGORY_ALL,
  CATEGORY_UNCATEGORIZED,
  createDeckState,
  fisherYatesShuffle,
  getCategorySummary,
  getCurrentDeckPhrase,
  matchesCategoryFilter,
  rebuildDeck,
  requeueCurrentCardSoon,
  stepBackDeck,
  syncDeckWithPhrases,
} from './deck.js';
import {
  detectGitHubPagesRepo,
  fetchRepoJsonFromGitHub,
  mergeFavoritesWithOverrides,
  mutateRepoJsonOnGitHub,
  validateClientPhrasePayload,
  validateClientSentencePayload,
} from './github-sync.js';

const STORAGE_KEYS = {
  wordFavorites: 'samskrutham_favorites_v1',
  sentenceFavorites: 'samskrutham_sentence_favorites_v1',
  ghConfig: 'samskrutham_gh_admin_v1',
};

const state = {
  backendMode: 'api', // 'api' | 'github-pages'
  ghConfig: {
    owner: '',
    repo: '',
    branch: 'main',
    filePath: 'public/data/phrases.json',
    sentencesPath: 'public/data/sentences.json',
    token: '',
  },
  ghConnected: false,
  isSaving: false,

  // Independent collections
  allPhrases: [],
  allSentences: [],
  activeView: 'flashcards',
  adminMode: 'words', // 'words' | 'sentences'

  // Word Flashcard deck
  wordDeck: createDeckState(),
  showFrontKannada: true,

  // Random Sentences deck
  sentenceDeck: createDeckState(),
  sentencePromptMode: 'meaning-to-sanskrit', // 'meaning-to-sanskrit' | 'sanskrit-to-meaning'
  sentenceShowFrontKannada: true,

  // Alphabetical Directory (words only)
  dirSort: 'sanskrit',
  dirSearch: '',
  dirFavoritesOnly: false,

  // Admin Word Form state
  editingWordId: null,
  autoTranslitWord: true,
  manualWordKanTouched: false,
  manualExampleKanTouched: false,
  manageWordSearch: '',
  pendingDeleteWordId: null,

  // Admin Sentence Form state
  editingSentenceId: null,
  autoTranslitSentence: true,
  keepCategoryOnAdd: true,
  manualSentKanTouched: false,
  manageSentSearch: '',
  manageSentCategory: CATEGORY_ALL,
  pendingDeleteSentenceId: null,
};

const el = {
  statWords: document.getElementById('stat-words'),
  statSentences: document.getElementById('stat-sentences'),
  navTabs: Array.from(document.querySelectorAll('.nav-tab')),
  viewPanels: {
    flashcards: document.getElementById('view-flashcards'),
    directory: document.getElementById('view-directory'),
    admin: document.getElementById('view-admin'),
    sentences: document.getElementById('view-sentences'),
  },

  // Word Flashcards
  deckFilterAll: document.getElementById('deck-filter-all'),
  deckFilterFav: document.getElementById('deck-filter-fav'),
  deckCountAll: document.getElementById('deck-count-all'),
  deckCountFav: document.getElementById('deck-count-fav'),
  toggleFrontKannada: document.getElementById('toggle-front-kannada'),
  deckProgress: document.getElementById('deck-progress'),
  btnReshuffle: document.getElementById('btn-reshuffle'),
  flashcardStage: document.getElementById('flashcard-stage'),
  flashcard: document.getElementById('flashcard'),
  fcWordDev: document.getElementById('fc-word-devanagari'),
  fcWordKanFront: document.getElementById('fc-word-kannada-front'),
  fcFrontKanWrap: document.getElementById('fc-front-kannada-wrap'),
  fcBackWordDev: document.getElementById('fc-back-word-devanagari'),
  fcBackWordKan: document.getElementById('fc-back-word-kannada'),
  fcMeaningEn: document.getElementById('fc-meaning-english'),
  fcMeaningKan: document.getElementById('fc-meaning-kannada'),
  fcExampleDev: document.getElementById('fc-example-devanagari'),
  fcExampleKan: document.getElementById('fc-example-kannada'),
  fcExampleMeaning: document.getElementById('fc-example-meaning'),
  favBtnFront: document.getElementById('card-fav-front'),
  favBtnBack: document.getElementById('card-fav-back'),
  btnCardEdit: document.getElementById('btn-card-edit'),
  btnPrevCard: document.getElementById('btn-prev-card'),
  btnFlipCard: document.getElementById('btn-flip-card'),
  btnNextCard: document.getElementById('btn-next-card'),
  flashcardEmpty: document.getElementById('flashcard-empty'),
  flashcardEmptyTitle: document.getElementById('flashcard-empty-title'),
  flashcardEmptyDesc: document.getElementById('flashcard-empty-desc'),
  btnEmptyShowAll: document.getElementById('btn-empty-show-all'),
  btnEmptyOpenAdmin: document.getElementById('btn-empty-open-admin'),

  // Alphabetical Directory
  dirTotalCount: document.getElementById('dir-total-count'),
  dirSortBtns: Array.from(document.querySelectorAll('#view-directory [data-sort]')),
  dirSearch: document.getElementById('dir-search'),
  dirFavOnly: document.getElementById('dir-favorites-only'),
  alphaJumpBar: document.getElementById('alpha-jump-bar'),
  directoryList: document.getElementById('directory-list'),
  directoryEmpty: document.getElementById('directory-empty'),
  dirEmptyTitle: document.getElementById('dir-empty-title'),
  dirEmptyDesc: document.getElementById('dir-empty-desc'),
  btnDirReset: document.getElementById('btn-dir-reset'),
  btnDirOpenAdmin: document.getElementById('btn-dir-open-admin'),

  // Admin shared & switcher
  adminTabWords: document.getElementById('admin-tab-words'),
  adminTabSentences: document.getElementById('admin-tab-sentences'),
  adminWordBadge: document.getElementById('admin-word-badge'),
  adminSentenceBadge: document.getElementById('admin-sentence-badge'),
  adminWordPanel: document.getElementById('admin-word-panel'),
  adminSentencePanel: document.getElementById('admin-sentence-panel'),
  ghAdminPanel: document.getElementById('gh-admin-panel'),
  ghStatusPill: document.getElementById('gh-status-pill'),
  ghOwner: document.getElementById('gh-owner'),
  ghRepo: document.getElementById('gh-repo'),
  ghBranch: document.getElementById('gh-branch'),
  ghToken: document.getElementById('gh-token'),
  btnGhConnect: document.getElementById('btn-gh-connect'),
  btnGhDisconnect: document.getElementById('btn-gh-disconnect'),

  // Admin Word Form
  adminFormTitle: document.getElementById('admin-form-title'),
  btnCancelEdit: document.getElementById('btn-cancel-edit'),
  phraseForm: document.getElementById('phrase-form'),
  editingIdInput: document.getElementById('editing-id'),
  inputWordDev: document.getElementById('input-word-dev'),
  inputMeaningEn: document.getElementById('input-meaning-en'),
  inputExampleDev: document.getElementById('input-example-dev'),
  inputExampleMeaning: document.getElementById('input-example-meaning'),
  inputWordKan: document.getElementById('input-word-kan'),
  inputMeaningKan: document.getElementById('input-meaning-kan'),
  inputExampleKan: document.getElementById('input-example-kan'),
  inputIsFavorite: document.getElementById('input-is-favorite'),
  toggleAutoTranslit: document.getElementById('toggle-auto-translit'),
  btnAutoTranslit: document.getElementById('btn-auto-translit'),
  btnClearForm: document.getElementById('btn-clear-form'),
  btnSubmitPhrase: document.getElementById('btn-submit-phrase'),
  formFeedback: document.getElementById('form-feedback'),
  prevWordDev: document.getElementById('prev-word-dev'),
  prevWordKan: document.getElementById('prev-word-kan'),
  prevMeaningEn: document.getElementById('prev-meaning-en'),
  prevMeaningKan: document.getElementById('prev-meaning-kan'),
  prevExampleDev: document.getElementById('prev-example-dev'),
  prevExampleKan: document.getElementById('prev-example-kan'),
  prevExampleMeaning: document.getElementById('prev-example-meaning'),
  manageCount: document.getElementById('manage-count'),
  manageSearch: document.getElementById('manage-search'),
  manageList: document.getElementById('manage-list'),

  // Admin Sentence Form
  sentFormTitle: document.getElementById('sent-form-title'),
  btnSentCancelEdit: document.getElementById('btn-sent-cancel-edit'),
  sentenceForm: document.getElementById('sentence-form'),
  sentEditingIdInput: document.getElementById('sent-editing-id'),
  sentInputCategory: document.getElementById('sent-input-category'),
  toggleKeepCategory: document.getElementById('toggle-keep-category'),
  sentCategorySuggestions: document.getElementById('sent-category-suggestions'),
  sentCategoryChips: document.getElementById('sent-category-chips'),
  sentInputDev: document.getElementById('sent-input-dev'),
  sentInputMeaning: document.getElementById('sent-input-meaning'),
  toggleSentAutoTranslit: document.getElementById('toggle-sent-auto-translit'),
  btnSentAutoTranslit: document.getElementById('btn-sent-auto-translit'),
  sentInputKan: document.getElementById('sent-input-kan'),
  sentInputFavorite: document.getElementById('sent-input-favorite'),
  btnSentClearForm: document.getElementById('btn-sent-clear-form'),
  btnSubmitSentence: document.getElementById('btn-submit-sentence'),
  sentFormFeedback: document.getElementById('sent-form-feedback'),
  prevSentCategory: document.getElementById('prev-sent-category'),
  prevSentMeaning: document.getElementById('prev-sent-meaning'),
  prevSentDev: document.getElementById('prev-sent-dev'),
  prevSentKan: document.getElementById('prev-sent-kan'),
  sentManageCount: document.getElementById('sent-manage-count'),
  sentManageCategory: document.getElementById('sent-manage-category'),
  sentManageSearch: document.getElementById('sent-manage-search'),
  sentManageList: document.getElementById('sent-manage-list'),

  // Random Sentences View
  sentFilterAll: document.getElementById('sent-filter-all'),
  sentFilterFav: document.getElementById('sent-filter-fav'),
  sentCountAll: document.getElementById('sent-count-all'),
  sentCountFav: document.getElementById('sent-count-fav'),
  sentCategoryFilter: document.getElementById('sent-category-filter'),
  sentModeRecall: document.getElementById('sent-mode-recall'),
  sentModeRead: document.getElementById('sent-mode-read'),
  sentKannadaToggleWrap: document.getElementById('sent-kannada-toggle-wrap'),
  toggleSentFrontKannada: document.getElementById('toggle-sent-front-kannada'),
  sentProgress: document.getElementById('sent-progress'),
  btnSentReshuffle: document.getElementById('btn-sent-reshuffle'),
  sentenceStage: document.getElementById('sentence-stage'),
  sentenceCard: document.getElementById('sentence-card'),
  scFrontLabel: document.getElementById('sc-front-label'),
  scFrontCategory: document.getElementById('sc-front-category'),
  scBackCategory: document.getElementById('sc-back-category'),
  scFavFront: document.getElementById('sc-fav-front'),
  scFavBack: document.getElementById('sc-fav-back'),
  scFrontMain: document.getElementById('sc-front-main'),
  scFrontKannadaWrap: document.getElementById('sc-front-kannada-wrap'),
  scFrontKannada: document.getElementById('sc-front-kannada'),
  scFrontFooter: document.getElementById('sc-front-footer'),
  scBackDev: document.getElementById('sc-back-dev'),
  scBackKan: document.getElementById('sc-back-kan'),
  scBackMeaning: document.getElementById('sc-back-meaning'),
  btnScEdit: document.getElementById('btn-sc-edit'),
  btnSentPrev: document.getElementById('btn-sent-prev'),
  btnSentFlip: document.getElementById('btn-sent-flip'),
  btnSentRequeue: document.getElementById('btn-sent-requeue'),
  btnSentNext: document.getElementById('btn-sent-next'),
  sentenceEmpty: document.getElementById('sentence-empty'),
  sentEmptyTitle: document.getElementById('sent-empty-title'),
  sentEmptyDesc: document.getElementById('sent-empty-desc'),
  btnSentEmptyAll: document.getElementById('btn-sent-empty-all'),
  btnSentEmptyAdmin: document.getElementById('btn-sent-empty-admin'),

  toast: document.getElementById('toast'),
};

let toastTimer = null;

function showToast(message) {
  el.toast.textContent = message;
  el.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.toast.classList.add('hidden');
  }, 2600);
}

async function apiFetch(url, options = {}) {
  const response = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data;
}

function loadSavedFavoritesMap(storageKey) {
  try {
    const raw = localStorage.getItem(storageKey);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveFavoriteOverride(storageKey, id, isFavorite) {
  const map = loadSavedFavoritesMap(storageKey);
  map[String(id)] = Boolean(isFavorite);
  localStorage.setItem(storageKey, JSON.stringify(map));
}

function setCategoryBadge(badgeEl, category) {
  const cat = (category || '').trim();
  if (!cat) {
    badgeEl.textContent = '';
    badgeEl.classList.add('hidden');
    return;
  }
  badgeEl.textContent = cat;
  badgeEl.classList.remove('hidden');
}

function populateSentenceCategorySelect(selectEl, currentVal, allLabel = 'All Categories') {
  const { categories, uncategorizedCount } = getCategorySummary(state.allSentences);
  selectEl.replaceChildren();

  const allOpt = document.createElement('option');
  allOpt.value = CATEGORY_ALL;
  allOpt.textContent = `${allLabel} (${state.allSentences.length})`;
  selectEl.appendChild(allOpt);

  for (const { name, count } of categories) {
    const opt = document.createElement('option');
    opt.value = name;
    opt.textContent = `${name} (${count})`;
    selectEl.appendChild(opt);
  }

  if (uncategorizedCount > 0 && categories.length > 0) {
    const uncatOpt = document.createElement('option');
    uncatOpt.value = CATEGORY_UNCATEGORIZED;
    uncatOpt.textContent = `Uncategorized (${uncategorizedCount})`;
    selectEl.appendChild(uncatOpt);
  }

  const validValues = new Set(Array.from(selectEl.options).map((o) => o.value));
  const resolved = validValues.has(currentVal) ? currentVal : CATEGORY_ALL;
  selectEl.value = resolved;
  return resolved;
}

function renderSentenceCategoryHelpers() {
  const { categories } = getCategorySummary(state.allSentences);
  const currentCat = el.sentInputCategory.value.trim();

  el.sentCategorySuggestions.replaceChildren();
  el.sentCategoryChips.replaceChildren();

  if (categories.length === 0) {
    el.sentCategoryChips.classList.add('hidden');
    return;
  }

  el.sentCategoryChips.classList.remove('hidden');
  for (const { name } of categories) {
    const opt = document.createElement('option');
    opt.value = name;
    el.sentCategorySuggestions.appendChild(opt);

    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `category-chip ${currentCat === name ? 'is-selected' : ''}`.trim();
    chip.textContent = name;
    chip.addEventListener('click', () => {
      el.sentInputCategory.value = name;
      renderSentenceCategoryHelpers();
      updateSentencePreview();
    });
    el.sentCategoryChips.appendChild(chip);
  }
}

function renderSentenceCategorySelectors() {
  state.sentenceDeck.category = populateSentenceCategorySelect(
    el.sentCategoryFilter,
    state.sentenceDeck.category,
    'All Categories'
  );
  state.manageSentCategory = populateSentenceCategorySelect(
    el.sentManageCategory,
    state.manageSentCategory,
    'All Categories'
  );
  renderSentenceCategoryHelpers();
}

function syncWordDeck(newlyCreatedId = null) {
  syncDeckWithPhrases(state.wordDeck, state.allPhrases, newlyCreatedId);
}

function syncSentenceDeck(newlyCreatedId = null) {
  renderSentenceCategorySelectors();
  syncDeckWithPhrases(state.sentenceDeck, state.allSentences, newlyCreatedId);
}

function updateStatsUI() {
  const totalWords = state.allPhrases.length;
  const favWords = state.allPhrases.filter((p) => p.is_favorite).length;
  const totalSentences = state.allSentences.length;
  const favSentences = state.allSentences.filter((s) => s.is_favorite).length;

  el.statWords.textContent = `${totalWords} ${totalWords === 1 ? 'Word' : 'Words'}`;
  el.statSentences.textContent = `${totalSentences} ${totalSentences === 1 ? 'Sentence' : 'Sentences'}`;

  el.deckCountAll.textContent = String(totalWords);
  el.deckCountFav.textContent = String(favWords);
  el.dirTotalCount.textContent = String(totalWords);
  el.manageCount.textContent = String(totalWords);
  el.adminWordBadge.textContent = String(totalWords);

  el.sentCountAll.textContent = String(totalSentences);
  el.sentCountFav.textContent = String(favSentences);
  el.sentManageCount.textContent = String(totalSentences);
  el.adminSentenceBadge.textContent = String(totalSentences);
}

function applyFavoriteButtonState(btn, isFavorited) {
  btn.classList.toggle('is-favorited', isFavorited);
  btn.setAttribute('aria-pressed', isFavorited ? 'true' : 'false');
  btn.querySelector('.fav-star').textContent = isFavorited ? '★' : '☆';
  btn.querySelector('.fav-label').textContent = isFavorited ? 'Favorited' : 'Favorite';
}

function renderDeckEmptyState({
  deck,
  totalCount,
  stageEl,
  emptyEl,
  progressEl,
  titleEl,
  descEl,
  showAllBtn,
  nounPlural,
  progressPrefix,
  emptyDescWhenZero,
}) {
  stageEl.classList.add('hidden');
  emptyEl.classList.remove('hidden');
  progressEl.textContent = `${progressPrefix} 0 of 0`;

  if (totalCount === 0) {
    titleEl.textContent = `No Sanskrit ${nounPlural} added yet`;
    descEl.textContent = emptyDescWhenZero;
    showAllBtn.classList.add('hidden');
  } else if (deck.mode === 'favorites' && deck.category !== CATEGORY_ALL) {
    titleEl.textContent = `No favorite ${nounPlural} in this category`;
    descEl.textContent = 'Switch back to all categories or star a sentence in this category.';
    showAllBtn.classList.remove('hidden');
  } else if (deck.mode === 'favorites') {
    titleEl.textContent = `No favorite ${nounPlural} yet`;
    descEl.textContent = `Star any ${nounPlural.slice(0, -1)} while studying to build your Favorites deck.`;
    showAllBtn.classList.remove('hidden');
  } else {
    titleEl.textContent = `No ${nounPlural} in this category`;
    descEl.textContent = 'Select another category or add an entry to this category in Admin Studio.';
    showAllBtn.classList.remove('hidden');
  }
}

function renderFlashcardView() {
  const deck = state.wordDeck;
  el.deckFilterAll.classList.toggle('is-active', deck.mode === 'all');
  el.deckFilterFav.classList.toggle('is-active', deck.mode === 'favorites');
  el.fcFrontKanWrap.classList.toggle('hidden', !state.showFrontKannada);

  const card = getCurrentDeckPhrase(deck, state.allPhrases);
  if (!card) {
    renderDeckEmptyState({
      deck,
      totalCount: state.allPhrases.length,
      stageEl: el.flashcardStage,
      emptyEl: el.flashcardEmpty,
      progressEl: el.deckProgress,
      titleEl: el.flashcardEmptyTitle,
      descEl: el.flashcardEmptyDesc,
      showAllBtn: el.btnEmptyShowAll,
      nounPlural: 'words',
      progressPrefix: 'Card',
      emptyDescWhenZero:
        'Head to Admin Studio → Word Flashcards to add your first Sanskrit word, meaning, usage, and Kannada transliterations.',
    });
    return;
  }

  el.flashcardStage.classList.remove('hidden');
  el.flashcardEmpty.classList.add('hidden');
  el.deckProgress.textContent = `Card ${deck.index + 1} of ${deck.order.length}`;

  el.fcWordDev.textContent = card.word_devanagari;
  el.fcWordKanFront.textContent = card.word_kannada;
  el.fcBackWordDev.textContent = card.word_devanagari;
  el.fcBackWordKan.textContent = card.word_kannada;
  el.fcMeaningEn.textContent = card.meaning_english;
  el.fcMeaningKan.textContent = card.meaning_kannada;
  el.fcExampleDev.textContent = card.example_devanagari;
  el.fcExampleKan.textContent = card.example_kannada;
  el.fcExampleMeaning.textContent = card.example_meaning || '—';

  applyFavoriteButtonState(el.favBtnFront, card.is_favorite);
  applyFavoriteButtonState(el.favBtnBack, card.is_favorite);
  el.flashcard.classList.toggle('is-flipped', deck.isFlipped);
}

function renderSentencesView() {
  const deck = state.sentenceDeck;
  const isRecallMode = state.sentencePromptMode === 'meaning-to-sanskrit';

  el.sentFilterAll.classList.toggle('is-active', deck.mode === 'all');
  el.sentFilterFav.classList.toggle('is-active', deck.mode === 'favorites');
  el.sentModeRecall.classList.toggle('is-active', isRecallMode);
  el.sentModeRead.classList.toggle('is-active', !isRecallMode);
  el.sentKannadaToggleWrap.classList.toggle('hidden', isRecallMode);

  const card = getCurrentDeckPhrase(deck, state.allSentences);
  if (!card) {
    renderDeckEmptyState({
      deck,
      totalCount: state.allSentences.length,
      stageEl: el.sentenceStage,
      emptyEl: el.sentenceEmpty,
      progressEl: el.sentProgress,
      titleEl: el.sentEmptyTitle,
      descEl: el.sentEmptyDesc,
      showAllBtn: el.btnSentEmptyAll,
      nounPlural: 'sentences',
      progressPrefix: 'Sentence',
      emptyDescWhenZero:
        'Head to Admin Studio → Random Sentences to add sentences and group them by category.',
    });
    return;
  }

  el.sentenceStage.classList.remove('hidden');
  el.sentenceEmpty.classList.add('hidden');
  el.sentProgress.textContent = `Sentence ${deck.index + 1} of ${deck.order.length}`;

  if (isRecallMode) {
    el.scFrontLabel.textContent = 'How do you say this in Sanskrit?';
    el.scFrontMain.className = 'sentence-prompt-meaning';
    el.scFrontMain.textContent = card.sentence_meaning;
    el.scFrontKannadaWrap.classList.add('hidden');
    el.scFrontFooter.innerHTML =
      'Say it aloud, then click or press <kbd>Space</kbd> to verify';
  } else {
    el.scFrontLabel.textContent = 'Read & recall the meaning';
    el.scFrontMain.className = 'sentence-prompt-devanagari devanagari';
    el.scFrontMain.textContent = card.sentence_devanagari;
    el.scFrontKannadaWrap.classList.toggle('hidden', !state.sentenceShowFrontKannada);
    el.scFrontKannada.textContent = card.sentence_kannada;
    el.scFrontFooter.innerHTML =
      'Click card or press <kbd>Space</kbd> to reveal sentence meaning';
  }

  el.scBackDev.textContent = card.sentence_devanagari;
  el.scBackKan.textContent = card.sentence_kannada;
  el.scBackMeaning.textContent = card.sentence_meaning;
  setCategoryBadge(el.scFrontCategory, card.category);
  setCategoryBadge(el.scBackCategory, card.category);

  applyFavoriteButtonState(el.scFavFront, card.is_favorite);
  applyFavoriteButtonState(el.scFavBack, card.is_favorite);
  el.sentenceCard.classList.toggle('is-flipped', deck.isFlipped);
}

function makeTag(text, extraClass = '') {
  const span = document.createElement('span');
  span.className = `script-tag ${extraClass}`.trim();
  span.textContent = text;
  return span;
}

function renderDirectoryView() {
  for (const btn of el.dirSortBtns) {
    btn.classList.toggle('is-active', btn.dataset.sort === state.dirSort);
  }

  let items = sortPhrases(state.allPhrases, state.dirSort);

  if (state.dirFavoritesOnly) {
    items = items.filter((p) => p.is_favorite);
  }

  const q = state.dirSearch.trim().toLowerCase();
  if (q) {
    items = items.filter(
      (p) =>
        p.word_devanagari.toLowerCase().includes(q) ||
        p.meaning_english.toLowerCase().includes(q) ||
        p.example_devanagari.toLowerCase().includes(q) ||
        p.example_meaning.toLowerCase().includes(q) ||
        p.word_kannada.toLowerCase().includes(q) ||
        p.meaning_kannada.toLowerCase().includes(q) ||
        p.example_kannada.toLowerCase().includes(q)
    );
  }

  el.directoryList.replaceChildren();
  el.alphaJumpBar.replaceChildren();

  if (items.length === 0) {
    el.alphaJumpBar.classList.add('hidden');
    el.directoryEmpty.classList.remove('hidden');
    if (state.allPhrases.length === 0) {
      el.dirEmptyTitle.textContent = 'Your word collection is empty';
      el.dirEmptyDesc.textContent =
        'Add your first Sanskrit word flashcard in Admin Studio to see it listed alphabetically here.';
      el.btnDirReset.classList.add('hidden');
    } else {
      el.dirEmptyTitle.textContent = 'No matching words found';
      el.dirEmptyDesc.textContent =
        'Try clearing your search filter or add a new Sanskrit word in Admin Studio.';
      el.btnDirReset.classList.remove('hidden');
    }
    return;
  }

  el.alphaJumpBar.classList.remove('hidden');
  el.directoryEmpty.classList.add('hidden');

  const groups = new Map();
  for (const item of items) {
    const sourceText =
      state.dirSort === 'kannada'
        ? item.word_kannada
        : state.dirSort === 'meaning'
          ? item.meaning_english
          : item.word_devanagari;
    const key = getInitialGroupKey(sourceText, state.dirSort);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }

  let sectionIdx = 0;
  for (const [letter, groupItems] of groups.entries()) {
    const sectionId = `alpha-section-${sectionIdx}`;
    sectionIdx += 1;

    const jumpBtn = document.createElement('button');
    jumpBtn.type = 'button';
    jumpBtn.className = 'jump-pill';
    if (state.dirSort === 'kannada') jumpBtn.classList.add('kannada');
    jumpBtn.textContent = letter;
    jumpBtn.title = `Jump to ${letter}`;
    jumpBtn.addEventListener('click', () => {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    el.alphaJumpBar.appendChild(jumpBtn);

    const section = document.createElement('section');
    section.className = 'alpha-section';

    const header = document.createElement('div');
    header.className = 'alpha-section-header';
    header.id = sectionId;

    const badge = document.createElement('div');
    badge.className = `alpha-badge ${state.dirSort === 'kannada' ? 'kannada' : ''}`.trim();
    badge.textContent = letter;

    const countLabel = document.createElement('span');
    countLabel.className = 'alpha-section-count';
    countLabel.textContent = `${groupItems.length} ${groupItems.length === 1 ? 'entry' : 'entries'}`;

    header.append(badge, countLabel);
    section.appendChild(header);

    const grid = document.createElement('div');
    grid.className = 'alpha-grid';

    for (const item of groupItems) {
      const card = document.createElement('article');
      card.className = 'dir-card';

      const top = document.createElement('div');
      top.className = 'dir-card-top';

      const wordsWrap = document.createElement('div');
      const wordDev = document.createElement('div');
      wordDev.className = 'dir-word-dev devanagari';
      wordDev.textContent = item.word_devanagari;
      const wordKan = document.createElement('div');
      wordKan.className = 'dir-word-kan kannada';
      wordKan.textContent = item.word_kannada;
      wordsWrap.append(wordDev, wordKan);

      const favBtn = document.createElement('button');
      favBtn.type = 'button';
      favBtn.className = 'fav-btn';
      favBtn.setAttribute('aria-label', `Toggle favorite for ${item.word_devanagari}`);
      const starSpan = document.createElement('span');
      starSpan.className = 'fav-star';
      const labelSpan = document.createElement('span');
      labelSpan.className = 'fav-label';
      favBtn.append(starSpan, labelSpan);
      applyFavoriteButtonState(favBtn, item.is_favorite);
      favBtn.addEventListener('click', () => handleToggleWordFavorite(item.id));

      top.append(wordsWrap, favBtn);

      const meanings = document.createElement('div');
      meanings.className = 'dir-meanings';
      const mEn = document.createElement('div');
      mEn.className = 'dir-meaning-en';
      mEn.textContent = item.meaning_english;
      const mKan = document.createElement('div');
      mKan.className = 'dir-meaning-kan kannada';
      mKan.textContent = item.meaning_kannada;
      meanings.append(mEn, mKan);

      const examples = document.createElement('div');
      examples.className = 'dir-examples';
      const exDev = document.createElement('p');
      exDev.className = 'dir-ex-dev devanagari';
      exDev.textContent = item.example_devanagari;
      const exKan = document.createElement('p');
      exKan.className = 'dir-ex-kan kannada';
      exKan.textContent = item.example_kannada;
      const exMeaning = document.createElement('p');
      exMeaning.className = 'dir-ex-meaning';
      exMeaning.textContent = item.example_meaning || '';
      examples.append(makeTag('Usage', 'script-tag-dev'), exDev, exKan, exMeaning);

      const actions = document.createElement('div');
      actions.className = 'dir-card-actions';

      const studyBtn = document.createElement('button');
      studyBtn.type = 'button';
      studyBtn.className = 'btn btn-secondary btn-sm';
      studyBtn.textContent = 'Study Flashcard';
      studyBtn.addEventListener('click', () => openSpecificFlashcard(item.id));

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'link-btn';
      editBtn.textContent = 'Edit';
      editBtn.addEventListener('click', () => startEditingWord(item));

      actions.append(studyBtn, editBtn);
      card.append(top, meanings, examples, actions);
      grid.appendChild(card);
    }

    section.appendChild(grid);
    el.directoryList.appendChild(section);
  }
}

function updateWordPreview() {
  el.prevWordDev.textContent = el.inputWordDev.value.trim() || 'पुस्तकम्';
  el.prevWordKan.textContent = el.inputWordKan.value.trim() || 'ಪುಸ್ತಕಮ್';
  el.prevMeaningEn.textContent = el.inputMeaningEn.value.trim() || 'Book';
  el.prevMeaningKan.textContent = el.inputMeaningKan.value.trim() || 'ಪುಸ್ತಕ / ಗ್ರಂಥ';
  el.prevExampleDev.textContent =
    el.inputExampleDev.value.trim() || 'अहं प्रतिदिनं पुस्तकं पठामि।';
  el.prevExampleKan.textContent =
    el.inputExampleKan.value.trim() || 'ಅಹಂ ಪ್ರತಿದಿನಂ ಪುಸ್ತಕಂ ಪಠಾಮಿ।';
  el.prevExampleMeaning.textContent =
    el.inputExampleMeaning.value.trim() || 'I read a Sanskrit book every day.';
}

function updateSentencePreview() {
  setCategoryBadge(el.prevSentCategory, el.sentInputCategory.value);
  el.prevSentMeaning.textContent = el.sentInputMeaning.value.trim() || 'I go';
  el.prevSentDev.textContent = el.sentInputDev.value.trim() || 'अहं गच्छामि।';
  el.prevSentKan.textContent = el.sentInputKan.value.trim() || 'ಅಹಂ ಗಚ್ಛಾಮಿ।';
}

function renderManageWordsList() {
  const q = state.manageWordSearch.trim().toLowerCase();
  let items = sortPhrases(state.allPhrases, 'recent');
  if (q) {
    items = items.filter(
      (p) =>
        p.word_devanagari.toLowerCase().includes(q) ||
        p.word_kannada.toLowerCase().includes(q) ||
        p.meaning_english.toLowerCase().includes(q) ||
        p.meaning_kannada.toLowerCase().includes(q)
    );
  }

  el.manageList.replaceChildren();

  if (items.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'section-subtitle';
    empty.textContent =
      state.allPhrases.length === 0
        ? 'No word flashcards added yet. Use the form on the left to add your first word.'
        : 'No word flashcards match your filter.';
    el.manageList.appendChild(empty);
    return;
  }

  for (const item of items) {
    const row = document.createElement('div');
    row.className = 'manage-item';

    const info = document.createElement('div');
    info.className = 'manage-item-info';

    const title = document.createElement('div');
    title.className = 'manage-item-title';
    const wDev = document.createElement('span');
    wDev.className = 'devanagari';
    wDev.textContent = item.word_devanagari;
    const wKan = document.createElement('span');
    wKan.className = 'kannada preview-sub';
    wKan.textContent = item.word_kannada;
    title.append(wDev, wKan);

    const sub = document.createElement('div');
    sub.className = 'manage-item-sub';
    sub.textContent = `${item.meaning_english} · ${item.meaning_kannada}`;

    info.append(title, sub);

    const actions = document.createElement('div');
    actions.className = 'manage-item-actions';

    const starBtn = document.createElement('button');
    starBtn.type = 'button';
    starBtn.className = 'btn btn-secondary btn-sm';
    starBtn.title = 'Toggle Favorite';
    starBtn.textContent = item.is_favorite ? '★' : '☆';
    starBtn.addEventListener('click', () => handleToggleWordFavorite(item.id));

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn btn-secondary btn-sm';
    editBtn.textContent = 'Edit';
    editBtn.addEventListener('click', () => startEditingWord(item));

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-danger-outline btn-sm';
    delBtn.textContent = state.pendingDeleteWordId === item.id ? 'Confirm?' : 'Delete';
    delBtn.addEventListener('click', () => handleDeleteWord(item.id));

    actions.append(starBtn, editBtn, delBtn);
    row.append(info, actions);
    el.manageList.appendChild(row);
  }
}

function renderManageSentencesList() {
  const q = state.manageSentSearch.trim().toLowerCase();
  let items = [...state.allSentences]
    .sort((a, b) => (b.id ?? 0) - (a.id ?? 0))
    .filter((s) => matchesCategoryFilter(s, state.manageSentCategory));

  if (q) {
    items = items.filter(
      (s) =>
        (s.category || '').toLowerCase().includes(q) ||
        s.sentence_devanagari.toLowerCase().includes(q) ||
        s.sentence_meaning.toLowerCase().includes(q) ||
        s.sentence_kannada.toLowerCase().includes(q)
    );
  }

  el.sentManageList.replaceChildren();

  if (items.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'section-subtitle';
    empty.textContent =
      state.allSentences.length === 0
        ? 'No random sentences added yet. Use the form on the left to add your first sentence.'
        : 'No sentences match your filter.';
    el.sentManageList.appendChild(empty);
    return;
  }

  for (const item of items) {
    const row = document.createElement('div');
    row.className = 'manage-item';

    const info = document.createElement('div');
    info.className = 'manage-item-info';

    const title = document.createElement('div');
    title.className = 'manage-item-title';
    const sDev = document.createElement('span');
    sDev.className = 'devanagari';
    sDev.textContent = item.sentence_devanagari;
    title.appendChild(sDev);
    if (item.category) {
      const catBadge = document.createElement('span');
      catBadge.className = 'category-badge';
      catBadge.textContent = item.category;
      title.appendChild(catBadge);
    }

    const sub = document.createElement('div');
    sub.className = 'manage-item-sub';
    sub.textContent = `${item.sentence_meaning} · ${item.sentence_kannada}`;

    info.append(title, sub);

    const actions = document.createElement('div');
    actions.className = 'manage-item-actions';

    const starBtn = document.createElement('button');
    starBtn.type = 'button';
    starBtn.className = 'btn btn-secondary btn-sm';
    starBtn.title = 'Toggle Favorite';
    starBtn.textContent = item.is_favorite ? '★' : '☆';
    starBtn.addEventListener('click', () => handleToggleSentenceFavorite(item.id));

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn btn-secondary btn-sm';
    editBtn.textContent = 'Edit';
    editBtn.addEventListener('click', () => startEditingSentence(item));

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-danger-outline btn-sm';
    delBtn.textContent = state.pendingDeleteSentenceId === item.id ? 'Confirm?' : 'Delete';
    delBtn.addEventListener('click', () => handleDeleteSentence(item.id));

    actions.append(starBtn, editBtn, delBtn);
    row.append(info, actions);
    el.sentManageList.appendChild(row);
  }
}

function renderAll() {
  renderSentenceCategorySelectors();
  updateStatsUI();
  renderFlashcardView();
  renderSentencesView();
  renderDirectoryView();
  renderManageWordsList();
  renderManageSentencesList();
  updateWordPreview();
  updateSentencePreview();
}

function switchView(viewName) {
  state.activeView = viewName;
  for (const tab of el.navTabs) {
    const active = tab.dataset.view === viewName;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', active ? 'true' : 'false');
  }
  for (const [name, panel] of Object.entries(el.viewPanels)) {
    const active = name === viewName;
    panel.classList.toggle('is-active', active);
    panel.hidden = !active;
  }
}

function switchAdminMode(mode) {
  state.adminMode = mode;
  const isWords = mode === 'words';
  el.adminTabWords.classList.toggle('is-active', isWords);
  el.adminTabSentences.classList.toggle('is-active', !isWords);
  el.adminWordPanel.classList.toggle('hidden', !isWords);
  el.adminSentencePanel.classList.toggle('hidden', isWords);
}

function openSpecificFlashcard(phraseId) {
  const phrase = state.allPhrases.find((p) => p.id === phraseId);
  if (!phrase) return;

  const deck = state.wordDeck;
  if (deck.mode === 'favorites' && !phrase.is_favorite) {
    deck.mode = 'all';
  }
  if (!deck.order.includes(phraseId)) {
    rebuildDeck(deck, state.allPhrases, { preserveCurrentId: phraseId });
  } else {
    deck.index = deck.order.indexOf(phraseId);
    deck.isFlipped = false;
  }
  switchView('flashcards');
  renderFlashcardView();
}

function openSpecificSentence(sentenceId) {
  const sentence = state.allSentences.find((s) => s.id === sentenceId);
  if (!sentence) return;

  const deck = state.sentenceDeck;
  if (deck.mode === 'favorites' && !sentence.is_favorite) {
    deck.mode = 'all';
  }
  if (!matchesCategoryFilter(sentence, deck.category)) {
    deck.category = CATEGORY_ALL;
    el.sentCategoryFilter.value = CATEGORY_ALL;
  }
  if (!deck.order.includes(sentenceId)) {
    rebuildDeck(deck, state.allSentences, { preserveCurrentId: sentenceId });
  } else {
    deck.index = deck.order.indexOf(sentenceId);
    deck.isFlipped = false;
  }
  switchView('sentences');
  renderSentencesView();
}

function resetWordForm() {
  state.editingWordId = null;
  state.manualWordKanTouched = false;
  state.manualExampleKanTouched = false;
  el.editingIdInput.value = '';
  el.phraseForm.reset();
  el.toggleAutoTranslit.checked = state.autoTranslitWord;
  el.adminFormTitle.textContent = 'Add New Word Flashcard';
  el.btnSubmitPhrase.textContent =
    state.backendMode === 'github-pages'
      ? 'Save & Publish Word to GitHub'
      : 'Save Word Flashcard';
  el.btnCancelEdit.classList.add('hidden');
  updateWordPreview();
}

function resetSentenceForm({ preserveCategory = false } = {}) {
  const savedCategory =
    preserveCategory && state.keepCategoryOnAdd ? el.sentInputCategory.value.trim() : '';
  state.editingSentenceId = null;
  state.manualSentKanTouched = false;
  el.sentEditingIdInput.value = '';
  el.sentenceForm.reset();
  el.sentInputCategory.value = savedCategory;
  el.toggleKeepCategory.checked = state.keepCategoryOnAdd;
  el.toggleSentAutoTranslit.checked = state.autoTranslitSentence;
  el.sentFormTitle.textContent = 'Add New Sentence for Daily Revision';
  el.btnSubmitSentence.textContent =
    state.backendMode === 'github-pages' ? 'Save & Publish Sentence to GitHub' : 'Save Sentence';
  el.btnSentCancelEdit.classList.add('hidden');
  renderSentenceCategoryHelpers();
  updateSentencePreview();
}

function startEditingWord(phrase) {
  state.editingWordId = phrase.id;
  state.manualWordKanTouched = true;
  state.manualExampleKanTouched = true;
  el.editingIdInput.value = String(phrase.id);
  el.inputWordDev.value = phrase.word_devanagari;
  el.inputMeaningEn.value = phrase.meaning_english;
  el.inputExampleDev.value = phrase.example_devanagari;
  el.inputExampleMeaning.value = phrase.example_meaning || '';
  el.inputWordKan.value = phrase.word_kannada;
  el.inputMeaningKan.value = phrase.meaning_kannada;
  el.inputExampleKan.value = phrase.example_kannada;
  el.inputIsFavorite.checked = Boolean(phrase.is_favorite);

  el.adminFormTitle.textContent = `Edit Word: ${phrase.word_devanagari}`;
  el.btnSubmitPhrase.textContent =
    state.backendMode === 'github-pages' ? 'Save & Publish Word Changes' : 'Save Word Changes';
  el.btnCancelEdit.classList.remove('hidden');
  el.formFeedback.classList.add('hidden');

  switchView('admin');
  switchAdminMode('words');
  updateWordPreview();
  el.inputWordDev.focus();
}

function startEditingSentence(sentence) {
  state.editingSentenceId = sentence.id;
  state.manualSentKanTouched = true;
  el.sentEditingIdInput.value = String(sentence.id);
  el.sentInputCategory.value = sentence.category || '';
  el.sentInputDev.value = sentence.sentence_devanagari;
  el.sentInputMeaning.value = sentence.sentence_meaning;
  el.sentInputKan.value = sentence.sentence_kannada;
  el.sentInputFavorite.checked = Boolean(sentence.is_favorite);

  el.sentFormTitle.textContent = `Edit Sentence: ${sentence.sentence_devanagari}`;
  el.btnSubmitSentence.textContent =
    state.backendMode === 'github-pages'
      ? 'Save & Publish Sentence Changes'
      : 'Save Sentence Changes';
  el.btnSentCancelEdit.classList.remove('hidden');
  el.sentFormFeedback.classList.add('hidden');

  switchView('admin');
  switchAdminMode('sentences');
  renderSentenceCategoryHelpers();
  updateSentencePreview();
  el.sentInputDev.focus();
}

function showFeedbackBox(boxEl, type, message, onStudy = null, studyLabel = 'Study Now →') {
  boxEl.className = `form-feedback ${type === 'success' ? 'is-success' : 'is-error'}`;
  boxEl.replaceChildren();

  const msgSpan = document.createElement('span');
  msgSpan.textContent = message;
  boxEl.appendChild(msgSpan);

  if (onStudy) {
    const studyBtn = document.createElement('button');
    studyBtn.type = 'button';
    studyBtn.className = 'btn btn-secondary btn-sm';
    studyBtn.textContent = studyLabel;
    studyBtn.addEventListener('click', onStudy);
    boxEl.appendChild(studyBtn);
  }
}

function loadSavedGitHubConfig() {
  const detected = detectGitHubPagesRepo(window.location.hostname, window.location.pathname);
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.ghConfig);
    const saved = raw ? JSON.parse(raw) : {};
    return {
      owner: saved.owner || detected.owner,
      repo: saved.repo || detected.repo,
      branch: saved.branch || detected.branch || 'main',
      filePath: saved.filePath || detected.filePath || 'public/data/phrases.json',
      sentencesPath: saved.sentencesPath || detected.sentencesPath || 'public/data/sentences.json',
      token: saved.token || '',
    };
  } catch {
    return { ...detected, token: '' };
  }
}

function persistGitHubConfig(cfg) {
  localStorage.setItem(STORAGE_KEYS.ghConfig, JSON.stringify(cfg));
}

function renderGitHubAdminPanel() {
  if (state.backendMode !== 'github-pages') {
    el.ghAdminPanel.classList.add('hidden');
    return;
  }

  el.ghAdminPanel.classList.remove('hidden');
  el.ghOwner.value = state.ghConfig.owner;
  el.ghRepo.value = state.ghConfig.repo;
  el.ghBranch.value = state.ghConfig.branch || 'main';
  el.ghToken.value = state.ghConfig.token;

  if (state.ghConnected && state.ghConfig.token) {
    el.ghStatusPill.className = 'gh-status-pill is-connected';
    el.ghStatusPill.textContent = `Connected: ${state.ghConfig.owner}/${state.ghConfig.repo} (${state.ghConfig.branch})`;
    el.btnGhDisconnect.classList.remove('hidden');
  } else {
    el.ghStatusPill.className = 'gh-status-pill is-disconnected';
    el.ghStatusPill.textContent = 'Not Connected (Read-Only)';
    el.btnGhDisconnect.classList.add('hidden');
  }

  if (!state.editingWordId) {
    el.btnSubmitPhrase.textContent = 'Save & Publish Word to GitHub';
  }
  if (!state.editingSentenceId) {
    el.btnSubmitSentence.textContent = 'Save & Publish Sentence to GitHub';
  }
}

async function handleConnectGitHub() {
  const nextConfig = {
    owner: el.ghOwner.value.trim(),
    repo: el.ghRepo.value.trim(),
    branch: el.ghBranch.value.trim() || 'main',
    filePath: state.ghConfig.filePath || 'public/data/phrases.json',
    sentencesPath: state.ghConfig.sentencesPath || 'public/data/sentences.json',
    token: el.ghToken.value.trim(),
  };

  const activeFeedback =
    state.adminMode === 'sentences' ? el.sentFormFeedback : el.formFeedback;

  if (!nextConfig.owner || !nextConfig.repo || !nextConfig.token) {
    showFeedbackBox(
      activeFeedback,
      'error',
      'Enter GitHub Owner, Repository Name, and Personal Access Token.'
    );
    return;
  }

  el.btnGhConnect.disabled = true;
  el.btnGhConnect.textContent = 'Connecting...';
  try {
    const [{ items: rawPhrases }, { items: rawSentences }] = await Promise.all([
      fetchRepoJsonFromGitHub(nextConfig, nextConfig.filePath),
      fetchRepoJsonFromGitHub(nextConfig, nextConfig.sentencesPath, fetch, { allowMissing: true }),
    ]);

    state.ghConfig = nextConfig;
    state.ghConnected = true;
    persistGitHubConfig(nextConfig);

    state.allPhrases = sortPhrases(
      mergeFavoritesWithOverrides(rawPhrases, loadSavedFavoritesMap(STORAGE_KEYS.wordFavorites)),
      'sanskrit'
    );
    state.allSentences = mergeFavoritesWithOverrides(
      rawSentences,
      loadSavedFavoritesMap(STORAGE_KEYS.sentenceFavorites)
    );
    syncWordDeck();
    syncSentenceDeck();
    renderAll();
    renderGitHubAdminPanel();

    showFeedbackBox(
      activeFeedback,
      'success',
      `Connected to ${nextConfig.owner}/${nextConfig.repo}. Loaded ${state.allPhrases.length} words & ${state.allSentences.length} sentences.`
    );
  } catch (error) {
    state.ghConnected = false;
    renderGitHubAdminPanel();
    showFeedbackBox(activeFeedback, 'error', error.message);
  } finally {
    el.btnGhConnect.disabled = false;
    el.btnGhConnect.textContent = 'Connect & Sync';
  }
}

function handleDisconnectGitHub() {
  state.ghConfig = { ...state.ghConfig, token: '' };
  state.ghConnected = false;
  persistGitHubConfig(state.ghConfig);
  renderGitHubAdminPanel();
  showToast('GitHub token removed from this browser.');
}

async function toggleCollectionFavorite({ id, listKey, storageKey, apiPrefix, itemKey, labelKey, syncFn }) {
  try {
    let updated;
    if (state.backendMode === 'github-pages') {
      const target = state[listKey].find((item) => item.id === id);
      if (!target) return;
      const nextFav = !target.is_favorite;
      saveFavoriteOverride(storageKey, id, nextFav);
      updated = { ...target, is_favorite: nextFav };
    } else {
      const res = await apiFetch(`${apiPrefix}/${id}/favorite`, {
        method: 'PATCH',
        body: JSON.stringify({}),
      });
      updated = res[itemKey];
    }

    const idx = state[listKey].findIndex((item) => item.id === id);
    if (idx !== -1) state[listKey][idx] = updated;
    syncFn();
    renderAll();

    const label = updated[labelKey];
    showToast(
      updated.is_favorite ? `★ Added "${label}" to Favorites` : `Removed "${label}" from Favorites`
    );
  } catch (error) {
    showToast(error.message);
  }
}

function handleToggleWordFavorite(id) {
  return toggleCollectionFavorite({
    id,
    listKey: 'allPhrases',
    storageKey: STORAGE_KEYS.wordFavorites,
    apiPrefix: './api/phrases',
    itemKey: 'phrase',
    labelKey: 'word_devanagari',
    syncFn: () => {
      if (state.wordDeck.mode === 'favorites') syncWordDeck();
    },
  });
}

function handleToggleSentenceFavorite(id) {
  return toggleCollectionFavorite({
    id,
    listKey: 'allSentences',
    storageKey: STORAGE_KEYS.sentenceFavorites,
    apiPrefix: './api/sentences',
    itemKey: 'sentence',
    labelKey: 'sentence_devanagari',
    syncFn: () => {
      if (state.sentenceDeck.mode === 'favorites') syncSentenceDeck();
    },
  });
}

async function deleteCollectionItem({
  id,
  listKey,
  pendingKey,
  editingKey,
  filePath,
  validator,
  label,
  labelKey,
  apiPrefix,
  storageKey,
  feedbackEl,
  resetFn,
  syncFn,
  renderManageFn,
}) {
  if (state[pendingKey] !== id) {
    state[pendingKey] = id;
    renderManageFn();
    return;
  }

  try {
    if (state.backendMode === 'github-pages') {
      if (!state.ghConnected || !state.ghConfig.token) {
        showFeedbackBox(
          feedbackEl,
          'error',
          `Connect your GitHub Admin token above before deleting ${label.toLowerCase()}s.`
        );
        state[pendingKey] = null;
        renderManageFn();
        return;
      }
      const target = state[listKey].find((item) => item.id === id);
      const { items } = await mutateRepoJsonOnGitHub(configOrFallback(filePath), {
        filePath,
        action: { type: 'delete', id },
        validator,
        label,
        commitMessage: `Delete ${label}: ${target?.[labelKey] || id}`,
      });
      const merged = mergeFavoritesWithOverrides(items, loadSavedFavoritesMap(storageKey));
      state[listKey] = listKey === 'allPhrases' ? sortPhrases(merged, 'sanskrit') : merged;
    } else {
      await apiFetch(`${apiPrefix}/${id}`, { method: 'DELETE' });
      state[listKey] = state[listKey].filter((item) => item.id !== id);
    }

    state[pendingKey] = null;
    if (state[editingKey] === id) resetFn();
    syncFn();
    renderAll();
    showToast(
      state.backendMode === 'github-pages'
        ? `${label} deleted & published to GitHub Pages (~30–60s to update globally).`
        : `${label} deleted.`
    );
  } catch (error) {
    showToast(error.message);
  }
}

function configOrFallback() {
  return state.ghConfig;
}

function handleDeleteWord(id) {
  return deleteCollectionItem({
    id,
    listKey: 'allPhrases',
    pendingKey: 'pendingDeleteWordId',
    editingKey: 'editingWordId',
    filePath: state.ghConfig.filePath || 'public/data/phrases.json',
    validator: validatePhraseFields,
    label: 'Word Flashcard',
    labelKey: 'word_devanagari',
    apiPrefix: './api/phrases',
    storageKey: STORAGE_KEYS.wordFavorites,
    feedbackEl: el.formFeedback,
    resetFn: resetWordForm,
    syncFn: () => syncWordDeck(),
    renderManageFn: renderManageWordsList,
  });
}

function handleDeleteSentence(id) {
  return deleteCollectionItem({
    id,
    listKey: 'allSentences',
    pendingKey: 'pendingDeleteSentenceId',
    editingKey: 'editingSentenceId',
    filePath: state.ghConfig.sentencesPath || 'public/data/sentences.json',
    validator: validateSentenceFields,
    label: 'Sentence',
    labelKey: 'sentence_devanagari',
    apiPrefix: './api/sentences',
    storageKey: STORAGE_KEYS.sentenceFavorites,
    feedbackEl: el.sentFormFeedback,
    resetFn: () => resetSentenceForm(),
    syncFn: () => syncSentenceDeck(),
    renderManageFn: renderManageSentencesList,
  });
}

async function handleWordSubmit(event) {
  event.preventDefault();
  if (state.isSaving) return;
  el.formFeedback.classList.add('hidden');

  const payload = {
    word_devanagari: el.inputWordDev.value.trim(),
    meaning_english: el.inputMeaningEn.value.trim(),
    example_devanagari: el.inputExampleDev.value.trim(),
    example_meaning: el.inputExampleMeaning.value.trim(),
    word_kannada: el.inputWordKan.value.trim(),
    meaning_kannada: el.inputMeaningKan.value.trim(),
    example_kannada: el.inputExampleKan.value.trim(),
    is_favorite: el.inputIsFavorite.checked,
  };

  try {
    validateClientPhrasePayload(payload);

    if (state.backendMode === 'github-pages') {
      if (!state.ghConnected || !state.ghConfig.token) {
        showFeedbackBox(
          el.formFeedback,
          'error',
          'Connect your GitHub Admin token above before publishing word flashcards.'
        );
        return;
      }
      state.isSaving = true;
      el.btnSubmitPhrase.disabled = true;
      el.btnSubmitPhrase.textContent = 'Publishing to GitHub...';

      const wasEditing = Boolean(state.editingWordId);
      const action = wasEditing
        ? { type: 'update', id: state.editingWordId, payload }
        : { type: 'create', payload };
      const { items, target } = await mutateRepoJsonOnGitHub(state.ghConfig, {
        filePath: state.ghConfig.filePath || 'public/data/phrases.json',
        action,
        validator: validatePhraseFields,
        label: 'Word Flashcard',
        commitMessage: `${wasEditing ? 'Update' : 'Add'} word flashcard: ${payload.word_devanagari}`,
      });

      saveFavoriteOverride(STORAGE_KEYS.wordFavorites, target.id, payload.is_favorite);
      state.allPhrases = sortPhrases(
        mergeFavoritesWithOverrides(items, loadSavedFavoritesMap(STORAGE_KEYS.wordFavorites)),
        'sanskrit'
      );
      syncWordDeck(wasEditing ? null : target.id);
      renderAll();
      showFeedbackBox(
        el.formFeedback,
        'success',
        `${wasEditing ? 'Updated & published' : 'Published'} "${target.word_devanagari}" to GitHub! Live in ~30–60s.`,
        () => openSpecificFlashcard(target.id),
        'Study Word →'
      );
      resetWordForm();
      return;
    }

    state.isSaving = true;
    el.btnSubmitPhrase.disabled = true;
    if (state.editingWordId) {
      const { phrase } = await apiFetch(`./api/phrases/${state.editingWordId}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      const idx = state.allPhrases.findIndex((p) => p.id === phrase.id);
      if (idx !== -1) state.allPhrases[idx] = phrase;
      syncWordDeck();
      renderAll();
      showFeedbackBox(
        el.formFeedback,
        'success',
        `Updated "${phrase.word_devanagari}" successfully.`,
        () => openSpecificFlashcard(phrase.id),
        'Study Word →'
      );
      resetWordForm();
    } else {
      const { phrase } = await apiFetch('./api/phrases', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      state.allPhrases.push(phrase);
      syncWordDeck(phrase.id);
      renderAll();
      showFeedbackBox(
        el.formFeedback,
        'success',
        `Added "${phrase.word_devanagari}" to Word Flashcards & Alphabetical Index.`,
        () => openSpecificFlashcard(phrase.id),
        'Study Word →'
      );
      resetWordForm();
    }
  } catch (error) {
    showFeedbackBox(el.formFeedback, 'error', error.message);
  } finally {
    state.isSaving = false;
    el.btnSubmitPhrase.disabled = false;
    if (!state.editingWordId) {
      el.btnSubmitPhrase.textContent =
        state.backendMode === 'github-pages'
          ? 'Save & Publish Word to GitHub'
          : 'Save Word Flashcard';
    } else {
      el.btnSubmitPhrase.textContent =
        state.backendMode === 'github-pages' ? 'Save & Publish Word Changes' : 'Save Word Changes';
    }
  }
}

async function handleSentenceSubmit(event) {
  event.preventDefault();
  if (state.isSaving) return;
  el.sentFormFeedback.classList.add('hidden');

  const payload = {
    category: el.sentInputCategory.value.trim(),
    sentence_devanagari: el.sentInputDev.value.trim(),
    sentence_meaning: el.sentInputMeaning.value.trim(),
    sentence_kannada: el.sentInputKan.value.trim(),
    is_favorite: el.sentInputFavorite.checked,
  };

  try {
    validateClientSentencePayload(payload);

    if (state.backendMode === 'github-pages') {
      if (!state.ghConnected || !state.ghConfig.token) {
        showFeedbackBox(
          el.sentFormFeedback,
          'error',
          'Connect your GitHub Admin token above before publishing sentences.'
        );
        return;
      }
      state.isSaving = true;
      el.btnSubmitSentence.disabled = true;
      el.btnSubmitSentence.textContent = 'Publishing to GitHub...';

      const wasEditing = Boolean(state.editingSentenceId);
      const action = wasEditing
        ? { type: 'update', id: state.editingSentenceId, payload }
        : { type: 'create', payload };
      const { items, target } = await mutateRepoJsonOnGitHub(state.ghConfig, {
        filePath: state.ghConfig.sentencesPath || 'public/data/sentences.json',
        action,
        validator: validateSentenceFields,
        label: 'Sentence',
        commitMessage: `${wasEditing ? 'Update' : 'Add'} random sentence: ${payload.sentence_devanagari}`,
        allowMissing: true,
      });

      saveFavoriteOverride(STORAGE_KEYS.sentenceFavorites, target.id, payload.is_favorite);
      state.allSentences = mergeFavoritesWithOverrides(
        items,
        loadSavedFavoritesMap(STORAGE_KEYS.sentenceFavorites)
      );
      syncSentenceDeck(wasEditing ? null : target.id);
      renderAll();
      showFeedbackBox(
        el.sentFormFeedback,
        'success',
        `${wasEditing ? 'Updated & published' : 'Published'} sentence to GitHub! Live in ~30–60s.`,
        () => openSpecificSentence(target.id),
        'Revise Sentence →'
      );
      resetSentenceForm({ preserveCategory: !wasEditing });
      return;
    }

    state.isSaving = true;
    el.btnSubmitSentence.disabled = true;
    if (state.editingSentenceId) {
      const { sentence } = await apiFetch(`./api/sentences/${state.editingSentenceId}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      const idx = state.allSentences.findIndex((s) => s.id === sentence.id);
      if (idx !== -1) state.allSentences[idx] = sentence;
      syncSentenceDeck();
      renderAll();
      showFeedbackBox(
        el.sentFormFeedback,
        'success',
        `Updated sentence "${sentence.sentence_devanagari}" successfully.`,
        () => openSpecificSentence(sentence.id),
        'Revise Sentence →'
      );
      resetSentenceForm();
    } else {
      const { sentence } = await apiFetch('./api/sentences', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      state.allSentences.push(sentence);
      syncSentenceDeck(sentence.id);
      renderAll();
      showFeedbackBox(
        el.sentFormFeedback,
        'success',
        `Added "${sentence.sentence_devanagari}" to Random Sentences.`,
        () => openSpecificSentence(sentence.id),
        'Revise Sentence →'
      );
      resetSentenceForm({ preserveCategory: true });
    }
  } catch (error) {
    showFeedbackBox(el.sentFormFeedback, 'error', error.message);
  } finally {
    state.isSaving = false;
    el.btnSubmitSentence.disabled = false;
    if (!state.editingSentenceId) {
      el.btnSubmitSentence.textContent =
        state.backendMode === 'github-pages'
          ? 'Save & Publish Sentence to GitHub'
          : 'Save Sentence';
    } else {
      el.btnSubmitSentence.textContent =
        state.backendMode === 'github-pages'
          ? 'Save & Publish Sentence Changes'
          : 'Save Sentence Changes';
    }
  }
}

function bindCardDeckInteractions({
  deck,
  getItems,
  cardEl,
  favBtnFront,
  favBtnBack,
  editBtn,
  prevBtn,
  flipBtn,
  nextBtn,
  reshuffleBtn,
  filterAllBtn,
  filterFavBtn,
  emptyShowAllBtn,
  emptyAdminBtn,
  onToggleFavorite,
  onEdit,
  onOpenEmptyAdmin,
  renderFn,
}) {
  const flip = () => {
    if (!getCurrentDeckPhrase(deck, getItems())) return;
    deck.isFlipped = !deck.isFlipped;
    cardEl.classList.toggle('is-flipped', deck.isFlipped);
  };

  const next = () => {
    const { wrapped } = advanceDeck(deck);
    if (wrapped) showToast('Completed full shuffled round — deck reshuffled!');
    renderFn();
  };

  const prev = () => {
    stepBackDeck(deck);
    renderFn();
  };

  filterAllBtn.addEventListener('click', () => {
    if (deck.mode === 'all') return;
    deck.mode = 'all';
    rebuildDeck(deck, getItems());
    renderFn();
  });

  filterFavBtn.addEventListener('click', () => {
    if (deck.mode === 'favorites') return;
    deck.mode = 'favorites';
    rebuildDeck(deck, getItems());
    renderFn();
  });

  reshuffleBtn.addEventListener('click', () => {
    const currentId = getCurrentDeckPhrase(deck, getItems())?.id ?? null;
    deck.order = fisherYatesShuffle(deck.order, currentId);
    deck.index = 0;
    deck.isFlipped = false;
    renderFn();
    showToast('Deck shuffled!');
  });

  cardEl.addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    flip();
  });

  cardEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      if (e.target.closest('button')) return;
      e.preventDefault();
      flip();
    }
  });

  favBtnFront.addEventListener('click', (e) => {
    e.stopPropagation();
    const card = getCurrentDeckPhrase(deck, getItems());
    if (card) onToggleFavorite(card.id);
  });

  favBtnBack.addEventListener('click', (e) => {
    e.stopPropagation();
    const card = getCurrentDeckPhrase(deck, getItems());
    if (card) onToggleFavorite(card.id);
  });

  editBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const card = getCurrentDeckPhrase(deck, getItems());
    if (card) onEdit(card);
  });

  prevBtn.addEventListener('click', prev);
  flipBtn.addEventListener('click', flip);
  nextBtn.addEventListener('click', next);

  emptyShowAllBtn.addEventListener('click', () => {
    deck.mode = 'all';
    deck.category = CATEGORY_ALL;
    renderSentenceCategorySelectors();
    rebuildDeck(deck, getItems());
    renderFn();
  });

  emptyAdminBtn.addEventListener('click', onOpenEmptyAdmin);

  return { flip, next, prev };
}

function bindEvents() {
  for (const tab of el.navTabs) {
    tab.addEventListener('click', () => switchView(tab.dataset.view));
  }

  el.adminTabWords.addEventListener('click', () => switchAdminMode('words'));
  el.adminTabSentences.addEventListener('click', () => switchAdminMode('sentences'));

  const wordController = bindCardDeckInteractions({
    deck: state.wordDeck,
    getItems: () => state.allPhrases,
    cardEl: el.flashcard,
    favBtnFront: el.favBtnFront,
    favBtnBack: el.favBtnBack,
    editBtn: el.btnCardEdit,
    prevBtn: el.btnPrevCard,
    flipBtn: el.btnFlipCard,
    nextBtn: el.btnNextCard,
    reshuffleBtn: el.btnReshuffle,
    filterAllBtn: el.deckFilterAll,
    filterFavBtn: el.deckFilterFav,
    emptyShowAllBtn: el.btnEmptyShowAll,
    emptyAdminBtn: el.btnEmptyOpenAdmin,
    onToggleFavorite: handleToggleWordFavorite,
    onEdit: startEditingWord,
    onOpenEmptyAdmin: () => {
      switchView('admin');
      switchAdminMode('words');
      el.inputWordDev.focus();
    },
    renderFn: renderFlashcardView,
  });

  el.toggleFrontKannada.addEventListener('change', () => {
    state.showFrontKannada = el.toggleFrontKannada.checked;
    renderFlashcardView();
  });

  const sentenceController = bindCardDeckInteractions({
    deck: state.sentenceDeck,
    getItems: () => state.allSentences,
    cardEl: el.sentenceCard,
    favBtnFront: el.scFavFront,
    favBtnBack: el.scFavBack,
    editBtn: el.btnScEdit,
    prevBtn: el.btnSentPrev,
    flipBtn: el.btnSentFlip,
    nextBtn: el.btnSentNext,
    reshuffleBtn: el.btnSentReshuffle,
    filterAllBtn: el.sentFilterAll,
    filterFavBtn: el.sentFilterFav,
    emptyShowAllBtn: el.btnSentEmptyAll,
    emptyAdminBtn: el.btnSentEmptyAdmin,
    onToggleFavorite: handleToggleSentenceFavorite,
    onEdit: startEditingSentence,
    onOpenEmptyAdmin: () => {
      switchView('admin');
      switchAdminMode('sentences');
      el.sentInputCategory.focus();
    },
    renderFn: renderSentencesView,
  });

  el.sentCategoryFilter.addEventListener('change', () => {
    state.sentenceDeck.category = el.sentCategoryFilter.value;
    rebuildDeck(state.sentenceDeck, state.allSentences);
    renderSentencesView();
  });

  el.sentModeRecall.addEventListener('click', () => {
    if (state.sentencePromptMode === 'meaning-to-sanskrit') return;
    state.sentencePromptMode = 'meaning-to-sanskrit';
    state.sentenceDeck.isFlipped = false;
    renderSentencesView();
  });

  el.sentModeRead.addEventListener('click', () => {
    if (state.sentencePromptMode === 'sanskrit-to-meaning') return;
    state.sentencePromptMode = 'sanskrit-to-meaning';
    state.sentenceDeck.isFlipped = false;
    renderSentencesView();
  });

  el.toggleSentFrontKannada.addEventListener('change', () => {
    state.sentenceShowFrontKannada = el.toggleSentFrontKannada.checked;
    renderSentencesView();
  });

  el.btnSentRequeue.addEventListener('click', () => {
    const { requeued, offset } = requeueCurrentCardSoon(state.sentenceDeck, 3);
    renderSentencesView();
    showToast(
      requeued
        ? `Queued to appear again in ${offset} ${offset === 1 ? 'card' : 'cards'}.`
        : 'Only 1 sentence in this deck.'
    );
  });

  // Directory
  for (const btn of el.dirSortBtns) {
    btn.addEventListener('click', () => {
      state.dirSort = btn.dataset.sort;
      renderDirectoryView();
    });
  }

  el.dirSearch.addEventListener('input', () => {
    state.dirSearch = el.dirSearch.value;
    renderDirectoryView();
  });

  el.dirFavOnly.addEventListener('change', () => {
    state.dirFavoritesOnly = el.dirFavOnly.checked;
    renderDirectoryView();
  });

  el.btnDirReset.addEventListener('click', () => {
    state.dirSearch = '';
    state.dirFavoritesOnly = false;
    el.dirSearch.value = '';
    el.dirFavOnly.checked = false;
    renderDirectoryView();
  });

  el.btnDirOpenAdmin.addEventListener('click', () => {
    switchView('admin');
    switchAdminMode('words');
    el.inputWordDev.focus();
  });

  // GitHub config
  el.btnGhConnect.addEventListener('click', handleConnectGitHub);
  el.btnGhDisconnect.addEventListener('click', handleDisconnectGitHub);

  // Admin Word Form events
  el.phraseForm.addEventListener('submit', handleWordSubmit);
  el.btnCancelEdit.addEventListener('click', () => {
    resetWordForm();
    el.formFeedback.classList.add('hidden');
  });
  el.btnClearForm.addEventListener('click', () => {
    resetWordForm();
    el.formFeedback.classList.add('hidden');
  });
  el.toggleAutoTranslit.addEventListener('change', () => {
    state.autoTranslitWord = el.toggleAutoTranslit.checked;
  });
  el.btnAutoTranslit.addEventListener('click', () => {
    el.inputWordKan.value = devanagariToKannada(el.inputWordDev.value);
    el.inputExampleKan.value = devanagariToKannada(el.inputExampleDev.value);
    state.manualWordKanTouched = false;
    state.manualExampleKanTouched = false;
    updateWordPreview();
    showToast('Kannada script transliterated from Devanagari.');
  });
  el.inputWordDev.addEventListener('input', () => {
    if (state.autoTranslitWord && !state.manualWordKanTouched) {
      el.inputWordKan.value = devanagariToKannada(el.inputWordDev.value);
    }
    updateWordPreview();
  });
  el.inputExampleDev.addEventListener('input', () => {
    if (state.autoTranslitWord && !state.manualExampleKanTouched) {
      el.inputExampleKan.value = devanagariToKannada(el.inputExampleDev.value);
    }
    updateWordPreview();
  });
  el.inputWordKan.addEventListener('input', () => {
    state.manualWordKanTouched = el.inputWordKan.value.trim().length > 0;
    updateWordPreview();
  });
  el.inputExampleKan.addEventListener('input', () => {
    state.manualExampleKanTouched = el.inputExampleKan.value.trim().length > 0;
    updateWordPreview();
  });
  el.inputMeaningEn.addEventListener('input', updateWordPreview);
  el.inputExampleMeaning.addEventListener('input', updateWordPreview);
  el.inputMeaningKan.addEventListener('input', updateWordPreview);
  el.manageSearch.addEventListener('input', () => {
    state.manageWordSearch = el.manageSearch.value;
    state.pendingDeleteWordId = null;
    renderManageWordsList();
  });

  // Admin Sentence Form events
  el.sentenceForm.addEventListener('submit', handleSentenceSubmit);
  el.btnSentCancelEdit.addEventListener('click', () => {
    resetSentenceForm();
    el.sentFormFeedback.classList.add('hidden');
  });
  el.btnSentClearForm.addEventListener('click', () => {
    resetSentenceForm();
    el.sentFormFeedback.classList.add('hidden');
  });
  el.toggleKeepCategory.addEventListener('change', () => {
    state.keepCategoryOnAdd = el.toggleKeepCategory.checked;
  });
  el.sentInputCategory.addEventListener('input', () => {
    renderSentenceCategoryHelpers();
    updateSentencePreview();
  });
  el.toggleSentAutoTranslit.addEventListener('change', () => {
    state.autoTranslitSentence = el.toggleSentAutoTranslit.checked;
  });
  el.btnSentAutoTranslit.addEventListener('click', () => {
    el.sentInputKan.value = devanagariToKannada(el.sentInputDev.value);
    state.manualSentKanTouched = false;
    updateSentencePreview();
    showToast('Kannada script transliterated from Devanagari.');
  });
  el.sentInputDev.addEventListener('input', () => {
    if (state.autoTranslitSentence && !state.manualSentKanTouched) {
      el.sentInputKan.value = devanagariToKannada(el.sentInputDev.value);
    }
    updateSentencePreview();
  });
  el.sentInputKan.addEventListener('input', () => {
    state.manualSentKanTouched = el.sentInputKan.value.trim().length > 0;
    updateSentencePreview();
  });
  el.sentInputMeaning.addEventListener('input', updateSentencePreview);
  el.sentManageCategory.addEventListener('change', () => {
    state.manageSentCategory = el.sentManageCategory.value;
    state.pendingDeleteSentenceId = null;
    renderManageSentencesList();
  });
  el.sentManageSearch.addEventListener('input', () => {
    state.manageSentSearch = el.sentManageSearch.value;
    state.pendingDeleteSentenceId = null;
    renderManageSentencesList();
  });

  // Global keyboard shortcuts for Word Flashcards and Random Sentences
  document.addEventListener('keydown', (e) => {
    if (state.activeView !== 'flashcards' && state.activeView !== 'sentences') return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const isWordView = state.activeView === 'flashcards';
    const activeCardEl = isWordView ? el.flashcard : el.sentenceCard;
    if (e.key === ' ' && (tag === 'BUTTON' || document.activeElement === activeCardEl)) return;

    const controller = isWordView ? wordController : sentenceController;
    if (e.key === ' ') {
      e.preventDefault();
      controller.flip();
    } else if (e.key === 'ArrowRight' || e.key === 'n' || e.key === 'N') {
      controller.next();
    } else if (e.key === 'ArrowLeft' || e.key === 'p' || e.key === 'P') {
      controller.prev();
    } else if (e.key === 'f' || e.key === 'F') {
      if (isWordView) {
        const card = getCurrentDeckPhrase(state.wordDeck, state.allPhrases);
        if (card) handleToggleWordFavorite(card.id);
      } else {
        const card = getCurrentDeckPhrase(state.sentenceDeck, state.allSentences);
        if (card) handleToggleSentenceFavorite(card.id);
      }
    }
  });
}

async function detectBackendMode() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('mode') === 'static') {
    return 'github-pages';
  }
  try {
    const res = await fetch('./api/health', { cache: 'no-store' });
    const ct = res.headers.get('content-type') || '';
    if (!res.ok || !ct.includes('application/json')) {
      return 'github-pages';
    }
    const data = await res.json();
    return data && data.ok ? 'api' : 'github-pages';
  } catch {
    return 'github-pages';
  }
}

async function fetchStaticJsonArray(relativePath) {
  const res = await fetch(`${relativePath}?v=${Date.now()}`, { cache: 'no-store' });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`Could not load ${relativePath} (${res.status})`);
  const parsed = await res.json();
  return Array.isArray(parsed) ? parsed : [];
}

async function init() {
  bindEvents();
  try {
    state.backendMode = await detectBackendMode();

    if (state.backendMode === 'api') {
      renderGitHubAdminPanel();
      const [phrasesRes, sentencesRes] = await Promise.all([
        apiFetch('./api/phrases?sort=sanskrit'),
        apiFetch('./api/sentences'),
      ]);
      state.allPhrases = phrasesRes.phrases || [];
      state.allSentences = sentencesRes.sentences || [];
    } else {
      state.ghConfig = loadSavedGitHubConfig();
      const wordFavs = loadSavedFavoritesMap(STORAGE_KEYS.wordFavorites);
      const sentFavs = loadSavedFavoritesMap(STORAGE_KEYS.sentenceFavorites);

      let loadedPhrases = null;
      let loadedSentences = null;

      if (state.ghConfig.token && state.ghConfig.owner && state.ghConfig.repo) {
        try {
          const [phrasesLive, sentencesLive] = await Promise.all([
            fetchRepoJsonFromGitHub(state.ghConfig, state.ghConfig.filePath),
            fetchRepoJsonFromGitHub(state.ghConfig, state.ghConfig.sentencesPath, fetch, {
              allowMissing: true,
            }),
          ]);
          loadedPhrases = phrasesLive.items;
          loadedSentences = sentencesLive.items;
          state.ghConnected = true;
        } catch {
          state.ghConnected = false;
        }
      }

      if (!loadedPhrases) {
        loadedPhrases = await fetchStaticJsonArray('./data/phrases.json');
      }
      if (!loadedSentences) {
        loadedSentences = await fetchStaticJsonArray('./data/sentences.json');
      }

      state.allPhrases = sortPhrases(mergeFavoritesWithOverrides(loadedPhrases, wordFavs), 'sanskrit');
      state.allSentences = mergeFavoritesWithOverrides(loadedSentences, sentFavs);
      renderGitHubAdminPanel();
    }

    rebuildDeck(state.wordDeck, state.allPhrases);
    rebuildDeck(state.sentenceDeck, state.allSentences);
    renderAll();
  } catch (error) {
    showToast(`Failed to load data: ${error.message}`);
  }
}

init();
