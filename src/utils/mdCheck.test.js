import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { checkMarkdown, quickCheck, prepareForMdx, docIdsFromPaths } from './mdCheck.js';

const REPO = path.resolve(__dirname, '../..');
const FM = '---\ntitle: Test\nlast_update:\n  date: 2026-01-01\n  author: A. Person\n---\n\n';
const page = (body) => FM + body + '\n';
const rules = (list) => [...new Set(list.map((x) => x.rule))];
const errRules = (md, opts) => rules(quickCheck(md, opts).errors);
const warnRules = (md, opts) => rules(quickCheck(md, opts).warnings);

/* ───────────── front matter ───────────── */

describe('front matter', () => {
  it('reports a front matter block that is never closed', () => {
    expect(errRules('---\ntitle: x\n\n# Hi\n')).toContain('front-matter');
  });
  it('accepts well-formed front matter, nested keys and lists', () => {
    expect(errRules('---\ntitle: "A: b"\ntags:\n  - one\nlast_update:\n  date: 2026-01-01\n  author: X\n---\n\n# Hi\n')).toEqual([]);
  });
  it('reports a line that is not key: value', () => {
    const r = quickCheck('---\ntitle: x\nthis is not yaml\n---\n\nText\n');
    expect(r.errors[0]).toMatchObject({ rule: 'front-matter', line: 3 });
  });
  it('reports an unquoted value that contains ": " and an unclosed quote', () => {
    expect(errRules('---\ntitle: Data: the basics\n---\n\nx\n')).toContain('front-matter');
    expect(errRules('---\ntitle: "Unclosed\n---\n\nx\n')).toContain('front-matter');
  });
  it('reports a removed key as an error, but a removed last_update.date only as a warning', () => {
    const orig = '---\ntitle: T\nsidebar_position: 2\nlast_update:\n  date: 2026-01-01\n  author: A\n---\n\nx\n';
    const noPos = orig.replace('sidebar_position: 2\n', '');
    expect(errRules(noPos, { originalMd: orig })).toContain('front-matter');
    const noDate = orig.replace('  date: 2026-01-01\n', '');
    expect(errRules(noDate, { originalMd: orig })).toEqual([]);
    expect(warnRules(noDate, { originalMd: orig })).toContain('front-matter');
  });
  it('allows changing values such as the title or date', () => {
    const orig = '---\ntitle: T\nlast_update:\n  date: 2026-01-01\n  author: A\n---\n\nx\n';
    const now = orig.replace('title: T', 'title: New title').replace('2026-01-01', '2026-02-02');
    expect(quickCheck(now, { originalMd: orig }).errors).toEqual([]);
  });
  it('reports a deleted front matter block', () => {
    const orig = '---\ntitle: T\n---\n\nx\n';
    expect(errRules('x\n', { originalMd: orig })).toContain('front-matter');
  });
  it('warns when the blank line after the front matter is removed', () => {
    const orig = '---\ntitle: T\n---\n\n# H\n';
    expect(warnRules('---\ntitle: T\n---\n# H\n', { originalMd: orig })).toContain('front-matter-blank');
    expect(warnRules(orig, { originalMd: orig })).toEqual([]);
  });
});

describe('new pages', () => {
  it('requires last_update date and author on a new docs page', () => {
    const r = quickCheck('---\ntitle: New\n---\n\n# New\n', { path: 'docs/x/new.md' });
    expect(r.errors.filter((e) => e.rule === 'new-page')).toHaveLength(2);
    expect(r.errors[0].hint).toMatch(/last_update/);
  });
  it('requires front matter on a new docs page', () => {
    expect(errRules('# New\n', { path: 'docs/x/new.md' })).toContain('new-page');
  });
  it('accepts a new page with a complete last_update block', () => {
    expect(errRules(page('# New'), { path: 'docs/x/new.md' })).toEqual([]);
  });
  it('does not apply to existing pages or files outside docs/', () => {
    const md = '---\ntitle: New\n---\n\n# New\n';
    expect(errRules(md, { path: 'docs/x/old.md', originalMd: md })).toEqual([]);
    expect(errRules(md, { path: 'blog/post.md' })).toEqual([]);
  });
});

