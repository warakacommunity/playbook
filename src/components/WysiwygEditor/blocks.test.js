// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  codeSource, parseCodeSource, calloutSource, parseCalloutSource, tableSource, parseTableSource,
  imageSource, parseImageSource, videoSource, parseVideoSource, detailsSource, parseDetailsSource,
  DIVIDER_SOURCE, citationMarkdown, citationHtml, validateCitation, refPathFor, suggestRefId,
  validateUrl, stripLinkWrappers, describeCard, generateFromFields, emptyFields, skeletonHtml,
  skeletonMarkdown, filterItems, INSERT_ITEMS, mdxSafeText,
} from './blocks.js';
import { splitBlocks } from '../../utils/mdBlocks.js';
import { mdToHtml, htmlToMd, htmlToMdBody, renderCard, decodeSrc, splitFrontmatter } from '../../utils/markdown.js';

const ROOT = resolve(__dirname, '../../..');
const doc = p => splitFrontmatter(readFileSync(resolve(ROOT, p), 'utf8')).content;
const blocksOf = p => splitBlocks(doc(p)).blocks;

/** a card inserted after an untouched paragraph, then saved */
function saveWithCard(src) {
  const d = document.createElement('div');
  d.innerHTML = mdToHtml('Intro paragraph.\n');
  const t = document.createElement('template');
  t.innerHTML = renderCard(src);
  const card = t.content.firstElementChild;
  // the editor moves the page-end marker to the new last block
  const first = d.firstElementChild;
  first.removeAttribute('data-eof');
  first.setAttribute('data-gap', '\n\n');
  card.setAttribute('data-eof', '1');
  card.setAttribute('data-gap', '\n');
  d.appendChild(card);
  return d.innerHTML;
}

function roundTrips(src, kind) {
  const html = renderCard(src);
  expect(html).toContain(`data-kind="${kind}"`);
  expect(html).toContain('contenteditable="false"');
  // card alone
  expect(htmlToMd(html)).toBe(src);
  expect(htmlToMdBody(html)).toBe(src + '\n');
  // after a paragraph, byte-identical page
  expect(htmlToMdBody(saveWithCard(src))).toBe(`Intro paragraph.\n\n${src}\n`);
  // reopening the saved page gives the same card back
  if (kind !== 'other') {
    const d = document.createElement('div');
    d.innerHTML = mdToHtml(`Intro paragraph.\n\n${src}\n`);
    const card = d.querySelector('.md-card');
    expect(card.getAttribute('data-kind')).toBe(kind);
    expect(decodeSrc(card.getAttribute('data-md'))).toBe(src);
  }
}

describe('code block source', () => {
  it('generates a fence with language and title', () => {
    const s = codeSource({ language: 'python', title: 'x.py', code: 'print(1)\n' });
    expect(s).toBe('```python title="x.py"\nprint(1)\n```');
    roundTrips(s, 'code');
  });
  it('plain fence, json, other language, empty code', () => {
    expect(codeSource({ code: 'a' })).toBe('```\na\n```');
    expect(codeSource({ language: 'json', code: '{\n  "a": 1\n}' })).toBe('```json\n{\n  "a": 1\n}\n```');
    expect(codeSource({ language: 'r lang', code: 'x' })).toBe('```r-lang\nx\n```');
    expect(codeSource({ language: 'bash' })).toBe('```bash\n```');
    roundTrips(codeSource({ language: 'json', code: '{\n    "deep": [1, 2]\n}' }), 'code');
  });
  it('keeps indentation, tabs and nbsp-free code; lengthens the fence around inner fences', () => {
    const s = codeSource({ language: 'markdown', code: 'text\n```python\nx\n```\n' });
    expect(s).toBe('````markdown\ntext\n```python\nx\n```\n````');
    roundTrips(s, 'code');
    expect(codeSource({ code: 'a b\r\n\tc' })).toBe('```\na b\n\tc\n```');
  });
  it('parses the real python title block of selecting-an-llm.md and regenerates it exactly', () => {
    const b = blocksOf('docs/7_llm-assisted-task/selecting-an-llm.md').find(x => x.kind === 'code' && x.src.includes('title="tokenization_tax.py"'));
    const f = parseCodeSource(b.src);
    expect(f.language).toBe('python');
    expect(f.title).toBe('tokenization_tax.py');
    expect(f.code.startsWith('from transformers import AutoTokenizer')).toBe(true);
    const d = describeCard('code', b.src);
    expect(d.type).toBe('code');
    expect(d.chip).toBe('Code · python · tokenization_tax.py');
    expect(d.fields.lang).toBe('python');
    expect(generateFromFields('code', d.fields)).toBe(b.src);
  });
  it('maps unknown languages to "other"', () => {
    const d = describeCard('code', '```r\nx <- 1\n```');
    expect(d.fields.lang).toBe('other');
    expect(d.fields.otherLang).toBe('r');
    expect(generateFromFields('code', d.fields)).toBe('```r\nx <- 1\n```');
    const n = describeCard('code', '```\nplain\n```');
    expect(n.fields.lang).toBe('');
    expect(generateFromFields('code', n.fields)).toBe('```\nplain\n```');
  });
});

