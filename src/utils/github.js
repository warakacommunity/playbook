import { slugify } from './markdown';

const OWNER = 'warakacommunity';
const REPO = 'playbook';
const BASE_BRANCH = 'main';
const API = 'https://api.github.com';
const RAW = `https://raw.githubusercontent.com/${OWNER}/${REPO}/${BASE_BRANCH}`;

/** Unicode-safe base64: percent-encodes then collapses to byte chars before btoa. */
function encodeBase64(str) {
  return btoa(
    encodeURIComponent(str).replace(/%([0-9A-F]{2})/g, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16))
    )
  );
}

/**
 * Authenticated GitHub API fetch. Throws on non-2xx responses and attaches
 * `.status` to the error so callers can branch on 403/404 without re-parsing.
 */
async function ghFetch(path, token, opts = {}) {
  const res = await fetch(`${API}${path}`, {
    ...opts,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
      ...opts.headers,
    },
  });
  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`GitHub ${res.status}: ${text}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

/**
 * A message a contributor can act on, for an error thrown by the GitHub calls in this file.
 * Errors without an HTTP status (fork instructions, "nothing to submit") keep their own text.
 */
export function describeGitHubError(e) {
  const msg = String(e?.message || e || '');
  const status = e?.status;
  if (/Failed to fetch|NetworkError|Load failed|network/i.test(msg) && !status) {
    return 'GitHub could not be reached. Check your internet connection and try again. Nothing was sent.';
  }
  if (!status) return msg;
  const detail = (() => {
    try { return JSON.parse(msg.replace(/^GitHub \d+:\s*/, '')).message || ''; } catch { return ''; }
  })();
  if (status === 401) return 'Your GitHub sign-in has expired. Sign out, sign in again, then try again. Your changes are still here.';
  if ((status === 403 || status === 429) && /rate limit/i.test(msg)) {
    return 'GitHub is limiting requests right now. Wait a few minutes and try again. Your changes are still here.';
  }
  if (status === 403) return `GitHub refused this request${detail ? ` ("${detail}")` : ''}. Check that you signed in with an account allowed to propose changes, then try again.`;
  if (status === 404) return `GitHub could not find what was asked for${detail ? ` ("${detail}")` : ''}. Reload the page and try again.`;
  if (status === 409 || status === 422) return `GitHub did not accept the change${detail ? ` ("${detail}")` : ''}. Nothing was merged; your changes are still here. Try again in a minute.`;
  if (status >= 500) return 'GitHub is having problems right now. Try again in a few minutes. Your changes are still here.';
  return `GitHub answered with an error (${status}${detail ? `: ${detail}` : ''}). Please try again.`;
}

/**
 * GitHub Device Flow — no client_secret required; the proxy only adds CORS headers.
 * Returns { device_code, user_code, verification_uri, expires_in, interval }.
 * Show `user_code` in the UI, then call `pollDeviceFlow` to await authorisation.
 */
export async function startDeviceFlow(clientId, proxyUrl) {
  const resp = await fetch(`${proxyUrl}/device-code`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: clientId, scope: 'public_repo' }),
  });
  if (!resp.ok) throw new Error(`Device flow init failed: ${resp.status}`);
  return resp.json();
  // → { device_code, user_code, verification_uri, expires_in, interval }
}

/**
 * Polls the proxy until the user approves (returns token), cancels, or the
 * code expires. `signal` is an AbortSignal — resolves with access_token string.
 * Handles GitHub's `slow_down` error by adding 5 s to every subsequent poll.
 */
export async function pollDeviceFlow(clientId, deviceCode, proxyUrl, intervalSecs, signal) {
  let wait = intervalSecs;
  while (true) {
    await new Promise(r => setTimeout(r, wait * 1000));
    if (signal?.aborted) throw new Error('cancelled');

    const resp = await fetch(`${proxyUrl}/device-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: clientId,
        device_code: deviceCode,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      }),
    });
    const data = await resp.json();
    if (data.access_token) return data.access_token;
    if (data.error === 'authorization_pending') continue;
    if (data.error === 'slow_down') { wait += 5; continue; }
    if (data.error === 'expired_token') throw new Error('Code expired. Please try again.');
    if (data.error === 'access_denied') throw new Error('Access denied on GitHub.');
    throw new Error(data.error_description || data.error || 'Device flow failed.');
  }
}

