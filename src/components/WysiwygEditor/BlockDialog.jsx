import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icons';
import {
  CODE_LANGS, CALLOUT_TYPES, generateFromFields, validateUrl, validateCitation, citationMarkdown,
  suggestRefId, REF_ID_RE,
} from './blocks';
import styles from './index.module.css';

const TITLES = {
  code: ['Code block', 'code'],
  callout: ['Callout box', 'callout'],
  table: ['Table', 'table'],
  image: ['Image', 'image'],
  video: ['Video', 'video'],
  details: ['Collapsible section', 'details'],
  citation: ['Citation', 'citation'],
  link: ['Link', 'link'],
  raw: ['Raw Markdown', 'markdown'],
  divider: ['Divider', 'divider'],
};

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Modal shell: focus trap, Esc closes, focus starts in the first field. */
export function Modal({ title, icon, color, onClose, children, footer, labelId }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const first = el.querySelector('[data-autofocus]') || el.querySelector('input, select, textarea') || el.querySelector(FOCUSABLE);
    if (first) first.focus();
  }, []);
  const onKeyDown = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); return; }
    if (e.key !== 'Tab') return;
    if (e.target && e.target.getAttribute && e.target.getAttribute('data-tab-spaces') === '1' && !e.shiftKey) return;
    const list = Array.from(ref.current.querySelectorAll(FOCUSABLE)).filter(n => n.offsetParent !== null || n === document.activeElement || typeof n.offsetParent === 'undefined');
    if (!list.length) return;
    const first = list[0], last = list[list.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  const body = (
    <div className={styles.overlay} onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby={labelId} onKeyDown={onKeyDown}>
        <div className={styles.dialogHead}>
          <span className={styles.menuIcon} data-color={color}><Icon name={icon} /></span>
          <h2 id={labelId} className={styles.dialogTitle}>{title}</h2>
          <button type="button" className={styles.iconBtn} aria-label="Close dialog" title="Close (Esc)" onClick={onClose}><Icon name="close" /></button>
        </div>
        <div className={styles.dialogBody}>{children}</div>
        <div className={styles.dialogFoot}>{footer}</div>
      </div>
    </div>
  );
  return typeof document !== 'undefined' ? createPortal(body, document.body) : body;
}

function Field({ label, hint, error, warn, children, id }) {
  return (
    <div className={styles.field}>
      <label className={styles.fieldLabel} htmlFor={id}>{label}</label>
      {children}
      {hint && !error && <div className={styles.fieldHint}>{hint}</div>}
      {error && <div className={styles.fieldError} role="alert"><Icon name="warn" size={14} /> {error}</div>}
      {!error && warn && <div className={styles.fieldWarn}><Icon name="warn" size={14} /> {warn}</div>}
    </div>
  );
}

/** textarea where Tab inserts 4 spaces (code only) */
function CodeArea({ value, onChange, id, rows = 12 }) {
  return (
    <textarea
      id={id}
      data-tab-spaces="1"
      className={`${styles.input} ${styles.mono}`}
      rows={rows}
      spellCheck={false}
      value={value}
      onChange={e => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Tab' && !e.shiftKey) {
          e.preventDefault();
          const t = e.currentTarget;
          const s = t.selectionStart, en = t.selectionEnd;
          const v = t.value.slice(0, s) + '    ' + t.value.slice(en);
          onChange(v);
          requestAnimationFrame(() => { t.selectionStart = t.selectionEnd = s + 4; });
        }
      }}
    />
  );
}

/* ── per-type forms ───────────────────────────────────────────────────── */

