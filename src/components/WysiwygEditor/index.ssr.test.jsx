// @vitest-environment node
import { it, expect } from 'vitest';
import { renderToString } from 'react-dom/server';

it('imports and server-renders without window/document', async () => {
  expect(typeof window).toBe('undefined');
  expect(typeof document).toBe('undefined');
  const { WysiwygEditor } = await import('./index');
  const html = renderToString(<WysiwygEditor initialHtml="<p>x</p>" onChange={() => {}} />);
  expect(html).toContain('role="toolbar"');
  expect(html).toContain('aria-label="Insert block"');
  expect(html).toContain('contenteditable="true"');
});
