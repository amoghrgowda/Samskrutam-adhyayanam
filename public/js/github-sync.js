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

function buildContentsUrl({ owner, repo, branch }, filePath, refOverride = null) {
  const cleanPath = String(filePath || 'public/data/phrases.json')
    .split('/')
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/');
  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${cleanPath}`;
  const ref = refOverride === false ? '' : refOverride || branch;
  return ref ? `${base}?ref=${encodeURIComponent(ref)}` : base;
}

function buildGitApiUrl({ owner, repo }, endpointPath) {
  return `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/${endpointPath}`;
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
  if (status === 409 || status === 422) {
    return 'Repository changed concurrently on GitHub. Please try publishing again.';
  }
  return apiMessage || `GitHub API request failed (${status}).`;
}

async function githubJsonRequest(url, options, fetchImpl, errorFilePath) {
  const res = await fetchImpl(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(mapGitHubError(res.status, data.message, errorFilePath));
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function fetchRepoJsonFromGitHub(
  config,
  filePath = config?.filePath || 'public/data/phrases.json',
  fetchImpl = fetch,
  { allowMissing = false, ref = null } = {}
) {
  if (!config?.owner || !config?.repo || !config?.token) {
    throw new Error('GitHub Owner, Repository, and Token are required.');
  }

  const url = buildContentsUrl(config, filePath, ref);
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

export function getNextDraftTempId(pendingOps, items = []) {
  let minId = 0;
  for (const op of pendingOps) {
    if (typeof op.tempId === 'number' && op.tempId < minId) minId = op.tempId;
  }
  for (const item of items) {
    if (typeof item.id === 'number' && item.id < minId) minId = item.id;
  }
  return minId - 1;
}

/**
 * Adds a mutation to the browser draft queue, coalescing edits and deletes on drafts
 * and repeated updates to existing items so the final Git commit stays minimal.
 */
export function enqueueDraftOp(pendingOps, nextOp) {
  const ops = pendingOps.map((op) => ({ ...op }));
  const { target, type, id, payload, label } = nextOp;

  if (type === 'create') {
    ops.push({
      target,
      type: 'create',
      tempId: id,
      payload,
      label: label || '',
    });
    return ops;
  }

  if (id < 0) {
    const draftIdx = ops.findIndex(
      (op) => op.target === target && op.type === 'create' && op.tempId === id
    );
    if (draftIdx !== -1) {
      if (type === 'update') {
        ops[draftIdx] = { ...ops[draftIdx], payload, label: label || ops[draftIdx].label };
      } else if (type === 'delete') {
        ops.splice(draftIdx, 1);
      }
      return ops;
    }
  }

  if (type === 'update') {
    const existingIdx = ops.findIndex(
      (op) => op.target === target && op.type === 'update' && op.id === id
    );
    if (existingIdx !== -1) {
      ops[existingIdx] = { ...ops[existingIdx], payload, label: label || ops[existingIdx].label };
      return ops;
    }
    ops.push({ target, type: 'update', id, payload, label: label || '' });
    return ops;
  }

  if (type === 'delete') {
    const filtered = ops.filter(
      (op) => !(op.target === target && op.type === 'update' && op.id === id)
    );
    filtered.push({ target, type: 'delete', id, label: label || '' });
    return filtered;
  }

  throw new Error(`Unsupported draft operation: ${type}`);
}

export function applyPendingDraftsLocally(baseItems, pendingOps, target, validator) {
  let current = baseItems.map((item) => ({ ...item }));
  const relevantOps = pendingOps.filter((op) => op.target === target);

  for (const op of relevantOps) {
    if (op.type === 'create') {
      const cleaned = validateWithFavorite(op.payload, validator);
      current.push({
        id: op.tempId,
        ...cleaned,
        is_favorite: Boolean(cleaned.is_favorite),
        isDraft: true,
      });
    } else if (op.type === 'update') {
      const idx = current.findIndex((item) => item.id === op.id);
      if (idx !== -1) {
        const cleaned = validateWithFavorite(op.payload, validator);
        current[idx] = {
          ...current[idx],
          ...cleaned,
          id: current[idx].id,
          is_favorite:
            op.payload?.is_favorite === undefined
              ? Boolean(current[idx].is_favorite)
              : Boolean(op.payload.is_favorite),
          isDraft: true,
        };
      }
    } else if (op.type === 'delete') {
      current = current.filter((item) => item.id !== op.id);
    }
  }

  return current;
}

export function applyDraftOpsToList(baseItems, opsForTarget, validator, label = 'Item') {
  let current = baseItems.map((item) => ({ ...item }));
  const idMap = new Map();

  for (const op of opsForTarget) {
    if (op.type === 'create') {
      const result = applyStaticItemMutation(
        current,
        { type: 'create', payload: op.payload },
        validator,
        label
      );
      current = result.items;
      if (op.tempId !== undefined) {
        idMap.set(op.tempId, result.target.id);
      }
    } else if (op.type === 'update') {
      if (current.some((item) => item.id === op.id)) {
        const result = applyStaticItemMutation(
          current,
          { type: 'update', id: op.id, payload: op.payload },
          validator,
          label
        );
        current = result.items;
      }
    } else if (op.type === 'delete') {
      current = current.filter((item) => item.id !== op.id);
    }
  }

  return { items: current, idMap };
}

export function buildBatchCommitMessage(pendingOps) {
  if (!Array.isArray(pendingOps) || pendingOps.length === 0) {
    return 'Update Sanskrit study data';
  }

  if (pendingOps.length === 1) {
    const [op] = pendingOps;
    const noun = op.target === 'sentence' ? 'sentence' : 'word';
    const verb = op.type === 'create' ? 'Add' : op.type === 'update' ? 'Update' : 'Delete';
    return op.label ? `${verb} ${noun}: ${op.label}` : `${verb} ${noun}`;
  }

  const created = pendingOps.filter((o) => o.type === 'create').length;
  const updated = pendingOps.filter((o) => o.type === 'update').length;
  const deleted = pendingOps.filter((o) => o.type === 'delete').length;

  const parts = [];
  if (created > 0) parts.push(`${created} added`);
  if (updated > 0) parts.push(`${updated} updated`);
  if (deleted > 0) parts.push(`${deleted} deleted`);

  return `Batch update: ${parts.join(', ')}`;
}

/**
 * Publishes all pending word & sentence changes in ONE single atomic Git commit
 * using the GitHub Git Data API (works cleanly with Fine-Grained Contents Read/Write tokens).
 */
export async function publishBatchToGitHub(
  config,
  pendingOps,
  customMessage = '',
  fetchImpl = fetch
) {
  if (!config?.owner || !config?.repo || !config?.token) {
    throw new Error('GitHub Owner, Repository, and Token are required.');
  }
  if (!Array.isArray(pendingOps) || pendingOps.length === 0) {
    throw new Error('No unpublished changes to publish.');
  }

  const branch = config.branch || 'main';
  const phrasesPath = config.filePath || 'public/data/phrases.json';
  const sentencesPath = config.sentencesPath || 'public/data/sentences.json';
  const wordOps = pendingOps.filter((op) => op.target === 'word');
  const sentenceOps = pendingOps.filter((op) => op.target === 'sentence');
  const message = customMessage.trim() || buildBatchCommitMessage(pendingOps);
  const headers = buildGitHubHeaders(config.token);

  const maxAttempts = 2;
  let lastError = null;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const refData = await githubJsonRequest(
        buildGitApiUrl(config, `ref/heads/${encodeURIComponent(branch)}`),
        { headers, cache: 'no-store' },
        fetchImpl,
        phrasesPath
      );
      const headSha = refData.object?.sha;
      if (!headSha) throw new Error(`Could not resolve branch HEAD for ${branch}.`);

      const commitData = await githubJsonRequest(
        buildGitApiUrl(config, `commits/${encodeURIComponent(headSha)}`),
        { headers, cache: 'no-store' },
        fetchImpl,
        phrasesPath
      );
      const baseTreeSha = commitData.tree?.sha;
      if (!baseTreeSha) throw new Error('Could not resolve base tree SHA.');

      const treeEntries = [];
      let phrasesResult = null;
      let sentencesResult = null;

      if (wordOps.length > 0) {
        const { items: remotePhrases } = await fetchRepoJsonFromGitHub(
          config,
          phrasesPath,
          fetchImpl,
          { ref: headSha }
        );
        phrasesResult = applyDraftOpsToList(remotePhrases, wordOps, validatePhraseFields, 'Phrase');
        const blobData = await githubJsonRequest(
          buildGitApiUrl(config, 'blobs'),
          {
            method: 'POST',
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              content: `${JSON.stringify(phrasesResult.items, null, 2)}\n`,
              encoding: 'utf-8',
            }),
          },
          fetchImpl,
          phrasesPath
        );
        treeEntries.push({ path: phrasesPath, mode: '100644', type: 'blob', sha: blobData.sha });
      }

      if (sentenceOps.length > 0) {
        const { items: remoteSentences } = await fetchRepoJsonFromGitHub(
          config,
          sentencesPath,
          fetchImpl,
          { allowMissing: true, ref: headSha }
        );
        sentencesResult = applyDraftOpsToList(
          remoteSentences,
          sentenceOps,
          validateSentenceFields,
          'Sentence'
        );
        const blobData = await githubJsonRequest(
          buildGitApiUrl(config, 'blobs'),
          {
            method: 'POST',
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              content: `${JSON.stringify(sentencesResult.items, null, 2)}\n`,
              encoding: 'utf-8',
            }),
          },
          fetchImpl,
          sentencesPath
        );
        treeEntries.push({ path: sentencesPath, mode: '100644', type: 'blob', sha: blobData.sha });
      }

      const treeData = await githubJsonRequest(
        buildGitApiUrl(config, 'trees'),
        {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ base_tree: baseTreeSha, tree: treeEntries }),
        },
        fetchImpl,
        phrasesPath
      );

      const newCommit = await githubJsonRequest(
        buildGitApiUrl(config, 'commits'),
        {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message,
            tree: treeData.sha,
            parents: [headSha],
          }),
        },
        fetchImpl,
        phrasesPath
      );

      await githubJsonRequest(
        buildGitApiUrl(config, `refs/heads/${encodeURIComponent(branch)}`),
        {
          method: 'PATCH',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ sha: newCommit.sha, force: false }),
        },
        fetchImpl,
        phrasesPath
      );

      return {
        phrasesResult,
        sentencesResult,
        commitSha: newCommit.sha,
        commitUrl: newCommit.html_url || '',
        message,
      };
    } catch (error) {
      lastError = error;
      if (error.status !== 409 && error.status !== 422) {
        throw error;
      }
    }
  }

  throw lastError || new Error('Failed to publish batch commit to GitHub.');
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