export async function loginWithGitHub(clientId, proxyUrl, callbackUrl) {
  const authUrl =
    `https://github.com/login/oauth/authorize` +
    `?client_id=${encodeURIComponent(clientId)}` +
    `&scope=public_repo` +
    `&redirect_uri=${encodeURIComponent(callbackUrl)}`;

  const popup = window.open(authUrl, 'github-oauth', 'width=620,height=720,left=200,top=100');
  if (!popup) throw new Error('Popup was blocked. Please allow popups for this site.');

  // Wait for the callback page to post the code back
  const code = await new Promise((resolve, reject) => {
    function onMessage(e) {
      if (e.origin !== window.location.origin) return;
      if (e.data?.type !== 'github-oauth-callback') return;
      window.removeEventListener('message', onMessage);
      clearInterval(closedCheck);
      if (e.data.error) reject(new Error(e.data.errorDesc || e.data.error));
      else resolve(e.data.code);
    }
    window.addEventListener('message', onMessage);

    // Detect if user closed the popup without completing
    const closedCheck = setInterval(() => {
      if (popup.closed) {
        clearInterval(closedCheck);
        window.removeEventListener('message', onMessage);
        reject(new Error('cancelled'));
      }
    }, 500);
  });

  // Exchange code for token via the proxy (client_secret stays on the proxy)
  const resp = await fetch(proxyUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });

  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error(err.error_description || err.error || `Exchange failed: ${resp.status}`);
  }

  const { access_token } = await resp.json();
  if (!access_token) throw new Error('No access token returned from proxy.');
  return access_token;
}

export async function verifyGitHubToken(token) {
  const user = await ghFetch('/user', token);
  return { username: user.login, avatarUrl: user.avatar_url, name: user.name || user.login };
}

export async function fetchRawFile(filePath, opts) {
  const res = await fetch(`${RAW}/${filePath}`, opts);
  if (!res.ok) throw new Error(`Cannot fetch ${filePath}: ${res.status}`);
  return res.text();
}

/** Public raw URL for a repo path on the base branch — used to preview committed images. */
export function rawUrl(filePath) {
  return `${RAW}/${filePath}`;
}

