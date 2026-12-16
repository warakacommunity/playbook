// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { sanitizePasteHtml, plainTextToHtml, looksLikeMarkdown, markdownToEditorHtml, hoistEdgeSpaces } from './paste.js';
import { htmlToMd, mdToHtml, decodeSrc } from '../../utils/markdown.js';
import { normaliseLive, cleanForOutput, trimRangeWhitespace } from './editorDom.js';

const clean = h => sanitizePasteHtml(h);
const md = h => htmlToMd(sanitizePasteHtml(h));

describe('paste sanitiser: HTML', () => {
  it('Word HTML with mso styles, classes, o:p and list paragraphs', () => {
    const word = `<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><style>p.MsoNormal{margin:0}</style></head><body>
<!--StartFragment-->
<p class=MsoNormal style='margin-bottom:0cm;line-height:normal'><b><span lang=EN-GB style='font-size:12.0pt;font-family:"Calibri",sans-serif;mso-bidi-font-weight:normal'>Consent</span></b><span style='font-size:12.0pt'> must be&nbsp;recorded <i>before</i> collection.<o:p></o:p></span></p>
<p class=MsoListParagraphCxSpFirst style='text-indent:-18.0pt;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='font-family:Symbol;mso-list:Ignore'>·<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp;&nbsp; </span></span><![endif]><span>First item<o:p></o:p></span></p>
<p class=MsoListParagraphCxSpLast style='text-indent:-18.0pt;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>·<span>&nbsp;&nbsp; </span></span><![endif]>Second item<o:p></o:p></p>
<p class=MsoNormal><o:p>&nbsp;</o:p></p>
<!--EndFragment--></body></html>`;
    const out = clean(word);
    expect(out).not.toMatch(/style=|class=|<span|<o:p|&nbsp;| |<!--|Mso|font/i);
    expect(out).toBe('<p><strong>Consent</strong> must be recorded <em>before</em> collection.</p><ul><li>First item</li><li>Second item</li></ul>');
    expect(htmlToMd(out)).toBe('**Consent** must be recorded *before* collection.\n\n- First item\n- Second item');
  });

  it('Google Docs spans: guid wrapper, bold/italic by style, colour, nbsp', () => {
    const gd = '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1234-abcd"><h1 dir="ltr" style="line-height:1.38"><span style="font-size:20pt;color:#000000;font-weight:400">Data&nbsp;quality</span></h1><p dir="ltr" style="line-height:1.38;margin-top:0pt"><span style="font-size:11pt;color:rgb(15, 23, 42);font-weight:700;">Agreement</span><span style="font-size:11pt;font-weight:400"> is measured with </span><span style="font-style:italic">kappa</span><span style="font-weight:400">.</span></p><br></b>';
    const out = clean(gd);
    expect(out).toBe('<h2>Data quality</h2><p><strong>Agreement</strong> is measured with <em>kappa</em>.</p>');
    expect(htmlToMd(out)).toBe('## Data quality\n\n**Agreement** is measured with *kappa*.');
  });

  it('colour span around a heading copied from the live site keeps a plain heading', () => {
    const out = clean('<h3><span style="color:rgb(15, 23, 42)">Redaction methods and their limits</span></h3>');
    expect(out).toBe('<h3>Redaction methods and their limits</h3>');
    expect(md('<span style="color:rgb(28, 30, 33)"><h2>Frames from the same video</h2></span>')).toBe('## Frames from the same video');
  });

  it('non-breaking spaces become normal spaces', () => {
    expect(clean('<p>a&nbsp;&nbsp;b c</p>')).toBe('<p>a b c</p>');
  });

  it('keeps links with valid addresses and repairs doubled brackets; drops bad links', () => {
    expect(clean('<p><a href="https://x.org" class="c" style="color:red" target="_blank">X</a></p>')).toBe('<p><a href="https://x.org">X</a></p>');
    expect(clean('<p><a href="((../references.md#a-2020))">A</a></p>')).toBe('<p><a href="../references.md#a-2020">A</a></p>');
    expect(clean('<p><a href="javascript:alert(1)">bad</a></p>')).toBe('<p>bad</p>');
    expect(clean('<p><a href="#_Toc123">toc</a></p>')).toBe('<p>toc</p>');
  });

  it('bold with spaces inside the markers is tightened', () => {
    expect(md('<p>A<b> bold </b>word</p>')).toBe('A **bold** word');
  });

  it('pre → code card, table → table card, hr → divider; images and scripts dropped', () => {
    const out = clean('<p>x</p><pre><code class="language-python">print(1)\n</code></pre><table><tr><th>A|1</th><th>B</th></tr><tr><td><code>x_y</code></td><td>2&nbsp;3</td></tr></table><hr><img src="data:image/png;base64,AAAA"><script>alert(1)</script>');
    const d = document.createElement('div');
    d.innerHTML = out;
    const cards = d.querySelectorAll('.md-card');
    expect(cards.length).toBe(3);
    expect(decodeSrc(cards[0].getAttribute('data-md'))).toBe('```python\nprint(1)\n```');
    expect(decodeSrc(cards[1].getAttribute('data-md'))).toBe('| A\\|1 | B |\n|---|---|\n| `x_y` | 2 3 |');
    expect(decodeSrc(cards[2].getAttribute('data-md'))).toBe('---');
    expect(out).not.toContain('<img');
    expect(out).not.toContain('script');
    expect(htmlToMd(out)).toBe('x\n\n```python\nprint(1)\n```\n\n| A\\|1 | B |\n|---|---|\n| `x_y` | 2 3 |\n\n---');
  });

  it('h1 becomes h2, h5/h6 become h4, empty headings and paragraphs are dropped', () => {
    expect(clean('<h1>T</h1><h5>U</h5><h3> </h3><p>&nbsp;</p>')).toBe('<h2>T</h2><h4>U</h4>');
  });

  it('double <br> splits paragraphs; divs become paragraphs; nested lists survive', () => {
    expect(clean('<div>one<br><br>two</div><div>three<br>four</div>')).toBe('<p>one</p><p>two</p><p>three<br>four</p>');
    const out = clean('<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul>');
    expect(htmlToMd(out)).toBe('- a\n  - b\n- c');
  });

  it('cards copied from the editor are re-created from their source', () => {
    const src = '```json\n{"a": 1}\n```';
    const html = mdToHtml(src + '\n');
    const out = clean(`<p>before</p>${html}`);
    expect(htmlToMd(out)).toBe('before\n\n' + src);
  });
});