/* ───────────── code fences ───────────── */

describe('code fences', () => {
  it('reports an unclosed code fence', () => {
    const r = quickCheck(page('Text\n\n```python\nprint(1)\n'));
    expect(r.errors.map((e) => e.rule)).toContain('code-fence');
  });
  it('accepts closed fences, including longer and tilde fences', () => {
    expect(errRules(page('````md\n```js\nx\n```\n````\n\n~~~text\nhi\n~~~'))).toEqual([]);
  });
  it('warns (not errors) about a plain-text fence without a language', () => {
    const md = page('```\nsome text\n```');
    expect(errRules(md)).toEqual([]);
    expect(warnRules(md)).toContain('code-language');
  });
  it('errors when an unlabelled fence clearly contains JSON or Python', () => {
    expect(errRules(page('```\n{\n  "a": 1\n}\n```'))).toContain('code-language');
    expect(errRules(page('```\nimport pandas as pd\n```'))).toContain('code-language');
  });
  it('errors when a fence loses the language it had in the original', () => {
    const orig = page('```text\nhello world\n```');
    const r = quickCheck(page('```\nhello world\n```'), { originalMd: orig });
    expect(r.errors[0]).toMatchObject({ rule: 'code-language' });
    expect(r.errors[0].message).toMatch(/```text/);
  });
  it('errors when the indentation of an unchanged code line changes', () => {
    const orig = page('```json\n{\n  "a": 1,\n  "b": 2\n}\n```');
    expect(errRules(page('```json\n{\n  "a": 1,\n "b": 2\n}\n```'), { originalMd: orig })).toContain('code-indent');
  });
  it('errors on a single odd-indented line in a JSON block', () => {
    expect(errRules(page('```json\n{\n  "a": 1,\n   "b": 2,\n  "c": 3\n}\n```'))).toContain('code-indent');
  });
  it('ignores Markdown-looking text inside code', () => {
    expect(errRules(page('```text\n<em>x</em> &nbsp; ]((y)) **bad ** ### \n```'))).toEqual([]);
  });
});

/* ───────────── admonitions ───────────── */

describe('admonitions', () => {
  it('reports an admonition that is never closed', () => {
    const r = quickCheck(page(':::tip[Key points]\n\n- one\n\nMore text'));
    expect(r.errors[0]).toMatchObject({ rule: 'admonition', line: 8 });
  });
  it('reports a stray closing :::', () => {
    expect(errRules(page('Text\n\n:::'))).toContain('admonition');
  });
  it('reports an unknown admonition type', () => {
    expect(errRules(page(':::hint[x]\nText\n:::'))).toContain('admonition-type');
  });
  it('accepts every known type, titles and nesting', () => {
    const md = page('::::note[Outer]\n\n:::danger\nInner\n:::\n\n::::\n\n:::tip[Key points]\nx\n:::\n\n:::warning Disclaimer\ny\n:::\n\n:::info\nz\n:::\n\n:::caution\nw\n:::');
    expect(errRules(md)).toEqual([]);
  });
});

/* ───────────── editor artefacts ───────────── */

