// @vitest-environment happy-dom
// Regression cases from editor PR #30 (captioning.md), repaired by hand in 5ca4d7a.
// The damaged snippets are copied here; the fixed text is the current docs/image-text/captioning.md.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateUrl, citationMarkdown, validateCitation } from './blocks.js';
import { plainTextToHtml, sanitizePasteHtml, looksLikeMarkdown, markdownToEditorHtml } from './paste.js';
import { htmlToMd } from '../../utils/markdown.js';

const fixed = readFileSync(resolve(__dirname, '../../../docs/image-text/captioning.md'), 'utf8');

const DAMAGED_WRAPPED = `Annotators need concrete rules, not only "describe the
image". The instructions used for the COCO captions are a well-tested
starting point. Workers were asked to describe all the important parts of the
scene, to skip unimportant details, not to begin with "There is", not
to describe what might have happened before or after, not to describe what a
person might say, not to give people proper names, and to write at least 8
words ([Chen et al., 2015](../references.md#chen-2015-coco-captions)).`;

describe('PR #30 regressions (captioning.md)', () => {
  it('doubled-bracket link targets are rejected and repaired to the fixed address', () => {
    for (const bad of ['(../references.md#chen-2015-coco-captions))', '((../references.md#chen-2015-coco-captions)))', '(../references.md#onoe-2024-docci)']) {
      const v = validateUrl(bad);
      expect(v.level).toBe('error');
      expect(fixed).toContain(`](${v.fix})`);
    }
    // the whole damaged citation pasted as an address
    const v = validateUrl('[Chen et al., 2015]((../references.md#chen-2015-coco-captions)))');
    expect(v.level).toBe('error');
    expect(v.fix).toBe('../references.md#chen-2015-coco-captions');
  });

  it('every citation in the fixed page is exactly what the citation dialog produces', () => {
    const re = /\(\[([^\]]+?), (\d{4}[a-z]?)\]\((\.\.\/references\.md)#([a-z0-9-]+)\)\)/g;
    const found = [...fixed.matchAll(re)];
    expect(found.length).toBeGreaterThan(20);
    for (const [all, authors, year, path, id] of found) {
      const etAl = / et al\.$/.test(authors);
      const two = !etAl && authors.match(/^(.+) and (.+)$/);
      const fields = { surname: etAl ? authors.replace(/ et al\.$/, '') : two ? two[1] : authors, second: two ? two[2] : '', etAl, year, id };
      expect(validateCitation(fields).ok).toBe(true);
      expect(citationMarkdown(fields, path)).toBe(all);
    }
  });

  it('hard-wrapped pasted prose becomes the single-line paragraph of the fixed page', () => {
    // it contains a markdown link, so the editor offers "Paste as formatted"
    expect(looksLikeMarkdown(DAMAGED_WRAPPED)).toBe(true);
    const md = htmlToMd(markdownToEditorHtml(DAMAGED_WRAPPED));
    expect(md.includes('\n')).toBe(false);
    expect(fixed).toContain(md);
    // plain prose without markdown takes the plain-text path
    const plain = DAMAGED_WRAPPED.split('\n').slice(0, 3).join('\n');
    const pm = htmlToMd(plainTextToHtml(plain));
    expect(pm.includes('\n')).toBe(false);
    expect(fixed).toContain(pm);
  });

  it('a pasted bold "heading" broken across a soft break does not keep spaces or newlines inside the markers', () => {
    const md = htmlToMd(sanitizePasteHtml('<p><b>Caption writing guidelines<br></b>Annotators need concrete rules.</p>'));
    for (const [, inner] of md.matchAll(/\*\*([^*]+)\*\*/g)) expect(inner).toBe(inner.trim());
    expect(md.startsWith('**Caption writing guidelines**')).toBe(true);
  });

  it('non-breaking spaces from the damaged pages never survive a paste', () => {
    const md = htmlToMd(sanitizePasteHtml('<p>Ethiopian&nbsp;Speech corpus</p>'));
    expect(md).toBe('Ethiopian Speech corpus');
  });
});
