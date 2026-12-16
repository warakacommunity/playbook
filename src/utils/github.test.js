import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  createStructurePR, fetchFileWithSha, fetchHeadSnapshot, fetchBlobText, StaleFilesError, describeGitHubError,
} from './github.js';
import { prepareReview, commitChanges, buildPrBody, reviewSummary } from '../components/StructureEditor/review.js';

const UP = '/repos/warakacommunity/playbook';
const FORK = '/repos/ada/playbook';
const b64 = s => Buffer.from(s, 'utf8').toString('base64');

/**
 * Fake GitHub: records every call; `canPush` and `refuse` shape the answers.
 * `head` / `old` = files ({ path: text }) of upstream main HEAD and of the fork's merge-base;
 * blob shas are derived from the text, so a changed file has a new sha.
 */
function fakeGitHub({
  canPush = false, hasFork = true, refuse = () => false,
  head = { 'docs/old.md': 'Old page\n' }, old = null,
} = {}) {
  const calls = [];
  let prs = 0;
  const blobs = {};
  const sha = text => { const k = `blob-${b64(text).slice(0, 24)}-${text.length}`; blobs[k] = text; return k; };
  const treeOf = files => Object.entries(files).map(([path, text]) => ({ path, type: 'blob', sha: sha(text) }));
  const commits = { 'upstream-head': 'tree-head', 'shared-base': 'tree-old' };
  const trees = { 'tree-head': treeOf(head), 'tree-old': treeOf(old || head) };
  vi.stubGlobal('fetch', async (url, opts = {}) => {
    const path = url.replace('https://api.github.com', '');
    const method = opts.method || 'GET';
    const body = opts.body ? JSON.parse(opts.body) : undefined;
    calls.push({ method, path, body, cache: opts.cache });
    const reply = (data, status = 200) => ({
      ok: status < 400, status, json: async () => data, text: async () => JSON.stringify(data),
    });
    if (refuse({ method, path, body })) return reply({ message: 'refused' }, 422);
    if (path === '/user') return reply({ login: 'ada' });
    if (path === UP) return reply({ permissions: { push: canPush } });
    if (path === FORK) {
      return hasFork ? reply({ fork: true, default_branch: 'main', full_name: 'ada/playbook' }) : reply({}, 404);
    }
    if (path === `${UP}/git/ref/heads/main`) return reply({ object: { sha: 'upstream-head' } });
    if (path.startsWith(`${UP}/compare/`)) return reply({ merge_base_commit: { sha: 'shared-base' } });
    if (method === 'GET' && path.includes('/git/commits/')) {
      return reply({ tree: { sha: commits[path.split('/').pop()] || 'tree-head' } });
    }
    if (method === 'GET' && path.includes('?recursive=1')) {
      return reply({ tree: trees[path.split('/git/trees/')[1].split('?')[0]] || [] });
    }
    if (method === 'GET' && path.includes('/git/blobs/')) {
      const k = path.split('/').pop();
      return k in blobs ? reply({ content: b64(blobs[k]), encoding: 'base64' }) : reply({}, 404);
    }
    if (method === 'GET' && path.startsWith(`${UP}/contents/`)) {
      const p = decodeURIComponent(path.slice(`${UP}/contents/`.length).split('?')[0]);
      if (!(p in head)) return reply({ message: 'Not Found' }, 404);
      return reply({ type: 'file', sha: sha(head[p]), encoding: 'base64', content: b64(head[p]), size: head[p].length });
    }
    if (path.endsWith('/pulls')) { prs += 1; return reply({ number: prs, html_url: `pr/${prs}` }); }
    return reply({ sha: `sha-${calls.length}` });
  });
  return { calls, sha };
}

