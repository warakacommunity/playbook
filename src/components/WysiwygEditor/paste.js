/**
 * Paste sanitising for the visual editor. Everything here runs at call time only (SSR-safe).
 *
 *  sanitizePasteHtml(html, doc?)  → clean editor HTML: p, h2-h4, ul/ol/li, blockquote, a[href], strong,
 *                                   em, code, br, plus protected cards for pasted code (pre), tables,
 *                                   rules and cards copied from the editor itself. Word / Google Docs
 *                                   junk, spans, fonts, styles, classes, comments and U+00A0 are removed.
 *  plainTextToHtml(text)          → paragraphs split on blank lines; hard-wrapped lines are joined.
 *  looksLikeMarkdown(text)        → true when the text should be offered as "formatted markdown".
 *  markdownToEditorHtml(text)     → converts markdown with mdToHtml for insertion as NEW blocks.
 */
import { mdToHtml, renderCard, decodeSrc } from '../../utils/markdown.js';
import { codeSource, tableSource, DIVIDER_SOURCE, validateUrl } from './blocks.js';

const DROP = new Set(['script', 'style', 'meta', 'link', 'title', 'head', 'noscript', 'template', 'object', 'embed',
  'svg', 'canvas', 'audio', 'video', 'iframe', 'img', 'picture', 'input', 'button', 'select', 'textarea', 'o:p', 'xml', 'colgroup', 'col']);
const BLOCKS = new Set(['p', 'div', 'section', 'article', 'header', 'footer', 'main', 'center', 'address', 'figure',
  'figcaption', 'dl', 'dt', 'dd', 'nav', 'aside', 'form', 'fieldset', 'body', 'html', 'details', 'summary', 'caption']);
const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

const tag = n => (n.nodeType === 1 ? n.tagName.toLowerCase() : '');
const styleOf = n => (n.getAttribute && n.getAttribute('style')) || '';
const cleanText = s => String(s).replace(/[​﻿]/g, '').replace(/[\s ]+/g, ' ');
const escHtml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function getDoc(doc) {
  if (doc) return doc;
  if (typeof document !== 'undefined') return document;
  throw new Error('sanitizePasteHtml needs a DOM');
}

function parse(html, doc) {
  if (typeof DOMParser !== 'undefined') {
    return new DOMParser().parseFromString(String(html), 'text/html').body;
  }
  const d = doc.createElement('div');
  d.innerHTML = String(html);
  return d;
}

const hasBlockChild = n => Array.from(n.childNodes).some(c => {
  const t = tag(c);
  return BLOCKS.has(t) || HEADINGS.has(t) || ['ul', 'ol', 'li', 'blockquote', 'pre', 'table', 'hr'].includes(t);
});

const isWordListPara = n => (tag(n) === 'p' || tag(n) === 'div')
  && (/\bMsoList/.test(n.getAttribute('class') || '') || /mso-list\s*:\s*l\d/i.test(styleOf(n)));

