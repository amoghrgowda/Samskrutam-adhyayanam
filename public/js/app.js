import {
  devanagariToKannada,
  getInitialGroupKey,
  sortPhrases,
} from '../shared/transliterate.js';
import {
  advanceDeck,
  createDeckState,
  fisherYatesShuffle,
  getCurrentDeckPhrase,
  rebuildDeck,
  requeueCurrentCardSoon,
  stepBackDeck,
  syncDeckWithPhrases,
} from './deck.js';
import {
  detectGitHubPagesRepo,
  fetchRepoPhrasesFromGitHub,
  mergeFavoritesWithOverrides,
  mutateRepoPhrasesOnGitHub,
  validateClientPhrasePayload,
} from './github-sync.js';

const STORAGE_KEYS = {
  favorites: 'samskrutham_favorites_v1',
  ghConfig: 'samskrutham_gh_admin_v1',
};

const state = {
  backendMode: 'api', // 'api' | 'github-pages'
  ghConfig: {
    owner: '',
    repo: '',
    branch: 'main',
    filePath: 'public/data/phrases.json',
    token: '',
  },
  ghConnected: false,
  isSaving: false,

  allPhrases: [],
  stats: { total: 0, favorites: 0 },
  activeView: 'flashcards',

  // Word Flashcard deck state
  wordDeck: createDeckState(),
  showFrontKannada: true,

  // Sentence Revision deck state
  sentenceDeck: createDeckState(),
  sentencePromptMode: 'meaning-to-sanskrit', // 'meaning-to-sanskrit' | 'sanskrit-to-meaning'
  sentenceShowFrontKannada: true,
  sentenceHintVisible: false,

  // Directory state
  dirSort: 'sanskrit', // 'sanskrit' | 'kannada' | 'meaning'
  dirSearch: '',
  dirFavoritesOnly: false,

  // Admin state
  editingId: null,
  autoTranslit: true,
  manualWordKanTouched: false,
  manualExampleKanTouched: false,
  manageSearch: '',
  pendingDeleteId: null,
};