const posts = (calls, end) => calls.filter(c => c.method === 'POST' && c.path.endsWith(end));
const changes = [
  { op: 'upsert', path: 'docs/a.md', content: 'A' },
  { op: 'upsert', path: 'docs/b.md', content: 'B' },
  { op: 'upsert', path: 'docs/images/c.png', content: 'AAAA', encoding: 'base64' },
  { op: 'delete', path: 'docs/old.md' },
  { op: 'delete', path: 'docs/never-published.md' },
];
const submit = (list = changes) =>
  createStructurePR({ token: 't', changes: list, prTitle: 'Edits', prBody: 'Body' });

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('createStructurePR', () => {
  it('sends all changes from a fork as one commit, one new branch and one PR', async () => {
    const { calls } = fakeGitHub();
    const pr = await submit();
    expect(pr.number).toBe(1);
    expect(posts(calls, '/git/commits')).toHaveLength(1);
    expect(posts(calls, '/git/refs')).toHaveLength(1);
    expect(posts(calls, '/pulls')).toHaveLength(1);
    expect(posts(calls, '/pulls')[0].body.head).toBe(`ada:${pr.branch}`);

    const { path, body } = posts(calls, '/git/trees')[0];
    expect(path).toBe(`${FORK}/git/trees`);
    expect(body.tree.map(e => e.path)).toEqual(['docs/a.md', 'docs/b.md', 'docs/images/c.png', 'docs/old.md']);
    expect(body.tree[3].sha).toBeNull();
    expect(posts(calls, '/git/commits')[0].body.parents).toEqual(['upstream-head']);
  });

  it("never writes to the fork's default branch or to the main repo", async () => {
    const { calls } = fakeGitHub();
    await submit();
    const writes = calls.filter(c => c.method !== 'GET');
    expect(writes.every(c => c.path.startsWith(`${FORK}/git/`) || c.path === `${UP}/pulls`)).toBe(true);
    expect(posts(calls, '/git/refs')[0].body.ref).not.toBe('refs/heads/main');
  });

  it('opens a separate PR on another branch for a later submission', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    fakeGitHub();
    const first = await submit();
    vi.setSystemTime(Date.now() + 60_000);
    const second = await submit();
    expect(second.number).toBe(2);
    expect(second.branch).not.toBe(first.branch);
  });

  it('starts from the shared commit when GitHub refuses the newest one and the files are the same there', async () => {
    let refused = false;
    const { calls } = fakeGitHub({
      refuse: c => c.path === `${FORK}/git/refs` && !refused && (refused = true),
    });
    await submit();
    expect(posts(calls, '/git/commits').at(-1).body.parents).toEqual(['shared-base']);
    expect(posts(calls, '/pulls')).toHaveLength(1);
  });

  it('asks for a fork, and writes nothing, when there is none', async () => {
    const { calls } = fakeGitHub({ hasFork: false });
    await expect(submit()).rejects.toThrow("don't have write access");
    expect(calls.some(c => c.method !== 'GET')).toBe(false);
  });

  it('uses a branch on the main repo for maintainers', async () => {
    const { calls } = fakeGitHub({ canPush: true });
    const pr = await submit();
    expect(posts(calls, '/pulls')[0].body.head).toBe(pr.branch);
    expect(posts(calls, '/git/trees')[0].body.tree).toHaveLength(4);
  });
});

describe('createStructurePR: never overwrites newer upstream text', () => {
  it('commits on top of the current main HEAD tree', async () => {
    const { calls } = fakeGitHub({ canPush: true });
    await submit();
    expect(posts(calls, '/git/trees')[0].body.base_tree).toBe('tree-head');
    expect(posts(calls, '/git/commits')[0].body.parents).toEqual(['upstream-head']);
    // the HEAD ref is read past the browser cache
    expect(calls.find(c => c.path === `${UP}/git/ref/heads/main`).cache).toBe('no-store');
  });

  it('refuses, and writes nothing, when a file no longer has the sha the review saw', async () => {
    const { calls } = fakeGitHub({ canPush: true, head: { 'docs/a.md': 'Newer text\n' } });
    const err = await submit([{ op: 'upsert', path: 'docs/a.md', content: 'Mine\n', expectSha: 'blob-reviewed' }]).catch(e => e);
    expect(err).toBeInstanceOf(StaleFilesError);
    expect(err.code).toBe('stale');
    expect(err.files).toEqual([{ path: 'docs/a.md', reason: 'changed' }]);
    expect(calls.some(c => c.method !== 'GET')).toBe(false);
  });

  it('refuses a new page when a page now exists at that path', async () => {
    const { calls } = fakeGitHub({ head: { 'docs/new.md': 'Someone else\n' } });
    const err = await submit([{ op: 'upsert', path: 'docs/new.md', content: 'Mine\n', expectSha: null }]).catch(e => e);
    expect(err.files).toEqual([{ path: 'docs/new.md', reason: 'exists' }]);
    expect(calls.some(c => c.method !== 'GET')).toBe(false);
  });

  it('deletes only when the sha still matches', async () => {
    const { calls, sha } = fakeGitHub({ canPush: true, head: { 'docs/old.md': 'Old page\n' } });
    await submit([{ op: 'delete', path: 'docs/old.md', expectSha: sha('Old page\n') }]);
    expect(posts(calls, '/git/trees')[0].body.tree).toEqual([{ path: 'docs/old.md', mode: '100644', type: 'blob', sha: null }]);
    await expect(submit([{ op: 'delete', path: 'docs/old.md', expectSha: 'blob-other' }])).rejects.toThrow(StaleFilesError);
  });

  it('asks a fork owner to sync instead of starting from an old commit where a submitted file differs', async () => {
    let refused = false;
    const { calls, sha } = fakeGitHub({
      head: { 'docs/a.md': 'v2\n' },
      old: { 'docs/a.md': 'v1\n' },
      refuse: c => c.path === `${FORK}/git/refs` && !refused && (refused = true),
    });
    const err = await submit([{ op: 'upsert', path: 'docs/a.md', content: 'v2 + mine\n', expectSha: sha('v2\n') }]).catch(e => e);
    expect(err.code).toBe('fork-behind');
    expect(err.message).toMatch(/Sync fork/);
    expect(err.message).toContain('docs/a.md');
    expect(posts(calls, '/git/refs')).toHaveLength(1); // only the refused attempt
    expect(posts(calls, '/pulls')).toHaveLength(0);
  });
});

