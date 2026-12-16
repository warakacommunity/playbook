/**
 * "Review your changes" step shown before a pull request is created (StructureEditor and EditModal).
 *
 * Presentational: the caller prepares `files` with review.js (prepareReview + checkReviewFile)
 * and handles the actions. "Create pull request" is enabled only when reviewSummary() says so:
 * no checker errors, no blocked file, no check still running. Warnings never block.
 * SSR-safe (no window/document access during render).
 */
import { trapTab } from '../../utils/focusTrap';
import { useEffect, useRef, useState } from 'react';
import DiffView from '../DiffView';
import { finalText, canCoAuthor, fileStats, reviewSummary, hasAuthor } from './review';
import styles from './review.module.css';

const short = p => String(p).replace(/^docs\//, '');

function copyText(text) {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
  } catch { /* fall through */ }
  return Promise.reject(new Error('no clipboard'));
}

function CopyBox({ text, label = 'Copy my version' }) {
  const [state, setState] = useState('');
  const [show, setShow] = useState(false);
  return (
    <div className={styles.copyBox}>
      <div className={styles.actionsRow}>
        <button
          type="button"
          className={styles.ghostBtn}
          onClick={() => copyText(text).then(() => setState('Copied to the clipboard.'), () => { setShow(true); setState('Select the text below and copy it.'); })}
        >
          {label}
        </button>
        <button type="button" className={styles.ghostBtn} aria-expanded={show} onClick={() => setShow(s => !s)}>
          {show ? 'Hide my version' : 'Show my version'}
        </button>
        <span role="status" className={styles.muted}>{state}</span>
      </div>
      {show && <textarea className={styles.copyArea} readOnly value={text} aria-label="Your version of this page" rows={10} />}
    </div>
  );
}

const BLOCK_TEXT = {
  conflict: {
    title: 'Someone else changed the same part of this page',
    body: 'This page was updated on GitHub after you opened it, and some of those updates touch the same lines you edited. The editor cannot safely decide which version to keep, so nothing will be sent for this page yet.',
  },
  'stale-legacy': {
    title: 'This page was updated on GitHub after you opened it',
    body: 'Your edit was saved by an older version of the editor, so it cannot be combined with the new version automatically. Sending it would undo the newer changes.',
  },
  exists: {
    title: 'A page with this name already exists',
    body: 'Someone published a page at this address after you created yours. Sending yours would replace their page. Copy your text, remove this page from your changes, and add it under a different title (or add your text to the existing page).',
  },
  missing: {
    title: 'This page was removed or renamed on GitHub',
    body: 'The page you edited no longer exists in the playbook. Copy your text so it is not lost, then remove this page from your changes and ask a maintainer where it should go.',
  },
  changed: {
    title: 'This page was changed on GitHub after you chose to delete it',
    body: 'Someone updated this page meanwhile, so deleting it now could throw away their work. Remove the deletion from your changes, look at the new version, and decide again.',
  },
  'fetch-failed': {
    title: 'The latest version of this page could not be read from GitHub',
    body: 'Check your internet connection and press "Check again".',
  },
};