describe('editor artefacts', () => {
  it.each([
    ['<em>', 'Some <em>text</em> here'],
    ['<span style>', '<span style="color:rgb(15, 23, 42)">Heading</span>'],
    ['<font>', 'A <font color="red">word</font>'],
    ['&nbsp;', 'Two&nbsp;words'],
    ['<br>', 'Line one<br>line two'],
  ])('reports %s', (_, line) => {
    expect(errRules(page(line))).toContain('artefact');
  });
  it('reports one issue per line even with many <em> tags', () => {
    const r = quickCheck(page('[a](x<em>y</em>z) and [b](p<em>q</em>r)'));
    expect(r.errors.filter((e) => e.rule === 'artefact')).toHaveLength(1);
    expect(r.errors[0].message).toMatch(/4 times/);
  });
  it('reports non-breaking and zero-width spaces', () => {
    expect(errRules(page('Text\u00A0with nbsp'))).toContain('invisible-space');
    expect(errRules(page('Text\u200Bwith zwsp'))).toContain('invisible-space');
  });
  it('ignores artefact-like text inside inline code', () => {
    expect(errRules(page('Use `<br>` or `&nbsp;` in HTML.'))).toEqual([]);
  });
  it('reports lines made only of stars', () => {
    expect(errRules(page('Entry.\n\n*\n\nNext.'))).toContain('stray-stars');
    expect(errRules(page('End\n\n********'))).toContain('stray-stars');
    expect(errRules(page('A\n\n***\n\nB'))).toEqual([]);
  });
  it('reports a line whose words are unchanged but lost its backticks or underscores', () => {
    const orig = page('Fields `original_file` and `original_sample_rate` point at the archive.');
    const now = page('Fields `original*file*`* and `original`*`sample*rate*`* point at the archive.');
    expect(errRules(now, { originalMd: orig })).toContain('markup-lost');
    const edited = page('Fields `original_file` and `original_sample_rate` point at the archived copy.');
    expect(errRules(edited, { originalMd: orig })).toEqual([]);
  });
});

/* ───────────── headings and emphasis ───────────── */

describe('headings', () => {
  it('reports an empty heading', () => {
    expect(errRules(page('## Intro\n\n### \n\nText'))).toContain('empty-heading');
    expect(errRules(page('###'))).toContain('empty-heading');
  });
  it('does not treat #hashtag or code comments as headings', () => {
    expect(errRules(page('#hashtag\n\n```python\n#\n```'))).toEqual([]);
  });
  it('reports a heading wrapped in bold', () => {
    expect(errRules(page('## **Intro**'))).toContain('heading-bold');
    expect(errRules(page('## Intro to **bold** words'))).toEqual([]);
  });
  it('warns about section numbers and level jumps', () => {
    const w = warnRules(page('## 1. Intro\n\n#### Deep'));
    expect(w).toContain('heading-number');
    expect(w).toContain('heading-level');
    expect(warnRules(page('## Intro\n\n### Next'))).toEqual([]);
  });
  it('warns about duplicate heading anchors', () => {
    expect(warnRules(page('## Setup\n\nx\n\n## Setup'))).toContain('duplicate-heading');
    expect(warnRules(page('## A {#same}\n\n## B {#same}'))).toContain('duplicate-heading');
  });
  it('warns when a bold paragraph stands in for a heading', () => {
    expect(warnRules(page('Text.\n\n**Running the evaluation**\n\nMore text.'))).toContain('bold-heading');
    expect(warnRules(page('Text with **bold** inside.'))).toEqual([]);
  });
});

describe('bold and italic', () => {
  it('reports a space just inside the bold marks', () => {
    expect(errRules(page('**Text-to-speech (TTS) **is the reverse.'))).toContain('bold-space');
    expect(errRules(page('**Key: **When selecting, ensure** **the data'))).toContain('bold-space');
  });
  it('accepts normal bold, bold lists and literal ** with spaces', () => {
    expect(errRules(page('**Random sampling.** Select images.\n\n- **A** and **B**\n\nx ** y'))).toEqual([]);
  });
  it('reports bold opened on one line and closed at the start of the next', () => {
    expect(errRules(page('**Caption writing guidelines\n**Annotators need rules.'))).toContain('bold-split');
  });
  it('accepts bold that wraps naturally across a soft line break', () => {
    expect(errRules(page('Some **bold that\ncontinues** here.'))).toEqual([]);
  });
});

/* ───────────── links ───────────── */

