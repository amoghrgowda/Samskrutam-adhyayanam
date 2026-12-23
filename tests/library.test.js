import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import Sanscript from '../public/js/vendor/sanscript.js';
import {
  extractPlainGlossText,
  filterCatalogSeries,
  transliterateIast,
} from '../public/js/library.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const LIBRARY_DIR = path.join(PUBLIC_DIR, 'data', 'library');

const EXPECTED_SERIES_BOOKS = {
  sanjaya: 7,
  shiksha: 5,
  katha: 1,
  ramayana: 10,
  bg: 6,
};

function walkFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

test('Amarahasa library catalog and all 29 books/239 chapters validate with complete meanings', () => {
  const catalogPath = path.join(LIBRARY_DIR, 'catalog.json');
  assert.equal(fs.existsSync(catalogPath), true);
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));

  assert.equal(catalog.totalBooks, 29);
  assert.equal(catalog.totalChapters, 239);
  assert.equal(catalog.series.length, 5);

  let countedBooks = 0;
  let countedChapters = 0;

  for (const series of catalog.series) {
    assert.equal(series.books.length, EXPECTED_SERIES_BOOKS[series.slug]);
    for (const bookSummary of series.books) {
      countedBooks += 1;
      const rel = bookSummary.dataPath.replace(/^\.\//, '');
      const bookPath = path.join(PUBLIC_DIR, rel);
      assert.equal(fs.existsSync(bookPath), true, `Missing book JSON: ${bookPath}`);

      const book = JSON.parse(fs.readFileSync(bookPath, 'utf8'));
      assert.equal(book.slug, bookSummary.slug);
      assert.equal(book.chapters.length, bookSummary.chapterCount);
      countedChapters += book.chapters.length;

      for (const ch of book.chapters) {
        const html = ch.bodyHtml;
        for (const forbidden of ['<img', '<figure', '<picture', '<iframe', 'url(', 'plausible.io', 'offline-']) {
          assert.equal(
            html.includes(forbidden),
            false,
            `Unexpected "${forbidden}" in ${series.slug}/${book.slug} ch ${ch.index}`
          );
        }

        // Verify every <s-w w="..." p="..."> key resolves inside chapter meanings.
        const swRegex = /<s-w\b([^>]*)>/g;
        let match;
        while ((match = swRegex.exec(html)) !== null) {
          const attrs = match[1];
          const wMatch = attrs.match(/\bw="([^"]*)"/);
          if (wMatch) {
            for (const key of wMatch[1].split(',').map((k) => k.trim()).filter(Boolean)) {
              assert.ok(
                Object.prototype.hasOwnProperty.call(ch.meanings.words, key),
                `${series.slug}/${book.slug} ch ${ch.index} missing word key "${key}"`
              );
            }
          }
          const pMatch = attrs.match(/\bp="([^"]*)"/);
          if (pMatch && pMatch[1].trim()) {
            const pKey = pMatch[1].trim();
            assert.ok(
              Object.prototype.hasOwnProperty.call(ch.meanings.phrases, pKey),
              `${series.slug}/${book.slug} ch ${ch.index} missing phrase key "${pKey}"`
            );
          }
        }
      }
    }
  }

  assert.equal(countedBooks, 29);
  assert.equal(countedChapters, 239);
});

test('Sanscript and library transliteration helpers convert scripts without em dashes', () => {
  const deva = transliterateIast('saṃjayo na sukhī.', 'devanagari');
  assert.equal(deva, 'संजयो न सुखी।');

  const dialogue = transliterateIast('nalinī:', 'devanagari');
  assert.equal(dialogue, 'नलिनी:');
  assert.equal(dialogue.includes('\u2014'), false);

  const kannada = transliterateIast('saṃjayo na sukhī.', 'kannada');
  assert.equal(kannada, 'ಸಂಜಯೋ ನ ಸುಖೀ.');

  const roundTrip = Sanscript.t('संजयो न सुखी', 'devanagari', 'iast');
  assert.equal(roundTrip, 'saṃjayo na sukhī');

  assert.equal(extractPlainGlossText('<i>ṛ</i> sound &quot;head&quot;'), 'ṛ sound "head"');
});

test('filterCatalogSeries filters cleanly by series slug and search query', () => {
  const catalog = JSON.parse(fs.readFileSync(path.join(LIBRARY_DIR, 'catalog.json'), 'utf8'));

  const onlyGita = filterCatalogSeries(catalog.series, 'bg', '');
  assert.equal(onlyGita.length, 1);
  assert.equal(onlyGita[0].books.length, 6);

  const parrotSearch = filterCatalogSeries(catalog.series, 'ALL', 'parrot');
  assert.equal(parrotSearch.length, 1);
  assert.equal(parrotSearch[0].slug, 'sanjaya');
  assert.equal(parrotSearch[0].books[0].slug, '02-harini-sukam-pasyati');
});

test('Seed data phrases.json and sentences.json preserve 0 default favorites', () => {
  const phrases = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, 'data', 'phrases.json'), 'utf8'));
  const sentences = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, 'data', 'sentences.json'), 'utf8'));
  assert.ok(Array.isArray(phrases) && phrases.length > 0);
  assert.ok(Array.isArray(sentences) && sentences.length > 0);
  assert.equal(phrases.some((p) => p.is_favorite), false);
  assert.equal(sentences.some((s) => s.is_favorite), false);
});

test('Library descriptions contain no third-party site promos or progress blurbs', () => {
  const catalogRaw = fs.readFileSync(path.join(LIBRARY_DIR, 'catalog.json'), 'utf8');
  const forbiddenPromos = [
    'mailing list',
    'Twitter',
    'subscribe to our',
    '20% through',
    'world over have fallen',
    'Our first three books',
    'Our series adapts',
    'We recommend them only',
    'We present the',
  ];
  for (const snippet of forbiddenPromos) {
    assert.equal(catalogRaw.includes(snippet), false, `Found out-of-place snippet "${snippet}" in catalog.json`);
  }
});

test('Repository contains zero em dashes and zero local-deployment artifacts', () => {
  assert.equal(fs.existsSync(path.join(ROOT_DIR, 'src')), false);
  assert.equal(fs.existsSync(path.join(ROOT_DIR, 'data')), false);
  assert.equal(fs.existsSync(path.join(ROOT_DIR, 'amarahasa')), false);

  const selfFile = path.resolve(__filenameForSelfCheck());
  const allFiles = walkFiles(ROOT_DIR);

  const forbiddenEmDashes = ['\u2014', '&mdash;', '&#8212;', '&#x2014;', '\\u2014'];
  const forbiddenLocalTokens = [
    '127.0.0.1',
    'localhost',
    'sqlite',
    'api/health',
    'mode=static',
    'npm start',
    'Offline Series',
  ];

  for (const filePath of allFiles) {
    if (filePath === selfFile) continue;
    const text = fs.readFileSync(filePath, 'utf8');
    const rel = path.relative(ROOT_DIR, filePath);

    for (const token of forbiddenEmDashes) {
      assert.equal(text.includes(token), false, `Found forbidden em dash "${token}" in ${rel}`);
    }
    for (const token of forbiddenLocalTokens) {
      assert.equal(text.includes(token), false, `Found local deployment reference "${token}" in ${rel}`);
    }
  }
});

function __filenameForSelfCheck() {
  return fileURLToPath(import.meta.url);
}
