/**
 * Keeps Tab / Shift+Tab inside a modal dialog. Call from the dialog's onKeyDown:
 *   onKeyDown={e => trapTab(e, ref.current)}
 * Returns true when it moved focus (the event is then prevented and stopped, so an
 * outer dialog's trap does not act on the same key press).
 */
const FOCUSABLE = [
  'a[href]', 'button:not([disabled])', 'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])', 'textarea:not([disabled])', '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(',');

export function focusableIn(container) {
  if (!container) return [];
  return Array.from(container.querySelectorAll(FOCUSABLE)).filter(el => {
    if (el.closest('[inert]')) return false;
    const style = el.ownerDocument?.defaultView?.getComputedStyle?.(el);
    return !style || (style.visibility !== 'hidden' && style.display !== 'none');
  });
}

export function trapTab(e, container) {
  if (e.key !== 'Tab' || !container) return false;
  const items = focusableIn(container);
  if (items.length === 0) return false;
  const first = items[0];
  const last = items[items.length - 1];
  const active = container.ownerDocument.activeElement;
  const inside = container.contains(active);
  let target = null;
  if (e.shiftKey && (active === first || !inside)) target = last;
  else if (!e.shiftKey && (active === last || !inside)) target = first;
  if (!target) return false;
  e.preventDefault();
  e.stopPropagation();
  target.focus();
  return true;
}
