// @vitest-environment node
import { it, expect } from 'vitest';
import { renderToString } from 'react-dom/server';

it('imports and server-renders without window/document', async () => {
  expect(typeof window).toBe('undefined');
  const { default: DiffView } = await import('./index');
  const html = renderToString(<DiffView files={[{ path: 'a.md', before: 'a\nb\n', after: 'a\nc\n', status: 'modified' }]} />);
  expect(html).toContain('a.md');
  expect(html).toContain('aria-label="added"');
  expect(html).toContain('aria-label="removed"');
});