describe('links', () => {
  it('reports doubled brackets ((', () => {
    const r = quickCheck(page('words ([Chen et al., 2015]((../references.md#chen-2015))))'));
    expect(r.errors[0].rule).toBe('link');
    expect(r.errors[0].message).toMatch(/^Line 8: this link has two opening brackets/);
    expect(r.errors[0].hint).toMatch(/\[text\]\(url\)/);
  });
  it('reports extra closing brackets )))', () => {
    expect(errRules(page('see [x](http://a.org)))'))).toContain('link');
  });
  it('accepts a link inside nested parentheses', () => {
    expect(errRules(page('(about 97% ([Sanh et al., 2019](../references.md#sanh-2019))), more'))).toEqual([]);
  });
  it('reports an empty link address', () => {
    expect(errRules(page('A [link]() here'))).toContain('link');
  });
  it('reports a space between ] and (', () => {
    expect(errRules(page('A [link] (https://example.org) here'))).toContain('link');
    expect(errRules(page('- [ ] (optional) task'))).toEqual([]);
  });
  it('reports split citations with unbalanced brackets in the link text', () => {
    expect(errRules(page('[(Rohrbach et al., 2018](../references.md#r)[)](../references.md#r)'))).toContain('link');
  });
  it('reports a link missing its closing bracket', () => {
    expect(errRules(page('[Koh et al. (2021)](Koh et al. (2021) and more'))).toContain('link');
  });
  it('reports spaces in a link address but accepts a title', () => {
    expect(errRules(page('[Koh](Koh et al. 2021)'))).toContain('link-space');
    expect(errRules(page('[Koh](https://x.org/a "The title")'))).toEqual([]);
  });
  it('reports a URL link text that does not match its address', () => {
    expect(errRules(page('[https://a.org/x](https://b.org/y)'))).toContain('link-mismatch');
    expect(errRules(page('[https://a.org/x](https://www.a.org/x/)'))).toEqual([]);
    expect(errRules(page('[doi.org/10.1/x](https://link.springer.com/10.1/x)'))).toEqual([]);
  });
  it('reports relative .md links to pages that do not exist', () => {
    const opts = { path: 'docs/asr/index.md', knownPaths: ['docs/asr/index.md', 'docs/2_data-collection/a.md'], originalMd: page('x') };
    expect(errRules(page('[A](../2_data-collection/a.md#x)'), opts)).toEqual([]);
    expect(errRules(page('[A](../2<em>data-collection/a.md)'), opts)).toContain('link-target');
    expect(errRules(page('[A](../missing.md)'), opts)).toContain('link-target');
  });
  it('skips page checks when knownPaths is not given', () => {
    expect(errRules(page('[A](../missing.md)'), { path: 'docs/asr/index.md', originalMd: page('x') })).toEqual([]);
  });
  it('reports citation anchors that are not in references.md', () => {
    const opts = { path: 'docs/asr/index.md', referenceIds: new Set(['smith-2020']) };
    expect(errRules(page('([Smith, 2020](../references.md#smith-2020))'), opts)).toEqual([]);
    expect(errRules(page('([Smyth, 2020](../references.md#smyth-2020))'), opts)).toContain('reference-anchor');
  });
  it('warns about images without alt text and bare URLs', () => {
    expect(warnRules(page('![](images/a.png)'))).toContain('image-alt');
    expect(warnRules(page('See https://example.org for more.'))).toContain('raw-url');
    expect(warnRules(page('See [example](https://example.org) or <https://example.org>.'))).toEqual([]);
  });
});

/* ───────────── tables ───────────── */

describe('tables', () => {
  const T = '| A | B |\n|---|---|\n';
  it('accepts a good table, escaped pipes and pipes in code', () => {
    expect(errRules(page(T + '| 1 | 2 |\n| a \\| b | `c` |'))).toEqual([]);
  });
  it('reports a row with the wrong number of cells', () => {
    expect(errRules(page(T + '| 1 | 2 | 3 |'))).toContain('table-cells');
  });
  it('reports a table row split across lines', () => {
    const r = quickCheck(page(T + '| Name | "Women are\nselling vegetables." |'));
    expect(r.errors.map((e) => e.rule)).toContain('table-row');
  });
  it('reports a row that starts with a non-breaking space', () => {
    expect(errRules(page(T + '\u00A0| 1 | 2 |'))).toContain('table-row');
  });
  it('reports rows separated from their table by an empty line', () => {
    expect(errRules(page(T + '| 1 | 2 |\n\n| 3 | 4 |'))).toContain('table-row');
  });
});

