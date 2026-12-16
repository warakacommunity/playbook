/**
 * Line and word diff, plus a line-based three-way merge (diff3).
 *
 * No dependencies; safe to import during the Docusaurus SSR build (never touches window/document).
 *
 * Exports
 *   diffLines(a, b)          -> ops: [{ type: 'same'|'add'|'del', aLine, bLine, text, words?, pair?, noNewline? }]
 *                               aLine/bLine are 1-based (aLine null for adds, bLine null for dels).
 *                               Changed lines that look alike are paired: both carry the same `words`
 *                               array ([{ type, text }], word/space/punctuation tokens) and `pair` = index
 *                               of the partner op in the returned array.
 *                               `noNewline: true` marks a last line that has no newline at end of file; a
 *                               change in the trailing newline shows up as a del/add of that last line.
 *                               CRLF and lone CR are treated as LF.
 *   hunks(ops, context = 3)  -> [{ kind: 'hunk', aStart, aCount, bStart, bCount, header, ops }
 *                                | { kind: 'skip', count, ops }] in order; skip = collapsed unchanged run.
 *   stats(ops)               -> { added, removed }
 *   diffWords(a, b)          -> [{ type, text }] token-level diff of two single lines.
 *   merge3(base, ours, theirs) -> { merged, conflicts, conflictRegions:
 *                                   [{ oursStart, oursEnd, oursText, theirsText }] }
 *                               Overlapping or touching (adjacent) different edits from the two sides are
 *                               conflicts, as in git; `merged` keeps OURS there.
 *                               oursStart/oursEnd are 1-based inclusive line numbers in `merged`
 *                               (oursEnd = oursStart - 1 when our side deleted the region).
 *   diffSequences(a, b)      -> low-level Myers diff of two arrays of strings.
 */

/* ── Myers O(ND), linear space (middle snake, divide and conquer) ─────────────────────── */

/**
 * Mark changed elements of two integer sequences.
 * Returns { delA: Uint8Array(n), addB: Uint8Array(m) } where 1 = not part of the LCS.
 */
function compareIds(A, B) {
  const n = A.length;
  const m = B.length;
  const delA = new Uint8Array(n);
  const addB = new Uint8Array(m);

  // Elements that do not occur on the other side at all can never match: mark them up front and
  // run Myers only on the rest. Keeps very different inputs fast without losing minimality.
  let maxId = 0;
  for (let i = 0; i < n; i++) if (A[i] > maxId) maxId = A[i];
  for (let j = 0; j < m; j++) if (B[j] > maxId) maxId = B[j];
  const inA = new Uint8Array(maxId + 1);
  const inB = new Uint8Array(maxId + 1);
  for (let i = 0; i < n; i++) inA[A[i]] = 1;
  for (let j = 0; j < m; j++) inB[B[j]] = 1;
  const mapA = [];
  const mapB = [];
  for (let i = 0; i < n; i++) {
    if (inB[A[i]]) mapA.push(i);
    else delA[i] = 1;
  }
  for (let j = 0; j < m; j++) {
    if (inA[B[j]]) mapB.push(j);
    else addB[j] = 1;
  }
  const a = new Int32Array(mapA.length);
  const b = new Int32Array(mapB.length);
  for (let i = 0; i < mapA.length; i++) a[i] = A[mapA[i]];
  for (let j = 0; j < mapB.length; j++) b[j] = B[mapB[j]];

  const size = 2 * (a.length + b.length) + 6;
  const vf = new Int32Array(size);
  const vb = new Int32Array(size);

  const da = new Uint8Array(a.length);
  const db = new Uint8Array(b.length);

  // Explicit stack instead of recursion: deep inputs cannot overflow the call stack.
  const stack = [[0, a.length, 0, b.length]];
  while (stack.length) {
    let [aLo, aHi, bLo, bHi] = stack.pop();
    while (aLo < aHi && bLo < bHi && a[aLo] === b[bLo]) { aLo++; bLo++; }
    while (aLo < aHi && bLo < bHi && a[aHi - 1] === b[bHi - 1]) { aHi--; bHi--; }
    if (aLo === aHi) { for (let j = bLo; j < bHi; j++) db[j] = 1; continue; }
    if (bLo === bHi) { for (let i = aLo; i < aHi; i++) da[i] = 1; continue; }

    const snake = middleSnake(a, aLo, aHi, b, bLo, bHi, vf, vb);
    const [x, y, u, v] = snake;
    const N = aHi - aLo;
    const M = bHi - bLo;
    if (u === x && ((x === 0 && y === 0) || (x === N && y === M))) {
      // Degenerate split (cannot happen after trimming); fall back to "all changed".
      for (let i = aLo; i < aHi; i++) da[i] = 1;
      for (let j = bLo; j < bHi; j++) db[j] = 1;
      continue;
    }
    stack.push([aLo + u, aHi, bLo + v, bHi]);
    stack.push([aLo, aLo + x, bLo, bLo + y]);
  }

  for (let i = 0; i < da.length; i++) if (da[i]) delA[mapA[i]] = 1;
  for (let j = 0; j < db.length; j++) if (db[j]) addB[mapB[j]] = 1;
  return { delA, addB };
}

