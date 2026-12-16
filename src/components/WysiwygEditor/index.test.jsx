// @vitest-environment happy-dom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { WysiwygEditor } from './index';
import { INSERT_ITEMS } from './blocks';
import { mdToHtml, htmlToMd, htmlToMdBody, decodeSrc } from '../../utils/markdown.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root;
let container;
function render(el) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(el));
  return container;
}
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.querySelectorAll('[role="dialog"]').forEach(d => d.remove());
});

const editable = () => container.querySelector('[contenteditable="true"]');
const dialog = () => document.querySelector('[role="dialog"]');
const key = (el, k, opts = {}) => {
  let ev;
  act(() => { ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...opts }); el.dispatchEvent(ev); });
  return ev;
};
const click = el => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); });
const mousedown = el => act(() => { el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); });
function type(input, value) {
  const proto = input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : input.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(input, value);
    input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
}
function caretIn(node, offset) {
  const r = document.createRange();
  r.setStart(node, offset);
  r.collapse(true);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
}
const byLabel = (scope, label) => Array.from(scope.querySelectorAll('[aria-label]')).find(e => e.getAttribute('aria-label') === label);
const fieldByLabel = (text) => {
  const l = Array.from(dialog().querySelectorAll('label')).find(x => x.textContent.trim().startsWith(text));
  return l && (l.htmlFor ? document.getElementById(l.htmlFor) : l.querySelector('input'));
};
const saveBtn = () => dialog().querySelector('[data-testid="dialog-save"]');

const PAGE = 'Intro paragraph.\n\n```python title="x.py"\nprint(1)\n```\n\nLast paragraph.\n';

describe('WysiwygEditor shell', () => {
  it('renders a labelled toolbar, the insert button and the editable area; no onChange on mount', () => {
    const onChange = vi.fn();
    render(<WysiwygEditor initialHtml={mdToHtml(PAGE)} onChange={onChange} />);
    const tb = container.querySelector('[role="toolbar"]');
    expect(tb).toBeTruthy();
    for (const l of ['Text style', 'Bold', 'Italic', 'Code', 'Link', 'Bullet list', 'Numbered list', 'Quote', 'Undo', 'Redo', 'Clear formatting', 'Insert block']) {
      expect(byLabel(container, l), l).toBeTruthy();
    }
    container.querySelectorAll('button').forEach(b => expect(b.getAttribute('aria-label') || b.textContent.trim()).toBeTruthy());
    expect(editable().getAttribute('role')).toBe('textbox');
    const card = editable().querySelector('.md-card');
    expect(card.getAttribute('contenteditable')).toBe('false');
    expect(card.getAttribute('data-chip')).toBe('Code · python · x.py');
    expect(onChange).not.toHaveBeenCalled();
    // optional Markdown button only with onRequestSource
    expect(byLabel(container, 'Edit as Markdown')).toBeFalsy();
  });

  it('shows the Markdown button when onRequestSource is given', () => {
    const onRequestSource = vi.fn();
    render(<WysiwygEditor initialHtml="" onChange={() => {}} onRequestSource={onRequestSource} />);
    click(byLabel(container, 'Edit as Markdown'));
    expect(onRequestSource).toHaveBeenCalled();
  });

  it('insert menu: lists every block, filters, navigates with arrows and closes on Escape', () => {
    render(<WysiwygEditor initialHtml={mdToHtml('Hello.\n')} onChange={() => {}} />);
    const btn = byLabel(container, 'Insert block');
    click(btn);
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    const list = container.querySelector('[role="listbox"]');
    expect(list.querySelectorAll('[role="option"]').length).toBe(INSERT_ITEMS.length);
    const search = container.querySelector('[role="combobox"]');
    expect(document.activeElement).toBe(search);
    type(search, 'call');
    let opts = container.querySelectorAll('[role="option"]');
    expect(opts.length).toBe(1);
    expect(opts[0].textContent).toContain('Callout box');
    type(search, '');
    key(search, 'ArrowDown');
    opts = container.querySelectorAll('[role="option"]');
    expect(opts[1].getAttribute('aria-selected')).toBe('true');
    expect(search.getAttribute('aria-activedescendant')).toBe(opts[1].id);
    key(search, 'ArrowUp');
    key(search, 'ArrowUp');
    expect(container.querySelectorAll('[role="option"]')[INSERT_ITEMS.length - 1].getAttribute('aria-selected')).toBe('true');
    key(search, 'Escape');
    expect(container.querySelector('[role="listbox"]')).toBeFalsy();
  });

  it('insert menu → Code block dialog → inserts a code card after the current block', () => {
    const onChange = vi.fn();
    render(<WysiwygEditor initialHtml={mdToHtml('Hello.\n')} onChange={onChange} />);
    caretIn(editable().querySelector('p').firstChild, 3);
    click(byLabel(container, 'Insert block'));
    const search = container.querySelector('[role="combobox"]');
    type(search, 'code block');
    key(search, 'Enter');
    expect(dialog()).toBeTruthy();
    expect(dialog().getAttribute('aria-modal')).toBe('true');
    type(fieldByLabel('Language'), 'json');
    type(fieldByLabel('Code'), '{\n  "a": 1\n}');
    click(saveBtn());
    expect(dialog()).toBeFalsy();
    const html = onChange.mock.calls.at(-1)[0];
    expect(htmlToMdBody(html)).toBe('Hello.\n\n```json\n{\n  "a": 1\n}\n```\n');
    // the caret paragraph after the card is not saved
    expect(html).not.toContain('tabindex');
  });

  it('code dialog: Tab inserts 4 spaces in the code box only', () => {
    render(<WysiwygEditor initialHtml="" onChange={() => {}} />);
    click(byLabel(container, 'Insert block'));
    const search = container.querySelector('[role="combobox"]');
    type(search, 'code');
    key(search, 'Enter');
    const ta = fieldByLabel('Code');
    type(ta, 'ab');
    ta.selectionStart = ta.selectionEnd = 1;
    const ev = key(ta, 'Tab');
    expect(ev.defaultPrevented).toBe(true);
    expect(ta.value).toBe('a    b');
    key(dialog(), 'Escape');
    expect(dialog()).toBeFalsy();
  });
});

