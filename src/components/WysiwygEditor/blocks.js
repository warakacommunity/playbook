/**
 * Pure helpers for the visual editor's block cards (no window/document at import time).
 *
 *  - Generators: markdown SOURCE for every insertable block (code fence, callout, table, image,
 *    video, collapsible section, divider) and the inline citation.
 *  - Parsers: turn an existing card source (decodeSrc(data-md)) back into dialog fields.
 *    `generateFromFields(type, parseSource(src).fields)` reproduces `src` byte for byte for sources the
 *    editor itself writes (and for the usual docs/ formats); when it would not, the dialog keeps the
 *    original source unless the contributor actually changes a field.
 *  - Link / citation validation, the insert-menu catalogue, card chips and the model / dataset card
 *    skeletons (section headings of docs/templates/model-card.md and dataset-card.md, hardcoded).
 */

/* ── catalogues ───────────────────────────────────────────────────────── */

export const CODE_LANGS = ['python', 'json', 'text', 'bash', 'markdown', 'yaml', 'bibtex'];

export const CALLOUT_TYPES = [
  { id: 'keypoints', type: 'tip', label: 'Key points', defaultTitle: 'Key points', desc: 'Summary bullets at the top of a page' },
  { id: 'tip', type: 'tip', label: 'Tip', desc: 'A helpful suggestion' },
  { id: 'note', type: 'note', label: 'Note', desc: 'Extra information worth knowing' },
  { id: 'info', type: 'info', label: 'Info', desc: 'Background or context' },
  { id: 'warning', type: 'warning', label: 'Warning', desc: 'Something to be careful about' },
  { id: 'caution', type: 'caution', label: 'Caution', desc: 'A risk the reader should consider' },
  { id: 'danger', type: 'danger', label: 'Danger', desc: 'A serious risk or a mistake to avoid' },
];

/**
 * Insert menu / slash menu entries. `kind`: 'text' (turns into an editable block), 'card'
 * (opens a dialog and inserts a protected card), 'inline' (dialog, inserts at the cursor),
 * 'template' (inserts editable headings and placeholder paragraphs), 'direct' (inserted at once).
 */
export const INSERT_ITEMS = [
  { id: 'paragraph', label: 'Paragraph', desc: 'Plain text', kind: 'text', group: 'Text', icon: 'paragraph', color: 'slate', keywords: 'text p normal' },
  { id: 'h2', label: 'Heading 2', desc: 'Large section heading', kind: 'text', group: 'Text', icon: 'h2', color: 'green', keywords: 'heading title section h2' },
  { id: 'h3', label: 'Heading 3', desc: 'Medium sub-section heading', kind: 'text', group: 'Text', icon: 'h3', color: 'green', keywords: 'heading subheading h3' },
  { id: 'h4', label: 'Heading 4', desc: 'Small heading', kind: 'text', group: 'Text', icon: 'h4', color: 'green', keywords: 'heading h4' },
  { id: 'bullet', label: 'Bullet list', desc: 'A list with dots', kind: 'text', group: 'Text', icon: 'bullet', color: 'gold', keywords: 'list ul unordered bullets' },
  { id: 'numbered', label: 'Numbered list', desc: 'A list with 1, 2, 3', kind: 'text', group: 'Text', icon: 'numbered', color: 'gold', keywords: 'list ol ordered numbers steps' },
  { id: 'quote', label: 'Quote', desc: 'Quoted text, indented', kind: 'text', group: 'Text', icon: 'quote', color: 'slate', keywords: 'blockquote quotation' },
  { id: 'link', label: 'Link', desc: 'Link to a web page or another page', kind: 'inline', group: 'Text', icon: 'link', color: 'blue', keywords: 'url href hyperlink' },
  { id: 'citation', label: 'Citation', desc: 'Cite an entry of the references page', kind: 'inline', group: 'Text', icon: 'citation', color: 'blue', keywords: 'reference cite bibliography paper' },
  { id: 'callout', label: 'Callout box', desc: 'Key points, tip, note, warning…', kind: 'card', group: 'Blocks', icon: 'callout', color: 'orange', keywords: 'admonition tip note warning danger info key points box' },
  { id: 'code', label: 'Code block', desc: 'Program code with a language', kind: 'card', group: 'Blocks', icon: 'code', color: 'dark', keywords: 'code fence python json bash snippet' },
  { id: 'table', label: 'Table', desc: 'Rows and columns', kind: 'card', group: 'Blocks', icon: 'table', color: 'green', keywords: 'table grid rows columns' },
  { id: 'image', label: 'Image', desc: 'A picture with alt text and caption', kind: 'card', group: 'Blocks', icon: 'image', color: 'gold', keywords: 'picture figure photo img upload' },
  { id: 'video', label: 'Video', desc: 'YouTube, Vimeo or a video link', kind: 'card', group: 'Blocks', icon: 'video', color: 'orange', keywords: 'youtube vimeo movie' },
  { id: 'details', label: 'Collapsible section', desc: 'Hidden until the reader opens it', kind: 'card', group: 'Blocks', icon: 'details', color: 'slate', keywords: 'details summary collapse accordion' },
  { id: 'divider', label: 'Divider', desc: 'A horizontal line', kind: 'direct', group: 'Blocks', icon: 'divider', color: 'slate', keywords: 'hr rule line separator' },
  { id: 'modelcard', label: 'Model card', desc: 'Section headings of the model card template', kind: 'template', group: 'Templates', icon: 'template', color: 'green', keywords: 'model card template skeleton' },
  { id: 'datasetcard', label: 'Dataset card', desc: 'Section headings of the dataset card template', kind: 'template', group: 'Templates', icon: 'template', color: 'orange', keywords: 'dataset card template skeleton datasheet' },
];

