/**
 * DOM helpers for the visual editor (called at run time only; SSR-safe).
 *
 *  normaliseLive(root)    cleans what the browser adds while editing (span/font wrappers, inline styles,
 *                         stray top-level text or divs), keeps cards non-editable and labelled, and keeps
 *                         an empty paragraph after a card at the end so the caret can go there.
 *  cleanForOutput(root)   returns the HTML handed to onChange: a CLONE with edge spaces moved out of
 *                         bold/italic, empty headings removed, duplicate heading ids dropped and the
 *                         page-end marker (data-eof) moved to the real last block.
 *  trimRangeWhitespace    shrinks a selection so bold/italic never wrap leading/trailing spaces.
 */
import { decodeSrc } from '../../utils/markdown.js';
import { describeCard } from './blocks.js';
import { hoistEdgeSpaces } from './paste.js';

const tagOf = n => (n && n.nodeType === 1 ? n.tagName.toLowerCase() : '');
export const isCard = n => !!(n && n.nodeType === 1 && n.classList.contains('md-card'));
const inProtected = n => !!(n.parentElement && n.parentElement.closest('.md-card, .md-inline'));
const EDITABLE_TOP = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'blockquote']);

export function isEmptyBlock(el) {
  return !!el && tagOf(el) === 'p' && !el.textContent.replace(/[\s ​]/g, '') && !el.querySelector('img, .md-inline, .md-card');
}

export function topBlockOf(node, root) {
  let n = node;
  while (n && n.parentNode !== root) n = n.parentNode;
  return n && n.parentNode === root ? n : null;
}

/* ── selection save / restore across DOM moves ───────────────────────── */

export function saveSelection(root) {
  if (typeof window === 'undefined') return null;
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return null;
  const r = sel.getRangeAt(0);
  if (!root.contains(r.startContainer)) return null;
  return { sc: r.startContainer, so: r.startOffset, ec: r.endContainer, eo: r.endOffset };
}

export function restoreSelection(saved) {
  if (!saved || typeof window === 'undefined') return;
  const { sc, so, ec, eo } = saved;
  if (!sc.isConnected || !ec.isConnected) return;
  try {
    const r = document.createRange();
    r.setStart(sc, Math.min(so, sc.nodeType === 3 ? sc.length : sc.childNodes.length));
    r.setEnd(ec, Math.min(eo, ec.nodeType === 3 ? ec.length : ec.childNodes.length));
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
  } catch { /* ignore */ }
}

/* ── cards ───────────────────────────────────────────────────────────── */

export function decorateCard(card) {
  if (card.getAttribute('contenteditable') !== 'false') card.setAttribute('contenteditable', 'false');
  if (!card.hasAttribute('tabindex')) card.setAttribute('tabindex', '0');
  const src = decodeSrc(card.getAttribute('data-md'));
  const key = card.getAttribute('data-md') || '';
  if (card.__chipKey !== key || !card.hasAttribute('data-chip')) {
    const d = describeCard(card.getAttribute('data-kind'), src);
    card.setAttribute('data-chip', d.chip);
    card.setAttribute('data-dialog', d.type);
    card.setAttribute('role', 'group');
    card.setAttribute('aria-label', `${d.chip}. Press Enter to edit.`);
    card.__chipKey = key;
  }
}

/* ── live normalisation ──────────────────────────────────────────────── */

/** Cleans the live editor. Returns true when something changed. */
export function normaliseLive(root) {
  const doc = root.ownerDocument;
  let changed = false;
  const needs = root.querySelector('span:not(.md-inline), font, [style]')
    || Array.from(root.childNodes).some(n => (n.nodeType === 3 && n.nodeValue.trim()) || (n.nodeType === 1 && !EDITABLE_TOP.has(tagOf(n)) && !isCard(n)));
  const saved = needs ? saveSelection(root) : null;

  if (needs) {
    // 1. unwrap span / font the browser adds (colour spans, Chrome style spans); keep md-inline atoms
    for (const el of Array.from(root.querySelectorAll('span:not(.md-inline), font'))) {
      if (inProtected(el) || !el.parentNode) continue;
      while (el.firstChild) el.parentNode.insertBefore(el.firstChild, el);
      el.remove();
      changed = true;
    }
    // 2. drop inline styles outside cards
    for (const el of Array.from(root.querySelectorAll('[style]'))) {
      if (isCard(el) || inProtected(el)) continue;
      el.removeAttribute('style');
      changed = true;
    }
    // 3. top level: wrap stray inline content into paragraphs, turn plain divs into paragraphs
    let p = null;
    for (const n of Array.from(root.childNodes)) {
      const t = tagOf(n);
      if (n.nodeType === 8) { n.remove(); changed = true; continue; }
      if (n.nodeType === 3 && !n.nodeValue.trim() && !p) continue;
      if (isCard(n) || EDITABLE_TOP.has(t)) { p = null; continue; }
      if (t === 'div' || t === 'section' || t === 'pre' || t === 'table') {
        p = null;
        if (Array.from(n.children).some(c => EDITABLE_TOP.has(tagOf(c)) || isCard(c))) {
          while (n.firstChild) root.insertBefore(n.firstChild, n);
        } else if (t === 'div' || t === 'section') {
          const np = doc.createElement('p');
          while (n.firstChild) np.appendChild(n.firstChild);
          root.insertBefore(np, n);
        } else continue;
        n.remove();
        changed = true;
        continue;
      }
      if (n.nodeType === 3 || n.nodeType === 1) {
        if (!p) { p = doc.createElement('p'); root.insertBefore(p, n); }
        p.appendChild(n);
        changed = true;
      }
    }
  }

  // 4. cards: non-editable, focusable, labelled
  root.querySelectorAll(':scope > .md-card').forEach(decorateCard);

  // 5. caret targets: empty paragraph after a final card; never an empty editor
  const last = root.lastElementChild;
  if (!last || isCard(last)) {
    const np = doc.createElement('p');
    np.appendChild(doc.createElement('br'));
    root.appendChild(np);
    changed = true;
  }
  if (saved) restoreSelection(saved);
  return changed;
}

