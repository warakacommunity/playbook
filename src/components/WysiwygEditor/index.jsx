/**
 * WysiwygEditor: the visual editor of the Contribute tool.
 *
 * Props (all but the first two optional):
 *   initialHtml      block HTML from mdToHtml() (read once on mount; remount with `key` to reload)
 *   onChange(html)   called after every edit with clean block HTML for htmlToMd()/htmlToMdBody()
 *                    (never called on mount, so callers can use it as a "dirty" signal)
 *   onRequestSource  () => void. When given, a "Markdown" button appears in the toolbar (switch to the
 *                    source tab).
 *   pagePath         repo path of the page being edited (e.g. "docs/asr/index.md"); used to build the
 *                    relative link to references.md for citations. Default "../references.md".
 *   referenceIds     array of anchor ids in docs/references.md; enables suggestions and a warning
 *                    for unknown ids in the citation dialog.
 *
 * Behaviour (see SPEC Contract 4): pasted content is sanitised, Tab never inserts spaces in the text
 * (it indents list items), empty headings never reach the markdown, links are validated in a dialog,
 * code fences / tables / callouts / HTML are protected cards edited through dialogs, and a "/" on an
 * empty line opens the block menu. SSR-safe: no window/document access at import or render time.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { renderCard, decodeSrc } from '../../utils/markdown.js';
import { quickCheck } from '../../utils/mdCheck.js';
import {
  INSERT_ITEMS, filterItems, describeCard, emptyFields, skeletonHtml, DIVIDER_SOURCE, citationHtml, refPathFor,
} from './blocks';
import { sanitizePasteHtml, plainTextToHtml, looksLikeMarkdown, markdownToEditorHtml } from './paste';
import {
  normaliseLive, cleanForOutput, topBlockOf, isCard, isEmptyBlock, fixEmptyHeading, trimRangeWhitespace, decorateCard,
} from './editorDom';
import { InsertMenu } from './InsertMenu';
import { BlockDialog } from './BlockDialog';
import { Icon } from './icons';
import styles from './index.module.css';

const BLOCK_STYLES = [
  { v: 'p', label: 'Paragraph' },
  { v: 'h2', label: 'Heading 2' },
  { v: 'h3', label: 'Heading 3' },
  { v: 'h4', label: 'Heading 4' },
];

const tagOf = n => (n && n.nodeType === 1 ? n.tagName.toLowerCase() : '');

/**
 * New blocks were inserted after `block`: the page-end marker (and the page's trailing whitespace)
 * moves to `last`, and `block` is followed by a blank line.
 */
function separate(block, last) {
  if (block.hasAttribute('data-eof') && last && last !== block) {
    last.setAttribute('data-eof', '1');
    last.setAttribute('data-gap', block.getAttribute('data-gap') ?? '\n');
    block.removeAttribute('data-eof');
    block.setAttribute('data-gap', '\n\n');
    return;
  }
  const g = block.getAttribute('data-gap');
  if (g != null && !/\n[ \t]*\n/.test(g)) block.setAttribute('data-gap', '\n\n');
}
const KIND_LABELS = { html: 'HTML or a component', math: 'maths', import: 'an MDX import or export', other: 'special Markdown', admonition: 'a nested callout', details: 'an HTML collapsible section', table: 'a table', code: 'code' };

function TB({ icon, label, title, onAction, pressed, showLabel = false, disabled }) {
  return (
    <button
      type="button"
      className={styles.toolBtn}
      title={title || label}
      aria-label={label}
      aria-pressed={pressed == null ? undefined : !!pressed}
      disabled={disabled}
      onMouseDown={e => e.preventDefault()}
      onClick={onAction}
    >
      <Icon name={icon} />
      {showLabel && <span className={styles.toolLabel}>{label}</span>}
    </button>
  );
}