describe('paste sanitiser: plain text', () => {
  it('splits paragraphs on blank lines and joins hard-wrapped lines', () => {
    const text = 'Caption writing guidelines need\nconcrete rules for\nannotators.\n\nSecond   paragraph\r\nhere. End.';
    expect(plainTextToHtml(text)).toBe('<p>Caption writing guidelines need concrete rules for annotators.</p><p>Second paragraph here. End.</p>');
    expect(htmlToMd(plainTextToHtml(text))).toBe('Caption writing guidelines need concrete rules for annotators.\n\nSecond paragraph here. End.');
  });
  it('escapes HTML characters', () => {
    expect(plainTextToHtml('a < b & c')).toBe('<p>a &lt; b &amp; c</p>');
  });
});

describe('markdown-looking paste', () => {
  it('detects markdown', () => {
    for (const t of ['# Title', '- item', '```python\nx\n```', '| a | b |', ':::tip\nx\n:::', 'See [x](https://x.org).', 'Some **bold** text']) expect(looksLikeMarkdown(t)).toBe(true);
    for (const t of ['Just a sentence.', 'Price - 5 dollars', 'a | b']) expect(looksLikeMarkdown(t)).toBe(false);
  });
  it('converts to new blocks: no data-md on editable blocks, cards keep source, wrapped lines joined', () => {
    const text = '## Title\n\nA hard\nwrapped line.\n\n```bash\nls\n```\n\n- one\n- two\n';
    const html = markdownToEditorHtml(text);
    const d = document.createElement('div');
    d.innerHTML = html;
    expect(d.querySelector('h2').hasAttribute('data-md')).toBe(false);
    expect(d.querySelector('p').hasAttribute('data-md')).toBe(false);
    expect(d.querySelector('li').hasAttribute('data-md')).toBe(false);
    expect(d.querySelector('.md-card').hasAttribute('data-md')).toBe(true);
    expect(html).not.toContain('data-eof');
    expect(htmlToMd(html)).toBe('## Title\n\nA hard wrapped line.\n\n```bash\nls\n```\n\n- one\n- two');
  });
});