/** Converts an empty heading into a paragraph (keeps the caret inside). */
export function fixEmptyHeading(el) {
  if (!el || !/^h[1-6]$/.test(tagOf(el)) || !el.isConnected) return false;
  if (el.textContent.replace(/[\s ​]/g, '') || el.querySelector('img, .md-inline')) return false;
  const p = el.ownerDocument.createElement('p');
  p.appendChild(el.ownerDocument.createElement('br'));
  el.replaceWith(p);
  return true;
}

/* ── output ──────────────────────────────────────────────────────────── */

export function cleanForOutput(root) {
  const doc = root.ownerDocument;
  const c = doc.createElement('div');
  c.innerHTML = root.innerHTML;
  // editor-only attributes
  c.querySelectorAll(':scope > .md-card').forEach(card => {
    ['tabindex', 'data-chip', 'data-dialog', 'role', 'aria-label', 'data-selected'].forEach(a => card.removeAttribute(a));
  });
  c.querySelectorAll('span:not(.md-inline), font').forEach(el => {
    if (inProtected(el) || !el.parentNode) return;
    while (el.firstChild) el.parentNode.insertBefore(el.firstChild, el);
    el.remove();
  });
  c.querySelectorAll('[style]').forEach(el => { if (!isCard(el) && !inProtected(el)) el.removeAttribute('style'); });
  hoistEdgeSpaces(c);
  // empty headings never reach the markdown
  c.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach(h => {
    if (!h.closest('.md-card') && !h.textContent.replace(/[\s ​]/g, '') && !h.querySelector('img, .md-inline')) h.remove();
  });
  // a heading id belongs to one heading only (Enter inside a heading clones its attributes)
  const seen = new Set();
  c.querySelectorAll('[data-heading-id]').forEach(h => {
    const id = h.getAttribute('data-heading-id');
    if (seen.has(id)) { h.removeAttribute('data-heading-id'); h.removeAttribute('data-md'); } else seen.add(id);
  });
  // the page-end marker sits on the last real block
  const tops = Array.from(c.children);
  const eofEls = tops.filter(e => e.hasAttribute('data-eof'));
  const lastReal = [...tops].reverse().find(e => !isEmptyBlock(e) && (isCard(e) || e.textContent.trim() || e.querySelector('img, .md-inline')));
  if (eofEls.length && lastReal && (eofEls.length > 1 || eofEls[0] !== lastReal)) {
    const gap = eofEls[0].getAttribute('data-gap');
    eofEls.forEach(e => {
      e.removeAttribute('data-eof');
      const g = e.getAttribute('data-gap');
      if (g == null || !/\n[ \t]*\n/.test(g)) e.setAttribute('data-gap', '\n\n');
    });
    lastReal.setAttribute('data-eof', '1');
    if (gap != null) lastReal.setAttribute('data-gap', gap);
  }
  // trailing empty helper paragraphs
  while (c.lastElementChild && isEmptyBlock(c.lastElementChild) && !c.lastElementChild.hasAttribute('data-md')) c.lastElementChild.remove();
  return c.innerHTML;
}

/* ── selection trimming for bold / italic ────────────────────────────── */

function textNodesIn(root) {
  const out = [];
  const w = root.ownerDocument.createTreeWalker(root, 4);
  while (w.nextNode()) out.push(w.currentNode);
  return out;
}

/** Moves the range edges inward past whitespace. Returns the (mutated) range. */
export function trimRangeWhitespace(range, root) {
  if (!range || range.collapsed) return range;
  const texts = textNodesIn(root).filter(t => range.intersectsNode(t));
  if (!texts.length) return range;
  // start
  for (const t of texts) {
    const from = t === range.startContainer ? range.startOffset : 0;
    const m = t.nodeValue.slice(from).search(/[^\s ]/);
    if (m >= 0) { range.setStart(t, from + m); break; }
  }
  // end
  for (const t of [...texts].reverse()) {
    const to = t === range.endContainer ? range.endOffset : t.length;
    const s = t.nodeValue.slice(0, to);
    const m = s.search(/[\s ]*$/);
    if (m > 0) { range.setEnd(t, m); break; }
  }
  return range;
}
