// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import {
  fingerprint, todayISO, ensureLastUpdate, addCoAuthor, keepAuthor, authorOf, hasAuthor,
  resolveChange, prepareReview, knownPathsAfter, checkReviewFile, reviewSummary, commitChanges,
  buildPrBody, reapplyOnLatest, referenceIdsFrom, canCoAuthor, finalText,
} from './review.js';
import { checkMarkdown } from '../../utils/mdCheck.js';
import { splitFrontmatter, mdToHtml, htmlToMdBody, joinPage } from '../../utils/markdown.js';

const REPO = path.resolve(__dirname, '../../..');
const CORPUS = process.env.EDITOR_CORPUS || '/private/tmp/claude-501/s/537260323158/scratchpad/editor/corpus';
const haveCorpus = fs.existsSync(path.join(CORPUS, 'pr14/sidebars.js/1-damaged.md'));
const read = (...p) => fs.readFileSync(path.join(CORPUS, ...p), 'utf8');
const git = cmd => {
  try { return execSync(cmd, { cwd: REPO, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1e8 }).toString(); } catch { return null; }
};
const lsTree = ref => (git(`git ls-tree -r --name-only ${ref}`) || '').split('\n').filter(Boolean);

const PAGE = '---\nsidebar_position: 3\nlast_update:\n  date: 2026-11-26\n  author: Shamsuddeen Hassan Muhammad\n---\n\n# Title\n\nText.\n';
const latestOf = (text, sha = 'sha-latest') => ({ exists: true, text, sha });
const checked = (f, errors = [], warnings = []) => ({ ...f, check: { errors, warnings }, checking: false });