/**
 * Find the middle snake of a[aLo..aHi) vs b[bLo..bHi). Returns [x, y, u, v] in local coordinates:
 * the snake runs diagonally from (x, y) to (u, v).
 */
function middleSnake(a, aLo, aHi, b, bLo, bHi, vf, vb) {
  const N = aHi - aLo;
  const M = bHi - bLo;
  const delta = N - M;
  const odd = (delta & 1) !== 0;
  const max = Math.ceil((N + M) / 2);
  const off = max + 1; // forward index offset: vf[k + off]
  const offB = max + 1 - delta; // reverse index offset: vb[k + offB], k in [delta - max, delta + max]

  vf[1 + off] = 0;
  vb[delta - 1 + offB] = N + 1; // unused guard
  vb[delta + 1 + offB] = N + 1;

  for (let d = 0; d <= max; d++) {
    // Forward
    for (let k = -d; k <= d; k += 2) {
      let x;
      if (k === -d || (k !== d && vf[k - 1 + off] < vf[k + 1 + off])) x = vf[k + 1 + off];
      else x = vf[k - 1 + off] + 1;
      let y = x - k;
      const x0 = x;
      const y0 = y;
      while (x < N && y < M && a[aLo + x] === b[bLo + y]) { x++; y++; }
      vf[k + off] = x;
      if (odd && k >= delta - (d - 1) && k <= delta + (d - 1)) {
        if (x >= vb[k + offB]) return [x0, y0, x, y];
      }
    }
    // Reverse
    for (let c = -d; c <= d; c += 2) {
      const k = delta + c;
      let x;
      if (c === -d || (c !== d && vb[k + 1 + offB] <= vb[k - 1 + offB])) x = vb[k + 1 + offB] - 1;
      else x = vb[k - 1 + offB];
      let y = x - k;
      const x0 = x;
      const y0 = y;
      while (x > 0 && y > 0 && a[aLo + x - 1] === b[bLo + y - 1]) { x--; y--; }
      vb[k + offB] = x;
      if (!odd && k >= -d && k <= d) {
        if (x <= vf[k + off]) return [x, y, x0, y0];
      }
    }
  }
  // Unreachable for valid input.
  return [0, 0, 0, 0];
}

/**
 * Myers diff of two arrays of strings.
 * Returns [{ type: 'same'|'del'|'add', ai, bi }] (0-based indices; ai null for add, bi null for del),
 * with all deletions of a change block before its additions.
 */
export function diffSequences(a, b) {
  const ids = new Map();
  const toId = s => {
    let id = ids.get(s);
    if (id === undefined) { id = ids.size; ids.set(s, id); }
    return id;
  };
  const A = new Int32Array(a.length);
  const B = new Int32Array(b.length);
  for (let i = 0; i < a.length; i++) A[i] = toId(a[i]);
  for (let j = 0; j < b.length; j++) B[j] = toId(b[j]);
  const { delA, addB } = compareIds(A, B);

  const out = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && !delA[i] && !addB[j]) {
      out.push({ type: 'same', ai: i, bi: j });
      i++; j++;
      continue;
    }
    while (i < a.length && delA[i]) { out.push({ type: 'del', ai: i, bi: null }); i++; }
    while (j < b.length && addB[j]) { out.push({ type: 'add', ai: null, bi: j }); j++; }
  }
  slideDown(out, a, b);
  return out;
}

/**
 * A pure insertion or deletion whose first line equals the line after it can be placed in several
 * equally short ways ("", ":::" deleted vs ":::", ""). Like git, move it as far down as possible, so
 * diffs read naturally and merge3 sees the edit touching the text that follows it.
 */