export function filterItems(query, items = INSERT_ITEMS) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return items;
  return items.filter(it => `${it.label} ${it.keywords} ${it.id}`.toLowerCase().includes(q));
}

/* ── small text helpers ───────────────────────────────────────────────── */

const nl = s => String(s ?? '').replace(/\r\n?/g, '\n').replace(/ /g, ' ');
/** removes leading and trailing blank lines but keeps indentation of the first real line */
const trimBlankLines = s => nl(s).replace(/^(?:[ \t]*\n)+/, '').replace(/(?:\n[ \t]*)+$/, '').replace(/^[ \t]+$/, '');
const escHtml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Escapes characters that break MDX in prose: `{`, `}` and `<`. */
export function mdxSafeText(s) {
  return String(s ?? '').replace(/\\?([{}<])/g, '\\$1');
}

/* ── code block ───────────────────────────────────────────────────────── */

export function codeSource({ language = '', title = '', code = '' } = {}) {
  const lang = String(language).trim().replace(/\s+/g, '-');
  const t = String(title).trim().replace(/["\n]/g, '');
  const body = nl(code).replace(/\n+$/, '');
  const runs = body.match(/^ {0,3}`{3,}/gm) || [];
  const len = Math.max(3, ...runs.map(r => r.trim().length + 1));
  const fence = '`'.repeat(len);
  const info = lang + (t ? `${lang ? ' ' : ''}title="${t}"` : '');
  return `${fence}${info}\n${body ? body + '\n' : ''}${fence}`;
}

export function parseCodeSource(src) {
  const lines = nl(src).split('\n');
  const m = lines[0].match(/^[ \t]*(`{3,}|~{3,})(.*)$/);
  if (!m) return null;
  const info = m[2].trim();
  const title = (info.match(/title=(?:"([^"]*)"|'([^']*)'|(\S+))/) || []).slice(1).find(x => x != null) || '';
  const first = info.split(/\s+/)[0] || '';
  const language = /^title=/.test(first) ? '' : first;
  const close = new RegExp(`^[ \\t]*${m[1][0] === '`' ? '`' : '~'}{${m[1].length},}[ \\t]*$`);
  const end = lines.length > 1 && close.test(lines[lines.length - 1]) ? lines.length - 1 : lines.length;
  return { language, title, code: lines.slice(1, end).join('\n') };
}

/* ── callout (admonition) ─────────────────────────────────────────────── */

export function calloutSource({ kind = 'note', title = '', body = '', bullets = false } = {}) {
  const def = CALLOUT_TYPES.find(c => c.id === kind) || CALLOUT_TYPES.find(c => c.id === 'note');
  let t = String(title).replace(/[[\]\n]/g, '').trim();
  if (!t && def.defaultTitle) t = def.defaultTitle;
  let text = trimBlankLines(body);
  if (bullets) {
    text = text.split('\n').map(l => l.trim()).filter(Boolean)
      .map(l => (/^[-*+][ \t]/.test(l) ? '- ' + l.replace(/^[-*+][ \t]+/, '') : '- ' + l)).join('\n');
  }
  const head = `:::${def.type}${t ? `[${t}]` : ''}`;
  return text ? `${head}\n\n${text}\n\n:::` : `${head}\n\n:::`;
}

export function parseCalloutSource(src) {
  const lines = nl(src).split('\n');
  const m = lines[0].match(/^(:{3,})([A-Za-z][\w-]*)(?:\[([^\]]*)\])?[ \t]*$/);
  if (!m || m[1] !== ':::') return null;
  const type = m[2].toLowerCase();
  const title = m[3] || '';
  if (!CALLOUT_TYPES.some(c => c.type === type)) return null;
  const end = lines.length > 1 && /^[ \t]*:::[ \t]*$/.test(lines[lines.length - 1]) ? lines.length - 1 : lines.length;
  const inner = trimBlankLines(lines.slice(1, end).join('\n'));
  if (/^[ \t]*:::/m.test(inner)) return null; // nested directives: raw edit only
  const kind = type === 'tip' && title === 'Key points' ? 'keypoints' : type;
  const items = inner ? inner.split('\n') : [];
  const bullets = items.length > 0 && items.every(l => /^- \S/.test(l));
  return { kind, title, bullets, body: bullets ? items.map(l => l.slice(2)).join('\n') : inner };
}

/* ── table ────────────────────────────────────────────────────────────── */

export function escapeCell(c) {
  const s = nl(c).replace(/\n+/g, ' ').trim();
  let out = '';
  for (let k = 0; k < s.length; k++) {
    if (s[k] === '\\' && s[k + 1] === '|') { out += '\\|'; k++; continue; }
    out += s[k] === '|' ? '\\|' : s[k];
  }
  return out;
}

const ALIGN_DELIM = { left: ':---', right: '---:', center: ':---:' };

export function tableSource({ rows = [[]], align = [], header = true } = {}) {
  const cols = Math.max(1, ...rows.map(r => r.length));
  const line = r => '| ' + Array.from({ length: cols }, (_, k) => escapeCell(r[k] ?? '')).join(' | ') + ' |';
  const head = header ? rows[0] || [] : [];
  const body = header ? rows.slice(1) : rows;
  const delim = '|' + Array.from({ length: cols }, (_, k) => ALIGN_DELIM[align[k]] || '---').join('|') + '|';
  return [line(head), delim, ...body.map(line)].join('\n');
}

/** Splits a GFM table row on unescaped pipes (GFM splits even inside code spans). */
export function splitTableRow(line) {
  let t = line.trim();
  if (t.startsWith('|')) t = t.slice(1);
  if (t.endsWith('|') && !t.endsWith('\\|')) t = t.slice(0, -1);
  const cells = [];
  let cur = '';
  for (let k = 0; k < t.length; k++) {
    if (t[k] === '\\' && t[k + 1] === '|') { cur += '|'; k++; continue; }
    if (t[k] === '|') { cells.push(cur.trim()); cur = ''; continue; }
    cur += t[k];
  }
  cells.push(cur.trim());
  return cells;
}

export function parseTableSource(src) {
  const lines = nl(src).split('\n').filter(l => l.trim());
  if (lines.length < 2 || !/^[ \t]*\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/.test(lines[1])) return null;
  const head = splitTableRow(lines[0]);
  const align = splitTableRow(lines[1]).map(d => {
    const l = d.startsWith(':'), r = d.endsWith(':');
    return l && r ? 'center' : l ? 'left' : r ? 'right' : '';
  });
  const body = lines.slice(2).map(splitTableRow);
  const cols = Math.max(head.length, ...body.map(r => r.length));
  const pad = r => Array.from({ length: cols }, (_, k) => r[k] ?? '');
  const header = head.some(c => c !== '');
  return { header, align: pad(align), rows: header ? [pad(head), ...body.map(pad)] : body.map(pad) };
}

/* ── image ────────────────────────────────────────────────────────────── */

export function imageSource({ url = '', alt = '', caption = '' } = {}) {
  const a = String(alt).replace(/[[\]{}<>\n]/g, '').trim();
  const u = String(url).trim().replace(/ /g, '%20');
  const c = String(caption).replace(/\n+/g, ' ').trim().replace(/\*/g, '\\*');
  return `![${a}](${u})` + (c ? `\n\n*${mdxSafeText(c)}*` : '');
}

export function parseImageSource(src) {
  const m = nl(src).match(/^!\[([^\]]*)\]\(([^)\s]+)\)(?:\n\n\*((?:\\.|[^*\\])+)\*)?$/);
  if (!m) return null;
  return { url: m[2], alt: m[1], caption: (m[3] || '').replace(/\\([*{}<])/g, '$1') };
}

/* ── video ────────────────────────────────────────────────────────────── */

export function videoSource({ url = '' } = {}) {
  const u = String(url).trim();
  const yt = u.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  const vimeo = u.match(/vimeo\.com\/(?:video\/)?(\d+)/);
  if (yt) return `<iframe width="560" height="315" src="https://www.youtube.com/embed/${yt[1]}" frameBorder="0" allowFullScreen style={{maxWidth: '100%'}}></iframe>`;
  if (vimeo) return `<iframe width="560" height="315" src="https://player.vimeo.com/video/${vimeo[1]}" frameBorder="0" allowFullScreen style={{maxWidth: '100%'}}></iframe>`;
  return `<video src="${escHtml(u)}" controls style={{maxWidth: '100%', height: 'auto'}}></video>`;
}

export function parseVideoSource(src) {
  const m = nl(src).match(/^<(?:iframe|video)\b[^>]*\bsrc="([^"]+)"[^>]*>(?:<\/(?:iframe|video)>)?$/);
  if (!m) return null;
  const yt = m[1].match(/youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/);
  const vimeo = m[1].match(/player\.vimeo\.com\/video\/(\d+)/);
  const url = yt ? `https://www.youtube.com/watch?v=${yt[1]}` : vimeo ? `https://vimeo.com/${vimeo[1]}` : m[1].replace(/&amp;/g, '&');
  return { url };
}

/* ── collapsible section ──────────────────────────────────────────────── */

const escSummary = s => String(s).replace(/\n+/g, ' ').trim()
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\{/g, '&#123;').replace(/\}/g, '&#125;');
const unescSummary = s => String(s).replace(/&#123;/g, '{').replace(/&#125;/g, '}')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

export function detailsSource({ summary = '', body = '' } = {}) {
  const s = escSummary(summary) || 'Details';
  const b = trimBlankLines(body);
  return `<details>\n<summary>${s}</summary>\n\n${b ? b + '\n\n' : ''}</details>`;
}

export function parseDetailsSource(src) {
  const m = nl(src).match(/^<details>[ \t]*\n?[ \t]*<summary>([^<]*)<\/summary>([\s\S]*?)<\/details>[ \t]*$/);
  if (!m) return null;
  return { summary: unescSummary(m[1].trim()), body: trimBlankLines(m[2]) };
}

/* ── divider ──────────────────────────────────────────────────────────── */

export const DIVIDER_SOURCE = '---';

/* ── citation ─────────────────────────────────────────────────────────── */

/** Relative path from a page (e.g. "docs/asr/index.md") to docs/references.md. */
export function refPathFor(pagePath) {
  if (!pagePath) return '../references.md';
  let p = String(pagePath).replace(/\\/g, '/').replace(/^\/+/, '');
  const cur = p.match(/docusaurus-plugin-content-docs\/current\/(.*)$/);
  if (cur) p = cur[1];
  else p = p.replace(/^docs\//, '');
  const depth = p.split('/').length - 1;
  return depth > 0 ? '../'.repeat(depth) + 'references.md' : './references.md';
}

export const REF_ID_RE = /^[a-z0-9][a-z0-9-]*$/;

export function citationAuthors({ surname = '', second = '', etAl = false } = {}) {
  const a = String(surname).trim();
  const b = String(second).trim();
  if (etAl) return `${a} et al.`;
  return b ? `${a} and ${b}` : a;
}

export function validateCitation({ surname = '', year = '', id = '' } = {}, referenceIds = null) {
  const errors = {};
  const warnings = {};
  if (!String(surname).trim()) errors.surname = 'Type the surname of the first author.';
  else if (/[[\]()<>{}|*_`]/.test(surname)) errors.surname = 'Use letters only (no brackets or symbols).';
  if (!/^(\d{4}[a-z]?|n\.d\.)$/.test(String(year).trim())) errors.year = 'Use a 4-digit year, such as 2023 or 2023a.';
  const i = String(id).trim();
  if (!i) errors.id = 'Type the reference id (the part after # in references.md).';
  else if (!REF_ID_RE.test(i)) errors.id = 'Use only lowercase letters, digits and hyphens, such as chen-2015-coco.';
  else if (referenceIds && !new Set(referenceIds).has(i)) warnings.id = `No reference with the id "${i}" was found in references.md. Check the spelling, or add the reference first.`;
  return { errors, warnings, ok: Object.keys(errors).length === 0 };
}

export function suggestRefId(surname, year) {
  const s = String(surname).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const y = String(year).trim().toLowerCase();
  return s && y ? `${s}-${y}` : s;
}

/** `([Surname et al., 2021](../references.md#id))` */
export function citationMarkdown(fields, refPath = '../references.md') {
  return `([${citationAuthors(fields)}, ${String(fields.year).trim()}](${refPath}#${String(fields.id).trim()}))`;
}

/** HTML for the editor: plain parentheses around a link (serialises to citationMarkdown). */
export function citationHtml(fields, refPath = '../references.md') {
  return `(<a href="${escHtml(`${refPath}#${String(fields.id).trim()}`)}">${escHtml(`${citationAuthors(fields)}, ${String(fields.year).trim()}`)}</a>)`;
}

/* ── link validation ──────────────────────────────────────────────────── */

function balanced(u) {
  let d = 0;
  for (const c of u) {
    if (c === '(') d++;
    else if (c === ')') { d--; if (d < 0) return false; }
  }
  return d === 0;
}

/** Removes brackets, quotes and parentheses wrapped around an address, e.g. `((url))` → `url`. */
export function stripLinkWrappers(raw) {
  let u = String(raw ?? '').trim();
  for (let guard = 0; guard < 10; guard++) {
    const before = u;
    if ((u.startsWith('(') && u.endsWith(')')) || (u.startsWith('[') && u.endsWith(']')) || (u.startsWith('<') && u.endsWith('>')) || (/^["'`]/.test(u) && u.endsWith(u[0]))) {
      u = u.slice(1, -1).trim();
    }
    if (/^[([<]/.test(u)) u = u.slice(1).trim();
    while (/[)\]>]$/.test(u) && !(u.endsWith(')') && balanced(u))) u = u.slice(0, -1).trim();
    if (u === before) break;
  }
  return u;
}

/**
 * Checks a link address typed by a contributor.
 * → { level: 'ok' | 'warn' | 'error', message, fix?, text? }
 * `fix` is a corrected address the dialog offers with one click.
 */
export function validateUrl(raw) {
  const url = String(raw ?? '').replace(/ /g, ' ').trim();
  if (!url) return { level: 'error', message: 'Type or paste the address of the page you want to link to.' };
  const md = url.match(/^\[([^\]]*)\]\(([\s\S]*)\)$/);
  if (md) {
    return { level: 'error', message: 'This looks like a whole Markdown link. Put only the address here, without [text] and brackets.', fix: stripLinkWrappers(md[2]), text: md[1] };
  }
  const stripped = stripLinkWrappers(url);
  if (stripped !== url) {
    return { level: 'error', message: 'Remove the brackets or quotes around the address.', fix: stripped };
  }
  if (/\s/.test(url)) {
    return { level: 'error', message: 'A link address cannot contain spaces.', fix: url.replace(/\s+/g, '%20') };
  }
  if (/^(javascript|data|vbscript):/i.test(url)) return { level: 'error', message: 'This kind of address is not allowed in a link.' };
  if (/[<>{}]/.test(url)) return { level: 'error', message: 'The address contains < > { or }, which break the page. Remove them.' };
  if (/^https?:\/\/[^/\s?#]+\.[^/\s?#]+/i.test(url) || /^https?:\/\/localhost/i.test(url)) {
    if (/[.,;:]$/.test(url)) return { level: 'warn', message: 'The address ends with a punctuation mark. Check that it belongs to the address.', fix: url.replace(/[.,;:]+$/, '') };
    return { level: 'ok', message: 'Web address' };
  }
  if (/^mailto:[^@\s]+@[^@\s]+$/i.test(url)) return { level: 'ok', message: 'E-mail address' };
  if (/^\.\.?\//.test(url)) return { level: 'ok', message: 'Link to another page of the playbook' };
  if (/^#[A-Za-z0-9_-]+$/.test(url)) return { level: 'ok', message: 'Link to a heading on this page' };
  if (/^#/.test(url)) return { level: 'error', message: 'A heading anchor contains only letters, digits, hyphens and underscores, such as #key-points.' };
  if (/^https?:/i.test(url)) return { level: 'error', message: 'This web address is incomplete. It should look like https://example.org/page.' };
  if (/^www\./i.test(url) || /^[\w-]+(\.[\w-]+)*\.(org|com|net|edu|io|ai|gov|int|africa|[a-z]{2})(\/|$)/i.test(url) && !/\.mdx?(#|$)/i.test(url)) {
    return { level: 'warn', message: 'Web addresses should start with https://.', fix: 'https://' + url };
  }
  if (/^\//.test(url)) return { level: 'warn', message: 'Links that start with / depend on the site address. Prefer a relative link such as ../folder/page.md.' };
  if (/^[\w-]+\.mdx?(#[\w-]+)?$/i.test(url)) return { level: 'warn', message: 'For a page in the same folder, start the address with ./', fix: './' + url };
  return { level: 'warn', message: 'This is not a web address (https://…), a relative page path (./ or ../) or a heading anchor (#…). Check it before saving.' };
}

/* ── card chips / dialog routing ──────────────────────────────────────── */

const cap = s => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const short = (s, n = 36) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

/** Which dialog edits a card, its parsed fields, and the chip text shown on the card. */
export function describeCard(kind, src) {
  const s = nl(src);
  if (kind === 'code') {
    const f = parseCodeSource(s);
    if (f) return { type: 'code', fields: codeFields(f), chip: `Code · ${f.language || 'plain'}${f.title ? ' · ' + short(f.title, 24) : ''}` };
  }
  if (kind === 'admonition') {
    const f = parseCalloutSource(s);
    if (f) {
      const def = CALLOUT_TYPES.find(c => c.id === f.kind);
      return { type: 'callout', fields: f, chip: `Callout · ${short(f.title || def.label)}` };
    }
    const m = s.match(/^:{3,}(\w+)/);
    return { type: 'raw', fields: { source: s }, chip: `Callout · ${cap(m ? m[1] : 'box')}` };
  }
  if (kind === 'table') {
    const f = parseTableSource(s);
    if (f) {
      const body = f.header ? f.rows.length - 1 : f.rows.length;
      return { type: 'table', fields: f, chip: `Table ${body}×${f.rows[0] ? f.rows[0].length : 0}` };
    }
  }
  if (kind === 'details') {
    const f = parseDetailsSource(s);
    if (f) return { type: 'details', fields: f, chip: `Collapsible · ${short(f.summary)}` };
    return { type: 'raw', fields: { source: s }, chip: 'Collapsible section' };
  }
  if (s.trim() === '---' || s.trim() === '***' || s.trim() === '___') return { type: 'divider', fields: {}, chip: 'Divider' };
  const img = parseImageSource(s);
  if (img) return { type: 'image', fields: img, chip: `Image · ${short(img.alt || 'no alt text')}` };
  const vid = parseVideoSource(s);
  if (vid) return { type: 'video', fields: vid, chip: 'Video' };
  const label = { html: 'HTML / component', math: 'Math', import: 'Import / export', table: 'Table', code: 'Code' }[kind] || 'Protected block';
  return { type: 'raw', fields: { source: s }, chip: label };
}

function codeFields(f) {
  const known = CODE_LANGS.includes(f.language);
  return { lang: known || !f.language ? f.language : 'other', otherLang: known ? '' : f.language, title: f.title, code: f.code };
}

/** Builds markdown source from dialog fields. */
export function generateFromFields(type, f) {
  switch (type) {
    case 'code': return codeSource({ language: f.lang === 'other' ? f.otherLang : f.lang, title: f.title, code: f.code });
    case 'callout': return calloutSource(f);
    case 'table': return tableSource(f);
    case 'image': return imageSource(f);
    case 'video': return videoSource(f);
    case 'details': return detailsSource(f);
    case 'divider': return DIVIDER_SOURCE;
    case 'raw': return nl(f.source).replace(/\n+$/, '');
    default: return '';
  }
}

export function emptyFields(type) {
  switch (type) {
    case 'code': return { lang: 'python', otherLang: '', title: '', code: '' };
    case 'callout': return { kind: 'keypoints', title: 'Key points', body: '', bullets: true };
    case 'table': return { header: true, align: ['', '', ''], rows: [['', '', ''], ['', '', ''], ['', '', '']] };
    case 'image': return { url: '', alt: '', caption: '' };
    case 'video': return { url: '' };
    case 'details': return { summary: '', body: '' };
    case 'citation': return { surname: '', second: '', etAl: true, year: '', id: '' };
    case 'raw': return { source: '' };
    default: return {};
  }
}

/* ── templates (skeletons) ────────────────────────────────────────────── */

/** Compact skeletons of docs/templates/model-card.md and dataset-card.md (section headings). */
export const SKELETONS = {
  modelcard: [
    ['h2', 'Model card: model name'],
    ['p', 'One sentence: what the model does, for which languages, and who maintains it.'],
    ['h3', '1. Model details'],
    ['p', 'Developers, version, date, architecture, base model, licence.'],
    ['h3', '2. Intended use'],
    ['p', 'Primary uses, intended users, and uses that are out of scope.'],
    ['h3', '3. Training data'],
    ['p', 'Datasets (link their dataset cards), languages, scripts and size.'],
    ['h3', '4. Evaluation'],
    ['p', 'Test sets, metrics and results per language; human evaluation; code-switched and script-variant results.'],
    ['h3', '5. Deployment realism'],
    ['p', 'Target device tier, latency and throughput, quantisation, offline behaviour.'],
    ['h3', '6. Limitations and known failure modes'],
    ['p', 'Where the model fails, with examples.'],
    ['h3', '7. Ethical considerations'],
    ['p', 'Risks, affected communities and mitigations.'],
    ['h3', '8. Reproducibility'],
    ['p', 'Code, configuration, seeds and compute used.'],
    ['h3', '9. Distribution'],
    ['p', 'Where the model is published and under which licence.'],
    ['h3', '10. Maintenance'],
    ['p', 'Who maintains the model and how to report problems.'],
    ['h3', '11. Citation'],
    ['p', 'How to cite the model.'],
  ],
  datasetcard: [
    ['h2', 'Dataset card: dataset name'],
    ['p', 'One sentence: what the dataset contains, for which languages, and who maintains it.'],
    ['h3', '1. Motivation'],
    ['p', 'Why the dataset was created and who funded it.'],
    ['h3', '2. Composition'],
    ['p', 'What one record is, how many records, languages, scripts, dialects and label set.'],
    ['h3', '3. Collection process'],
    ['p', 'Sources, consent, speakers or writers, and the African-context details of collection.'],
    ['h3', '4. Preprocessing, cleaning, labelling'],
    ['p', 'Preprocessing steps, labelling tool and agreement, review, annotators and released labels.'],
    ['h3', '5. Uses'],
    ['p', 'Intended uses and uses to avoid.'],
    ['h3', '6. Distribution'],
    ['p', 'Where the dataset is published, licence and access conditions.'],
    ['h3', '7. Maintenance'],
    ['p', 'Who maintains the dataset, versioning and how to report problems.'],
    ['h3', '8. Ethical review'],
    ['p', 'Ethics approval, risks and mitigations.'],
    ['h3', '9. Citation'],
    ['p', 'How to cite the dataset.'],
  ],
};

export function skeletonHtml(id) {
  return (SKELETONS[id] || []).map(([tag, text]) => `<${tag}>${escHtml(text)}</${tag}>`).join('');
}

export function skeletonMarkdown(id) {
  return (SKELETONS[id] || []).map(([tag, text]) => (tag === 'p' ? text : '#'.repeat(+tag[1]) + ' ' + text)).join('\n\n');
}
