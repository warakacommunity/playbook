// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import {
  encodeSrc, decodeSrc, splitBlocks, parseList, renderInline, renderCard, joinPage,
} from './mdBlocks.js';
import { splitFrontmatter, mdToHtml, htmlToMd, htmlToMdBody } from './markdown.js';

/* helpers */
const dom = html => { const d = document.createElement('div'); d.innerHTML = html; return d; };
/** what a contentEditable keeps */
const ce = html => dom(html).innerHTML;
/** no-edit round trip of a whole page under the legacy caller formula */
const page = md => { const { frontmatter, content } = splitFrontmatter(md); return frontmatter + htmlToMd(ce(mdToHtml(content))) + '\n'; };
/** no-edit round trip with joinPage */
const pageExact = md => { const { frontmatter, content } = splitFrontmatter(md); return joinPage(frontmatter, htmlToMdBody(ce(mdToHtml(content)))); };
/** forces every editable block to be re-serialised (as if every block had been edited) */
const reser = md => {
  const d = dom(mdToHtml(md));
  d.querySelectorAll('[data-md]').forEach(e => {
    if (!e.classList.contains('md-card') && !e.classList.contains('md-inline') && e.tagName !== 'BR') e.removeAttribute('data-md');
  });
  return htmlToMd(d.innerHTML);
};
const kinds = md => splitBlocks(md).blocks.map(b => b.kind);
const top = md => Array.from(dom(mdToHtml(md)).children);

/* ── encoding ─────────────────────────────────────────────────────────── */

describe('encodeSrc / decodeSrc', () => {
  it('round-trips ASCII', () => expect(decodeSrc(encodeSrc('# Hi `x_y`'))).toBe('# Hi `x_y`'));
  it('round-trips UTF-8 (Amharic, emoji, nbsp)', () => {
    const s = 'ሰላም ɗaukar 🎉 a b';
    expect(decodeSrc(encodeSrc(s))).toBe(s);
  });
  it('produces attribute-safe base64', () => expect(encodeSrc('<"&>')).toMatch(/^[A-Za-z0-9+/=]+$/));
  it('decodes empty / bad input to empty string', () => {
    expect(decodeSrc('')).toBe('');
    expect(decodeSrc(null)).toBe('');
  });
  it('handles large strings', () => {
    const s = 'x'.repeat(100000) + 'é';
    expect(decodeSrc(encodeSrc(s))).toBe(s);
  });
});

/* ── block splitter ───────────────────────────────────────────────────── */

