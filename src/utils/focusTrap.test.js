// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { trapTab, focusableIn } from './focusTrap';

function setup() {
  document.body.innerHTML = '<button id="out">out</button><div id="d"><button id="a">a</button><input id="b"><button id="c" disabled>c</button><textarea id="t"></textarea></div>';
  return document.getElementById('d');
}
const key = (shiftKey = false) => {
  const e = { key: 'Tab', shiftKey, prevented: false, stopped: false };
  e.preventDefault = () => { e.prevented = true; };
  e.stopPropagation = () => { e.stopped = true; };
  return e;
};

describe('trapTab', () => {
  it('lists enabled focusable elements only', () => {
    expect(focusableIn(setup()).map(el => el.id)).toEqual(['a', 'b', 't']);
  });
  it('wraps Tab from the last element to the first', () => {
    const d = setup(); document.getElementById('t').focus();
    const e = key(); expect(trapTab(e, d)).toBe(true);
    expect(document.activeElement.id).toBe('a'); expect(e.prevented && e.stopped).toBe(true);
  });
  it('wraps Shift+Tab from the first element to the last', () => {
    const d = setup(); document.getElementById('a').focus();
    expect(trapTab(key(true), d)).toBe(true); expect(document.activeElement.id).toBe('t');
  });
  it('pulls focus back in when it is outside the dialog', () => {
    const d = setup(); document.getElementById('out').focus();
    expect(trapTab(key(), d)).toBe(true); expect(document.activeElement.id).toBe('a');
  });
  it('leaves Tab alone in the middle and ignores other keys', () => {
    const d = setup(); document.getElementById('a').focus();
    expect(trapTab(key(), d)).toBe(false);
    expect(trapTab({ key: 'Enter' }, d)).toBe(false);
  });
});
