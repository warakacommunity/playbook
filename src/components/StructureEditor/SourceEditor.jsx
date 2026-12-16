/**
 * "Markdown" tab of the Contribute editor: the page source in a monospace textarea, with line
 * numbers (when long lines are not wrapped), the current line, and live quickCheck hints.
 *
 *   <SourceEditor value onChange path originalMd jump={{ line, nonce }} disabled />
 *
 * `jump` moves the caret to a line and scrolls it into view (used by "Fix line N" in the review).
 * SSR-safe: DOM access only in effects and handlers.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { quickCheck } from '../../utils/mdCheck';
import styles from './source.module.css';

/** Character offset of the start of 1-based `line`. */
export function lineOffset(text, line) {
  let off = 0;
  for (let l = 1; l < line; l++) {
    const nl = text.indexOf('\n', off);
    if (nl < 0) return text.length;
    off = nl + 1;
  }
  return off;
}

function useDebounced(value, ms) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export default function SourceEditor({ value = '', onChange, path = '', originalMd = '', jump = null, disabled = false }) {
  const taRef = useRef(null);
  const gutterRef = useRef(null);
  const [wrap, setWrap] = useState(true);
  const [caretLine, setCaretLine] = useState(1);
  const lineCount = useMemo(() => value.split('\n').length, [value]);

  const checked = useDebounced(value, 400);
  const hints = useMemo(() => {
    if (!/\.mdx?$/i.test(path) && !/sidebars\.js$/.test(path)) return { errors: [], warnings: [] };
    try {
      return quickCheck(checked, { originalMd, path });
    } catch {
      return { errors: [], warnings: [] };
    }
  }, [checked, originalMd, path]);

  function goTo(line) {
    const ta = taRef.current;
    if (!ta || !line) return;
    const start = lineOffset(ta.value, line);
    const nl = ta.value.indexOf('\n', start);
    const end = nl < 0 ? ta.value.length : nl;
    ta.focus();
    ta.setSelectionRange(start, end);
    const lh = parseFloat(getComputedStyle(ta).lineHeight) || 20;
    // Exact without wrapping; a close estimate with wrapping (by position in the text).
    const y = wrap ? (ta.scrollHeight * start) / Math.max(1, ta.value.length) : (line - 1) * lh;
    ta.scrollTop = Math.max(0, y - ta.clientHeight / 3);
    setCaretLine(line);
  }

  useEffect(() => {
    if (jump?.line) goTo(jump.line);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jump?.nonce]);

  function updateCaret() {
    const ta = taRef.current;
    if (!ta) return;
    setCaretLine(ta.value.slice(0, ta.selectionStart).split('\n').length);
  }

  function onScroll() {
    if (gutterRef.current && taRef.current) gutterRef.current.scrollTop = taRef.current.scrollTop;
  }

  const issues = [...hints.errors.map(i => ({ ...i, tone: 'error' })), ...hints.warnings.map(i => ({ ...i, tone: 'warning' }))];

  return (
    <div className={styles.wrap}>
      <div className={styles.bar}>
        <span className={styles.barText}>
          Markdown source{path ? <> of <code>{path.replace(/^docs\//, '')}</code></> : null}. Line {caretLine} of {lineCount}.
        </span>
        <label className={styles.wrapToggle}>
          <input type="checkbox" checked={wrap} onChange={e => setWrap(e.target.checked)} /> Wrap long lines
        </label>
      </div>
      <div className={styles.editor}>
        {!wrap && (
          <div className={styles.gutter} ref={gutterRef} aria-hidden="true">
            {Array.from({ length: lineCount }, (_, i) => <div key={i} className={i + 1 === caretLine ? styles.gutterActive : undefined}>{i + 1}</div>)}
          </div>
        )}
        <textarea
          ref={taRef}
          className={styles.textarea}
          value={value}
          onChange={e => { onChange?.(e.target.value); updateCaret(); }}
          onKeyUp={updateCaret}
          onClick={updateCaret}
          onScroll={onScroll}
          wrap={wrap ? 'soft' : 'off'}
          spellCheck={false}
          disabled={disabled}
          aria-label="Markdown source of the page"
          aria-describedby="source-hints"
        />
      </div>
      <div id="source-hints" className={styles.hints} aria-live="polite">
        {issues.length === 0 ? (
          <span className={styles.ok}>✓ No problems found so far. The full check runs when you submit.</span>
        ) : (
          <ul className={styles.hintList}>
            {issues.slice(0, 8).map((it, i) => (
              <li key={i} className={it.tone === 'error' ? styles.hintError : styles.hintWarning}>
                <span className={styles.hintIcon} aria-hidden="true">{it.tone === 'error' ? '✕' : '!'}</span>
                <span className={styles.hintText}>
                  {it.message}
                  {it.hint && <span className={styles.hintHint}> {it.hint}</span>}
                </span>
                {it.line > 0 && <button type="button" className={styles.goBtn} onClick={() => goTo(it.line)}>Go to line {it.line}</button>}
              </li>
            ))}
            {issues.length > 8 && <li className={styles.more}>…and {issues.length - 8} more</li>}
          </ul>
        )}
      </div>
    </div>
  );
}