function slideDown(out, a, b) {
  for (let s = 0; s < out.length;) {
    if (out[s].type === 'same') { s++; continue; }
    let e = s;
    while (e < out.length && out[e].type !== 'same') e++;
    const type = out[s].type;
    let pure = true;
    for (let t = s; t < e; t++) if (out[t].type !== type) { pure = false; break; }
    if (pure) {
      const seq = type === 'del' ? a : b;
      const key = type === 'del' ? 'ai' : 'bi';
      while (e < out.length && out[e].type === 'same' && seq[out[s][key]] === seq[out[e][key]]) {
        const same = out[e];
        out[s] = type === 'del'
          ? { type: 'same', ai: out[s].ai, bi: same.bi }
          : { type: 'same', ai: same.ai, bi: out[s].bi };
        out[e] = type === 'del' ? { type: 'del', ai: same.ai, bi: null } : { type: 'add', ai: null, bi: same.bi };
        s++;
        e++;
      }
    }
    s = e;
  }
}

/* ── Lines ───────────────────────────────────────────────────────────────────────────── */

function normaliseEol(text) {
  return String(text ?? '').replace(/\r\n?/g, '\n');
}

/** Split into lines; `eol` tells whether the text ended with a newline. */
export function splitLines(text) {
  const t = normaliseEol(text);
  if (t === '') return { lines: [], eol: true };
  const lines = t.split('\n');
  const eol = lines[lines.length - 1] === '';
  if (eol) lines.pop();
  return { lines, eol };
}

const NOEOL = '\u0000\\ No newline at end of file';

/* ── Words ───────────────────────────────────────────────────────────────────────────── */

const TOKEN_RE = /\s+|[\p{L}\p{N}\p{M}_]+|[^\s\p{L}\p{N}\p{M}_]/gu;

export function tokenize(line) {
  return String(line).match(TOKEN_RE) || [];
}

/** Lines longer than this (in characters) are not word-diffed: the whole line is highlighted. */
export const WORD_DIFF_MAX_CHARS = 4000;

function mergeSegments(segs) {
  const out = [];
  for (const s of segs) {
    if (!s.text) continue;
    const last = out[out.length - 1];
    if (last && last.type === s.type) last.text += s.text;
    else out.push({ type: s.type, text: s.text });
  }
  return out;
}

/** Token-level diff of two lines: [{ type: 'same'|'add'|'del', text }]. */
export function diffWords(a, b) {
  a = String(a ?? '');
  b = String(b ?? '');
  if (a === b) return a ? [{ type: 'same', text: a }] : [];
  if (a.length > WORD_DIFF_MAX_CHARS || b.length > WORD_DIFF_MAX_CHARS) {
    return mergeSegments([{ type: 'del', text: a }, { type: 'add', text: b }]);
  }
  const ta = tokenize(a);
  const tb = tokenize(b);
  const ops = diffSequences(ta, tb);
  // Groups: 'same' text, or a change { del, add }. Within a change, deletions read before additions.
  const groups = [];
  for (const op of ops) {
    const last = groups[groups.length - 1];
    if (op.type === 'same') {
      if (last && last.same !== undefined) last.same += ta[op.ai];
      else groups.push({ same: ta[op.ai] });
    } else {
      const g = last && last.same === undefined ? last : (groups.push({ del: '', add: '' }), groups[groups.length - 1]);
      if (op.type === 'del') g.del += ta[op.ai];
      else g.add += tb[op.bi];
    }
  }
  // Fold a lone whitespace gap between two changes into one change, so highlights are not choppy.
  const folded = [];
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    const prev = folded[folded.length - 1];
    const next = groups[i + 1];
    if (g.same !== undefined && /^\s+$/.test(g.same) && prev && prev.same === undefined && next && next.same === undefined) {
      prev.del += g.same + next.del;
      prev.add += g.same + next.add;
      i++;
      continue;
    }
    folded.push({ ...g });
  }
  const segs = [];
  for (const g of folded) {
    if (g.same !== undefined) segs.push({ type: 'same', text: g.same });
    else segs.push({ type: 'del', text: g.del }, { type: 'add', text: g.add });
  }
  return mergeSegments(segs);
}

/** Share of characters left unchanged by a word diff (0..1). */
function similarity(words, a, b) {
  const la = a.replace(/\s+/g, '').length;
  const lb = b.replace(/\s+/g, '').length;
  if (la + lb === 0) return 1;
  let same = 0;
  for (const w of words) if (w.type === 'same') same += w.text.replace(/\s+/g, '').length;
  return (2 * same) / (la + lb);
}

const PAIR_THRESHOLD = 0.4;
const PAIR_LOOKAHEAD = 8;

/* ── diffLines ───────────────────────────────────────────────────────────────────────── */

