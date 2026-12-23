import Sanscript from './vendor/sanscript.js';

export const LIBRARY_SCRIPT_OPTIONS = [
  { value: 'iast', label: 'a (IAST)' },
  { value: 'devanagari', label: 'अ (Devanagari)' },
  { value: 'kannada', label: 'ಅ (Kannada)' },
  { value: 'bengali', label: 'অ (Bengali)' },
  { value: 'gujarati', label: 'અ (Gujarati)' },
  { value: 'oriya', label: 'ଅ (Oriya)' },
  { value: 'telugu', label: 'అ (Telugu)' },
  { value: 'malayalam', label: 'അ (Malayalam)' },
];

const LIBRARY_STORAGE = {
  script: 'samskrutham_library_script_v1',
  hover: 'samskrutham_library_hover_v1',
  progress: 'samskrutham_library_progress_v1',
};

const VALID_SCRIPTS = new Set(LIBRARY_SCRIPT_OPTIONS.map((opt) => opt.value));

export function normalizeScriptChoice(script) {
  return VALID_SCRIPTS.has(script) ? script : 'iast';
}

export function transliterateIast(text, destScript) {
  const dest = normalizeScriptChoice(destScript);
  if (!text || dest === 'iast') return String(text || '');

  let res = Sanscript.t(String(text).toLowerCase(), 'iast', dest);
  if (dest === 'devanagari' || dest === 'bengali' || dest === 'oriya') {
    res = res.replace(/\.+/g, (dots) => (dots === '.' ? '।' : dots));
    res = res.replace(/!/g, '\u2009!');
  }
  return res;
}

export function stripHtmlToPlainText(markup) {
  if (!markup) return '';
  return String(markup)
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\u00ad/g, '')
    .trim();
}

export function extractPlainGlossText(rawGloss) {
  return stripHtmlToPlainText(rawGloss).replace(/\s+/g, ' ').trim();
}

function safeReadPref(key, fallback) {
  try {
    const val = localStorage.getItem(key);
    return val !== null ? val : fallback;
  } catch {
    return fallback;
  }
}

function safeWritePref(key, val) {
  try {
    localStorage.setItem(key, val);
  } catch {
    // Ignore storage quota errors in restricted browsing contexts.
  }
}

export function filterCatalogSeries(seriesList, activeSeriesSlug, query) {
  const q = String(query || '').trim().toLowerCase();
  return (seriesList || [])
    .filter((series) => activeSeriesSlug === 'ALL' || series.slug === activeSeriesSlug)
    .map((series) => {
      if (!q) return series;
      const seriesMatch =
        series.title.toLowerCase().includes(q) ||
        stripHtmlToPlainText(series.descriptionHtml).toLowerCase().includes(q);
      const matchingBooks = seriesMatch
        ? series.books
        : series.books.filter(
            (book) =>
              book.title.toLowerCase().includes(q) ||
              stripHtmlToPlainText(book.descriptionHtml).toLowerCase().includes(q)
          );
      return { ...series, books: matchingBooks };
    })
    .filter((series) => series.books.length > 0);
}

/**
 * Initializes the Amarahasa Reading Library UI (catalog + interactive reader).
 */