describe('splitBlocks', () => {
  it('splits paragraphs and records gaps', () => {
    const { blocks } = splitBlocks('a\nb\n\n\nc\n');
    expect(blocks.map(b => [b.kind, b.src, b.gap])).toEqual([['paragraph', 'a\nb', '\n\n\n'], ['paragraph', 'c', '\n']]);
  });
  it('records leading blank lines as lead', () => expect(splitBlocks('\n\nx').lead).toBe('\n\n'));
  it('reconstructs the input exactly', () => {
    const md = '\n# T {#t}\ntext  \nmore\n\n- a\n  - b\n\n```js title="x.js"\nlet a = 1;\n```\n\n\n| a | b |\n|---|---|\n| 1 | 2 |\n';
    const { lead, blocks } = splitBlocks(md);
    expect(lead + blocks.map(b => b.src + b.gap).join('')).toBe(md);
  });
  it('recognises ATX headings with ids', () => expect(kinds('## Hello {#hi}\ntext')).toEqual(['heading', 'paragraph']));
  it('recognises setext headings', () => expect(kinds('Title\n=====\n\nx')).toEqual(['heading', 'paragraph']));
  it('recognises fenced code with ``` and ~~~', () => {
    expect(kinds('```py\nx\n```\n~~~\ny\n~~~')).toEqual(['code', 'code']);
  });
  it('keeps blank lines inside code fences in one block', () => {
    const { blocks } = splitBlocks('```\na\n\n\nb\n```\nafter');
    expect(blocks[0].src).toBe('```\na\n\n\nb\n```');
  });
  it('treats an unterminated fence as running to the end', () => expect(kinds('```\nx\n\ny')).toEqual(['code']));
  it('recognises admonitions, including nested ones and fences inside', () => {
    const md = ':::tip[Title]\ntext\n\n::::note\ninner\n::::\n\n```\n:::\n```\n:::\n\nafter';
    const { blocks } = splitBlocks(md);
    expect(blocks.map(b => b.kind)).toEqual(['admonition', 'paragraph']);
  });
  it('recognises GFM tables', () => expect(kinds('| a | b |\n|---|:-:|\n| 1 | 2 |\n\nx')).toEqual(['table', 'paragraph']));
  it('splits a table off a preceding paragraph line', () => expect(kinds('Intro:\n| a | b |\n|---|---|\n| 1 | 2 |')).toEqual(['paragraph', 'table']));
  it('recognises multi-line <details> with blank lines and fences', () => {
    const md = '<details>\n<summary>More</summary>\n\nSome *text*.\n\n```\n<not a tag\n```\n\n</details>\n\nafter';
    expect(kinds(md)).toEqual(['details', 'paragraph']);
  });
  it('recognises <picture> with JSX attributes containing > and braces', () => {
    const md = "<picture>\n  <source srcSet={useBaseUrl('/img/a.webp')} />\n  <img src={useBaseUrl('/img/a.png')} alt=\"x > y\" />\n</picture>\n\ntext";
    expect(kinds(md)).toEqual(['html', 'paragraph']);
  });
  it('recognises self-closing components and html comments', () => {
    expect(kinds('<ChapterMap />\n\n<!-- note\nmore -->\n\nx')).toEqual(['html', 'html', 'paragraph']);
  });
  it('recognises <div className> blocks', () => expect(kinds('<div className="decision-table">\n\n| a |\n|---|\n\n</div>')).toEqual(['html']));
  it('treats a line starting with an inline tag followed by text as a paragraph', () => {
    expect(kinds('<b>Note:</b> read this')).toEqual(['paragraph']);
  });
  it('recognises import/export lines', () => {
    expect(kinds("import A from '@site/a';\nimport B from 'b';\n\nexport const tree = {\n  a: 1,\n};\n\ntext")).toEqual(['import', 'import', 'paragraph']);
  });
  it('recognises $$ math blocks', () => expect(kinds('$$\nx_1 + y_2\n$$\n\ntext')).toEqual(['math', 'paragraph']));
  it('recognises thematic breaks', () => expect(kinds('a\n\n---\n\nb')).toEqual(['paragraph', 'hr', 'paragraph']));
  it('recognises {/* */} expression blocks', () => expect(kinds('{/* hidden\ncomment */}\n\nx')).toEqual(['expr', 'paragraph']));
  it('keeps a loose list with nested items and continuation lines together', () => {
    const md = '- a\n  continued\n\n- b\n  - nested\n    - deeper\n\nafter';
    expect(kinds(md)).toEqual(['list', 'paragraph']);
  });
  it('keeps an indented fence inside a list item in the list', () => {
    expect(kinds('1. step\n\n   ```bash\n   run\n   ```\n\n2. next\n\nafter')).toEqual(['list', 'paragraph']);
  });
  it('ends a list at a non-indented paragraph after a blank line', () => expect(kinds('- a\n- b\n\ntext')).toEqual(['list', 'paragraph']));
  it('splits when the list type changes', () => expect(kinds('- a\n- b\n1. c')).toEqual(['list', 'list']));
  it('lets a bullet list interrupt a paragraph', () => expect(kinds('Intro:\n- a\n- b')).toEqual(['paragraph', 'list']));
  it('does not let an ordered list starting at 5 interrupt a paragraph', () => expect(kinds('In\n5. x')).toEqual(['paragraph']));
  it('recognises blockquotes', () => expect(kinds('> a\n> b\n\nc')).toEqual(['blockquote', 'paragraph']));
});

describe('parseList', () => {
  it('keeps the start number and marker', () => {
    const L = parseList('4) four\n5) five');
    expect([L.ordered, L.start, L.marker, L.items.length]).toEqual([true, 4, ')', 2]);
  });
  it('dedents item content including nested lists', () => {
    const L = parseList('- a\n  - b\n    more');
    expect(L.items[0].src).toBe('a\n- b\n  more');
  });
  it('detects loose lists', () => {
    expect(parseList('- a\n\n- b').loose).toBe(true);
    expect(parseList('- a\n- b').loose).toBe(false);
  });
});

/* ── inline renderer ──────────────────────────────────────────────────── */