describe('callout source', () => {
  it('key points with bullets', () => {
    const s = calloutSource({ kind: 'keypoints', title: '', body: 'First point\n\n- Second point\n  Third point  ', bullets: true });
    expect(s).toBe(':::tip[Key points]\n\n- First point\n- Second point\n- Third point\n\n:::');
    roundTrips(s, 'admonition');
  });
  it('each type, optional title, free body', () => {
    expect(calloutSource({ kind: 'note', body: 'Hello.' })).toBe(':::note\n\nHello.\n\n:::');
    expect(calloutSource({ kind: 'warning', title: 'Be [careful]', body: 'x' })).toBe(':::warning[Be careful]\n\nx\n\n:::');
    expect(calloutSource({ kind: 'danger', body: '' })).toBe(':::danger\n\n:::');
    expect(calloutSource({ kind: 'info', body: '\n\nPara one.\n\nPara two.\n\n' })).toBe(':::info\n\nPara one.\n\nPara two.\n\n:::');
    expect(calloutSource({ kind: 'tip', title: 'Tip title', body: 'a' })).toBe(':::tip[Tip title]\n\na\n\n:::');
    for (const k of ['note', 'warning', 'danger', 'info', 'tip', 'caution']) roundTrips(calloutSource({ kind: k, title: 'T', body: 'Body text.' }), 'admonition');
  });
  it('parses the real :::tip[Key points] of dialogue.md and regenerates it exactly', () => {
    const b = blocksOf('docs/text-generation/dialogue.md').find(x => x.src.startsWith(':::tip[Key points]'));
    const f = parseCalloutSource(b.src);
    expect(f.kind).toBe('keypoints');
    expect(f.title).toBe('Key points');
    expect(f.bullets).toBe(true);
    expect(f.body.split('\n')[0]).toBe('Store each conversation as an ordered list of turns with pseudonymous speaker roles.');
    expect(calloutSource(f)).toBe(b.src);
    expect(describeCard('admonition', b.src).chip).toBe('Callout · Key points');
  });
  it('nested or unusual directives go to the raw dialog', () => {
    expect(parseCalloutSource('::::note\n\n:::tip\nx\n:::\n\n::::')).toBe(null);
    expect(describeCard('admonition', ':::note Some title\n\nx\n\n:::').type).toBe('raw');
  });
});

describe('table source', () => {
  it('generates a header row, a delimiter and body rows; escapes pipes', () => {
    const s = tableSource({ rows: [['Name', 'Value'], ['a|b', '`x|y`'], ['', 'z']] });
    expect(s).toBe('| Name | Value |\n|---|---|\n| a\\|b | `x\\|y` |\n|  | z |');
    roundTrips(s, 'table');
    const back = parseTableSource(s);
    expect(back.rows).toEqual([['Name', 'Value'], ['a|b', '`x|y`'], ['', 'z']]);
  });
  it('alignment and ragged rows', () => {
    const s = tableSource({ rows: [['A', 'B', 'C'], ['1']], align: ['left', 'center', 'right'] });
    expect(s).toBe('| A | B | C |\n|:---|:---:|---:|\n| 1 |  |  |');
    expect(parseTableSource(s).align).toEqual(['left', 'center', 'right']);
    roundTrips(s, 'table');
  });
  it('cells never break across lines', () => {
    expect(tableSource({ rows: [['a\nb', 'c d']] })).toBe('| a b | c d |\n|---|---|');
  });
  it('parses the real relations.md table with backticks in cells and regenerates it exactly', () => {
    const b = blocksOf('docs/sequence-labelling/relations.md').find(x => x.kind === 'table' && x.src.includes('`child_of`'));
    const f = parseTableSource(b.src);
    expect(f.rows[0]).toEqual(['Relation', 'Head', 'Tail', 'Example']);
    expect(f.rows[1]).toEqual(['`child_of`', 'PER', 'PER', 'Amina → Juma']);
    expect(tableSource(f)).toBe(b.src);
    const d = describeCard('table', b.src);
    expect(d.chip).toBe(`Table ${f.rows.length - 1}×4`);
  });
});