const el = {
  statTotal: document.getElementById('stat-total'),
  statFavorites: document.getElementById('stat-favorites'),
  navTabs: Array.from(document.querySelectorAll('.nav-tab')),
  viewPanels: {
    flashcards: document.getElementById('view-flashcards'),
    directory: document.getElementById('view-directory'),
    admin: document.getElementById('view-admin'),
    sentences: document.getElementById('view-sentences'),
  },

  // Flashcard controls & card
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

  // Directory
  dirTotalCount: document.getElementById('dir-total-count'),
  dirSortBtns: Array.from(document.querySelectorAll('#view-directory [data-sort]')),
  dirSearch: document.getElementById('dir-search'),
  dirFavOnly: document.getElementById('dir-favorites-only'),
  alphaJumpBar: document.getElementById('alpha-jump-bar'),
  directoryList: document.getElementById('directory-list'),
  directoryEmpty: document.getElementById('directory-empty'),
  btnDirReset: document.getElementById('btn-dir-reset'),

  // Admin
  ghAdminPanel: document.getElementById('gh-admin-panel'),
  ghStatusPill: document.getElementById('gh-status-pill'),
  ghOwner: document.getElementById('gh-owner'),
  ghRepo: document.getElementById('gh-repo'),
  ghBranch: document.getElementById('gh-branch'),
  ghToken: document.getElementById('gh-token'),
  btnGhConnect: document.getElementById('btn-gh-connect'),
  btnGhDisconnect: document.getElementById('btn-gh-disconnect'),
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

  // Random Sentences tab
  sentFilterAll: document.getElementById('sent-filter-all'),
  sentFilterFav: document.getElementById('sent-filter-fav'),
  sentCountAll: document.getElementById('sent-count-all'),
  sentCountFav: document.getElementById('sent-count-fav'),
  sentModeRecall: document.getElementById('sent-mode-recall'),
  sentModeRead: document.getElementById('sent-mode-read'),
  sentKannadaToggleWrap: document.getElementById('sent-kannada-toggle-wrap'),
  toggleSentFrontKannada: document.getElementById('toggle-sent-front-kannada'),
  sentProgress: document.getElementById('sent-progress'),
  btnSentReshuffle: document.getElementById('btn-sent-reshuffle'),
  sentenceStage: document.getElementById('sentence-stage'),
  sentenceCard: document.getElementById('sentence-card'),
  scFrontLabel: document.getElementById('sc-front-label'),
  scFavFront: document.getElementById('sc-fav-front'),
  scFavBack: document.getElementById('sc-fav-back'),
  scFrontMain: document.getElementById('sc-front-main'),
  scFrontKannadaWrap: document.getElementById('sc-front-kannada-wrap'),
  scFrontKannada: document.getElementById('sc-front-kannada'),
  scFrontHintWrap: document.getElementById('sc-front-hint-wrap'),
  btnSentHint: document.getElementById('btn-sent-hint'),
  scFrontHintText: document.getElementById('sc-front-hint-text'),
  scFrontFooter: document.getElementById('sc-front-footer'),
  scBackExampleDev: document.getElementById('sc-back-example-dev'),
  scBackExampleKan: document.getElementById('sc-back-example-kan'),
  scBackExampleMeaning: document.getElementById('sc-back-example-meaning'),
  scBackWordDev: document.getElementById('sc-back-word-dev'),
  scBackWordKan: document.getElementById('sc-back-word-kan'),
  scBackMeaningEn: document.getElementById('sc-back-meaning-en'),
  scBackMeaningKan: document.getElementById('sc-back-meaning-kan'),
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

function rebuildAllDecks() {
  rebuildDeck(state.wordDeck, state.allPhrases);
  rebuildDeck(state.sentenceDeck, state.allPhrases);
  state.sentenceHintVisible = false;
}

function syncDeckAfterPhraseListChange(newlyCreatedId = null) {
  syncDeckWithPhrases(state.wordDeck, state.allPhrases, newlyCreatedId);
  syncDeckWithPhrases(state.sentenceDeck, state.allPhrases, newlyCreatedId);
}

function updateStatsUI() {
  const total = state.allPhrases.length;
  const favorites = state.allPhrases.filter((p) => p.is_favorite).length;
  state.stats = { total, favorites };

  el.statTotal.textContent = `${total} ${total === 1 ? 'Word' : 'Words'}`;
  el.statFavorites.textContent = `★ ${favorites} ${favorites === 1 ? 'Favorite' : 'Favorites'}`;
  el.deckCountAll.textContent = String(total);
  el.deckCountFav.textContent = String(favorites);
  el.sentCountAll.textContent = String(total);
  el.sentCountFav.textContent = String(favorites);
  el.dirTotalCount.textContent = String(total);
  el.manageCount.textContent = String(total);
}

function applyFavoriteButtonState(btn, isFavorited) {
  btn.classList.toggle('is-favorited', isFavorited);
  btn.setAttribute('aria-pressed', isFavorited ? 'true' : 'false');
  btn.querySelector('.fav-star').textContent = isFavorited ? '★' : '☆';
  btn.querySelector('.fav-label').textContent = isFavorited ? 'Favorited' : 'Favorite';
}

function renderFlashcardView() {
  const deck = state.wordDeck;
  el.deckFilterAll.classList.toggle('is-active', deck.mode === 'all');
  el.deckFilterFav.classList.toggle('is-active', deck.mode === 'favorites');
  el.fcFrontKanWrap.classList.toggle('hidden', !state.showFrontKannada);

  const card = getCurrentDeckPhrase(deck, state.allPhrases);
  if (!card) {
    el.flashcardStage.classList.add('hidden');
    el.flashcardEmpty.classList.remove('hidden');
    el.deckProgress.textContent = 'Card 0 of 0';

    if (deck.mode === 'favorites') {
      el.flashcardEmptyTitle.textContent = 'No favorite flashcards yet';
      el.flashcardEmptyDesc.textContent =
        'Star any word while studying or in the Alphabetical Index to build your personal Favorites deck.';
      el.btnEmptyShowAll.classList.remove('hidden');
    } else {
      el.flashcardEmptyTitle.textContent = 'No Sanskrit phrases added yet';
      el.flashcardEmptyDesc.textContent =
        'Head to Admin Studio to add your first Sanskrit word, meaning, example usage, and Kannada transliterations.';
      el.btnEmptyShowAll.classList.add('hidden');
    }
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

  const card = getCurrentDeckPhrase(deck, state.allPhrases);
  if (!card) {
    el.sentenceStage.classList.add('hidden');
    el.sentenceEmpty.classList.remove('hidden');
    el.sentProgress.textContent = 'Sentence 0 of 0';

    if (deck.mode === 'favorites') {
      el.sentEmptyTitle.textContent = 'No favorite sentences yet';
      el.sentEmptyDesc.textContent =
        'Star any sentence or word while studying to build your personal Favorites sentence deck.';
      el.btnSentEmptyAll.classList.remove('hidden');
    } else {
      el.sentEmptyTitle.textContent = 'No Sanskrit sentences added yet';
      el.sentEmptyDesc.textContent =
        'Add phrases with example sentences and meanings in Admin Studio to start revising.';
      el.btnSentEmptyAll.classList.add('hidden');
    }
    return;
  }

  el.sentenceStage.classList.remove('hidden');
  el.sentenceEmpty.classList.add('hidden');
  el.sentProgress.textContent = `Sentence ${deck.index + 1} of ${deck.order.length}`;

  if (isRecallMode) {
    el.scFrontLabel.textContent = 'How do you say this in Sanskrit?';
    el.scFrontMain.className = 'sentence-prompt-meaning';
    el.scFrontMain.textContent = card.example_meaning || '—';
    el.scFrontKannadaWrap.classList.add('hidden');
    el.scFrontHintWrap.classList.remove('hidden');
    el.btnSentHint.classList.toggle('hidden', state.sentenceHintVisible);
    el.scFrontHintText.classList.toggle('hidden', !state.sentenceHintVisible);
    el.scFrontHintText.textContent =
      `Key word: ${card.word_devanagari} · ${card.word_kannada} (${card.meaning_english})`;
    el.scFrontFooter.innerHTML =
      'Say it aloud, then click or press <kbd>Space</kbd> to verify';
  } else {
    el.scFrontLabel.textContent = 'Read & recall the meaning';
    el.scFrontMain.className = 'sentence-prompt-devanagari devanagari';
    el.scFrontMain.textContent = card.example_devanagari;
    el.scFrontKannadaWrap.classList.toggle('hidden', !state.sentenceShowFrontKannada);
    el.scFrontKannada.textContent = card.example_kannada;
    el.scFrontHintWrap.classList.add('hidden');
    el.scFrontFooter.innerHTML =
      'Click card or press <kbd>Space</kbd> to reveal sentence meaning';
  }

  el.scBackExampleDev.textContent = card.example_devanagari;
  el.scBackExampleKan.textContent = card.example_kannada;
  el.scBackExampleMeaning.textContent = card.example_meaning || '—';
  el.scBackWordDev.textContent = card.word_devanagari;
  el.scBackWordKan.textContent = card.word_kannada;
  el.scBackMeaningEn.textContent = card.meaning_english;
  el.scBackMeaningKan.textContent = card.meaning_kannada;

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

      // Top row: word + favorite button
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
      favBtn.addEventListener('click', () => handleToggleFavorite(item.id));

      top.append(wordsWrap, favBtn);

      // Meanings
      const meanings = document.createElement('div');
      meanings.className = 'dir-meanings';
      const mEn = document.createElement('div');
      mEn.className = 'dir-meaning-en';
      mEn.textContent = item.meaning_english;
      const mKan = document.createElement('div');
      mKan.className = 'dir-meaning-kan kannada';
      mKan.textContent = item.meaning_kannada;
      meanings.append(mEn, mKan);

      // Examples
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

      // Actions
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
      editBtn.addEventListener('click', () => startEditingPhrase(item));

      actions.append(studyBtn, editBtn);
      card.append(top, meanings, examples, actions);
      grid.appendChild(card);
    }

    section.appendChild(grid);
    el.directoryList.appendChild(section);
  }
}

