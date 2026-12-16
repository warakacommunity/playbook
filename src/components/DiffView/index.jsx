/**
 * DiffView: coloured, per-file change preview.
 *
 *   <DiffView files={[{ path, before, after, status: 'added'|'modified'|'deleted' }]} defaultOpen? context? />
 *
 * One collapsible panel per file (header: path, status badge, +N −M), body as a unified diff
 * ("Changes") or a two-column "Side by side" view. Unchanged runs collapse to a
 * "Show N unchanged lines" button. SSR-safe: no window/document access.
 */
import { useMemo, useState, useId } from 'react';
import { diffLines, hunks, stats } from '../../utils/lineDiff';
import styles from './index.module.css';

const STATUS_LABEL = { added: 'Added', modified: 'Modified', deleted: 'Deleted' };
/** Above this many rows a file shows the first part and a "Show all" button. */
const ROW_LIMIT = 1500;

function inferStatus(f) {
  if (f.status) return f.status;
  if (f.before == null || f.before === '') return 'added';
  if (f.after == null) return 'deleted';
  return 'modified';
}

function Sign({ type }) {
  if (type === 'add') return <span role="img" aria-label="added">+</span>;
  if (type === 'del') return <span role="img" aria-label="removed">−</span>;
  return <span aria-hidden="true">{' '}</span>;
}

/** Line text, with word-level highlights for paired lines. */
function LineText({ op }) {
  let content;
  if (op.words) {
    content = op.words.map((w, i) => {
      if (w.type === 'same') return <span key={i}>{w.text}</span>;
      if (w.type !== op.type) return null;
      return w.type === 'add'
        ? <ins key={i} className={styles.wordAdd}>{w.text}</ins>
        : <del key={i} className={styles.wordDel}>{w.text}</del>;
    });
  } else {
    content = op.text;
  }
  return (
    <>
      {op.text === '' && !op.words ? <span className={styles.emptyLine} aria-hidden="true">{'​'}</span> : content}
      {op.noNewline && <span className={styles.noNewline}> (no newline at end of file)</span>}
    </>
  );
}

function rowClass(type) {
  if (type === 'add') return styles.lineAdd;
  if (type === 'del') return styles.lineDel;
  return styles.lineSame;
}

function UnifiedRow({ op }) {
  return (
    <tr className={`${styles.row} ${rowClass(op.type)}`} data-type={op.type}>
      <td className={styles.num}>{op.aLine ?? ''}</td>
      <td className={styles.num}>{op.bLine ?? ''}</td>
      <td className={styles.sign}><Sign type={op.type} /></td>
      <td className={styles.code}><LineText op={op} /></td>
    </tr>
  );
}

/** Rows for the side-by-side view: [{ left: op|null, right: op|null }]. */
function sideRows(ops) {
  const rows = [];
  let i = 0;
  while (i < ops.length) {
    if (ops[i].type === 'same') { rows.push({ left: ops[i], right: ops[i] }); i++; continue; }
    const dels = [];
    const adds = [];
    while (i < ops.length && ops[i].type !== 'same') { (ops[i].type === 'del' ? dels : adds).push(ops[i]); i++; }
    let d = 0;
    let a = 0;
    while (d < dels.length || a < adds.length) {
      const del = dels[d];
      const add = adds[a];
      if (del && add && del.words && del.words === add.words) { rows.push({ left: del, right: add }); d++; a++; }
      else if (del && !del.words) { rows.push({ left: del, right: add && !add.words ? add : null }); d++; if (add && !add.words) a++; }
      else if (add && !add.words) { rows.push({ left: null, right: add }); a++; }
      else if (del) { rows.push({ left: del, right: null }); d++; }
      else { rows.push({ left: null, right: add }); a++; }
    }
  }
  return rows;
}

function SideCells({ op, side }) {
  if (!op) {
    return (
      <>
        <td className={`${styles.num} ${styles.blank}`} />
        <td className={`${styles.code} ${styles.blank}`} />
      </>
    );
  }
  const type = op.type === 'same' ? 'same' : op.type;
  const cls = rowClass(type);
  return (
    <>
      <td className={`${styles.num} ${cls}`}>{side === 'left' ? op.aLine : op.bLine}</td>
      <td className={`${styles.code} ${cls}`} data-type={type}>
        {type !== 'same' && <span className={styles.inlineSign}><Sign type={type} /></span>}
        <LineText op={op} />
      </td>
    </>
  );
}

function SideRow({ row }) {
  return (
    <tr className={styles.row}>
      <SideCells op={row.left} side="left" />
      <SideCells op={row.right} side="right" />
    </tr>
  );
}

function SkipRow({ count, colSpan, onExpand, label }) {
  return (
    <tr className={styles.skipRow}>
      <td colSpan={colSpan}>
        <button type="button" className={styles.skipBtn} onClick={onExpand} aria-label={label}>
          <span aria-hidden="true">⋯</span> Show {count} unchanged line{count === 1 ? '' : 's'}
        </button>
      </td>
    </tr>
  );
}