export function diffLines(a, b) {
  const A = splitLines(a);
  const B = splitLines(b);
  const keyA = A.lines.slice();
  const keyB = B.lines.slice();
  if (!A.eol && keyA.length) keyA[keyA.length - 1] += NOEOL;
  if (!B.eol && keyB.length) keyB[keyB.length - 1] += NOEOL;

  const raw = diffSequences(keyA, keyB);
  const ops = raw.map(r => {
    if (r.type === 'same') {
      const op = { type: 'same', aLine: r.ai + 1, bLine: r.bi + 1, text: A.lines[r.ai] };
      if (!B.eol && r.bi === B.lines.length - 1) op.noNewline = true;
      return op;
    }
    if (r.type === 'del') {
      const op = { type: 'del', aLine: r.ai + 1, bLine: null, text: A.lines[r.ai] };
      if (!A.eol && r.ai === A.lines.length - 1) op.noNewline = true;
      return op;
    }
    const op = { type: 'add', aLine: null, bLine: r.bi + 1, text: B.lines[r.bi] };
    if (!B.eol && r.bi === B.lines.length - 1) op.noNewline = true;
    return op;
  });

  // Pair deletions with similar additions inside each change block (order preserving).
  let i = 0;
  while (i < ops.length) {
    if (ops[i].type === 'same') { i++; continue; }
    const start = i;
    while (i < ops.length && ops[i].type !== 'same') i++;
    const dels = [];
    const adds = [];
    for (let k = start; k < i; k++) (ops[k].type === 'del' ? dels : adds).push(k);
    if (!dels.length || !adds.length) continue;
    let next = 0;
    for (const di of dels) {
      if (next >= adds.length) break;
      const del = ops[di];
      const limit = Math.min(adds.length, next + PAIR_LOOKAHEAD);
      for (let t = next; t < limit; t++) {
        const add = ops[adds[t]];
        const words = diffWords(del.text, add.text);
        if (similarity(words, del.text, add.text) >= PAIR_THRESHOLD) {
          del.words = words;
          add.words = words;
          del.pair = adds[t];
          add.pair = di;
          next = t + 1;
          break;
        }
      }
    }
  }
  return ops;
}

export function stats(ops) {
  let added = 0;
  let removed = 0;
  for (const op of ops || []) {
    if (op.type === 'add') added++;
    else if (op.type === 'del') removed++;
  }
  return { added, removed };
}

/**
 * Group ops into hunks with `context` unchanged lines around each change; longer unchanged
 * runs become { kind: 'skip' } segments (still carrying their ops, so a UI can expand them).
 * A run that would hide fewer than 2 lines is shown instead.
 */
export function hunks(ops, context = 3) {
  const n = ops.length;
  const show = new Uint8Array(n);
  let anyChange = false;
  for (let i = 0; i < n; i++) {
    if (ops[i].type !== 'same') {
      anyChange = true;
      for (let k = Math.max(0, i - context); k <= Math.min(n - 1, i + context); k++) show[k] = 1;
    }
  }
  if (!anyChange) return n ? [{ kind: 'skip', count: n, ops: ops.slice() }] : [];
  // Do not hide single lines.
  for (let i = 0; i < n;) {
    if (show[i]) { i++; continue; }
    let j = i;
    while (j < n && !show[j]) j++;
    if (j - i < 2) for (let k = i; k < j; k++) show[k] = 1;
    i = j;
  }
  const out = [];
  for (let i = 0; i < n;) {
    let j = i;
    const vis = show[i];
    while (j < n && show[j] === vis) j++;
    const slice = ops.slice(i, j);
    if (vis) out.push(makeHunk(slice));
    else out.push({ kind: 'skip', count: slice.length, ops: slice });
    i = j;
  }
  return out;
}

function makeHunk(slice) {
  let aStart = null;
  let bStart = null;
  let aCount = 0;
  let bCount = 0;
  for (const op of slice) {
    if (op.aLine != null) { if (aStart == null) aStart = op.aLine; aCount++; }
    if (op.bLine != null) { if (bStart == null) bStart = op.bLine; bCount++; }
  }
  // For empty sides use the line before the hunk, as unified diff does.
  if (aStart == null) aStart = 0;
  if (bStart == null) bStart = 0;
  return {
    kind: 'hunk',
    aStart,
    aCount,
    bStart,
    bCount,
    header: `@@ -${aStart},${aCount} +${bStart},${bCount} @@`,
    ops: slice,
  };
}

/* ── merge3 ──────────────────────────────────────────────────────────────────────────── */

