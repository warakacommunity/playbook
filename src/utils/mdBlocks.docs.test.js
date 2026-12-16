// @vitest-environment happy-dom
/**
 * Whole-corpus tests for the block-preserving converter:
 *  1. every page under docs/ and i18n/: no-edit open + save is byte-identical;
 *  2. edit simulation: append a word to the first paragraph, save, and check that every other line of
 *     the file is unchanged and the page still compiles as MDX;
 *  3. the maintainer's regression corpus of damaged editor PRs (EDITOR_CORPUS, see README.md there).
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { compile } from '@mdx-js/mdx';
import remarkGfm from 'remark-gfm';
import remarkDirective from 'remark-directive';
import remarkMath from 'remark-math';
import { splitBlocks, renderCard, joinPage } from './mdBlocks.js';
import { splitFrontmatter, mdToHtml, htmlToMd, htmlToMdBody } from './markdown.js';

const REPO = path.resolve(__dirname, '../..');
const CORPUS = process.env.EDITOR_CORPUS || '/private/tmp/claude-501/s/537260323158/scratchpad/editor/corpus';

function walk(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, acc);
    else if (/\.mdx?$/.test(e.name)) acc.push(p);
  }
  return acc;
}
const roots = [path.join(REPO, 'docs')];
const i18n = path.join(REPO, 'i18n');
if (fs.existsSync(i18n)) for (const l of fs.readdirSync(i18n)) roots.push(path.join(i18n, l, 'docusaurus-plugin-content-docs/current'));
const FILES = roots.flatMap(r => walk(r)).sort().map(f => path.relative(REPO, f));

const mdxBody = md => md.replace(/^---\n[\s\S]*?\n---\n/, '').replace(/[ \t]*\{#[^}\s]+\}[ \t]*$/gm, '');
async function mdxError(md) {
  try {
    await compile(mdxBody(md), { remarkPlugins: [remarkGfm, remarkDirective, remarkMath] });
    return null;
  } catch (e) {
    return String(e.message || e);
  }
}
/** what a contentEditable keeps */
const editorDom = html => { const d = document.createElement('div'); d.innerHTML = html; return d; };
const save = (fm, root) => joinPage(fm, htmlToMdBody(editorDom(root.innerHTML).innerHTML));

describe.each(FILES)('%s', rel => {
  const orig = fs.readFileSync(path.join(REPO, rel), 'utf8');
  const { frontmatter, content } = splitFrontmatter(orig);

  it('no-edit save is byte-identical', () => {
    const html = editorDom(mdToHtml(content)).innerHTML;
    expect(joinPage(frontmatter, htmlToMdBody(html))).toBe(orig);
    if (orig.endsWith('\n')) expect(frontmatter + htmlToMd(html) + '\n').toBe(orig);
  });

  it('editing one paragraph changes only that paragraph and still compiles', async () => {
    const root = editorDom(mdToHtml(content));
    const els = Array.from(root.children);
    const k = els.findIndex(e => e.tagName === 'P');
    if (k < 0) return; // page without a top-level paragraph
    const { lead, blocks } = splitBlocks(content);
    expect(blocks.length).toBe(els.length);
    let off = lead.length;
    for (let j = 0; j < k; j++) off += blocks[j].src.length + blocks[j].gap.length;
    const end = off + blocks[k].src.length;
    els[k].appendChild(document.createTextNode(' edited'));
    const out = save(frontmatter, root);
    const before = frontmatter + content.slice(0, off);
    const after = content.slice(end);
    expect(out.startsWith(before)).toBe(true);
    expect(out.endsWith(after)).toBe(true);
    const middle = out.slice(before.length, out.length - after.length);
    expect(middle).toContain('edited');
    if (!(await mdxError(orig))) expect(await mdxError(out)).toBeNull();
  });
});

/* ── regression corpus of editor PRs repaired by hand ─────────────────── */

const CASES = fs.existsSync(CORPUS)
  ? fs.readdirSync(CORPUS, { withFileTypes: true }).filter(d => d.isDirectory())
    .flatMap(d => fs.readdirSync(path.join(CORPUS, d.name)).map(f => path.join(d.name, f)))
    .filter(c => fs.existsSync(path.join(CORPUS, c, '2-fixed.md')) && /\.mdx?$/.test(fs.readFileSync(path.join(CORPUS, c, 'path.txt'), 'utf8').trim()))
  : [];

/** LCS alignment of two string arrays: pairs [i, j] of equal entries. */
function lcs(a, b) {
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const pairs = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { pairs.push([i, j]); i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) i++; else j++;
  }
  return pairs;
}

const EDITABLE = new Set(['paragraph', 'heading', 'list', 'blockquote']);
const stripMd = el => { el.removeAttribute('data-md'); el.removeAttribute('data-gap'); el.querySelectorAll('[data-md]').forEach(x => { if (!x.classList.contains('md-card') && !x.classList.contains('md-inline') && x.tagName !== 'BR') x.removeAttribute('data-md'); }); return el; };