async function ghFetchPublic(path, opts = {}) {
  const res = await fetch(`${API}${path}`, {
    ...opts,
    headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
  });
  if (!res.ok) {
    const err = new Error(`GitHub ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

function titleCase(slug) {
  return slug.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

function buildDocsTree(files, cats, basePath = 'docs', pagePositions = {}) {
  const prefix = basePath + '/';
  const directFiles = files.filter(f => {
    const rel = f.path.slice(prefix.length);
    return f.path.startsWith(prefix) && rel && !rel.includes('/');
  });
  const subdirs = [...new Set(
    files
      .filter(f => f.path.startsWith(prefix) && f.path.slice(prefix.length).includes('/'))
      .map(f => f.path.slice(prefix.length).split('/')[0])
      .filter(Boolean),
  )];

  const nodes = [];

  for (const f of directFiles) {
    if (!f.path.endsWith('.md')) continue;
    const slug = f.path.replace(/^.*\//, '').replace('.md', '');
    if (slug === 'index') continue;
    const position = pagePositions[f.path] != null ? pagePositions[f.path] : Infinity;
    nodes.push({ type: 'page', slug, path: f.path, label: titleCase(slug), sha: f.sha, position, children: [] });
  }

  for (const dir of subdirs) {
    const catPath = `${basePath}/${dir}/_category_.json`;
    const cat = cats[catPath];
    if (!cat) continue;
    const children = buildDocsTree(files, cats, `${basePath}/${dir}`, pagePositions);
    nodes.push({
      type: 'section',
      slug: dir,
      path: `${basePath}/${dir}`,
      label: cat.label || titleCase(dir),
      position: cat.position != null ? cat.position : Infinity,
      categoryData: cat,
      children,
    });
  }

  nodes.sort((a, b) => {
    const pa = isFinite(a.position) ? a.position : Infinity;
    const pb = isFinite(b.position) ? b.position : Infinity;
    if (pa !== pb) return pa - pb;
    return a.slug.localeCompare(b.slug);
  });

  return nodes;
}

/**
 * Derives the docs tree that the user would see after their pending edits land.
 * Overlays `changes` (add/rename/delete ops) on top of the live git file list
 * before building the tree, so the UI reflects unsaved work without a round-trip.
 */
export function computeDocsTree(gitFiles, catData, changes) {
  let files = [...gitFiles];
  const cats = { ...catData };
  const pagePositions = {}; // Extract sidebar_position from page files

  for (const [path, change] of Object.entries(changes)) {
    if (change.op === 'delete') {
      files = files.filter(f => f.path !== path);
      if (path.endsWith('_category_.json')) delete cats[path];
    } else {
      if (!files.find(f => f.path === path)) files.push({ path, sha: null });
      if (path.endsWith('_category_.json')) {
        try { cats[path] = JSON.parse(change.content); } catch {}
      } else if (path.endsWith('.md')) {
        // Extract sidebar_position from page frontmatter
        const match = change.content.match(/^---\n([\s\S]*?)\n---/);
        if (match) {
          const frontmatter = match[1];
          const posMatch = frontmatter.match(/sidebar_position:\s*(\d+)/);
          if (posMatch) {
            pagePositions[path] = parseInt(posMatch[1], 10);
          }
        }
      }
    }
  }

  return buildDocsTree(files, cats, 'docs', pagePositions);
}

export async function fetchDocsTree(token) {
  const fetcher = token ? (p) => ghFetch(p, token) : ghFetchPublic;

  const ref = await fetcher(`/repos/${OWNER}/${REPO}/git/ref/heads/${BASE_BRANCH}`);
  const commit = await fetcher(`/repos/${OWNER}/${REPO}/git/commits/${ref.object.sha}`);
  const treeData = await fetcher(`/repos/${OWNER}/${REPO}/git/trees/${commit.tree.sha}?recursive=1`);

  const files = treeData.tree.filter(f => f.path.startsWith('docs/') && f.type === 'blob');
  const catPaths = files.filter(f => f.path.endsWith('_category_.json'));

  const cats = {};
  await Promise.all(
    catPaths.map(async f => {
      try {
        const text = await fetch(`${RAW}/${f.path}`).then(r => r.text());
        cats[f.path] = JSON.parse(text);
      } catch {}
    }),
  );

  return { files, cats };
}

/* ── Latest file versions (GitHub API, never the raw CDN) ───────────────────── */

/** Decodes the API's base64 (with line breaks) into a UTF-8 string. */
export function decodeBase64Utf8(b64) {
  const bin = atob(String(b64 || '').replace(/\s+/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

const encodePath = p => String(p).split('/').map(encodeURIComponent).join('/');
// The API answers with Cache-Control: max-age=60; a stale answer here is exactly the bug we avoid.
const NO_STORE = { cache: 'no-store' };

/** Text of a blob by its sha (immutable, so it can never be stale). */
export async function fetchBlobText(sha, token) {
  const path = `/repos/${OWNER}/${REPO}/git/blobs/${sha}`;
  const blob = token ? await ghFetch(path, token) : await ghFetchPublic(path);
  return decodeBase64Utf8(blob.content);
}

/**
 * The current version of one file on `main`, read through the contents API:
 * `{ text, sha }`. Throws an error with `.status = 404` when the file does not exist.
 * Without a token the public API is used (60 requests an hour).
 */
export async function fetchFileWithSha(filePath, token) {
  const path = `/repos/${OWNER}/${REPO}/contents/${encodePath(filePath)}?ref=${BASE_BRANCH}`;
  const data = token ? await ghFetch(path, token, NO_STORE) : await ghFetchPublic(path, NO_STORE);
  if (Array.isArray(data) || data.type !== 'file') {
    const err = new Error(`${filePath} is not a file`);
    err.status = 404;
    throw err;
  }
  // Files over 1 MB come without inline content: read the blob instead.
  const text = data.encoding === 'base64' && (data.content || !data.size)
    ? decodeBase64Utf8(data.content)
    : await fetchBlobText(data.sha, token);
  return { text, sha: data.sha };
}

async function treeAt(repo, commitSha, token) {
  const commit = await ghFetch(`/repos/${repo}/git/commits/${commitSha}`, token);
  const data = await ghFetch(`/repos/${repo}/git/trees/${commit.tree.sha}?recursive=1`, token);
  const shas = new Map();
  for (const f of data.tree || []) if (f.type !== 'tree') shas.set(f.path, f.sha);
  return { commitSha, treeSha: commit.tree.sha, shas };
}

/**
 * Snapshot of `main` right now: `{ headSha, shas: Map(path -> blob sha), paths: string[] }`.
 * Used by the review step to detect pages that changed since they were opened, and as the
 * list of existing files for the link and sidebar checks.
 */
export async function fetchHeadSnapshot(token) {
  const ref = await ghFetch(`/repos/${OWNER}/${REPO}/git/ref/heads/${BASE_BRANCH}`, token, NO_STORE);
  const t = await treeAt(`${OWNER}/${REPO}`, ref.object.sha, token);
  return { headSha: t.commitSha, shas: t.shas, paths: [...t.shas.keys()] };
}

/* ── Pull requests ────────────────────────────────────────────────────────── */

/** Thrown when the contributor has neither write access nor a fork yet. */
function forkRequiredError(userLogin) {
  return new Error(
    `You don't have write access to the main repository.\n\n` +
    `To contribute publicly, please:\n\n` +
    `1️⃣  Fork the repository:\n` +
    `   https://github.com/${OWNER}/${REPO}/fork\n\n` +
    `2️⃣  Wait 10-15 seconds for the fork to be created\n\n` +
    `3️⃣  Return to this window and submit your PR again\n\n` +
    `Your fork will be available at:\n` +
    `https://github.com/${userLogin}/${REPO}`
  );
}

/** Thrown when GitHub refuses a branch from the newest commit and the fork is too old to use safely. */
function forkBehindError(userLogin, paths) {
  const err = new Error(
    `Your copy (fork) of the playbook on GitHub is out of date, so the pull request could not be created safely.\n\n` +
    `These pages changed on the playbook since your fork was last updated: ${paths.join(', ')}.\n\n` +
    `To fix it:\n` +
    `1. Open https://github.com/${userLogin}/${REPO}\n` +
    `2. Click "Sync fork", then "Update branch"\n` +
    `3. Come back here and press Retry.\n\n` +
    `Nothing was sent, and your changes are still here.`
  );
  err.code = 'fork-behind';
  return err;
}

/**
 * Thrown when a file changed on `main` after the contributor reviewed it (the commit would
 * otherwise overwrite newer text). `files` = [{ path, reason: 'changed'|'exists'|'missing' }].
 */
export class StaleFilesError extends Error {
  constructor(files) {
    super(
      `Some pages changed on GitHub while you were submitting: ${files.map(f => f.path).join(', ')}. ` +
      'Nothing was sent. Please look at the updated review and submit again.'
    );
    this.name = 'StaleFilesError';
    this.code = 'stale';
    this.files = files;
  }
}

/**
 * Hard guard against overwriting newer upstream text. A change may carry `expectSha`:
 *  - a blob sha: the file must still have exactly that sha on main,
 *  - null: the file must not exist yet (a new page),
 *  - undefined: not checked (images, older callers).
 */
function assertFresh(changes, shas) {
  const stale = [];
  for (const c of changes) {
    if (c.expectSha === undefined) continue;
    const actual = shas.get(c.path) ?? null;
    if (actual === c.expectSha) continue;
    stale.push({ path: c.path, reason: c.expectSha === null ? 'exists' : actual === null ? 'missing' : 'changed' });
  }
  if (stale.length) throw new StaleFilesError(stale);
}

/**
 * Commits every change as ONE commit on a NEW branch of `repo` ("owner/name"),
 * on top of `base` (a tree snapshot from treeAt). Nothing is visible on GitHub until
 * the final ref call, so a failure part-way leaves no half-finished branch behind.
 */
async function commitToNewBranch({ token, repo, branch, base, changes, message }) {
  // Deleting a path that is not in the base tree is an API error, so drop those.
  // Binary images (encoding: 'base64') can't ride along as inline tree `content`
  // (the trees API treats it as UTF-8 text) — upload them as blobs and reference the sha.
  const entries = await Promise.all(
    changes
      .filter(c => c.op !== 'delete' || base.shas.has(c.path))
      .map(async c => {
        const entry = { path: c.path, mode: '100644', type: 'blob' };
        if (c.op === 'delete') return { ...entry, sha: null };
        if (c.encoding !== 'base64') return { ...entry, content: c.content };
        const blob = await ghFetch(`/repos/${repo}/git/blobs`, token, {
          method: 'POST',
          body: JSON.stringify({ content: c.content, encoding: 'base64' }),
        });
        return { ...entry, sha: blob.sha };
      }),
  );
  if (entries.length === 0) throw new Error('There is nothing to submit: the deleted pages are not in the playbook.');

  const tree = await ghFetch(`/repos/${repo}/git/trees`, token, {
    method: 'POST',
    body: JSON.stringify({ base_tree: base.treeSha, tree: entries }),
  });
  const commit = await ghFetch(`/repos/${repo}/git/commits`, token, {
    method: 'POST',
    body: JSON.stringify({ message, tree: tree.sha, parents: [base.commitSha] }),
  });
  await ghFetch(`/repos/${repo}/git/refs`, token, {
    method: 'POST',
    body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: commit.sha }),
  });
}