function updateLivePreview() {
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

function renderManageList() {
  const q = state.manageSearch.trim().toLowerCase();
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
    empty.textContent = 'No phrases match your filter.';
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
    starBtn.addEventListener('click', () => handleToggleFavorite(item.id));

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn btn-secondary btn-sm';
    editBtn.textContent = 'Edit';
    editBtn.addEventListener('click', () => startEditingPhrase(item));

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-danger-outline btn-sm';
    delBtn.textContent = state.pendingDeleteId === item.id ? 'Confirm?' : 'Delete';
    delBtn.addEventListener('click', () => handleDeletePhrase(item.id));

    actions.append(starBtn, editBtn, delBtn);
    row.append(info, actions);
    el.manageList.appendChild(row);
  }
}

function renderAll() {
  updateStatsUI();
  renderFlashcardView();
  renderSentencesView();
  renderDirectoryView();
  renderManageList();
  updateLivePreview();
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

function resetAdminForm() {
  state.editingId = null;
  state.manualWordKanTouched = false;
  state.manualExampleKanTouched = false;
  el.editingIdInput.value = '';
  el.phraseForm.reset();
  el.toggleAutoTranslit.checked = state.autoTranslit;
  el.adminFormTitle.textContent = 'Add New Sanskrit Phrase';
  el.btnSubmitPhrase.textContent =
    state.backendMode === 'github-pages' ? 'Save & Publish to GitHub' : 'Save & Add Phrase';
  el.btnCancelEdit.classList.add('hidden');
  updateLivePreview();
}

function startEditingPhrase(phrase) {
  state.editingId = phrase.id;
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

  el.adminFormTitle.textContent = `Edit Phrase: ${phrase.word_devanagari}`;
  el.btnSubmitPhrase.textContent =
    state.backendMode === 'github-pages' ? 'Save & Publish Changes' : 'Save Changes';
  el.btnCancelEdit.classList.remove('hidden');
  el.formFeedback.classList.add('hidden');

  switchView('admin');
  updateLivePreview();
  el.inputWordDev.focus();
}

function showFormFeedback(type, message, studyId = null) {
  el.formFeedback.className = `form-feedback ${type === 'success' ? 'is-success' : 'is-error'}`;
  el.formFeedback.replaceChildren();

  const msgSpan = document.createElement('span');
  msgSpan.textContent = message;
  el.formFeedback.appendChild(msgSpan);

  if (studyId !== null) {
    const studyBtn = document.createElement('button');
    studyBtn.type = 'button';
    studyBtn.className = 'btn btn-secondary btn-sm';
    studyBtn.textContent = 'Study Card Now →';
    studyBtn.addEventListener('click', () => openSpecificFlashcard(studyId));
    el.formFeedback.appendChild(studyBtn);
  }
}

function loadSavedFavoritesMap() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.favorites);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveFavoriteOverride(id, isFavorite) {
  const map = loadSavedFavoritesMap();
  map[String(id)] = Boolean(isFavorite);
  localStorage.setItem(STORAGE_KEYS.favorites, JSON.stringify(map));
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

  if (!state.editingId) {
    el.btnSubmitPhrase.textContent = 'Save & Publish to GitHub';
  }
}

