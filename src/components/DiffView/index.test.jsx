// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import DiffView from './index';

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
});

const before = Array.from({ length: 30 }, (_, i) => `Line ${i + 1} of the page.`).join('\n') + '\n';
const after = before.replace('Line 15 of the page.', 'Line 15 of the new page.') + 'A new last line.\n';

const rowsOf = (c, type) => [...c.querySelectorAll(`tr[data-type="${type}"]`)];
const click = el => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });

describe('DiffView', () => {
  it('renders header with path, badge and counts', () => {
    const c = render(<DiffView files={[{ path: 'docs/a.md', before, after, status: 'modified' }]} />);
    expect(c.textContent).toContain('docs/a.md');
    expect(c.textContent).toContain('Modified');
    expect(c.textContent).toContain('+2');
    expect(c.textContent).toContain('−1');
    expect(c.querySelector('[aria-label="2 lines added, 1 line removed"]')).not.toBeNull();
    expect(c.textContent).toContain('Red = removed');
    expect(c.textContent).toContain('Green = added');
  });

  it('marks added and removed lines for screen readers and highlights words', () => {
    const c = render(<DiffView files={[{ path: 'docs/a.md', before, after, status: 'modified' }]} />);
    const adds = rowsOf(c, 'add');
    const dels = rowsOf(c, 'del');
    expect(adds).toHaveLength(2);
    expect(dels).toHaveLength(1);
    expect(adds[0].className).toMatch(/lineAdd/);
    expect(dels[0].className).toMatch(/lineDel/);
    expect(adds[0].querySelector('[aria-label="added"]')).not.toBeNull();
    expect(dels[0].querySelector('[aria-label="removed"]')).not.toBeNull();
    expect(adds[0].querySelector('ins').textContent).toBe('new ');
    expect(dels[0].querySelector('del')).toBeNull(); // pure insertion of a word: nothing struck in the old line
    // line numbers: old 15 on the removed line, new 15 on the added one
    expect(dels[0].children[0].textContent).toBe('15');
    expect(adds[0].children[1].textContent).toBe('15');
  });

  it('collapses unchanged runs and expands them on click', () => {
    const c = render(<DiffView files={[{ path: 'docs/a.md', before, after, status: 'modified' }]} />);
    const skips = [...c.querySelectorAll('button')].filter(b => /unchanged line/.test(b.textContent));
    expect(skips.map(b => b.textContent.replace(/^\W+/, ''))).toEqual(['Show 11 unchanged lines', 'Show 9 unchanged lines']);
    const sameBefore = rowsOf(c, 'same').length;
    click(skips[0]);
    expect(rowsOf(c, 'same').length).toBe(sameBefore + 11);
    expect([...c.querySelectorAll('button')].filter(b => /unchanged line/.test(b.textContent))).toHaveLength(1);
  });

  it('toggles the panel with aria-expanded', () => {
    const c = render(<DiffView files={[{ path: 'docs/a.md', before, after, status: 'modified' }]} />);
    const t = c.querySelector('button[aria-expanded]');
    expect(t.getAttribute('aria-expanded')).toBe('true');
    expect(c.querySelector(`#${CSS.escape(t.getAttribute('aria-controls'))}`)).not.toBeNull();
    click(t);
    expect(t.getAttribute('aria-expanded')).toBe('false');
    expect(c.querySelector('table')).toBeNull();
  });

  it('respects defaultOpen={false}', () => {
    const c = render(<DiffView defaultOpen={false} files={[{ path: 'docs/a.md', before, after }]} />);
    expect(c.querySelector('table')).toBeNull();
    expect(c.textContent).toContain('+2');
  });

  it('switches to side by side with aria-pressed', () => {
    const c = render(<DiffView files={[{ path: 'docs/a.md', before, after, status: 'modified' }]} />);
    const side = [...c.querySelectorAll('button')].find(b => b.textContent === 'Side by side');
    expect(side.getAttribute('aria-pressed')).toBe('false');
    click(side);
    expect(side.getAttribute('aria-pressed')).toBe('true');
    const table = c.querySelector('table');
    expect(table.className).toMatch(/split/);
    // the modified line sits on one row: removed left, added right
    const row = [...table.querySelectorAll('tr')].find(r => r.querySelector('td[data-type="del"]'));
    expect(row.querySelector('td[data-type="add"]').textContent).toContain('new page');
    expect(row.querySelector('[aria-label="removed"]')).not.toBeNull();
    expect(row.querySelector('[aria-label="added"]')).not.toBeNull();
  });

  it('shows a new file as all added and a deleted file as all removed', () => {
    const c = render(
      <DiffView files={[
        { path: 'docs/new.md', before: '', after: 'one\ntwo\n', status: 'added' },
        { path: 'docs/old.md', before: 'x\ny\nz\n', after: '', status: 'deleted' },
      ]} />,
    );
    const [newFile, oldFile] = c.querySelectorAll('section');
    expect(newFile.textContent).toContain('Added');
    expect(rowsOf(newFile, 'add')).toHaveLength(2);
    expect(rowsOf(newFile, 'del')).toHaveLength(0);
    expect(oldFile.textContent).toContain('Deleted');
    expect(rowsOf(oldFile, 'del')).toHaveLength(3);
    expect(oldFile.textContent).toContain('−3');
  });

  it('shows a friendly empty state when nothing changed', () => {
    const c = render(<DiffView files={[{ path: 'docs/a.md', before, after: before, status: 'modified' }]} />);
    expect(c.textContent).toContain('No changes in this file');
    expect(c.querySelector('table')).toBeNull();
    expect(c.textContent).not.toContain('Side by side');
  });

  it('renders an empty list message', () => {
    const c = render(<DiffView files={[]} />);
    expect(c.textContent).toContain('no changes');
  });

  it('reports a missing newline at end of file', () => {
    const c = render(<DiffView files={[{ path: 'a.md', before: 'a\n', after: 'a', status: 'modified' }]} />);
    expect(c.textContent).toContain('no newline at end of file');
  });

  it('caps very large diffs and can show everything', () => {
    const big = Array.from({ length: 2000 }, (_, i) => `l${i}`).join('\n');
    const c = render(<DiffView files={[{ path: 'big.md', before: '', after: big, status: 'added' }]} />);
    expect(rowsOf(c, 'add').length).toBe(1500);
    const more = [...c.querySelectorAll('button')].find(b => /Show the whole file/.test(b.textContent));
    click(more);
    expect(rowsOf(c, 'add').length).toBe(2000);
  });
});