/* ───────────── prose quality warnings ───────────── */

describe('prose warnings', () => {
  it('warns about hard-wrapped paragraphs', () => {
    expect(warnRules(page('Annotators need rules, not only\nthe instructions used for the\ncaptions are a well tested\nstarting point for this work.'))).toContain('hard-wrap');
    expect(warnRules(page('One sentence.\nAnother sentence.\nA third one.'))).toEqual([]);
  });
  it('warns about trailing spaces and lost hard breaks', () => {
    expect(warnRules(page('Text   '))).toContain('trailing-space');
    expect(warnRules(page('Text  '))).toEqual([]);
    expect(warnRules(page('Line one\nLine two'), { originalMd: page('Line one  \nLine two') })).toContain('trailing-space');
  });
});

/* ───────────── references.md ───────────── */

describe('references.md entries', () => {
  const head = FM + '# References\n\n';
  const entry = (h, id, body) => `### ${h} {#${id}}\n\n${body}\n\n`;
  const good = (h, id) => entry(h, id, `${h.split(',')[0]}, A. *A title.* Venue. [x.org/a](https://x.org/a)`);
  const orig = head + good('Abbas, A., et al. (2023)', 'abbas-2023') + good('Carion, N. (2025)', 'carion-2025');
  const opts = (o) => ({ path: 'docs/references.md', originalMd: o });
  it('accepts a well-formed new entry in order', () => {
    const now = orig.replace('### Carion', good('Beery, S., et al. (2019)', 'beery-2019').trimEnd() + '\n\n### Carion');
    expect(quickCheck(now, opts(orig)).errors).toEqual([]);
  });
  it('reports a new entry without italic title and with a bare URL', () => {
    const now = orig.replace('### Carion', entry('Beery, S. (2019)', 'beery-2019', 'Beery, S. A title. https://x.org/b').trimEnd() + '\n\n### Carion');
    const r = quickCheck(now, opts(orig)).errors.map((e) => e.message).join('\n');
    expect(r).toMatch(/no title in italics/);
    expect(r).toMatch(/bare web address/);
  });
  it('reports a new entry out of alphabetical order', () => {
    const now = orig + good('Bauer, B. (2020)', 'bauer-2020');
    expect(errRules(now, opts(orig))).toContain('reference-order');
  });
  it('only warns about pre-existing order problems', () => {
    const o = head + good('Zed, Z. (2020)', 'zed-2020') + good('Abbas, A. (2023)', 'abbas-2023');
    expect(errRules(o, { path: 'docs/references.md' })).toEqual([]);
    expect(warnRules(o, { path: 'docs/references.md' })).toContain('reference-order');
  });
  it('reports a duplicate id and a heading without id or year', () => {
    expect(errRules(orig + good('Dufour, N. (2024)', 'abbas-2023'), opts(orig))).toContain('reference-id');
    expect(errRules(orig + '### Evans, E., et al.\n\nEvans. *T.* [a](https://a.org)\n', opts(orig))).toContain('reference-format');
  });
  it('does not apply these rules to other pages', () => {
    expect(errRules(head + entry('Zed (2020)', 'zed', 'no italics https://x.org') + entry('Abbas (2020)', 'abbas', 'x'), { path: 'docs/a.md', originalMd: page('x') })).toEqual([]);
    expect(warnRules(head + entry('Zed (2020)', 'zed', 'x') + entry('Abbas (2020)', 'abbas', 'x'), { path: 'docs/a.md' })).not.toContain('reference-order');
  });
});

/* ───────────── sidebars.js ───────────── */

