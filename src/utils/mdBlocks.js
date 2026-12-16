/**
 * Block-preserving markdown <-> HTML conversion for the Contribute editor.
 *
 * Contract (see the editor SPEC, "Contract 1"):
 *
 *  - `renderMarkdown(md)` (exposed as `mdToHtml` from ./markdown.js) splits the page into top-level
 *    BLOCKS. Every top-level element carries
 *      data-md  = encodeSrc(exact original source of the block)
 *      data-gap = the exact whitespace that followed the block in the original
 *    The last block also carries `data-eof` (its data-gap is the page's trailing whitespace) and, when
 *    the body starts with blank lines (only possible without front matter), the first block carries
 *    `data-lead` with that leading whitespace.
 *    Editable blocks: p, h1-h6 (`{#id}` kept in data-heading-id), ul/ol (nested, li carry data-md too),
 *    blockquote. Everything else is a protected card:
 *      <div class="md-card" data-kind="code|admonition|table|html|details|math|import|other"
 *           data-md data-gap contenteditable="false">read-only preview</div>
 *    Inline constructs the editor cannot edit (inline HTML/JSX tags, `{expressions}`, `$math$`) become
 *    non-editable atoms: <span class="md-inline" contenteditable="false" data-md=...>.
 *
 *  - `serializeHtml(html)` (exposed as `htmlToMd`) writes cards and unchanged blocks back byte for byte
 *    and serialises only blocks whose content no longer matches a fresh render of their data-md.
 *
 *  - Front matter / page joining (READ THIS, agent E):
 *    `splitFrontmatter` (./markdown.js) moves the blank lines that follow the closing `---` into
 *    `frontmatter`, so the body never loses the blank line after front matter.
 *    The legacy caller formula  frontmatter + htmlToMd(html) + '\n'  is byte-identical for every page
 *    that ends with a newline (htmlToMd returns the body minus ONE trailing newline). It cannot be exact
 *    for a page that does NOT end with a newline (24 i18n pages): the '\n' is always added.
 *    Exact for all pages, and what callers should switch to:
 *        joinPage(frontmatter, htmlToMdBody(html))      // htmlToMdBody from ./markdown.js
 *    htmlToMdBody returns the exact body including its original trailing newline(s); new or emptied
 *    pages end with exactly one newline. joinPage(fm, body) === fm + body.
 *  - `renderCard(src, gap = '\n\n')` returns the outerHTML of a card for markdown `src` (kind detected).
 *  - `encodeSrc` / `decodeSrc`: UTF-8 safe base64 (browser and node / happy-dom).
 */

/* ── encoding ─────────────────────────────────────────────────────────── */