describe('editor DOM helpers', () => {
  it('normaliseLive unwraps colour spans and fonts, removes styles, keeps cards locked and adds a caret paragraph', () => {
    const root = document.createElement('div');
    root.innerHTML = '<h2 style="color:red"><span style="color: rgb(15, 23, 42);">Title</span></h2>loose text<font color="#f00">red</font>' + mdToHtml('```\ncode\n```\n');
    root.querySelector('.md-card').setAttribute('contenteditable', 'true');
    normaliseLive(root);
    expect(root.innerHTML).not.toMatch(/span|font|style=/);
    expect(root.querySelector('h2').outerHTML).toBe('<h2>Title</h2>');
    expect(root.children[1].outerHTML).toBe('<p>loose textred</p>');
    const card = root.querySelector('.md-card');
    expect(card.getAttribute('contenteditable')).toBe('false');
    expect(card.getAttribute('data-chip')).toBe('Code · plain');
    expect(root.lastElementChild.outerHTML).toBe('<p><br></p>');
  });
  it('cleanForOutput: removes editor-only attributes, empty headings, moves data-eof, keeps the page exact', () => {
    const page = 'Intro.\n\n## Heading {#h-id}\n\nLast.\n';
    const root = document.createElement('div');
    root.innerHTML = mdToHtml(page);
    normaliseLive(root);
    expect(htmlToMd(cleanForOutput(root)) + '\n').toBe(page);
    // a cloned heading (Enter in a heading) and an empty heading
    const h = root.querySelector('h2');
    const clone = h.cloneNode(true);
    clone.textContent = 'Second';
    h.after(clone);
    const empty = document.createElement('h3');
    clone.after(empty);
    // a new block after the last one
    const np = document.createElement('p');
    np.textContent = 'New end.';
    root.querySelector('p:last-of-type').after(np);
    const out = cleanForOutput(root);
    expect(out).not.toContain('tabindex');
    expect(htmlToMd(out) + '\n').toBe('Intro.\n\n## Heading {#h-id}\n\n## Second\n\nLast.\n\nNew end.\n');
  });
  it('hoistEdgeSpaces moves spaces out of bold and italic', () => {
    const d = document.createElement('div');
    d.innerHTML = '<p>a<strong> b </strong>c<em>d </em></p>';
    hoistEdgeSpaces(d);
    expect(d.innerHTML).toBe('<p>a <strong>b</strong> c<em>d</em> </p>');
  });
  it('trimRangeWhitespace shrinks a selection to its words', () => {
    const d = document.createElement('div');
    d.innerHTML = '<p>one  two three </p>';
    document.body.appendChild(d);
    const t = d.querySelector('p').firstChild;
    const r = document.createRange();
    r.setStart(t, 3);
    r.setEnd(t, 9);
    trimRangeWhitespace(r, d);
    expect(r.toString()).toBe('two');
    d.remove();
  });
});

describe('paste sanitiser: pasted md-inline atoms (regression)', () => {
  const enc = s => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
  it('an atom shows its real source, never text that hides other markup', () => {
    const html = `<p>Hello <span class="md-inline" data-md="${enc('<img src=x onerror=alert(1)>')}">world</span></p>`;
    const out = clean(html);
    const d = document.createElement('div');
    d.innerHTML = out;
    const atom = d.querySelector('.md-inline');
    expect(atom.textContent).toBe('<img src=x onerror=alert(1)>');
    expect(decodeSrc(atom.getAttribute('data-md'))).toBe(atom.textContent);
  });
  it('an atom whose source would start new blocks is pasted as plain text', () => {
    const html = `<p>Hello <span class="md-inline" data-md="${enc('x\n\n# Injected')}">world</span></p>`;
    expect(clean(html)).not.toContain('md-inline');
    expect(md(html)).toBe('Hello world');
  });
});
