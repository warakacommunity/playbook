/**
 * mdCheck: syntax and quality checker for playbook pages, run in the browser
 * before a contributor's pull request is created (and in vitest).
 *
 *   await checkMarkdown(md, { originalMd, path, knownPaths, referenceIds })
 *     -> { errors: Issue[], warnings: Issue[] }
 *   quickCheck(md, opts)            synchronous subset (no MDX compile), for live hints
 *
 * Issue = { rule, line, message, hint }. `line` is 1-based in the full file
 * (front matter included) or 0 when the problem is not tied to one line.
 * `message` already starts with "Line N: " when a line is known.
 *
 * Only problems that are NEW compared with `originalMd` are reported: every rule
 * produces a key (rule + the offending snippet); a key that appears as often in
 * the original as in the new text is pre-existing and never blocks. When
 * `originalMd` is empty everything is reported.
 *
 * `knownPaths` (Array or Set of repo paths such as "docs/asr/index.md") and
 * `referenceIds` (Array or Set of anchor ids in docs/references.md) are optional;
 * the link rules that need them are skipped when they are not given.
 *
 * Browser-safe: no node: imports. The MDX compiler and its plugins are loaded
 * lazily with dynamic import(), so they land in a separate webpack chunk.
 */

const ADMONITION_TYPES = ['tip', 'note', 'info', 'warning', 'danger', 'caution'];

/* ─────────────────────────── helpers ─────────────────────────── */

const norm = (s) => String(s).replace(/[\s\u00A0\u200B]+/g, ' ').trim();
const toSet = (x) => (x == null ? null : x instanceof Set ? x : new Set(x));
const short = (s, n = 60) => {
  const t = norm(s);
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
};

function issue(rule, severity, line, message, hint, key) {
  return {
    rule,
    severity,
    line,
    message: line ? `Line ${line}: ${message}` : message,
    hint,
    key: rule + '|' + (key == null ? '' : norm(key)),
  };
}

const FENCE_OPEN = /^(\s*)(`{3,}|~{3,})(.*)$/;

/**
 * Splits the file into lines and classifies each one.
 * kind: 'fm' | 'fm-delim' | 'fence' | 'code' | 'math' | 'comment' | 'html' | 'blank' | 'text'
 */
function analyse(md) {
  const src = String(md ?? '').replace(/\r\n?/g, '\n');
  const lines = src.split('\n');
  const kinds = new Array(lines.length).fill('text');
  const fences = []; // { open, close, info, marker }
  const out = { src, lines, kinds, fences, fm: null, fmError: null };

  let i = 0;
  // Front matter
  if (/^---\s*$/.test(lines[0] ?? '')) {
    let end = -1;
    for (let j = 1; j < lines.length; j++) {
      if (/^---\s*$/.test(lines[j])) { end = j; break; }
    }
    if (end > 0) {
      out.fm = { start: 0, end, lines: lines.slice(1, end) };
      kinds[0] = 'fm-delim';
      kinds[end] = 'fm-delim';
      for (let j = 1; j < end; j++) kinds[j] = 'fm';
      i = end + 1;
    } else {
      out.fmError = 'unclosed';
    }
  }

  let fence = null;
  let math = null;
  let comment = false;
  let html = false;
  for (; i < lines.length; i++) {
    const l = lines[i];
    if (fence) {
      const m = /^(\s*)(`{3,}|~{3,})\s*$/.exec(l);
      if (m && m[2][0] === fence.marker[0] && m[2].length >= fence.marker.length) {
        kinds[i] = 'fence';
        fence.close = i;
        fence = null;
      } else kinds[i] = 'code';
      continue;
    }
    if (math) {
      kinds[i] = 'math';
      if (/\$\$\s*$/.test(l)) math = null;
      continue;
    }
    if (comment) {
      kinds[i] = 'comment';
      if (l.includes('-->')) comment = false;
      continue;
    }
    // strip blockquote markers for structural detection
    const body = l.replace(/^(\s*>\s?)+/, '');
    const fm = FENCE_OPEN.exec(body);
    if (fm && !(fm[2][0] === '`' && fm[3].includes('`'))) {
      kinds[i] = 'fence';
      fence = { open: i, close: -1, info: fm[3].trim(), marker: fm[2] };
      fences.push(fence);
      continue;
    }
    if (/^\s*\$\$/.test(body)) {
      kinds[i] = 'math';
      if (!/^\s*\$\$.*\$\$\s*$/.test(body) || /^\s*\$\$\s*$/.test(body)) math = true;
      if (/^\s*\$\$.+\$\$\s*$/.test(body)) math = null;
      continue;
    }
    if (/^\s*<!--/.test(body)) {
      kinds[i] = 'comment';
      if (!body.includes('-->')) comment = true;
      continue;
    }
    if (/^\s*$/.test(l)) {
      kinds[i] = 'blank';
      html = false;
      continue;
    }
    if (/^\s*<\/?[A-Za-z]/.test(body) || /^(import|export)\s/.test(l)) {
      html = true;
    }
    kinds[i] = html ? 'html' : 'text';
    if (/^(import|export)\s/.test(l)) kinds[i] = 'html';
  }
  return out;
}

/**
 * Replaces inline code spans and inline math with filler so prose rules do not
 * look inside them. Keeps the string length.
 */
function maskInline(line) {
  let s = line.replace(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g, (m) => 'C'.repeat(m.length));
  // inline math $...$ (not $$), only when it looks like math (no space after opening $)
  s = s.replace(/(^|[^\\$])\$(?=\S)([^$\n]*?\S)\$(?!\d)/g, (m, pre) => pre + 'M'.repeat(m.length - pre.length));
  // HTML comments on one line
  s = s.replace(/<!--.*?-->/g, (m) => ' '.repeat(m.length));
  return s;
}

/* ─────────────────────────── link parsing ─────────────────────────── */