/** Inline markdown for table cells (code, bold, italic, links kept). */
function cellMd(el) {
  let out = '';
  for (const c of el.childNodes) {
    if (c.nodeType === 3) { out += cleanText(c.nodeValue); continue; }
    if (c.nodeType !== 1) continue;
    const t = tag(c);
    if (DROP.has(t)) continue;
    const inner = cellMd(c);
    if (t === 'code' || t === 'kbd' || t === 'tt' || t === 'samp') out += '`' + c.textContent.replace(/`/g, '') + '`';
    else if ((t === 'strong' || t === 'b') && !/font-weight\s*:\s*(normal|400)/.test(styleOf(c)) && inner.trim()) out += `**${inner.trim()}**`;
    else if ((t === 'em' || t === 'i') && inner.trim()) out += `*${inner.trim()}*`;
    else if (t === 'a' && c.getAttribute('href') && validateUrl(c.getAttribute('href')).level !== 'error' && inner.trim()) out += `[${inner.trim()}](${c.getAttribute('href')})`;
    else if (t === 'br') out += ' ';
    else out += (BLOCKS.has(t) || t === 'li' ? ' ' : '') + inner;
  }
  return out;
}

export function sanitizePasteHtml(html, docArg) {
  const doc = getDoc(docArg);
  const src = parse(html, doc);
  const root = doc.createElement('div');

  function cardHtml(source) {
    const t = doc.createElement('template');
    t.innerHTML = renderCard(source);
    return t.content.firstElementChild;
  }

  /** Inline content of `node` appended to `target` (an inline container). */
  function inline(node, target) {
    if (node.nodeType === 3) {
      const t = cleanText(node.nodeValue);
      if (t) target.appendChild(doc.createTextNode(t));
      return;
    }
    if (node.nodeType !== 1) return; // comments, processing instructions
    const t = tag(node);
    if (DROP.has(t)) return;
    const st = styleOf(node);
    if (t === 'span' && /mso-list\s*:\s*ignore/i.test(st)) return; // Word bullet glyph
    if (node.classList && node.classList.contains('md-inline') && node.hasAttribute('data-md')) {
      // The atom is written back from data-md, so it must SHOW exactly that source (pasted HTML
      // could carry hidden markup behind harmless-looking text). A blank line would start new blocks.
      const src = decodeSrc(node.getAttribute('data-md'));
      if (!src.trim() || /\n[ \t]*\n/.test(src)) {
        if (node.textContent) target.appendChild(doc.createTextNode(cleanText(node.textContent)));
        return;
      }
      const s = doc.createElement('span');
      s.className = 'md-inline';
      s.setAttribute('contenteditable', 'false');
      s.setAttribute('data-md', node.getAttribute('data-md'));
      s.textContent = src;
      target.appendChild(s);
      return;
    }
    if (t === 'br') { target.appendChild(doc.createElement('br')); return; }
    let wrap = null;
    if ((t === 'strong' || t === 'b') && !/font-weight\s*:\s*(normal|[1-4]00)\b/i.test(st)) wrap = 'strong';
    else if (t === 'em' || t === 'i' || t === 'cite' || t === 'dfn') wrap = 'em';
    else if (t === 'code' || t === 'kbd' || t === 'tt' || t === 'samp') wrap = 'code';
    else if (t === 'a') {
      const href = (node.getAttribute('href') || '').trim();
      const v = href ? validateUrl(href) : { level: 'error' };
      let ok = v.level !== 'error' ? href : v.fix && validateUrl(v.fix).level !== 'error' ? v.fix : '';
      if (/^#_(Toc|ftn|edn|msocom)/i.test(ok) || /^file:/i.test(ok)) ok = '';
      if (ok) {
        const a = doc.createElement('a');
        a.setAttribute('href', ok);
        for (const c of node.childNodes) inline(c, a);
        if (a.textContent.trim()) target.appendChild(a);
        return;
      }
    } else if (t === 'span' || t === 'font') {
      const bold = /font-weight\s*:\s*(bold|[6-9]00)\b/i.test(st);
      const ital = /font-style\s*:\s*italic/i.test(st);
      const mono = /font-family\s*:[^;]*(courier|consolas|monaco|menlo|monospace|source code)/i.test(st);
      if (mono) wrap = 'code';
      else if (bold && ital) {
        const s = doc.createElement('strong');
        const e = doc.createElement('em');
        s.appendChild(e);
        for (const c of node.childNodes) inline(c, e);
        if (s.textContent.trim()) target.appendChild(s);
        else if (s.textContent) target.appendChild(doc.createTextNode(' '));
        return;
      } else if (bold) wrap = 'strong';
      else if (ital) wrap = 'em';
    }
    if (wrap) {
      if (wrap === 'code') {
        const text = node.textContent.replace(/[ ]/g, ' ');
        if (text.trim()) {
          const c = doc.createElement('code');
          c.textContent = text;
          target.appendChild(c);
        }
        return;
      }
      // do not nest the same formatting
      let p = target;
      while (p && p !== root) { if (tag(p) === wrap) { wrap = null; break; } p = p.parentNode; }
      if (wrap) {
        const el = doc.createElement(wrap);
        for (const c of node.childNodes) inline(c, el);
        if (el.textContent.trim()) target.appendChild(el);
        else if (el.textContent) target.appendChild(doc.createTextNode(' '));
        return;
      }
    }
    const blockish = BLOCKS.has(t) || HEADINGS.has(t) || t === 'li' || t === 'blockquote';
    if (blockish && target.lastChild) target.appendChild(doc.createTextNode(' '));
    for (const c of node.childNodes) {
      if (tag(c) === 'ul' || tag(c) === 'ol') { if (target.lastChild) target.appendChild(doc.createTextNode(' ')); }
      inline(c, target);
    }
  }

  function list(node, container) {
    const ordered = tag(node) === 'ol';
    const l = doc.createElement(ordered ? 'ol' : 'ul');
    let lastLi = null;
    for (const c of node.childNodes) {
      const t = tag(c);
      if (t === 'li') {
        const li = doc.createElement('li');
        for (const k of c.childNodes) {
          const kt = tag(k);
          if (kt === 'ul' || kt === 'ol') { finishInline(li); list(k, li); } else inline(k, li);
        }
        finishInline(li);
        if (li.textContent.trim() || li.querySelector('.md-inline')) { l.appendChild(li); lastLi = li; }
      } else if (t === 'ul' || t === 'ol') {
        if (lastLi) list(c, lastLi);
        else list(c, container);
      } else if (c.nodeType === 3 && !c.nodeValue.trim()) {
        // whitespace between items
      } else if (c.nodeType === 1 || c.nodeType === 3) {
        const li = doc.createElement('li');
        inline(c, li);
        finishInline(li);
        if (li.textContent.trim()) { l.appendChild(li); lastLi = li; }
      }
    }
    if (l.children.length) container.appendChild(l);
  }

  /** trims edge whitespace and double <br> of an inline container */
  function finishInline(el) {
    let f = el.firstChild;
    while (f && ((f.nodeType === 3 && !f.nodeValue.trim()) || tag(f) === 'br')) { const n = f.nextSibling; f.remove(); f = n; }
    if (f && f.nodeType === 3) f.nodeValue = f.nodeValue.replace(/^\s+/, '');
    let l = el.lastChild;
    while (l && ((l.nodeType === 3 && !l.nodeValue.trim()) || tag(l) === 'br')) {
      const p = l.previousSibling;
      l.remove();
      l = p;
    }
    if (l && l.nodeType === 3) l.nodeValue = l.nodeValue.replace(/\s+$/, '');
  }

  function blocks(nodes, container) {
    let p = null;
    let wordList = null;
    let wordOrdered = false;
    const flush = () => {
      if (p) {
        finishInline(p);
        if (!p.textContent.trim() && !p.querySelector('.md-inline')) p.remove();
        else splitDoubleBr(p);
      }
      p = null;
    };
    for (const node of nodes) {
      const t = tag(node);
      if (node.nodeType === 8 || DROP.has(t)) continue;
      if (node.nodeType === 3) {
        if (!p && !node.nodeValue.trim()) continue;
        if (!p) { p = doc.createElement('p'); container.appendChild(p); }
        inline(node, p);
        continue;
      }
      if (node.nodeType !== 1) continue;
      if (isWordListPara(node)) {
        flush();
        const glyph = node.querySelector('span[style*="mso-list"]');
        const g = glyph ? glyph.textContent.trim() : '';
        const ordered = /^(\d+|[a-z]|[ivx]+)[.)]/i.test(g);
        if (!wordList || wordOrdered !== ordered) {
          wordList = doc.createElement(ordered ? 'ol' : 'ul');
          wordOrdered = ordered;
          container.appendChild(wordList);
        }
        const li = doc.createElement('li');
        for (const c of node.childNodes) inline(c, li);
        finishInline(li);
        if (glyph == null && li.firstChild && li.firstChild.nodeType === 3) li.firstChild.nodeValue = li.firstChild.nodeValue.replace(/^[·•o§▪–-]\s*/, '');
        if (li.textContent.trim()) wordList.appendChild(li);
        continue;
      }
      if (!(node.nodeType === 3 && !node.nodeValue.trim())) wordList = null;
      if (node.classList && node.classList.contains('md-card') && node.hasAttribute('data-md')) {
        flush();
        const src = decodeSrc(node.getAttribute('data-md'));
        if (src.trim()) container.appendChild(cardHtml(src));
        continue;
      }
      if (HEADINGS.has(t)) {
        flush();
        const lvl = Math.min(4, Math.max(2, +t[1]));
        const h = doc.createElement('h' + lvl);
        for (const c of node.childNodes) inline(c, h);
        h.querySelectorAll('br').forEach(b => b.replaceWith(doc.createTextNode(' ')));
        finishInline(h);
        if (h.textContent.trim()) container.appendChild(h);
        continue;
      }
      if (t === 'ul' || t === 'ol') { flush(); list(node, container); continue; }
      if (t === 'li') { flush(); const tmp = doc.createElement('ul'); tmp.appendChild(node.cloneNode(true)); list(tmp, container); continue; }
      if (t === 'blockquote') {
        flush();
        const bq = doc.createElement('blockquote');
        blocks(Array.from(node.childNodes), bq);
        if (bq.textContent.trim()) container.appendChild(bq);
        continue;
      }
      if (t === 'pre') {
        flush();
        const code = node.querySelector('code');
        const cls = `${(code && code.getAttribute('class')) || ''} ${node.getAttribute('class') || ''}`;
        const lang = (cls.match(/(?:language|lang)-([\w+#.-]+)/) || [])[1] || node.getAttribute('data-lang') || '';
        const text = (code || node).textContent.replace(/ /g, ' ').replace(/\r\n?/g, '\n');
        if (text.trim()) container.appendChild(cardHtml(codeSource({ language: lang, code: text })));
        continue;
      }
      if (t === 'table') {
        flush();
        const rows = Array.from(node.querySelectorAll('tr')).map(tr => Array.from(tr.children)
          .filter(c => /^t[hd]$/.test(tag(c))).map(c => cellMd(c).replace(/\s+/g, ' ').trim()));
        const good = rows.filter(r => r.length);
        if (good.length) container.appendChild(cardHtml(tableSource({ rows: good, header: true })));
        continue;
      }
      if (t === 'hr') { flush(); container.appendChild(cardHtml(DIVIDER_SOURCE)); continue; }
      if (BLOCKS.has(t) || hasBlockChild(node)) {
        flush();
        if (hasBlockChild(node)) blocks(Array.from(node.childNodes), container);
        else {
          p = doc.createElement('p');
          container.appendChild(p);
          for (const c of node.childNodes) inline(c, p);
          flush();
        }
        continue;
      }
      if (!p) { p = doc.createElement('p'); container.appendChild(p); }
      inline(node, p);
    }
    flush();
  }

  /** <p>a<br><br>b</p> → <p>a</p><p>b</p> */
  function splitDoubleBr(pEl) {
    const brs = Array.from(pEl.childNodes).filter((n, i, arr) => tag(n) === 'br' && tag(arr[i + 1]) === 'br');
    if (!brs.length) return;
    let cur = doc.createElement('p');
    const out = [cur];
    const kids = Array.from(pEl.childNodes);
    for (let i = 0; i < kids.length; i++) {
      if (tag(kids[i]) === 'br' && tag(kids[i + 1]) === 'br') {
        while (tag(kids[i + 1]) === 'br') i++;
        cur = doc.createElement('p');
        out.push(cur);
        continue;
      }
      cur.appendChild(kids[i]);
    }
    for (const o of out) { finishInline(o); if (o.textContent.trim()) pEl.parentNode.insertBefore(o, pEl); }
    pEl.remove();
  }

  blocks(Array.from(src.childNodes), root);
  hoistEdgeSpaces(root);
  return root.innerHTML;
}

/** Moves whitespace at the inner edges of strong/em out of the markers (`** x **` → ` **x** `). */
export function hoistEdgeSpaces(root) {
  const els = Array.from(root.querySelectorAll('strong, b, em, i')).reverse();
  for (const el of els) {
    if (el.closest('.md-card, .md-inline, code, pre')) continue;
    const doc = el.ownerDocument;
    let f = el.firstChild;
    while (f && f.nodeType === 3 && /^\s/.test(f.nodeValue)) {
      const m = f.nodeValue.match(/^[\s ]+/)[0];
      f.nodeValue = f.nodeValue.slice(m.length);
      el.parentNode.insertBefore(doc.createTextNode(' '), el);
      if (!f.nodeValue) { const n = f.nextSibling; f.remove(); f = n; } else break;
    }
    let l = el.lastChild;
    while (l && l.nodeType === 3 && /\s$/.test(l.nodeValue)) {
      const m = l.nodeValue.match(/[\s ]+$/)[0];
      l.nodeValue = l.nodeValue.slice(0, -m.length);
      el.parentNode.insertBefore(doc.createTextNode(' '), el.nextSibling);
      if (!l.nodeValue) { const n = l.previousSibling; l.remove(); l = n; } else break;
    }
    if (!el.textContent.trim() && !el.querySelector('br, .md-inline')) el.remove();
  }
}

/** Plain text → paragraphs. Blank lines separate paragraphs; single newlines are joined with a space. */
export function plainTextToHtml(text) {
  const t = String(text ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]/g, ' ').replace(/[​﻿]/g, '');
  return t.split(/\n[ ]*\n+/)
    .map(par => par.split('\n').map(l => l.trim()).filter(Boolean).join(' ').replace(/ {2,}/g, ' '))
    .filter(Boolean)
    .map(par => `<p>${escHtml(par)}</p>`)
    .join('');
}

export function looksLikeMarkdown(text) {
  const t = String(text ?? '').replace(/\r\n?/g, '\n');
  const s = t.replace(/^\s+/, '');
  if (/^(#{1,6}[ \t]|[-*+][ \t]|\d{1,3}[.)][ \t]|```|~~~|\||:::|>[ \t])/.test(s)) return true;
  if (/\n(#{1,6}[ \t]|```|:::|\|.*\|[ \t]*$)/m.test(t)) return true;
  return /\[[^\]\n]+\]\([^)\s]+\)/.test(t) || /\*\*[^*\n]+\*\*/.test(t) || /(^|\s)`[^`\n]+`/.test(t);
}

/**
 * Markdown text → editor HTML for NEW blocks: cards keep their source, editable blocks lose data-md
 * (so they are serialised fresh), hard-wrapped lines inside paragraphs are joined, and U+00A0 is replaced.
 */
export function markdownToEditorHtml(text, docArg) {
  const doc = getDoc(docArg);
  const md = String(text ?? '').replace(/\r\n?/g, '\n').replace(/ /g, ' ').replace(/^\s*\n/, '').replace(/\s+$/, '');
  const d = doc.createElement('div');
  d.innerHTML = mdToHtml(md + '\n');
  d.querySelectorAll('[data-eof], [data-lead]').forEach(e => { e.removeAttribute('data-eof'); e.removeAttribute('data-lead'); });
  for (const el of Array.from(d.children)) {
    if (el.classList.contains('md-card')) { el.setAttribute('data-gap', '\n\n'); continue; }
    [el, ...el.querySelectorAll('[data-md]')].forEach(e => {
      if (e.closest('.md-card') || e.classList.contains('md-inline')) return;
      e.removeAttribute('data-md');
      e.removeAttribute('data-gap');
    });
    const walker = doc.createTreeWalker(el, 4);
    const texts = [];
    while (walker.nextNode()) texts.push(walker.currentNode);
    for (const tn of texts) {
      if (tn.parentNode.closest('.md-card, .md-inline, pre, code')) continue;
      if (/\n/.test(tn.nodeValue)) tn.nodeValue = tn.nodeValue.replace(/[ \t]*\n[ \t]*/g, ' ');
    }
  }
  return d.innerHTML;
}