function ConflictRegions({ regions }) {
  return (
    <div className={styles.regions}>
      {regions.map((r, i) => (
        <div key={i} className={styles.region}>
          <div className={styles.regionHead}>
            Clash {regions.length > 1 ? `${i + 1} of ${regions.length}` : ''} near line {Math.max(1, r.oursStart)} of your version
          </div>
          <div className={styles.regionCols}>
            <div>
              <div className={styles.regionLabel}>Your version</div>
              <pre className={styles.regionText}>{r.oursText || '(you removed these lines)'}</pre>
            </div>
            <div>
              <div className={styles.regionLabel}>Version on GitHub now</div>
              <pre className={styles.regionText}>{r.theirsText || '(removed on GitHub)'}</pre>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function IssueList({ issues, tone, onEdit, path }) {
  if (!issues?.length) return null;
  return (
    <ul className={tone === 'error' ? styles.errorList : styles.warningList}>
      {issues.map((it, i) => (
        <li key={i} className={styles.issue}>
          <span className={styles.issueIcon} aria-hidden="true">{tone === 'error' ? '✕' : '!'}</span>
          <span className={styles.issueText}>
            <span className={styles.srOnly}>{tone === 'error' ? 'Problem: ' : 'Suggestion: '}</span>
            {it.message}
            {it.hint && <span className={styles.issueHint}>{it.hint}</span>}
          </span>
          {onEdit && (
            <button type="button" className={styles.linkBtn} onClick={() => onEdit(path, it.line || 0)}>
              {it.line ? `Fix line ${it.line}` : 'Edit this page'}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function FileCard({ file, coAuthor, name, onToggleCoAuthor, onEdit, onRestart, onRemove, onRetry }) {
  const opts = { coAuthor, name };
  const s = fileStats(file, opts);
  const badge = file.kind === 'binary' ? 'Image' : file.kind === 'delete' ? 'Deleted' : file.isNew ? 'New page' : 'Edited';
  const errs = file.check?.errors || [];
  const warns = file.check?.warnings || [];
  const block = file.block ? BLOCK_TEXT[file.block.kind] : null;
  const state = file.block || errs.length ? 'bad' : file.checking || (file.kind === 'text' && !file.check) ? 'busy' : 'ok';
  const canEdit = file.kind === 'text' && onEdit && !['exists', 'missing'].includes(file.block?.kind);
  const after = file.kind === 'delete' ? '' : finalText(file, opts);
  const status = file.kind === 'delete' ? 'deleted' : file.isNew ? 'added' : 'modified';
  const showDiff = file.kind !== 'binary' && file.block?.kind !== 'fetch-failed';
  return (
    <section className={`${styles.file} ${styles[`file_${state}`]}`} aria-label={`${short(file.path)}: ${badge}`}>
      <header className={styles.fileHead}>
        <span className={styles.fileState} aria-hidden="true">{state === 'bad' ? '✕' : state === 'busy' ? '…' : '✓'}</span>
        <span className={styles.filePath} title={file.path}>{short(file.path)}</span>
        <span className={styles.badge}>{badge}</span>
        {s && !file.noop && <span className={styles.counts} aria-label={`${s.added} lines added, ${s.removed} lines removed`}><b className={styles.plus}>+{s.added}</b> <b className={styles.minus}>−{s.removed}</b></span>}
        <span className={styles.spacer} />
        {canEdit && <button type="button" className={styles.ghostBtn} onClick={() => onEdit(file.path, 0)}>Edit this page</button>}
      </header>

      {file.notice === 'merged' && (
        <p className={styles.noticeInfo}>
          <strong>This page was updated on GitHub since you opened it;</strong> your changes were combined with the new version.
          The comparison below shows the newest version on GitHub against what will be sent.
        </p>
      )}
      {file.notice === 'unverified' && (
        <p className={styles.noticeWarn}>
          The editor does not know which version of this page you started from (the change was saved by an older editor
          or is a translation). The comparison below is against the newest version on GitHub: make sure you are not
          removing anyone else&apos;s text.
        </p>
      )}
      {file.authorKept && (
        <p className={styles.noticeInfo}>The page&apos;s author line was kept as it was. Use the co-author box below to add yourself.</p>
      )}
      {file.notice === 'already-deleted' && <p className={styles.noticeInfo}>This page has already been removed on GitHub, so there is nothing to send for it.</p>}
      {file.noop && file.notice !== 'already-deleted' && !file.block && <p className={styles.noticeInfo}>No differences from the version on GitHub: this file will be left out.</p>}
      {file.kind === 'binary' && <p className={styles.muted}>Image file that your page uses. It will be added with your changes.</p>}

      {block && (
        <div className={styles.blockBox} role="group" aria-label={block.title}>
          <p className={styles.blockTitle}>{block.title}</p>
          <p>{block.body}</p>
          {file.block.kind === 'conflict' && file.block.regions?.length > 0 && <ConflictRegions regions={file.block.regions} />}
          <div className={styles.actionsRow}>
            {(file.block.kind === 'conflict' || file.block.kind === 'stale-legacy') && onRestart && (
              <button type="button" className={styles.primaryBtn} onClick={() => onRestart(file)}>
                Start again from the latest version
              </button>
            )}
            {file.block.kind === 'fetch-failed' && onRetry && <button type="button" className={styles.primaryBtn} onClick={onRetry}>Check again</button>}
            {['exists', 'missing', 'changed'].includes(file.block.kind) && onRemove && (
              <button type="button" className={styles.ghostBtn} onClick={() => onRemove(file.path)}>Remove from my changes</button>
            )}
          </div>
          {(file.block.kind === 'conflict' || file.block.kind === 'stale-legacy') && (
            <p className={styles.muted}>
              &quot;Start again&quot; opens the newest version with all of your changes that do not clash already added.
              Then redo the clashing part shown above. Your full version is kept so you can copy from it.
            </p>
          )}
          {file.kind === 'text' && <CopyBox text={file.ours || ''} />}
        </div>
      )}

      {file.checking && <p className={styles.muted} role="status">Checking this page…</p>}
      <IssueList issues={errs} tone="error" onEdit={canEdit ? onEdit : null} path={file.path} />
      <IssueList issues={warns} tone="warning" onEdit={canEdit ? onEdit : null} path={file.path} />

      {(canCoAuthor(file, name) || (coAuthor[file.path] && file.kind === 'text')) && onToggleCoAuthor && (
        <label className={styles.coAuthor}>
          <input type="checkbox" checked={!!coAuthor[file.path]} onChange={() => onToggleCoAuthor(file.path)} />
          I made a substantial addition to this page (add me as co-author)
        </label>
      )}
      {file.kind === 'text' && !file.isNew && name && hasAuthor(file.after, name) && (
        <p className={styles.muted}>You are already listed as an author of this page.</p>
      )}

      {showDiff && !file.noop && (
        <div className={styles.diff}>
          <DiffView files={[{ path: file.path, before: file.before || '', after: after || '', status }]} />
        </div>
      )}
    </section>
  );
}

/**
 * props: files, loading, error, coAuthor, name, submitting, notice,
 *        onToggleCoAuthor(path), onEdit(path, line), onRestart(file), onRemove(path), onRetry(), onClose(), onSubmit()
 */
export default function ReviewPanel({
  files = [], loading = false, error = '', coAuthor = {}, name = '', submitting = false, notice = '',
  onToggleCoAuthor, onEdit, onRestart, onRemove, onRetry, onClose, onSubmit,
}) {
  const summary = reviewSummary(files, { loading, error });
  const titleRef = useRef(null);
  const panelRef = useRef(null);
  useEffect(() => { titleRef.current?.focus(); }, []);
  const tone = summary.checking ? styles.sumBusy : summary.problems ? styles.sumBad : summary.canSubmit ? styles.sumOk : styles.sumBusy;
  return (
    <div
      className={styles.panel}
      role="dialog"
      aria-modal="true"
      aria-labelledby="review-title"
      ref={panelRef}
      onKeyDown={e => {
        if (e.key === 'Escape' && !submitting) { e.stopPropagation(); onClose?.(); return; }
        trapTab(e, panelRef.current);
      }}
    >
      <header className={styles.head}>
        <h3 id="review-title" className={styles.title} tabIndex={-1} ref={titleRef}>Review your changes</h3>
        <button type="button" className={styles.closeBtn} onClick={onClose} disabled={submitting} aria-label="Close the review and keep editing">✕</button>
      </header>
      <div className={styles.body}>
        <p className={styles.intro}>
          This is exactly what will be sent for review. <span className={styles.delSample}>Red lines</span> are removed,{' '}
          <span className={styles.addSample}>green lines</span> are added. Fix anything marked as a problem, then create the pull request.
        </p>
        {notice && <p className={styles.noticeWarn} role="alert">{notice}</p>}
        {loading && <p className={styles.muted} role="status">Getting the latest version of your pages from GitHub…</p>}
        {error && (
          <div className={styles.blockBox} role="alert">
            <p className={styles.blockTitle}>The review could not be prepared</p>
            <p>{error}</p>
            {onRetry && <button type="button" className={styles.primaryBtn} onClick={onRetry}>Try again</button>}
          </div>
        )}
        {!loading && !error && files.map(f => (
          <FileCard
            key={f.path}
            file={f}
            coAuthor={coAuthor}
            name={name}
            onToggleCoAuthor={onToggleCoAuthor}
            onEdit={onEdit}
            onRestart={onRestart}
            onRemove={onRemove}
            onRetry={onRetry}
          />
        ))}
      </div>
      <footer className={styles.foot}>
        <p id="review-summary" className={`${styles.summary} ${tone}`} role="status" aria-live="polite">
          <span aria-hidden="true">{summary.checking ? '…' : summary.problems ? '✕' : summary.canSubmit ? '✓' : '•'}</span> {summary.message}
        </p>
        <p className={styles.muted}>
          Have you finished editing? Anything you change after this goes into a separate pull request.
        </p>
        <div className={styles.actionsRow}>
          <span className={styles.spacer} />
          <button type="button" className={styles.ghostBtn} onClick={onClose} disabled={submitting}>Keep editing</button>
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={onSubmit}
            disabled={!summary.canSubmit || submitting}
            aria-describedby="review-summary"
            data-testid="create-pr"
          >
            {submitting ? 'Creating pull request…' : 'Create pull request'}
          </button>
        </div>
      </footer>
    </div>
  );
}