describe('renderInline', () => {
  it('escapes < > & in text', () => expect(renderInline('a < b && c > d')).toBe('a &lt; b &amp;&amp; c &gt; d'));
  it('escapes < inside code spans', () => expect(renderInline('`<your-username>`')).toBe('<code>&lt;your-username&gt;</code>'));
  it('never treats underscores in code as emphasis', () => expect(renderInline('`transfer_money` and `check_balance`')).toBe('<code>transfer_money</code> and <code>check_balance</code>'));
  it('never treats underscores inside link URLs as emphasis', () => {
    expect(renderInline('[A](./3_web-scraping.md) and [B](./4_apis.md)')).toBe('<a href="./3_web-scraping.md">A</a> and <a href="./4_apis.md">B</a>');
  });
  it('does not italicise snake_case', () => expect(renderInline('a snake_case_name here')).toBe('a snake_case_name here'));
  it('does not turn ____ blanks into emphasis', () => expect(renderInline('Name: ______ Date: ____')).toBe('Name: ______ Date: ____'));
  it('does not turn __main__ into bold text "main"', () => expect(renderInline('`__main__`')).toBe('<code>__main__</code>'));
  it('supports _em_ and __strong__ at word boundaries', () => expect(renderInline('_a_ __b__')).toBe('<em>a</em> <strong>b</strong>'));
  it('supports *em*, **strong** and nesting', () => expect(renderInline('**bold *it* end**')).toBe('<strong>bold <em>it</em> end</strong>'));
  it('handles links with balanced parentheses in the URL', () => {
    expect(renderInline('[w](https://en.wikipedia.org/wiki/Swahili_(language))')).toBe('<a href="https://en.wikipedia.org/wiki/Swahili_(language)">w</a>');
  });
  it('handles link titles', () => expect(renderInline('[a](b.md "T")')).toBe('<a href="b.md" title="T">a</a>'));
  it('renders images', () => expect(renderInline('![alt text](images/a_b.png)')).toBe('<img alt="alt text" src="images/a_b.png" style="max-width:100%;height:auto">'));
  it('renders linked images', () => expect(renderInline('[![a](i.png)](x.md)')).toContain('<a href="x.md"><img alt="a" src="i.png"'));
  it('renders bare URLs as links without emphasis inside', () => {
    expect(renderInline('see https://x.org/a_b_c/ now')).toBe('see <a href="https://x.org/a_b_c/" data-bare="1">https://x.org/a_b_c/</a> now');
  });
  it('protects inline math', () => expect(renderInline('$P_o - P_e$')).toContain('md-inline-math'));
  it('protects inline JSX/HTML tags as atoms', () => {
    const h = renderInline('a <span style={{color: "red"}}>b</span> c');
    expect(h).toContain('contenteditable="false"');
    expect(h).toContain('&lt;span style={{color: "red"}}&gt;');
  });
  it('protects {expressions}', () => expect(renderInline('x {props.y} z')).toContain('md-inline-expr'));
  it('turns two trailing spaces into a hard break', () => expect(renderInline('a  \nb')).toBe('a<br>\nb'));
  it('keeps a soft line break as a newline', () => expect(renderInline('a\nb')).toBe('a\nb'));
  it('decodes entities and escapes them again', () => expect(renderInline('a &amp; b &lt;c&gt;')).toBe('a &amp; b &lt;c&gt;'));
  it('treats backslash escapes as literal characters', () => expect(renderInline('\\*not em\\*')).toBe('*not em*'));
  it('handles double-backtick code containing a backtick', () => expect(renderInline('`` a`b ``')).toBe('<code>a`b</code>'));
  it('handles ~~strike~~', () => expect(renderInline('~~old~~ new')).toBe('<del>old</del> new'));
});

/* ── mdToHtml contract ────────────────────────────────────────────────── */

