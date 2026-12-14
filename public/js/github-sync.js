import { validatePhraseFields, validateSentenceFields } from '../shared/phrase-schema.js';

/**
 * Helpers for running Samskrutham Adhyayanam on GitHub Pages:
 * - UTF-8 safe Base64 encoding/decoding for Devanagari & Kannada JSON
 * - Auto-detection of GitHub Pages owner/repo from location
 * - Per-visitor localStorage favorites merging
 * - GitHub Contents API read/write for independent phrases.json and sentences.json
 */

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
      sentencesPath: 'public/data/sentences.json',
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
    sentencesPath: 'public/data/sentences.json',
  };
}

function validateWithFavorite(payload, validator) {
  const cleaned = validator(payload);
  if (payload?.is_favorite !== undefined) {
    cleaned.is_favorite = Boolean(payload.is_favorite);
  }
  return cleaned;
}

export function validateClientPhrasePayload(payload) {
  return validateWithFavorite(payload, validatePhraseFields);
}

export function validateClientSentencePayload(payload) {
  return validateWithFavorite(payload, validateSentenceFields);
}

export function mergeFavoritesWithOverrides(items, overrides = {}) {
  return items.map((item) => {
    const key = String(item.id);
    const hasOverride = Object.prototype.hasOwnProperty.call(overrides, key);
    return {
      ...item,
      is_favorite: hasOverride ? Boolean(overrides[key]) : Boolean(item.is_favorite),
    };
  });
}

export function applyStaticItemMutation(items, action, validator, label = 'Item') {
  const list = Array.isArray(items) ? items.map((item) => ({ ...item })) : [];

  if (action.type === 'create') {
    const cleaned = validateWithFavorite(action.payload, validator);
    const nextId = list.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1;
    const created = {
      id: nextId,
      ...cleaned,
      is_favorite: Boolean(cleaned.is_favorite),
    };
    list.push(created);
    return { items: list, target: created };
  }

  if (action.type === 'update') {
    const idx = list.findIndex((item) => item.id === action.id);
    if (idx === -1) {
      throw new Error(`${label} not found in repository JSON.`);
    }
    const cleaned = validateWithFavorite(action.payload, validator);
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
    return { items: list, target: updated };
  }

  if (action.type === 'delete') {
    const exists = list.some((item) => item.id === action.id);
    if (!exists) {
      throw new Error(`${label} not found in repository JSON.`);
    }
    return {
      items: list.filter((item) => item.id !== action.id),
      target: null,
    };
  }

  throw new Error(`Unsupported mutation action: ${action.type}`);
}

export function applyStaticPhraseMutation(phrases, action) {
  const { items, target } = applyStaticItemMutation(phrases, action, validatePhraseFields, 'Phrase');
  return { phrases: items, target };
}

export function applyStaticSentenceMutation(sentences, action) {
  const { items, target } = applyStaticItemMutation(
    sentences,
    action,
    validateSentenceFields,
    'Sentence'
  );
  return { sentences: items, target };
}

function buildContentsUrl({ owner, repo, branch }, filePath, withRef = true) {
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

function mapGitHubError(status, apiMessage = '', filePath = 'public/data/phrases.json') {
  if (status === 401 || status === 403) {
    return 'GitHub authentication failed. Verify your token has "Contents: Read and write" access for this repository.';
  }
  if (status === 404) {
    return `Repository, branch, or ${filePath} was not found on GitHub. Check Owner, Repo, and Branch.`;
  }
  if (status === 409) {
    return 'Repository file changed concurrently on GitHub. Please try saving again.';
  }
  return apiMessage || `GitHub API request failed (${status}).`;
}

export async function fetchRepoJsonFromGitHub(
  config,
  filePath = config?.filePath || 'public/data/phrases.json',
  fetchImpl = fetch,
  { allowMissing = false } = {}
) {
  if (!config?.owner || !config?.repo || !config?.token) {
    throw new Error('GitHub Owner, Repository, and Token are required.');
  }

  const url = buildContentsUrl(config, filePath, true);
  const res = await fetchImpl(url, {
    headers: buildGitHubHeaders(config.token),
    cache: 'no-store',
  });

  if (allowMissing && res.status === 404) {
    return { items: [], sha: null };
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(mapGitHubError(res.status, data.message, filePath));
  }

  const rawJson = base64ToUtf8(data.content);
  const parsed = JSON.parse(rawJson);
  if (!Array.isArray(parsed)) {
    throw new Error(`${filePath} must contain a JSON array.`);
  }

  return { items: parsed, sha: data.sha };
}

export async function mutateRepoJsonOnGitHub(
  config,
  { filePath, action, validator, label = 'Item', commitMessage, allowMissing = false },
  fetchImpl = fetch
) {
  const maxAttempts = 2;
  let lastError = null;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const { items, sha } = await fetchRepoJsonFromGitHub(config, filePath, fetchImpl, {
      allowMissing,
    });
    const { items: nextItems, target } = applyStaticItemMutation(items, action, validator, label);
    const content = utf8ToBase64(`${JSON.stringify(nextItems, null, 2)}\n`);

    const putBody = {
      message: commitMessage,
      content,
      branch: config.branch || 'main',
    };
    if (sha) {
      putBody.sha = sha;
    }

    const putUrl = buildContentsUrl(config, filePath, false);
    const res = await fetchImpl(putUrl, {
      method: 'PUT',
      headers: {
        ...buildGitHubHeaders(config.token),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(putBody),
    });

    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      return { items: nextItems, target, commitUrl: data.commit?.html_url || '' };
    }

    lastError = new Error(mapGitHubError(res.status, data.message, filePath));
    if (res.status !== 409) {
      throw lastError;
    }
  }

  throw lastError || new Error(`Failed to update ${filePath} on GitHub.`);
}

export async function fetchRepoPhrasesFromGitHub(config, fetchImpl = fetch) {
  const filePath = config?.filePath || 'public/data/phrases.json';
  const { items, sha } = await fetchRepoJsonFromGitHub(config, filePath, fetchImpl);
  return { phrases: items, sha };
}

export async function mutateRepoPhrasesOnGitHub(
  config,
  action,
  commitMessage,
  fetchImpl = fetch
) {
  const filePath = config?.filePath || 'public/data/phrases.json';
  const { items, target, commitUrl } = await mutateRepoJsonOnGitHub(
    config,
    {
      filePath,
      action,
      validator: validatePhraseFields,
      label: 'Phrase',
      commitMessage,
    },
    fetchImpl
  );
  return { phrases: items, target, commitUrl };
}