describe('image, video, details, divider', () => {
  it('image with alt and caption', () => {
    const s = imageSource({ url: 'images/qa types.svg', alt: 'QA [types]', caption: 'Three *forms* of {QA}' });
    expect(s).toBe('![QA types](images/qa%20types.svg)\n\n*Three \\*forms\\* of \\{QA\\}*');
    roundTrips(s, 'other');
    expect(parseImageSource(s)).toEqual({ url: 'images/qa%20types.svg', alt: 'QA types', caption: 'Three *forms* of {QA}' });
    expect(imageSource({ url: 'https://x.org/a.png', alt: 'A' })).toBe('![A](https://x.org/a.png)');
    expect(describeCard('other', '![A](https://x.org/a.png)').type).toBe('image');
  });
  it('video embeds', () => {
    const y = videoSource({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });
    expect(y).toBe(`<iframe width="560" height="315" src="https://www.youtube.com/embed/dQw4w9WgXcQ" frameBorder="0" allowFullScreen style={{maxWidth: '100%'}}></iframe>`);
    roundTrips(y, 'html');
    expect(parseVideoSource(y)).toEqual({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });
    expect(videoSource({ url: 'https://vimeo.com/123' })).toContain('player.vimeo.com/video/123');
    expect(videoSource({ url: 'https://x.org/a.mp4' })).toBe(`<video src="https://x.org/a.mp4" controls style={{maxWidth: '100%', height: 'auto'}}></video>`);
  });
  it('collapsible section', () => {
    const s = detailsSource({ summary: 'More <info> {here}', body: '- a\n- b' });
    expect(s).toBe('<details>\n<summary>More &lt;info&gt; &#123;here&#125;</summary>\n\n- a\n- b\n\n</details>');
    roundTrips(s, 'details');
    expect(parseDetailsSource(s)).toEqual({ summary: 'More <info> {here}', body: '- a\n- b' });
    expect(detailsSource({ summary: '', body: '' })).toBe('<details>\n<summary>Details</summary>\n\n</details>');
  });
  it('parses the real <details> block of gesture.md and regenerates it exactly', () => {
    const b = blocksOf('docs/sign-language-video/gesture.md').find(x => x.src.startsWith('<details>'));
    const f = parseDetailsSource(b.src);
    expect(f.summary).toBe('Additional references');
    expect(f.body.startsWith('- [Bertasius et al., 2021](../references.md#bertasius-2021)')).toBe(true);
    expect(detailsSource(f)).toBe(b.src);
    expect(describeCard('details', b.src).chip).toBe('Collapsible · Additional references');
  });
  it('divider', () => {
    expect(DIVIDER_SOURCE).toBe('---');
    roundTrips(DIVIDER_SOURCE, 'other');
    expect(describeCard('other', '---').type).toBe('divider');
  });
  it('other kinds open the raw dialog', () => {
    expect(describeCard('import', "import X from '@site/x';").type).toBe('raw');
    expect(describeCard('math', '$$\nx\n$$').chip).toBe('Math');
    expect(describeCard('html', '<ChapterMap />').chip).toBe('HTML / component');
  });
  it('emptyFields generate valid sources', () => {
    for (const t of ['code', 'callout', 'table', 'details']) {
      const s = generateFromFields(t, emptyFields(t));
      expect(s.length).toBeGreaterThan(3);
    }
    expect(generateFromFields('table', emptyFields('table'))).toBe('|  |  |  |\n|---|---|---|\n|  |  |  |\n|  |  |  |');
  });
});

describe('citation', () => {
  const f = { surname: 'Chen', second: '', etAl: true, year: '2015', id: 'chen-2015-coco-captions' };
  it('markdown and editor html serialise to the same text', () => {
    expect(citationMarkdown(f)).toBe('([Chen et al., 2015](../references.md#chen-2015-coco-captions))');
    const html = `<p>As shown before ${citationHtml(f)}.</p>`;
    expect(htmlToMd(html)).toBe('As shown before ([Chen et al., 2015](../references.md#chen-2015-coco-captions)).');
    expect(citationMarkdown({ ...f, etAl: false, second: 'Lee' }, './references.md')).toBe('([Chen and Lee, 2015](./references.md#chen-2015-coco-captions))');
    expect(citationMarkdown({ ...f, etAl: false })).toBe('([Chen, 2015](../references.md#chen-2015-coco-captions))');
  });
  it('validates ids and years', () => {
    expect(validateCitation(f).ok).toBe(true);
    expect(validateCitation({ ...f, id: 'Chen 2015' }).errors.id).toMatch(/lowercase/);
    expect(validateCitation({ ...f, id: '#chen' }).ok).toBe(false);
    expect(validateCitation({ ...f, year: '15' }).errors.year).toBeTruthy();
    expect(validateCitation({ ...f, surname: '[Chen' }).errors.surname).toBeTruthy();
    expect(validateCitation(f, ['other-id']).warnings.id).toMatch(/No reference/);
    expect(suggestRefId('Doğruöz', '2021')).toBe('dogruoz-2021');
  });
  it('relative path to references.md', () => {
    expect(refPathFor('docs/asr/index.md')).toBe('../references.md');
    expect(refPathFor('docs/glossary.md')).toBe('./references.md');
    expect(refPathFor('docs/a/b/c.md')).toBe('../../references.md');
    expect(refPathFor('i18n/fr/docusaurus-plugin-content-docs/current/asr/index.md')).toBe('../references.md');
    expect(refPathFor('')).toBe('../references.md');
  });
});

