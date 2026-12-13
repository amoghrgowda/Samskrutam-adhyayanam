/**
 * Shared Devanagari <-> Kannada Sanskrit script utilities.
 * Used by both Node.js backend/tests and browser ES modules.
 */

const DEVANAGARI_TO_KANNADA_MAP = new Map([
  // Signs
  ['\u0901', '\u0C82'], // ँ -> ಂ (Anusvara for universal font rendering)
  ['\u0902', '\u0C82'], // ं -> ಂ
  ['\u0903', '\u0C83'], // ः -> ಃ

  // Independent vowels
  ['\u0904', '\u0C85'], // ऄ -> ಅ
  ['\u0905', '\u0C85'], // अ -> ಅ
  ['\u0906', '\u0C86'], // आ -> ಆ
  ['\u0907', '\u0C87'], // इ -> ಇ
  ['\u0908', '\u0C88'], // ई -> ಈ
  ['\u0909', '\u0C89'], // उ -> ಉ
  ['\u090A', '\u0C8A'], // ऊ -> ಊ
  ['\u090B', '\u0C8B'], // ऋ -> ಋ
  ['\u090C', '\u0C8C'], // ऌ -> ಌ
  ['\u090D', '\u0C8F'], // ऍ -> ಏ
  ['\u090E', '\u0C8E'], // ऎ -> ಎ
  ['\u090F', '\u0C8F'], // ए -> ಏ (Sanskrit e is always long)
  ['\u0910', '\u0C90'], // ऐ -> ಐ
  ['\u0911', '\u0C93'], // ऑ -> ಓ
  ['\u0912', '\u0C92'], // ऒ -> ಒ
  ['\u0913', '\u0C93'], // ओ -> ಓ (Sanskrit o is always long)
  ['\u0914', '\u0C94'], // औ -> ಔ
  ['\u0960', '\u0CE0'], // ॠ -> ೠ
  ['\u0961', '\u0CE1'], // ॡ -> ೡ

  // Consonants
  ['\u0915', '\u0C95'], // क -> ಕ
  ['\u0916', '\u0C96'], // ख -> ಖ
  ['\u0917', '\u0C97'], // ग -> ಗ
  ['\u0918', '\u0C98'], // घ -> ಘ
  ['\u0919', '\u0C99'], // ङ -> ಙ
  ['\u091A', '\u0C9A'], // च -> ಚ
  ['\u091B', '\u0C9B'], // छ -> ಛ
  ['\u091C', '\u0C9C'], // ज -> ಜ
  ['\u091D', '\u0C9D'], // झ -> ಝ
  ['\u091E', '\u0C9E'], // ञ -> ಞ
  ['\u091F', '\u0C9F'], // ट -> ಟ
  ['\u0920', '\u0CA0'], // ठ -> ಠ
  ['\u0921', '\u0CA1'], // ड -> ಡ
  ['\u0922', '\u0CA2'], // ढ -> ಢ
  ['\u0923', '\u0CA3'], // ण -> ಣ
  ['\u0924', '\u0CA4'], // त -> ತ
  ['\u0925', '\u0CA5'], // थ -> ಥ
  ['\u0926', '\u0CA6'], // द -> ದ
  ['\u0927', '\u0CA7'], // ध -> ಧ
  ['\u0928', '\u0CA8'], // न -> ನ
  ['\u0929', '\u0CA8'], // ऩ -> ನ
  ['\u092A', '\u0CAA'], // प -> ಪ
  ['\u092B', '\u0CAB'], // फ -> ಫ
  ['\u092C', '\u0CAC'], // ब -> ಬ
  ['\u092D', '\u0CAD'], // भ -> ಭ
  ['\u092E', '\u0CAE'], // म -> ಮ
  ['\u092F', '\u0CAF'], // य -> ಯ
  ['\u0930', '\u0CB0'], // र -> ರ
  ['\u0931', '\u0CB1'], // ऱ -> ಱ
  ['\u0932', '\u0CB2'], // ल -> ಲ
  ['\u0933', '\u0CB3'], // ळ -> ಳ
  ['\u0934', '\u0CDE'], // ऴ -> ೞ
  ['\u0935', '\u0CB5'], // व -> ವ
  ['\u0936', '\u0CB6'], // श -> ಶ
  ['\u0937', '\u0CB7'], // ष -> ಷ
  ['\u0938', '\u0CB8'], // स -> ಸ
  ['\u0939', '\u0CB9'], // ह -> ಹ

  // Dependent vowel signs (matras) & virama
  ['\u093D', '\u0CBD'], // ऽ -> ಽ (Avagraha)
  ['\u093E', '\u0CBE'], // ा -> ಾ
  ['\u093F', '\u0CBF'], // ि -> ಿ
  ['\u0940', '\u0CC0'], // ी -> ೀ
  ['\u0941', '\u0CC1'], // ु -> ು
  ['\u0942', '\u0CC2'], // ू -> ೂ
  ['\u0943', '\u0CC3'], // ृ -> ೃ
  ['\u0944', '\u0CC4'], // ॄ -> ೄ
  ['\u0945', '\u0CC7'], // ॅ -> ೇ
  ['\u0946', '\u0CC6'], // ॆ -> ೆ
  ['\u0947', '\u0CC7'], // े -> ೇ (Sanskrit e is always long)
  ['\u0948', '\u0CC8'], // ै -> ೈ
  ['\u0949', '\u0CCB'], // ॉ -> ೋ
  ['\u094A', '\u0CCA'], // ॊ -> ೊ
  ['\u094B', '\u0CCB'], // ो -> ೋ (Sanskrit o is always long)
  ['\u094C', '\u0CCC'], // ौ -> ೌ
  ['\u094D', '\u0CCD'], // ् -> ್ (Virama / Halant)

  // Special symbol & digits
  ['\u0950', '\u0C93\u0C82'], // ॐ -> ಓಂ
  ['\u0966', '\u0CE6'], // ० -> ೦
  ['\u0967', '\u0CE7'], // १ -> ೧
  ['\u0968', '\u0CE8'], // २ -> ೨
  ['\u0969', '\u0CE9'], // ३ -> ೩
  ['\u096A', '\u0CEA'], // ४ -> ೪
  ['\u096B', '\u0CEB'], // ५ -> ೫
  ['\u096C', '\u0CEC'], // ६ -> ೬
  ['\u096D', '\u0CED'], // ७ -> ೭
  ['\u096E', '\u0CEE'], // ८ -> ೮
  ['\u096F', '\u0CEF'], // ९ -> ೯
]);

