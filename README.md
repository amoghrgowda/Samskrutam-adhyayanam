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
- **Random Sentences (`Random Sentences` tab)**
  - Dedicated active-recall sentence revision tab defaulting to **Meaning → Sanskrit** (*"How do you say this in Sanskrit?"*) alongside a **Sanskrit → Meaning** reading mode toggle.
  - Includes an optional **Show Word Hint** button, **↻ Practice Again Soon** re-queueing for tricky sentences, **★ Favorites** filtering, and keyboard shortcuts.
- **Admin Studio (`Admin Studio` tab)**
  - Intuitive authoring form for all 7 required fields:
    1. Sanskrit Word / Phrase (Devanagari)
    2. Meaning of the Word
    3. Example Sentence / Usage (Devanagari)
    4. Meaning of Example Sentence / Usage
    5. Kannada Transliteration of Word
    6. Kannada Meaning / Transliteration of Meaning
    7. Kannada Transliteration of Example Sentence / Usage
  - Includes optional live **Auto-transliterate Devanagari → Kannada** assistance, a real-time **Live Flashcard Preview**, and inline **Edit / Favorite / Delete** management.

## Deploying on GitHub Pages (Free & Serverless)

1. Push this repository to GitHub with `main` as your default branch.
2. In your GitHub repository, go to **Settings → Pages**.
3. Under **Build and deployment → Source**, select **GitHub Actions**.
4. The workflow in `.github/workflows/deploy.yml` will automatically deploy `./public` to your GitHub Pages URL (`https://<your-username>.github.io/<repo-name>/`).
5. **Enabling Admin Publishing (one-time setup for the admin):**
   - Go to GitHub **Settings → Developer settings → Personal access tokens → Fine-grained tokens**.
   - Click **Generate new token**, set **Repository access** to **Only select repositories** (choose this repo), and under **Repository permissions** set **Contents** to **Read and write**.
   - Open your live GitHub Pages site → **Admin Studio** → paste the token (Owner and Repository auto-detect on `*.github.io`) and click **Connect & Sync**.
   - Your token stays strictly inside your own browser (`localStorage`). Every time you add, edit, or delete a phrase, Admin Studio commits directly to `public/data/phrases.json` and GitHub Pages republishes it globally in ~30–60 seconds.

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