/**
 * Submits all `changes` as exactly one pull request: one new branch, one commit.
 * Contributors without write access get the branch on their fork; the fork's own
 * `main` is never written to, so a later submission is a clean, separate PR.
 *
 * Every change is `{ path, op: 'upsert'|'delete', content?, encoding?, expectSha? }` and
 * carries the FINAL text (already merged with the latest main by the review step).
 * The commit always sits on top of the current upstream `main` HEAD, and `expectSha` is
 * verified against that exact tree first (StaleFilesError), so nothing newer is overwritten.
 *
 * Forks: GitHub may refuse a fork branch that points at the newest upstream commit (for
 * example when upstream changed workflow files and the token has no `workflow` scope).
 * Only then the branch starts from the fork's merge-base, and only when every submitted
 * path is identical in that old commit and in HEAD; otherwise the contributor is asked to
 * sync the fork, because an old base would show (or revert) other people's newer edits.
 */
export async function createStructurePR({ token, changes, prTitle, prBody }) {
  const { login } = await ghFetch('/user', token);

  let hasWriteAccess = false;
  try {
    const repo = await ghFetch(`/repos/${OWNER}/${REPO}`, token);
    hasWriteAccess = repo.permissions?.push === true;
  } catch { /* treat as no write access */ }

  let repo = `${OWNER}/${REPO}`;
  let forkDefaultBranch = BASE_BRANCH;
  if (!hasWriteAccess) {
    let fork = null;
    try {
      fork = await ghFetch(`/repos/${login}/${REPO}`, token);
    } catch (e) {
      if (e.status !== 404) throw e;
    }
    if (!fork?.fork) throw forkRequiredError(login);
    repo = fork.full_name || `${login}/${REPO}`;
    forkDefaultBranch = fork.default_branch || BASE_BRANCH;
  }

  const branch = `contribute/edit-${Date.now().toString(36)}`;
  const commitArgs = { token, repo, branch, changes, message: prTitle };
  const ref = await ghFetch(`/repos/${OWNER}/${REPO}/git/ref/heads/${BASE_BRANCH}`, token, NO_STORE);
  const head = await treeAt(`${OWNER}/${REPO}`, ref.object.sha, token);
  assertFresh(changes, head.shas);

  try {
    // Forks share git objects with the main repo, so the branch can start from
    // the latest published commit even when the fork itself is out of date.
    await commitToNewBranch({ ...commitArgs, base: head });
  } catch (e) {
    if (hasWriteAccess || ![403, 404, 409, 422].includes(e.status)) throw e;
    const cmp = await ghFetch(
      `/repos/${OWNER}/${REPO}/compare/${BASE_BRANCH}...${login}:${forkDefaultBranch}`, token,
    );
    const old = await treeAt(`${OWNER}/${REPO}`, cmp.merge_base_commit.sha, token);
    const drift = changes
      .filter(c => (old.shas.get(c.path) ?? null) !== (head.shas.get(c.path) ?? null))
      .map(c => c.path);
    if (drift.length) throw forkBehindError(login, drift);
    await commitToNewBranch({ ...commitArgs, base: old });
  }

  const pr = await ghFetch(`/repos/${OWNER}/${REPO}/pulls`, token, {
    method: 'POST',
    body: JSON.stringify({
      title: prTitle,
      head: hasWriteAccess ? branch : `${login}:${branch}`,
      base: BASE_BRANCH,
      body: prBody,
    }),
  });

  return { number: pr.number, url: pr.html_url, branch };
}