export function initReadingLibrary() {
  const els = {
    catalogView: document.getElementById('library-catalog-view'),
    readerView: document.getElementById('library-reader-view'),
    seriesFilters: document.getElementById('library-series-filters'),
    searchInput: document.getElementById('library-search'),
    resumeWrap: document.getElementById('library-resume-wrap'),
    resumeTitle: document.getElementById('library-resume-title'),
    resumeMeta: document.getElementById('library-resume-meta'),
    btnResumeBook: document.getElementById('btn-library-resume'),
    catalogSections: document.getElementById('library-catalog-sections'),
    catalogEmpty: document.getElementById('library-catalog-empty'),
    btnResetSearch: document.getElementById('btn-library-reset-search'),
    btnBackCatalog: document.getElementById('btn-library-back'),
    seriesCrumb: document.getElementById('library-series-crumb'),
    bookTitle: document.getElementById('library-book-title'),
    bookStats: document.getElementById('library-book-stats'),
    sectionSelect: document.getElementById('library-section-select'),
    scriptSelect: document.getElementById('library-script-select'),
    hoverToggle: document.getElementById('library-hover-toggle'),
    readerStage: document.getElementById('library-reader-stage'),
    bookOverview: document.getElementById('library-book-overview'),
    readerContent: document.getElementById('library-reader-content'),
    popupLayer: document.getElementById('library-popup-layer'),
  };

  if (!els.catalogView || !els.readerView) {
    return {
      ensureLoaded: async () => {},
      clearPopups: () => {},
      isReaderOpen: () => false,
    };
  }

  const state = {
    catalog: null,
    loadingCatalog: false,
    seriesFilter: 'ALL',
    searchQuery: '',
    currentSeries: null,
    currentBook: null,
    currentViewName: 'overview',
    script: normalizeScriptChoice(safeReadPref(LIBRARY_STORAGE.script, 'iast')),
    hoverEnabled: safeReadPref(LIBRARY_STORAGE.hover, 'true') !== 'false',
    bookCache: new Map(),
  };

  const origTextMap = new WeakMap();
  const popupState = {
    pinned: false,
    sentence: null,
    word: null,
    mode: '',
    hideTimer: null,
  };

  function getOriginalIastText(node) {
    if (!origTextMap.has(node)) {
      origTextMap.set(node, node.textContent);
    }
    return origTextMap.get(node);
  }

  function getNodeIastForWord(wordEl) {
    const parts = [];
    const walker = document.createTreeWalker(wordEl, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      parts.push(getOriginalIastText(node));
    }
    return parts.join('').replace(/\u00ad/g, '');
  }

  function walkSanskritTextNodes(elem, callback) {
    const children = elem.childNodes;
    for (let i = 0; i < children.length; i += 1) {
      const node = children[i];
      if (node.nodeType === Node.TEXT_NODE) {
        callback(node);
      } else if (node.lang !== 'en') {
        walkSanskritTextNodes(node, callback);
      }
    }
  }

  function snapshotAndTransliterateRoot(rootEl, destScript) {
    const dest = normalizeScriptChoice(destScript);
    rootEl.querySelectorAll('[lang="sa"]').forEach((elem) => {
      if (elem.parentElement && elem.parentElement.closest('[lang="sa"]')) return;
      walkSanskritTextNodes(elem, (node) => {
        const orig = getOriginalIastText(node);
        node.textContent = transliterateIast(orig, dest);
      });
    });
  }

  function cancelHoverHide() {
    if (popupState.hideTimer !== null) {
      clearTimeout(popupState.hideTimer);
      popupState.hideTimer = null;
    }
  }

  function removeAllPopups() {
    els.popupLayer.replaceChildren();
    els.readerStage.querySelectorAll('s-tooltip').forEach((node) => node.remove());
  }

  function clearAllActiveStates() {
    cancelHoverHide();
    removeAllPopups();
    els.readerStage.querySelectorAll('s-sent.active, s-sent[state]').forEach((s) => {
      s.classList.remove('active');
      s.setAttribute('state', '');
    });
    els.readerStage.querySelectorAll('s-w.active, s-w[state]').forEach((w) => {
      w.classList.remove('active');
      w.setAttribute('state', '');
    });
    popupState.pinned = false;
    popupState.sentence = null;
    popupState.word = null;
    popupState.mode = '';
  }

  function buildWordMeaningHtml(wordEl, meanings, script) {
    const wordMeanings = meanings.words || {};
    const key = wordEl.getKey() || '';
    const cheda = wordEl.getCheda();
    const keys = key.split(',').map((k) => k.trim()).filter(Boolean);

    if (cheda && keys.length > 1) {
      const parts = cheda.split(/[\s-]+/).filter(Boolean);
      const rows = keys.map((k, idx) => {
        const entry = wordMeanings[k];
        const gloss = entry ? entry.en : '(meaning unavailable)';
        const label = parts[idx] || '';
        const displayPart =
          script !== 'iast' && label
            ? `${transliterateIast(label, script)} (${label})`
            : label;
        return displayPart
          ? `<div><strong>${displayPart}:</strong> ${gloss}</div>`
          : `<div>${gloss}</div>`;
      });
      return `${rows.join('')}<div class="reader-compound-note">Click word to split compound</div>`;
    }

    const entry = wordMeanings[key];
    let markup = entry ? entry.en : '(meaning unavailable)';
    if (script !== 'iast') {
      const iast = getNodeIastForWord(wordEl) || Sanscript.t(wordEl.textContent, script, 'iast');
      markup += ` <span class="tab-iast2">${iast}</span>`;
    }
    return markup;
  }

  function createPopup(wordEl, sentenceEl, meanings, script) {
    const phraseMeanings = meanings.phrases || {};
    let tabHtml = '<s-tab name="word">Word</s-tab>';
    let panelHtml = `<s-panel name="word">${buildWordMeaningHtml(wordEl, meanings, script)}</s-panel>`;

    const phraseKey = wordEl.getPhrase();
    if (phraseKey && phraseMeanings[phraseKey]) {
      tabHtml += '<s-tab name="phrase">Phrase</s-tab>';
      panelHtml += `<s-panel name="phrase">${phraseMeanings[phraseKey]}</s-panel>`;
    }

    if (sentenceEl.hasMeaning()) {
      tabHtml += '<s-tab name="sentence">Sentence</s-tab>';
      panelHtml += `<s-panel name="sentence">${sentenceEl.getMeaning()}</s-panel>`;
    }

    const tooltip = document.createElement('s-tooltip');
    tooltip.lang = 'en';
    tooltip.innerHTML = `
      <s-tabs>
        ${panelHtml}
        <div class="reader-tooltip-bar">
          <span class="reader-tooltip-tabs">${tabHtml}</span>
        </div>
        <div class="arrow"></div>
        <button class="close" type="button" aria-label="Close">×</button>
      </s-tabs>`;

    return tooltip;
  }

  function positionPopup(popup, wordEl) {
    const stageRect = els.readerStage.getBoundingClientRect();
    const wordRect = wordEl.getBoundingClientRect();
    const maxWidth = Math.max(240, Math.min(540, stageRect.width - 16));

    popup.style.width = `${maxWidth}px`;

    const wordCenterX = wordRect.left - stageRect.left + wordRect.width / 2;
    const leftPos = Math.max(8, Math.min(stageRect.width - maxWidth - 8, wordCenterX - maxWidth / 2));
    popup.style.left = `${leftPos}px`;

    const arrowEl = popup.querySelector('.arrow');
    const popupHeight = popup.getBoundingClientRect().height;
    const wordTopRel = wordRect.top - stageRect.top;
    const wordBottomRel = wordRect.bottom - stageRect.top;

    // Place above word when space permits; otherwise flip below so it is never clipped.
    const placeBelow = wordRect.top - popupHeight - 16 < 72;
    if (placeBelow) {
      popup.classList.add('is-below');
      popup.style.top = `${wordBottomRel + 8}px`;
    } else {
      popup.classList.remove('is-below');
      popup.style.top = `${wordTopRel - popupHeight - 8}px`;
    }

    if (arrowEl) {
      const arrowLeft = Math.max(12, Math.min(maxWidth - 24, wordCenterX - leftPos - 6));
      arrowEl.style.left = `${arrowLeft}px`;
    }
  }

  function showPopup(sentenceEl, wordEl, mode, pinned) {
    cancelHoverHide();
    removeAllPopups();

    els.readerStage.querySelectorAll('s-sent.active, s-sent[state]').forEach((s) => {
      if (s !== sentenceEl) {
        s.classList.remove('active');
        s.setAttribute('state', '');
        s.querySelectorAll('s-w').forEach((w) => {
          w.classList.remove('active');
          w.setAttribute('state', '');
        });
      }
    });

    popupState.sentence = sentenceEl;
    popupState.word = wordEl;
    popupState.mode = mode;
    popupState.pinned = pinned;

    sentenceEl.setAttribute('state', mode);
    sentenceEl.classList.toggle('active', mode === 'sentence');

    sentenceEl.querySelectorAll('s-w').forEach((w) => {
      const isTarget = w === wordEl;
      const samePhrase = mode === 'phrase' && wordEl.getPhrase() && w.getPhrase() === wordEl.getPhrase();
      w.setAttribute('state', isTarget ? 'active' : '');
      w.classList.toggle('active', Boolean(isTarget || samePhrase));
    });

    const popup = createPopup(wordEl, sentenceEl, sentenceEl.meanings(), state.script);
    els.popupLayer.appendChild(popup);
    positionPopup(popup, wordEl);

    if (mode === 'phrase' || mode === 'sentence') {
      popup.setTab(mode);
    } else {
      popup.setTab('word');
    }
  }

  function ensureCustomElementsDefined() {
    if (!customElements.get('s-tooltip')) {
      customElements.define(
        's-tooltip',
        class extends HTMLElement {
          connectedCallback() {
            const closeBtn = this.querySelector('.close');
            if (closeBtn) {
              closeBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                clearAllActiveStates();
              });
            }
            this.addEventListener('pointerenter', () => cancelHoverHide());
            this.addEventListener('pointerleave', () => {
              if (!popupState.pinned) {
                cancelHoverHide();
                popupState.hideTimer = setTimeout(() => {
                  if (!popupState.pinned) clearAllActiveStates();
                }, 170);
              }
            });
            this.addEventListener('click', (e) => {
              e.stopPropagation();
              if (e.target && e.target.tagName === 'S-TAB' && popupState.sentence && popupState.word) {
                const tabName = e.target.getAttribute('name') || 'word';
                showPopup(popupState.sentence, popupState.word, tabName, true);
              }
            });
          }

          setTab(name) {
            const tabs = this.querySelector('s-tabs');
            if (tabs && typeof tabs.setTab === 'function') tabs.setTab(name);
          }
        }
      );
    }

    if (!customElements.get('s-w')) {
      customElements.define(
        's-w',
        class extends HTMLElement {
          isActive() {
            return this.getAttribute('state') === 'active';
          }
          getKey() {
            return this.getAttribute('w');
          }
          getPhrase() {
            return this.getAttribute('p');
          }
          getCheda() {
            return this.getAttribute('cheda');
          }

          vigraha() {
            const cheda = this.getAttribute('cheda');
            if (!cheda) return;
            const padas = cheda.split(/\s+/);
            const keys = (this.getKey() || '').split(',');
            const phrase = this.getPhrase();

            const replacement = document.createElement('span');
            replacement.className = 'expanded';

            let index = 0;
            padas.forEach((pada, i) => {
              if (i !== 0) replacement.appendChild(document.createTextNode(' '));
              const items = pada.split('-');
              items.forEach((item, j) => {
                if (j !== 0) replacement.appendChild(document.createTextNode('-'));
                const segment = document.createElement('s-w');
                if (keys[index] !== undefined) segment.setAttribute('w', keys[index]);
                if (phrase) segment.setAttribute('p', phrase);
                const textNode = document.createTextNode(transliterateIast(item, state.script));
                origTextMap.set(textNode, item);
                segment.appendChild(textNode);
                replacement.appendChild(segment);
                index += 1;
              });
            });

            clearAllActiveStates();
            this.replaceWith(replacement);
          }
        }
      );
    }

    if (!customElements.get('s-sent')) {
      customElements.define(
        's-sent',
        class extends HTMLElement {
          constructor() {
            super();
            if (this.title) {
              this.dataset.meaning = this.title;
              this.removeAttribute('title');
            }
          }

          connectedCallback() {
            if (this.title && !this.dataset.meaning) {
              this.dataset.meaning = this.title;
              this.removeAttribute('title');
            }
            if (this._boundEvents) return;
            this._boundEvents = true;

            this.addEventListener('click', (e) => {
              const word = e.target && e.target.closest ? e.target.closest('s-w') : null;
              if (!word || !this.contains(word)) return;
              e.stopPropagation();

              if (word.getCheda()) {
                word.vigraha();
                return;
              }

              const samePinned =
                popupState.pinned && popupState.sentence === this && popupState.word === word;
              if (!samePinned) {
                showPopup(this, word, 'word', true);
                return;
              }

              const phraseKey = word.getPhrase();
              const hasPhrase = Boolean(phraseKey && (this.meanings().phrases || {})[phraseKey]);
              const hasSentence = Boolean(this.hasMeaning());
              const current = popupState.mode;

              if (current === 'word') {
                if (hasPhrase) showPopup(this, word, 'phrase', true);
                else if (hasSentence) showPopup(this, word, 'sentence', true);
                else clearAllActiveStates();
              } else if (current === 'phrase') {
                if (hasSentence) showPopup(this, word, 'sentence', true);
                else clearAllActiveStates();
              } else {
                clearAllActiveStates();
              }
            });

            this.addEventListener('pointerover', (e) => {
              if (!state.hoverEnabled || popupState.pinned) return;
              const word = e.target && e.target.closest ? e.target.closest('s-w') : null;
              if (!word || !this.contains(word)) return;
              cancelHoverHide();
              if (popupState.word === word && !popupState.pinned) return;
              showPopup(this, word, 'word', false);
            });

            this.addEventListener('pointerout', (e) => {
              if (!state.hoverEnabled || popupState.pinned) return;
              const word = e.target && e.target.closest ? e.target.closest('s-w') : null;
              if (!word) return;
              const related = e.relatedTarget;
              if (related && (word.contains(related) || (related.closest && related.closest('s-tooltip')))) {
                return;
              }
              cancelHoverHide();
              popupState.hideTimer = setTimeout(() => {
                if (!popupState.pinned) clearAllActiveStates();
              }, 170);
            });
          }

          meanings() {
            const chEl = this.closest('[data-chapter-index]');
            if (chEl && state.currentBook) {
              const ch = state.currentBook.chapters[Number(chEl.dataset.chapterIndex)];
              return ch ? ch.meanings : { words: {}, phrases: {} };
            }
            return { words: {}, phrases: {} };
          }

          hasMeaning() {
            return Boolean(this.dataset.meaning);
          }

          getMeaning() {
            return this.dataset.meaning || '';
          }
        }
      );
    }

    if (!customElements.get('s-tab')) {
      customElements.define(
        's-tab',
        class extends HTMLElement {
          setActive() {
            this.classList.add('active');
          }
        }
      );
    }

    if (!customElements.get('s-panel')) {
      customElements.define('s-panel', class extends HTMLElement {});
    }

    if (!customElements.get('s-tabs')) {
      customElements.define(
        's-tabs',
        class extends HTMLElement {
          connectedCallback() {
            const tabs = this.tabs();
            tabs.forEach((tab, i) => {
              if (i === 0) tab.classList.add('active');
              tab.setAttribute('aria-controls', String(i));
            });
            this.panels().forEach((panel, i) => {
              if (i === 0) panel.classList.add('active');
              panel.setAttribute('aria-labelledby', String(i));
            });
            if (!this._boundTabs) {
              this._boundTabs = true;
              this.addEventListener('click', (e) => {
                if (e.target && e.target.tagName === 'S-TAB' && e.target.closest('s-tabs') === this) {
                  this._selectTab(e.target);
                }
              });
            }
          }

          _reset() {
            this.tabs().forEach((tab) => tab.classList.remove('active'));
            this.panels().forEach((panel) => panel.classList.remove('active'));
          }

          _selectTab(tab) {
            if (!this.closest('s-tooltip')) clearAllActiveStates();
            this._reset();
            tab.setActive(true);
            const id = tab.getAttribute('aria-controls');
            const panel = this.panels().find((p) => p.getAttribute('aria-labelledby') === id);
            if (panel) panel.classList.add('active');
          }

          setTab(name) {
            const tab = this.tabs().find((t) => t.getAttribute('name') === name);
            if (tab) this._selectTab(tab);
          }

          tabs() {
            return Array.from(this.querySelectorAll('s-tab')).filter((el) => el.closest('s-tabs') === this);
          }

          panels() {
            return Array.from(this.querySelectorAll('s-panel')).filter((el) => el.closest('s-tabs') === this);
          }
        }
      );
    }
  }

  function saveReadingProgress() {
    if (!state.currentSeries || !state.currentBook) return;
    const progress = {
      seriesSlug: state.currentSeries.slug,
      seriesTitle: state.currentSeries.title,
      bookSlug: state.currentBook.slug,
      bookTitle: state.currentBook.title,
      viewName: state.currentViewName,
    };
    safeWritePref(LIBRARY_STORAGE.progress, JSON.stringify(progress));
  }

  function loadReadingProgress() {
    try {
      const raw = safeReadPref(LIBRARY_STORAGE.progress, '');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function renderResumeBanner() {
    const progress = loadReadingProgress();
    if (!progress || !state.catalog) {
      els.resumeWrap.classList.add('hidden');
      return;
    }
    const series = state.catalog.series.find((s) => s.slug === progress.seriesSlug);
    const book = series?.books.find((b) => b.slug === progress.bookSlug);
    if (!series || !book) {
      els.resumeWrap.classList.add('hidden');
      return;
    }

    els.resumeWrap.classList.remove('hidden');
    els.resumeTitle.textContent = `${book.title}`;
    const viewLabel =
      progress.viewName === 'all'
        ? 'All Chapters'
        : progress.viewName?.startsWith('chapter-')
          ? `Chapter ${progress.viewName.replace('chapter-', '')} of ${book.chapterCount}`
          : 'Introduction';
    els.resumeMeta.textContent = `${series.title} · ${viewLabel}`;
  }

  function renderSeriesFilters() {
    if (!state.catalog) return;
    els.seriesFilters.replaceChildren();

    const makeFilterBtn = (slug, label) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `seg-btn ${state.seriesFilter === slug ? 'is-active' : ''}`.trim();
      btn.textContent = label;
      btn.addEventListener('click', () => {
        state.seriesFilter = slug;
        renderSeriesFilters();
        renderCatalog();
      });
      return btn;
    };

    els.seriesFilters.appendChild(makeFilterBtn('ALL', `All Series (${state.catalog.totalBooks})`));
    for (const s of state.catalog.series) {
      els.seriesFilters.appendChild(makeFilterBtn(s.slug, s.title));
    }
  }

  function renderCatalog() {
    if (!state.catalog) return;
    renderResumeBanner();

    const filtered = filterCatalogSeries(state.catalog.series, state.seriesFilter, state.searchQuery);
    els.catalogSections.replaceChildren();

    if (filtered.length === 0) {
      els.catalogEmpty.classList.remove('hidden');
      return;
    }
    els.catalogEmpty.classList.add('hidden');

    for (const series of filtered) {
      const section = document.createElement('section');
      section.className = 'library-series-block';

      const head = document.createElement('div');
      head.className = 'library-series-head';

      const titleWrap = document.createElement('div');
      const h3 = document.createElement('h3');
      h3.className = 'library-series-title';
      h3.textContent = series.title;
      const statsSpan = document.createElement('span');
      statsSpan.className = 'library-series-stats';
      statsSpan.textContent = series.stats;
      titleWrap.append(h3, statsSpan);

      const desc = document.createElement('div');
      desc.className = 'library-series-desc';
      desc.innerHTML = series.descriptionHtml;
      head.append(titleWrap, desc);

      const grid = document.createElement('div');
      grid.className = 'library-book-grid';

      for (const book of series.books) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'library-book-card';

        const cardTop = document.createElement('div');
        cardTop.className = 'library-book-top';

        const titleEl = document.createElement('div');
        titleEl.className = 'library-book-name';
        titleEl.textContent = `${book.order}. ${book.title}`;

        const chBadge = document.createElement('span');
        chBadge.className = 'library-book-chapters';
        chBadge.textContent = `${book.chapterCount} ${book.chapterCount === 1 ? 'chapter' : 'chapters'}`;
        cardTop.append(titleEl, chBadge);

        const descEl = document.createElement('div');
        descEl.className = 'library-book-desc';
        descEl.innerHTML = book.descriptionHtml;

        const metaEl = document.createElement('div');
        metaEl.className = 'library-book-meta';
        metaEl.textContent = book.stats;

        card.append(cardTop, descEl, metaEl);
        card.addEventListener('click', () => openBook(series.slug, book.slug, 'overview'));
        grid.appendChild(card);
      }

      section.append(head, grid);
      els.catalogSections.appendChild(section);
    }
  }

  function renderBookView(viewName, { scroll = true } = {}) {
    if (!state.currentBook || !state.currentSeries) return;
    clearAllActiveStates();

    const book = state.currentBook;
    const series = state.currentSeries;
    const totalChapters = book.chapters.length;

    let normalizedView = viewName || 'overview';
    if (normalizedView !== 'overview' && normalizedView !== 'all') {
      const idx = Number(normalizedView.replace('chapter-', '')) - 1;
      if (!Number.isInteger(idx) || idx < 0 || idx >= totalChapters) {
        normalizedView = 'overview';
      }
    }
    state.currentViewName = normalizedView;
    els.sectionSelect.value = normalizedView;
    saveReadingProgress();

    const seriesIndex = series.books.findIndex((b) => b.slug === book.slug);
    const prevBook = seriesIndex > 0 ? series.books[seriesIndex - 1] : null;
    const nextBook = seriesIndex >= 0 && seriesIndex + 1 < series.books.length ? series.books[seriesIndex + 1] : null;

    const buildSeriesBookNav = () => {
      const nav = document.createElement('nav');
      nav.className = 'reader-series-nav';
      if (prevBook) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-secondary btn-sm';
        btn.textContent = `← ${prevBook.title}`;
        btn.addEventListener('click', () => openBook(series.slug, prevBook.slug, 'overview'));
        nav.appendChild(btn);
      } else {
        nav.appendChild(document.createElement('span'));
      }

      const center = document.createElement('button');
      center.type = 'button';
      center.className = 'link-btn';
      center.textContent = series.title;
      center.addEventListener('click', showCatalog);
      nav.appendChild(center);

      if (nextBook) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-secondary btn-sm';
        btn.textContent = `${nextBook.title} →`;
        btn.addEventListener('click', () => openBook(series.slug, nextBook.slug, 'overview'));
        nav.appendChild(btn);
      } else {
        nav.appendChild(document.createElement('span'));
      }
      return nav;
    };

    if (normalizedView === 'overview') {
      els.bookOverview.classList.remove('hidden');
      els.readerContent.classList.add('hidden');
      els.readerContent.replaceChildren();
      els.bookOverview.replaceChildren();

      const card = document.createElement('div');
      card.className = 'reader-paper prose';

      const descDiv = document.createElement('div');
      descDiv.innerHTML = book.descriptionHtml;

      const ctas = document.createElement('div');
      ctas.className = 'reader-overview-actions';
      if (totalChapters > 0) {
        const btnFirst = document.createElement('button');
        btnFirst.type = 'button';
        btnFirst.className = 'btn btn-primary';
        btnFirst.textContent = 'Read Chapter 1';
        btnFirst.addEventListener('click', () => renderBookView('chapter-1'));

        const btnAll = document.createElement('button');
        btnAll.type = 'button';
        btnAll.className = 'btn btn-secondary';
        btnAll.textContent = 'Read All Chapters';
        btnAll.addEventListener('click', () => renderBookView('all'));
        ctas.append(btnFirst, btnAll);
      }

      const tocBox = document.createElement('div');
      tocBox.className = 'reader-toc';
      const tocHead = document.createElement('h3');
      tocHead.textContent = 'Chapters';
      const tocList = document.createElement('ol');
      book.chapters.forEach((ch, idx) => {
        const li = document.createElement('li');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'reader-toc-link';
        btn.textContent = ch.title;
        btn.addEventListener('click', () => renderBookView(`chapter-${idx + 1}`));
        li.appendChild(btn);
        tocList.appendChild(li);
      });
      tocBox.append(tocHead, tocList);

      card.append(descDiv, ctas, tocBox, buildSeriesBookNav());
      els.bookOverview.appendChild(card);
    } else {
      els.bookOverview.classList.add('hidden');
      els.bookOverview.replaceChildren();
      els.readerContent.classList.remove('hidden');
      els.readerContent.replaceChildren();

      const chaptersToShow =
        normalizedView === 'all'
          ? book.chapters
          : [book.chapters[Number(normalizedView.replace('chapter-', '')) - 1]];

      const buildChapterNav = (chNum) => {
        const nav = document.createElement('nav');
        nav.className = 'reader-chapter-nav';

        if (chNum > 1) {
          const prev = document.createElement('button');
          prev.type = 'button';
          prev.className = 'btn btn-secondary btn-sm';
          prev.textContent = '← Previous chapter';
          prev.addEventListener('click', () => renderBookView(`chapter-${chNum - 1}`));
          nav.appendChild(prev);
        } else {
          nav.appendChild(document.createElement('span'));
        }

        const tocBtn = document.createElement('button');
        tocBtn.type = 'button';
        tocBtn.className = 'link-btn';
        tocBtn.textContent = 'Contents';
        tocBtn.addEventListener('click', () => renderBookView('overview'));
        nav.appendChild(tocBtn);

        if (chNum < totalChapters) {
          const next = document.createElement('button');
          next.type = 'button';
          next.className = 'btn btn-secondary btn-sm';
          next.textContent = 'Next chapter →';
          next.addEventListener('click', () => renderBookView(`chapter-${chNum + 1}`));
          nav.appendChild(next);
        } else {
          nav.appendChild(document.createElement('span'));
        }
        return nav;
      };

      for (const ch of chaptersToShow) {
        const chNum = ch.index + 1;
        const sec = document.createElement('section');
        sec.className = 'reader-chapter-section';
        sec.dataset.chapterIndex = String(ch.index);

        if (normalizedView !== 'all') {
          sec.appendChild(buildChapterNav(chNum));
        }

        const article = document.createElement('article');
        article.className = 'reader-paper';

        const meta = document.createElement('div');
        meta.className = 'reader-chapter-meta';
        meta.textContent = `Chapter ${chNum} of ${totalChapters}`;

        const heading = document.createElement('h2');
        heading.className = 'reader-chapter-title';
        heading.textContent = ch.title;

        const body = document.createElement('div');
        body.className = 'reader-chapter-body';
        body.innerHTML = ch.bodyHtml;

        article.append(meta, heading, body);
        sec.appendChild(article);

        if (normalizedView !== 'all') {
          sec.appendChild(buildChapterNav(chNum));
        }
        els.readerContent.appendChild(sec);
      }

      if (normalizedView === 'all') {
        const foot = document.createElement('div');
        foot.className = 'reader-paper';
        foot.style.marginTop = '1.25rem';
        foot.appendChild(buildSeriesBookNav());
        els.readerContent.appendChild(foot);
      }

      // Snapshot original IAST text nodes immediately before initial transliteration.
      snapshotAndTransliterateRoot(els.readerContent, state.script);
    }

    if (scroll) {
      els.readerView.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  async function openBook(seriesSlug, bookSlug, targetView = 'overview') {
    await ensureLoaded();
    const series = state.catalog?.series.find((s) => s.slug === seriesSlug);
    const bookSummary = series?.books.find((b) => b.slug === bookSlug);
    if (!series || !bookSummary) return;

    const cacheKey = `${seriesSlug}/${bookSlug}`;
    let bookData = state.bookCache.get(cacheKey);
    if (!bookData) {
      const res = await fetch(bookSummary.dataPath);
      if (!res.ok) throw new Error(`Failed to open book (${res.status})`);
      bookData = await res.json();
      state.bookCache.set(cacheKey, bookData);
    }

    state.currentSeries = series;
    state.currentBook = bookData;

    els.seriesCrumb.textContent = series.title;
    els.bookTitle.textContent = bookData.title;
    els.bookStats.textContent = `${bookData.stats} · ${bookData.chapters.length} ${bookData.chapters.length === 1 ? 'chapter' : 'chapters'}`;

    els.sectionSelect.replaceChildren();
    const introOpt = document.createElement('option');
    introOpt.value = 'overview';
    introOpt.textContent = 'Contents & Intro';
    els.sectionSelect.appendChild(introOpt);

    bookData.chapters.forEach((ch, idx) => {
      const opt = document.createElement('option');
      opt.value = `chapter-${idx + 1}`;
      opt.textContent = `${idx + 1}. ${ch.title}`;
      els.sectionSelect.appendChild(opt);
    });

    const allOpt = document.createElement('option');
    allOpt.value = 'all';
    allOpt.textContent = 'All Chapters (Continuous)';
    els.sectionSelect.appendChild(allOpt);

    els.catalogView.classList.add('hidden');
    els.readerView.classList.remove('hidden');
    renderBookView(targetView, { scroll: true });
  }

  function showCatalog() {
    clearAllActiveStates();
    state.currentBook = null;
    els.readerView.classList.add('hidden');
    els.catalogView.classList.remove('hidden');
    renderResumeBanner();
  }

  async function ensureLoaded() {
    if (state.catalog || state.loadingCatalog) return;
    state.loadingCatalog = true;
    try {
      const res = await fetch('./data/library/catalog.json');
      if (!res.ok) throw new Error(`Could not load library catalog (${res.status})`);
      state.catalog = await res.json();
      renderSeriesFilters();
      renderCatalog();
    } finally {
      state.loadingCatalog = false;
    }
  }

  ensureCustomElementsDefined();

  // Bind reader and catalog controls once.
  els.scriptSelect.value = state.script;
  els.hoverToggle.checked = state.hoverEnabled;

  els.btnBackCatalog.addEventListener('click', showCatalog);
  els.seriesCrumb.addEventListener('click', showCatalog);

  els.searchInput.addEventListener('input', () => {
    state.searchQuery = els.searchInput.value;
    renderCatalog();
  });

  if (els.btnResetSearch) {
    els.btnResetSearch.addEventListener('click', () => {
      state.seriesFilter = 'ALL';
      state.searchQuery = '';
      els.searchInput.value = '';
      renderSeriesFilters();
      renderCatalog();
    });
  }

  els.btnResumeBook.addEventListener('click', () => {
    const progress = loadReadingProgress();
    if (progress) {
      openBook(progress.seriesSlug, progress.bookSlug, progress.viewName || 'overview');
    }
  });

  els.sectionSelect.addEventListener('change', () => {
    renderBookView(els.sectionSelect.value);
  });

  els.scriptSelect.addEventListener('change', () => {
    state.script = normalizeScriptChoice(els.scriptSelect.value);
    safeWritePref(LIBRARY_STORAGE.script, state.script);
    clearAllActiveStates();
    if (state.currentBook) {
      snapshotAndTransliterateRoot(els.readerContent, state.script);
    }
  });

  els.hoverToggle.addEventListener('change', () => {
    state.hoverEnabled = els.hoverToggle.checked;
    safeWritePref(LIBRARY_STORAGE.hover, state.hoverEnabled ? 'true' : 'false');
    if (!state.hoverEnabled && !popupState.pinned) {
      clearAllActiveStates();
    }
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('s-w') && !e.target.closest('s-tooltip')) {
      clearAllActiveStates();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      clearAllActiveStates();
    }
  });

  window.addEventListener('resize', () => {
    if (popupState.sentence && popupState.word) {
      const popup = els.popupLayer.querySelector('s-tooltip');
      if (popup) positionPopup(popup, popupState.word);
    }
  });

  return {
    ensureLoaded,
    clearPopups: clearAllActiveStates,
    isReaderOpen: () => !els.readerView.classList.contains('hidden'),
  };
}