describe('link validation', () => {
  const lv = u => validateUrl(u).level;
  it('accepts web addresses, relative paths, anchors and mail', () => {
    expect(lv('https://example.org/a_(b)')).toBe('ok');
    expect(lv('http://localhost:3000')).toBe('ok');
    expect(lv('../2_data-collection/8_data-provenance-traceability.md#x')).toBe('ok');
    expect(lv('./references.md#chen-2015')).toBe('ok');
    expect(lv('#key-points')).toBe('ok');
    expect(lv('mailto:a@b.org')).toBe('ok');
  });
  it('rejects doubled brackets ((url)) with a fix', () => {
    const v = validateUrl('((../references.md#chen-2015-coco-captions))');
    expect(v.level).toBe('error');
    expect(v.fix).toBe('../references.md#chen-2015-coco-captions');
    expect(validateUrl('(https://x.org)').fix).toBe('https://x.org');
    expect(validateUrl('<https://x.org>').fix).toBe('https://x.org');
    expect(validateUrl('https://x.org)').fix).toBe('https://x.org');
  });
  it('rejects a whole markdown link [x](url)) and offers the address and text', () => {
    const v = validateUrl('[Chen et al., 2015](../references.md#chen-2015))');
    expect(v.level).toBe('error');
    expect(v.fix).toBe('../references.md#chen-2015');
    expect(v.text).toBe('Chen et al., 2015');
  });
  it('rejects spaces, scripts, MDX characters and broken anchors', () => {
    expect(validateUrl('https://x.org/a b').level).toBe('error');
    expect(validateUrl('https://x.org/a b').fix).toBe('https://x.org/a%20b');
    expect(lv('javascript:alert(1)')).toBe('error');
    expect(lv('https://x.org/{a}')).toBe('error');
    expect(lv('#Key points')).toBe('error');
    expect(lv('#key.points')).toBe('error');
    expect(lv('https:/x')).toBe('error');
    expect(lv('')).toBe('error');
  });
  it('warns about other forms and offers fixes', () => {
    expect(validateUrl('www.masakhane.io').fix).toBe('https://www.masakhane.io');
    expect(validateUrl('masakhane.io/about').fix).toBe('https://masakhane.io/about');
    expect(validateUrl('page.md').fix).toBe('./page.md');
    expect(lv('/docs/asr')).toBe('warn');
    expect(lv('just some words')).toBe('error');
    expect(lv('label')).toBe('warn');
    expect(validateUrl('https://x.org/a.').level).toBe('warn');
  });
  it('stripLinkWrappers keeps balanced parentheses', () => {
    expect(stripLinkWrappers('https://en.wikipedia.org/wiki/A_(b)')).toBe('https://en.wikipedia.org/wiki/A_(b)');
    expect(stripLinkWrappers('[(https://x.org)]')).toBe('https://x.org');
  });
});

describe('templates and catalogue', () => {
  it('model card skeleton is editable headings + paragraphs that serialise to markdown', () => {
    const html = skeletonHtml('modelcard');
    expect(html).not.toContain('data-md');
    expect(html.startsWith('<h2>Model card: model name</h2><p>')).toBe(true);
    expect(htmlToMd(html)).toBe(skeletonMarkdown('modelcard'));
    expect(skeletonMarkdown('modelcard')).toContain('### 4. Evaluation');
    expect(htmlToMd(skeletonHtml('datasetcard'))).toBe(skeletonMarkdown('datasetcard'));
    expect(skeletonMarkdown('datasetcard')).toContain('### 3. Collection process');
  });
  it('every insert item has a label, description, icon and colour; filter works', () => {
    for (const it of INSERT_ITEMS) expect(it.label && it.desc && it.icon && it.color && it.kind).toBeTruthy();
    expect(filterItems('warn').map(i => i.id)).toContain('callout');
    expect(filterItems('tab').map(i => i.id)).toEqual(['table']);
    expect(filterItems('').length).toBe(INSERT_ITEMS.length);
  });
  it('mdxSafeText escapes braces and angle brackets', () => {
    expect(mdxSafeText('a {b} <c>')).toBe('a \\{b\\} \\<c>');
  });
});