async function handleConnectGitHub() {
  const nextConfig = {
    owner: el.ghOwner.value.trim(),
    repo: el.ghRepo.value.trim(),
    branch: el.ghBranch.value.trim() || 'main',
    filePath: state.ghConfig.filePath || 'public/data/phrases.json',
    token: el.ghToken.value.trim(),
  };

  if (!nextConfig.owner || !nextConfig.repo || !nextConfig.token) {
    showFormFeedback('error', 'Enter GitHub Owner, Repository Name, and Personal Access Token.');
    return;
  }

  el.btnGhConnect.disabled = true;
  el.btnGhConnect.textContent = 'Connecting...';
  try {
    const { phrases } = await fetchRepoPhrasesFromGitHub(nextConfig);
    state.ghConfig = nextConfig;
    state.ghConnected = true;
    persistGitHubConfig(nextConfig);

    const overrides = loadSavedFavoritesMap();
    state.allPhrases = sortPhrases(mergeFavoritesWithOverrides(phrases, overrides), 'sanskrit');
    syncDeckAfterPhraseListChange();
    renderAll();
    renderGitHubAdminPanel();
    showFormFeedback(
      'success',
      `Connected to ${nextConfig.owner}/${nextConfig.repo}. Loaded ${state.allPhrases.length} live phrases.`
    );
  } catch (error) {
    state.ghConnected = false;
    renderGitHubAdminPanel();
    showFormFeedback('error', error.message);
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

async function handleToggleFavorite(id) {
  try {
    let phrase;
    if (state.backendMode === 'github-pages') {
      const target = state.allPhrases.find((p) => p.id === id);
      if (!target) return;
      const nextFav = !target.is_favorite;
      saveFavoriteOverride(id, nextFav);
      phrase = { ...target, is_favorite: nextFav };
    } else {
      const res = await apiFetch(`./api/phrases/${id}/favorite`, {
        method: 'PATCH',
        body: JSON.stringify({}),
      });
      phrase = res.phrase;
    }

    const idx = state.allPhrases.findIndex((p) => p.id === id);
    if (idx !== -1) {
      state.allPhrases[idx] = phrase;
    }

    if (state.wordDeck.mode === 'favorites' || state.sentenceDeck.mode === 'favorites') {
      syncDeckAfterPhraseListChange();
    }

    renderAll();
    showToast(
      phrase.is_favorite
        ? `★ Added "${phrase.word_devanagari}" to Favorites`
        : `Removed "${phrase.word_devanagari}" from Favorites`
    );
  } catch (error) {
    showToast(error.message);
  }
}

async function handleDeletePhrase(id) {
  if (state.pendingDeleteId !== id) {
    state.pendingDeleteId = id;
    renderManageList();
    return;
  }

  try {
    if (state.backendMode === 'github-pages') {
      if (!state.ghConnected || !state.ghConfig.token) {
        showFormFeedback('error', 'Connect your GitHub Admin token above before deleting phrases.');
        state.pendingDeleteId = null;
        renderManageList();
        return;
      }
      const target = state.allPhrases.find((p) => p.id === id);
      const { phrases } = await mutateRepoPhrasesOnGitHub(
        state.ghConfig,
        { type: 'delete', id },
        `Delete Sanskrit phrase: ${target?.word_devanagari || id}`
      );
      const overrides = loadSavedFavoritesMap();
      state.allPhrases = sortPhrases(mergeFavoritesWithOverrides(phrases, overrides), 'sanskrit');
    } else {
      await apiFetch(`./api/phrases/${id}`, { method: 'DELETE' });
      state.allPhrases = state.allPhrases.filter((p) => p.id !== id);
    }

    state.pendingDeleteId = null;
    if (state.editingId === id) {
      resetAdminForm();
    }
    syncDeckAfterPhraseListChange();
    renderAll();
    showToast(
      state.backendMode === 'github-pages'
        ? 'Deleted & published to GitHub Pages (~30–60s to update globally).'
        : 'Phrase deleted.'
    );
  } catch (error) {
    showToast(error.message);
  }
}

async function handlePhraseSubmit(event) {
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
        showFormFeedback(
          'error',
          'Connect your GitHub Admin token above before publishing new phrases.'
        );
        return;
      }

      state.isSaving = true;
      el.btnSubmitPhrase.disabled = true;
      el.btnSubmitPhrase.textContent = 'Publishing to GitHub...';

      const action = state.editingId
        ? { type: 'update', id: state.editingId, payload }
        : { type: 'create', payload };
      const commitMessage = state.editingId
        ? `Update Sanskrit phrase: ${payload.word_devanagari}`
        : `Add Sanskrit phrase: ${payload.word_devanagari}`;

      const { phrases, target } = await mutateRepoPhrasesOnGitHub(
        state.ghConfig,
        action,
        commitMessage
      );

      saveFavoriteOverride(target.id, payload.is_favorite);
      const overrides = loadSavedFavoritesMap();
      state.allPhrases = sortPhrases(mergeFavoritesWithOverrides(phrases, overrides), 'sanskrit');
      syncDeckAfterPhraseListChange(state.editingId ? null : target.id);
      renderAll();

      const actionVerb = state.editingId ? 'Updated & published' : 'Published';
      showFormFeedback(
        'success',
        `${actionVerb} "${target.word_devanagari}" to GitHub! Live for everyone in ~30–60s.`,
        target.id
      );
      resetAdminForm();
      return;
    }

    state.isSaving = true;
    el.btnSubmitPhrase.disabled = true;
    if (state.editingId) {
      const { phrase } = await apiFetch(`./api/phrases/${state.editingId}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      const idx = state.allPhrases.findIndex((p) => p.id === phrase.id);
      if (idx !== -1) state.allPhrases[idx] = phrase;
      syncDeckAfterPhraseListChange();
      renderAll();
      showFormFeedback('success', `Updated "${phrase.word_devanagari}" successfully.`, phrase.id);
      resetAdminForm();
    } else {
      const { phrase } = await apiFetch('./api/phrases', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      state.allPhrases.push(phrase);
      syncDeckAfterPhraseListChange(phrase.id);
      renderAll();
      showFormFeedback(
        'success',
        `Added "${phrase.word_devanagari}" to Flashcards & Alphabetical Index.`,
        phrase.id
      );
      resetAdminForm();
    }
  } catch (error) {
    showFormFeedback('error', error.message);
  } finally {
    state.isSaving = false;
    el.btnSubmitPhrase.disabled = false;
    if (!state.editingId) {
      el.btnSubmitPhrase.textContent =
        state.backendMode === 'github-pages' ? 'Save & Publish to GitHub' : 'Save & Add Phrase';
    } else {
      el.btnSubmitPhrase.textContent =
        state.backendMode === 'github-pages' ? 'Save & Publish Changes' : 'Save Changes';
    }
  }
}

function bindCardDeckInteractions({
  deck,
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
  renderFn,
  onNavigate,
}) {
  const flip = () => {
    if (!getCurrentDeckPhrase(deck, state.allPhrases)) return;
    deck.isFlipped = !deck.isFlipped;
    cardEl.classList.toggle('is-flipped', deck.isFlipped);
  };

  const next = () => {
    const { wrapped } = advanceDeck(deck);
    if (onNavigate) onNavigate();
    if (wrapped) {
      showToast('Completed full shuffled round — deck reshuffled!');
    }
    renderFn();
  };

  const prev = () => {
    stepBackDeck(deck);
    if (onNavigate) onNavigate();
    renderFn();
  };

  filterAllBtn.addEventListener('click', () => {
    if (deck.mode === 'all') return;
    deck.mode = 'all';
    rebuildDeck(deck, state.allPhrases);
    if (onNavigate) onNavigate();
    renderFn();
  });

  filterFavBtn.addEventListener('click', () => {
    if (deck.mode === 'favorites') return;
    deck.mode = 'favorites';
    rebuildDeck(deck, state.allPhrases);
    if (onNavigate) onNavigate();
    renderFn();
  });

  reshuffleBtn.addEventListener('click', () => {
    const currentId = getCurrentDeckPhrase(deck, state.allPhrases)?.id ?? null;
    deck.order = fisherYatesShuffle(deck.order, currentId);
    deck.index = 0;
    deck.isFlipped = false;
    if (onNavigate) onNavigate();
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
    const card = getCurrentDeckPhrase(deck, state.allPhrases);
    if (card) handleToggleFavorite(card.id);
  });

  favBtnBack.addEventListener('click', (e) => {
    e.stopPropagation();
    const card = getCurrentDeckPhrase(deck, state.allPhrases);
    if (card) handleToggleFavorite(card.id);
  });

  editBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const card = getCurrentDeckPhrase(deck, state.allPhrases);
    if (card) startEditingPhrase(card);
  });

  prevBtn.addEventListener('click', prev);
  flipBtn.addEventListener('click', flip);
  nextBtn.addEventListener('click', next);

  emptyShowAllBtn.addEventListener('click', () => {
    deck.mode = 'all';
    rebuildDeck(deck, state.allPhrases);
    if (onNavigate) onNavigate();
    renderFn();
  });

  emptyAdminBtn.addEventListener('click', () => {
    switchView('admin');
    el.inputWordDev.focus();
  });

  return { flip, next, prev };
}

function bindEvents() {
  // Navigation tabs
  for (const tab of el.navTabs) {
    tab.addEventListener('click', () => {
      switchView(tab.dataset.view);
    });
  }

  const wordController = bindCardDeckInteractions({
    deck: state.wordDeck,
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
    renderFn: renderFlashcardView,
  });

  el.toggleFrontKannada.addEventListener('change', () => {
    state.showFrontKannada = el.toggleFrontKannada.checked;
    renderFlashcardView();
  });

  const sentenceController = bindCardDeckInteractions({
    deck: state.sentenceDeck,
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
    renderFn: renderSentencesView,
    onNavigate: () => {
      state.sentenceHintVisible = false;
    },
  });

  el.sentModeRecall.addEventListener('click', () => {
    if (state.sentencePromptMode === 'meaning-to-sanskrit') return;
    state.sentencePromptMode = 'meaning-to-sanskrit';
    state.sentenceDeck.isFlipped = false;
    state.sentenceHintVisible = false;
    renderSentencesView();
  });

  el.sentModeRead.addEventListener('click', () => {
    if (state.sentencePromptMode === 'sanskrit-to-meaning') return;
    state.sentencePromptMode = 'sanskrit-to-meaning';
    state.sentenceDeck.isFlipped = false;
    state.sentenceHintVisible = false;
    renderSentencesView();
  });

  el.toggleSentFrontKannada.addEventListener('change', () => {
    state.sentenceShowFrontKannada = el.toggleSentFrontKannada.checked;
    renderSentencesView();
  });

  el.btnSentHint.addEventListener('click', (e) => {
    e.stopPropagation();
    state.sentenceHintVisible = true;
    renderSentencesView();
  });

  el.btnSentRequeue.addEventListener('click', () => {
    const { requeued, offset } = requeueCurrentCardSoon(state.sentenceDeck, 3);
    state.sentenceHintVisible = false;
    renderSentencesView();
    showToast(
      requeued
        ? `Queued to appear again in ${offset} ${offset === 1 ? 'card' : 'cards'}.`
        : 'Only 1 sentence in this deck.'
    );
  });

  // Directory controls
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

  el.btnGhConnect.addEventListener('click', handleConnectGitHub);
  el.btnGhDisconnect.addEventListener('click', handleDisconnectGitHub);

  // Admin form & auto-transliteration
  el.phraseForm.addEventListener('submit', handlePhraseSubmit);

  el.btnCancelEdit.addEventListener('click', () => {
    resetAdminForm();
    el.formFeedback.classList.add('hidden');
  });

  el.btnClearForm.addEventListener('click', () => {
    resetAdminForm();
    el.formFeedback.classList.add('hidden');
  });

  el.toggleAutoTranslit.addEventListener('change', () => {
    state.autoTranslit = el.toggleAutoTranslit.checked;
  });

  el.btnAutoTranslit.addEventListener('click', () => {
    el.inputWordKan.value = devanagariToKannada(el.inputWordDev.value);
    el.inputExampleKan.value = devanagariToKannada(el.inputExampleDev.value);
    state.manualWordKanTouched = false;
    state.manualExampleKanTouched = false;
    updateLivePreview();
    showToast('Kannada script transliterated from Devanagari.');
  });

  el.inputWordDev.addEventListener('input', () => {
    if (state.autoTranslit && !state.manualWordKanTouched) {
      el.inputWordKan.value = devanagariToKannada(el.inputWordDev.value);
    }
    updateLivePreview();
  });

  el.inputExampleDev.addEventListener('input', () => {
    if (state.autoTranslit && !state.manualExampleKanTouched) {
      el.inputExampleKan.value = devanagariToKannada(el.inputExampleDev.value);
    }
    updateLivePreview();
  });

  el.inputWordKan.addEventListener('input', () => {
    state.manualWordKanTouched = el.inputWordKan.value.trim().length > 0;
    updateLivePreview();
  });

  el.inputExampleKan.addEventListener('input', () => {
    state.manualExampleKanTouched = el.inputExampleKan.value.trim().length > 0;
    updateLivePreview();
  });

  el.inputMeaningEn.addEventListener('input', updateLivePreview);
  el.inputExampleMeaning.addEventListener('input', updateLivePreview);
  el.inputMeaningKan.addEventListener('input', updateLivePreview);

  el.manageSearch.addEventListener('input', () => {
    state.manageSearch = el.manageSearch.value;
    state.pendingDeleteId = null;
    renderManageList();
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
    const activeDeck = isWordView ? state.wordDeck : state.sentenceDeck;

    if (e.key === ' ') {
      e.preventDefault();
      controller.flip();
    } else if (e.key === 'ArrowRight' || e.key === 'n' || e.key === 'N') {
      controller.next();
    } else if (e.key === 'ArrowLeft' || e.key === 'p' || e.key === 'P') {
      controller.prev();
    } else if (e.key === 'f' || e.key === 'F') {
      const card = getCurrentDeckPhrase(activeDeck, state.allPhrases);
      if (card) handleToggleFavorite(card.id);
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

async function init() {
  bindEvents();
  try {
    state.backendMode = await detectBackendMode();

    if (state.backendMode === 'api') {
      renderGitHubAdminPanel();
      const data = await apiFetch('./api/phrases?sort=sanskrit');
      state.allPhrases = data.phrases || [];
    } else {
      state.ghConfig = loadSavedGitHubConfig();
      const overrides = loadSavedFavoritesMap();
      let loadedPhrases = null;

      if (state.ghConfig.token && state.ghConfig.owner && state.ghConfig.repo) {
        try {
          const live = await fetchRepoPhrasesFromGitHub(state.ghConfig);
          loadedPhrases = live.phrases;
          state.ghConnected = true;
        } catch {
          state.ghConnected = false;
        }
      }

      if (!loadedPhrases) {
        const res = await fetch(`./data/phrases.json?v=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) {
          throw new Error(`Could not load phrases.json (${res.status})`);
        }
        loadedPhrases = await res.json();
      }

      state.allPhrases = sortPhrases(
        mergeFavoritesWithOverrides(loadedPhrases, overrides),
        'sanskrit'
      );
      renderGitHubAdminPanel();
    }

    rebuildAllDecks();
    renderAll();
  } catch (error) {
    showToast(`Failed to load phrases: ${error.message}`);
  }
}

init();