describe('mdToHtml block contract', () => {
  it('puts data-md and data-gap on every top-level element', () => {
    const els = top('# T\n\npara\n\n```js\nx\n```\n');
    expect(els).toHaveLength(3);
    for (const e of els) { expect(e.hasAttribute('data-md')).toBe(true); expect(e.hasAttribute('data-gap')).toBe(true); }
    expect(decodeSrc(els[2].getAttribute('data-md'))).toBe('```js\nx\n```');
    expect(els[0].getAttribute('data-gap')).toBe('\n\n');
  });
  it('keeps heading ids out of the visible text', () => {
    const [h] = top('## Hello world {#hello}');
    expect(h.textContent).toBe('Hello world');
    expect(h.getAttribute('data-heading-id')).toBe('hello');
  });
  it('renders protected cards for code, tables, admonitions, html, details, math, imports', () => {
    const md = '```py\nx\n```\n\n| a |\n|---|\n| 1 |\n\n:::tip\nhi\n:::\n\n<div>\nx\n</div>\n\n<details>\n<summary>S</summary>\n\nx\n\n</details>\n\n$$\nx\n$$\n\nimport A from "a";';
    const els = top(md);
    expect(els.map(e => e.getAttribute('data-kind'))).toEqual(['code', 'table', 'admonition', 'html', 'details', 'math', 'import']);
    for (const e of els) { expect(e.className).toBe('md-card'); expect(e.getAttribute('contenteditable')).toBe('false'); }
  });
  it('shows code safely escaped in the card preview', () => {
    const [c] = top('```html\n<script>alert(1)</script>\n```');
    expect(c.querySelector('script')).toBeNull();
    expect(c.querySelector('pre').textContent).toBe('<script>alert(1)</script>');
  });
  it('renders nested lists as nested ul/ol', () => {
    const [ul] = top('- a\n  - b\n    - c');
    expect(ul.querySelectorAll('ul').length).toBe(2);
  });
  it('keeps ordered list start numbers', () => expect(top('4. x\n5. y')[0].getAttribute('start')).toBe('4'));
  it('marks the last block with data-eof', () => {
    const els = top('a\n\nb\n');
    expect(els[1].hasAttribute('data-eof')).toBe(true);
    expect(els[1].getAttribute('data-gap')).toBe('\n');
  });
});

describe('renderCard', () => {
  it('detects the kind and carries the source', () => {
    const d = dom(renderCard('```json\n{"a": 1}\n```'));
    const c = d.firstElementChild;
    expect(c.getAttribute('data-kind')).toBe('code');
    expect(decodeSrc(c.getAttribute('data-md'))).toBe('```json\n{"a": 1}\n```');
    expect(c.getAttribute('data-gap')).toBe('\n\n');
  });
  it('detects admonitions and tables', () => {
    expect(dom(renderCard(':::warning[Careful]\nx\n:::')).firstElementChild.getAttribute('data-kind')).toBe('admonition');
    expect(dom(renderCard('| a |\n|---|\n| b |')).firstElementChild.getAttribute('data-kind')).toBe('table');
  });
  it('is emitted verbatim by htmlToMd when created by the UI', () => {
    const html = '<p>Intro</p>' + renderCard('```python title="a.py"\nprint(1)\n```') + '<p>After</p>';
    expect(htmlToMd(html)).toBe('Intro\n\n```python title="a.py"\nprint(1)\n```\n\nAfter');
  });
});

/* ── no-edit round trips ──────────────────────────────────────────────── */

describe('no-edit round trip is byte-identical', () => {
  const cases = {
    'front matter + blank line': '---\ntitle: T\n---\n\n# Title\n\nText.\n',
    'front matter without blank line': '---\ntitle: T\n---\n# Title\n',
    'no front matter': '# Title\n\nText.\n',
    'two trailing newlines': 'a\n\n',
    'code fence languages and titles': '```python title="local_share.py"\nx = 1\n```\n\n~~~json\n{ "a": [1,  2] }\n~~~\n',
    'underscores everywhere': 'See [A](../2_data-collection/8_data-provenance-traceability.md), `original_file`, snake_case and $P_o$.\n',
    'html placeholders in code': '```bash\ngit clone https://github.com/<your-username>/playbook.git\n```\n\nCopy to `docs/case-studies/<project-slug>.md`.\n',
    'jsx and details': "import X from '@site/src/X';\n\n<ChapterMap />\n\n<details>\n  <summary>More</summary>\n\n  Body\n\n</details>\n",
    'nested lists and hard breaks': '- **A** – text  \n- **B** – more  \n  - nested\n    - deeper\n\n1. one\n\n   ```\n   code\n   ```\n\n2. two\n',
    'ordered list continuing at 4': '1. a\n2. b\n3. c\n\n```\nx\n```\n\n4. d\n5. e\n',
    'blockquote with empty line': '> a\n>\n> b\n',
    'empty heading kept as is': '###\n\ntext\n',
    'tables with code and pipes': '| Field | Meaning |\n|---|---|\n| `text_origin` | `mt-post-edited` \\| human |\n',
    'nbsp in source': 'a b\n',
    'tabs and trailing spaces': 'a\t\tb   \n\n\tindented\n',
  };
  for (const [name, md] of Object.entries(cases)) {
    it(name, () => {
      expect(pageExact(md)).toBe(md);
      expect(page(md)).toBe(md);
    });
  }
  it('a page without a trailing newline is exact with joinPage', () => {
    const md = '---\na: 1\n---\n\nText';
    expect(pageExact(md)).toBe(md);
    expect(page(md)).toBe(md + '\n'); // legacy formula always adds one newline
  });
  it('splitFrontmatter keeps the blank line with the front matter', () => {
    expect(splitFrontmatter('---\na: 1\n---\n\n\nBody')).toEqual({ frontmatter: '---\na: 1\n---\n\n\n', content: 'Body' });
  });
});