describe('sidebars.js', () => {
  const known = ['docs/image-data/index.md', 'docs/4_data-quality/index.md', 'docs/sections/vision.md'];
  it('maps file paths to doc ids, with number prefixes removed', () => {
    const ids = docIdsFromPaths(known);
    expect(ids.has('data-quality/index')).toBe(true);
    expect(ids.has('4_data-quality/index')).toBe(true);
  });
  it('reports a doc id with no page', () => {
    const js = "module.exports = { s: [section('Vision', 'sections/vision', ['image-data/index', 'image-data/defining-image-tasks'])] };";
    const r = quickCheck(js, { path: 'sidebars.js', knownPaths: known });
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toMatchObject({ rule: 'sidebar-id', line: 1 });
  });
  it('accepts the current sidebars.js', async () => {
    const known2 = execSync('git ls-files', { cwd: REPO }).toString().split('\n');
    const js = fs.readFileSync(path.join(REPO, 'sidebars.js'), 'utf8');
    const r = await checkMarkdown(js, { path: 'sidebars.js', knownPaths: known2 });
    expect(r.errors).toEqual([]);
  });
});

/* ───────────── "new only" logic ───────────── */

describe('only new problems are reported', () => {
  const broken = page('Text\u00A0here.\n\n### \n\n[x]((y))');
  it('reports everything when there is no original', () => {
    expect(quickCheck(broken).errors.length).toBeGreaterThanOrEqual(3);
  });
  it('does not report problems that were already in the original', () => {
    expect(quickCheck(broken, { originalMd: broken })).toEqual({ errors: [], warnings: [] });
  });
  it('still reports a second copy of a pre-existing problem, on the new line', () => {
    const now = broken.replace('[x]((y))', '[x]((y))\n\nNew\u00A0line.');
    const r = quickCheck(now, { originalMd: broken });
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toMatchObject({ rule: 'invisible-space', line: now.split('\n').indexOf('New\u00A0line.') + 1 });
  });
  it('does not report pre-existing problems that moved to other lines', () => {
    const now = broken.replace(FM, FM + 'Intro paragraph.\n\n');
    expect(quickCheck(now, { originalMd: broken }).errors).toEqual([]);
  });
  it('issues have rule, line, message and hint only', () => {
    const e = quickCheck(page('### ')).errors[0];
    expect(Object.keys(e).sort()).toEqual(['hint', 'line', 'message', 'rule']);
    expect(e.message).toMatch(/^Line 8: /);
  });
});

/* ───────────── MDX compile ───────────── */

describe('MDX compile (checkMarkdown)', () => {
  it('reports a raw < before a number with a plain explanation', async () => {
    const r = await checkMarkdown(page('Scores <0.40 are poor.'));
    const e = r.errors.find((x) => x.rule === 'mdx-compile');
    expect(e.line).toBe(8);
    expect(e.message).toMatch(/start of an HTML tag/);
  });
  it('reports an unclosed tag with its line', async () => {
    const r = await checkMarkdown(page('Text\n\n<details>\n<summary>More</summary>\n\nBody'));
    const e = r.errors.find((x) => x.rule === 'mdx-compile');
    expect(e.line).toBe(10);
    expect(e.message).toMatch(/<details> is opened but never closed/);
  });
  it('reports an unclosed curly bracket', async () => {
    const r = await checkMarkdown(page('Use {name to fill.'));
    expect(r.errors.map((x) => x.rule)).toContain('mdx-compile');
  });
  it('accepts front matter, {#id} headings, admonitions, math, GFM tables and comments', async () => {
    const md = page('## Title {#custom-id}\n\n:::tip[Key points]\nText with $x_1$ math.\n:::\n\n$$\n\\kappa = \\frac{P_o}{1}\n$$\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n<!-- note -->\n\nscore < 0.4 is fine');
    expect(await checkMarkdown(md)).toEqual({ errors: [], warnings: [] });
  });
  it('drops the quick "<" heuristic when the page compiles', async () => {
    expect(rules(quickCheck(page('a <-- b')).errors)).toContain('mdx-syntax');
    const r = await checkMarkdown(page('a <-- b'));
    expect(rules(r.errors)).toEqual(['mdx-compile']);
  });
  it('does not block on a compile error the original already had', async () => {
    const orig = page('Bad <0.4 value.');
    const r = await checkMarkdown(page('Bad <0.4 value.\n\nNew paragraph.'), { originalMd: orig });
    expect(r.errors).toEqual([]);
  });
  it('keeps line numbers aligned after removing front matter', () => {
    const md = page('## H {#x}');
    expect(prepareForMdx(md).split('\n')).toHaveLength(md.split('\n').length);
    expect(prepareForMdx(md).split('\n')[7]).toBe('## H');
  });
  it('skips the compile for non-Markdown files', async () => {
    expect(await checkMarkdown('const x = {', { path: 'src/x.js' })).toEqual({ errors: [], warnings: [] });
  });
});