/** Element(s) a contributor would produce in the editor for a new block. */
function newBlockEl(b) {
  const tmp = editorDom(EDITABLE.has(b.kind) ? mdToHtml(b.src) : renderCard(b.src));
  const el = tmp.firstElementChild;
  if (EDITABLE.has(b.kind)) stripMd(el); // typed by the contributor: no source attached
  return el;
}

/** Starts from 0-before.md and applies the 2-fixed.md content change block by block in the DOM. */
function applyIntendedEdit(before, fixed) {
  const fb = splitFrontmatter(before);
  const ff = splitFrontmatter(fixed);
  const root = editorDom(mdToHtml(fb.content));
  const oldEls = Array.from(root.children);
  const oldBlocks = splitBlocks(fb.content).blocks;
  const newBlocks = splitBlocks(ff.content).blocks;
  const pairs = lcs(oldBlocks.map(b => b.src), newBlocks.map(b => b.src));
  const out = editorDom('');
  let i = 0, j = 0;
  const flushGap = (iEnd, jEnd) => {
    const olds = oldEls.slice(i, iEnd);
    for (; j < jEnd; j++) {
      const b = newBlocks[j];
      const old = olds.shift();
      if (old && EDITABLE.has(b.kind) && !old.classList.contains('md-card')) {
        // contributor edited this block in place: same element (data-md kept), new content
        const fresh = newBlockEl(b);
        if (fresh.tagName === old.tagName) { old.innerHTML = fresh.innerHTML; out.appendChild(old); continue; }
      }
      out.appendChild(newBlockEl(b));
    }
    i = iEnd;
  };
  for (const [pi, pj] of pairs) {
    flushGap(pi, pj);
    out.appendChild(oldEls[pi]);
    i = pi + 1; j = pj + 1;
  }
  flushGap(oldEls.length, newBlocks.length);
  return { fm: ff.frontmatter, root: out, untouched: pairs.map(([, pj]) => newBlocks[pj].src) };
}

const fenceOpeners = md => (md.match(/^[ \t]*(`{3,}|~{3,}).*$/gm) || []);
const tableRows = md => (md.match(/^[ \t]*\|.*$/gm) || []);
function codeLines(md) {
  const out = [];
  let open = null;
  for (const l of md.split('\n')) {
    const m = l.match(/^[ \t]*(`{3,}|~{3,})/);
    if (open) { if (m && m[1][0] === open[0] && m[1].length >= open.length) open = null; else out.push(l); } else if (m) open = m[1];
  }
  return out;
}

describe.skipIf(!CASES.length)('editor regression corpus', () => {
  describe.each(CASES)('%s', c => {
    const dir = path.join(CORPUS, c);
    const read = f => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8') : '');
    const before = read('0-before.md');
    const fixed = read('2-fixed.md');

    it('no-edit round trip of 2-fixed.md is byte-identical', () => {
      const { frontmatter, content } = splitFrontmatter(fixed);
      expect(save(frontmatter, editorDom(mdToHtml(content)))).toBe(fixed);
    });

    it('applying the intended edit to 0-before.md introduces none of the damage', async () => {
      const { fm, root, untouched } = applyIntendedEdit(before, fixed);
      const out = save(fm, root);
      // untouched blocks byte-identical
      for (const src of untouched) expect(out).toContain(src);
      // problems 1, 5: no <em> leaking into URLs or text
      expect((out.match(/<\/?em>/g) || []).length).toBe((fixed.match(/<\/?em>/g) || []).length);
      expect(out).not.toMatch(/\]\([^)\s]*\*[^)\s]*\)/);
      // problem 2: code identifiers keep underscores
      for (const code of fixed.match(/`[^`\n]*_[^`\n]*`/g) || []) expect(out).toContain(code);
      // problem 3: fence languages / titles kept
      expect(fenceOpeners(out)).toEqual(fenceOpeners(fixed));
      // problems 4, 8: table rows intact (incl. backticks in cells)
      expect(tableRows(out)).toEqual(tableRows(fixed));
      // problem 9: code-block whitespace (JSON indentation) intact
      expect(codeLines(out)).toEqual(codeLines(fixed));
      // problem 7: no nbsp
      expect(out.includes(' ')).toBe(fixed.includes(' '));
      // problem 10: blank line after front matter kept
      if (/^---\n[\s\S]*?\n---\n\n/.test(fixed)) expect(out).toMatch(/^---\n[\s\S]*?\n---\n\n/);
      // problem 18: no colour spans, no empty headings
      expect(out).not.toMatch(/<span style=/);
      expect(out).not.toMatch(/^#{1,6}[ \t]*$/m);
      // and the page still compiles
      if (!(await mdxError(fixed))) expect(await mdxError(out)).toBeNull();
      // the result equals the maintainer's fix except where a new block was serialised differently
      const lostFixedLines = fixed.split('\n').filter(l => l.trim() && !out.includes(l));
      expect(lostFixedLines.length).toBeLessThanOrEqual(Math.max(5, fixed.split('\n').length * 0.05));
    });
  });
});
