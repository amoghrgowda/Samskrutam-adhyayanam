# संस्कृताध्ययनम् · Samskrutham Adhyayanam

A full-stack Sanskrit learning web application featuring random shuffled flashcards, favorite curation, an alphabetical index of every added phrase, Devanagari-to-Kannada transliteration, and an intuitive Admin Studio.

It runs seamlessly in **two modes**:
1. **100% GitHub Pages Mode** (Static frontend + `public/data/phrases.json` + GitHub Personal Access Token for Admin publishing + per-learner `localStorage` favorites).
2. **Local Node + SQLite Mode** (`npm start` using Node.js `node:http` and `node:sqlite`).

## Features

- **Random Flashcards (`Random Flashcards` tab)**
  - Displays every word in a Fisher-Yates shuffled cycle so every phrase is studied without immediate repeats.
  - Flip cards interactively (click or `Space`) to reveal English meaning, Kannada meaning, Devanagari example sentence, and Kannada script transliteration of the example sentence.
  - Toggle **Show Kannada on Front** for Devanagari-only reading practice.
  - **Mark as Favorite (`★`)** directly on either face of the card (or via `F`) and filter the study deck to **Favorites Only**.
- **Alphabetical Index (`Alphabetical Index` tab)**
  - View every word added to the website grouped alphabetically in **Sanskrit Varnamala (`अ–ह`)**, **Kannada (`ಅ–ಹ`)**, or **English Meaning (`A–Z`)** order.
  - Includes quick-jump letter pills, live search across Devanagari/Kannada/English, a Favorites filter, inline favorite toggling, and one-click **Study Flashcard**.
- **Random Sentences (`Random Sentences` tab — Independent)**
  - Completely independent from Word Flashcards (`public/data/sentences.json` / `sentences` SQLite table).
  - Active-recall sentence revision defaulting to **Meaning → Sanskrit** (*"How do you say this in Sanskrit?"*) alongside a **Sanskrit → Meaning** reading mode toggle.
  - Filter by **Category / Group** (for example, keeping `अहं गच्छामि`, `त्वं गच्छसि`, `सः गच्छति` together in one category) or **★ Favorites**, with **↻ Practice Again Soon** re-queueing and keyboard shortcuts.
- **Admin Studio (`Admin Studio` tab)**
  - Separate sub-tabs for **Word Flashcards** (7 fields) and **Random Sentences** (Category + Sanskrit sentence + Meaning + Kannada transliteration, with auto-suggestions, 1-click category chips, and *Keep category after saving*).
  - In GitHub Pages mode, edits, additions, and deletions stage locally as immediately studyable **Drafts** (`localStorage`) so you can add multiple words and sentences and publish everything together in **1 Git commit**.

## Deploying on GitHub Pages (Free & Serverless)

1. Push this repository to GitHub with `main` as your default branch.
2. In your GitHub repository, go to **Settings → Pages**.
3. Under **Build and deployment → Source**, select **GitHub Actions**.
4. The workflow in `.github/workflows/deploy.yml` will automatically deploy `./public` to your GitHub Pages URL (`https://<your-username>.github.io/<repo-name>/`).
5. **Enabling Admin Publishing (one-time setup for the admin):**
   - Go to GitHub **Settings → Developer settings → Personal access tokens → Fine-grained tokens**.
   - Click **Generate new token**, set **Repository access** to **Only select repositories** (choose this repo), and under **Repository permissions** set **Contents** to **Read and write**.
   - Open your live GitHub Pages site → **Admin Studio** → paste the token (Owner and Repository auto-detect on `*.github.io`) and click **Connect & Sync**.
   - Your token stays strictly inside your own browser (`localStorage`). Whenever you add, edit, or delete words or sentences, changes stage locally as drafts (stored in your browser and immediately studyable) without creating extra commits. Once ready, click **Publish All Changes in 1 Commit** to commit all staged word (`public/data/phrases.json`) and sentence (`public/data/sentences.json`) changes together in one atomic commit, triggering a single GitHub Pages rebuild (~30–60 seconds).

## Running Locally (Optional)

Requires **Node.js >= 22.0.0** (verified on v24.15.0).

```bash
npm start
```

Then open [http://127.0.0.1:3000](http://127.0.0.1:3000) in your browser.
To preview GitHub Pages static mode locally, open `http://127.0.0.1:3000/?mode=static`.

To run the automated tests:

```bash
npm test
```