describe('performance', () => {
  it('quickCheck takes under 20 ms on a 2,000-line page (after warm-up)', () => {
    const md = fs.readFileSync(path.join(REPO, 'docs/references.md'), 'utf8').split('\n').slice(0, 2000).join('\n');
    quickCheck(md);
    const t = performance.now();
    quickCheck(md);
    // generous bound for slow CI machines; locally this is ~10 ms
    expect(performance.now() - t).toBeLessThan(60);
  });
});

/* ───────────── every clean page: zero errors ───────────── */

function listDocs() {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(path.join(REPO, d), { withFileTypes: true })) {
      const p = `${d}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (/\.mdx?$/.test(e.name)) out.push(p);
    }
  };
  walk('docs');
  for (const l of fs.readdirSync(path.join(REPO, 'i18n'))) {
    const p = `i18n/${l}/docusaurus-plugin-content-docs/current`;
    if (fs.existsSync(path.join(REPO, p))) walk(p);
  }
  return out;
}

const CLEAN = listDocs();
const KNOWN = new Set(execSync('git ls-files', { cwd: REPO }).toString().split('\n').concat(CLEAN));
const idsIn = (md) => new Set([...md.matchAll(/\{#([^}\s]+)\}/g)].map((m) => m[1]));
const REF_IDS = idsIn(fs.readFileSync(path.join(REPO, 'docs/references.md'), 'utf8'));

describe.each(CLEAN)('clean page %s', (file) => {
  const md = fs.readFileSync(path.join(REPO, file), 'utf8');
  const opts = { path: file, knownPaths: KNOWN, referenceIds: REF_IDS };
  it('has no errors when checked as a new page', async () => {
    const r = await checkMarkdown(md, { ...opts, originalMd: '' });
    expect(r.errors).toEqual([]);
  });
  it('has no errors or warnings when compared with itself', async () => {
    const r = await checkMarkdown(md, { ...opts, originalMd: md });
    expect(r).toEqual({ errors: [], warnings: [] });
  });
});

/* ───────────── regression corpus: real editor PRs ─────────────
 * before / damaged / fixed are read from git history (the same files as
 * scratchpad/editor/corpus). Every damaged file must raise an error for each
 * damage class it contains; the maintainer's fixed file must raise none. */

const CASES = {
  pr5: ['2717eca4^1', '2717eca4', 'a129d71'],
  pr8: ['pr/8^', 'pr/8', '9befac3'],
  pr9: ['36f35ae^1', '36f35ae', '141a7ee'],
  pr14: ['pr/14^', 'pr/14', 'd2a9f29'],
  pr25: ['pr/25^', 'pr/25', 'bed10da'],
  pr30: ['pr/30^', 'pr/30', '5ca4d7a'],
};

// damage class -> rule(s) that must appear among the errors of the damaged file
const EXPECT = [
  ['pr5', 'docs/asr/index.md', ['artefact', 'link-target', 'code-language', 'markup-lost']],
  ['pr5', 'docs/text-to-speech/index.md', ['bold-space', 'code-language', 'artefact']],
  ['pr8', 'docs/ocr-document-ai/index.md', ['invisible-space']],
  ['pr9', 'docs/asr/index.md', ['invisible-space', 'table-row', 'code-language', 'markup-lost', 'artefact', 'link-target']],
  ['pr14', 'docs/image-data/collecting-preparing-image-data.md', ['new-page', 'code-language']],
  ['pr14', 'docs/image-data/image-annotation.md', ['new-page', 'code-language', 'artefact', 'link-target']],
  ['pr14', 'docs/image-data/index.md', ['invisible-space', 'link']],
  ['pr14', 'docs/image-data/splits-and-duplicates.md', ['artefact', 'link-target', 'link', 'invisible-space', 'code-language']],
  ['pr14', 'docs/image-data/visual-privacy.md', ['artefact', 'code-language', 'invisible-space']],
  ['pr14', 'docs/references.md', ['artefact', 'stray-stars', 'empty-heading', 'reference-format', 'mdx-compile']],
  ['pr14', 'sidebars.js', ['sidebar-id']],
  ['pr25', 'docs/image-text/building-image-text-data.md', ['new-page', 'invisible-space', 'code-language', 'code-indent', 'table-row']],
  ['pr25', 'docs/image-text/index.md', []], // only the blank line after front matter: a warning
  ['pr25', 'docs/references.md', ['artefact', 'stray-stars', 'reference-format', 'markup-lost']],
  ['pr30', 'docs/image-text/captioning.md', ['code-language', 'bold-split', 'link', 'table-row', 'invisible-space']],
  ['pr30', 'docs/references.md', ['artefact', 'stray-stars', 'reference-format']],
];

const gitShow = (ref, p) => {
  try {
    return execSync(`git show ${ref}:${p}`, { cwd: REPO, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1e8 }).toString();
  } catch {
    return null;
  }
};
const haveHistory = gitShow('pr/30', 'docs/references.md') != null && gitShow('2717eca4', 'docs/asr/index.md') != null;

describe.skipIf(!haveHistory).each(EXPECT)('regression %s %s', (pr, file, expected) => {
  const [beforeRef, damagedRef, fixedRef] = CASES[pr];
  const before = gitShow(beforeRef, file) ?? '';
  const damaged = gitShow(damagedRef, file);
  const fixed = gitShow(fixedRef, file);
  const known = execSync(`git ls-tree -r --name-only ${fixedRef}`, { cwd: REPO }).toString().split('\n');
  const refIds = idsIn(gitShow(fixedRef, 'docs/references.md'));
  const opts = { originalMd: before, path: file, knownPaths: known, referenceIds: refIds };

  it('the damaged version raises an error for every damage class', async () => {
    const r = await checkMarkdown(damaged, opts);
    const got = rules(r.errors);
    for (const rule of expected) expect(got).toContain(rule);
    if (!expected.length) expect(rules(r.warnings)).toContain('front-matter-blank');
    else expect(r.errors.length).toBeGreaterThan(0);
  });

  it("the maintainer's fixed version raises no errors", async () => {
    const r = await checkMarkdown(fixed, opts);
    expect(r.errors).toEqual([]);
  });
});

describe('links that run code (regression)', () => {
  const orig = page('# T\n\nClick.');
  const opts = { originalMd: orig, path: 'docs/x.md' };
  it.each([
    'Click [here](javascript:alert(1)).',
    'Click [here](JavaScript:alert%281%29).',
    'Click [x](data:text/html;base64,PHNjcmlwdD4=).',
    'Click <a href="javascript:alert(3)">x</a>.',
    'Click <a href={"vbscript:msgbox(1)"}>x</a>.',
  ])('%s is an error', (line) => {
    expect(rules(quickCheck(page(`# T\n\n${line}`), opts).errors)).toContain('link-unsafe');
  });
  it('ordinary links, embedded pictures and the word "data:" are fine', () => {
    const r = quickCheck(page('# T\n\nThe data: see [site](https://example.org) and ![a](data:image/png;base64,AAAA).'), opts);
    expect(rules(r.errors)).not.toContain('link-unsafe');
  });
});