function CodeForm({ f, set, uid }) {
  return (
    <>
      <div className={styles.row}>
        <Field label="Language" id={`${uid}-lang`} hint="Used for colouring the code on the website.">
          <select id={`${uid}-lang`} className={styles.input} value={f.lang} onChange={e => set({ lang: e.target.value })} data-autofocus>
            <option value="">None (plain)</option>
            {CODE_LANGS.map(l => <option key={l} value={l}>{l}</option>)}
            <option value="other">Other…</option>
          </select>
        </Field>
        {f.lang === 'other' && (
          <Field label="Other language" id={`${uid}-other`} error={f.otherLang && !/^[\w+#.-]+$/.test(f.otherLang) ? 'One word, such as r, sql or javascript.' : null}>
            <input id={`${uid}-other`} className={styles.input} value={f.otherLang} onChange={e => set({ otherLang: e.target.value })} placeholder="e.g. r, sql, javascript" />
          </Field>
        )}
        <Field label="File name (optional)" id={`${uid}-title`} hint="Shown above the code, e.g. clean_text.py">
          <input id={`${uid}-title`} className={styles.input} value={f.title} onChange={e => set({ title: e.target.value })} placeholder="example.py" />
        </Field>
      </div>
      <Field label="Code" id={`${uid}-code`} hint="Paste or type the code exactly. Tab adds 4 spaces; Shift+Tab leaves the box.">
        <CodeArea id={`${uid}-code`} value={f.code} onChange={v => set({ code: v })} />
      </Field>
    </>
  );
}

function CalloutForm({ f, set, uid }) {
  return (
    <>
      <div className={styles.fieldLabel} id={`${uid}-kind`}>Kind of box</div>
      <div className={styles.kindGrid} role="radiogroup" aria-labelledby={`${uid}-kind`}>
        {CALLOUT_TYPES.map(c => (
          <button
            key={c.id}
            type="button"
            role="radio"
            aria-checked={f.kind === c.id}
            data-kind={c.type}
            data-autofocus={f.kind === c.id ? true : undefined}
            className={styles.kindTile}
            onClick={() => {
              const prevDef = CALLOUT_TYPES.find(x => x.id === f.kind);
              const patch = { kind: c.id };
              if (c.defaultTitle && !f.title) patch.title = c.defaultTitle;
              if (!c.defaultTitle && prevDef && prevDef.defaultTitle && f.title === prevDef.defaultTitle) patch.title = '';
              if (c.id === 'keypoints') patch.bullets = true;
              set(patch);
            }}
          >
            <b>{c.label}</b><span>{c.desc}</span>
          </button>
        ))}
      </div>
      <Field label="Title (optional)" id={`${uid}-title`} hint="Leave empty to use the standard title (Note, Tip, Warning…).">
        <input id={`${uid}-title`} className={styles.input} value={f.title} onChange={e => set({ title: e.target.value })} />
      </Field>
      <Field label="Text inside the box" id={`${uid}-body`} hint={f.bullets ? 'One point per line. Each line becomes a bullet point.' : 'Markdown is allowed. Leave a blank line between paragraphs.'}>
        <textarea id={`${uid}-body`} className={styles.input} rows={7} value={f.body} onChange={e => set({ body: e.target.value })} />
      </Field>
      <label className={styles.check}>
        <input type="checkbox" checked={!!f.bullets} onChange={e => set({ bullets: e.target.checked })} /> Each line is a bullet point
      </label>
    </>
  );
}

function resizeRows(rows, nr, nc) {
  const out = [];
  for (let r = 0; r < nr; r++) out.push(Array.from({ length: nc }, (_, c) => (rows[r] && rows[r][c]) || ''));
  return out;
}

function TableForm({ f, set, uid }) {
  const nr = f.rows.length;
  const nc = f.rows[0] ? f.rows[0].length : 1;
  const setSize = (r, c) => {
    const R = Math.max(1, Math.min(30, r || 1));
    const C = Math.max(1, Math.min(10, c || 1));
    set({ rows: resizeRows(f.rows, R, C), align: Array.from({ length: C }, (_, k) => (f.align && f.align[k]) || '') });
  };
  return (
    <>
      <div className={styles.row}>
        <Field label="Rows" id={`${uid}-r`} hint={f.header ? 'Including the header row' : null}>
          <input id={`${uid}-r`} type="number" min="1" max="30" className={styles.input} value={nr} onChange={e => setSize(+e.target.value, nc)} data-autofocus />
        </Field>
        <Field label="Columns" id={`${uid}-c`}>
          <input id={`${uid}-c`} type="number" min="1" max="10" className={styles.input} value={nc} onChange={e => setSize(nr, +e.target.value)} />
        </Field>
        <label className={styles.check} style={{ alignSelf: 'center' }}>
          <input type="checkbox" checked={!!f.header} onChange={e => set({ header: e.target.checked })} /> First row is the header
        </label>
      </div>
      <div className={styles.fieldHint}>Type into the cells. Use `backticks` for code, **stars** for bold. A | in a cell is escaped for you.</div>
      <div className={styles.gridWrap}>
        <table className={styles.grid}>
          <tbody>
            {f.rows.map((row, r) => (
              <tr key={r} data-header={f.header && r === 0 ? '1' : undefined}>
                {row.map((cell, c) => (
                  <td key={c}>
                    <input
                      className={styles.cell}
                      aria-label={`${f.header && r === 0 ? 'Header' : 'Row ' + (f.header ? r : r + 1)}, column ${c + 1}`}
                      value={cell}
                      onChange={e => set({ rows: f.rows.map((rr, i) => (i === r ? rr.map((cc, j) => (j === c ? e.target.value : cc)) : rr)) })}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function ImageForm({ f, set, uid, errors }) {
  const fileRef = useRef(null);
  const isData = /^data:image\//.test(f.url);
  return (
    <>
      <Field label="Image address or path" id={`${uid}-url`} error={errors.url} hint="A web address (https://…) or a path such as images/my-figure.png. Or upload a file.">
        <div className={styles.inline}>
          <input id={`${uid}-url`} className={styles.input} value={isData ? `(uploaded file${f.fileName ? ': ' + f.fileName : ''})` : f.url} readOnly={isData}
            onChange={e => set({ url: e.target.value })} placeholder="images/figure.png" data-autofocus />
          <button type="button" className={styles.btnSoft} onClick={() => (isData ? set({ url: '', fileName: '' }) : fileRef.current && fileRef.current.click())}>
            <Icon name={isData ? 'close' : 'upload'} size={16} /> {isData ? 'Remove file' : 'Upload…'}
          </button>
          <input ref={fileRef} type="file" accept="image/*" hidden aria-label="Upload an image file" onChange={(e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = ev => set({ url: String(ev.target.result), fileName: file.name, alt: f.alt || file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ') });
            reader.readAsDataURL(file);
            e.target.value = '';
          }} />
        </div>
      </Field>
      <Field label="Alt text (required)" id={`${uid}-alt`} error={errors.alt} hint="Describe the image for readers who cannot see it.">
        <input id={`${uid}-alt`} className={styles.input} value={f.alt} onChange={e => set({ alt: e.target.value })} />
      </Field>
      <Field label="Caption (optional)" id={`${uid}-cap`} hint="Shown in italics under the image.">
        <input id={`${uid}-cap`} className={styles.input} value={f.caption} onChange={e => set({ caption: e.target.value })} />
      </Field>
    </>
  );
}

function VideoForm({ f, set, uid, errors }) {
  return (
    <Field label="Video address" id={`${uid}-url`} error={errors.url} hint="A YouTube or Vimeo link, or a direct link to an .mp4 / .webm file.">
      <input id={`${uid}-url`} className={styles.input} value={f.url} onChange={e => set({ url: e.target.value })} placeholder="https://www.youtube.com/watch?v=…" data-autofocus />
    </Field>
  );
}

function DetailsForm({ f, set, uid, errors }) {
  return (
    <>
      <Field label="Summary (always visible)" id={`${uid}-sum`} error={errors.summary}>
        <input id={`${uid}-sum`} className={styles.input} value={f.summary} onChange={e => set({ summary: e.target.value })} placeholder="Additional references" data-autofocus />
      </Field>
      <Field label="Hidden content" id={`${uid}-body`} hint="Shown when the reader opens the section. Markdown is allowed (lists, links, bold).">
        <textarea id={`${uid}-body`} className={styles.input} rows={8} value={f.body} onChange={e => set({ body: e.target.value })} />
      </Field>
    </>
  );
}

function CitationForm({ f, set, uid, errors, warnings, refPath, referenceIds }) {
  const listId = `${uid}-ids`;
  return (
    <>
      <div className={styles.row}>
        <Field label="First author's surname" id={`${uid}-s`} error={errors.surname}>
          <input id={`${uid}-s`} className={styles.input} value={f.surname} onChange={e => set({ surname: e.target.value })} placeholder="Chen" data-autofocus />
        </Field>
        <Field label="Year" id={`${uid}-y`} error={errors.year}>
          <input id={`${uid}-y`} className={styles.input} value={f.year} onChange={e => set({ year: e.target.value })} placeholder="2015" inputMode="numeric" />
        </Field>
      </div>
      <div className={styles.row}>
        <label className={styles.check}>
          <input type="checkbox" checked={!!f.etAl} onChange={e => set({ etAl: e.target.checked })} /> Three or more authors (“et al.”)
        </label>
        {!f.etAl && (
          <Field label="Second author's surname (optional)" id={`${uid}-s2`}>
            <input id={`${uid}-s2`} className={styles.input} value={f.second} onChange={e => set({ second: e.target.value })} />
          </Field>
        )}
      </div>
      <Field label="Reference id in references.md" id={`${uid}-id`} error={f.id ? errors.id : null} warn={warnings.id}
        hint="The anchor of the entry in the references page, e.g. chen-2015-coco-captions.">
        <div className={styles.inline}>
          <input id={`${uid}-id`} className={`${styles.input} ${styles.mono}`} list={referenceIds ? listId : undefined} value={f.id} onChange={e => set({ id: e.target.value.trim() })} placeholder="surname-year" />
          <button type="button" className={styles.btnSoft} disabled={!f.surname || !f.year} onClick={() => set({ id: suggestRefId(f.surname, f.year) })}>Suggest</button>
        </div>
        {referenceIds && <datalist id={listId}>{referenceIds.slice(0, 2000).map(i => <option key={i} value={i} />)}</datalist>}
      </Field>
      <div className={styles.preview} aria-live="polite">
        <span className={styles.previewLabel}>Inserted text</span>
        <code>{citationMarkdown({ ...f, surname: f.surname || 'Surname', year: f.year || 'year', id: f.id || 'id' }, refPath)}</code>
      </div>
    </>
  );
}

export function LinkForm({ f, set, uid, refPath, errors }) {
  const v = validateUrl(f.url);
  const showCheck = f.url.trim() !== '';
  return (
    <>
      <Field label="Text to show" id={`${uid}-t`} error={errors && errors.text}>
        <input id={`${uid}-t`} className={styles.input} value={f.text} onChange={e => set({ text: e.target.value })} data-autofocus={!f.text ? true : undefined} />
      </Field>
      <Field label="Address (URL)" id={`${uid}-u`} hint="https://…, a page path such as ../asr/index.md, or #a-heading-on-this-page.">
        <input id={`${uid}-u`} className={`${styles.input} ${styles.mono}`} value={f.url} onChange={e => set({ url: e.target.value })} placeholder="https://" data-autofocus={f.text ? true : undefined} />
      </Field>
      {showCheck && (
        <div className={styles.check2} data-level={v.level} role={v.level === 'error' ? 'alert' : 'status'}>
          <Icon name={v.level === 'ok' ? 'check' : 'warn'} size={15} />
          <span>{v.message}</span>
          {v.fix && <button type="button" className={styles.btnLink} onClick={() => set({ url: v.fix, ...(v.text && !f.text ? { text: v.text } : {}) })}>Use “{v.fix.length > 48 ? v.fix.slice(0, 47) + '…' : v.fix}”</button>}
        </div>
      )}
      <details className={styles.helper}>
        <summary>Link to a reference (references.md)</summary>
        <div className={styles.inline}>
          <input aria-label="Reference id" className={`${styles.input} ${styles.mono}`} value={f.refId || ''} placeholder="chen-2015-coco-captions" onChange={e => set({ refId: e.target.value.trim() })} />
          <button type="button" className={styles.btnSoft} disabled={!REF_ID_RE.test(f.refId || '')} onClick={() => set({ url: `${refPath}#${f.refId}` })}>Use</button>
        </div>
        <div className={styles.fieldHint}>Makes the address {refPath}#id. For a full “(Author, year)” citation use Insert → Citation.</div>
      </details>
    </>
  );
}

function RawForm({ f, set, uid, kindLabel, checks }) {
  return (
    <>
      <div className={styles.notice}>
        <Icon name="warn" size={16} />
        <span>This block uses special code ({kindLabel}). A small mistake here can stop the whole site from building. Change it only if you know what it does; if you are unsure, press Cancel.</span>
      </div>
      <Field label="Markdown source" id={`${uid}-src`}>
        <CodeArea id={`${uid}-src`} value={f.source} onChange={v => set({ source: v })} rows={14} />
      </Field>
      {checks && checks.length > 0 && (
        <ul className={styles.checkList}>
          {checks.map((c, i) => <li key={i}><Icon name="warn" size={14} /> {c.message}{c.hint ? ` ${c.hint}` : ''}</li>)}
        </ul>
      )}
    </>
  );
}

/* ── validation ───────────────────────────────────────────────────────── */

function validate(type, f, referenceIds) {
  const errors = {};
  let warnings = {};
  if (type === 'image') {
    if (!f.url.trim()) errors.url = 'Type an address or upload an image.';
    else if (!/^data:image\//.test(f.url)) {
      const v = validateUrl(f.url);
      if (v.level === 'error') errors.url = v.message;
    }
    if (!f.alt.trim()) errors.alt = 'Alt text is required: describe what the image shows.';
  } else if (type === 'video') {
    if (!/^https?:\/\/\S+$/.test(f.url.trim())) errors.url = 'Type a full web address starting with https://';
  } else if (type === 'details') {
    if (!f.summary.trim()) errors.summary = 'Type the summary line readers click to open the section.';
  } else if (type === 'code') {
    if (!f.code.trim()) errors.code = 'Type or paste some code.';
    if (f.lang === 'other' && !/^[\w+#.-]+$/.test(f.otherLang || '')) errors.lang = 'Type the language name.';
  } else if (type === 'citation') {
    const v = validateCitation(f, referenceIds);
    Object.assign(errors, v.errors);
    warnings = v.warnings;
  } else if (type === 'link') {
    if (!f.text.trim()) errors.text = 'Type the text to show.';
    const v = validateUrl(f.url);
    if (v.level === 'error') errors.url = v.message;
  }
  return { errors, warnings };
}

/* ── dialog ───────────────────────────────────────────────────────────── */

/**
 * props: type, mode ('insert' | 'edit'), initial (fields), originalSrc, kindLabel,
 *        onSave(result), onDelete?, onCancel, refPath, referenceIds, quickCheck?
 * onSave receives markdown source for block types, { fields, markdown } for citation and
 * { text, url } for link (`unlink: true` to remove a link).
 */
export function BlockDialog({ type, mode, initial, originalSrc, kindLabel, onSave, onDelete, onCancel, refPath = '../references.md', referenceIds = null, quickCheck = null }) {
  const uid = useId().replace(/:/g, '');
  const [f, setF] = useState(() => ({ ...initial }));
  const [tried, setTried] = useState(false);
  const set = patch => setF(prev => ({ ...prev, ...patch }));
  const { errors, warnings } = useMemo(() => validate(type, f, referenceIds), [type, f, referenceIds]);
  const shownErrors = tried ? errors : (type === 'citation' ? Object.fromEntries(Object.entries(errors).filter(([k]) => f[k])) : {});
  const [title, icon] = TITLES[type] || ['Block', 'paragraph'];
  const color = { code: 'dark', callout: 'orange', table: 'green', image: 'gold', video: 'orange', details: 'slate', citation: 'blue', link: 'blue', raw: 'slate', divider: 'slate' }[type];

  const source = useMemo(() => (['code', 'callout', 'table', 'image', 'video', 'details', 'raw'].includes(type) ? generateFromFields(type, f) : ''), [type, f]);
  const checks = useMemo(() => {
    if (type !== 'raw' || !quickCheck) return null;
    try {
      const r = quickCheck(f.source + '\n', { originalMd: (originalSrc || '') + '\n' });
      return [...(r.errors || []), ...(r.warnings || [])].slice(0, 5);
    } catch { return null; }
  }, [type, f, quickCheck, originalSrc]);

  const unchanged = mode === 'edit' && JSON.stringify(f) === JSON.stringify(initial);

  const save = () => {
    if (Object.keys(errors).length) { setTried(true); return; }
    if (type === 'link') { onSave({ text: f.text, url: f.url.trim() }); return; }
    if (type === 'citation') { onSave({ fields: f, markdown: citationMarkdown(f, refPath) }); return; }
    if (unchanged && originalSrc != null) { onSave(originalSrc); return; }
    if (type === 'raw' && !f.source.trim()) { onDelete ? onDelete() : onCancel(); return; }
    onSave(source);
  };

  const formProps = { f, set, uid, errors: shownErrors, warnings, refPath, referenceIds };
  const footer = (
    <>
      {mode === 'edit' && onDelete && (
        <button type="button" className={styles.btnDanger} onClick={onDelete}>
          <Icon name="trash" size={16} /> {type === 'link' ? 'Remove link' : 'Delete block'}
        </button>
      )}
      <span className={styles.spacer} />
      <button type="button" className={styles.btnSoft} onClick={onCancel}>Cancel</button>
      {type !== 'divider' && (
        <button type="button" className={styles.btnPrimary} onClick={save} data-testid="dialog-save">
          <Icon name="check" size={16} /> {mode === 'edit' ? 'Save' : 'Insert'}
        </button>
      )}
    </>
  );

  return (
    <Modal title={`${mode === 'edit' ? 'Edit' : 'Insert'} ${title.toLowerCase().replace(/^raw markdown$/, 'raw Markdown')}`} icon={icon} color={color} onClose={onCancel} footer={footer} labelId={`${uid}-dlgtitle`}>
      <form onSubmit={e => { e.preventDefault(); save(); }} onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); }
      }}>
        {type === 'code' && <CodeForm {...formProps} />}
        {type === 'callout' && <CalloutForm {...formProps} />}
        {type === 'table' && <TableForm {...formProps} />}
        {type === 'image' && <ImageForm {...formProps} />}
        {type === 'video' && <VideoForm {...formProps} />}
        {type === 'details' && <DetailsForm {...formProps} />}
        {type === 'citation' && <CitationForm {...formProps} />}
        {type === 'link' && <LinkForm {...formProps} />}
        {type === 'raw' && <RawForm {...formProps} kindLabel={kindLabel || 'HTML, a component or maths'} checks={checks} />}
        {type === 'divider' && <p className={styles.fieldHint}>A horizontal line that separates two parts of the page.</p>}
        {tried && Object.keys(errors).length > 0 && (
          <div className={styles.fieldError} role="alert">
            <Icon name="warn" size={14} /> {Object.values(errors)[0]}
          </div>
        )}
        {source && type !== 'raw' && (
          <details className={styles.helper}>
            <summary>Show the Markdown that will be saved</summary>
            <pre className={styles.srcPreview}>{source.length > 4000 ? source.slice(0, 4000) + '\n…' : source}</pre>
          </details>
        )}
        {unchanged && <div className={styles.fieldHint}>No changes yet: saving keeps the block exactly as it is.</div>}
        <button type="submit" hidden tabIndex={-1} aria-hidden="true" />
      </form>
    </Modal>
  );
}
