# संस्कृताध्ययनम् · Samskrutham Adhyayanam

A static Sanskrit study site with shuffled word flashcards, an alphabetical Devanagari/Kannada/English word index, categorized sentence revision, an integrated Amarahasa reading library, and in-browser Admin publishing to GitHub.

## Study Sections

- **Random Flashcards**: Cycles through all words in randomized order without immediate repeats, with Kannada transliteration toggle, favorites filter, example sentences, and keyboard shortcuts (`Space`, `Left`/`Right`, `F`).
- **Alphabetical Index**: Lists all vocabulary sorted in Sanskrit Varnamala (`अ-ह`), Kannada (`ಅ-ಹ`), or English (`A-Z`) order with quick-jump letter pills, live search, and favorites filtering.
- **Random Sentences**: Independent sentence revision defaulting to active recall (`Meaning -> Sanskrit`) with reverse reading toggle, category filtering, and deferred review queueing.
- **Reading Library**: Interactive edition of 5 series (29 texts, 239 chapters) from [Amarahasa](https://en.amarahasa.com/) (`CC0 1.0`), supporting 8 scripts (IAST, Devanagari, Kannada, Bengali, Gujarati, Oriya, Telugu, Malayalam), hover/click word/phrase/sentence glosses, and interactive sandhi splitting.
- **Admin Studio**: Add, edit, or delete word flashcards and categorized sentences, auto-transliterate Devanagari to Kannada, stage multiple edits as browser drafts, and publish everything in one atomic Git commit.

## GitHub Pages Publishing Setup

1. Ensure GitHub Pages is configured to deploy from GitHub Actions (`Settings -> Pages -> Source: GitHub Actions`). `.github/workflows/deploy.yml` publishes `./public` on every push to `main`.
2. Create a Fine-Grained Personal Access Token on GitHub scoped to this repository with **Contents: Read and write** permission.
3. Open **Admin Studio** on the live site, connect your token (saved only in your browser), stage changes, and click **Publish All Changes in 1 Commit**.

## Tests

```bash
npm test
```