/**
 * Transliterates Sanskrit text written in Devanagari script into Kannada script.
 * Preserves spaces, punctuation (including danda), and non-Devanagari characters.
 */
export function devanagariToKannada(input) {
  if (typeof input !== 'string') return '';
  let result = '';
  for (const ch of input) {
    result += DEVANAGARI_TO_KANNADA_MAP.get(ch) ?? ch;
  }
  return result;
}

const SANSKRIT_COLLATOR = new Intl.Collator('sa', { sensitivity: 'base' });
const KANNADA_COLLATOR = new Intl.Collator('kn', { sensitivity: 'base' });
const ENGLISH_COLLATOR = new Intl.Collator('en', { sensitivity: 'base' });

/**
 * Extracts a clean display initial letter/grapheme for alphabetical section headers.
 * Strips leading non-letter characters and extracts the base initial character.
 */
export function getInitialGroupKey(text, mode = 'sanskrit') {
  const trimmed = (text ?? '').trim();
  if (!trimmed) return '#';
  const firstChar = Array.from(trimmed)[0];
  if (mode === 'meaning') {
    const upper = firstChar.toUpperCase();
    return /^[A-Z]$/.test(upper) ? upper : '#';
  }
  return firstChar;
}

/**
 * Sorts phrase items in the requested alphabetical mode without mutating the input array.
 */
export function sortPhrases(phrases, mode = 'sanskrit') {
  const list = [...phrases];
  if (mode === 'kannada') {
    return list.sort((a, b) =>
      KANNADA_COLLATOR.compare(a.word_kannada, b.word_kannada) ||
      SANSKRIT_COLLATOR.compare(a.word_devanagari, b.word_devanagari)
    );
  }
  if (mode === 'meaning') {
    return list.sort((a, b) =>
      ENGLISH_COLLATOR.compare(a.meaning_english, b.meaning_english) ||
      SANSKRIT_COLLATOR.compare(a.word_devanagari, b.word_devanagari)
    );
  }
  if (mode === 'recent') {
    return list.sort((a, b) => (b.id ?? 0) - (a.id ?? 0));
  }
  // Default: true Sanskrit Varnamala alphabetical order
  return list.sort((a, b) =>
    SANSKRIT_COLLATOR.compare(a.word_devanagari, b.word_devanagari) ||
    ENGLISH_COLLATOR.compare(a.meaning_english, b.meaning_english)
  );
}