describe('slash menu', () => {
  function openSlash(text) {
    const p = editable().querySelector('p');
    p.textContent = text;
    caretIn(p.firstChild, text.length);
    act(() => { editable().dispatchEvent(new Event('input', { bubbles: true })); });
  }

  it('opens on "/" in an empty paragraph, filters, navigates with arrows, Enter inserts, Escape closes', () => {
    const onChange = vi.fn();
    render(<WysiwygEditor initialHtml={mdToHtml('First.\n')} onChange={onChange} />);
    // an empty paragraph after the first block
    const p = document.createElement('p');
    p.innerHTML = '<br>';
    editable().appendChild(p);
    act(() => {
      p.textContent = '/';
      caretIn(p.firstChild, 1);
      editable().dispatchEvent(new Event('input', { bubbles: true }));
    });
    let list = container.querySelector('[role="listbox"]');
    expect(list).toBeTruthy();
    expect(list.querySelectorAll('[role="option"]').length).toBe(INSERT_ITEMS.length);
    expect(editable().getAttribute('aria-activedescendant')).toBe(list.querySelector('[role="option"]').id);
    key(editable(), 'ArrowDown');
    expect(container.querySelectorAll('[role="option"]')[1].getAttribute('aria-selected')).toBe('true');
    key(editable(), 'Escape');
    expect(container.querySelector('[role="listbox"]')).toBeFalsy();

    act(() => {
      p.textContent = '/head';
      caretIn(p.firstChild, 5);
      editable().dispatchEvent(new Event('input', { bubbles: true }));
    });
    // dismissed for this paragraph until its text no longer starts with "/"
    expect(container.querySelector('[role="listbox"]')).toBeFalsy();
    act(() => {
      p.textContent = 'x';
      caretIn(p.firstChild, 1);
      editable().dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => {
      p.textContent = '/head';
      caretIn(p.firstChild, 5);
      editable().dispatchEvent(new Event('input', { bubbles: true }));
    });
    list = container.querySelector('[role="listbox"]');
    const labels = Array.from(list.querySelectorAll('[role="option"]')).map(o => o.textContent);
    expect(labels.length).toBe(3);
    key(editable(), 'ArrowDown');
    key(editable(), 'Enter');
    expect(container.querySelector('[role="listbox"]')).toBeFalsy();
    const h3 = editable().querySelector('h3');
    expect(h3).toBeTruthy();
    expect(h3.hasAttribute('data-md')).toBe(false);
    h3.textContent = 'New section';
    act(() => { editable().dispatchEvent(new Event('input', { bubbles: true })); });
    expect(htmlToMd(onChange.mock.calls.at(-1)[0])).toBe('First.\n\n### New section');
  });

  it('slash → Table dialog → table card with escaped pipes', () => {
    const onChange = vi.fn();
    render(<WysiwygEditor initialHtml="" onChange={onChange} />);
    openSlash('/table');
    key(editable(), 'Enter');
    expect(dialog()).toBeTruthy();
    type(fieldByLabel('Rows'), '2');
    type(fieldByLabel('Columns'), '2');
    const cells = dialog().querySelectorAll('input[aria-label*="column"]');
    expect(cells.length).toBe(4);
    type(cells[0], 'Field');
    type(cells[1], 'Meaning');
    type(cells[2], '`text_origin`');
    type(cells[3], 'a | b');
    click(saveBtn());
    expect(htmlToMd(onChange.mock.calls.at(-1)[0])).toBe('| Field | Meaning |\n|---|---|\n| `text_origin` | a \\| b |');
  });
});

describe('cards', () => {
  it('clicking a code card opens the code dialog pre-filled; Save writes the new source; unchanged Save keeps it', () => {
    const onChange = vi.fn();
    render(<WysiwygEditor initialHtml={mdToHtml(PAGE)} onChange={onChange} />);
    mousedown(editable().querySelector('.md-card'));
    expect(dialog()).toBeTruthy();
    expect(fieldByLabel('Language').value).toBe('python');
    expect(fieldByLabel('File name').value).toBe('x.py');
    expect(fieldByLabel('Code').value).toBe('print(1)');
    click(saveBtn());
    expect(onChange).not.toHaveBeenCalled();
    mousedown(editable().querySelector('.md-card'));
    type(fieldByLabel('Code'), 'print(2)');
    click(saveBtn());
    expect(htmlToMdBody(onChange.mock.calls.at(-1)[0])).toBe(PAGE.replace('print(1)', 'print(2)'));
  });

  it('Enter on a focused card opens the dialog; Delete block removes it and Undo restores it', () => {
    const onChange = vi.fn();
    render(<WysiwygEditor initialHtml={mdToHtml(PAGE)} onChange={onChange} />);
    const card = editable().querySelector('.md-card');
    act(() => card.focus());
    key(card, 'Enter');
    expect(dialog()).toBeTruthy();
    const del = Array.from(dialog().querySelectorAll('button')).find(b => /Delete block/.test(b.textContent));
    click(del);
    expect(editable().querySelector('.md-card')).toBeFalsy();
    expect(htmlToMdBody(onChange.mock.calls.at(-1)[0])).toBe('Intro paragraph.\n\nLast paragraph.\n');
    const undo = Array.from(container.querySelectorAll('button')).find(b => b.textContent === 'Undo' && !b.getAttribute('aria-label'));
    click(undo);
    expect(htmlToMdBody(onChange.mock.calls.at(-1)[0])).toBe(PAGE);
  });

  it('deleting a card that sits between two cards keeps focus there (no jump to the end of the page)', () => {
    const md = '```\na\n```\n\n```\nb\n```\n\n```\nc\n```\n\nFirst.\n\nSecond.\n\nLast paragraph at the end.\n';
    render(<WysiwygEditor initialHtml={mdToHtml(md)} onChange={() => {}} />);
    const cards = editable().querySelectorAll('.md-card');
    act(() => cards[1].focus());
    key(cards[1], 'Delete');
    expect(editable().querySelectorAll('.md-card').length).toBe(2);
    expect(document.activeElement).toBe(cards[2]);
  });

  it('an HTML / component card opens the raw Markdown dialog with a warning', () => {
    render(<WysiwygEditor initialHtml={mdToHtml('Text.\n\n<ChapterMap />\n')} onChange={() => {}} />);
    mousedown(editable().querySelector('.md-card'));
    expect(dialog().textContent).toContain('A small mistake here can stop the whole site from building');
    expect(fieldByLabel('Markdown source').value).toBe('<ChapterMap />');
  });

  it('keeps an empty paragraph after a final card so the caret can go there', () => {
    render(<WysiwygEditor initialHtml={mdToHtml('```\nx\n```\n')} onChange={() => {}} />);
    expect(editable().lastElementChild.tagName).toBe('P');
  });
});

describe('safety', () => {
  it('Tab outside a list never inserts spaces', () => {
    const onChange = vi.fn();
    render(<WysiwygEditor initialHtml={mdToHtml('Hello.\n')} onChange={onChange} />);
    const p = editable().querySelector('p');
    caretIn(p.firstChild, 2);
    const ev = key(editable(), 'Tab');
    expect(ev.defaultPrevented).toBe(false);
    expect(p.innerHTML).toBe('Hello.');
    expect(editable().innerHTML).not.toContain('&nbsp;');
  });

  it('pasting Word HTML inserts clean blocks', () => {
    const onChange = vi.fn();
    render(<WysiwygEditor initialHtml={mdToHtml('Start.\n')} onChange={onChange} />);
    const p = editable().querySelector('p');
    caretIn(p.firstChild, 6);
    const ev = new Event('paste', { bubbles: true, cancelable: true });
    const data = {
      'text/html': '<p class=MsoNormal style="color:red"><span style="font-weight:700">Bold</span>&nbsp;text</p><h1><span style="color:rgb(15,23,42)">A heading</span></h1>',
      'text/plain': 'Bold text\n\nA heading',
    };
    ev.clipboardData = { getData: t => data[t] || '' };
    act(() => { editable().dispatchEvent(ev); });
    expect(ev.defaultPrevented).toBe(true);
    expect(editable().innerHTML).not.toMatch(/style=|span|Mso|&nbsp;/);
    expect(htmlToMd(onChange.mock.calls.at(-1)[0])).toBe('Start.**Bold** text\n\n## A heading');
  });

  it('pasting markdown-looking text offers formatted paste', () => {
    const onChange = vi.fn();
    render(<WysiwygEditor initialHtml="" onChange={onChange} />);
    caretIn(editable().querySelector('p'), 0);
    const ev = new Event('paste', { bubbles: true, cancelable: true });
    ev.clipboardData = { getData: t => (t === 'text/plain' ? '## Title\n\n- one\n- two\n' : '') };
    act(() => { editable().dispatchEvent(ev); });
    const bar = container.querySelector('[role="alertdialog"]');
    expect(bar).toBeTruthy();
    click(Array.from(bar.querySelectorAll('button')).find(b => /formatted/.test(b.textContent)));
    expect(htmlToMd(onChange.mock.calls.at(-1)[0])).toBe('## Title\n\n- one\n- two');
  });

  it('plain-text paste joins hard-wrapped lines', () => {
    const onChange = vi.fn();
    render(<WysiwygEditor initialHtml="" onChange={onChange} />);
    caretIn(editable().querySelector('p'), 0);
    const ev = new Event('paste', { bubbles: true, cancelable: true });
    ev.clipboardData = { getData: t => (t === 'text/plain' ? 'one line\nwrapped here\n\nsecond para' : '') };
    act(() => { editable().dispatchEvent(ev); });
    expect(htmlToMd(onChange.mock.calls.at(-1)[0])).toBe('one line wrapped here\n\nsecond para');
  });

  it('link dialog validates the address and repairs ((url))', () => {
    const onChange = vi.fn();
    render(<WysiwygEditor initialHtml={mdToHtml('See this page.\n')} onChange={onChange} />);
    const t = editable().querySelector('p').firstChild;
    const r = document.createRange();
    r.setStart(t, 3);
    r.setEnd(t, 14);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(r);
    click(byLabel(container, 'Link'));
    expect(dialog()).toBeTruthy();
    expect(fieldByLabel('Text to show').value).toBe('this page.');
    type(fieldByLabel('Text to show'), 'this page');
    type(fieldByLabel('Address'), '((https://example.org/x))');
    expect(dialog().textContent).toContain('Remove the brackets');
    click(saveBtn());
    expect(dialog()).toBeTruthy(); // blocked
    click(Array.from(dialog().querySelectorAll('button')).find(b => b.textContent.startsWith('Use “')));
    expect(fieldByLabel('Address').value).toBe('https://example.org/x');
    click(saveBtn());
    expect(dialog()).toBeFalsy();
    expect(htmlToMd(onChange.mock.calls.at(-1)[0])).toBe('See [this page](https://example.org/x)');
  });

  it('citation dialog inserts ([Surname et al., year](path#id)) at the cursor', () => {
    const onChange = vi.fn();
    render(<WysiwygEditor initialHtml={mdToHtml('Captions matter.\n')} onChange={onChange} pagePath="docs/image-data/captioning.md" referenceIds={['chen-2015-coco-captions']} />);
    caretIn(editable().querySelector('p').firstChild, 15);
    click(byLabel(container, 'Insert block'));
    const search = container.querySelector('[role="combobox"]');
    type(search, 'citation');
    key(search, 'Enter');
    type(fieldByLabel("First author's surname"), 'Chen');
    type(fieldByLabel('Year'), '2015');
    type(fieldByLabel('Reference id'), 'chen 2015');
    click(saveBtn());
    expect(dialog()).toBeTruthy();
    expect(dialog().textContent).toContain('lowercase letters');
    type(fieldByLabel('Reference id'), 'chen-2015-coco-captions');
    click(saveBtn());
    expect(htmlToMd(onChange.mock.calls.at(-1)[0])).toBe('Captions matter ([Chen et al., 2015](../references.md#chen-2015-coco-captions)).');
  });

  it('model card template inserts editable headings, not a card', () => {
    const onChange = vi.fn();
    render(<WysiwygEditor initialHtml="" onChange={onChange} />);
    click(byLabel(container, 'Insert block'));
    const search = container.querySelector('[role="combobox"]');
    type(search, 'model card');
    key(search, 'Enter');
    expect(editable().querySelector('h2').textContent).toBe('Model card: model name');
    expect(editable().querySelector('.md-card')).toBeFalsy();
    expect(htmlToMd(onChange.mock.calls.at(-1)[0])).toMatch(/^## Model card: model name\n\nOne sentence/);
  });

  it('a callout card round-trips through the callout dialog', () => {
    const src = ':::tip[Key points]\n\n- One.\n- Two.\n\n:::';
    const onChange = vi.fn();
    render(<WysiwygEditor initialHtml={mdToHtml(`${src}\n\nText.\n`)} onChange={onChange} />);
    mousedown(editable().querySelector('.md-card'));
    const checked = dialog().querySelector('[role="radio"][aria-checked="true"]');
    expect(checked.textContent).toContain('Key points');
    expect(fieldByLabel('Text inside the box').value).toBe('One.\nTwo.');
    type(fieldByLabel('Text inside the box'), 'One.\nTwo.\nThree.');
    click(saveBtn());
    const card = editable().querySelector('.md-card');
    expect(decodeSrc(card.getAttribute('data-md'))).toBe(':::tip[Key points]\n\n- One.\n- Two.\n- Three.\n\n:::');
    expect(htmlToMdBody(onChange.mock.calls.at(-1)[0])).toBe(':::tip[Key points]\n\n- One.\n- Two.\n- Three.\n\n:::\n\nText.\n');
  });
});

describe('IME composition', () => {
  it('does not restructure the DOM while composing; normalises after compositionend', () => {
    const onChange = vi.fn();
    render(<WysiwygEditor initialHtml={mdToHtml('Hello.\n')} onChange={onChange} />);
    const ed = editable();
    const p = ed.querySelector('p');
    act(() => { ed.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' })); });
    // the browser puts the composition text in a styled span (what normaliseLive would unwrap)
    const span = document.createElement('span');
    span.setAttribute('style', 'color: red');
    span.textContent = 'ሰላም';
    p.appendChild(span);
    act(() => { ed.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true, data: 'ሰላም' })); });
    expect(p.querySelector('span')).toBe(span); // untouched mid-composition
    expect(onChange).toHaveBeenCalled();
    act(() => { ed.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'ሰላም' })); });
    expect(p.querySelector('span')).toBeNull();
    expect(htmlToMdBody(onChange.mock.calls.at(-1)[0])).toBe('Hello.ሰላም\n');
  });
});