describe('front matter: last_update and authors (problem 11)', () => {
  it('adds last_update with date and contributor to a new page', () => {
    const md = '---\nsidebar_position: 4\n---\n\n# New\n';
    expect(ensureLastUpdate(md, { date: '2026-12-16', author: 'Melat Desta Ilmeya' })).toBe(
      '---\nsidebar_position: 4\nlast_update:\n  date: 2026-12-16\n  author: Melat Desta Ilmeya\n---\n\n# New\n',
    );
  });

  it('creates front matter when there is none, and quotes names YAML would misread', () => {
    expect(ensureLastUpdate('# New\n', { date: '2026-12-16', author: 'ada: the first' }))
      .toBe('---\nlast_update:\n  date: 2026-12-16\n  author: "ada: the first"\n---\n\n# New\n');
  });

  it('fills only what is missing and never replaces values', () => {
    const md = '---\nlast_update:\n  author: Someone\n---\n\n# X\n';
    expect(ensureLastUpdate(md, { date: '2026-12-16', author: 'Ada' })).toBe('---\nlast_update:\n  author: Someone\n  date: 2026-12-16\n---\n\n# X\n');
    expect(ensureLastUpdate(PAGE, { date: '2026-12-16', author: 'Ada' })).toBe(PAGE);
  });

  it('appends a co-author once, keeping quotes', () => {
    const one = addCoAuthor(PAGE, 'Ada Lovelace');
    expect(authorOf(one)).toBe('Shamsuddeen Hassan Muhammad, Ada Lovelace');
    expect(addCoAuthor(one, 'Ada Lovelace')).toBe(one);
    expect(hasAuthor(one, 'ada lovelace')).toBe(true);
    const quoted = PAGE.replace('author: Shamsuddeen Hassan Muhammad', 'author: "A. B."');
    expect(addCoAuthor(quoted, 'Ada')).toContain('  author: "A. B., Ada"\n');
    expect(addCoAuthor('# No front matter\n', 'Ada')).toBe('# No front matter\n');
  });

  it('puts back the author of an existing page when the contributor changed or removed it', () => {
    const changed = PAGE.replace('author: Shamsuddeen Hassan Muhammad', 'author: Someone Else');
    expect(keepAuthor(changed, PAGE)).toBe(PAGE);
    const removed = PAGE.replace('  author: Shamsuddeen Hassan Muhammad\n', '');
    expect(authorOf(keepAuthor(removed, PAGE))).toBe('Shamsuddeen Hassan Muhammad');
    expect(keepAuthor(PAGE, PAGE)).toBe(PAGE);
  });

  it('resolveChange: new docs pages get last_update, existing pages keep their author', () => {
    const n = resolveChange('docs/a/new.md', { op: 'upsert', content: '---\nsidebar_position: 1\n---\n\n# N\n', isNew: true },
      { exists: false, text: '', sha: null }, { author: 'Ada', date: '2026-12-16' });
    expect(authorOf(n.after)).toBe('Ada');
    expect(n.expectSha).toBeNull();
    const e = resolveChange('docs/a/p.md', { op: 'upsert', content: PAGE.replace('Shamsuddeen Hassan Muhammad', 'Ada').replace('Text.', 'More text.'), base: PAGE, baseSha: 'sha-latest' },
      latestOf(PAGE), { author: 'Ada' });
    expect(authorOf(e.after)).toBe('Shamsuddeen Hassan Muhammad');
    expect(e.authorKept).toBe(true);
    // the co-author tick is the only way to be added
    expect(canCoAuthor(e, 'Ada')).toBe(true);
    expect(authorOf(finalText(e, { coAuthor: { 'docs/a/p.md': true }, name: 'Ada' }))).toBe('Shamsuddeen Hassan Muhammad, Ada');
    expect(authorOf(finalText(e, { coAuthor: {}, name: 'Ada' }))).toBe('Shamsuddeen Hassan Muhammad');
  });

  it('todayISO is the local date', () => {
    expect(todayISO(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
  });
});

describe('resolveChange: every way the latest main can differ', () => {
  const ours = PAGE.replace('Text.', 'Text, edited.');

  it('older entries with only a fingerprint: fine when unchanged, blocked when main moved', () => {
    const ok = resolveChange('docs/p.md', { op: 'upsert', content: ours, baseHash: fingerprint(PAGE) }, latestOf(PAGE));
    expect(ok.block).toBeNull();
    expect(ok.expectSha).toBe('sha-latest');
    const stale = resolveChange('docs/p.md', { op: 'upsert', content: ours, baseHash: fingerprint('older') }, latestOf(PAGE));
    expect(stale.block.kind).toBe('stale-legacy');
    expect(reapplyOnLatest(stale)).toBe(PAGE);
  });

  it('entries without any original: allowed, compared with the latest, flagged as unverified', () => {
    const f = resolveChange('i18n/ha/docusaurus-plugin-content-docs/current/p.md', { op: 'upsert', content: ours }, latestOf(PAGE));
    expect(f.notice).toBe('unverified');
    expect(f.before).toBe(PAGE);
    expect(f.block).toBeNull();
  });

  it('a page removed upstream since it was opened is blocked', () => {
    const f = resolveChange('docs/p.md', { op: 'upsert', content: ours, base: PAGE, baseSha: 's' }, { exists: false, text: '', sha: null });
    expect(f.block.kind).toBe('missing');
  });

  it('deletes: blocked when changed meanwhile, dropped when already gone', () => {
    expect(resolveChange('docs/p.md', { op: 'delete', baseSha: 'old' }, latestOf(PAGE)).block.kind).toBe('changed');
    const ok = resolveChange('docs/p.md', { op: 'delete', baseSha: 'sha-latest' }, latestOf(PAGE));
    expect(ok.block).toBeNull();
    expect(ok.expectSha).toBe('sha-latest');
    expect(resolveChange('docs/p.md', { op: 'delete' }, { exists: false, text: '', sha: null }).noop).toBe(true);
  });

  it('unreadable latest version blocks; images pass through unchecked', () => {
    expect(resolveChange('docs/p.md', { op: 'upsert', content: ours, base: PAGE }, null).block.kind).toBe('fetch-failed');
    const img = resolveChange('docs/images/x.png', { op: 'upsert', content: 'AAAA', encoding: 'base64' }, { exists: false, text: null, sha: null });
    expect(img.kind).toBe('binary');
    expect(commitChanges([img])).toEqual([{ path: 'docs/images/x.png', op: 'upsert', content: 'AAAA', encoding: 'base64' }]);
  });

  it('no difference with main: left out of the pull request', () => {
    const f = resolveChange('docs/p.md', { op: 'upsert', content: PAGE, base: PAGE, baseSha: 'sha-latest' }, latestOf(PAGE));
    expect(f.noop).toBe(true);
    expect(commitChanges([checked(f)])).toEqual([]);
    expect(reviewSummary([checked(f)]).message).toBe('There are no differences to send.');
  });

  it('"Start again" re-applies every non-clashing edit on the newest text', () => {
    const base = 'a\nb\nc\nd\ne\nf\ng\n';
    const mine = 'a\nB-mine\nc\nd\ne\nf\nG-mine\n';
    const theirs = 'a\nB-theirs\nc\nd\ne\nf\ng\n';
    const f = resolveChange('docs/p.md', { op: 'upsert', content: mine, base, baseSha: 'x' }, latestOf(theirs));
    expect(f.block.kind).toBe('conflict');
    expect(reapplyOnLatest(f)).toBe('a\nB-theirs\nc\nd\ne\nf\nG-mine\n');
  });
});

describe('review summary gates the pull request', () => {
  const f = resolveChange('docs/p.md', { op: 'upsert', content: PAGE.replace('Text.', 'New.'), base: PAGE, baseSha: 'sha-latest' }, latestOf(PAGE));
  const err = { rule: 'link', line: 9, message: 'Line 9: broken link.', hint: 'Fix it.' };
  const warn = { rule: 'x', line: 2, message: 'Line 2: hmm.', hint: '' };

  it('waits for the checks', () => {
    expect(reviewSummary([f]).canSubmit).toBe(false);
    expect(reviewSummary([{ ...f, checking: true }]).message).toBe('Checking your changes…');
    expect(reviewSummary([], { loading: true }).canSubmit).toBe(false);
  });
  it('errors block, warnings do not', () => {
    expect(reviewSummary([checked(f, [err, err])]).message).toBe('2 problems to fix before you can submit');
    expect(reviewSummary([checked(f, [err])]).canSubmit).toBe(false);
    const w = reviewSummary([checked(f, [], [warn])]);
    expect(w.canSubmit).toBe(true);
    expect(w.message).toMatch(/^All checks passed/);
    expect(reviewSummary([checked(f)]).message).toBe('All checks passed');
  });
  it('PR body lists +N −M per file and the check line', () => {
    const body = buildPrBody([checked(f)], { username: 'ada' });
    expect(body).toContain('by @ada');
    expect(body).toContain('- `docs/p.md`: +1 −1');
    expect(body).toContain('Checked in the editor: no syntax errors.');
  });
  it('JSON settings files must stay valid', async () => {
    const j = resolveChange('docs/x/_category_.json', { op: 'upsert', content: '{"label": "X",}', isNew: true }, { exists: false, text: '', sha: null });
    const r = await checkReviewFile(j, { check: checkMarkdown });
    expect(r.errors[0].rule).toBe('json');
  });
  it('reference ids come from heading anchors only', () => {
    expect([...referenceIdsFrom('Cite as `{#surname-year}`.\n\n### Abadi (2016) {#abadi-2016}\n')]).toEqual(['abadi-2016']);
  });
});

/* ───────────── regression corpus (scratchpad/editor/corpus) ───────────── */

describe.skipIf(!haveCorpus)('regression corpus: integration problems 10, 11, 15, 16, 17', () => {
  it('problem 10: the editor save formula keeps every corpus file byte-identical (blank line after front matter)', () => {
    let n = 0;
    for (const pr of fs.readdirSync(CORPUS).filter(d => /^pr\d+$/.test(d))) {
      for (const dir of fs.readdirSync(path.join(CORPUS, pr))) {
        const file = read(pr, dir, 'path.txt').trim();
        if (!isMd(file)) continue;
        for (const v of ['0-before.md', '2-fixed.md']) {
          const md = read(pr, dir, v);
          if (!md) continue;
          const { frontmatter, content } = splitFrontmatter(md);
          expect(joinPage(frontmatter, htmlToMdBody(mdToHtml(content))), `${pr}/${dir}/${v}`).toBe(md);
          n++;
        }
      }
    }
    expect(n).toBeGreaterThan(20);
  });

  it('problem 11: a new page (PR #25) gets the contributor as author and passes the new-page rule', async () => {
    const fixed = read('pr25', 'docs_image-text_building-image-text-data.md', '2-fixed.md');
    const p = 'docs/image-text/building-image-text-data.md';
    const withoutLastUpdate = fixed.replace(/last_update:\n {2}date: .*\n {2}author: .*\n/, '');
    expect(withoutLastUpdate).not.toContain('last_update');
    const snapshot = { shas: new Map(), paths: lsTree('bed10da') };
    const [f] = await prepareReview({ [p]: { op: 'upsert', content: withoutLastUpdate, isNew: true } },
      { snapshot: { ...snapshot, shas: new Map() }, readBlob: async () => '', author: 'Melat Desta Ilmeya', date: '2026-12-13' });
    expect(f.after).toBe(fixed);
    const r = await checkReviewFile(f, { check: checkMarkdown, knownPaths: knownPathsAfter(snapshot.paths, [f]) });
    expect(r.errors.filter(e => e.rule === 'new-page')).toEqual([]);
  });

  it('problem 16: sidebars.js naming a doc id without a page blocks the review (PR #14)', async () => {
    const before = lsTree('d2a9f29^1');
    if (!before.length) return;
    // the PR's pending files: the new pages exist after the PR, defining-image-tasks never did
    const pending = {};
    for (const dir of fs.readdirSync(path.join(CORPUS, 'pr14'))) {
      const p = read('pr14', dir, 'path.txt').trim();
      pending[p] = { op: 'upsert', content: read('pr14', dir, '2-fixed.md'), isNew: !read('pr14', dir, '0-before.md') };
    }
    const snapshot = { shas: new Map(before.map(p => [p, `sha-${p}`])), paths: before };
    const readBlob = async sha => {
      const p = sha.slice(4);
      const dir = fs.readdirSync(path.join(CORPUS, 'pr14')).find(d => read('pr14', d, 'path.txt').trim() === p);
      return dir ? read('pr14', dir, '0-before.md') : '';
    };
    const run = async sidebars => {
      const changes = { ...pending, 'sidebars.js': { ...pending['sidebars.js'], content: sidebars, base: read('pr14', 'sidebars.js', '0-before.md'), baseSha: 'sha-sidebars.js' } };
      const files = await prepareReview(changes, { snapshot, readBlob, author: 'Contributor', date: '2026-12-16' });
      const known = knownPathsAfter(snapshot.paths, files);
      const sb = files.find(f => f.path === 'sidebars.js');
      return { sb, check: await checkReviewFile(sb, { check: checkMarkdown, knownPaths: known }) };
    };
    const damaged = await run(read('pr14', 'sidebars.js', '1-damaged.md'));
    expect(damaged.check.errors.map(e => e.rule)).toContain('sidebar-id');
    expect(damaged.check.errors.map(e => e.message).join(' ')).toContain('defining-image-tasks');
    expect(reviewSummary([{ ...damaged.sb, check: damaged.check }]).canSubmit).toBe(false);
    const fixed = await run(read('pr14', 'sidebars.js', '2-fixed.md'));
    expect(fixed.check.errors).toEqual([]);
  });

  it('problem 15: the stale references.md of PR #30 is merged with #29, keeping both sets of entries', async () => {
    const base = git('git show 0eeb092^1:docs/references.md');
    const theirs = git('git show 0eeb092:docs/references.md');
    const fixed = git('git show 5ca4d7a:docs/references.md');
    if (!base || !theirs || !fixed) return;
    // ours = the stale copy + the contributor's four entries (as in the maintainer's fix)
    const fl = fixed.split('\n');
    const ol = base.split('\n');
    for (const id of ['chen-2015-coco-captions', 'kasai-2022-thumb', 'onoe-2024-docci', 'rohrbach-2018-chair']) {
      const s = fl.findIndex(l => l.startsWith('### ') && l.includes(`{#${id}}`));
      let e = s + 1;
      while (e < fl.length && !fl[e].startsWith('### ')) e++;
      ol.splice(ol.indexOf(fl[e]), 0, ...fl.slice(s, e));
    }
    const ours = ol.join('\n');
    const f = resolveChange('docs/references.md', { op: 'upsert', content: ours, base, baseSha: 'stale' }, latestOf(theirs, 'sha-29'));
    expect(f.block).toBeNull();
    expect(f.notice).toBe('merged');
    expect(f.expectSha).toBe('sha-29');
    for (const id of ['abadi-2016', 'carlini-2021', 'nist-ai-rmf-2023', 'chen-2015-coco-captions', 'rohrbach-2018-chair']) {
      expect(f.after).toContain(`{#${id}}`);
    }
    const r = await checkReviewFile(f, { check: checkMarkdown, referenceIds: referenceIdsFrom(f.after) });
    expect(r.errors).toEqual([]);
  });

  it('problem 17: broken links in the PR #9 page block the review before any pull request', async () => {
    const known = lsTree('141a7ee');
    if (!known.length) return;
    const p = 'docs/asr/index.md';
    const before = read('pr9', 'docs_asr_index.md', '0-before.md');
    const refIds = referenceIdsFrom(git('git show 141a7ee:docs/references.md') || '');
    const review = async content => {
      const f = resolveChange(p, { op: 'upsert', content, base: before, baseSha: 's' }, latestOf(before, 's'));
      return { ...f, check: await checkReviewFile(f, { check: checkMarkdown, knownPaths: new Set(known), referenceIds: refIds }) };
    };
    const damaged = await review(read('pr9', 'docs_asr_index.md', '1-damaged.md'));
    expect(damaged.check.errors.map(e => e.rule)).toContain('link-target');
    expect(reviewSummary([damaged]).canSubmit).toBe(false);
    const fixed = await review(read('pr9', 'docs_asr_index.md', '2-fixed.md'));
    expect(fixed.check.errors).toEqual([]);
    expect(reviewSummary([fixed]).canSubmit).toBe(true);
  }, 30000);
});

function isMd(p) { return /\.mdx?$/.test(p); }