describe('reading the latest version (contents API, not the raw CDN)', () => {
  it('returns the exact UTF-8 text and blob sha', async () => {
    const text = '---\ntitle: Ẹ̀kọ́\n---\n\nAmharic: ሰላም — “quotes”\n';
    const { calls, sha } = fakeGitHub({ head: { 'docs/x y.md': text } });
    const got = await fetchFileWithSha('docs/x y.md', 't');
    expect(got).toEqual({ text, sha: sha(text) });
    const call = calls.find(c => c.path.includes('/contents/'));
    expect(call.path).toBe(`${UP}/contents/docs/x%20y.md?ref=main`);
    expect(call.cache).toBe('no-store');
  });

  it('throws with status 404 for a missing file', async () => {
    fakeGitHub();
    await expect(fetchFileWithSha('docs/missing.md', 't')).rejects.toMatchObject({ status: 404 });
  });

  it('reads files over 1 MB through their blob', async () => {
    const big = 'x'.repeat(50);
    const { sha } = fakeGitHub({ head: { 'docs/big.md': big } });
    const realFetch = globalThis.fetch;
    vi.stubGlobal('fetch', async (url, opts) => {
      if (url.includes('/contents/')) {
        return { ok: true, status: 200, json: async () => ({ type: 'file', sha: sha(big), encoding: 'none', content: '', size: 2_000_000 }) };
      }
      return realFetch(url, opts);
    });
    expect((await fetchFileWithSha('docs/big.md', 't')).text).toBe(big);
  });

  it('snapshots main: every path with its blob sha', async () => {
    const { sha } = fakeGitHub({ head: { 'docs/a.md': 'A\n', 'sidebars.js': 'module.exports = {};\n' } });
    const snap = await fetchHeadSnapshot('t');
    expect(snap.headSha).toBe('upstream-head');
    expect(snap.paths.sort()).toEqual(['docs/a.md', 'sidebars.js']);
    expect(snap.shas.get('docs/a.md')).toBe(sha('A\n'));
    expect(await fetchBlobText(sha('A\n'), 't')).toBe('A\n');
  });
});