/** Change chunks of `side` against base: [{ s, e, lines }] meaning base[s..e) -> lines. */
function chunks(baseLines, sideLines) {
  const raw = diffSequences(baseLines, sideLines);
  const out = [];
  let bi = 0;
  let k = 0;
  while (k < raw.length) {
    if (raw[k].type === 'same') { bi = raw[k].ai + 1; k++; continue; }
    const s = bi;
    let e = bi;
    const lines = [];
    while (k < raw.length && raw[k].type !== 'same') {
      if (raw[k].type === 'del') e = raw[k].ai + 1;
      else lines.push(sideLines[raw[k].bi]);
      k++;
    }
    out.push({ s, e, lines });
    bi = e;
  }
  return out;
}

/** The side's text for base region [s, e), given that side's chunks lying inside it. */
function regionText(baseLines, s, e, sideChunks) {
  const out = [];
  let p = s;
  for (const c of sideChunks) {
    for (; p < c.s; p++) out.push(baseLines[p]);
    out.push(...c.lines);
    p = c.e;
  }
  for (; p < e; p++) out.push(baseLines[p]);
  return out;
}

function overlaps(x, y) {
  if (x.s < y.e && y.s < x.e) return true; // ranges intersect
  // Touching edits from the two sides conflict, as in git: their combined result is ambiguous
  // (e.g. one side deletes a closing ":::" while the other rewrites the next line).
  if (x.side !== y.side && (x.e === y.s || y.e === x.s)) return true;
  if (x.s === y.s) return true; // same start (incl. two insertions at one point)
  if (x.s === x.e && x.s > y.s && x.s < y.e) return true; // insertion inside other range
  if (y.s === y.e && y.s > x.s && y.s < x.e) return true;
  return false;
}

/**
 * Line-based three-way merge. The texts are compared as lines split on "\n" (CRLF normalised);
 * the result uses CRLF only if `theirs` did.
 */
export function merge3(base, ours, theirs) {
  const crlf = /\r\n/.test(String(theirs ?? '')) && !/(^|[^\r])\n/.test(String(theirs ?? ''));
  // Keep the final "" element so trailing-newline changes merge like any other line edit.
  const B = normaliseEol(base).split('\n');
  const O = normaliseEol(ours).split('\n');
  const T = normaliseEol(theirs).split('\n');
  const co = chunks(B, O).map(c => ({ ...c, side: 'o' }));
  const ct = chunks(B, T).map(c => ({ ...c, side: 't' }));
  const all = [...co, ...ct].sort((x, y) => x.s - y.s || x.e - y.e);

  // Group transitively overlapping chunks.
  const groups = [];
  for (const c of all) {
    const g = groups[groups.length - 1];
    if (g && g.items.some(it => overlaps(it, c))) {
      g.items.push(c);
      g.s = Math.min(g.s, c.s);
      g.e = Math.max(g.e, c.e);
    } else {
      groups.push({ s: c.s, e: c.e, items: [c] });
    }
  }
  // A chunk added later can widen a group so that it now overlaps the next group: re-merge.
  for (let i = 0; i + 1 < groups.length;) {
    const g = groups[i];
    const h = groups[i + 1];
    if (g.items.some(x => h.items.some(y => overlaps(x, y))) || h.s < g.e) {
      g.items.push(...h.items);
      g.s = Math.min(g.s, h.s);
      g.e = Math.max(g.e, h.e);
      groups.splice(i + 1, 1);
    } else i++;
  }

  const out = [];
  const conflictRegions = [];
  let p = 0;
  for (const g of groups) {
    for (; p < g.s; p++) out.push(B[p]);
    const os = g.items.filter(c => c.side === 'o').sort((x, y) => x.s - y.s);
    const ts = g.items.filter(c => c.side === 't').sort((x, y) => x.s - y.s);
    const oursR = regionText(B, g.s, g.e, os);
    const theirsR = regionText(B, g.s, g.e, ts);
    if (!ts.length) out.push(...oursR);
    else if (!os.length) out.push(...theirsR);
    else if (oursR.length === theirsR.length && oursR.every((l, i) => l === theirsR[i])) out.push(...oursR);
    else {
      const start = out.length + 1;
      out.push(...oursR);
      conflictRegions.push({
        oursStart: start,
        oursEnd: start + oursR.length - 1,
        oursText: oursR.join('\n'),
        theirsText: theirsR.join('\n'),
      });
    }
    p = g.e;
  }
  for (; p < B.length; p++) out.push(B[p]);
  let merged = out.join('\n');
  if (crlf) merged = merged.replace(/\n/g, '\r\n');
  return { merged, conflicts: conflictRegions.length, conflictRegions };
}
