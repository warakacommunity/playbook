// @vitest-environment happy-dom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import ReviewPanel from './ReviewPanel';
import SourceEditor, { lineOffset } from './SourceEditor';
import { resolveChange } from './review';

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
  if (root) act(() => root.unmount());
  container?.remove();
  root = null;
});

const PAGE = '---\nsidebar_position: 3\nlast_update:\n  date: 2026-11-26\n  author: Shamsuddeen Hassan Muhammad\n---\n\n# Title\n\nText.\n';
const latest = { exists: true, text: PAGE, sha: 'sha-1' };
const edited = resolveChange('docs/p.md', { op: 'upsert', content: PAGE.replace('Text.', 'Text, edited.'), base: PAGE, baseSha: 'sha-1' }, latest);
const done = (f, errors = [], warnings = []) => ({ ...f, check: { errors, warnings }, checking: false });
const err = { rule: 'link-target', line: 10, message: 'Line 10: the link goes to a page that does not exist.', hint: 'Check the address.' };
const warn = { rule: 'x', line: 2, message: 'Line 2: a suggestion.', hint: '' };

const button = (c, text) => [...c.querySelectorAll('button')].find(b => b.textContent.includes(text));
const createBtn = c => c.querySelector('[data-testid="create-pr"]');
const click = el => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });

describe('ReviewPanel gating', () => {
  it('disables "Create pull request" while the checks run', () => {
    const c = render(<ReviewPanel files={[{ ...edited, checking: true }]} />);
    expect(createBtn(c).disabled).toBe(true);
    expect(c.textContent).toContain('Checking your changes…');
  });

  it('disables it while loading the latest versions', () => {
    const c = render(<ReviewPanel files={[]} loading />);
    expect(createBtn(c).disabled).toBe(true);
  });

  it('blocks on errors, lists them in red with an "Edit this page" jump to the line', () => {
    const onEdit = vi.fn();
    const c = render(<ReviewPanel files={[done(edited, [err], [warn])]} onEdit={onEdit} />);
    expect(createBtn(c).disabled).toBe(true);
    expect(c.textContent).toContain('1 problem to fix before you can submit');
    expect(c.querySelector('[class*="errorList"]').textContent).toContain('Line 10: the link goes to a page that does not exist.');
    expect(c.querySelector('[class*="warningList"]').textContent).toContain('Line 2: a suggestion.');
    click(button(c, 'Fix line 10'));
    expect(onEdit).toHaveBeenCalledWith('docs/p.md', 10);
    click(button(c, 'Edit this page'));
    expect(onEdit).toHaveBeenLastCalledWith('docs/p.md', 0);
  });

  it('enables it when all checks pass; warnings never block', () => {
    const onSubmit = vi.fn();
    const c = render(<ReviewPanel files={[done(edited, [], [warn])]} onSubmit={onSubmit} />);
    expect(createBtn(c).disabled).toBe(false);
    expect(c.textContent).toMatch(/All checks passed/);
    click(createBtn(c));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('shows the coloured diff of base vs final text', () => {
    const c = render(<ReviewPanel files={[done(edited)]} />);
    expect(c.querySelectorAll('tr[data-type="add"]').length).toBe(1);
    expect(c.querySelectorAll('tr[data-type="del"]').length).toBe(1);
  });

  it('explains a page combined with a newer upstream version', () => {
    const base = 'a\nb\nc\nd\ne\nf\n';
    const merged = resolveChange('docs/p.md', { op: 'upsert', content: 'a\nb\nc\nd\ne\nF\n', base, baseSha: 'old' }, { exists: true, text: 'A\nb\nc\nd\ne\nf\n', sha: 'new' });
    const c = render(<ReviewPanel files={[done(merged)]} />);
    expect(c.textContent).toContain('This page was updated on GitHub since you opened it;');
    expect(createBtn(c).disabled).toBe(false);
  });

  it('blocks a conflict, shows both versions and offers to start again from the latest version', () => {
    const onRestart = vi.fn();
    const base = 'a\nb\nc\n';
    const conflict = resolveChange('docs/p.md', { op: 'upsert', content: 'a\nmine\nc\n', base, baseSha: 'old' }, { exists: true, text: 'a\ntheirs\nc\n', sha: 'new' });
    const c = render(<ReviewPanel files={[conflict]} onRestart={onRestart} />);
    expect(createBtn(c).disabled).toBe(true);
    expect(c.textContent).toContain('Someone else changed the same part of this page');
    expect(c.textContent).toContain('Your version');
    expect(c.textContent).toContain('Version on GitHub now');
    expect(c.textContent).toContain('mine');
    expect(c.textContent).toContain('theirs');
    click(button(c, 'Start again from the latest version'));
    expect(onRestart).toHaveBeenCalledWith(conflict);
    click(button(c, 'Show my version'));
    expect(c.querySelector('textarea').value).toBe('a\nmine\nc\n');
  });

  it('blocks a new page whose path now exists, with a way to remove it', () => {
    const onRemove = vi.fn();
    const exists = resolveChange('docs/new.md', { op: 'upsert', content: '# Mine\n', isNew: true }, { exists: true, text: '# Theirs\n', sha: 's' });
    const c = render(<ReviewPanel files={[exists]} onRemove={onRemove} />);
    expect(createBtn(c).disabled).toBe(true);
    expect(c.textContent).toContain('A page with this name already exists');
    click(button(c, 'Remove from my changes'));
    expect(onRemove).toHaveBeenCalledWith('docs/new.md');
  });

  it('offers the co-author box on existing pages and shows the new author line in the diff', () => {
    const onToggle = vi.fn();
    const c = render(<ReviewPanel files={[done(edited)]} name="Ada Lovelace" coAuthor={{}} onToggleCoAuthor={onToggle} />);
    const box = c.querySelector('input[type="checkbox"]');
    expect(box.closest('label').textContent).toContain('I made a substantial addition to this page (add me as co-author)');
    click(box);
    expect(onToggle).toHaveBeenCalledWith('docs/p.md');
    act(() => root.render(<ReviewPanel files={[done(edited)]} name="Ada Lovelace" coAuthor={{ 'docs/p.md': true }} onToggleCoAuthor={onToggle} />));
    expect([...c.querySelectorAll('tr[data-type="add"]')].map(r => r.textContent).join('\n')).toContain('Shamsuddeen Hassan Muhammad, Ada Lovelace');
  });

  it('closes with Escape', () => {
    const onClose = vi.fn();
    const c = render(<ReviewPanel files={[done(edited)]} onClose={onClose} />);
    act(() => { c.firstChild.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(onClose).toHaveBeenCalled();
  });

  it('renders on the server (SSR-safe)', () => {
    expect(renderToString(<ReviewPanel files={[done(edited)]} />)).toContain('Review your changes');
    expect(renderToString(<SourceEditor value={'# A\n'} path="docs/a.md" />)).toContain('Markdown source');
  });
});

describe('SourceEditor', () => {
  it('shows live hints and jumps to a line', async () => {
    vi.useFakeTimers();
    const text = '---\nsidebar_position: 1\n---\n\n# Title\n\n### \n\nText with nbsp.\n';
    const c = render(<SourceEditor value={text} path="docs/a.md" originalMd={'---\nsidebar_position: 1\n---\n\n# Title\n'} jump={{ line: 7, nonce: 1 }} />);
    const ta = c.querySelector('textarea');
    expect(ta.selectionStart).toBe(lineOffset(text, 7));
    await act(async () => { vi.advanceTimersByTime(500); });
    vi.useRealTimers();
    expect(c.querySelector('#source-hints').textContent).toMatch(/Line \d+/);
  });

  it('lineOffset finds the start of a line', () => {
    expect(lineOffset('a\nbb\nccc', 1)).toBe(0);
    expect(lineOffset('a\nbb\nccc', 3)).toBe(5);
    expect(lineOffset('a', 9)).toBe(1);
  });
});
