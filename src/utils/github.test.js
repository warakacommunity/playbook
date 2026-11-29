import { describe, it, expect, vi, afterEach } from 'vitest';
import { createStructurePR } from './github.js';

const UP = '/repos/warakacommunity/playbook';
const FORK = '/repos/ada/playbook';

/** Fake GitHub: records every call; `canPush` and `refuse` shape the answers. */
function fakeGitHub({ canPush = false, hasFork = true, refuse = () => false } = {}) {
  const calls = [];
  let prs = 0;
  vi.stubGlobal('fetch', async (url, opts = {}) => {
    const path = url.replace('https://api.github.com', '');
    const method = opts.method || 'GET';
    const body = opts.body ? JSON.parse(opts.body) : undefined;
    calls.push({ method, path, body });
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
    if (path.includes('/git/commits/')) return reply({ tree: { sha: 'base-tree' } });
    if (path.includes('?recursive=1')) return reply({ tree: [{ path: 'docs/old.md' }] });
    if (path.endsWith('/pulls')) { prs += 1; return reply({ number: prs, html_url: `pr/${prs}` }); }
    return reply({ sha: `sha-${calls.length}` });
  });
  return calls;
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
    const calls = fakeGitHub();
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
    const calls = fakeGitHub();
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

  it('starts from the shared commit when GitHub refuses the newest one on the fork', async () => {
    let refused = false;
    const calls = fakeGitHub({
      refuse: c => c.path === `${FORK}/git/refs` && !refused && (refused = true),
    });
    await submit();
    expect(posts(calls, '/git/commits').at(-1).body.parents).toEqual(['shared-base']);
    expect(posts(calls, '/pulls')).toHaveLength(1);
  });

  it('asks for a fork, and writes nothing, when there is none', async () => {
    const calls = fakeGitHub({ hasFork: false });
    await expect(submit()).rejects.toThrow("don't have write access");
    expect(calls.some(c => c.method !== 'GET')).toBe(false);
  });

  it('uses a branch on the main repo for maintainers', async () => {
    const calls = fakeGitHub({ canPush: true });
    const pr = await submit();
    expect(posts(calls, '/pulls')[0].body.head).toBe(pr.branch);
    expect(posts(calls, '/git/trees')[0].body.tree).toHaveLength(4);
  });
});