/* ── serialiser rules (edited or new blocks) ──────────────────────────── */

describe('htmlToMd serialiser', () => {
  it('writes an unchanged block verbatim even if its markdown style is unusual', () => {
    const md = 'Some __strong__ and _em_ text  \nnext\n';
    expect(htmlToMd(ce(mdToHtml(md)))).toBe(md.slice(0, -1));
  });
  it('re-serialises a block whose content changed (Enter-split clones data-md)', () => {
    const [p] = top('Hello world');
    const clone = p.cloneNode(true);
    p.textContent = 'Hello';
    clone.textContent = 'world';
    expect(htmlToMd(p.outerHTML + clone.outerHTML)).toBe('Hello\n\nworld');
  });
  it('keeps untouched neighbours byte-identical when one block is edited', () => {
    const md = 'A __x__ one\n\nB _y_ two\n\nC three\n';
    const d = dom(mdToHtml(md));
    d.children[1].appendChild(document.createTextNode(' more'));
    expect(htmlToMd(d.innerHTML)).toBe('A __x__ one\n\nB *y* two more\n\nC three');
  });
  it('moves spaces out of emphasis markers', () => {
    expect(htmlToMd('<p><strong>x </strong>y</p>')).toBe('**x** y');
    expect(htmlToMd('<p>a<em> b</em></p>')).toBe('a *b*');
  });
  it('drops empty emphasis', () => expect(htmlToMd('<p>a<strong> </strong>b</p>')).toBe('a b'));
  it('chooses a backtick fence longer than any run inside code', () => {
    expect(htmlToMd('<p><code>a`b</code></p>')).toBe('``a`b``');
    expect(htmlToMd('<p><code>`x</code></p>')).toBe('`` `x ``');
  });
  it('keeps < and underscores inside inline code', () => expect(htmlToMd('<p><code>&lt;a_b&gt;</code></p>')).toBe('`<a_b>`'));
  it('writes link hrefs exactly, never touched by emphasis', () => {
    expect(htmlToMd('<p><a href="../2_data-collection/8_data_x.md">see</a> and <a href="./4_b.md">b</a></p>'))
      .toBe('[see](../2_data-collection/8_data_x.md) and [b](./4_b.md)');
  });
  it('escapes unbalanced parentheses in hrefs and wraps hrefs with spaces', () => {
    expect(htmlToMd('<p><a href="a(b.md">x</a></p>')).toBe('[x](a\\(b.md)');
    expect(htmlToMd('<p><a href="a b.md">x</a></p>')).toBe('[x](<a b.md>)');
  });
  it('keeps balanced parentheses in hrefs', () => expect(htmlToMd('<p><a href="w/S_(l)">x</a></p>')).toBe('[x](w/S_(l))'));
  it('drops links with an empty href but keeps the text', () => expect(htmlToMd('<p><a href="">text</a></p>')).toBe('text'));
  it('writes images', () => expect(htmlToMd('<p><img src="images/a.png" alt="An [x]"></p>')).toBe('![An \\[x\\]](images/a.png)'));
  it('writes headings with the # count from the tag and re-appends ids', () => {
    expect(htmlToMd('<h3 data-heading-id="x-y">New <em>title</em></h3>')).toBe('### New *title* {#x-y}');
  });
  it('never writes an empty heading', () => expect(htmlToMd('<h3> </h3><h2><br></h2><p>x</p>')).toBe('x'));
  it('unwraps colour spans and never writes style attributes', () => {
    const md = htmlToMd('<h2><span style="color:rgb(15,23,42)">Title</span></h2><p><font color="red">a</font> <span style="color:red">b</span></p>');
    expect(md).toBe('## Title\n\na b');
    expect(md).not.toContain('style');
  });
  it('converts nbsp to spaces outside code but keeps it in code', () => {
    expect(htmlToMd('<p>a&nbsp;b <code>x&nbsp;y</code></p>')).toBe('a b `x y`');
  });
  it('escapes characters that would change meaning in MDX', () => {
    expect(htmlToMd('<p>a &lt;b&gt; {c} $d$ `e`</p>')).toBe('a \\<b> \\{c\\} \\$d\\$ \\`e\\`');
  });
  it('escapes literal emphasis characters only where needed', () => {
    expect(htmlToMd('<p>snake_case and *star* and _x_ and 5 * 3</p>')).toBe('snake_case and \\*star\\* and _x\\_ and 5 * 3');
  });
  it('escapes block markers at the start of a line', () => {
    expect(htmlToMd('<p># not a heading</p>')).toBe('\\# not a heading');
    expect(htmlToMd('<p>- not a list</p>')).toBe('\\- not a list');
    expect(htmlToMd('<p>1. not a list</p>')).toBe('1\\. not a list');
    expect(htmlToMd('<p>&gt; not a quote</p>')).toBe('\\> not a quote');
    expect(htmlToMd('<p>+ x</p>')).toBe('\\+ x');
    expect(htmlToMd('<p>:::note</p>')).toBe('\\:::note');
  });
  it('does not escape markers in the middle of a line', () => expect(htmlToMd('<p>a - b # c 1. d</p>')).toBe('a - b # c 1. d'));
  it('writes bare URLs raw', () => expect(htmlToMd('<p>see https://x.org/a_b_(c) now</p>')).toBe('see https://x.org/a_b_(c) now'));
  it('writes <br> as a two-space hard break and drops trailing <br>', () => {
    expect(htmlToMd('<p>a<br>b<br></p>')).toBe('a  \nb');
  });
  it('keeps a backslash hard break style from the source', () => {
    const d = dom(mdToHtml('a\\\nb'));
    d.firstElementChild.appendChild(document.createTextNode(' c'));
    expect(htmlToMd(d.innerHTML)).toBe('a\\\nb c');
  });
  it('serialises nested lists with indentation from the source', () => {
    expect(reser('- a\n    - b\n        - c\n')).toBe('- a\n    - b\n        - c');
    expect(reser('1. a\n   - b\n')).toBe('1. a\n   - b');
  });
  it('serialises pasted nested lists', () => {
    expect(htmlToMd('<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul>')).toBe('- a\n  - b\n- c');
  });
  it('keeps the original start number of an edited ordered list', () => {
    const d = dom(mdToHtml('4. d\n5. e'));
    d.querySelector('li').appendChild(document.createTextNode(' x'));
    expect(htmlToMd(d.innerHTML)).toBe('4. d x\n5. e');
  });
  it('numbers new items after the original start', () => {
    const d = dom(mdToHtml('7. g'));
    d.firstElementChild.insertAdjacentHTML('beforeend', '<li>h</li>');
    expect(htmlToMd(d.innerHTML)).toBe('7. g\n8. h');
  });
  it('keeps untouched list items verbatim when one item is edited', () => {
    const d = dom(mdToHtml('- __a__ x  \n- b'));
    d.querySelectorAll('li')[1].appendChild(document.createTextNode('!'));
    expect(htmlToMd(d.innerHTML)).toBe('- __a__ x  \n- b!');
  });
  it('keeps code cards inside edited list items, indented', () => {
    const d = dom(mdToHtml('1. step\n\n   ```bash\n   run <x>\n   ```\n\n2. next'));
    d.querySelectorAll(':scope > ol > li')[1].querySelector('p').appendChild(document.createTextNode(' step'));
    expect(htmlToMd(d.innerHTML)).toBe('1. step\n\n   ```bash\n   run <x>\n   ```\n\n2. next step');
  });
  it('drops empty list items', () => expect(htmlToMd('<ul><li>a</li><li><br></li></ul>')).toBe('- a'));
  it('serialises blockquotes', () => expect(htmlToMd('<blockquote><p>a</p><p>b</p></blockquote>')).toBe('> a\n>\n> b'));
  it('serialises pasted <pre> as a fenced block', () => {
    expect(htmlToMd('<pre><code class="language-python">x = "a_b"\n  y</code></pre>')).toBe('```python\nx = "a_b"\n  y\n```');
  });
  it('serialises pasted tables (e.g. from Word) as GFM', () => {
    expect(htmlToMd('<table><tr><th>a</th><th>b|c</th></tr><tr><td><code>x_y</code></td><td>2</td></tr></table>'))
      .toBe('| a | b\\|c |\n| --- | --- |\n| `x_y` | 2 |');
  });
  it('treats a top-level run of inline nodes as one paragraph', () => {
    expect(htmlToMd('<strong>bold</strong> and <em>italic</em>')).toBe('**bold** and *italic*');
  });
  it('separates a new paragraph from an untouched one that had a single-newline gap', () => {
    const d = dom(mdToHtml('## H\ntext'));
    d.insertAdjacentHTML('beforeend', '<p>new</p>');
    expect(htmlToMd(d.innerHTML)).toBe('## H\ntext\n\nnew');
  });
  it('writes iframes and videos without string style attributes', () => {
    const md = htmlToMd('<iframe width="560" height="315" src="https://www.youtube.com/embed/abc" frameborder="0" allowfullscreen style="max-width:100%"></iframe>');
    expect(md).not.toMatch(/style="/);
    expect(md).toContain('src="https://www.youtube.com/embed/abc"');
  });
  it('keeps inline atoms verbatim when the paragraph is edited', () => {
    const d = dom(mdToHtml('Use <kbd>Ctrl</kbd> and $x_1$ and {props.a}'));
    d.firstElementChild.appendChild(document.createTextNode('.'));
    expect(htmlToMd(d.innerHTML)).toBe('Use <kbd>Ctrl</kbd> and $x_1$ and {props.a}.');
  });
  it('keeps the blank line after front matter when the first block is deleted', () => {
    const md = '---\na: 1\n---\n\nfirst\n\nsecond\n';
    const { frontmatter, content } = splitFrontmatter(md);
    const d = dom(mdToHtml(content));
    d.firstElementChild.remove();
    expect(joinPage(frontmatter, htmlToMdBody(d.innerHTML))).toBe('---\na: 1\n---\n\nsecond\n');
  });
  it('ends a page with one newline when the original last block is deleted', () => {
    const d = dom(mdToHtml('a\n\nb\n'));
    d.lastElementChild.remove();
    expect(htmlToMdBody(d.innerHTML)).toBe('a\n');
  });
  it('re-serialised documents render the same blocks (whole corpus-like sample)', () => {
    const md = '# T {#t}\n\nSee [A](./a_b.md) and `x_y` and **b** *i*.\n\n- a\n  - b\n- c\n\n> q\n\n3. x\n4. y\n';
    expect(reser(md)).toBe(md.slice(0, -1));
  });
});

describe('links that run code (regression: XSS through editor HTML shown outside the editor)', () => {
  it.each([
    '[x](javascript:alert(1))',
    '[x](JavaScript:alert(1))',
    '[x](<java\tscript:alert(1)>)',
    '[x](data:text/html;base64,PHNjcmlwdD4=)',
    '<javascript:alert(1)>',
  ])('%s renders without a clickable href and an unedited page keeps its bytes', async (link) => {
    const { mdToHtml, htmlToMdBody } = await import('./markdown.js');
    const md = `Text ${link} end.\n`;
    const html = mdToHtml(md);
    const d = document.createElement('div');
    d.innerHTML = html;
    for (const a of d.querySelectorAll('a')) expect(a.getAttribute('href') || '').not.toMatch(/script|data:/i);
    expect(htmlToMdBody(html)).toBe(md);
  });
  it('the serialiser never writes such a link (pasted / uploaded HTML)', async () => {
    const { htmlToMd } = await import('./markdown.js');
    expect(htmlToMd('<p>Click <a href="javascript:alert(1)">here</a> or <a href="https://example.org">there</a>.</p>'))
      .toBe('Click here or [there](https://example.org).');
  });
});