function FilePanel({ file, defaultOpen, context }) {
  const status = inferStatus(file);
  const before = status === 'added' ? '' : String(file.before ?? '');
  const after = status === 'deleted' ? '' : String(file.after ?? '');
  const ops = useMemo(() => diffLines(before, after), [before, after]);
  const segs = useMemo(() => hunks(ops, context), [ops, context]);
  const { added, removed } = useMemo(() => stats(ops), [ops]);
  const [open, setOpen] = useState(defaultOpen);
  const [mode, setMode] = useState('unified');
  const [expanded, setExpanded] = useState(() => new Set());
  const [showAll, setShowAll] = useState(false);
  const bodyId = useId();
  const unchanged = added === 0 && removed === 0;

  const expand = i => setExpanded(prev => new Set(prev).add(i));

  const rows = [];
  let budget = showAll ? Infinity : ROW_LIMIT;
  let truncated = false;
  const colSpan = 4;
  for (let s = 0; s < segs.length && !truncated; s++) {
    const seg = segs[s];
    if (seg.kind === 'skip' && !expanded.has(s)) {
      const first = seg.ops[0];
      rows.push(
        <SkipRow
          key={`skip-${s}`}
          count={seg.count}
          colSpan={colSpan}
          onExpand={() => expand(s)}
          label={`Show ${seg.count} unchanged line${seg.count === 1 ? '' : 's'} starting at line ${first.bLine}`}
        />,
      );
      continue;
    }
    if (seg.kind === 'hunk' && s > 0 && segs[s - 1].kind === 'hunk') {
      rows.push(<tr key={`sep-${s}`} className={styles.hunkSep} aria-hidden="true"><td colSpan={colSpan} /></tr>);
    }
    const list = mode === 'unified' ? seg.ops : sideRows(seg.ops);
    for (let k = 0; k < list.length; k++) {
      if (budget-- <= 0) { truncated = true; break; }
      rows.push(mode === 'unified'
        ? <UnifiedRow key={`${s}-${k}`} op={list[k]} />
        : <SideRow key={`${s}-${k}`} row={list[k]} />);
    }
  }

  const countLabel = `${added} line${added === 1 ? '' : 's'} added, ${removed} line${removed === 1 ? '' : 's'} removed`;

  return (
    <section className={styles.file} data-status={status} aria-label={`${STATUS_LABEL[status] || status} file ${file.path}`}>
      <div className={styles.fileHeader}>
        <button
          type="button"
          className={styles.toggle}
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen(o => !o)}
        >
          <span className={`${styles.chevron} ${open ? styles.chevronOpen : ''}`} aria-hidden="true">▸</span>
          <span className={styles.path}>{file.path}</span>
        </button>
        <span className={`${styles.badge} ${styles[`badge_${status}`] || ''}`}>{STATUS_LABEL[status] || status}</span>
        <span className={styles.counts} aria-label={countLabel} title={countLabel}>
          <span className={styles.countAdd} aria-hidden="true">+{added}</span>
          <span className={styles.countDel} aria-hidden="true">−{removed}</span>
        </span>
        {!unchanged && open && (
          <span className={styles.modes} role="group" aria-label="Diff layout">
            <button type="button" className={styles.modeBtn} aria-pressed={mode === 'unified'} onClick={() => setMode('unified')}>
              Changes
            </button>
            <button type="button" className={styles.modeBtn} aria-pressed={mode === 'split'} onClick={() => setMode('split')}>
              Side by side
            </button>
          </span>
        )}
      </div>
      {open && (
        <div id={bodyId} className={styles.body}>
          {unchanged ? (
            <p className={styles.empty}>No changes in this file: it is the same as before.</p>
          ) : (
            <>
              <table className={`${styles.table} ${mode === 'split' ? styles.split : styles.unified}`}>
                <caption className={styles.srOnly}>
                  {mode === 'unified' ? 'Changes' : 'Side by side changes'} in {file.path}: {countLabel}
                </caption>
                {mode === 'unified' ? (
                  <colgroup>
                    <col className={styles.colNum} />
                    <col className={styles.colNum} />
                    <col className={styles.colSign} />
                    <col />
                  </colgroup>
                ) : (
                  <colgroup>
                    <col className={styles.colNum} />
                    <col className={styles.colHalf} />
                    <col className={styles.colNum} />
                    <col className={styles.colHalf} />
                  </colgroup>
                )}
                <thead className={styles.srOnly}>
                  {mode === 'unified' ? (
                    <tr><th scope="col">Old line</th><th scope="col">New line</th><th scope="col">Change</th><th scope="col">Text</th></tr>
                  ) : (
                    <tr><th scope="col">Old line</th><th scope="col">Before</th><th scope="col">New line</th><th scope="col">After</th></tr>
                  )}
                </thead>
                <tbody>{rows}</tbody>
              </table>
              {truncated && (
                <button type="button" className={styles.skipBtn} onClick={() => setShowAll(true)}>
                  Show the whole file ({ops.length} lines)
                </button>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}

export default function DiffView({ files = [], defaultOpen = true, context = 3 }) {
  if (!files.length) {
    return <p className={styles.empty}>There are no changes to show.</p>;
  }
  return (
    <div className={styles.diffView}>
      <p className={styles.legend}>
        <span className={`${styles.swatch} ${styles.swatchDel}`} aria-hidden="true" /> Red = removed
        <span className={styles.legendSep} aria-hidden="true">·</span>
        <span className={`${styles.swatch} ${styles.swatchAdd}`} aria-hidden="true" /> Green = added
      </p>
      {files.map(f => (
        <FilePanel key={f.path} file={f} defaultOpen={defaultOpen} context={context} />
      ))}
    </div>
  );
}

export { DiffView };