/* Review + submit against the fake GitHub: the three stale-base outcomes (corpus problem 15). */
describe('stale base: review, then pull request', () => {
  const lines = n => Array.from({ length: n }, (_, i) => `Line ${i + 1}.`);
  const base = ['---', 'sidebar_position: 2', '---', '', '# Page', '', ...lines(12), ''].join('\n');
  const review = async (changes, token = 't') => {
    const snapshot = await fetchHeadSnapshot(token);
    return prepareReview(changes, { snapshot, readBlob: s => fetchBlobText(s, token), author: 'Ada Lovelace', date: '2026-12-16' });
  };
  const ok = files => files.map(f => ({ ...f, check: { errors: [], warnings: [] } }));

  it('merges a stale base cleanly and commits the merged text, never the old copy', async () => {
    const theirs = base.replace('Line 2.', 'Line 2, improved upstream.');
    const ours = base.replace('Line 11.', 'Line 11, my addition.');
    const { calls, sha } = fakeGitHub({ canPush: true, head: { 'docs/p.md': theirs } });
    const files = await review({ 'docs/p.md': { op: 'upsert', content: ours, base, baseSha: 'blob-when-opened' } });
    const [f] = files;
    expect(f.block).toBeNull();
    expect(f.notice).toBe('merged');
    expect(f.before).toBe(theirs); // the diff compares the newest version with what is sent
    expect(f.after).toContain('Line 2, improved upstream.');
    expect(f.after).toContain('Line 11, my addition.');
    expect(f.expectSha).toBe(sha(theirs));
    expect(reviewSummary(ok(files)).canSubmit).toBe(true);

    await createStructurePR({ token: 't', changes: commitChanges(ok(files)), prTitle: 'Edits', prBody: buildPrBody(ok(files)) });
    const entry = posts(calls, '/git/trees')[0].body.tree[0];
    expect(entry.content).toBe(f.after);
    expect(entry.content).not.toBe(ours);
    expect(posts(calls, '/pulls')[0].body.body).toMatch(/`docs\/p\.md`: \+1 −1, combined with a newer version on main/);
    expect(posts(calls, '/pulls')[0].body.body).toContain('Checked in the editor: no syntax errors');
  });

  it('blocks a stale base whose edits overlap ours, and nothing can be submitted', async () => {
    const theirs = base.replace('Line 5.', 'Line 5 (theirs).');
    const ours = base.replace('Line 5.', 'Line 5 (mine).');
    const { calls } = fakeGitHub({ canPush: true, head: { 'docs/p.md': theirs } });
    const files = await review({ 'docs/p.md': { op: 'upsert', content: ours, base, baseSha: 'blob-when-opened' } });
    const [f] = files;
    expect(f.block.kind).toBe('conflict');
    expect(f.block.regions[0].oursText).toBe('Line 5 (mine).');
    expect(f.block.regions[0].theirsText).toBe('Line 5 (theirs).');
    const sum = reviewSummary(ok(files));
    expect(sum.canSubmit).toBe(false);
    expect(sum.message).toBe('1 problem to fix before you can submit');
    expect(commitChanges(ok(files))).toEqual([]);
    expect(calls.some(c => c.method !== 'GET')).toBe(false);
  });

  it('blocks a new page when a page with that path now exists', async () => {
    fakeGitHub({ canPush: true, head: { 'docs/new.md': 'Published meanwhile\n' } });
    const files = await review({ 'docs/new.md': { op: 'upsert', content: '# Mine\n', isNew: true } });
    expect(files[0].block.kind).toBe('exists');
    expect(reviewSummary(ok(files)).canSubmit).toBe(false);
    expect(commitChanges(ok(files))).toEqual([]);
  });

  it('a page that did not change upstream is sent as is, guarded by its sha', async () => {
    const ours = base.replace('Line 3.', 'Line 3!');
    const { sha } = fakeGitHub({ canPush: true, head: { 'docs/p.md': base } });
    const files = await review({ 'docs/p.md': { op: 'upsert', content: ours, base, baseSha: sha(base) } });
    expect(files[0].notice).toBeNull();
    expect(commitChanges(ok(files))).toEqual([{ path: 'docs/p.md', op: 'upsert', content: ours, expectSha: sha(base) }]);
  });
});

describe('describeGitHubError (regression: raw "GitHub 4xx: {json}" shown to contributors)', () => {
  const err = (status, body) => Object.assign(new Error(`GitHub ${status}: ${JSON.stringify(body)}`), { status });
  it.each([
    [err(401, { message: 'Bad credentials' }), /sign-in has expired/],
    [err(403, { message: 'API rate limit exceeded for user ID 1.' }), /limiting requests/],
    [err(403, { message: 'Resource not accessible by integration' }), /refused this request \("Resource not accessible by integration"\)/],
    [err(404, { message: 'Not Found' }), /could not find/],
    [err(409, { message: 'Git Repository is empty.' }), /did not accept the change/],
    [err(422, { message: 'Reference already exists' }), /did not accept the change \("Reference already exists"\)/],
    [err(502, 'bad gateway'), /having problems/],
  ])('%#', (e, re) => {
    const m = describeGitHubError(e);
    expect(m).toMatch(re);
    expect(m).not.toMatch(/\{"/);
  });
  it('keeps messages that have no HTTP status (fork instructions)', () => {
    expect(describeGitHubError(new Error("You don't have write access to the main repository."))).toMatch(/write access/);
  });
  it('network failures', () => {
    expect(describeGitHubError(new TypeError('Failed to fetch'))).toMatch(/could not be reached/);
  });
});
