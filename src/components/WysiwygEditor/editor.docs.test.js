// @vitest-environment happy-dom
/**
 * Whole-corpus check of the editor's own DOM handling: for every page under docs/ and i18n/,
 * loading it into the editor (normaliseLive: card decoration, caret paragraph) and emitting
 * (cleanForOutput) must save byte-identically, and inserting a card after the first block must change
 * nothing but that insertion.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { splitFrontmatter, mdToHtml, htmlToMdBody, renderCard, joinPage, decodeSrc } from '../../utils/markdown.js';
import { normaliseLive, cleanForOutput } from './editorDom.js';
import { codeSource } from './blocks.js';

const REPO = path.resolve(__dirname, '../../..');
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
const FILES = roots.flatMap(r => walk(r)).sort();

function load(content) {
  const root = document.createElement('div');
  root.innerHTML = mdToHtml(content);
  normaliseLive(root);
  return root;
}

describe('editor load + emit on every page', () => {
  it(`no-edit save is byte-identical (${FILES.length} pages)`, () => {
    const bad = [];
    for (const f of FILES) {
      const md = fs.readFileSync(f, 'utf8');
      const { frontmatter, content } = splitFrontmatter(md);
      const out = joinPage(frontmatter, htmlToMdBody(cleanForOutput(load(content))));
      if (out !== md) bad.push(path.relative(REPO, f));
    }
    expect(bad).toEqual([]);
  }, 60000);

  it('inserting a code card after the first block changes only that place', () => {
    const src = codeSource({ language: 'python', code: 'print("hi")' });
    const bad = [];
    for (const f of FILES) {
      const md = fs.readFileSync(f, 'utf8');
      const { frontmatter, content } = splitFrontmatter(md);
      const root = load(content);
      const first = root.firstElementChild;
      if (!first || !first.hasAttribute('data-md') || first.hasAttribute('data-eof')) continue;
      const firstMd = decodeSrc(first.getAttribute('data-md'));
      const gap = first.getAttribute('data-gap');
      const t = document.createElement('template');
      t.innerHTML = renderCard(src);
      first.after(t.content.firstElementChild);
      if (!/\n[ \t]*\n/.test(gap)) first.setAttribute('data-gap', '\n\n');
      const out = joinPage(frontmatter, htmlToMdBody(cleanForOutput(root)));
      const i = content.indexOf(firstMd) + firstMd.length;
      const expected = frontmatter + content.slice(0, i) + '\n\n' + src + '\n\n' + content.slice(i + gap.length);
      if (out !== expected) bad.push(path.relative(REPO, f));
    }
    expect(bad).toEqual([]);
  }, 60000);
});