export function WysiwygEditor({ initialHtml, onChange, onRequestSource, pagePath, referenceIds }) {
  const editorRef = useRef(null);
  const scrollRef = useRef(null);
  const insertBtnRef = useRef(null);
  const initialized = useRef(false);
  const savedRange = useRef(null);
  const lastBlock = useRef(null);
  const slashDismissed = useRef(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const uid = useId().replace(/:/g, '');

  const [menu, setMenu] = useState(null); // { mode: 'insert'|'slash', filter, active, anchor, pos }
  const [dialog, setDialog] = useState(null);
  const [pasteOffer, setPasteOffer] = useState(null);
  const [hover, setHover] = useState(null); // { card, top, left, chip }
  const [blockStyle, setBlockStyle] = useState('p');
  const [marks, setMarks] = useState({ bold: false, italic: false, code: false, link: false, ul: false, ol: false, quote: false });
  const [toast, setToast] = useState(null); // { text, undo? }
  const refPath = useMemo(() => refPathFor(pagePath), [pagePath]);

  /* ── basics ─────────────────────────────────────────────────────────── */

  useEffect(() => {
    const el = editorRef.current;
    if (!el || initialized.current) return;
    el.innerHTML = initialHtml || '';
    normaliseLive(el);
    initialized.current = true;
    try {
      document.execCommand('defaultParagraphSeparator', false, 'p');
      document.execCommand('styleWithCSS', false, false);
    } catch { /* not supported */ }
  }, [initialHtml]);

  const emit = useCallback(() => {
    const el = editorRef.current;
    if (!el || !onChangeRef.current) return;
    onChangeRef.current(cleanForOutput(el));
  }, []);

  const afterChange = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    normaliseLive(el);
    emit();
  }, [emit]);

  const showToast = useCallback((text, undo) => {
    setToast({ text, undo, id: Date.now() });
  }, []);
  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), toast.undo ? 8000 : 4000);
    return () => clearTimeout(t);
  }, [toast]);

  /** the current selection range when it is inside the editable text (not in a card) */
  const currentRange = useCallback(() => {
    const el = editorRef.current;
    if (!el || typeof window === 'undefined') return null;
    const sel = window.getSelection();
    if (sel && sel.rangeCount) {
      const r = sel.getRangeAt(0);
      if (el.contains(r.startContainer) && !(r.startContainer.parentElement || r.startContainer).closest?.('.md-card')) return r.cloneRange();
    }
    const s = savedRange.current;
    if (s && el.contains(s.startContainer)) return s.cloneRange();
    return null;
  }, []);

  const restoreRange = useCallback((r) => {
    const el = editorRef.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    const range = r || savedRange.current;
    if (range && el.contains(range.startContainer)) {
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }
  }, []);

  const placeCaret = useCallback((node, atEnd = false) => {
    const el = editorRef.current;
    if (!el || !node) return;
    el.focus({ preventScroll: true });
    const r = document.createRange();
    r.selectNodeContents(node);
    r.collapse(!atEnd);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
    savedRange.current = r.cloneRange();
    if (node.scrollIntoView) node.scrollIntoView({ block: 'nearest' });
  }, []);

  /* ── toolbar state ──────────────────────────────────────────────────── */

  const refreshState = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !el.contains(sel.anchorNode)) return;
    savedRange.current = sel.getRangeAt(0).cloneRange();
    const block = topBlockOf(sel.anchorNode, el);
    if (lastBlock.current && lastBlock.current !== block) fixEmptyHeading(lastBlock.current);
    lastBlock.current = block;
    const t = tagOf(block);
    setBlockStyle(['h2', 'h3', 'h4'].includes(t) ? t : t === 'p' ? 'p' : /^h[156]$/.test(t) ? t : 'other');
    const at = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement;
    const q = c => { try { return document.queryCommandState(c); } catch { return false; } };
    setMarks({
      bold: q('bold'), italic: q('italic'),
      code: !!(at && at.closest('code')), link: !!(at && at.closest('a')),
      ul: !!(at && at.closest('ul')), ol: !!(at && at.closest('ol')), quote: !!(at && at.closest('blockquote')),
    });
  }, []);

  useEffect(() => {
    const onSel = () => refreshState();
    document.addEventListener('selectionchange', onSel);
    return () => document.removeEventListener('selectionchange', onSel);
  }, [refreshState]);

  /* ── commands ───────────────────────────────────────────────────────── */

  const exec = useCallback((cmd, val = null) => {
    restoreRange();
    try { document.execCommand(cmd, false, val); } catch { /* ignore */ }
    afterChange();
    refreshState();
  }, [restoreRange, afterChange, refreshState]);

  const toggleMark = useCallback((cmd) => {
    restoreRange();
    const el = editorRef.current;
    const sel = window.getSelection();
    if (sel && sel.rangeCount && !sel.isCollapsed) {
      const r = trimRangeWhitespace(sel.getRangeAt(0).cloneRange(), el);
      if (r.collapsed) { showToast('Select some words first.'); return; }
      sel.removeAllRanges();
      sel.addRange(r);
    }
    try { document.execCommand(cmd, false, null); } catch { /* ignore */ }
    afterChange();
    refreshState();
  }, [restoreRange, afterChange, refreshState, showToast]);

  const toggleCode = useCallback(() => {
    const el = editorRef.current;
    const r = currentRange();
    if (!r) return;
    const at = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
    const codeEl = at && at.closest('code');
    if (codeEl && el.contains(codeEl)) {
      const text = document.createTextNode(codeEl.textContent);
      codeEl.replaceWith(text);
      placeCaret(text, true);
    } else {
      if (r.collapsed) { showToast('Select the words to show as code first.'); return; }
      if (topBlockOf(r.startContainer, el) !== topBlockOf(r.endContainer, el)) { showToast('Select text inside one paragraph.'); return; }
      trimRangeWhitespace(r, el);
      const text = r.toString().replace(/ /g, ' ');
      if (!text.trim()) return;
      r.deleteContents();
      const c = document.createElement('code');
      c.textContent = text;
      r.insertNode(c);
      const after = document.createRange();
      after.setStartAfter(c);
      after.collapse(true);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(after);
    }
    afterChange();
    refreshState();
  }, [currentRange, placeCaret, afterChange, refreshState, showToast]);

  const clearFormatting = useCallback(() => {
    const el = editorRef.current;
    const r = currentRange();
    restoreRange(r);
    try { document.execCommand('removeFormat', false, null); } catch { /* ignore */ }
    if (r) {
      el.querySelectorAll('code, strong, b, em, i').forEach((c) => {
        if (c.closest('.md-card, .md-inline') || !r.intersectsNode(c)) return;
        c.replaceWith(document.createTextNode(c.textContent));
      });
    }
    afterChange();
    refreshState();
  }, [currentRange, restoreRange, afterChange, refreshState]);

  const setBlock = useCallback((v) => {
    const r = currentRange();
    restoreRange(r);
    try { document.execCommand('formatBlock', false, `<${v}>`); } catch { /* ignore */ }
    afterChange();
    refreshState();
  }, [currentRange, restoreRange, afterChange, refreshState]);

  const toggleQuote = useCallback(() => {
    if (marks.quote) exec('outdent');
    else exec('formatBlock', '<blockquote>');
  }, [marks.quote, exec]);

  /* ── block insertion ────────────────────────────────────────────────── */

  /** Inserts top-level blocks after `anchor` (or replaces it when it is an empty paragraph). */
  const insertBlocksAfter = useCallback((anchorArg, html, { caret = 'after' } = {}) => {
    const el = editorRef.current;
    if (!el) return [];
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    const nodes = Array.from(tpl.content.childNodes).filter(n => n.nodeType === 1);
    if (!nodes.length) return [];
    let anchor = anchorArg && anchorArg.parentNode === el ? anchorArg : el.lastElementChild;
    const replace = !!anchor && isEmptyBlock(anchor);
    const before = anchor ? (replace ? anchor : anchor.nextSibling) : null;
    nodes.forEach(n => el.insertBefore(n, before));
    if (anchor && !replace) separate(anchor, nodes[nodes.length - 1]);
    if (replace) {
      if (anchor.hasAttribute('data-lead')) nodes[0].setAttribute('data-lead', anchor.getAttribute('data-lead'));
      if (anchor.hasAttribute('data-eof')) {
        const last = nodes[nodes.length - 1];
        last.setAttribute('data-eof', '1');
        if (anchor.hasAttribute('data-gap')) last.setAttribute('data-gap', anchor.getAttribute('data-gap'));
      }
      anchor.remove();
    }
    normaliseLive(el);
    const last = nodes[nodes.length - 1];
    if (caret === 'after') {
      let next = last.nextElementSibling;
      if (isCard(last)) {
        if (!next || !isEmptyBlock(next)) {
          next = document.createElement('p');
          next.appendChild(document.createElement('br'));
          last.after(next);
        }
        placeCaret(next, false);
      } else {
        let target = last;
        while (target.lastElementChild && ['ul', 'ol', 'li', 'blockquote'].includes(tagOf(target))) target = target.lastElementChild;
        placeCaret(target, true);
      }
    } else if (caret === 'first') {
      placeCaret(nodes[0], true);
    }
    emit();
    return nodes;
  }, [emit, placeCaret]);

  const insertCard = useCallback((anchor, src) => insertBlocksAfter(anchor, renderCard(src)), [insertBlocksAfter]);

  /** Inserts inline HTML at a range inside the editable text. */
  const insertInline = useCallback((range, html) => {
    const el = editorRef.current;
    let r = range && el.contains(range.startContainer) ? range : null;
    if (!r) {
      let last = el.lastElementChild;
      if (!last || isCard(last) || !isEmptyBlock(last)) {
        last = document.createElement('p');
        el.appendChild(last);
      }
      r = document.createRange();
      r.selectNodeContents(last);
      r.collapse(false);
    }
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    const frag = tpl.content;
    const lastNode = frag.lastChild;
    if (!r.collapsed) r.deleteContents();
    // never inside a card
    const host = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
    if (host && host.closest('.md-card')) return;
    const blk = topBlockOf(r.startContainer, el);
    if (blk && isEmptyBlock(blk)) blk.querySelectorAll('br').forEach(b => b.remove());
    r.insertNode(frag);
    if (lastNode) {
      const after = document.createRange();
      after.setStartAfter(lastNode);
      after.collapse(true);
      el.focus({ preventScroll: true });
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(after);
      savedRange.current = after.cloneRange();
    }
    afterChange();
  }, [afterChange]);

  const TEXT_BLOCKS = {
    paragraph: '<p><br></p>', h2: '<h2><br></h2>', h3: '<h3><br></h3>', h4: '<h4><br></h4>',
    bullet: '<ul><li><br></li></ul>', numbered: '<ol><li><br></li></ol>', quote: '<blockquote><p><br></p></blockquote>',
  };

  const openLinkDialog = useCallback((rangeArg) => {
    const el = editorRef.current;
    const r = rangeArg || currentRange();
    let linkEl = null;
    let text = '';
    if (r) {
      const at = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
      linkEl = at && at.closest('a');
      if (linkEl && !el.contains(linkEl)) linkEl = null;
      if (!linkEl && !r.collapsed) {
        if (topBlockOf(r.startContainer, el) !== topBlockOf(r.endContainer, el)) { showToast('Select text inside one paragraph to make a link.'); return; }
        trimRangeWhitespace(r, el);
        text = r.toString();
      }
    }
    setMenu(null);
    setDialog({
      type: 'link', mode: linkEl ? 'edit' : 'insert', range: r, linkEl,
      initial: { text: linkEl ? linkEl.textContent : text, url: linkEl ? linkEl.getAttribute('href') || '' : '', refId: '' },
    });
  }, [currentRange, showToast]);

  const runItem = useCallback((item, anchorArg) => {
    const el = editorRef.current;
    setMenu(null);
    let anchor = anchorArg;
    if (!anchor) {
      const r = savedRange.current;
      anchor = r && el.contains(r.startContainer) ? topBlockOf(r.startContainer, el) : el.lastElementChild;
    }
    if (item.kind === 'text') {
      const [node] = insertBlocksAfter(anchor, TEXT_BLOCKS[item.id], { caret: 'none' });
      if (node) {
        let target = node;
        while (target.firstElementChild && !['br'].includes(tagOf(target.firstElementChild))) target = target.firstElementChild;
        placeCaret(target, false);
      }
      return;
    }
    if (item.kind === 'template') {
      const nodes = insertBlocksAfter(anchor, skeletonHtml(item.id), { caret: 'none' });
      if (nodes[0]) placeCaret(nodes[0], true);
      showToast(`${item.label} sections added. Replace the grey hints with your own text.`);
      return;
    }
    if (item.id === 'divider') { insertCard(anchor, DIVIDER_SOURCE); return; }
    if (item.id === 'link') {
      let r = currentRange();
      if (anchor && (!r || topBlockOf(r.startContainer, el) !== anchor) && !isCard(anchor)) {
        r = document.createRange();
        r.selectNodeContents(anchor);
        r.collapse(false);
      }
      openLinkDialog(r);
      return;
    }
    if (item.id === 'citation') {
      let r = currentRange();
      if (anchor && (!r || topBlockOf(r.startContainer, el) !== anchor) && !isCard(anchor)) {
        r = document.createRange();
        r.selectNodeContents(anchor);
        r.collapse(false);
      }
      setDialog({ type: 'citation', mode: 'insert', range: r, initial: emptyFields('citation') });
      return;
    }
    setDialog({ type: item.id, mode: 'insert', anchor, initial: emptyFields(item.id) });
  }, [insertBlocksAfter, insertCard, placeCaret, currentRange, openLinkDialog, showToast]);

  /* ── cards ──────────────────────────────────────────────────────────── */

  const openCard = useCallback((card) => {
    const src = decodeSrc(card.getAttribute('data-md'));
    const kind = card.getAttribute('data-kind');
    const d = describeCard(kind, src);
    setMenu(null);
    setHover(null);
    setDialog({ type: d.type, mode: 'edit', card, initial: d.fields, originalSrc: src, kindLabel: KIND_LABELS[kind] || 'special Markdown' });
  }, []);

  const deleteCard = useCallback((card) => {
    const el = editorRef.current;
    if (!card || !card.parentNode) return;
    const prev = card.previousElementSibling;
    const next = card.nextElementSibling;
    if (card.hasAttribute('data-eof') && prev) {
      prev.setAttribute('data-eof', '1');
      if (card.hasAttribute('data-gap')) prev.setAttribute('data-gap', card.getAttribute('data-gap'));
    }
    const prevGap = prev && prev.getAttribute('data-gap');
    card.remove();
    setHover(null);
    normaliseLive(el);
    emit();
    // Stay where the block was: the next or previous text block, else the neighbouring card
    // (never jump to the end of the page when the deleted block sat between two cards).
    const target = next && !isCard(next) ? next : prev && !isCard(prev) ? prev : null;
    const near = next || prev;
    if (target) placeCaret(target, target === prev);
    else if (near && isCard(near)) { near.focus(); if (near.scrollIntoView) near.scrollIntoView({ block: 'nearest' }); }
    else if (el.lastElementChild) placeCaret(el.lastElementChild, false);
    showToast('Block deleted.', () => {
      if (prev && prev.parentNode === el) {
        if (card.hasAttribute('data-eof')) { prev.removeAttribute('data-eof'); if (prevGap != null) prev.setAttribute('data-gap', prevGap); }
        prev.after(card);
      } else if (next && next.parentNode === el) next.before(card);
      else el.prepend(card);
      normaliseLive(el);
      emit();
      card.focus();
    });
  }, [emit, placeCaret, showToast]);

  const replaceCard = useCallback((card, src) => {
    const el = editorRef.current;
    const old = decodeSrc(card.getAttribute('data-md'));
    if (src === old) { card.focus(); return; }
    const tpl = document.createElement('template');
    tpl.innerHTML = renderCard(src, card.getAttribute('data-gap') ?? '\n\n');
    const nc = tpl.content.firstElementChild;
    if (card.hasAttribute('data-eof')) nc.setAttribute('data-eof', card.getAttribute('data-eof'));
    if (card.hasAttribute('data-lead')) nc.setAttribute('data-lead', card.getAttribute('data-lead'));
    card.replaceWith(nc);
    normaliseLive(el);
    decorateCard(nc);
    emit();
    nc.focus();
  }, [emit]);

  /* ── dialogs ────────────────────────────────────────────────────────── */

  const closeDialog = useCallback((focusCard) => {
    setDialog(null);
    requestAnimationFrame(() => {
      if (focusCard && focusCard.isConnected) focusCard.focus();
      else restoreRange();
    });
  }, [restoreRange]);

  const onDialogSave = useCallback((result) => {
    const d = dialog;
    if (!d) return;
    setDialog(null);
    if (d.type === 'link') {
      const href = result.url;
      if (d.linkEl && d.linkEl.isConnected) {
        d.linkEl.setAttribute('href', href);
        if (result.text && result.text !== d.linkEl.textContent) d.linkEl.textContent = result.text;
        placeCaret(d.linkEl, true);
        afterChange();
      } else {
        const a = document.createElement('a');
        a.setAttribute('href', href);
        a.textContent = result.text.trim();
        insertInline(d.range, a.outerHTML);
      }
      return;
    }
    if (d.type === 'citation') {
      let lead = '';
      if (d.range && d.range.collapsed) {
        const probe = document.createRange();
        const blk = topBlockOf(d.range.startContainer, editorRef.current);
        if (blk) {
          probe.selectNodeContents(blk);
          probe.setEnd(d.range.startContainer, d.range.startOffset);
          if (/[^\s(\u00a0]$/.test(probe.toString())) lead = ' ';
        }
      }
      insertInline(d.range, lead + citationHtml(result.fields, refPath));
      return;
    }
    if (d.mode === 'edit' && d.card) { replaceCard(d.card, result); return; }
    insertCard(d.anchor, result);
  }, [dialog, refPath, placeCaret, afterChange, insertInline, replaceCard, insertCard]);

  const onDialogDelete = useCallback(() => {
    const d = dialog;
    setDialog(null);
    if (!d) return;
    if (d.type === 'link' && d.linkEl && d.linkEl.isConnected) {
      const t = document.createTextNode(d.linkEl.textContent);
      d.linkEl.replaceWith(t);
      placeCaret(t, true);
      afterChange();
      return;
    }
    if (d.card) deleteCard(d.card);
  }, [dialog, deleteCard, placeCaret, afterChange]);

  /* ── slash menu ─────────────────────────────────────────────────────── */

  const menuItems = useMemo(() => (menu ? filterItems(menu.filter) : []), [menu]);

  const positionFor = useCallback((block) => {
    const sc = scrollRef.current;
    if (!sc || !block) return { top: 8, left: 8 };
    const a = sc.getBoundingClientRect();
    const b = block.getBoundingClientRect();
    return { top: b.bottom - a.top + sc.scrollTop + 4, left: Math.max(8, b.left - a.left) };
  }, []);

  const checkSlash = useCallback(() => {
    const el = editorRef.current;
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !sel.isCollapsed) { if (menu && menu.mode === 'slash') setMenu(null); return; }
    const block = topBlockOf(sel.anchorNode, el);
    const text = block ? block.textContent : '';
    const m = tagOf(block) === 'p' && !block.querySelector('.md-inline, img') ? text.match(/^\/([^/\n]{0,24})$/) : null;
    if (m && slashDismissed.current !== block) {
      setMenu(prev => ({
        mode: 'slash', filter: m[1], anchor: block, pos: positionFor(block),
        active: prev && prev.mode === 'slash' && prev.filter === m[1] ? prev.active : 0,
      }));
    } else {
      if (!m && slashDismissed.current === block) slashDismissed.current = null;
      if (menu && menu.mode === 'slash') setMenu(null);
    }
  }, [menu, positionFor]);

  const chooseFromMenu = useCallback((item) => {
    const m = menu;
    if (m && m.mode === 'slash' && m.anchor && m.anchor.isConnected) {
      m.anchor.innerHTML = '<br>';
      const r = document.createRange();
      r.selectNodeContents(m.anchor);
      r.collapse(true);
      savedRange.current = r;
      runItem(item, m.anchor);
      return;
    }
    runItem(item, null);
  }, [menu, runItem]);

  /* ── keyboard ───────────────────────────────────────────────────────── */

  const caretAtEdge = (block, r, start) => {
    const probe = document.createRange();
    probe.selectNodeContents(block);
    if (start) probe.setEnd(r.startContainer, r.startOffset);
    else probe.setStart(r.endContainer, r.endOffset);
    const frag = probe.cloneContents();
    return !frag.textContent.replace(/[​]/g, '') && !(frag.querySelector && frag.querySelector('img, .md-inline'));
  };

  const onKeyDown = useCallback((e) => {
    const el = editorRef.current;
    // slash menu navigation
    if (menu && menu.mode === 'slash') {
      const n = menuItems.length;
      if (e.key === 'ArrowDown') { e.preventDefault(); setMenu({ ...menu, active: n ? (menu.active + 1) % n : 0 }); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setMenu({ ...menu, active: n ? (menu.active - 1 + n) % n : 0 }); return; }
      if (e.key === 'Enter' || (e.key === 'Tab' && n)) { e.preventDefault(); if (menuItems[menu.active]) chooseFromMenu(menuItems[menu.active]); return; }
      if (e.key === 'Escape') { e.preventDefault(); slashDismissed.current = menu.anchor; setMenu(null); return; }
    }
    // a focused card
    const active = document.activeElement;
    if (isCard(active) && el.contains(active)) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openCard(active); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteCard(active); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
        e.preventDefault();
        let next = active.nextElementSibling;
        if (!next || isCard(next)) { next = document.createElement('p'); next.appendChild(document.createElement('br')); active.after(next); }
        placeCaret(next, false);
        return;
      }
      if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
        e.preventDefault();
        let prev = active.previousElementSibling;
        if (!prev || isCard(prev)) { prev = document.createElement('p'); prev.appendChild(document.createElement('br')); active.before(prev); }
        placeCaret(prev, true);
        return;
      }
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) e.preventDefault();
      return;
    }
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.shiftKey && (e.key === 'b' || e.key === 'B')) { e.preventDefault(); toggleMark('bold'); return; }
    if (mod && !e.shiftKey && (e.key === 'i' || e.key === 'I')) { e.preventDefault(); toggleMark('italic'); return; }
    if (mod && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); openLinkDialog(); return; }
    if (mod && (e.key === 'u' || e.key === 'U')) { e.preventDefault(); return; } // underline has no markdown
    if (e.key === 'Tab') {
      const sel = window.getSelection();
      const at = sel && sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
      if (at && at.closest('li') && el.contains(at)) {
        e.preventDefault();
        try { document.execCommand(e.shiftKey ? 'outdent' : 'indent', false, null); } catch { /* ignore */ }
        afterChange();
      }
      return; // elsewhere Tab moves focus: never inserts spaces
    }
    if (e.key === 'Backspace' || e.key === 'Delete') {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount || !sel.isCollapsed) return;
      const r = sel.getRangeAt(0);
      const block = topBlockOf(r.startContainer, el);
      if (!block) return;
      const back = e.key === 'Backspace';
      const neighbour = back ? block.previousElementSibling : block.nextElementSibling;
      if (isCard(neighbour) && caretAtEdge(block, r, back)) {
        e.preventDefault();
        if (isEmptyBlock(block) && (back || block.nextElementSibling)) block.remove();
        neighbour.focus();
        showToast('Block selected. Press Delete again to remove it, or Enter to edit it.');
      }
    }
  }, [menu, menuItems, chooseFromMenu, openCard, deleteCard, placeCaret, toggleMark, openLinkDialog, afterChange, showToast]);

  /* ── input, paste, drop ─────────────────────────────────────────────── */

  // While an input method (IME: Amharic, Yorùbá tone marks, Chinese…) is composing, the DOM must not
  // be restructured, or the composition breaks and the caret jumps. Emit only; normalise at the end.
  const composing = useRef(false);
  const handleInput = useCallback((e) => {
    if (composing.current || (e && e.nativeEvent && e.nativeEvent.isComposing)) { emit(); return; }
    afterChange();
    checkSlash();
  }, [afterChange, checkSlash, emit]);
  const onCompositionStart = useCallback(() => { composing.current = true; }, []);
  const onCompositionEnd = useCallback(() => {
    composing.current = false;
    afterChange();
    checkSlash();
  }, [afterChange, checkSlash]);

  const insertPastedHtml = useCallback((html, rangeArg) => {
    const el = editorRef.current;
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    const nodes = Array.from(tpl.content.childNodes).filter(n => n.nodeType === 1);
    if (!nodes.length) return;
    let r = rangeArg && el.contains(rangeArg.startContainer) ? rangeArg : null;
    if (r) {
      const host = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
      if (host && host.closest('.md-card')) r = null;
    }
    if (!r) { insertBlocksAfter(el.lastElementChild, html); return; }
    if (!r.collapsed) r.deleteContents();
    const block = topBlockOf(r.startContainer, el);
    // one paragraph: insert its content at the caret
    if (nodes.length === 1 && tagOf(nodes[0]) === 'p') {
      insertInline(r, nodes[0].innerHTML);
      return;
    }
    const t = tagOf(block);
    if (block && ['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'].includes(t)) {
      if (isEmptyBlock(block)) { insertBlocksAfter(block, html); return; }
      const tail = document.createRange();
      tail.setStart(r.startContainer, r.startOffset);
      tail.setEnd(block, block.childNodes.length);
      const tailFrag = tail.extractContents();
      if (tagOf(nodes[0]) === 'p') {
        const first = nodes.shift();
        while (first.firstChild) block.appendChild(first.firstChild);
      }
      let ref = block;
      for (const n of nodes) { ref.after(n); ref = n; }
      if (tailFrag.textContent.trim() || (tailFrag.querySelector && tailFrag.querySelector('img, .md-inline'))) {
        if (tagOf(ref) === 'p') ref.appendChild(tailFrag);
        else { const p = document.createElement('p'); p.appendChild(tailFrag); ref.after(p); ref = p; }
      }
      separate(block, ref);
      if (!block.textContent.trim() && !block.querySelector('img, .md-inline')) block.remove();
      normaliseLive(el);
      if (isCard(ref)) {
        let next = ref.nextElementSibling;
        if (!next || isCard(next)) { next = document.createElement('p'); next.appendChild(document.createElement('br')); ref.after(next); }
        placeCaret(next, false);
      } else placeCaret(ref, true);
      emit();
      return;
    }
    insertBlocksAfter(block, html);
  }, [insertBlocksAfter, insertInline, placeCaret, emit]);

  const onPaste = useCallback((e) => {
    const cd = e.clipboardData;
    if (!cd) return;
    e.preventDefault();
    const html = cd.getData('text/html');
    const text = cd.getData('text/plain');
    const r = currentRange();
    const rich = html && /<(h[1-6]|ul|ol|table|a\s[^>]*href|strong|em|blockquote|pre)\b/i.test(html);
    if (text && looksLikeMarkdown(text) && !rich) {
      setPasteOffer({ text, html, range: r });
      return;
    }
    const clean = html ? sanitizePasteHtml(html) : plainTextToHtml(text || '');
    insertPastedHtml(clean || plainTextToHtml(text || ''), r);
  }, [currentRange, insertPastedHtml]);

  const resolvePaste = useCallback((asMarkdown) => {
    const p = pasteOffer;
    setPasteOffer(null);
    if (!p) return;
    restoreRange(p.range);
    const html = asMarkdown ? markdownToEditorHtml(p.text) : (p.html ? sanitizePasteHtml(p.html) : plainTextToHtml(p.text));
    insertPastedHtml(html, p.range);
  }, [pasteOffer, restoreRange, insertPastedHtml]);

  const onDrop = useCallback((e) => {
    e.preventDefault();
    showToast('Drag and drop is turned off here. Use copy and paste instead.');
  }, [showToast]);

  /* ── mouse on cards ─────────────────────────────────────────────────── */

  const onMouseDown = useCallback((e) => {
    const card = e.target.closest && e.target.closest('.md-card');
    if (card && editorRef.current.contains(card)) {
      e.preventDefault();
      openCard(card);
      return;
    }
    const img = e.target.closest && e.target.closest('img');
    if (img && editorRef.current.contains(img)) {
      // select the image so it can be deleted or replaced
      const r = document.createRange();
      r.selectNode(img);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
      e.preventDefault();
    }
  }, [openCard]);

  const trackCard = useCallback((card) => {
    const sc = scrollRef.current;
    if (!card || !sc) { setHover(null); return; }
    const a = sc.getBoundingClientRect();
    const b = card.getBoundingClientRect();
    setHover({ card, top: b.top - a.top + sc.scrollTop + 6, right: a.right - b.right + 6, chip: card.getAttribute('data-chip') || 'block' });
  }, []);

  const onMouseOver = useCallback((e) => {
    const card = e.target.closest && e.target.closest('.md-card');
    if (card && editorRef.current.contains(card)) { if (!hover || hover.card !== card) trackCard(card); }
  }, [hover, trackCard]);

  const onFocusIn = useCallback((e) => {
    if (isCard(e.target)) trackCard(e.target);
  }, [trackCard]);

  const onBlur = useCallback((e) => {
    const el = editorRef.current;
    if (e.relatedTarget && el.contains(e.relatedTarget)) return;
    if (lastBlock.current) fixEmptyHeading(lastBlock.current);
    el.querySelectorAll(':scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > h5, :scope > h6').forEach(fixEmptyHeading);
  }, []);

  /* ── toolbar keyboard (roving arrows) ───────────────────────────────── */

  const onToolbarKey = (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) || e.target.tagName === 'SELECT') return;
    const items = Array.from(e.currentTarget.querySelectorAll('button:not([disabled]), select'));
    const i = items.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    const j = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length;
    items[j].focus();
  };

  const menuId = `${uid}-menu`;
  const insertMenuOpen = menu && menu.mode === 'insert';

  return (
    <div className={styles.editorWrap}>
      <div className={styles.toolbar} role="toolbar" aria-label="Formatting" onKeyDown={onToolbarKey}>
        <div className={styles.toolGroup}>
          <select
            className={styles.styleSelect}
            aria-label="Text style"
            title="Paragraph or heading"
            value={['p', 'h2', 'h3', 'h4'].includes(blockStyle) ? blockStyle : ''}
            onMouseDown={() => { const r = currentRange(); if (r) savedRange.current = r; }}
            onChange={e => e.target.value && setBlock(e.target.value)}
          >
            {!['p', 'h2', 'h3', 'h4'].includes(blockStyle) && <option value="">{/^h[156]$/.test(blockStyle) ? `Heading ${blockStyle[1]}` : 'Style…'}</option>}
            {BLOCK_STYLES.map(s => <option key={s.v} value={s.v}>{s.label}</option>)}
          </select>
        </div>
        <span className={styles.toolSep} aria-hidden="true" />
        <div className={styles.toolGroup}>
          <TB icon="bold" label="Bold" title="Bold (Ctrl+B)" pressed={marks.bold} onAction={() => toggleMark('bold')} />
          <TB icon="italic" label="Italic" title="Italic (Ctrl+I)" pressed={marks.italic} onAction={() => toggleMark('italic')} />
          <TB icon="inlinecode" label="Code" title="Inline code: for file names, commands and field names" pressed={marks.code} onAction={toggleCode} />
          <TB icon="link" label="Link" title="Add or edit a link (Ctrl+K)" pressed={marks.link} onAction={() => openLinkDialog()} showLabel />
        </div>
        <span className={styles.toolSep} aria-hidden="true" />
        <div className={styles.toolGroup}>
          <TB icon="bullet" label="Bullet list" title="Bullet list (Tab indents an item)" pressed={marks.ul} onAction={() => exec('insertUnorderedList')} />
          <TB icon="numbered" label="Numbered list" title="Numbered list" pressed={marks.ol} onAction={() => exec('insertOrderedList')} />
          <TB icon="quote" label="Quote" title="Quote" pressed={marks.quote} onAction={toggleQuote} />
        </div>
        <span className={styles.toolSep} aria-hidden="true" />
        <div className={styles.toolGroup}>
          <TB icon="undo" label="Undo" title="Undo (Ctrl+Z)" onAction={() => exec('undo')} />
          <TB icon="redo" label="Redo" title="Redo (Ctrl+Y)" onAction={() => exec('redo')} />
          <TB icon="clear" label="Clear formatting" title="Remove bold, italic and code from the selection" onAction={clearFormatting} />
        </div>
        <span className={styles.toolSpacer} />
        {onRequestSource && (
          <button type="button" className={styles.toolBtn} aria-label="Edit as Markdown" title="Switch to the Markdown source" onClick={() => onRequestSource()}>
            <Icon name="markdown" /><span className={styles.toolLabel}>Markdown</span>
          </button>
        )}
        <button
          ref={insertBtnRef}
          type="button"
          className={styles.insertBtn}
          aria-label="Insert block"
          aria-haspopup="listbox"
          aria-expanded={!!insertMenuOpen}
          aria-controls={insertMenuOpen ? menuId : undefined}
          title="Insert a block: code, callout, table, image, citation… (or type / on an empty line)"
          onMouseDown={(e) => { e.preventDefault(); const r = currentRange(); if (r) savedRange.current = r; }}
          onClick={() => setMenu(insertMenuOpen ? null : { mode: 'insert', filter: '', active: 0 })}
        >
          <Icon name="plus" /> <span>Insert block</span>
        </button>
        {insertMenuOpen && (
          <InsertMenu
            id={menuId}
            mode="insert"
            items={menuItems}
            active={Math.min(menu.active, Math.max(0, menuItems.length - 1))}
            filter={menu.filter}
            onFilter={v => setMenu({ ...menu, filter: v, active: 0 })}
            onActive={i => setMenu({ ...menu, active: i })}
            onChoose={chooseFromMenu}
            onClose={() => { setMenu(null); if (insertBtnRef.current) insertBtnRef.current.focus(); }}
            style={{ top: '100%', right: 8 }}
          />
        )}
      </div>

      {pasteOffer && (
        <div className={styles.pasteBar} role="alertdialog" aria-label="Paste as formatted Markdown?" onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); resolvePaste(false); } }}>
          <Icon name="markdown" />
          <span>The text you pasted looks like Markdown. Paste it with its formatting (headings, lists, code, links)?</span>
          <button type="button" className={styles.btnPrimary} autoFocus onClick={() => resolvePaste(true)}>Paste as formatted</button>
          <button type="button" className={styles.btnSoft} onClick={() => resolvePaste(false)}>Paste as plain text</button>
        </div>
      )}

      <div className={styles.editorContent} ref={scrollRef}>
        <div
          ref={editorRef}
          className={styles.editable}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label="Page content"
          aria-describedby={`${uid}-help`}
          aria-controls={menu && menu.mode === 'slash' ? menuId : undefined}
          aria-activedescendant={menu && menu.mode === 'slash' && menuItems[menu.active] ? `${menuId}-${menuItems[menu.active].id}` : undefined}
          spellCheck
          onInput={handleInput}
          onCompositionStart={onCompositionStart}
          onCompositionEnd={onCompositionEnd}
          onKeyDown={onKeyDown}
          onKeyUp={checkSlash}
          onPaste={onPaste}
          onDrop={onDrop}
          onDragStart={e => e.preventDefault()}
          onMouseDown={onMouseDown}
          onMouseOver={onMouseOver}
          onMouseLeave={(e) => {
            const to = e.relatedTarget;
            if (!(to && to.nodeType === 1 && to.closest('[data-card-edit]'))) setHover(null);
          }}
          onFocus={onFocusIn}
          onBlur={onBlur}
        />
        {hover && hover.card && hover.card.isConnected && (
          <button
            type="button"
            tabIndex={-1}
            className={styles.cardEdit}
            style={{ top: hover.top, right: hover.right }}
            aria-label={`Edit ${hover.chip}`}
            title={`Edit ${hover.chip}`}
            onMouseDown={e => e.preventDefault()}
            data-card-edit="1"
            onMouseLeave={(e) => {
              const to = e.relatedTarget;
              if (!(to && to.nodeType === 1 && editorRef.current && editorRef.current.contains(to))) setHover(null);
            }}
            onClick={() => openCard(hover.card)}
          >
            <Icon name="edit" size={15} /> Edit
          </button>
        )}
        {menu && menu.mode === 'slash' && (
          <InsertMenu
            id={menuId}
            mode="slash"
            items={menuItems}
            active={Math.min(menu.active, Math.max(0, menuItems.length - 1))}
            filter={menu.filter}
            onFilter={() => {}}
            onActive={i => setMenu({ ...menu, active: i })}
            onChoose={chooseFromMenu}
            onClose={() => { slashDismissed.current = menu.anchor; setMenu(null); }}
            style={{ top: menu.pos.top, left: menu.pos.left }}
          />
        )}
      </div>

      <div className={styles.statusBar}>
        <span id={`${uid}-help`}>Tip: type <kbd>/</kbd> on an empty line to add a block. Click a grey box (code, table, callout) to edit it.</span>
        <span className={styles.toast} role="status" aria-live="polite">
          {toast && <>{toast.text}{toast.undo && <button type="button" className={styles.btnLink} onClick={() => { const u = toast.undo; setToast(null); u(); }}>Undo</button>}</>}
        </span>
      </div>

      {dialog && (
        <BlockDialog
          key={`${dialog.type}-${dialog.mode}`}
          type={dialog.type}
          mode={dialog.mode}
          initial={dialog.initial}
          originalSrc={dialog.originalSrc}
          kindLabel={dialog.kindLabel}
          refPath={refPath}
          referenceIds={referenceIds || null}
          quickCheck={quickCheck}
          onSave={onDialogSave}
          onDelete={dialog.mode === 'edit' ? onDialogDelete : undefined}
          onCancel={() => closeDialog(dialog.card)}
        />
      )}
    </div>
  );
}

export default WysiwygEditor;
export { INSERT_ITEMS };
