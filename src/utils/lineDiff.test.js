import { describe, it, expect } from 'vitest';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  diffLines, diffWords, diffSequences, hunks, stats, merge3, splitLines, tokenize, WORD_DIFF_MAX_CHARS,
} from './lineDiff';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** Rebuild b's lines from a's lines plus the ops. */
function applyOps(a, ops) {
  const aLines = splitLines(a).lines;
  const out = [];
  for (const op of ops) {
    if (op.type === 'same') {
      expect(aLines[op.aLine - 1]).toBe(op.text);
      out.push(op.text);
    } else if (op.type === 'add') out.push(op.text);
    else expect(aLines[op.aLine - 1]).toBe(op.text);
  }
  return out;
}

function lcsLength(a, b) {
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  return dp[a.length][b.length];
}

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

const git = cmd => execSync(cmd, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

describe('diffSequences (Myers)', () => {
  it('handles empty inputs', () => {
    expect(diffSequences([], [])).toEqual([]);
    expect(diffSequences(['a'], []).map(o => o.type)).toEqual(['del']);
    expect(diffSequences([], ['a', 'b']).map(o => o.type)).toEqual(['add', 'add']);
  });

  it('finds the classic ABCABBA / CBABAC edit of length 5', () => {
    const ops = diffSequences([...'ABCABBA'], [...'CBABAC']);
    expect(ops.filter(o => o.type !== 'same').length).toBe(5);
  });

  it('is minimal on 300 random cases (matches LCS length)', () => {
    const r = rng(42);
    for (let t = 0; t < 300; t++) {
      const alpha = 'abcd'.slice(0, 2 + Math.floor(r() * 3));
      const mk = () => Array.from({ length: Math.floor(r() * 25) }, () => alpha[Math.floor(r() * alpha.length)]);
      const a = mk();
      const b = mk();
      const ops = diffSequences(a, b);
      const same = ops.filter(o => o.type === 'same');
      expect(same.length).toBe(lcsLength(a, b));
      // Applying reproduces b
      const rebuilt = ops.filter(o => o.type !== 'del').map(o => b[o.bi]);
      expect(rebuilt).toEqual(b);
      // Every a element accounted for once, in order
      expect(ops.filter(o => o.type !== 'add').map(o => o.ai)).toEqual(a.map((_, i) => i));
      for (const o of same) expect(a[o.ai]).toBe(b[o.bi]);
    }
  });

  it('puts deletions before additions in a change block', () => {
    const ops = diffSequences(['x', 'a', 'y'], ['x', 'b', 'y']);
    expect(ops.map(o => o.type)).toEqual(['same', 'del', 'add', 'same']);
  });

  it('handles completely different sequences', () => {
    const ops = diffSequences(['a', 'b'], ['c', 'd', 'e']);
    expect(stats(ops.map(o => ({ type: o.type })))).toEqual({ added: 3, removed: 2 });
  });
});

describe('splitLines / tokenize', () => {
  it('splits and records the trailing newline', () => {
    expect(splitLines('a\nb\n')).toEqual({ lines: ['a', 'b'], eol: true });
    expect(splitLines('a\nb')).toEqual({ lines: ['a', 'b'], eol: false });
    expect(splitLines('')).toEqual({ lines: [], eol: true });
    expect(splitLines('\n')).toEqual({ lines: [''], eol: true });
  });

  it('normalises CRLF and CR', () => {
    expect(splitLines('a\r\nb\r\n').lines).toEqual(['a', 'b']);
    expect(splitLines('a\rb').lines).toEqual(['a', 'b']);
  });

  it('tokenizes words, spaces and punctuation, round-tripping the text', () => {
    const line = 'Hello, wörld!  [link](../x_y.md#a-b) 2024 ኢትዮጵያ';
    const toks = tokenize(line);
    expect(toks.join('')).toBe(line);
    expect(toks).toContain('wörld');
    expect(toks).toContain('x_y');
    expect(toks).toContain('ኢትዮጵያ');
    expect(toks).toContain('  ');
    expect(toks).toContain(',');
  });
});

describe('diffLines', () => {
  it('returns all same for identical input', () => {
    const ops = diffLines('a\nb\n', 'a\nb\n');
    expect(ops).toEqual([
      { type: 'same', aLine: 1, bLine: 1, text: 'a' },
      { type: 'same', aLine: 2, bLine: 2, text: 'b' },
    ]);
    expect(stats(ops)).toEqual({ added: 0, removed: 0 });
  });

  it('empty vs empty is empty', () => {
    expect(diffLines('', '')).toEqual([]);
    expect(diffLines(null, undefined)).toEqual([]);
  });

  it('new file: every line added', () => {
    const ops = diffLines('', 'a\nb\nc\n');
    expect(ops.every(o => o.type === 'add')).toBe(true);
    expect(ops.map(o => o.bLine)).toEqual([1, 2, 3]);
    expect(ops.every(o => o.aLine === null)).toBe(true);
  });

  it('deleted file: every line removed', () => {
    const ops = diffLines('a\nb\n', '');
    expect(ops.map(o => [o.type, o.aLine, o.bLine])).toEqual([['del', 1, null], ['del', 2, null]]);
  });

  it('uses 1-based line numbers on both sides', () => {
    const ops = diffLines('a\nb\nc\n', 'a\nx\nb\nc\n');
    expect(ops).toEqual([
      { type: 'same', aLine: 1, bLine: 1, text: 'a' },
      { type: 'add', aLine: null, bLine: 2, text: 'x' },
      { type: 'same', aLine: 2, bLine: 3, text: 'b' },
      { type: 'same', aLine: 3, bLine: 4, text: 'c' },
    ]);
  });

  it('reproduces b when applied to a (random documents)', () => {
    const r = rng(7);
    const words = ['alpha', 'beta', 'gamma', 'delta', '', '## Heading', '- item', 'text here'];
    for (let t = 0; t < 100; t++) {
      const mk = () => Array.from({ length: Math.floor(r() * 30) }, () => words[Math.floor(r() * words.length)]).join('\n') + (r() < 0.5 ? '\n' : '');
      const a = mk();
      const b = mk();
      const ops = diffLines(a, b);
      expect(applyOps(a, ops)).toEqual(splitLines(b).lines);
      // b line numbers are sequential
      expect(ops.filter(o => o.bLine != null).map(o => o.bLine)).toEqual(splitLines(b).lines.map((_, i) => i + 1));
      expect(ops.filter(o => o.aLine != null).map(o => o.aLine)).toEqual(splitLines(a).lines.map((_, i) => i + 1));
    }
  });

  it('ignores CRLF vs LF differences', () => {
    const ops = diffLines('a\r\nb\r\n', 'a\nb\n');
    expect(stats(ops)).toEqual({ added: 0, removed: 0 });
  });

  it('reports a removed trailing newline as a change of the last line', () => {
    const ops = diffLines('a\nb\n', 'a\nb');
    expect(ops.map(o => o.type)).toEqual(['same', 'del', 'add']);
    const add = ops[2];
    expect(add.noNewline).toBe(true);
    expect(ops[1].noNewline).toBeUndefined();
    expect(stats(ops)).toEqual({ added: 1, removed: 1 });
  });

  it('reports an added trailing newline', () => {
    const ops = diffLines('a', 'a\n');
    expect(ops.map(o => o.type)).toEqual(['del', 'add']);
    expect(ops[0].noNewline).toBe(true);
    expect(ops[1].noNewline).toBeUndefined();
  });

  it('marks noNewline on an unchanged last line when both lack it', () => {
    const ops = diffLines('x\na', 'y\na');
    expect(ops[ops.length - 1]).toMatchObject({ type: 'same', text: 'a', noNewline: true });
  });

  it('slides an ambiguous deletion down, like git', () => {
    const ops = diffLines('a\n\n:::\n\nb\n', 'a\n\nb\n');
    expect(ops.filter(o => o.type === 'del').map(o => [o.aLine, o.text])).toEqual([[3, ':::'], [4, '']]);
    const ins = diffLines('x\ny\n', 'x\ny\nx\ny\n');
    expect(ins.filter(o => o.type === 'add').map(o => o.bLine)).toEqual([3, 4]);
  });

  it('handles blank-line-only changes', () => {
    const ops = diffLines('a\n\nb\n', 'a\n\n\nb\n');
    expect(stats(ops)).toEqual({ added: 1, removed: 0 });
  });
});

describe('word-level pairing', () => {
  it('pairs a modified line and attaches the same words array to both', () => {
    const ops = diffLines('intro\nThe quick brown fox.\nend\n', 'intro\nThe slow brown fox.\nend\n');
    const del = ops.find(o => o.type === 'del');
    const add = ops.find(o => o.type === 'add');
    expect(del.words).toBeDefined();
    expect(del.words).toBe(add.words);
    expect(del.words).toEqual([
      { type: 'same', text: 'The ' },
      { type: 'del', text: 'quick' },
      { type: 'add', text: 'slow' },
      { type: 'same', text: ' brown fox.' },
    ]);
    expect(ops[del.pair]).toBe(add);
    expect(ops[add.pair]).toBe(del);
  });

  it('does not pair unrelated lines', () => {
    const ops = diffLines('Completely different sentence here\n', '| a | b |\n');
    expect(ops.every(o => !o.words)).toBe(true);
  });

  it('pairs in order and skips an inserted unrelated line', () => {
    const a = 'Smith, J. (2020). A paper about NLP.\nDoe, A. (2021). Another paper.\n';
    const b = 'Smith, J. (2020). A paper about African NLP.\n#### New heading entirely\nDoe, A. (2022). Another paper.\n';
    const ops = diffLines(a, b);
    const dels = ops.filter(o => o.type === 'del');
    expect(dels).toHaveLength(2);
    expect(ops[dels[0].pair].text).toContain('African');
    expect(ops[dels[1].pair].text).toContain('2022');
    const heading = ops.find(o => o.text === '#### New heading entirely');
    expect(heading.words).toBeUndefined();
  });

  it('word segments rebuild both lines', () => {
    const a = 'See [Adelani et al., 2021](../references.md#adelani2021) for details.';
    const b = 'See [Adelani et al., 2022](../references.md#adelani2022), for more details.';
    const w = diffWords(a, b);
    expect(w.filter(s => s.type !== 'add').map(s => s.text).join('')).toBe(a);
    expect(w.filter(s => s.type !== 'del').map(s => s.text).join('')).toBe(b);
    expect(w.some(s => s.type === 'same' && s.text.includes('Adelani'))).toBe(true);
  });

  it('word diff rebuilds random lines', () => {
    const r = rng(99);
    const vocab = ['the', 'data', ' ', ', ', '.', 'model', 'African', '  ', '(2021)', 'NLP'];
    for (let t = 0; t < 200; t++) {
      const mk = () => Array.from({ length: Math.floor(r() * 15) }, () => vocab[Math.floor(r() * vocab.length)]).join('');
      const a = mk();
      const b = mk();
      const w = diffWords(a, b);
      expect(w.filter(s => s.type !== 'add').map(s => s.text).join('')).toBe(a);
      expect(w.filter(s => s.type !== 'del').map(s => s.text).join('')).toBe(b);
      for (let i = 1; i < w.length; i++) expect(w[i].type === w[i - 1].type).toBe(false);
    }
  });

  it('folds a single space between two changes into one highlight', () => {
    const w = diffWords('one two three four', 'one TWO THREE four');
    expect(w).toEqual([
      { type: 'same', text: 'one ' },
      { type: 'del', text: 'two three' },
      { type: 'add', text: 'TWO THREE' },
      { type: 'same', text: ' four' },
    ]);
  });

  it('caps word diff for very long lines', () => {
    const a = 'x '.repeat(WORD_DIFF_MAX_CHARS);
    const b = a + 'y';
    expect(diffWords(a, b)).toEqual([{ type: 'del', text: a }, { type: 'add', text: b }]);
  });

  it('diffWords of identical and empty strings', () => {
    expect(diffWords('abc', 'abc')).toEqual([{ type: 'same', text: 'abc' }]);
    expect(diffWords('', '')).toEqual([]);
    expect(diffWords('', 'new')).toEqual([{ type: 'add', text: 'new' }]);
  });
});

describe('hunks', () => {
  const a = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join('\n') + '\n';

  it('collapses long unchanged runs, keeping context', () => {
    const b = a.replace('line 15\n', 'line fifteen\n');
    const hs = hunks(diffLines(a, b), 3);
    expect(hs.map(h => h.kind)).toEqual(['skip', 'hunk', 'skip']);
    expect(hs[0].count).toBe(11);
    expect(hs[1].ops.length).toBe(3 + 2 + 3);
    expect(hs[1].header).toBe('@@ -12,7 +12,7 @@');
    expect(hs[2].count).toBe(12);
  });

  it('merges nearby changes into one hunk', () => {
    const b = a.replace('line 10\n', 'X\n').replace('line 14\n', 'Y\n');
    const hs = hunks(diffLines(a, b), 3).filter(h => h.kind === 'hunk');
    expect(hs).toHaveLength(1);
  });

  it('does not hide a single line', () => {
    // changes at 5 and 12 with context 3 leave exactly line 9 hidden -> shown instead
    const b = a.replace('line 5\n', 'X\n').replace('line 12\n', 'Y\n');
    const hs = hunks(diffLines(a, b), 3);
    expect(hs.filter(h => h.kind === 'skip').every(h => h.count >= 2)).toBe(true);
    expect(hs.filter(h => h.kind === 'hunk')).toHaveLength(1);
  });

  it('all-same input is one skip; empty is nothing', () => {
    expect(hunks(diffLines(a, a))).toEqual([{ kind: 'skip', count: 30, ops: expect.any(Array) }]);
    expect(hunks([])).toEqual([]);
  });

  it('covers every op exactly once in order', () => {
    const b = a.replace('line 3\n', '').replace('line 20\n', 'twenty\n') + 'tail\n';
    const ops = diffLines(a, b);
    expect(hunks(ops, 2).flatMap(h => h.ops)).toEqual(ops);
  });

  it('context 0 shows only changes', () => {
    const b = a.replace('line 15\n', 'line fifteen\n');
    const hunk = hunks(diffLines(a, b), 0).find(h => h.kind === 'hunk');
    expect(hunk.ops.map(o => o.type)).toEqual(['del', 'add']);
  });
});

describe('stats', () => {
  it('counts adds and dels', () => {
    expect(stats(diffLines('a\nb\nc\n', 'a\nB\nc\nd\ne\n'))).toEqual({ added: 3, removed: 1 });
    expect(stats(null)).toEqual({ added: 0, removed: 0 });
  });
});

describe('merge3', () => {
  const base = '1\n2\n3\n4\n5\n6\n7\n8\n9\n';

  it('merges non-overlapping changes cleanly', () => {
    const ours = base.replace('2\n', 'two\n');
    const theirs = base.replace('8\n', 'eight\n');
    expect(merge3(base, ours, theirs)).toEqual({
      merged: '1\ntwo\n3\n4\n5\n6\n7\neight\n9\n', conflicts: 0, conflictRegions: [],
    });
  });

  it('merges identical changes on both sides', () => {
    const both = base.replace('5\n', 'five\n');
    expect(merge3(base, both, both)).toMatchObject({ merged: both, conflicts: 0 });
  });

  it('flags overlapping different changes and keeps ours', () => {
    const ours = base.replace('5\n', 'ours\n');
    const theirs = base.replace('5\n', 'theirs\n');
    const r = merge3(base, ours, theirs);
    expect(r.conflicts).toBe(1);
    expect(r.merged).toBe(ours);
    expect(r.conflictRegions).toEqual([{ oursStart: 5, oursEnd: 5, oursText: 'ours', theirsText: 'theirs' }]);
  });

  it('insertions at the same place conflict unless identical', () => {
    const ours = base.replace('3\n', '3\nA\n');
    const theirs = base.replace('3\n', '3\nB\n');
    expect(merge3(base, ours, theirs).conflicts).toBe(1);
    expect(merge3(base, ours, ours).conflicts).toBe(0);
  });

  it('insertions at different places merge', () => {
    const ours = base.replace('2\n', '2\nA\n');
    const theirs = base.replace('7\n', '7\nB\n');
    expect(merge3(base, ours, theirs)).toMatchObject({ merged: '1\n2\nA\n3\n4\n5\n6\n7\nB\n8\n9\n', conflicts: 0 });
  });

  it('merges deletions on both sides', () => {
    const ours = base.replace('2\n', '');
    const theirs = base.replace('6\n7\n', '');
    expect(merge3(base, ours, theirs)).toMatchObject({ merged: '1\n3\n4\n5\n8\n9\n', conflicts: 0 });
  });

  it('same deletion on both sides merges', () => {
    const del = base.replace('4\n', '');
    expect(merge3(base, del, del)).toMatchObject({ merged: del, conflicts: 0 });
  });

  it('deletion vs edit of the same line conflicts', () => {
    const r = merge3(base, base.replace('4\n', ''), base.replace('4\n', 'four\n'));
    expect(r.conflicts).toBe(1);
    expect(r.conflictRegions[0]).toMatchObject({ oursText: '', theirsText: 'four', oursStart: 4, oursEnd: 3 });
  });

  it('base == theirs returns ours', () => {
    const ours = base.replace('1\n', 'one\n') + '10\n';
    expect(merge3(base, ours, base)).toMatchObject({ merged: ours, conflicts: 0 });
  });

  it('base == ours returns theirs', () => {
    const theirs = '0\n' + base.replace('9\n', 'nine');
    expect(merge3(base, base, theirs)).toMatchObject({ merged: theirs, conflicts: 0 });
  });

  it('adjacent edits of different lines conflict (as in git)', () => {
    const ours = base.replace('4\n', 'four\n');
    const theirs = base.replace('5\n', 'five\n');
    expect(merge3(base, ours, theirs)).toMatchObject({ merged: ours, conflicts: 1 });
  });

  it('edits separated by one unchanged line merge', () => {
    const ours = base.replace('4\n', 'four\n');
    const theirs = base.replace('6\n', 'six\n');
    expect(merge3(base, ours, theirs)).toMatchObject({ merged: base.replace('4\n', 'four\n').replace('6\n', 'six\n'), conflicts: 0 });
  });

  it('handles empty base (both create the file)', () => {
    expect(merge3('', 'a\n', 'a\n')).toMatchObject({ merged: 'a\n', conflicts: 0 });
    expect(merge3('', 'a\n', 'b\n').conflicts).toBe(1);
  });

  it('keeps CRLF when theirs uses it', () => {
    const b = 'a\r\nb\r\nc\r\n';
    const r = merge3(b, 'A\nb\nc\n', 'a\r\nb\r\nC\r\n');
    expect(r).toMatchObject({ merged: 'A\r\nb\r\nC\r\n', conflicts: 0 });
  });

  it('counts several conflict regions with correct merged line numbers', () => {
    const ours = base.replace('2\n', 'o2\nextra\n').replace('8\n', 'o8\n');
    const theirs = base.replace('2\n', 't2\n').replace('8\n', 't8\n');
    const r = merge3(base, ours, theirs);
    expect(r.conflicts).toBe(2);
    const lines = r.merged.split('\n');
    for (const c of r.conflictRegions) {
      expect(lines.slice(c.oursStart - 1, c.oursEnd).join('\n')).toBe(c.oursText);
    }
  });

  it('random merges of disjoint edits never conflict and contain both edits', () => {
    const r = rng(3);
    const lines = Array.from({ length: 60 }, (_, i) => `L${i}`);
    for (let t = 0; t < 50; t++) {
      const o = lines.slice();
      const th = lines.slice();
      const i = Math.floor(r() * 25);
      const j = 35 + Math.floor(r() * 25);
      o[i] = `ours${t}`;
      th[j] = `theirs${t}`;
      const res = merge3(lines.join('\n'), o.join('\n'), th.join('\n'));
      expect(res.conflicts).toBe(0);
      const want = lines.slice();
      want[i] = o[i];
      want[j] = th[j];
      expect(res.merged).toBe(want.join('\n'));
    }
  });

  it('real history: appended reference merges cleanly over upstream edits to references.md', () => {
    let baseText;
    let theirsText;
    try {
      baseText = git('git show 72db679c^:docs/references.md');
      theirsText = git('git show main:docs/references.md');
    } catch {
      return; // not a git checkout (e.g. a tarball); nothing to check
    }
    expect(baseText).not.toBe(theirsText);
    const ref = '\n#### Newcomer2026\n\nNewcomer, A. (2026). A brand new reference. *Journal of Tests*.\n';
    const oursText = baseText.replace(/\n*$/, '\n') + ref;
    const r = merge3(baseText, oursText, theirsText);
    expect(r.conflicts).toBe(0);
    expect(r.merged).toContain('A brand new reference');
    // Upstream changes are all kept: merged = theirs with our addition at the end
    expect(r.merged).toBe(theirsText.replace(/\n*$/, '\n') + ref);
    // And the diff of theirs -> merged is exactly our addition
    const s = stats(diffLines(theirsText, r.merged));
    expect(s.removed).toBe(0);
    expect(s.added).toBe(ref.split('\n').length - 1);
  });
});

/** Is this a git checkout with the refs we need? */
function hasRefs(...refs) {
  try { for (const r of refs) git(`git rev-parse --verify --quiet ${r}^{commit}`); return true; } catch { return false; }
}

/** The "### Heading" entry block (heading up to, not including, the next "### ") that contains `id`. */
function entryBlock(lines, id) {
  const s = lines.findIndex(l => l.startsWith('### ') && l.includes(`{#${id}}`));
  let e = s + 1;
  while (e < lines.length && !lines[e].startsWith('### ')) e++;
  return { s, e, block: lines.slice(s, e), nextHeading: lines[e] };
}

describe('merge3 on real stale-base cases (regression corpus, problem 15)', () => {
  it('PR #30: old references.md + four new entries merges over #29 into exactly the repaired file', () => {
    if (!hasRefs('0eeb092', '5ca4d7a')) return;
    const base = git('git show 0eeb092^1:docs/references.md');
    const theirs = git('git show 0eeb092:docs/references.md');
    const fixed = git('git show 5ca4d7a:docs/references.md');
    const fixedLines = fixed.split('\n');
    const oursLines = base.split('\n');
    // Melat's four entries, copied verbatim and inserted where they sit alphabetically in the fix.
    for (const id of ['chen-2015-coco-captions', 'kasai-2022-thumb', 'onoe-2024-docci', 'rohrbach-2018-chair']) {
      const { block, nextHeading } = entryBlock(fixedLines, id);
      expect(block.length).toBeGreaterThan(1);
      const at = oursLines.indexOf(nextHeading);
      expect(at).toBeGreaterThan(-1);
      oursLines.splice(at, 0, ...block);
    }
    // The PR also bumped last_update.date (not a #29 change).
    const fixedDate = fixedLines.find(l => /^\s+date:/.test(l));
    const di = oursLines.findIndex(l => /^\s+date:/.test(l));
    oursLines[di] = fixedDate;
    const ours = oursLines.join('\n');

    const r = merge3(base, ours, theirs);
    expect(r.conflicts).toBe(0);
    // merged = upstream (#29) plus our four entries. The hand repair 5ca4d7a additionally removed one
    // stray blank line that #29 left after the Carlini entry; that is the only difference.
    const delta = diffLines(r.merged, fixed);
    expect(stats(delta)).toEqual({ added: 0, removed: 1 });
    expect(delta.find(o => o.type === 'del').text).toBe('');
    expect(r.merged.replace(/\n{3,}/g, '\n\n')).toBe(fixed);
    // Kedir's #29 entries survive, Melat's are present.
    for (const id of ['abadi-2016', 'carlini-2021', 'nist-ai-rmf-2023', 'shokri-2017', 'chen-2015-coco-captions', 'rohrbach-2018-chair']) {
      expect(r.merged).toContain(`{#${id}}`);
    }
    // Writing ours over theirs (the old editor behaviour) would have deleted #29's entries.
    expect(stats(diffLines(theirs, ours)).removed).toBeGreaterThan(0);
    expect(stats(diffLines(theirs, r.merged)).removed).toBe(1); // only the date line changes
  });

  it('PR #11 vs #12: overlapping rewrites of image-data/index.md conflict and keep both sides visible', () => {
    if (!hasRefs('pr/11', 'pr/12')) return;
    const file = git('git diff --name-only pr/11^ pr/11').trim();
    const base = git(`git show pr/11^:${file}`);
    const ours = git(`git show pr/12:${file}`);
    const theirs = git(`git show pr/11:${file}`);
    const r = merge3(base, ours, theirs);
    expect(r.conflicts).toBeGreaterThan(0);
    // Nothing silently dropped: every theirs-only change is either merged or reported in a conflict region.
    const theirsOnly = diffLines(base, theirs).filter(o => o.type === 'add').map(o => o.text);
    for (const t of theirsOnly) {
      const kept = r.merged.includes(t) || r.conflictRegions.some(c => c.theirsText.includes(t));
      expect(kept).toBe(true);
    }
    // The ours text of every conflict is in merged at the reported lines.
    const ml = r.merged.split('\n');
    for (const c of r.conflictRegions) expect(ml.slice(c.oursStart - 1, c.oursEnd).join('\n')).toBe(c.oursText);
  });
});

describe('performance', () => {
  it('diffs the largest docs file against a modified copy quickly', () => {
    const text = readFileSync(path.join(ROOT, 'docs/references.md'), 'utf8');
    const lines = text.split('\n');
    const r = rng(11);
    const mod = lines.slice();
    for (let k = 0; k < 60; k++) {
      const i = Math.floor(r() * mod.length);
      const kind = k % 3;
      if (kind === 0) mod[i] = mod[i] + ' edited';
      else if (kind === 1) mod.splice(i, 1);
      else mod.splice(i, 0, `inserted line ${k}`);
    }
    const t0 = performance.now();
    const ops = diffLines(text, mod.join('\n'));
    const ms = performance.now() - t0;
    expect(applyOps(text, ops)).toEqual(splitLines(mod.join('\n')).lines);
    expect(ms).toBeLessThan(200);
  });

  it('5,000-line files with scattered edits diff in under 200 ms', () => {
    const r = rng(5);
    const a = Array.from({ length: 5000 }, (_, i) => `Line ${i}: ${'lorem ipsum dolor '.repeat(1 + (i % 4))}`);
    const b = a.slice();
    for (let k = 0; k < 300; k++) {
      const i = Math.floor(r() * b.length);
      if (k % 2) b[i] = b[i].replace('ipsum', 'IPSUM');
      else b.splice(i, 0, `new ${k}`);
    }
    const t0 = performance.now();
    const ops = diffLines(a.join('\n'), b.join('\n'));
    const ms = performance.now() - t0;
    expect(applyOps(a.join('\n'), ops)).toEqual(b);
    expect(ms).toBeLessThan(200);
  });

  it('two unrelated 5,000-line files diff quickly', () => {
    const a = Array.from({ length: 5000 }, (_, i) => `a${i}`).join('\n');
    const b = Array.from({ length: 5000 }, (_, i) => `b${i}`).join('\n');
    const t0 = performance.now();
    const ops = diffLines(a, b);
    expect(performance.now() - t0).toBeLessThan(200);
    expect(stats(ops)).toEqual({ added: 5000, removed: 5000 });
  });

  it('shuffled 5,000 lines with heavy common vocabulary stays bounded', () => {
    const r = rng(8);
    const vocab = Array.from({ length: 50 }, (_, i) => `w${i}`);
    const a = Array.from({ length: 5000 }, () => vocab[Math.floor(r() * 50)]).join('\n');
    const b = Array.from({ length: 5000 }, () => vocab[Math.floor(r() * 50)]).join('\n');
    const t0 = performance.now();
    const ops = diffLines(a, b);
    const ms = performance.now() - t0;
    expect(applyOps(a, ops)).toEqual(b.split('\n'));
    expect(ms).toBeLessThan(2000);
  });
});