export function encodeSrc(str) {
  const bytes = new TextEncoder().encode(String(str ?? ''));
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

export function decodeSrc(b64) {
  if (!b64) return '';
  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch {
    return '';
  }
}

/** Joins front matter and an exact body from serializeBody()/htmlToMdBody(). */
export function joinPage(frontmatter, bodyMd) {
  return (frontmatter || '') + (bodyMd ?? '');
}

/* ── small helpers ────────────────────────────────────────────────────── */

const escHtml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = s => escHtml(s).replace(/"/g, '&quot;');
const isBlank = l => /^[ \t]*$/.test(l);

function indentOf(line) {
  let col = 0;
  for (const ch of line) {
    if (ch === ' ') col++;
    else if (ch === '\t') col += 4 - (col % 4);
    else break;
  }
  return col;
}

/** Removes up to `n` columns of leading indentation. */
function dedent(line, n) {
  let col = 0, k = 0;
  while (k < line.length && col < n) {
    const ch = line[k];
    if (ch === ' ') col++;
    else if (ch === '\t') {
      const w = 4 - (col % 4);
      if (col + w > n) return ' '.repeat(col + w - n) + line.slice(k + 1);
      col += w;
    } else break;
    k++;
  }
  return line.slice(k);
}

/* ── block-level recognisers ──────────────────────────────────────────── */

function fenceOpen(line) {
  const m = line.match(/^([ \t]*)(`{3,}|~{3,})(.*)$/);
  if (!m || indentOf(line) > 3) return null;
  if (m[2][0] === '`' && m[3].includes('`')) return null;
  return { ch: m[2][0], len: m[2].length, info: m[3].trim() };
}
function isFenceClose(line, open) {
  const m = line.match(/^[ \t]*(`{3,}|~{3,})[ \t]*$/);
  return !!m && m[1][0] === open.ch && m[1].length >= open.len;
}
function skipFence(lines, i) {
  // lines[i] opens a fence; returns index after the closing line (or lines.length)
  const open = fenceOpen(lines[i]);
  let j = i + 1;
  while (j < lines.length && !isFenceClose(lines[j], open)) j++;
  return Math.min(j + 1, lines.length);
}

const RE_ATX = /^ {0,3}(#{1,6})(?=[ \t]|$)/;
const RE_HR = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const RE_SETEXT = /^ {0,3}(=+|-+)[ \t]*$/;
const RE_BQ = /^ {0,3}>/;
const RE_LIST = /^([ \t]*)([-*+]|\d{1,9}[.)])([ \t]+|$)/;
const RE_ADM_OPEN = /^[ \t]*(:{3,})[A-Za-z]/;
const RE_ADM_CLOSE = /^[ \t]*(:{3,})[ \t]*$/;
const RE_MATH = /^[ \t]{0,3}\$\$/;
const RE_ESM = /^(import|export)(?=[\s{*])/;
const RE_TABLE_DELIM = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;

function listMatch(line) {
  const m = line.match(RE_LIST);
  if (!m) return null;
  const mi = indentOf(m[1]);
  if (mi > 3) return null;
  const marker = m[2];
  let col = mi + marker.length;
  for (const ch of m[3]) col += ch === '\t' ? 4 - (col % 4) : 1;
  let sp = m[3].length ? col - mi - marker.length : 1;
  const rest = line.slice(m[0].length);
  const emptyItem = rest.trim() === '';
  let prefixLen = m[0].length;
  if (sp > 4 && !emptyItem) { sp = 1; prefixLen = m[1].length + marker.length + 1; } // indented code in item
  if (emptyItem) sp = Math.max(1, Math.min(sp, 4));
  const ordered = /\d/.test(marker[0]);
  return {
    mi, marker, sp, ordered,
    type: ordered ? 'o' + marker.slice(-1) : 'b' + marker,
    num: ordered ? parseInt(marker, 10) : 0,
    contentIndent: mi + marker.length + sp,
    rawPrefixLen: prefixLen,
    empty: emptyItem,
  };
}

function isTableStart(lines, i) {
  return lines[i].includes('|') && i + 1 < lines.length
    && lines[i + 1].includes('-') && RE_TABLE_DELIM.test(lines[i + 1])
    && (lines[i + 1].includes('|') || lines[i].trim().startsWith('|'));
}

/* ── tag / brace scanning (shared by HTML blocks and inline atoms) ────── */

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

/** Skips a balanced {...} starting at s[p] === '{'. Returns index after it or -1. */
function skipBraces(s, p) {
  let depth = 0;
  for (let q = p; q < s.length; q++) {
    const c = s[q];
    if (c === '"' || c === "'" || c === '`') {
      const e = s.indexOf(c, q + 1);
      if (e < 0) return -1;
      q = e;
    } else if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return q + 1; }
  }
  return -1;
}

/** Parses a tag at s[p] === '<'. Returns {end, name, closing, selfClosing} or null; end -1 = unterminated. */
function scanTag(s, p) {
  let q = p + 1;
  let closing = false;
  if (s[q] === '/') { closing = true; q++; }
  if (s[q] === '>') return { end: q + 1, name: '', closing, selfClosing: false };
  const m = s.slice(q, q + 200).match(/^[A-Za-z][\w.-]*(?::[\w-]+)?/);
  if (!m) return null;
  q += m[0].length;
  if (q < s.length && !/[\s/>]/.test(s[q])) return null;
  while (q < s.length) {
    const c = s[q];
    if (c === '"' || c === "'") {
      const e = s.indexOf(c, q + 1);
      if (e < 0) return { end: -1 };
      q = e + 1;
    } else if (c === '{') {
      const e = skipBraces(s, q);
      if (e < 0) return { end: -1 };
      q = e;
    } else if (c === '/' && s[q + 1] === '>') {
      return { end: q + 2, name: m[0], closing, selfClosing: true };
    } else if (c === '>') {
      return { end: q + 1, name: m[0], closing, selfClosing: false };
    } else if (c === '<') {
      return null;
    } else q++;
  }
  return { end: -1 };
}

/**
 * Scans an HTML/JSX flow block starting at lines[i]. Returns end line index (exclusive) or -1
 * when the line does not start an HTML block.
 */
function scanHtmlBlock(lines, i) {
  const s = lines.slice(i).join('\n');
  const lineEnds = [];
  { let acc = 0; for (let k = i; k < lines.length; k++) { acc += lines[k].length; lineEnds.push(acc); acc += 1; } }
  const lineOf = pos => { let k = 0; while (k < lineEnds.length - 1 && pos > lineEnds[k]) k++; return k; };
  let pos = s.search(/\S/);
  if (pos < 0 || s[pos] !== '<') return -1;
  const firstNl = s.indexOf('\n');
  const untilBlank = () => {
    let j = i + 1;
    while (j < lines.length && !isBlank(lines[j])) j++;
    return j;
  };
  const stack = [];
  let started = false;
  while (pos < s.length) {
    const c = s[pos];
    const atLineStart = pos === 0 || s[pos - 1] === '\n';
    if (atLineStart && stack.length) {
      const li = lineOf(pos);
      if (fenceOpen(lines[i + li])) {
        const after = skipFence(lines, i + li) - i; // line index relative
        if (after >= lineEnds.length) return lines.length;
        pos = lineEnds[after - 1] + 1;
        continue;
      }
    }
    if (c === '<') {
      if (s.startsWith('<!--', pos)) {
        const e = s.indexOf('-->', pos + 4);
        if (e < 0) return untilBlank();
        pos = e + 3;
        started = true;
      } else {
        const t = scanTag(s, pos);
        if (!t) {
          if (!started) return -1;
          pos++;
          continue;
        }
        if (t.end < 0) return started ? untilBlank() : -1;
        started = true;
        if (t.closing) {
          const k = stack.lastIndexOf(t.name);
          if (k >= 0) stack.length = k;
        } else if (!t.selfClosing && !VOID.has(t.name.toLowerCase())) {
          stack.push(t.name);
        }
        pos = t.end;
      }
      if (!stack.length) {
        const li = lineOf(pos - 1);
        const rest = s.slice(pos, li < lineEnds.length ? lineEnds[li] : s.length);
        if (/^\s*$/.test(rest)) return i + li + 1;
        if (/^\s*</.test(rest)) { pos += rest.search(/</); continue; }
        // text after the element on the same line: inline content
        if (li === 0) return -1;
        return i + li + 1;
      }
      continue;
    }
    if (!started) return -1;
    if (c === '`') {
      const run = s.slice(pos).match(/^`+/)[0];
      const e = s.indexOf(run, pos + run.length);
      pos = e < 0 || (firstNl >= 0 && false) ? pos + run.length : e + run.length;
      continue;
    }
    if (c === '{') {
      const e = skipBraces(s, pos);
      pos = e < 0 ? pos + 1 : e;
      continue;
    }
    pos++;
  }
  return untilBlank();
}

/* ── block splitter ───────────────────────────────────────────────────── */

/**
 * Splits markdown into top-level blocks.
 * @returns {{ lead: string, blocks: Array<{kind: string, src: string, gap: string}> }}
 * kinds: paragraph, heading, list, blockquote, code, math, admonition, import, html, details,
 *        table, hr, expr, other
 */
export function splitBlocks(md, { top = true } = {}) {
  const text = String(md ?? '');
  const lines = text.split('\n');
  const n = lines.length;
  let i = 0;
  while (i < n && isBlank(lines[i])) i++;
  if (i === n) return { lead: text, blocks: [] };
  const lead = lines.slice(0, i).map(l => l + '\n').join('');
  const blocks = [];
  while (i < n) {
    const start = i;
    const { kind, end } = scanBlock(lines, i, top);
    let j = end;
    while (j < n && isBlank(lines[j])) j++;
    const gap = j < n
      ? '\n' + lines.slice(end, j).map(l => l + '\n').join('')
      : (end < n ? '\n' + lines.slice(end).join('\n') : '');
    blocks.push({ kind, src: lines.slice(start, end).join('\n'), gap });
    i = j;
  }
  return { lead, blocks };
}

function startsBlock(lines, j, top) {
  const L = lines[j];
  return !!(fenceOpen(L) || RE_ATX.test(L) || RE_BQ.test(L) || (RE_HR.test(L) && !/^ {0,3}-/.test(L))
    || RE_ADM_OPEN.test(L) || RE_ADM_CLOSE.test(L) || RE_MATH.test(L) || (top && RE_ESM.test(L)));
}

function scanBlock(lines, i, top) {
  const n = lines.length;
  const L = lines[i];
  if (fenceOpen(L)) return { kind: 'code', end: skipFence(lines, i) };
  if (RE_MATH.test(L)) {
    const after = L.trim().slice(2);
    if (after.includes('$$')) return { kind: 'math', end: i + 1 };
    let j = i + 1;
    while (j < n && !lines[j].includes('$$')) j++;
    return { kind: 'math', end: Math.min(j + 1, n) };
  }
  if (RE_ADM_OPEN.test(L)) {
    let depth = 1, j = i + 1;
    while (j < n) {
      if (fenceOpen(lines[j])) { j = skipFence(lines, j); continue; }
      if (RE_ADM_OPEN.test(lines[j])) depth++;
      else if (RE_ADM_CLOSE.test(lines[j])) { depth--; if (depth === 0) return { kind: 'admonition', end: j + 1 }; }
      j++;
    }
    let k = i + 1;
    while (k < n && !isBlank(lines[k])) k++;
    return { kind: 'admonition', end: k };
  }
  if (RE_ADM_CLOSE.test(L)) return { kind: 'other', end: i + 1 };
  if (top && RE_ESM.test(L)) {
    let j = i + 1;
    while (j < n && !isBlank(lines[j])) j++;
    return { kind: 'import', end: j };
  }
  if (/^[ \t]*</.test(L)) {
    const end = scanHtmlBlock(lines, i);
    if (end > i) {
      const first = L.trim().match(/^<([A-Za-z][\w.-]*)/);
      return { kind: first && first[1].toLowerCase() === 'details' ? 'details' : 'html', end };
    }
  }
  if (/^[ \t]*\{/.test(L)) {
    const s = lines.slice(i).join('\n');
    const p = s.indexOf('{');
    const e = skipBraces(s, p);
    if (e > 0 && /^[ \t]*(\n|$)/.test(s.slice(e))) {
      const endLine = i + s.slice(0, e).split('\n').length;
      return { kind: 'expr', end: endLine };
    }
  }
  if (RE_ATX.test(L)) return { kind: 'heading', end: i + 1 };
  if (RE_HR.test(L)) return { kind: 'hr', end: i + 1 };
  if (isTableStart(lines, i)) {
    let j = i + 2;
    while (j < n && !isBlank(lines[j]) && !startsBlock(lines, j, top)) j++;
    return { kind: 'table', end: j };
  }
  if (RE_BQ.test(L)) {
    let j = i + 1;
    while (j < n && !isBlank(lines[j])) j++;
    return { kind: 'blockquote', end: j };
  }
  const lm = listMatch(L);
  if (lm) return { kind: 'list', end: scanList(lines, i, lm, top) };
  // paragraph (maybe setext heading)
  let j = i + 1;
  while (j < n && !isBlank(lines[j])) {
    if (RE_SETEXT.test(lines[j]) && !(lines[j].trim().length < 3 && false)) {
      return { kind: 'heading', end: j + 1 };
    }
    if (startsBlock(lines, j, top) || isTableStart(lines, j)) break;
    const m = listMatch(lines[j]);
    if (m && !m.empty && (!m.ordered || m.num === 1)) break;
    j++;
  }
  return { kind: 'paragraph', end: j };
}

function scanList(lines, i, first, top) {
  const n = lines.length;
  const ci = first.contentIndent;
  let j = i + 1;
  while (j < n) {
    const L = lines[j];
    if (isBlank(L)) {
      let k = j;
      while (k < n && isBlank(lines[k])) k++;
      if (k === n) return j;
      const nl = lines[k];
      const m = listMatch(nl);
      if (indentOf(nl) >= 2 && indentOf(nl) >= Math.min(ci, 2)) { j = k; continue; }
      if (m && m.type === first.type && m.mi < ci) { j = k; continue; }
      return j;
    }
    const ind = indentOf(L);
    if (ind >= ci) { j = fenceOpen(dedent(L, ci)) ? skipFenceIndented(lines, j, ci) : j + 1; continue; }
    const m = listMatch(L);
    if (m && m.mi < ci) {
      if (m.type !== first.type && m.mi <= first.mi) return j;
      j++;
      continue;
    }
    if (ind < 2 && (startsBlock(lines, j, top) || /^[ \t]*</.test(L) || isTableStart(lines, j))) return j;
    if (fenceOpen(L) || RE_ADM_OPEN.test(L) || RE_ADM_CLOSE.test(L)) return j;
    j++; // lazy continuation or indented content
  }
  return j;
}

function skipFenceIndented(lines, j, ci) {
  const open = fenceOpen(dedent(lines[j], ci));
  let k = j + 1;
  while (k < lines.length && !isFenceClose(lines[k], open)) k++;
  return Math.min(k + 1, lines.length);
}

/* ── list structure ───────────────────────────────────────────────────── */

/** Parses a list block source into items with dedented content. */
export function parseList(src) {
  const lines = src.split('\n');
  const first = listMatch(lines[0]);
  const items = [];
  let cur = null;
  let inFence = null;
  for (let k = 0; k < lines.length; k++) {
    const L = lines[k];
    const m = !inFence && listMatch(L);
    if (m && (!cur || m.mi < cur.ci)) {
      cur = { m, ci: m.contentIndent, lines: [L.slice(m.rawPrefixLen)] };
      items.push(cur);
      continue;
    }
    if (!cur) continue;
    if (isBlank(L)) { cur.lines.push(''); continue; }
    const d = dedent(L, Math.min(indentOf(L), cur.ci));
    cur.lines.push(d);
    if (inFence) { if (isFenceClose(d, inFence)) inFence = null; }
    else { const f = fenceOpen(d); if (f) inFence = f; }
  }
  for (const it of items) {
    let t = it.lines.length;
    while (t > 1 && it.lines[t - 1] === '') t--;
    it.gap = '\n' + '\n'.repeat(it.lines.length - t);
    it.src = it.lines.slice(0, t).join('\n');
  }
  const ordered = first.ordered;
  const loose = items.some((it, idx) => idx < items.length - 1 && it.gap.length > 1)
    || items.some(it => splitBlocks(it.src, { top: false }).blocks.some((b, bi, arr) => bi < arr.length - 1 && /\n[ \t]*\n/.test(b.gap)));
  return {
    ordered,
    marker: ordered ? first.marker.slice(-1) : first.marker,
    start: first.num,
    same: ordered && items.length > 1 && items.every(it => it.m.num === first.num),
    loose,
    items,
  };
}

/* ── inline parsing ───────────────────────────────────────────────────── */

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '©', reg: '®', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', times: '×', rarr: '→', larr: '←', laquo: '«', raquo: '»', deg: '°', middot: '·', bull: '•', trade: '™', euro: '€', pound: '£' };
const isPunct = c => !!c && /[\p{P}\p{S}]/u.test(c);
const isWs = c => !c || /\s/.test(c);
const ASCII_PUNCT = /[!-/:-@[-`{-~]/;

function findCloseBracket(s, p) {
  // s[p] === '['; returns index of matching ']' or -1
  let depth = 0;
  for (let q = p; q < s.length; q++) {
    const c = s[q];
    if (c === '\\') { q++; continue; }
    if (c === '`') {
      const run = s.slice(q).match(/^`+/)[0];
      const e = s.indexOf(run, q + run.length);
      if (e >= 0) { q = e + run.length - 1; continue; }
      q += run.length - 1;
      continue;
    }
    if (c === '[') depth++;
    else if (c === ']') { depth--; if (depth === 0) return q; }
  }
  return -1;
}

/** Parses `(dest "title")` at s[p] === '('. Returns {end, href, title} or null. */
function parseLinkTail(s, p) {
  let q = p + 1;
  while (q < s.length && /[ \t\n]/.test(s[q])) q++;
  let href = '';
  if (s[q] === '<') {
    const e = s.indexOf('>', q);
    if (e < 0 || s.slice(q, e).includes('\n')) return null;
    href = s.slice(q + 1, e);
    q = e + 1;
  } else {
    let depth = 0;
    const st = q;
    while (q < s.length) {
      const c = s[q];
      if (c === '\\' && q + 1 < s.length && ASCII_PUNCT.test(s[q + 1])) { q += 2; continue; }
      if (/\s/.test(c)) break;
      if (c === '(') depth++;
      else if (c === ')') { if (depth === 0) break; depth--; }
      q++;
    }
    href = s.slice(st, q).replace(/\\([!-/:-@[-`{-~])/g, '$1');
  }
  let title = null;
  let r = q;
  while (r < s.length && /[ \t\n]/.test(s[r])) r++;
  if (r > q && (s[r] === '"' || s[r] === "'" || s[r] === '(')) {
    const close = s[r] === '(' ? ')' : s[r];
    let e = r + 1;
    while (e < s.length && s[e] !== close) { if (s[e] === '\\') e++; e++; }
    if (e >= s.length) return null;
    title = s.slice(r + 1, e).replace(/\\([!-/:-@[-`{-~])/g, '$1');
    r = e + 1;
    while (r < s.length && /[ \t\n]/.test(s[r])) r++;
  }
  if (s[r] !== ')') return null;
  return { end: r + 1, href, title };
}

function matchRun(s, p, ch) {
  let e = p;
  while (s[e] === ch) e++;
  return e - p;
}

/** Tokenises inline markdown into a node tree. */
export function parseInline(src, opts = {}) {
  const s = String(src);
  const nodes = [];
  let buf = '';
  const flush = () => { if (buf) { nodes.push({ t: 'text', v: buf }); buf = ''; } };
  let p = 0;
  while (p < s.length) {
    const c = s[p];
    if (c === '\\') {
      const nx = s[p + 1];
      if (nx === '\n') {
        flush();
        nodes.push({ t: 'br', marker: '\\' });
        p += 1; // keep the newline as text
        continue;
      }
      if (nx && ASCII_PUNCT.test(nx)) { buf += nx; p += 2; continue; }
      buf += c; p++;
      continue;
    }
    if (c === '`' || c === '$') {
      const len = matchRun(s, p, c);
      const run = c.repeat(len);
      let q = p + len, found = -1;
      while (q < s.length) {
        const e = s.indexOf(run, q);
        if (e < 0) break;
        if (s[e + len] !== c && s[e - 1] !== c) { found = e; break; }
        q = e + matchRun(s, e, c);
      }
      if (found >= 0) {
        flush();
        const raw = s.slice(p, found + len);
        if (c === '`') {
          let v = s.slice(p + len, found).replace(/\n/g, ' ');
          if (v.length > 2 && v[0] === ' ' && v[v.length - 1] === ' ' && v.trim()) v = v.slice(1, -1);
          nodes.push({ t: 'code', v, raw });
        } else nodes.push({ t: 'atom', v: raw, kind: 'math' });
        p = found + len;
        continue;
      }
      buf += run; p += len;
      continue;
    }
    if (c === '<') {
      const auto = s.slice(p).match(/^<([A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*)>/) || s.slice(p).match(/^<([^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)>/);
      if (auto) {
        flush();
        const href = auto[1].includes(':') ? auto[1] : 'mailto:' + auto[1];
        nodes.push({ t: 'link', href, title: null, auto: true, children: [{ t: 'text', v: auto[1] }] });
        p += auto[0].length;
        continue;
      }
      if (s.startsWith('<!--', p)) {
        const e = s.indexOf('-->', p + 4);
        if (e >= 0) { flush(); nodes.push({ t: 'atom', v: s.slice(p, e + 3), kind: 'html' }); p = e + 3; continue; }
      }
      const tag = scanTag(s, p);
      if (tag && tag.end > 0) {
        flush();
        nodes.push({ t: 'atom', v: s.slice(p, tag.end), kind: 'html' });
        p = tag.end;
        continue;
      }
      buf += c; p++;
      continue;
    }
    if (c === '{') {
      const e = skipBraces(s, p);
      if (e > 0) { flush(); nodes.push({ t: 'atom', v: s.slice(p, e), kind: 'expr' }); p = e; continue; }
      buf += c; p++;
      continue;
    }
    if (c === '&') {
      const m = s.slice(p, p + 40).match(/^&(#\d{1,7}|#[xX][0-9a-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]{1,30});/);
      if (m) {
        let ch = null;
        if (m[1][0] === '#') {
          const code = m[1][1] === 'x' || m[1][1] === 'X' ? parseInt(m[1].slice(2), 16) : parseInt(m[1].slice(1), 10);
          try { ch = String.fromCodePoint(code || 0xfffd); } catch { ch = null; }
        } else ch = ENT[m[1]] ?? null;
        if (ch != null) { buf += ch; p += m[0].length; continue; }
      }
      buf += c; p++;
      continue;
    }
    if (c === '!' && s[p + 1] === '[' || c === '[') {
      const img = c === '!';
      const ob = img ? p + 1 : p;
      const cb = findCloseBracket(s, ob);
      if (cb > 0 && s[cb + 1] === '(') {
        const tail = parseLinkTail(s, cb + 1);
        if (tail) {
          flush();
          const label = s.slice(ob + 1, cb);
          if (img) nodes.push({ t: 'img', src: tail.href, title: tail.title, alt: altText(label) });
          else nodes.push({ t: 'link', href: tail.href, title: tail.title, children: parseInline(label, { noLinks: true }) });
          p = tail.end;
          continue;
        }
      }
      buf += img ? '![' : '['; p += img ? 2 : 1;
      continue;
    }
    if (c === '*' || c === '_' || c === '~') {
      const len = matchRun(s, p, c);
      const before = p > 0 ? s[p - 1] : '';
      const after = s[p + len] || '';
      const left = !isWs(after) && (!isPunct(after) || isWs(before) || isPunct(before));
      const right = !isWs(before) && (!isPunct(before) || isWs(after) || isPunct(after));
      let canOpen = left, canClose = right;
      if (c === '_') {
        canOpen = left && (!right || isPunct(before));
        canClose = right && (!left || isPunct(after));
      }
      if (c === '~' && len > 2) { buf += s.slice(p, p + len); p += len; continue; }
      flush();
      nodes.push({ t: 'delim', ch: c, count: len, orig: len, canOpen, canClose });
      p += len;
      continue;
    }
    if (c === '\n') {
      const m = buf.match(/( {2,})$/);
      if (m) {
        buf = buf.slice(0, -m[1].length);
        flush();
        nodes.push({ t: 'br', marker: m[1] });
      } else buf = buf.replace(/[ \t]+$/, '');
      buf += '\n';
      p++;
      while (p < s.length && (s[p] === ' ' || s[p] === '\t')) p++;
      continue;
    }
    if (!opts.noLinks && (c === 'h' || c === 'w') && (p === 0 || /[\s(*_~]/.test(s[p - 1]))) {
      const m = s.slice(p).match(/^(?:https?:\/\/|www\.)[^\s<]*/);
      if (m && m[0].length > (m[0][0] === 'w' ? 5 : 8)) {
        let u = m[0];
        // trailing punctuation and unbalanced ')' are not part of the URL
        for (;;) {
          const last = u[u.length - 1];
          if (/[?!.,:*_~'"]/.test(last)) { u = u.slice(0, -1); continue; }
          if (last === ')' && (u.match(/\(/g) || []).length < (u.match(/\)/g) || []).length) { u = u.slice(0, -1); continue; }
          if (last === ';' ) { const em = u.match(/&[a-z0-9]+;$/i); if (em) { u = u.slice(0, -em[0].length); continue; } }
          break;
        }
        flush();
        const href = u.startsWith('www.') ? 'http://' + u : u;
        nodes.push({ t: 'link', href, title: null, bare: u, children: [{ t: 'text', v: u }] });
        p += u.length;
        continue;
      }
    }
    buf += c; p++;
  }
  flush();
  processEmphasis(nodes);
  return mergeText(nodes);
}

function altText(label) {
  const walk = ns => ns.map(n => n.t === 'text' ? n.v : n.t === 'code' ? n.v : n.children ? walk(n.children) : n.t === 'img' ? n.alt : n.t === 'atom' ? n.v : '').join('');
  return walk(parseInline(label, { noLinks: true }));
}

function processEmphasis(nodes) {
  let ci = 0;
  while (ci < nodes.length) {
    const c = nodes[ci];
    if (c.t !== 'delim' || !c.canClose || c.count === 0) { ci++; continue; }
    let found = -1;
    for (let oi = ci - 1; oi >= 0; oi--) {
      const o = nodes[oi];
      if (o.t !== 'delim' || o.ch !== c.ch || !o.canOpen || o.count === 0) continue;
      if (c.ch === '~') { if (o.count !== c.count) continue; }
      else if ((o.canClose || c.canOpen) && (o.orig + c.orig) % 3 === 0 && !(o.orig % 3 === 0 && c.orig % 3 === 0)) continue;
      found = oi;
      break;
    }
    if (found < 0) { ci++; continue; }
    const o = nodes[found];
    let use, tag;
    if (c.ch === '~') { use = c.count; tag = 'del'; }
    else { use = o.count >= 2 && c.count >= 2 ? 2 : 1; tag = use === 2 ? 'strong' : 'em'; }
    const inner = nodes.slice(found + 1, ci).map(x => (x.t === 'delim' ? { t: 'text', v: x.ch.repeat(x.count) } : x));
    o.count -= use;
    c.count -= use;
    nodes.splice(found + 1, ci - found - 1, { t: tag, d: c.ch, children: mergeText(inner) });
    ci = found + 2;
    if (o.count === 0) { nodes.splice(found, 1); ci--; }
    if (c.count === 0) nodes.splice(ci, 1);
  }
  for (let k = 0; k < nodes.length; k++) {
    if (nodes[k].t === 'delim') nodes[k] = { t: 'text', v: nodes[k].ch.repeat(nodes[k].count) };
  }
}

function mergeText(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.t === 'text' && out.length && out[out.length - 1].t === 'text') out[out.length - 1] = { t: 'text', v: out[out.length - 1].v + n.v };
    else if (n.t !== 'text' || n.v) out.push(n);
  }
  return out;
}

/** True for addresses that run code when followed (javascript:, vbscript:, data:). */
export function unsafeUrl(url) {
  return /^(?:javascript|vbscript|data):/i.test(String(url ?? '').replace(/[\s\u0000-\u001f]+/g, ''));
}

function inlineNodesToHtml(nodes, preview) {
  let h = '';
  for (const n of nodes) {
    switch (n.t) {
      case 'text': h += escHtml(n.v); break;
      case 'code': h += `<code>${escHtml(n.v)}</code>`; break;
      case 'em': case 'strong': case 'del':
        h += `<${n.t}>${inlineNodesToHtml(n.children, preview)}</${n.t}>`; break;
      case 'br':
        h += n.marker === '  ' || preview ? '<br>' : `<br data-md="${encodeSrc(n.marker)}">`;
        break;
      case 'link': {
        const extra = preview ? '' : n.bare ? ' data-bare="1"' : n.auto ? ' data-auto="1"' : '';
        // A link that would run code (javascript:, data: pages) is shown as text only: editor HTML is
        // also displayed outside the editable area (translation pane, upload preview).
        h += `<a${unsafeUrl(n.href) ? '' : ` href="${escAttr(n.href)}"`}${n.title != null ? ` title="${escAttr(n.title)}"` : ''}${extra}>${inlineNodesToHtml(n.children, preview)}</a>`;
        break;
      }
      case 'img':
        h += `<img alt="${escAttr(n.alt)}" src="${escAttr(n.src)}"${n.title != null ? ` title="${escAttr(n.title)}"` : ''} style="max-width:100%;height:auto">`;
        break;
      case 'atom':
        h += preview
          ? `<span class="md-inline md-inline-${n.kind}">${escHtml(n.v)}</span>`
          : `<span class="md-inline md-inline-${n.kind}" contenteditable="false" data-md="${encodeSrc(n.v)}">${escHtml(n.v)}</span>`;
        break;
      default: break;
    }
  }
  return h;
}

export function renderInline(src, preview = false) {
  return inlineNodesToHtml(parseInline(src), preview);
}

/* ── block rendering ──────────────────────────────────────────────────── */

function attrs(preview, src, gap, extra = '') {
  if (preview) return '';
  return ` data-md="${encodeSrc(src)}" data-gap="${escAttr(gap)}"${extra}`;
}

function headingParts(src) {
  const lines = src.split('\n');
  let level, text;
  const atx = lines[0].match(/^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/);
  if (atx && lines.length === 1) {
    level = atx[1].length;
    text = (atx[2] || '').replace(/(?:^|[ \t]+)#+[ \t]*$/, '');
  } else {
    const und = lines[lines.length - 1].trim();
    level = und[0] === '=' ? 1 : 2;
    text = lines.slice(0, -1).map(l => l.trim()).join('\n');
  }
  let id = null;
  const m = text.match(/[ \t]*\{#([^}\s]+)\}[ \t]*$/);
  if (m) { id = m[1]; text = text.slice(0, m.index); }
  return { level, text: text.trim(), id };
}

function quoteInner(src) {
  return src.split('\n').map(l => l.replace(/^ {0,3}> ?/, '')).join('\n');
}

function blockquoteEditable(inner) {
  return splitBlocks(inner, { top: false }).blocks.every(b => b.kind === 'paragraph' || b.kind === 'list' || b.kind === 'heading');
}

const CARD_KIND = { code: 'code', math: 'math', admonition: 'admonition', import: 'import', html: 'html', details: 'details', table: 'table', hr: 'other', expr: 'other', other: 'other', blockquote: 'other' };
const KIND_LABEL = { code: 'Code block', math: 'Math', admonition: 'Callout box', import: 'MDX import / export', html: 'HTML / component', details: 'Collapsible section', table: 'Table', other: 'Protected block' };

function renderBlockHtml(b, ctx) {
  const { preview } = ctx;
  const extra = ctx.extra || '';
  switch (b.kind) {
    case 'paragraph':
      return `<p${attrs(preview, b.src, b.gap, extra)}>${renderInline(b.src.trim().replace(/^[ \t]+/gm, ''), preview)}</p>`;
    case 'heading': {
      const h = headingParts(b.src);
      const idAttr = h.id && !preview ? ` data-heading-id="${escAttr(h.id)}"` : '';
      return `<h${h.level}${attrs(preview, b.src, b.gap, extra)}${idAttr}>${renderInline(h.text, preview)}</h${h.level}>`;
    }
    case 'list':
      return renderList(b, ctx);
    case 'blockquote': {
      const inner = quoteInner(b.src);
      if (!blockquoteEditable(inner)) return renderCardHtml(b.src, b.gap, 'other', ctx);
      return `<blockquote${attrs(preview, b.src, b.gap, extra)}>${renderBlocks(inner, { preview, top: false })}</blockquote>`;
    }
    default:
      return renderCardHtml(b.src, b.gap, CARD_KIND[b.kind] || 'other', ctx, b.kind);
  }
}

function renderList(b, ctx) {
  const { preview } = ctx;
  const L = parseList(b.src);
  const tag = L.ordered ? 'ol' : 'ul';
  let a = attrs(preview, b.src, b.gap, ctx.extra || '');
  if (L.ordered && L.start !== 1) a += ` start="${L.start}"`;
  if (!preview) {
    a += ` data-marker="${escAttr(L.marker)}"`;
    if (L.loose) a += ' data-loose="1"';
    if (L.same) a += ' data-same="1"';
  }
  const lis = L.items.map(it => {
    const la = preview ? '' : ` data-md="${encodeSrc(it.src)}" data-gap="${escAttr(it.gap)}" data-mi="${it.m.mi}" data-sp="${it.m.sp}"`;
    return `<li${la}>${renderLiContent(it.src, L.loose, preview)}</li>`;
  });
  return `<${tag}${a}>${lis.join('')}</${tag}>`;
}

function renderLiContent(src, loose, preview) {
  const { blocks } = splitBlocks(src, { top: false });
  let h = '';
  blocks.forEach((b, k) => {
    if (b.kind === 'paragraph' && !loose && k === 0) h += renderInline(b.src.trim().replace(/^[ \t]+/gm, ''), preview);
    else if (b.kind === 'paragraph' && !loose) h += `<p${attrs(preview, b.src, b.gap)}>${renderInline(b.src.trim().replace(/^[ \t]+/gm, ''), preview)}</p>`;
    else h += renderBlockHtml(b, { preview });
  });
  return h;
}

function renderCardHtml(src, gap, kind, ctx, blockKind) {
  const preview = ctx.preview;
  const label = KIND_LABEL[kind] || 'Block';
  let body = '';
  const lines = src.split('\n');
  if (kind === 'code') {
    const f = fenceOpen(lines[0]);
    const info = f ? f.info : '';
    const lang = info.split(/\s+/)[0] || '';
    const title = (info.match(/title=(?:"([^"]*)"|'([^']*)'|(\S+))/) || []).slice(1).find(x => x != null);
    const closeIdx = f && lines.length > 1 && isFenceClose(lines[lines.length - 1], f) ? lines.length - 1 : lines.length;
    const ind = indentOf(lines[0]);
    const code = lines.slice(1, closeIdx).map(l => dedent(l, ind)).join('\n');
    body = `<div class="md-card-label">${escHtml(label)}${lang ? ` · ${escHtml(lang)}` : ''}${title ? ` · ${escHtml(title)}` : ''}</div><pre><code${lang ? ` class="language-${escAttr(lang)}"` : ''}>${escHtml(code)}</code></pre>`;
  } else if (kind === 'admonition') {
    const m = lines[0].trim().match(/^:{3,}([A-Za-z][\w-]*)(?:\[([^\]]*)\])?(?:\{[^}]*\})?[ \t]*(.*)$/) || [];
    const type = (m[1] || 'note').toLowerCase();
    const title = m[2] || m[3] || type.charAt(0).toUpperCase() + type.slice(1);
    const closeIdx = RE_ADM_CLOSE.test(lines[lines.length - 1]) && lines.length > 1 ? lines.length - 1 : lines.length;
    const inner = lines.slice(1, closeIdx).join('\n');
    body = `<div class="md-adm md-adm-${escAttr(type)}"><div class="md-adm-title">${escHtml(title)}</div><div class="md-adm-body">${renderBlocks(inner, { preview: true, top: false })}</div></div>`;
  } else if (kind === 'table') {
    body = `<div class="md-card-label">${escHtml(label)}</div>${renderTablePreview(lines)}`;
  } else if (kind === 'details') {
    const sm = src.match(/<summary[^>]*>([\s\S]*?)<\/summary>/i);
    const summary = sm ? sm[1].replace(/<[^>]*>/g, '').trim() : 'Details';
    body = `<div class="md-card-label">${escHtml(label)}</div><div class="md-details-summary">▸ ${escHtml(summary)}</div><pre class="md-card-src">${escHtml(src)}</pre>`;
  } else if (blockKind === 'hr') {
    body = '<hr>';
  } else {
    body = `<div class="md-card-label">${escHtml(label)}</div><pre class="md-card-src">${escHtml(src)}</pre>`;
  }
  if (preview) return `<div class="md-card-preview" data-kind="${kind}">${body}</div>`;
  return `<div class="md-card" data-kind="${kind}" data-md="${encodeSrc(src)}" data-gap="${escAttr(gap)}"${ctx.extra || ''} contenteditable="false">${body}</div>`;
}

function splitRow(line) {
  let t = line.trim();
  if (t.startsWith('|')) t = t.slice(1);
  if (t.endsWith('|') && !t.endsWith('\\|')) t = t.slice(0, -1);
  const cells = [];
  let cur = '', inCode = 0;
  for (let k = 0; k < t.length; k++) {
    const c = t[k];
    if (c === '\\' && t[k + 1] === '|') { cur += '|'; k++; continue; }
    if (c === '`') inCode = inCode ? 0 : 1;
    if (c === '|' && !inCode) { cells.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  cells.push(cur.trim());
  return cells;
}

function renderTablePreview(lines) {
  const head = splitRow(lines[0]);
  const rows = lines.slice(2).filter(l => l.trim()).map(splitRow);
  const cell = (tag, c) => `<${tag}>${renderInline(c, true)}</${tag}>`;
  return `<table><thead><tr>${head.map(c => cell('th', c)).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => cell('td', c)).join('')}</tr>`).join('')}</tbody></table>`;
}

/** Renders markdown to block HTML (see the contract at the top of this file). */
export function renderBlocks(md, { preview = false, top = true } = {}) {
  const { lead, blocks } = splitBlocks(md, { top });
  return blocks.map((b, k) => {
    let extra = '';
    if (!preview && top) {
      if (k === 0 && lead) extra += ` data-lead="${escAttr(lead)}"`;
      if (k === blocks.length - 1) extra += ' data-eof="1"';
    }
    return renderBlockHtml(b, { preview, extra });
  }).join('\n');
}

export function renderMarkdown(md) {
  return renderBlocks(md, { preview: false, top: true });
}

/** Returns the outerHTML of a protected card for `src`, kind auto-detected. */
export function renderCard(src, gap = '\n\n') {
  const { blocks } = splitBlocks(src);
  const b = blocks.length === 1 ? blocks[0] : { kind: 'other' };
  let kind = CARD_KIND[b.kind] || 'other';
  if (b.kind === 'blockquote') kind = 'other';
  return renderCardHtml(String(src), gap, kind, { preview: false }, b.kind);
}

/* ── serialisation (HTML -> markdown) ─────────────────────────────────── */

const BLOCK_TAGS = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre', 'table', 'hr', 'iframe', 'video', 'figure', 'section', 'article', 'header', 'footer', 'main', 'details', 'summary', 'dl', 'dt', 'dd', 'address', 'nav', 'aside', 'body', 'html', 'form', 'fieldset', 'center']);
const tagOf = n => (n.nodeType === 1 ? n.tagName.toLowerCase() : '');
const isBlockEl = n => n.nodeType === 1 && BLOCK_TAGS.has(tagOf(n));
const isCard = n => n.nodeType === 1 && n.classList && n.classList.contains('md-card');
const hasMd = n => n.nodeType === 1 && n.hasAttribute('data-md');

const CANON_ATTRS = ['href', 'src', 'alt', 'title', 'start'];

function canonNodes(nodes) {
  let out = '';
  for (const n of nodes) {
    if (n.nodeType === 3) out += n.nodeValue;
    else if (n.nodeType === 1) {
      const tag = tagOf(n);
      if (n.classList.contains('md-inline') || n.classList.contains('md-card')) {
        out += `<${tag} md="${n.getAttribute('data-md') || ''}"></${tag}>`;
        continue;
      }
      const at = CANON_ATTRS.filter(a => n.hasAttribute(a)).map(a => ` ${a}="${n.getAttribute(a)}"`).join('');
      out += `<${tag}${at}>${canonNodes(n.childNodes)}</${tag}>`;
    }
  }
  return out;
}

function canon(el) {
  return canonNodes([el])
    .replace(/[\s\u00a0]+/g, ' ')
    .replace(/(<br>(<\/br>)?\s*)+(?=(<\/[a-z0-9]+>)+$)/, '')
    .replace(/ ?(<\/?(?:p|li|ul|ol|blockquote|h[1-6]|div)\b[^>]*>) ?/g, '$1');
}

let parseBox = null;
function parseHtml(html) {
  const doc = typeof document !== 'undefined' ? document : null;
  if (!doc) throw new Error('htmlToMd needs a DOM');
  if (!parseBox) parseBox = doc.createElement('div');
  const d = doc.createElement('div');
  d.innerHTML = html;
  return d;
}

const expectedCache = new Map();
function expectedCanon(key, makeHtml) {
  if (expectedCache.has(key)) return expectedCache.get(key);
  const d = parseHtml(makeHtml());
  const els = Array.from(d.children);
  const v = els.length === 1 ? canon(els[0]) : null;
  if (expectedCache.size > 5000) expectedCache.clear();
  expectedCache.set(key, v);
  return v;
}

/** True when a block element still renders exactly like its original source. */
function unchangedBlock(el) {
  const src = decodeSrc(el.getAttribute('data-md'));
  if (!src) return false;
  const exp = expectedCanon('B' + src, () => renderBlocks(src, { top: false }));
  return exp != null && exp === canon(el);
}

function unchangedLi(li, loose) {
  const src = decodeSrc(li.getAttribute('data-md'));
  const exp = expectedCanon(`L${loose ? 1 : 0}` + src, () => `<li>${renderLiContent(src, loose, false)}</li>`);
  return exp != null && exp === canon(li);
}

/* inline serialiser */

function nextCharAfter(node) {
  let n = node;
  while (n) {
    if (n.nextSibling) {
      n = n.nextSibling;
      const t = n.textContent;
      if (t) return t[0];
      continue;
    }
    n = n.parentNode;
    if (!n || isBlockEl(n)) return '';
  }
  return '';
}

class Out {
  constructor(lineStart = true, prev = '') { this.s = ''; this.ls = lineStart; this.prev0 = prev; this.afterBr = false; }
  get prev() { return this.s ? this.s[this.s.length - 1] : this.prev0; }
  get atLineStart() { return this.s ? this.s.endsWith('\n') : this.ls; }
  add(x) { if (x) { this.s += x; this.afterBr = false; } }
}

const LINE_START_RE = /^(#{1,6}(?=[ \t]|$)|>|[-+*](?=[ \t]|$)|=+[ \t]*$|-+[ \t]*$|:::|\|)/;

function escapeText(t, o, ctx, node) {
  t = t.replace(/\u00a0/g, ' ');
  if (ctx.heading) t = t.replace(/\n/g, ' ');
  let k = 0;
  while (k < t.length) {
    const c = t[k];
    if (c === '\n') {
      if (o.afterBr) { o.afterBr = false; k++; continue; }
      o.s = o.s.replace(/[ \t]+$/, '');
      if (ctx.table) { o.add(' '); k++; continue; }
      o.add('\n');
      k++;
      continue;
    }
    if (o.atLineStart) {
      if (c === ' ' || c === '\t') { k++; continue; }
      const rest = t.slice(k).split('\n')[0];
      const om = rest.match(/^(\d{1,9})([.)])(?=[ \t]|$)/);
      if (om) { o.add(om[1] + '\\' + om[2]); k += om[0].length; continue; }
      if (LINE_START_RE.test(rest)) { o.add('\\' + c); k++; continue; }
    }
    // bare URLs are written raw so `_` and friends are not escaped inside them
    if ((c === 'h' || c === 'w') && (!o.prev || /[\s(]/.test(o.prev))) {
      const m = t.slice(k).match(/^(?:https?:\/\/|www\.)[^\s<>{}`\\]*/);
      if (m && m[0].length > 8) {
        let u = m[0];
        while (/[?!.,:*_~'"]$/.test(u)) u = u.slice(0, -1);
        o.add(u);
        k += u.length;
        continue;
      }
    }
    if (c === '*' || c === '_' || c === '~') {
      let e = k;
      while (t[e] === c) e++;
      const len = e - k;
      const before = o.prev || '';
      const after = e < t.length ? t[e] : nextCharAfter(node);
      const left = !isWs(after) && (!isPunct(after) || isWs(before) || isPunct(before));
      const right = !isWs(before) && (!isPunct(before) || isWs(after) || isPunct(after));
      // escaping every run that could CLOSE emphasis is enough to stop any pair from forming
      let risky = c === '_' ? right && (!left || isPunct(after)) : right;
      if (c === '*') risky = left || right;
      if (e === t.length && node && node.nextSibling && node.nextSibling.nodeType === 1) risky = true;
      if (k === 0 && /[*_~]/.test(before)) risky = true;
      o.add(risky ? ('\\' + c).repeat(len) : c.repeat(len));
      k = e;
      continue;
    }
    const nx = k + 1 < t.length ? t[k + 1] : nextCharAfter(node);
    switch (c) {
      case '\\': o.add(!nx || ASCII_PUNCT.test(nx) || nx === '\n' ? '\\\\' : '\\'); break;
      case '`': case '<': case '{': case '}': case '$':
        o.add('\\' + c); break;
      case '[':
        o.add(ctx.link ? '\\[' : '['); break;
      case ']':
        o.add(ctx.link || nx === '(' || nx === '[' || (nx === ':' && !ctx.heading && (o.ls || o.s.includes('\n')) && /^[ \t]*!?\[[^\]]*$/.test(o.s.slice(o.s.lastIndexOf('\n') + 1))) ? '\\]' : ']'); break;
      case '|':
        o.add(ctx.table ? '\\|' : '|'); break;
      case '&':
        o.add(/^&(#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);/i.test(t.slice(k)) ? '&amp;' : '&'); break;
      case '#':
        o.add(ctx.heading && /^#*[ \t]*$/.test(t.slice(k + 1)) && /\s/.test(o.prev || ' ') ? '\\#' : '#'); break;
      default: o.add(c);
    }
    k++;
  }
}

function codeSpan(text) {
  const t = text.replace(/\n/g, ' ');
  if (!t) return '';
  const runs = t.match(/`+/g) || [];
  const len = runs.reduce((m, r) => Math.max(m, r.length), 0) + 1;
  const fence = '`'.repeat(len === 1 ? 1 : len);
  const pad = t[0] === '`' || t[t.length - 1] === '`' || (t[0] === ' ' && t[t.length - 1] === ' ' && t.trim()) ? ' ' : '';
  return fence + pad + t + pad + fence;
}

function linkDest(href) {
  if (/[\s<>]/.test(href)) return '<' + href.replace(/</g, '%3C').replace(/>/g, '%3E') + '>';
  let depth = 0, ok = true;
  for (const ch of href) {
    if (ch === '(') depth++;
    else if (ch === ')') { depth--; if (depth < 0) ok = false; }
  }
  if (depth !== 0) ok = false;
  return ok ? href : href.replace(/[()]/g, m => '\\' + m);
}

const titlePart = t => (t ? ` "${t.replace(/["\\]/g, m => '\\' + m)}"` : '');

function wrapMarked(inner, mark, o) {
  const m = inner.match(/^(\s*)([\s\S]*?)(\s*)$/);
  if (!m[2]) { o.add(inner.replace(/\n/g, ' ')); return; }
  o.add(m[1] + mark + m[2] + mark + m[3]);
}

function serInlineChildren(el, o, ctx) {
  for (const n of Array.from(el.childNodes)) serInlineNode(n, o, ctx);
}

function subOut(o) { return new Out(false, o.prev || ' '); }

function serInlineNode(n, o, ctx) {
  if (n.nodeType === 3) { escapeText(n.nodeValue, o, ctx, n); return; }
  if (n.nodeType !== 1) return;
  const tag = tagOf(n);
  if (n.classList.contains('md-inline') && n.hasAttribute('data-md')) { o.add(decodeSrc(n.getAttribute('data-md'))); return; }
  switch (tag) {
    case 'strong': case 'b': {
      if (ctx.strong) { serInlineChildren(n, o, ctx); return; }
      const sub = subOut(o);
      serInlineChildren(n, sub, { ...ctx, strong: true });
      wrapMarked(sub.s, '**', o);
      return;
    }
    case 'em': case 'i': {
      if (ctx.em) { serInlineChildren(n, o, ctx); return; }
      const sub = subOut(o);
      serInlineChildren(n, sub, { ...ctx, em: true });
      wrapMarked(sub.s, '*', o);
      return;
    }
    case 's': case 'del': case 'strike': {
      if (ctx.del) { serInlineChildren(n, o, ctx); return; }
      const sub = subOut(o);
      serInlineChildren(n, sub, { ...ctx, del: true });
      wrapMarked(sub.s, '~~', o);
      return;
    }
    case 'code': case 'kbd': case 'samp': case 'tt': {
      if (ctx.code) { o.add(n.textContent); return; }
      o.add(codeSpan(n.textContent));
      return;
    }
    case 'a': {
      const href = n.getAttribute('href');
      if (!href || !href.trim() || unsafeUrl(href)) { serInlineChildren(n, o, ctx); return; }
      const text = n.textContent;
      if ((n.hasAttribute('data-bare') || n.hasAttribute('data-auto')) && (text === href || 'http://' + text === href || 'mailto:' + text === href)) {
        o.add(n.hasAttribute('data-auto') ? `<${text}>` : text);
        return;
      }
      if (ctx.link) { serInlineChildren(n, o, ctx); return; }
      const sub = new Out(false, '[');
      serInlineChildren(n, sub, { ...ctx, link: true });
      const label = sub.s.replace(/\n/g, ' ').trim();
      if (!label) return;
      o.add(`[${label}](${linkDest(href)}${titlePart(n.getAttribute('title'))})`);
      return;
    }
    case 'img': {
      const src = n.getAttribute('src') || '';
      if (!src) return;
      const alt = (n.getAttribute('alt') || '').replace(/[[\]\\]/g, m => '\\' + m).replace(/\n/g, ' ');
      o.add(`![${alt}](${linkDest(src)}${titlePart(n.getAttribute('title'))})`);
      return;
    }
    case 'br': {
      if (ctx.heading || ctx.table) { o.add(' '); return; }
      if (!hasContentAfter(n)) return;
      o.s = o.s.replace(/[ \t]+$/, '');
      const marker = n.hasAttribute('data-md') ? decodeSrc(n.getAttribute('data-md')) : '  ';
      o.add((marker === '\\' || /^ {2,}$/.test(marker) ? marker : '  ') + '\n');
      o.afterBr = true;
      return;
    }
    case 'script': case 'style': case 'template': case 'head': case 'meta': case 'link': return;
    default:
      if (isBlockEl(n)) {
        // block inside inline context: put it on its own line
        if (o.s && !o.atLineStart) o.add('\n');
        serInlineChildren(n, o, ctx);
        if (o.s && !o.atLineStart) o.add('\n');
        return;
      }
      serInlineChildren(n, o, ctx); // span, font, u, sup, sub, mark, ...: unwrapped
  }
}

function hasContentAfter(n) {
  let x = n;
  while (x) {
    let s = x.nextSibling;
    while (s) {
      if (s.nodeType === 1 && (tagOf(s) === 'br' || s.textContent.replace(/[\s\u00a0]/g, '') || tagOf(s) === 'img')) {
        if (tagOf(s) !== 'br') return true;
        if (hasContentAfter(s)) return true;
        return false;
      }
      if (s.nodeType === 3 && s.nodeValue.replace(/[\s\u00a0]/g, '')) return true;
      s = s.nextSibling;
    }
    x = x.parentNode;
    if (!x || isBlockEl(x)) return false;
  }
  return false;
}

function serInlineList(nodes, ctx = {}) {
  const o = new Out(true);
  for (const n of nodes) serInlineNode(n, o, ctx);
  return o.s.replace(/^[ \t\n]+/, '').replace(/\s+$/, '');
}

/* block serialiser */

function nodeKind(n) {
  if (!n || n.nodeType !== 1) return 'inline';
  if (isCard(n)) return 'card:' + (n.getAttribute('data-kind') || 'other');
  const t = tagOf(n);
  if (/^h[1-6]$/.test(t)) return 'heading';
  if (t === 'ol') return n.getAttribute('start') && n.getAttribute('start') !== '1' ? 'olN' : 'ol';
  if (t === 'ul') return 'ul';
  if (t === 'blockquote') return 'blockquote';
  if (t === 'p' || t === 'div') return 'p';
  return 'other';
}

const TEXTISH = ['p', 'inline', 'ul', 'ol', 'olN', 'blockquote'];
/** Two text-like blocks separated only by a newline would merge (lazy continuation): needs a blank line. */
function needsBlankBetween(a, b) {
  if (!TEXTISH.includes(a) || !TEXTISH.includes(b)) return false;
  if ((a === 'p' || a === 'inline') && (b === 'ul' || b === 'ol' || b === 'blockquote')) return false;
  return true;
}

/** Groups child nodes into block items: element blocks and runs of inline nodes. */
function groupItems(parent) {
  const items = [];
  let run = [];
  const flushRun = () => {
    if (run.length && run.some(x => x.nodeType === 1 || x.nodeValue.replace(/[\s\u00a0]/g, ''))) items.push({ inline: run });
    run = [];
  };
  for (const n of Array.from(parent.childNodes)) {
    if (n.nodeType === 1 && (isBlockEl(n) || isCard(n))) { flushRun(); items.push({ el: n }); }
    else if (n.nodeType === 3 || n.nodeType === 1) {
      if (n.nodeType === 1 && tagOf(n) === 'br' && !run.length) continue;
      run.push(n);
    }
  }
  flushRun();
  return items;
}

/**
 * Serialises a sequence of block items. `defGap` is used between blocks without data-gap.
 * Returns { md, lastGap, lastEof }.
 */
function serBlocks(parent, { top = false, defGap = '\n\n', listLoose = null } = {}) {
  const items = groupItems(parent);
  const parts = [];
  for (const it of items) {
    let md, verbatim = false, gap = null, eof = false;
    if (it.inline) {
      md = serInlineList(it.inline);
    } else {
      const el = it.el;
      gap = el.getAttribute('data-gap');
      eof = el.hasAttribute('data-eof');
      if (isCard(el)) {
        if (!el.hasAttribute('data-md')) continue;
        md = decodeSrc(el.getAttribute('data-md'));
        verbatim = true;
      } else if (hasMd(el) && tagOf(el) !== 'div' && unchangedBlock(el)) {
        md = decodeSrc(el.getAttribute('data-md'));
        verbatim = true;
      } else {
        md = serElement(el, listLoose);
      }
    }
    if (md == null || (!verbatim && !md.trim())) continue;
    parts.push({ md, verbatim, gap, eof, kind: nodeKind(it.el || null), lead: it.el && it.el.getAttribute('data-lead') });
  }
  let out = '';
  parts.forEach((p, k) => {
    out += p.md;
    if (k < parts.length - 1) {
      let g = p.gap ?? defGap;
      if (!/^\s*$/.test(g)) g = defGap;
      if (!/\n[ \t]*\n/.test(g) && (!p.verbatim || !parts[k + 1].verbatim) && needsBlankBetween(p.kind, parts[k + 1].kind)) g = '\n\n';
      if (!g.includes('\n')) g = '\n' + g;
      out += g;
    }
  });
  const last = parts[parts.length - 1];
  let lead = '';
  if (top) {
    const withLead = parts.find(p => p.lead);
    if (withLead && /^\s*$/.test(withLead.lead)) lead = withLead.lead;
  }
  return { md: lead + out, last };
}

function serElement(el, listLoose) {
  const tag = tagOf(el);
  switch (tag) {
    case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6': {
      const o = new Out(false, ' ');
      serInlineChildren(el, o, { heading: true });
      const text = o.s.replace(/\s+/g, ' ').trim();
      if (!text) return '';
      const id = el.getAttribute('data-heading-id');
      return '#'.repeat(+tag[1]) + ' ' + text + (id ? ` {#${id}}` : '');
    }
    case 'p':
      return serInlineList(Array.from(el.childNodes));
    case 'div': case 'section': case 'article': case 'header': case 'footer': case 'main': case 'figure': case 'details': case 'aside': case 'nav': case 'body': case 'html': case 'center': case 'form': case 'fieldset': case 'address':
      if (Array.from(el.childNodes).some(n => isBlockEl(n) || isCard(n))) return serBlocks(el).md;
      return serInlineList(Array.from(el.childNodes));
    case 'summary': case 'dt': case 'dd':
      return serInlineList(Array.from(el.childNodes));
    case 'ul': case 'ol':
      return serList(el);
    case 'li':
      return serList(wrapLi(el));
    case 'blockquote': {
      const inner = serBlocks(el).md;
      if (!inner.trim()) return '';
      return inner.split('\n').map(l => (l.trim() ? '> ' + l : '>')).join('\n');
    }
    case 'pre': {
      const code = el.querySelector('code');
      const text = (code || el).textContent.replace(/\n$/, '');
      const cls = (code && code.getAttribute('class')) || el.getAttribute('class') || '';
      const lang = (cls.match(/language-([\w+#.-]+)/) || [])[1] || '';
      const runs = text.match(/^ {0,3}`{3,}/gm) || [];
      const len = Math.max(3, ...runs.map(r => r.trim().length + 1));
      const f = '`'.repeat(len);
      return `${f}${lang}\n${text}\n${f}`;
    }
    case 'hr': return '---';
    case 'table': return serTable(el);
    case 'iframe': {
      const src = el.getAttribute('src') || '';
      if (!src) return '';
      const w = el.getAttribute('width') || '560';
      const h = el.getAttribute('height') || '315';
      return `<iframe width="${escAttr(w)}" height="${escAttr(h)}" src="${escAttr(src)}" frameBorder="0" allowFullScreen style={{maxWidth: '100%'}}></iframe>`;
    }
    case 'video': {
      const src = el.getAttribute('src') || (el.querySelector('source') && el.querySelector('source').getAttribute('src')) || '';
      if (!src) return '';
      return `<video src="${escAttr(src)}" controls style={{maxWidth: '100%', height: 'auto'}}></video>`;
    }
    default:
      return serInlineList(Array.from(el.childNodes));
  }
}

function wrapLi(li) {
  const ul = li.ownerDocument.createElement('ul');
  ul.appendChild(li.cloneNode(true));
  return ul;
}

function serList(el) {
  const ordered = tagOf(el) === 'ol';
  const marker = el.getAttribute('data-marker') || (ordered ? '.' : '-');
  const start = parseInt(el.getAttribute('start') || '1', 10) || 1;
  const same = el.hasAttribute('data-same');
  const loose = el.hasAttribute('data-loose');
  const lis = Array.from(el.children).filter(c => tagOf(c) === 'li' || tagOf(c) === 'ul' || tagOf(c) === 'ol');
  const out = [];
  let prevMi = 0, prevSp = 1, idx = 0;
  for (const li of lis) {
    if (tagOf(li) !== 'li') {
      // a list directly inside a list (pasted HTML): attach to the previous item
      const nested = serList(li);
      if (out.length && nested) {
        const prev = out[out.length - 1];
        prev.content += (prev.content ? '\n' : '') + nested;
      }
      continue;
    }
    let content;
    if (li.hasAttribute('data-md') && unchangedLi(li, loose)) content = decodeSrc(li.getAttribute('data-md'));
    else content = serLiContent(li, loose);
    if (!content.trim()) continue;
    const mi = Math.max(0, li.hasAttribute('data-mi') ? +li.getAttribute('data-mi') || 0 : prevMi);
    const sp = Math.min(4, Math.max(1, li.hasAttribute('data-sp') ? +li.getAttribute('data-sp') || 1 : prevSp));
    prevMi = mi; prevSp = sp;
    const m = ordered ? `${same ? start : start + idx}${marker}` : marker;
    idx++;
    out.push({ prefix: ' '.repeat(mi) + m + ' '.repeat(sp), content, gap: li.getAttribute('data-gap') });
  }
  return out.map((it, k) => {
    const pad = ' '.repeat(it.prefix.length);
    const lines = it.content.split('\n');
    let s = it.prefix + lines[0] + lines.slice(1).map(l => '\n' + (l.trim() ? pad + l : '')).join('');
    if (k < out.length - 1) {
      const g = it.gap && /^\n\s*$/.test(it.gap) ? it.gap : (loose ? '\n\n' : '\n');
      s += g.replace(/[ \t]/g, '');
    }
    return s;
  }).join('');
}

function serLiContent(li, loose) {
  return serBlocks(li, { defGap: loose ? '\n\n' : '\n', listLoose: loose }).md;
}

function serTable(table) {
  const rows = Array.from(table.querySelectorAll('tr'));
  if (!rows.length) return '';
  const cells = rows.map(r => Array.from(r.children).filter(c => /^t[hd]$/.test(tagOf(c))).map(c => {
    const o = new Out(false, ' ');
    serInlineChildren(c, o, { table: true });
    return o.s.replace(/\s+/g, ' ').trim();
  }));
  const w = Math.max(...cells.map(r => r.length));
  const line = r => '| ' + Array.from({ length: w }, (_, k) => r[k] || '').join(' | ') + ' |';
  return [line(cells[0]), '| ' + Array.from({ length: w }, () => '---').join(' | ') + ' |', ...cells.slice(1).map(line)].join('\n');
}

/**
 * Serialises editor HTML back to the EXACT page body, including the original trailing newline(s)
 * (a page that ended without a newline still ends without one). Use with joinPage().
 */
export function serializeBody(html) {
  const root = typeof html === 'string' ? parseHtml(html) : html;
  const { md, last } = serBlocks(root, { top: true });
  if (!last) return md.replace(/\s+$/, '') ? md.replace(/\s+$/, '') + '\n' : '';
  if (last.eof && last.gap != null && /^\s*$/.test(last.gap)) {
    return (last.verbatim ? md : md.replace(/\s+$/, '')) + last.gap;
  }
  return md.replace(/\s+$/, '') + '\n';
}

/**
 * Serialises editor HTML back to markdown for the legacy caller formula
 * `frontmatter + htmlToMd(html) + '\n'`: the body with one trailing newline removed.
 */
export function serializeHtml(html) {
  const root = typeof html === 'string' ? parseHtml(html) : html;
  const { md, last } = serBlocks(root, { top: true });
  if (!last) return md.replace(/\s+$/, '');
  let end = '';
  if (last.eof && last.gap != null && /^\s*$/.test(last.gap)) end = last.gap.replace(/\n$/, '');
  return (last.verbatim ? md : md.replace(/\s+$/, '')) + end;
}
