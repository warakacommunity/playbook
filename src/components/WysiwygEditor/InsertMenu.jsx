import { useEffect, useRef } from 'react';
import { Icon } from './icons';
import styles from './index.module.css';

/**
 * The block picker used by the "+ Insert block" button (with a search field) and by the "/" slash
 * menu (filtered by what is typed after "/", keyboard handled by the editor).
 * ARIA: listbox + options; in "insert" mode the search field is a combobox with aria-activedescendant.
 */
export function InsertMenu({ id, mode, items, active, filter, onFilter, onChoose, onActive, onClose, style }) {
  const inputRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => {
    if (mode === 'insert' && inputRef.current) inputRef.current.focus();
  }, [mode]);

  useEffect(() => {
    const el = listRef.current && listRef.current.querySelector(`[data-index="${active}"]`);
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); onActive(items.length ? (active + 1) % items.length : 0); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); onActive(items.length ? (active - 1 + items.length) % items.length : 0); }
    else if (e.key === 'Home') { e.preventDefault(); onActive(0); }
    else if (e.key === 'End') { e.preventDefault(); onActive(Math.max(0, items.length - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (items[active]) onChoose(items[active]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
    else if (e.key === 'Tab') { onClose(); }
  };

  let lastGroup = null;
  return (
    <div className={styles.menu} style={style} data-mode={mode}>
      {mode === 'insert' && (
        <div className={styles.menuSearch}>
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls={id}
            aria-activedescendant={items[active] ? `${id}-${items[active].id}` : undefined}
            aria-label="Search blocks"
            placeholder="Search blocks…"
            value={filter}
            onChange={e => onFilter(e.target.value)}
            onKeyDown={onKeyDown}
          />
        </div>
      )}
      {mode === 'slash' && <div className={styles.menuHint}>Insert a block{filter ? <> matching “<b>{filter}</b>”</> : ''} · ↑↓ to choose, Enter to insert, Esc to close</div>}
      <ul ref={listRef} id={id} role="listbox" aria-label="Blocks you can insert" className={styles.menuList}>
        {items.length === 0 && <li className={styles.menuEmpty} role="presentation">No block matches “{filter}”.</li>}
        {items.map((it, i) => {
          const head = it.group !== lastGroup ? it.group : null;
          lastGroup = it.group;
          return [
            head && <li key={`g-${head}`} role="presentation" className={styles.menuGroup}>{head}</li>,
            <li
              key={it.id}
              id={`${id}-${it.id}`}
              role="option"
              aria-selected={i === active}
              data-index={i}
              data-item={it.id}
              className={styles.menuItem}
              onMouseDown={e => { e.preventDefault(); onChoose(it); }}
              onMouseMove={() => { if (i !== active) onActive(i); }}
            >
              <span className={styles.menuIcon} data-color={it.color}><Icon name={it.icon} /></span>
              <span className={styles.menuText}>
                <span className={styles.menuLabel}>{it.label}</span>
                <span className={styles.menuDesc}>{it.desc}</span>
              </span>
            </li>,
          ];
        })}
      </ul>
    </div>
  );
}
