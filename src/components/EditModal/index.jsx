import { useState, useEffect } from 'react';
import ReactDOM from 'react-dom';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import { fetchRawFile, fetchFileWithSha, createStructurePR, rawUrl, describeGitHubError } from '@site/src/utils/github';
import { splitFrontmatter, mdToHtml, htmlToMd, htmlToMdBody, joinPage, extractDataUriImages, IMAGE_DIR } from '@site/src/utils/markdown';
import { WysiwygEditor } from '@site/src/components/WysiwygEditor';
import ReviewPanel from '@site/src/components/StructureEditor/ReviewPanel';
import { useReview } from '@site/src/components/StructureEditor/useReview';
import { commitChanges, buildPrBody, reapplyOnLatest } from '@site/src/components/StructureEditor/review';
import reviewStyles from '@site/src/components/StructureEditor/review.module.css';
import styles from './index.module.css';

export { mdToHtml, htmlToMd, WysiwygEditor };

/** Turn co-located `images/<file>` refs into raw GitHub URLs so committed images preview. */
function resolveAssetsForDisplay(md, filePath) {
  const dir = filePath.replace(/\/[^/]+$/, '');
  const toUrl = name => rawUrl(`${dir}/${IMAGE_DIR}/${name}`);
  return String(md)
    .replace(/!\[([^\]]*)\]\((?:\.\/)?images\/([^)\s]+)\)/g, (_m, alt, name) => `![${alt}](${toUrl(name)})`)
    .replace(/(<img\b[^>]*?\bsrc=["'])(?:\.\/)?images\/([^"']+)(["'][^>]*>)/gi, (_m, pre, name, post) => `${pre}${toUrl(name)}${post}`);
}

/* ── Form field helper ───────────────────────────────────────────────── */

