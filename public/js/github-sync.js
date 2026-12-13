/**
 * Helpers for running Samskrutham Adhyayanam on GitHub Pages:
 * - UTF-8 safe Base64 encoding/decoding for Devanagari & Kannada JSON
 * - Auto-detection of GitHub Pages owner/repo from location
 * - Per-visitor localStorage favorites merging
 * - GitHub Contents API read/write with SHA conflict retry
 */

const REQUIRED_FIELDS = [
  ['word_devanagari', 'Sanskrit word (Devanagari)'],
  ['meaning_english', 'Meaning of the word'],
  ['example_devanagari', 'Example sentence/usage (Devanagari)'],
  ['word_kannada', 'Kannada transliteration of the word'],
  ['meaning_kannada', 'Kannada meaning / transliteration'],
  ['example_kannada', 'Kannada transliteration of the example sentence'],
];

export function utf8ToBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToUtf8(base64) {
  const clean = String(base64 || '').replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

export function detectGitHubPagesRepo(hostname = '', pathname = '/') {
  const host = String(hostname || '').toLowerCase();
  const suffix = '.github.io';
  if (!host.endsWith(suffix)) {
    return {
      owner: '',
      repo: '',
      branch: 'main',
      filePath: 'public/data/phrases.json',
    };
  }

  const owner = host.slice(0, -suffix.length);
  const segments = String(pathname || '/').split('/').filter(Boolean);
  const repo = segments.length > 0 ? segments[0] : host;

  return {
    owner,
    repo,
    branch: 'main',
    filePath: 'public/data/phrases.json',
  };
}

export function validateClientPhrasePayload(payload) {
  const cleaned = {};
  const missing = [];

  for (const [key, label] of REQUIRED_FIELDS) {
    const raw = payload?.[key];
    const val = typeof raw === 'string' ? raw.trim() : '';
    if (!val) missing.push(label);
    cleaned[key] = val;
  }

  if (missing.length > 0) {
    throw new Error(`Missing required fields: ${missing.join(', ')}`);
  }

  if (payload?.is_favorite !== undefined) {
    cleaned.is_favorite = Boolean(payload.is_favorite);
  }

  return cleaned;
}

export function mergeFavoritesWithOverrides(phrases, overrides = {}) {
  return phrases.map((item) => {
    const key = String(item.id);
    const hasOverride = Object.prototype.hasOwnProperty.call(overrides, key);
    return {
      ...item,
      is_favorite: hasOverride ? Boolean(overrides[key]) : Boolean(item.is_favorite),
    };
  });
}

export function applyStaticPhraseMutation(phrases, action) {
  const list = Array.isArray(phrases) ? phrases.map((p) => ({ ...p })) : [];

  if (action.type === 'create') {
    const cleaned = validateClientPhrasePayload(action.payload);
    const nextId = list.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1;
    const created = {
      id: nextId,
      ...cleaned,
      is_favorite: Boolean(cleaned.is_favorite),
    };
    list.push(created);
    return { phrases: list, target: created };
  }

  if (action.type === 'update') {
    const idx = list.findIndex((p) => p.id === action.id);
    if (idx === -1) {
      throw new Error('Phrase not found in phrases.json.');
    }
    const cleaned = validateClientPhrasePayload(action.payload);
    const updated = {
      ...list[idx],
      ...cleaned,
      id: list[idx].id,
      is_favorite:
        action.payload.is_favorite === undefined
          ? Boolean(list[idx].is_favorite)
          : Boolean(action.payload.is_favorite),
    };
    list[idx] = updated;
    return { phrases: list, target: updated };
  }

  if (action.type === 'delete') {
    const exists = list.some((p) => p.id === action.id);
    if (!exists) {
      throw new Error('Phrase not found in phrases.json.');
    }
    return {
      phrases: list.filter((p) => p.id !== action.id),
      target: null,
    };
  }

  throw new Error(`Unsupported mutation action: ${action.type}`);
}

function buildContentsUrl({ owner, repo, filePath, branch }, withRef = true) {
  const cleanPath = String(filePath || 'public/data/phrases.json')
    .split('/')
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/');
  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${cleanPath}`;
  return withRef && branch ? `${base}?ref=${encodeURIComponent(branch)}` : base;
}

function buildGitHubHeaders(token) {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

function mapGitHubError(status, apiMessage = '') {
  if (status === 401 || status === 403) {
    return 'GitHub authentication failed. Verify your token has "Contents: Read and write" access for this repository.';
  }
  if (status === 404) {
    return 'Repository, branch, or public/data/phrases.json was not found on GitHub. Check Owner, Repo, and Branch.';
  }
  if (status === 409) {
    return 'Repository file changed concurrently on GitHub. Please try saving again.';
  }
  return apiMessage || `GitHub API request failed (${status}).`;
}

export async function fetchRepoPhrasesFromGitHub(config, fetchImpl = fetch) {
  if (!config?.owner || !config?.repo || !config?.token) {
    throw new Error('GitHub Owner, Repository, and Token are required.');
  }

  const url = buildContentsUrl(config, true);
  const res = await fetchImpl(url, {
    headers: buildGitHubHeaders(config.token),
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(mapGitHubError(res.status, data.message));
  }

  const rawJson = base64ToUtf8(data.content);
  const parsed = JSON.parse(rawJson);
  if (!Array.isArray(parsed)) {
    throw new Error('phrases.json must contain a JSON array.');
  }

  return { phrases: parsed, sha: data.sha };
}

export async function mutateRepoPhrasesOnGitHub(
  config,
  action,
  commitMessage,
  fetchImpl = fetch
) {
  const maxAttempts = 2;
  let lastError = null;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const { phrases, sha } = await fetchRepoPhrasesFromGitHub(config, fetchImpl);
    const { phrases: nextPhrases, target } = applyStaticPhraseMutation(phrases, action);
    const content = utf8ToBase64(`${JSON.stringify(nextPhrases, null, 2)}\n`);

    const putUrl = buildContentsUrl(config, false);
    const res = await fetchImpl(putUrl, {
      method: 'PUT',
      headers: {
        ...buildGitHubHeaders(config.token),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message: commitMessage,
        content,
        sha,
        branch: config.branch || 'main',
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      return { phrases: nextPhrases, target, commitUrl: data.commit?.html_url || '' };
    }

    lastError = new Error(mapGitHubError(res.status, data.message));
    if (res.status !== 409) {
      throw lastError;
    }
  }

  throw lastError || new Error('Failed to update phrases.json on GitHub.');
}