/**
 * LEGACY (no callers since the editors go through the review step and createStructurePR,
 * which checks for newer upstream text and supports forks). Kept for API compatibility.
 *
 * Opens a PR that edits a single file, plus any binary `assets` it references.
 * `assets` is an optional array of `{ path, base64 }` image files to commit
 * alongside the edited content. The edit + images land in one atomic commit
 * (git trees/blobs API) so a page never references an image that isn't there.
 */
export async function createEditPR({ token, filePath, newContent, prTitle, prBody, assets = [] }) {
  const branch = `edit/${slugify(filePath.replace(/[/.]/g, '-'))}-${Date.now().toString(36)}`;

  const ref = await ghFetch(`/repos/${OWNER}/${REPO}/git/ref/heads/${BASE_BRANCH}`, token);
  const baseCommitSha = ref.object.sha;
  const baseCommit = await ghFetch(`/repos/${OWNER}/${REPO}/git/commits/${baseCommitSha}`, token);

  // Upload each image as a blob, then reference its sha in the tree (inline tree
  // `content` is UTF-8-only and would corrupt binary data).
  const assetEntries = await Promise.all(
    assets.map(async a => {
      const blob = await ghFetch(`/repos/${OWNER}/${REPO}/git/blobs`, token, {
        method: 'POST',
        body: JSON.stringify({ content: a.base64, encoding: 'base64' }),
      });
      return { path: a.path, mode: '100644', type: 'blob', sha: blob.sha };
    }),
  );

  const tree = await ghFetch(`/repos/${OWNER}/${REPO}/git/trees`, token, {
    method: 'POST',
    body: JSON.stringify({
      base_tree: baseCommit.tree.sha,
      tree: [
        { path: filePath, mode: '100644', type: 'blob', content: newContent },
        ...assetEntries,
      ],
    }),
  });

  const newCommit = await ghFetch(`/repos/${OWNER}/${REPO}/git/commits`, token, {
    method: 'POST',
    body: JSON.stringify({ message: `edit: ${filePath}`, tree: tree.sha, parents: [baseCommitSha] }),
  });

  await ghFetch(`/repos/${OWNER}/${REPO}/git/refs`, token, {
    method: 'POST',
    body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: newCommit.sha }),
  });

  const pr = await ghFetch(`/repos/${OWNER}/${REPO}/pulls`, token, {
    method: 'POST',
    body: JSON.stringify({
      title: prTitle,
      head: branch,
      base: BASE_BRANCH,
      body: prBody,
    }),
  });

  return { number: pr.number, url: pr.html_url, branch };
}