function FormField({ label, value, onChange, multiline }) {
  return (
    <div className={styles.formField}>
      <label className={styles.fieldLabel}>{label}</label>
      {multiline ? (
        <textarea
          className={styles.fieldInput}
          rows={4}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          type="text"
          className={styles.fieldInput}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}

/* ── Main Modal ──────────────────────────────────────────────────────── */

function ModalContent({ onClose, mode, filePath, itemId, itemData, pageTitle, initialMd }) {
  const { siteConfig } = useDocusaurusContext();
  const buildToken = siteConfig.customFields?.GITHUB_EDIT_TOKEN || '';

  const [token, setToken] = useState('');
  const [htmlContent, setHtmlContent] = useState('');
  const [frontmatter, setFrontmatter] = useState('');
  const [formData, setFormData] = useState({});
  const [fetching, setFetching] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(null);
  // The file exactly as loaded (text + blob sha): the base of the stale-base check and merge.
  const [original, setOriginal] = useState({ base: null, baseSha: null });
  const [editorKey, setEditorKey] = useState(0);
  const review = useReview();
  const [prMeta, setPrMeta] = useState(null); // { prTitle, intro, changes } of the submission under review

  useEffect(() => {
    const stored = sessionStorage.getItem('gh_edit_token');
    setToken(stored || buildToken);
  }, [buildToken]);

  useEffect(() => {
    if (mode === 'markdown' && filePath) {
      if (initialMd !== undefined) {
        const { frontmatter: fm, content } = splitFrontmatter(initialMd);
        setFrontmatter(fm);
        setHtmlContent(mdToHtml(resolveAssetsForDisplay(content, filePath)));
        setOriginal({ base: initialMd, baseSha: null });
        setEditorKey(k => k + 1); // the editor reads initialHtml once: remount it with the page
        return;
      }
      setFetching(true);
      setError('');
      const storedToken = sessionStorage.getItem('gh_edit_token') || buildToken || null;
      fetchFileWithSha(filePath, storedToken)
        .catch((e) => {
          if (e.status === 404) throw e;
          return fetchRawFile(filePath, { cache: 'no-store' }).then(text => ({ text, sha: null }));
        })
        .then(({ text: md, sha }) => {
          const { frontmatter: fm, content } = splitFrontmatter(md);
          setFrontmatter(fm);
          setHtmlContent(mdToHtml(resolveAssetsForDisplay(content, filePath)));
          setOriginal({ base: md, baseSha: sha });
          setEditorKey(k => k + 1);
        })
        .catch((err) => setError(`Failed to load content: ${describeGitHubError(err)}`))
        .finally(() => setFetching(false));
    } else if (itemData) {
      setFormData({ ...itemData });
    }
  }, [mode, filePath, itemData, initialMd]);

  const handleTokenChange = (val) => {
    setToken(val);
    if (val) sessionStorage.setItem('gh_edit_token', val);
    else sessionStorage.removeItem('gh_edit_token');
  };

  /** Step 1: build the change and open "Review your changes" (latest version, merge, checks). */
  const handleSubmit = async () => {
    if (!token.trim()) {
      setError('A GitHub personal access token is required.');
      return;
    }
    setError('');
    try {
      const changes = {};
      let prTitle, intro;

      if (mode === 'markdown') {
        const dir = filePath.replace(/\/[^/]+$/, '');
        const baseName = filePath.replace(/^.*\//, '').replace(/\.[^.]+$/, '');
        // Editor previews committed images via raw URLs — turn those back into
        // co-located images/ refs, then extract any newly-embedded base64 images.
        let md = htmlToMdBody(htmlContent).split(`${rawUrl(`${dir}/${IMAGE_DIR}/`)}`).join(`${IMAGE_DIR}/`);
        const extracted = extractDataUriImages(md, baseName);
        md = extracted.markdown;
        for (const a of extracted.assets) {
          changes[`${dir}/${IMAGE_DIR}/${a.name}`] = { op: 'upsert', content: a.base64, encoding: 'base64' };
        }
        changes[filePath] = { op: 'upsert', content: joinPage(frontmatter, md), ...baseFields() };
        prTitle = `Edit: ${pageTitle || filePath}`;
        intro = `Community-suggested edit for **${pageTitle || filePath}**.`;
      } else {
        // Card data: change the item in the newest version of the JSON file.
        const { text: raw, sha } = await fetchFileWithSha(filePath, token);
        const arr = JSON.parse(raw);
        const idx = arr.findIndex((item) => item.id === itemId);
        if (idx === -1) throw new Error('Item not found. The data may have changed. Please refresh and try again.');
        arr[idx] = { ...arr[idx], ...formData };
        changes[filePath] = { op: 'upsert', content: JSON.stringify(arr, null, 2) + '\n', base: raw, baseSha: sha };
        prTitle = `Edit ${mode} card: "${formData.title || formData.name || itemId}"`;
        intro = `Community-suggested edit for **${mode}** card \`${itemId}\`.`;
      }

      setPrMeta({ prTitle, intro, changes });
      review.start(changes, { token });
    } catch (err) {
      setError(err.message);
    }
  };

  function baseFields() {
    if (original.base === null) return {}; // unknown original: reviewed against the latest version
    return { base: original.base, baseSha: original.baseSha };
  }

  /** Step 2 (from the review): commit the final, merged text on top of the newest main. */
  const handleCreatePr = async () => {
    if (!prMeta) return;
    const files = review.state.files;
    const changeList = commitChanges(files);
    if (!changeList.length) { review.close(); setError('There are no differences to send.'); return; }
    setSubmitting(true);
    try {
      const body = buildPrBody(files).replace(/^Community-suggested playbook changes\./, prMeta.intro)
        .replace('_Submitted via the Contribute editor._', '_Submitted via the website editor._');
      const pr = await createStructurePR({ token, changes: changeList, prTitle: prMeta.prTitle, prBody: body });
      review.close();
      setSuccess(pr);
    } catch (err) {
      if (err?.code === 'stale') {
        review.start(prMeta.changes, { token, notice: 'This page changed on GitHub while you were reviewing, so nothing was sent. Please look at the updated review.' });
      } else {
        review.close();
        setError(describeGitHubError(err));
      }
    } finally {
      setSubmitting(false);
    }
  };

  /** "Start again from the latest version": newest text with the non-clashing edits re-applied. */
  const restartFromLatest = (file) => {
    if (!file.latest?.exists) return;
    review.close();
    if (mode !== 'markdown') { setError('The card was changed on GitHub meanwhile. Close this window, reload the page and edit it again.'); return; }
    const md = reapplyOnLatest(file);
    const { frontmatter: fm, content } = splitFrontmatter(md);
    setFrontmatter(fm);
    setHtmlContent(mdToHtml(resolveAssetsForDisplay(content, filePath)));
    setOriginal({ base: file.latest.text, baseSha: file.latest.sha });
    setEditorKey(k => k + 1);
    setError('The page now starts from its newest version with your changes that did not clash. Please redo the part that clashed, then submit again.');
  };

  const modeLabel = mode === 'markdown'
    ? `Suggest an edit: ${pageTitle || filePath}`
    : mode === 'news'
    ? 'Edit news card'
    : 'Edit community card';

  return (
    <div className={styles.overlay} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={styles.modal} role="dialog" aria-modal="true" aria-label={modeLabel}>
        {/* Header */}
        <div className={styles.modalHeader}>
          <h2 className={styles.modalTitle}>{modeLabel}</h2>
          <button className={styles.closeBtn} onClick={onClose} aria-label="Close">✕</button>
        </div>

        {/* Body */}
        <div className={styles.modalBody}>
          {success ? (
            <div className={styles.successBox}>
              <div className={styles.successIcon}>✓</div>
              <p className={styles.successText}>Pull request created successfully!</p>
              <a
                href={success.url}
                target="_blank"
                rel="noreferrer noopener"
                className={styles.prLink}
              >
                View PR #{success.number} on GitHub →
              </a>
              <p className={styles.successNote}>
                A maintainer will review and merge your suggested changes. Thank you!
              </p>
              <button className={styles.closeSuccessBtn} onClick={onClose}>Close</button>
            </div>
          ) : (
            <>
              {/* Markdown WYSIWYG editor */}
              {mode === 'markdown' && (
                <div className={styles.editorSection}>
                  {fetching ? (
                    <div className={styles.loadingBox}>Loading content from GitHub…</div>
                  ) : (
                    <WysiwygEditor key={editorKey} initialHtml={htmlContent} onChange={setHtmlContent} />
                  )}
                </div>
              )}

              {/* News card fields */}
              {mode === 'news' && (
                <div className={styles.formSection}>
                  <FormField label="Date" value={formData.date || ''} onChange={(v) => setFormData((d) => ({ ...d, date: v }))} />
                  <FormField label="Tag / Category" value={formData.tag || ''} onChange={(v) => setFormData((d) => ({ ...d, tag: v }))} />
                  <FormField label="Title" value={formData.title || ''} onChange={(v) => setFormData((d) => ({ ...d, title: v }))} />
                  <FormField label="Body text" value={formData.body || ''} onChange={(v) => setFormData((d) => ({ ...d, body: v }))} multiline />
                  <FormField label="Link URL (optional)" value={formData.href || ''} onChange={(v) => setFormData((d) => ({ ...d, href: v || null }))} />
                </div>
              )}

              {/* Community card fields */}
              {mode === 'community' && (
                <div className={styles.formSection}>
                  <FormField label="Name" value={formData.name || ''} onChange={(v) => setFormData((d) => ({ ...d, name: v }))} />
                  <FormField label="Website URL" value={formData.url || ''} onChange={(v) => setFormData((d) => ({ ...d, url: v }))} />
                  <FormField label="Role / Description" value={formData.role || ''} onChange={(v) => setFormData((d) => ({ ...d, role: v }))} />
                </div>
              )}

              {/* Token */}
              <div className={styles.tokenSection}>
                <div className={styles.tokenRow}>
                  <label htmlFor="gh-token" className={styles.tokenLabel}>
                    GitHub Personal Access Token
                  </label>
                  <a
                    href="https://github.com/settings/tokens/new?scopes=public_repo&description=Masakhane+Playbook+Edit"
                    target="_blank"
                    rel="noreferrer noopener"
                    className={styles.tokenCreateLink}
                  >
                    Create one →
                  </a>
                </div>
                <input
                  id="gh-token"
                  type="password"
                  className={styles.tokenInput}
                  value={token}
                  onChange={(e) => handleTokenChange(e.target.value)}
                  placeholder="ghp_xxxxxxxxxxxx"
                  autoComplete="off"
                />
                <p className={styles.tokenHint}>
                  Your token stays in your browser session only. It needs <code>public_repo</code> scope to create a pull request.
                </p>
              </div>

              {error && <div className={styles.errorBox}>{error}</div>}

              {/* Actions */}
              <div className={styles.actions}>
                <button className={styles.cancelBtn} onClick={onClose} type="button">
                  Cancel
                </button>
                <button
                  className={styles.submitBtn}
                  onClick={handleSubmit}
                  disabled={submitting || fetching || review.state.open}
                  type="button"
                >
                  {submitting ? 'Creating pull request…' : 'Review and submit'}
                </button>
              </div>
            </>
          )}
        </div>
        {review.state.open && (
          <div className={reviewStyles.overlay}>
            <ReviewPanel
              files={review.state.files}
              loading={review.state.loading}
              error={review.state.error}
              notice={review.state.notice}
              submitting={submitting}
              onEdit={() => review.close()}
              onRestart={restartFromLatest}
              onRetry={() => prMeta && review.start(prMeta.changes, { token })}
              onClose={() => { if (!submitting) review.close(); }}
              onSubmit={handleCreatePr}
            />
          </div>
        )}
      </div>
    </div>
  );
}

export default function EditModal(props) {
  if (typeof window === 'undefined' || !props.isOpen) return null;
  return ReactDOM.createPortal(
    <ModalContent {...props} />,
    document.body
  );
}

/* ── Edit Button (convenience wrapper) ──────────────────────────────── */

export function EditButton({ className, label, ...modalProps }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={className || styles.editBtn}
        onClick={() => setOpen(true)}
        title={label || 'Suggest an edit'}
        aria-label={label || 'Suggest an edit'}
      >
        <span className={styles.editBtnIcon}>✏</span>
        {label && <span>{label}</span>}
      </button>
      <EditModal isOpen={open} onClose={() => setOpen(false)} {...modalProps} />
    </>
  );
}

/* ── Inline card edit button (pencil icon only) ──────────────────────── */

export function CardEditButton(props) {
  return (
    <EditButton
      {...props}
      className={styles.cardEditBtn}
      label={null}
    />
  );
}