/** Finds [text](dest) / ![alt](dest) constructs on one (masked) line. */
function findLinks(s, offset = 0, acc = []) {
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '[' || (i > 0 && s[i - 1] === '\\')) continue;
    // matching ]
    let depth = 0;
    let k = -1;
    for (let j = i; j < s.length; j++) {
      if (s[j] === '\\') { j++; continue; }
      if (s[j] === '[') depth++;
      else if (s[j] === ']') { depth--; if (depth === 0) { k = j; break; } }
    }
    if (k < 0) continue;
    const isImage = i > 0 && s[i - 1] === '!';
    const text = s.slice(i + 1, k);
    const start = isImage ? i - 1 : i;
    if (s[k + 1] === '(') {
      let d = 0;
      let e = -1;
      for (let j = k + 1; j < s.length; j++) {
        if (s[j] === '\\') { j++; continue; }
        if (s[j] === '(') d++;
        else if (s[j] === ')') { d--; if (d === 0) { e = j; break; } }
      }
      const content = e < 0 ? s.slice(k + 2) : s.slice(k + 2, e);
      acc.push({ start: start + offset, end: (e < 0 ? s.length : e + 1) + offset, text, content, isImage, closed: e >= 0, textStart: i + 1 + offset });
      findLinks(text, i + 1 + offset, acc);
      if (e < 0) return acc;
      i = e;
    } else {
      const m = /^ +\(((?:https?:\/\/|\.{1,2}\/|\/|#)[^\s)]*)\)/.exec(s.slice(k + 1));
      if (m && text.trim()) acc.push({ start: start + offset, end: k + 1 + m[0].length + offset, text, content: m[1], isImage, closed: true, spaced: true });
      findLinks(text, i + 1 + offset, acc);
      i = k;
    }
  }
  return acc;
}

function splitDest(content) {
  const c = content.trim();
  if (c.startsWith('<')) {
    const e = c.indexOf('>');
    return { dest: e < 0 ? c.slice(1) : c.slice(1, e), rest: e < 0 ? '' : c.slice(e + 1).trim(), angle: true };
  }
  const m = /^(\S*)\s*([\s\S]*)$/.exec(c);
  return { dest: m[1], rest: m[2].trim(), angle: false };
}

function resolveRel(fromPath, rel) {
  const parts = String(fromPath || '').split('/');
  parts.pop();
  for (const seg of rel.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts.join('/');
}

function safeDecode(s) {
  try { return decodeURI(s); } catch { return s; }
}

const urlNorm = (u) => safeDecode(u).trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/+$/, '').toLowerCase();

/* ─────────────────────────── rules ─────────────────────────── */

const H = {
  fmUnclosed: 'Add a line containing only three dashes (---) after the last front matter line, before the page text starts.',
  fmLine: 'Each front matter line must look like "key: value" (for example "title: My page"). Nested lines are indented with spaces, not tabs.',
  fmRemoved: 'Put the removed line back exactly as it was. The page settings at the top (between the --- lines) should not be deleted.',
  fence: 'Add a closing line with only ``` (three backticks) after the end of the code.',
  admClose: 'Add a line containing only ::: after the end of the box text.',
  admOpen: 'Remove this ::: line, or add the opening line (for example :::tip[Key points]) before the box text.',
  admType: `Use one of these box types: ${ADMONITION_TYPES.join(', ')}. For example :::tip[Key points].`,
  artefact: 'Delete this code: it was left behind by copying from a web page or a word processor. Use the toolbar for bold, italic and links.',
  space: 'Replace the invisible special space with an ordinary space (delete it and type a normal space).',
  emptyHeading: 'Type a heading text after the # signs, or delete the line.',
  headingBold: 'Headings are already bold. Remove the ** around the heading text.',
  boldSpace: 'Move the space outside the stars: write **text** with no space just inside the ** marks.',
  boldSplit: 'Bold text must start and end on the same line. Put the closing ** right after the last bold word on the first line.',
  link: 'A link must look like [text](url), with square brackets around the text and round brackets around the address, and nothing between them.',
  linkSpace: 'Web addresses cannot contain spaces. Check that the round brackets contain only the address, for example (https://example.org/page) or (../references.md#smith-2020).',
  linkFile: 'Check the file name and the number of ../ steps. The link must point to a page that exists in the playbook.',
  refAnchor: 'Use the anchor of an existing entry in references.md (the {#...} part of its heading), or add the new reference to references.md first.',
  table: 'Every table row must be on one line, start and end with |, and have the same number of | separators as the header row.',
  mdxLt: 'Write "less than" in words, add a space after <, or put the text in backticks like `x<5`.',
  mdxBrace: 'Curly brackets { } have a special meaning on this site. Put the text in backticks, like `{example}`, or write \\{ instead of {.',
};

function checkFrontMatter(a, push) {
  if (a.fmError === 'unclosed') {
    push(issue('front-matter', 'error', 1, 'the page settings at the top start with --- but are never closed with a second --- line.', H.fmUnclosed, 'unclosed'));
    return;
  }
  if (!a.fm) return;
  let block = -1; // indentation of an active block scalar parent
  a.fm.lines.forEach((l, idx) => {
    const ln = idx + 2;
    const indent = /^\s*/.exec(l)[0];
    if (block >= 0) {
      if (l.trim() === '' || indent.length > block) return;
      block = -1;
    }
    if (l.trim() === '' || /^\s*#/.test(l)) return;
    if (indent.includes('\t')) {
      push(issue('front-matter', 'error', ln, 'this page-settings line is indented with a tab.', H.fmLine, l));
      return;
    }
    if (/^\s*-(\s|$)/.test(l)) return;
    const m = /^(\s*)([A-Za-z_][\w.-]*|"[^"]*"|'[^']*')\s*:(?:\s+(.*))?$/.exec(l);
    if (!m) {
      push(issue('front-matter', 'error', ln, `this page-settings line is not written as "key: value": "${short(l)}".`, H.fmLine, l));
      return;
    }
    const v = (m[3] || '').replace(/\s+#.*$/, '').trim();
    if (!v) return;
    if (/^[|>][-+]?\d*$/.test(v)) { block = indent.length; return; }
    let bad = '';
    if (v[0] === '"') { if (!/^"(?:[^"\\]|\\.)*"$/.test(v)) bad = 'the quotes " are not closed properly'; }
    else if (v[0] === "'") { if (!/^'(?:[^']|'')*'$/.test(v)) bad = "the quotes ' are not closed properly"; }
    else if (v[0] === '[') { if (!v.endsWith(']')) bad = 'the [ is never closed with ]'; }
    else if (v[0] === '{') { if (!v.endsWith('}')) bad = 'the { is never closed with }'; }
    else if (/^[@`%]/.test(v)) bad = `a value cannot start with ${v[0]}; put the value in double quotes`;
    else if (/:\s/.test(v)) bad = 'the value contains ": "; put the whole value in double quotes';
    if (bad) push(issue('front-matter', 'error', ln, `in the page settings, ${bad}.`, H.fmLine, l));
  });
}

/** Returns { 'title': 'x', 'last_update.date': '...' } for simple key paths. */
function fmMap(a) {
  const map = new Map();
  if (!a.fm) return map;
  const stack = [];
  let block = -1;
  a.fm.lines.forEach((l, idx) => {
    const indent = /^\s*/.exec(l)[0].length;
    if (block >= 0) {
      if (l.trim() === '' || indent > block) return;
      block = -1;
    }
    const m = /^(\s*)([A-Za-z_][\w.-]*|"[^"]*"|'[^']*')\s*:(?:\s+(.*))?$/.exec(l);
    if (!m) return;
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    const key = m[2].replace(/^["']|["']$/g, '');
    const p = [...stack.map((s) => s.key), key].join('.');
    const v = (m[3] || '').trim();
    map.set(p, { value: v, line: idx + 2 });
    if (/^[|>][-+]?\d*$/.test(v)) block = indent;
    stack.push({ indent, key });
  });
  return map;
}

function checkFrontMatterAgainst(a, orig, push) {
  if (!orig.fm) return;
  if (!a.fm) {
    if (!a.fmError) push(issue('front-matter', 'error', 1, 'the page settings at the top of the page (between two --- lines) were removed.', H.fmRemoved, 'removed-all'));
    return;
  }
  const before = fmMap(orig);
  const after = fmMap(a);
  for (const [k, { value }] of before) {
    if (!after.has(k)) {
      const sev = k === 'last_update.date' ? 'warning' : 'error';
      push(issue('front-matter', sev, 1, `the page setting "${k}" (was "${short(value, 40)}") was removed or renamed.`, H.fmRemoved, 'removed ' + k));
    } else if (/^(slug|id)$/.test(k) && after.get(k).value !== value) {
      push(issue('front-matter', 'warning', after.get(k).line, `the page setting "${k}" changed from "${short(value, 40)}" to "${short(after.get(k).value, 40)}". This changes the page address and can break links.`, 'Only change this if you really mean to move the page.', 'changed ' + k + '=' + after.get(k).value));
    }
  }
}

function fenceBody(a, f) {
  return a.lines.slice(f.open + 1, f.close < 0 ? a.lines.length : f.close);
}

/** Guesses the language of an unlabelled code block; '' when it looks like plain text. */
function guessLanguage(body) {
  const first = body.find((l) => l.trim()) || '';
  const all = body.join('\n');
  if (/^\s*(\{\s*$|\{\s*"|\[\s*$|\[\s*[{"\d])/.test(first) && /"\s*:/.test(all)) return 'json';
  if (/^\s*(import \w|from [\w.]+ import |def \w+\(|class \w+[(:]|print\(|#!.*python)/m.test(all)) return 'python';
  if (/^\s*(\$ |pip install |git (clone|checkout|add|commit|push)|npm |yarn |cd \S|python3? \S+\.py)/m.test(first)) return 'bash';
  return '';
}

function checkFences(a, orig, push) {
  // languages of the original's code blocks, keyed by their first non-empty line
  const origLang = new Map();
  const origCode = new Map();
  if (orig) {
    for (const f of orig.fences) {
      const body = fenceBody(orig, f);
      const k = norm(body.find((l) => l.trim()) || '');
      if (f.info && k) origLang.set(k, f.info);
      for (const l of body) if (l.trim().length >= 3) {
        if (!origCode.has(l.trim())) origCode.set(l.trim(), new Set());
        origCode.get(l.trim()).add(l);
      }
    }
  }
  for (const f of a.fences) {
    const ln = f.open + 1;
    const body = fenceBody(a, f);
    if (f.close < 0) {
      push(issue('code-fence', 'error', ln, 'this code block is opened with ``` but never closed, so the rest of the page is shown as code.', H.fence, a.lines[f.open]));
    }
    if (!f.info) {
      const k = norm(body.find((l) => l.trim()) || '');
      const lost = origLang.get(k);
      const guess = guessLanguage(body);
      const key = a.lines[f.open] + '#' + k;
      if (lost) {
        push(issue('code-language', 'error', ln, `this code block lost its language label (it was \`\`\`${lost}).`, `Write \`\`\`${lost} on the opening line again, so the code keeps its colours and title.`, key));
      } else if (guess) {
        push(issue('code-language', 'error', ln, `this code block looks like ${guess} but does not say so.`, `Write \`\`\`${guess} on the opening line of the code block (instead of just \`\`\`).`, key));
      } else {
        push(issue('code-language', 'warning', ln, 'this code block does not say which language it contains.', 'Write the language right after the opening backticks, for example ```python, ```json or ```text.', key));
      }
    }
    // indentation changed inside code that was otherwise kept
    if (orig) {
      body.forEach((l, j) => {
        const t = l.trim();
        const was = origCode.get(t);
        if (was && !was.has(l)) {
          push(issue('code-indent', 'error', f.open + 2 + j, 'the spaces at the start of this code line changed, which can break the code.', 'Restore the original indentation of the line (same number of spaces as the lines around it).', l));
        }
      });
    }
    // an odd indentation in a block that is otherwise indented in steps of 2 or 4
    const isJson = /^json/i.test(f.info) || (!f.info && guessLanguage(body) === 'json');
    if (isJson) {
      const ind = body.filter((l) => l.trim()).map((l) => /^ */.exec(l)[0].length);
      const odd = ind.filter((n) => n % 2 === 1).length;
      if (odd > 0 && odd <= Math.max(1, ind.length * 0.1)) {
        body.forEach((l, j) => {
          const n = /^ */.exec(l)[0].length;
          if (l.trim() && n % 2 === 1) push(issue('code-indent', 'error', f.open + 2 + j, 'this JSON line is indented with an odd number of spaces, unlike the lines around it.', 'Indent the line with the same number of spaces as its neighbours.', 'odd@' + l));
        });
      }
    }
  }
}

function checkAdmonitions(a, push) {
  const stack = [];
  a.lines.forEach((l, i) => {
    if (a.kinds[i] !== 'text' && a.kinds[i] !== 'html') return;
    const body = l.replace(/^(\s*>\s?)+/, '');
    const m = /^\s*(:{3,})([A-Za-z][\w-]*)?(.*)$/.exec(body);
    if (!m) return;
    const [, colons, name, rest] = m;
    const ln = i + 1;
    if (name) {
      if (!ADMONITION_TYPES.includes(name.toLowerCase())) {
        push(issue('admonition-type', 'error', ln, `"${name}" is not a box type this site knows.`, H.admType, name));
      }
      stack.push({ len: colons.length, line: i, text: l });
    } else if (rest.trim() === '') {
      let idx = -1;
      for (let s = stack.length - 1; s >= 0; s--) if (stack[s].len <= colons.length) { idx = s; break; }
      if (idx < 0) {
        push(issue('admonition', 'error', ln, 'this ::: line closes a box (tip, note, warning…) that was never opened.', H.admOpen, 'stray ' + (a.lines[i - 1] || '')));
      } else stack.length = idx;
    }
  });
  for (const s of stack) {
    push(issue('admonition', 'error', s.line + 1, `this box "${short(s.text, 40)}" is never closed with a ::: line, so it swallows the rest of the page.`, H.admClose, s.text));
  }
}

const ARTEFACTS = [
  [/<\/?em>/gi, 'the code <em> (italic from a web page)'],
  [/<\/?strong>/gi, 'the code <strong> (bold from a web page)'],
  [/<span\b[^>]*>?|<\/span>/gi, 'a <span> tag (formatting copied from a web page)'],
  [/\bstyle="/gi, 'a style="…" setting (colours or fonts copied from a web page)'],
  [/<\/?font\b[^>]*>?/gi, 'a <font> tag (formatting copied from a word processor)'],
  [/&nbsp;/gi, 'the code &nbsp; (a special space)'],
  [/<\/?br\s*>/gi, 'a <br> line-break code'],
];

function checkArtefacts(a, masked, push) {
  masked.forEach((s, i) => {
    if (s == null) return;
    const ln = i + 1;
    const found = [];
    for (const [re, what] of ARTEFACTS) {
      re.lastIndex = 0;
      const m = s.match(re);
      if (m) found.push({ what, n: m.length });
    }
    if (found.length) {
      const what = found.map((f) => f.what + (f.n > 1 ? ` (${f.n} times)` : '')).join(' and ');
      push(issue('artefact', 'error', ln, `this line contains ${what}.`, H.artefact, a.lines[i]));
    }
    if (s.includes('\u00A0')) push(issue('invisible-space', 'error', ln, 'this line contains a non-breaking space (an invisible special space character).', H.space, 'nbsp@' + a.lines[i]));
    if (/[\u200B\u200C\u200D\u2060\uFEFF]/.test(s)) push(issue('invisible-space', 'error', ln, 'this line contains an invisible zero-width character.', 'Delete the character: retype the words around the spot where the cursor seems to "skip".', 'zw@' + a.lines[i]));
  });
}

function headingsOf(a, masked) {
  const hs = [];
  a.lines.forEach((l, i) => {
    if (a.kinds[i] !== 'text') return;
    const m = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/.exec(l);
    if (!m) return;
    let text = m[2] || '';
    let id = null;
    const idm = /\s*\{#([^}\s]+)\}\s*$/.exec(text);
    if (idm) { id = idm[1]; text = text.slice(0, idm.index); }
    text = text.replace(/\s+#+\s*$/, '').replace(/^#+\s*$/, '');
    hs.push({ line: i, level: m[1].length, text: text.trim(), id, masked: masked[i] });
  });
  return hs;
}

function slugify(t) {
  return t
    .toLowerCase()
    .replace(/<[^>]*>/g, '')
    .replace(/[`*_~[\]()]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s/g, '-');
}

function checkHeadings(a, masked, push) {
  const hs = headingsOf(a, masked);
  let prev = null;
  const ids = new Map();
  for (const h of hs) {
    const ln = h.line + 1;
    const raw = a.lines[h.line];
    if (!h.text) {
      push(issue('empty-heading', 'error', ln, 'this heading has no text (only # signs).', H.emptyHeading, raw + '@' + (a.lines[h.line - 2] || '')));
      continue;
    }
    if (/^\*\*[^*].*\*\*$/.test(h.text) || /^__[^_].*__$/.test(h.text)) {
      push(issue('heading-bold', 'error', ln, 'this heading is wrapped in ** bold marks.', H.headingBold, raw));
    }
    if (/^\d+(\.\d+)*[.)]?\s+\S/.test(h.text)) {
      push(issue('heading-number', 'warning', ln, `this heading starts with a section number ("${h.text.split(/\s/)[0]}").`, 'Numbers are added by the site automatically where needed; remove the number from the heading text.', raw));
    }
    if (prev && h.level > prev.level + 1) {
      push(issue('heading-level', 'warning', ln, `this heading jumps from level ${prev.level} (${'#'.repeat(prev.level)}) to level ${h.level} (${'#'.repeat(h.level)}).`, `Use ${'#'.repeat(prev.level + 1)} for a heading directly under a ${'#'.repeat(prev.level)} heading.`, raw));
    }
    prev = h;
    const id = h.id || slugify(h.text);
    if (id) {
      if (ids.has(id)) {
        push(issue('duplicate-heading', 'warning', ln, `this heading has the same link anchor "#${id}" as the heading on line ${ids.get(id) + 1}.`, 'Give the headings different texts (or different {#id} anchors) so links can point to each one.', raw));
      } else ids.set(id, h.line);
    }
  }
}

/** Finds runs of 2-3 stars or underscores that act as bold delimiters. */
function boldRuns(s) {
  const runs = [];
  const re = /\*{2,3}/g;
  let m;
  while ((m = re.exec(s))) {
    const before = m.index === 0 ? ' ' : s[m.index - 1];
    const after = m.index + m[0].length >= s.length ? ' ' : s[m.index + m[0].length];
    if (before === '\\') continue;
    if (/\s/.test(before) && /\s/.test(after)) continue; // literal, e.g. "a ** b"
    runs.push({ i: m.index, len: m[0].length, before, after });
  }
  return runs;
}

function checkEmphasis(a, prose, push) {
  prose.forEach((s, i) => {
    if (s == null || a.kinds[i] !== 'text') return;
    const ln = i + 1;
    if (/^\s*([*_-]\s*){3,}$/.test(s)) return; // thematic break
    const body = s.replace(/^\s*(?:[-*+]|\d+[.)])(?=\s)/, (m) => ' '.repeat(m.length)); // list marker
    const runs = boldRuns(body);
    for (let r = 0; r + 1 < runs.length; r += 2) {
      const o = runs[r];
      const c = runs[r + 1];
      const inner = body.slice(o.i + o.len, c.i);
      const snippet = body.slice(o.i, c.i + c.len);
      if (!inner.trim()) {
        push(issue('bold-space', 'error', ln, `this line has bold marks with nothing between them ("${snippet}").`, 'Delete the empty ** ** marks.', snippet));
      } else if (/^\s/.test(inner) || /\s$/.test(inner)) {
        push(issue('bold-space', 'error', ln, `the bold text "${short(snippet, 50)}" has a space just inside the ** marks, so it will show the stars instead of bold text.`, H.boldSpace, snippet));
      }
    }
    if (runs.length % 2 === 1) {
      // bold opened on this line, closed at the start of the next line?
      const next = prose[i + 1];
      if (next != null && a.kinds[i + 1] === 'text' && /^\s*\*\*/.test(next) && boldRuns(next).length % 2 === 1) {
        push(issue('bold-split', 'error', ln, `the bold text starting "${short(body.slice(runs[runs.length - 1].i), 40)}" is closed at the start of the next line.`, H.boldSplit, a.lines[i] + '⏎' + a.lines[i + 1]));
      }
    }
  });
}

/** Unclosed "(" before position `end`, ignoring link constructs. */
function parenDepthBefore(s, end, links) {
  let d = 0;
  for (let i = 0; i < end; i++) {
    const L = links.find((x) => x.start <= i && i < x.end);
    if (L) { i = L.end - 1; continue; }
    if (s[i] === '(') d++;
    else if (s[i] === ')' && d > 0) d--;
  }
  return d;
}

function checkLinks(a, prose, opts, push, warn) {
  const known = toSet(opts.knownPaths);
  const refs = toSet(opts.referenceIds);
  const path = opts.path || '';
  prose.forEach((s, i) => {
    if (s == null) return;
    const ln = i + 1;
    const raw = a.lines[i];
    if (/\]\(\(/.test(s)) {
      const m = /\[[^\]]*\]\(\([^\s]*/.exec(s);
      push(issue('link', 'error', ln, `this link has two opening brackets "((": "${short(m ? m[0] : '](((', 50)}". It should look like [text](url).`, H.link, m ? m[0] : '](('));
    }
    const links = findLinks(s);
    for (const L of links) {
      const snip = s.slice(L.start, L.end);
      const label = L.isImage ? 'image' : 'link';
      if (L.spaced) {
        push(issue('link', 'error', ln, `there is a space between ] and ( in "${short(snip, 50)}", so it will not become a link.`, 'Remove the space so that ] and ( touch: [text](url).', snip));
        continue;
      }
      if (!L.closed) {
        if (!/^\(/.test(L.content)) push(issue('link', 'error', ln, `this ${label} is missing its closing round bracket ")": "${short(snip, 50)}".`, H.link, snip));
        continue;
      }
      if (/^\(/.test(L.content)) continue; // reported as "((" above
      if (s.slice(L.end, L.end + 2) === '))' && parenDepthBefore(s, L.start, links) < 2) {
        push(issue('link', 'error', ln, `this link is followed by extra closing brackets ")))": "${short(s.slice(L.start, L.end + 2), 50)}".`, H.link, snip + '))'));
      }
      const { dest, rest } = splitDest(L.content);
      if (!dest && !rest) {
        push(issue('link', 'error', ln, `the ${label} "${short(snip, 50)}" has no address between the round brackets.`, 'Put the web address or page path inside the round brackets, or remove the link.', snip));
        continue;
      }
      if (rest && !/^("[^"]*"|'[^']*'|\([^)]*\))$/.test(rest)) {
        push(issue('link-space', 'error', ln, `the address of the ${label} "${short(snip, 50)}" contains spaces.`, H.linkSpace, snip));
        continue;
      }
      if (!L.isImage) {
        const t = L.text;
        const opens = (t.match(/\(/g) || []).length;
        const closes = (t.match(/\)/g) || []).length;
        const sq = (t.match(/\[/g) || []).length - (t.match(/\]/g) || []).length;
        if (opens !== closes || sq !== 0) {
          push(issue('link', 'error', ln, `the text of the link "${short(snip, 50)}" has unbalanced brackets, which usually means the link was split by mistake.`, 'Select the whole citation text and make it one link, for example ([Smith et al., 2020](../references.md#smith-2020)).', snip));
        }
        const tt = t.trim();
        if (/^https?:\/\/\S+$/i.test(tt)) {
          if (!tt.includes('…') && !tt.includes('...') && /^https?:|^\.|^\//i.test(dest) && !urlNorm(dest).startsWith(urlNorm(tt))) {
            push(issue('link-mismatch', 'error', ln, `the link text "${short(tt, 50)}" is a web address, but the link goes somewhere else ("${short(dest, 50)}").`, 'Make the link text and the address match, or use words as the link text.', snip));
          }
        }
      } else if (!L.text.trim()) {
        warn(issue('image-alt', 'warning', ln, `this image has no description (alt text): "${short(snip, 50)}".`, 'Write a short description of the image between the square brackets: ![A farmer holding a phone](images/photo.jpg).', snip));
      }
      // relative page links and reference anchors
      if (!/^[a-z][a-z0-9+.-]*:/i.test(dest) && !dest.startsWith('#') && !dest.startsWith('/')) {
        const hash = dest.indexOf('#');
        const file = safeDecode(hash < 0 ? dest : dest.slice(0, hash)).replace(/\?.*$/, '');
        const anchor = hash < 0 ? '' : dest.slice(hash + 1);
        if (/\.mdx?$/i.test(file) && path) {
          const target = resolveRel(path, file);
          if (known && !known.has(target) && !known.has(target.replace(/^i18n\/[^/]+\/docusaurus-plugin-content-docs\/current\//, 'docs/'))) {
            push(issue('link-target', 'error', ln, `the link "${short(snip, 50)}" points to a page that does not exist (${target}).`, H.linkFile, 'file ' + target));
          }
          if (refs && /(^|\/)references\.md$/.test(target) && anchor && !refs.has(anchor)) {
            push(issue('reference-anchor', 'error', ln, `the citation link points to "#${anchor}", but there is no reference with that anchor in references.md.`, H.refAnchor, 'ref ' + anchor));
          }
        } else if (/\.mdx?$/i.test(file) && refs && /(^|\/)references\.md$/.test(file) && anchor && !refs.has(anchor)) {
          push(issue('reference-anchor', 'error', ln, `the citation link points to "#${anchor}", but there is no reference with that anchor in references.md.`, H.refAnchor, 'ref ' + anchor));
        }
      }
    }
    // raw URLs outside link syntax
    if (a.kinds[i] === 'text') {
      let t = s;
      for (const L of links) t = t.slice(0, L.start) + ' '.repeat(L.end - L.start) + t.slice(L.end);
      t = t.replace(/<https?:[^>]*>/g, (m) => ' '.repeat(m.length));
      if (t.includes('=')) t = t.replace(/\b\w+=["'][^"']*["']/g, (m) => ' '.repeat(m.length));
      const re = /https?:\/\/[^\s)<>\]]+/g;
      let m;
      while ((m = re.exec(t))) {
        warn(issue('raw-url', 'warning', ln, `the web address "${short(m[0], 50)}" is not written as a link.`, 'Write it as a link with readable text: [site name](https://...).', m[0]));
      }
    }
    void raw;
  });
}

/**
 * Links that run code when clicked (javascript:, vbscript:, data: pages). The live site renders
 * them as real links, so a contributor (or pasted text) must never bring one in.
 */
const UNSAFE_SCHEME = /^[\s\u0000-\u001f]*(?:javascript|vbscript|data)\s*:/i;
function checkUnsafeUrls(a, masked, push) {
  masked.forEach((s, i) => {
    if (s == null) return;
    const ln = i + 1;
    const found = [];
    for (const L of findLinks(s)) {
      if (!L.closed || L.spaced) continue;
      const { dest } = splitDest(L.content);
      let d = dest;
      try { d = decodeURIComponent(dest); } catch { /* keep as is */ }
      if (L.isImage && /^\s*data:image\//i.test(d)) continue; // embedded pictures are turned into files
      if (UNSAFE_SCHEME.test(d)) found.push(s.slice(L.start, L.end));
    }
    let m;
    const attr = /\b(?:href|src|action|formaction|xlink:href)\s*=\s*\{?\s*["'`]?\s*((?:javascript|vbscript|data)\s*:[^"'`>\s]*)/gi;
    while ((m = attr.exec(s))) if (!/^data:image\//i.test(m[1])) found.push(m[0]);
    const auto = /<((?:javascript|vbscript|data):[^>\s]*)>/gi;
    while ((m = auto.exec(s))) found.push(m[0]);
    for (const snip of found) {
      push(issue('link-unsafe', 'error', ln, `the link "${short(snip, 50)}" would run code when clicked, which is not allowed.`, 'Remove this link, or replace the address with a normal web address (https://…) or a page path (../page.md).', snip));
    }
  });
}

const DELIM_ROW = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;

function cells(row) {
  let r = row.trim();
  if (r.startsWith('|')) r = r.slice(1);
  if (r.endsWith('|') && !r.endsWith('\\|')) r = r.slice(0, -1);
  return r.split(/(?<!\\)\|/).length;
}

function checkTables(a, push) {
  const { lines, kinds } = a;
  const inTable = new Set();
  for (let i = 1; i < lines.length; i++) {
    if (kinds[i] !== 'text' || kinds[i - 1] !== 'text') continue;
    const delim = lines[i].replace(/^(\s*>\s?)+/, '');
    if (!delim.includes('|') && !/^\s*:?-+:?\s*$/.test(delim)) continue;
    if (!DELIM_ROW.test(delim) || !/-/.test(delim)) continue;
    const header = lines[i - 1].replace(/^(\s*>\s?)+/, '');
    if (!header.includes('|')) continue;
    const n = cells(header);
    if (cells(delim) !== n) continue; // not a table for GFM
    const piped = /^\s*\|/.test(header) && /\|\s*$/.test(header);
    inTable.add(i - 1);
    inTable.add(i);
    let j = i + 1;
    for (; j < lines.length && kinds[j] === 'text'; j++) {
      inTable.add(j);
      const row = lines[j].replace(/^(\s*>\s?)+/, '');
      if (!row.trim()) break;
      const ln = j + 1;
      if (/^\s*(#{1,6}\s|:::|```|~~~)/.test(row)) break;
      // only ASCII spaces may come before the first | (a non-breaking space ends the table)
      const split = piped && (!/^[ \t]*\|/.test(row) || !/\|[ \t]*$/.test(row));
      if (split || !row.includes('|')) {
        push(issue('table-row', 'error', ln, `this table row is broken across lines ("${short(row, 50)}").`, H.table, row));
      } else if (cells(row) !== n) {
        push(issue('table-cells', 'error', ln, `this table row has ${cells(row)} cells but the header row has ${n}.`, H.table + ' If a cell must contain a |, write \\| instead.', row));
      }
    }
    i = j;
  }
  lines.forEach((l, i) => {
    if (kinds[i] !== 'text' || inTable.has(i)) return;
    if (/^\s*\|.*\|/.test(l) && !DELIM_ROW.test(l)) {
      const prev = i > 0 && kinds[i - 1] === 'text' && /^\s*\|/.test(lines[i - 1]);
      if (prev) return; // a header-less block of pipe lines is reported once
      push(issue('table-row', 'error', i + 1, `this line looks like a table row, but it is not part of a table ("${short(l, 50)}"). An empty line before it, or a missing header row, ends the table.`, H.table + ' Remove empty lines between the rows of one table.', 'orphan@' + l));
    }
  });
}

function checkMdxHeuristics(a, prose, push) {
  prose.forEach((s, i) => {
    if (s == null || a.kinds[i] !== 'text') return;
    const ln = i + 1;
    const t = s.replace(/\{#[^}\s]+\}\s*$/, '');
    const re = /<(?![A-Za-z/!>\s])(.)/g;
    let m;
    while ((m = re.exec(t))) {
      push(issue('mdx-syntax', 'error', ln, `"<${m[1]}" will stop the page from building: the site reads < as the start of a tag.`, H.mdxLt, '<' + m[1] + '@' + a.lines[i]));
    }
    if (/\{/.test(t) && !/\{\/\*/.test(t)) {
      push(issue('mdx-syntax', 'error', ln, 'this line contains a curly bracket "{", which stops the page from building.', H.mdxBrace, '{@' + a.lines[i]));
    }
  });
}

function checkWrapping(a, orig, push) {
  const { lines, kinds } = a;
  let i = 0;
  while (i < lines.length) {
    if (kinds[i] !== 'text' || /^\s*([-*+]\s|\d+[.)]\s|>|\||#|:::)/.test(lines[i])) { i++; continue; }
    let j = i;
    while (j < lines.length && kinds[j] === 'text' && lines[j].trim() && !/^\s*([-*+]\s|\d+[.)]\s|>|\||#|:::)/.test(lines[j])) j++;
    const para = lines.slice(i, j);
    if (para.length >= 3) {
      const shortLines = para.slice(0, -1).filter((l) => l.trimEnd().length < 100 && !/[.!?:;)\]"'*`]$|\s{2}$/.test(l));
      if (shortLines.length >= Math.max(2, (para.length - 1) * 0.6)) {
        push(issue('hard-wrap', 'warning', i + 1, `this paragraph is broken into ${para.length} short lines.`, 'Join the lines of a paragraph into one line; the page wraps text automatically.', para.join(' ')));
      }
    }
    i = Math.max(j, i + 1);
  }
  void orig;
}

function checkWhitespace(a, orig, push) {
  a.lines.forEach((l, i) => {
    const k = a.kinds[i];
    if (k === 'code' || k === 'fm') return;
    if (!/[ \t\u00A0]$/.test(l)) return;
    const m = /[ \t\u00A0]+$/.exec(l);
    if (m && m[0] !== '  ') {
      push(issue('trailing-space', 'warning', i + 1, 'this line ends with extra spaces.', 'Delete the spaces at the end of the line.', l));
    }
  });
  if (orig && orig.src) {
    const hadBreak = new Map();
    orig.lines.forEach((l) => { if (/\S {2}$/.test(l)) hadBreak.set(l.trimEnd(), (hadBreak.get(l.trimEnd()) || 0) + 1); });
    const now = new Set(a.lines.filter((l) => / {2}$/.test(l)).map((l) => l.trimEnd()));
    a.lines.forEach((l, i) => {
      if (l === l.trimEnd() && hadBreak.has(l) && !now.has(l)) {
        push(issue('trailing-space', 'warning', i + 1, 'the two spaces at the end of this line (a line break) were removed.', 'Put two spaces back at the end of the line if the next line should start on a new line.', 'lost-break@' + l));
      }
    });
    if (orig.src.endsWith('\n') && !a.src.endsWith('\n')) {
      push(issue('final-newline', 'warning', 0, 'the page no longer ends with an empty line.', 'Add a line break after the last line.', 'eof'));
    }
  }
}


/* ───────── rules that need the original or a specific file ───────── */

function checkFrontMatterBlank(a, orig, push) {
  if (!orig || !orig.fm || !a.fm) return;
  const wasBlank = (orig.lines[orig.fm.end + 1] ?? '').trim() === '';
  const isBlank = (a.lines[a.fm.end + 1] ?? '').trim() === '';
  if (wasBlank && !isBlank) {
    push(issue('front-matter-blank', 'warning', a.fm.end + 2, 'the empty line after the page settings (after the second --- line) was removed.', 'Put back one empty line between the --- line and the first heading.', 'blank-after-fm'));
  }
}

function checkNewPage(a, opts, push) {
  if (!opts.isNewFile || !/^docs\/.*\.mdx?$/.test(opts.path || '')) return;
  const hint = 'Start the page with settings like:\n---\ntitle: Page title\nlast_update:\n  date: YYYY-MM-DD\n  author: Your Name\n---';
  if (!a.fm) {
    if (!a.fmError) push(issue('new-page', 'error', 1, 'this new page has no page settings block (front matter) at the top.', hint, 'no-fm'));
    return;
  }
  const m = fmMap(a);
  for (const k of ['last_update.date', 'last_update.author']) {
    const v = m.get(k);
    if (!v || !v.value || /^["']{2}$/.test(v.value)) {
      push(issue('new-page', 'error', v ? v.line : a.fm.end + 1, `this new page needs "${k.replace('last_update.', 'last_update: ')}" in its page settings${k.endsWith('author') ? ' (the name of the person who wrote it)' : ' (today\'s date)'}.`, hint, 'missing ' + k));
    } else if (k.endsWith('date') && !/^["']?\d{4}-\d{2}-\d{2}["']?$/.test(v.value)) {
      push(issue('new-page', 'error', v.line, `the date "${v.value}" in last_update must be written as YYYY-MM-DD.`, hint, 'bad date ' + v.value));
    }
  }
}

const lettersKey = (l) => l.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
const countCh = (l, c) => l.split(c).length - 1;

/** Text unchanged but backticks or underscores lost: the editor re-formatted the line. */
function checkMarkupLost(a, orig, push) {
  if (!orig) return;
  if (!orig._markup) {
    const byKey = new Map();
    orig.lines.forEach((l, i) => {
      if (orig.kinds[i] !== 'text' && orig.kinds[i] !== 'html') return;
      const k = lettersKey(l);
      if (k.length < 8) return;
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k).push(l);
    });
    orig._markup = { origSet: new Set(orig.lines), byKey };
  }
  const { origSet, byKey } = orig._markup;
  a.lines.forEach((l, i) => {
    if ((a.kinds[i] !== 'text' && a.kinds[i] !== 'html') || origSet.has(l)) return;
    const cands = byKey.get(lettersKey(l));
    if (!cands) return;
    const o = cands.find((c) => countCh(c, '`') > countCh(l, '`') || (countCh(c, '_') > countCh(l, '_') && !/<\/?em>/i.test(l)));
    if (!o) return;
    const what = countCh(o, '`') > countCh(l, '`') ? 'backticks ` (code formatting)' : 'underscores _';
    push(issue('markup-lost', 'error', i + 1, `the words on this line are unchanged, but ${what} were lost or turned into other marks.`, 'Undo the change on this line: restore the original text exactly, for example `file_name` with its backticks and underscores.', l));
  });
}

function checkStrayMarks(a, push) {
  a.lines.forEach((l, i) => {
    if (a.kinds[i] !== 'text') return;
    if (/^\s*\*+\s*$/.test(l) && l.trim() !== '***') {
      push(issue('stray-stars', 'error', i + 1, `this line contains only star characters ("${l.trim()}"), left over from broken bold or italic text.`, 'Delete this line.', l + '@' + (a.lines[i - 1] || '')));
    }
  });
}

function checkBoldHeadings(a, push) {
  a.lines.forEach((l, i) => {
    if (a.kinds[i] !== 'text') return;
    const prevBlank = i === 0 || !a.lines[i - 1].trim() || a.kinds[i - 1] === 'fm-delim';
    const nextBlank = i + 1 >= a.lines.length || !a.lines[i + 1].trim();
    if (prevBlank && nextBlank && /^\*\*[^*]{2,80}\*\*\s*$/.test(l) && !/[.:;,]\*\*\s*$/.test(l)) {
      push(issue('bold-heading', 'warning', i + 1, `"${short(l, 50)}" is bold text on its own line that looks like a heading.`, 'Use a heading instead: choose "Heading 3" in the editor, or write ### Your heading in Markdown. Headings appear in the page menu and can be linked to.', l));
    }
  });
}

/* references.md: entry format, ids and alphabetical order */
const refColl = typeof Intl !== 'undefined' ? new Intl.Collator('en', { sensitivity: 'base' }) : null;
const refSortKey = (h) => h.replace(/^#+\s*/, '').replace(/\s*\{#.*$/, '').split(/,| \(| &|:/)[0].trim();

function referenceEntries(a) {
  if (a._refEntries) return a._refEntries;
  const out = [];
  a._refEntries = out;
  let cur = null;
  a.lines.forEach((l, i) => {
    if (a.kinds[i] === 'text' && /^#{1,6}\s/.test(l)) {
      cur = /^###\s/.test(l) ? { line: i, heading: l, body: [] } : null;
      if (cur) out.push(cur);
    } else if (cur) cur.body.push(l);
  });
  for (const e of out) {
    e.id = (/\{#([^}\s]+)\}\s*$/.exec(e.heading) || [])[1] || '';
    e.text = norm(e.heading + '\n' + e.body.join('\n'));
  }
  return out;
}

function checkReferences(a, orig, opts, push) {
  if (!/(^|\/)references\.md$/.test(opts.path || '')) return;
  const ents = referenceEntries(a);
  const before = orig ? referenceEntries(orig) : [];
  const oldTexts = new Set(before.map((e) => e.text));
  const oldHeads = new Set(before.map((e) => norm(e.heading)));
  const seen = new Map();
  ents.forEach((e, k) => {
    const ln = e.line + 1;
    const changed = !!orig && !oldTexts.has(e.text);
    const isNew = !!orig && !oldHeads.has(norm(e.heading));
    const sev = changed ? 'error' : 'warning';
    const htxt = e.heading.replace(/^###\s*/, '');
    if (!e.id) {
      push(issue('reference-format', sev, ln, `the reference heading "${short(htxt, 50)}" has no anchor id {#...} at the end.`, 'End the heading with an id, for example: ### Surname, I., et al. (2024) {#surname-2024}', e.heading));
    } else if (seen.has(e.id)) {
      push(issue('reference-id', 'error', ln, `the anchor id "#${e.id}" is already used by the reference on line ${seen.get(e.id) + 1}.`, 'Give each reference a unique id, for example add a word: {#surname-2024-topic}.', 'dup ' + e.id));
    }
    if (e.id && !seen.has(e.id)) seen.set(e.id, e.line);
    if (e.id && htxt.split('{#')[0].includes(',') && !/\([^)]*(\d{4}|n\.d\.)[^)]*\)\s*\{#/.test(htxt)) {
      push(issue('reference-format', sev, ln, `the reference heading "${short(htxt, 50)}" has no year in brackets.`, 'Write the heading as: ### Surname, I., et al. (year) {#id}, or use an organisation name.', e.heading));
    }
    const body = e.body.join('\n');
    const bodyNoCode = body.replace(/`[^`]*`/g, '');
    if (body.trim()) {
      if (!/(^|[^*\w\\])\*[^*\s][^*]*?\*(?!\*)|(^|[^\w\\])_[^_\s][^_]*?_(?!\w)/m.test(bodyNoCode)) {
        push(issue('reference-format', sev, ln, `the reference "${short(htxt, 40)}" has no title in italics.`, 'Put the title of the work between single stars so it shows in italics: *Title of the paper.*', 'italic ' + e.heading));
      }
      const noLinks = bodyNoCode.replace(/\[[^\]]*\]\([^)]*\)/g, '').replace(/<https?:[^>]*>/g, '');
      if (/https?:\/\//.test(noLinks)) {
        push(issue('reference-format', sev, ln, `the reference "${short(htxt, 40)}" has a bare web address instead of a link.`, 'Write the address as a link: [arxiv.org/abs/2405.20324](https://arxiv.org/abs/2405.20324).', 'bare ' + e.heading));
      } else if (!/\]\([^)]+\)/.test(bodyNoCode) && changed) {
        push(issue('reference-format', 'warning', ln, `the reference "${short(htxt, 40)}" has no link.`, 'Add a link to the work if it is online: [doi.org/...](https://doi.org/...).', 'nolink ' + e.heading));
      }
    }
    if (refColl && k > 0) {
      const p = ents[k - 1];
      if (refColl.compare(refSortKey(p.heading), refSortKey(e.heading)) > 0) {
        const newOne = isNew ? e : orig && !oldHeads.has(norm(p.heading)) ? p : null;
        push(issue('reference-order', newOne ? 'error' : 'warning', (newOne || e).line + 1, `the references "${short(p.heading.replace(/^###\s*/, ''), 40)}" and "${short(htxt, 40)}" are not in alphabetical order.`, 'Move the reference so that the headings stay in alphabetical order by surname or organisation name.', p.heading + '<' + e.heading));
      }
    }
  });
}

/** sidebars.js: every doc id must exist as a page. */
export function docIdsFromPaths(paths) {
  const ids = new Set();
  for (const p of paths || []) {
    const m = /^docs\/(.+)\.mdx?$/.exec(p);
    if (!m) continue;
    ids.add(m[1]);
    ids.add(m[1].split('/').map((seg) => seg.replace(/^\d+[-_.]\s?/, '')).join('/'));
  }
  return ids;
}

function checkSidebars(md, opts) {
  const out = [];
  const known = toSet(opts.knownPaths);
  if (!known) return out;
  const ids = docIdsFromPaths(known);
  const lines = String(md).split('\n');
  lines.forEach((l, i) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(l)) return;
    const re = /(['"`])([A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)+)\1|\bid\s*:\s*(['"`])([A-Za-z0-9_/-]+)\3/g;
    let m;
    while ((m = re.exec(l))) {
      const id = m[2] || m[4];
      if (!ids.has(id) && !ids.has(id.replace(/\/index$/, ''))) {
        out.push(issue('sidebar-id', 'error', i + 1, `the sidebar lists the page "${id}", but no such page exists, so the site will not build.`, 'Check the spelling, create the page first, or remove this line from the sidebar.', id));
      }
    }
  });
  return out;
}

/* ─────────────────────────── driver ─────────────────────────── */

function maskedLines(a) {
  return a.lines.map((l, i) => {
    const k = a.kinds[i];
    if (k === 'text' || k === 'html' || k === 'blank') return maskInline(l);
    return null;
  });
}

/** Link destinations blanked (used by emphasis / mdx heuristics). */
function proseLines(masked) {
  return masked.map((s) => {
    if (s == null) return null;
    let t = s;
    for (const L of findLinks(s)) {
      const p = t.indexOf('(', L.start + 1 + L.text.length);
      if (p >= 0 && L.closed && !L.spaced) t = t.slice(0, p + 1) + 'U'.repeat(Math.max(0, L.end - p - 2)) + t.slice(L.end - 1);
    }
    return t.replace(/<https?:[^>]*>/g, (m) => '<' + 'U'.repeat(m.length - 2) + '>');
  });
}

function runRules(md, opts, orig) {
  const a = analyse(md);
  const out = [];
  const push = (x) => out.push(x);
  const masked = maskedLines(a);
  const prose = proseLines(masked);
  checkFrontMatter(a, push);
  if (orig) checkFrontMatterAgainst(a, orig, push);
  checkFrontMatterBlank(a, orig, push);
  checkNewPage(a, opts, push);
  checkMarkupLost(a, orig, push);
  checkStrayMarks(a, push);
  checkBoldHeadings(a, push);
  checkReferences(a, orig, opts, push);
  checkFences(a, orig, push);
  checkAdmonitions(a, push);
  checkArtefacts(a, masked, push);
  checkHeadings(a, masked, push);
  checkEmphasis(a, prose, push);
  checkLinks(a, masked, opts, push, push);
  checkUnsafeUrls(a, masked, push);
  checkTables(a, push);
  checkMdxHeuristics(a, prose, push);
  checkWrapping(a, orig, push);
  checkWhitespace(a, orig, push);
  return { a, issues: out };
}

/** Keeps the issues of `now` whose key occurs more often than in `before`. */
function onlyNew(now, before, origLineSet) {
  if (!before) return now;
  const count = new Map();
  for (const x of before) count.set(x.key, (count.get(x.key) || 0) + 1);
  const groups = new Map();
  for (const x of now) {
    if (!groups.has(x.key)) groups.set(x.key, []);
    groups.get(x.key).push(x);
  }
  const keep = new Set();
  for (const [key, list] of groups) {
    const extra = list.length - (count.get(key) || 0);
    if (extra <= 0) continue;
    // prefer lines that do not exist verbatim in the original
    const ranked = [...list].sort((p, q) => (origLineSet.has(p._text) ? 1 : 0) - (origLineSet.has(q._text) ? 1 : 0));
    ranked.slice(0, extra).forEach((x) => keep.add(x));
  }
  return now.filter((x) => keep.has(x));
}

let origCache = { md: null, opts: null, result: null };

function analyseOriginal(originalMd, opts) {
  const key = JSON.stringify([opts.path || '']);
  if (origCache.md === originalMd && origCache.opts === key && origCache.knownPaths === opts.knownPaths && origCache.referenceIds === opts.referenceIds) return origCache.result;
  const r = runRules(originalMd, opts, null);
  const result = { a: r.a, issues: r.issues, lineSet: new Set(r.a.lines.map(norm)) };
  origCache = { md: originalMd, opts: key, knownPaths: opts.knownPaths, referenceIds: opts.referenceIds, result };
  return result;
}

function finish(list) {
  const clean = (x) => ({ rule: x.rule, line: x.line, message: x.message, hint: x.hint });
  const sorted = [...list].sort((p, q) => p.line - q.line);
  return {
    errors: sorted.filter((x) => x.severity === 'error').map(clean),
    warnings: sorted.filter((x) => x.severity === 'warning').map(clean),
  };
}

const isSidebars = (p) => /(^|\/)sidebars\.(js|ts|mjs|cjs)$/.test(p || '');
const isMarkdownPath = (p) => !p || /\.mdx?$/i.test(p);

function quickInternal(md, opts = {}) {
  const originalMd = opts.originalMd || '';
  if (isSidebars(opts.path)) {
    const now = checkSidebars(md, opts);
    const before = originalMd ? checkSidebars(originalMd, opts) : null;
    now.forEach((x) => { x._text = ''; });
    return { issues: onlyNew(now, before, new Set()) };
  }
  if (!isMarkdownPath(opts.path)) return { issues: [] };
  const orig = originalMd ? analyseOriginal(originalMd, opts) : null;
  // The original's own issues are computed without a "previous" version, so
  // rule keys line up and pre-existing problems are filtered out.
  const now = runRules(md, { ...opts, isNewFile: !originalMd }, orig ? orig.a : null);
  now.issues.forEach((x) => { x._text = x.line ? norm(now.a.lines[x.line - 1] || '') : ''; });
  const fresh = onlyNew(now.issues, orig ? orig.issues : null, orig ? orig.lineSet : new Set());
  return { a: now.a, issues: fresh, orig };
}

/**
 * Synchronous checks (everything except the MDX compile).
 * @returns {{errors: Array<{rule,line,message,hint}>, warnings: Array<{rule,line,message,hint}>}}
 */
export function quickCheck(md, opts = {}) {
  return finish(quickInternal(md, opts).issues);
}

/* ─────────────────────────── MDX compile ─────────────────────────── */

let mdxModules = null;
async function loadMdx() {
  if (!mdxModules) {
    mdxModules = Promise.all([
      import('@mdx-js/mdx'),
      import('remark-gfm'),
      import('remark-directive'),
      import('remark-math'),
    ]).then(([mdx, gfm, directive, math]) => ({
      compile: mdx.compile,
      plugins: [gfm.default, directive.default, math.default],
    }));
    mdxModules.catch(() => { mdxModules = null; });
  }
  return mdxModules;
}

/** Prepares the text the way Docusaurus does before MDX sees it; keeps line numbers. */
export function prepareForMdx(md) {
  const a = analyse(md);
  return a.lines
    .map((l, i) => {
      const k = a.kinds[i];
      if (k === 'fm' || k === 'fm-delim') return '';
      if (k === 'code' || k === 'fence' || k === 'math') return l;
      let t = l;
      if (k === 'text') t = t.replace(/^( {0,3}#{1,6}\s.*?)\s*\{#[^}\s]+\}\s*$/, '$1');
      // Docusaurus mdx1Compat: HTML comments become MDX comments
      t = t.replace(/<!--/g, '{/*').replace(/-->/g, '*/}');
      return t;
    })
    .join('\n');
}

function explainMdx(reason) {
  const r = String(reason || '');
  let m;
  if ((m = /Unexpected character `(.+?)` \(U\+[0-9A-F]+\) before (?:local )?name/.exec(r))) {
    if (/note: to create a link/.test(r)) {
      return { msg: 'a web address is written inside < > brackets, which this site cannot read.', hint: 'Write the link as [text](https://...) instead of <https://...>.' };
    }
    return { msg: `"<${m[1] === ' ' ? ' ' : m[1]}" is read as the start of an HTML tag, which stops the page from building.`, hint: H.mdxLt };
  }
  if ((m = /Expected a closing tag for `<([^>]+)>`/.exec(r))) {
    return { msg: `the tag <${m[1]}> is opened but never closed.`, hint: m[1] === 'br' ? 'Write <br /> instead of <br>, or simply start a new paragraph.' : `Add the closing tag </${m[1].split(/\s/)[0]}> where the section ends, or remove <${m[1]}>. Tags that stand alone must end with />, like <img ... />.` };
  }
  if (/Unexpected closing slash `\/` in tag, expected an open tag first/.test(r) || /Unexpected closing tag/.test(r)) {
    return { msg: 'there is a closing tag (like </div>) without a matching opening tag.', hint: 'Remove the closing tag, or add the opening tag above it.' };
  }
  if (/expected a corresponding closing brace for `\{`/.test(r)) {
    return { msg: 'a curly bracket "{" is opened but never closed.', hint: H.mdxBrace };
  }
  if (/Could not parse expression with acorn/.test(r) || /Unexpected (?:content after )?expression/i.test(r)) {
    return { msg: 'the text inside curly brackets { } cannot be read by the site.', hint: H.mdxBrace };
  }
  if (/Unexpected end of file/.test(r) && /tag|attribute|name/.test(r)) {
    return { msg: 'a tag that starts with < is never finished with >.', hint: H.mdxLt };
  }
  if (/Unexpected character/.test(r) && /attribute|tag/.test(r)) {
    return { msg: 'an HTML tag on this line is written incorrectly.', hint: 'Check the < > tag on this line, or put the text in backticks if it is not meant to be a tag.' };
  }
  return { msg: `the page cannot be built: ${r.split('\n')[0]}`, hint: 'Look for <, >, { or } characters on this line and put them in backticks, or undo the last change on this line.' };
}

async function compileIssue(md) {
  const { compile, plugins } = await loadMdx();
  try {
    await compile(prepareForMdx(md), { remarkPlugins: plugins });
    return null;
  } catch (e) {
    const reason = String(e?.reason || e?.message || e);
    let line = e?.line ?? e?.place?.line ?? e?.place?.start?.line ?? null;
    const pm = /\((\d+):\d+-\d+:\d+\)/.exec(reason);
    if (!line && pm) line = Number(pm[1]);
    const { msg, hint } = explainMdx(reason);
    const lines = String(md).replace(/\r\n?/g, '\n').split('\n');
    const keyReason = reason.replace(/\(\d+:\d+(-\d+:\d+)?\)/g, '').replace(/\s+/g, ' ');
    return { ...issue('mdx-compile', 'error', line || 0, msg, hint, keyReason + '@' + (line ? lines[line - 1] : '')), _reason: keyReason };
  }
}

/**
 * Full check: quickCheck rules plus an MDX compile with the site's plugins.
 */
export async function checkMarkdown(md, { originalMd = '', path = '', knownPaths = null, referenceIds = null } = {}) {
  const opts = { originalMd, path, knownPaths, referenceIds };
  const q = quickInternal(md, opts);
  let issues = q.issues;
  if (!isMarkdownPath(path) || isSidebars(path)) return finish(issues);
  let comp = null;
  try {
    comp = await compileIssue(md);
  } catch (e) {
    // The compiler could not be loaded (offline chunk error): do not block on that.
    return finish([
      ...issues,
      issue('mdx-unavailable', 'warning', 0, 'the full syntax check could not run (the checker failed to load).', 'Check your internet connection and try again.', 'unavailable'),
    ]);
  }
  if (!comp) {
    // it compiles: the quick "<"/"{" heuristics were false alarms
    issues = issues.filter((x) => x.rule !== 'mdx-syntax');
  } else {
    let isNew = true;
    if (originalMd) {
      const before = await compileIssue(originalMd);
      if (before && before._reason === comp._reason) isNew = false;
    }
    issues = issues.filter((x) => !(x.rule === 'mdx-syntax' && x.line === comp.line));
    if (isNew) issues.push(comp);
  }
  return finish(issues);
}

export const __test = { analyse, findLinks, maskInline, explainMdx, ADMONITION_TYPES };
