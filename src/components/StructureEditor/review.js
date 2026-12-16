/**
 * Review step of the Contribute editor: everything between "Submit" and the pull request.
 *
 * Pure logic (no React, no window access at import time) so it is unit-tested and shared by
 * StructureEditor and EditModal.
 *
 *  - prepareReview(changes, deps) -> ReviewFile[]
 *      For each pending change, read the LATEST version of the file on main (tree snapshot +
 *      immutable blobs) and decide what would be committed:
 *        * unchanged on main since it was opened -> commit our text,
 *        * changed on main -> merge3(base, ours, latest); clean -> commit the merged text and
 *          show "updated on GitHub" notice; conflicts -> blocked,
 *        * a new page whose path now exists -> blocked,
 *        * a page removed on main meanwhile -> blocked,
 *        * delete -> only if the sha still matches (otherwise blocked).
 *  - checkReviewFile(file, ctx) -> { errors, warnings } from mdCheck.checkMarkdown.
 *  - reviewSummary(files) -> what the footer says and whether "Create pull request" is enabled.
 *  - commitChanges(files, opts) -> the list for createStructurePR (final text + expectSha guard).
 *  - Front matter helpers for problems 11 and 16: ensureLastUpdate, addCoAuthor, keepAuthor.
 *
 * ReviewFile = {
 *   path, op: 'upsert'|'delete', kind: 'text'|'binary'|'delete',
 *   isNew, before, after, latest: { exists, text, sha } | null, ours, base,
 *   expectSha,          // blob sha (or null = must not exist) handed to createStructurePR
 *   notice: null | 'merged' | 'unverified' | 'author-kept' | 'already-deleted',
 *   block: null | { kind: 'conflict'|'exists'|'missing'|'changed'|'stale-legacy'|'fetch-failed', regions? },
 *   check: null | { errors, warnings }, checking: boolean, noop: boolean,
 * }
 */
import { merge3, diffLines, stats } from '../../utils/lineDiff';

/* ── small helpers ──────────────────────────────────────────────────────── */

/** Small content fingerprint (kept for pending entries saved by older editor versions). */
export function fingerprint(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return `${text.length}-${h.toString(36)}`;
}

/** Today's date in the contributor's time zone, YYYY-MM-DD. */
export function todayISO(d = new Date()) {
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const isMarkdown = p => /\.mdx?$/i.test(p || '');
export const isDocsPage = p => /^docs\/.+\.mdx?$/i.test(p || '');
const isSidebars = p => /(^|\/)sidebars\.(js|ts|mjs|cjs)$/.test(p || '');

/** Anchor ids of the reference headings ("### Surname (2020) {#surname-2020}"). */
export function referenceIdsFrom(md) {
  const ids = new Set();
  const re = /^ {0,3}#{1,6}[ \t].*?\{#([^}\s]+)\}[ \t]*$/gm;
  let m;
  while ((m = re.exec(String(md || '')))) ids.add(m[1]);
  return ids;
}

/* ── front matter: last_update / author ─────────────────────────────────── */

const FM_RE = /^---\n([\s\S]*?)\n---(?=\n|$)/;

function yamlValue(v) {
  const s = String(v);
  return /^[\s"'`@%&*!|>{}[\],#?-]|[:#]\s|\s$|^$/.test(s) ? JSON.stringify(s) : s;
}

function unquote(v) {
  const t = String(v).trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) return t.slice(1, -1);
  return t;
}

/** Locates the last_update block: { fmStart, lines, at, end, date, author } or null when no front matter. */
function lastUpdateInfo(md) {
  const m = FM_RE.exec(md);
  if (!m) return null;
  const lines = m[1].split('\n');
  const at = lines.findIndex(l => /^last_update\s*:/.test(l));
  const info = { body: m[1], lines, at, end: at, date: null, author: null, dateLine: -1, authorLine: -1 };
  if (at >= 0) {
    let k = at + 1;
    for (; k < lines.length && /^[ \t]+\S/.test(lines[k]); k++) {
      const c = /^([ \t]+)(date|author)\s*:\s*(.*)$/.exec(lines[k]);
      if (c && c[2] === 'date') { info.date = c[3]; info.dateLine = k; }
      if (c && c[2] === 'author') { info.author = c[3]; info.authorLine = k; }
    }
    info.end = k; // exclusive
  }
  return info;
}

function replaceFrontmatter(md, lines) {
  return md.replace(FM_RE, `---\n${lines.join('\n')}\n---`);
}

/** The author value of last_update (unquoted), or null. */
export function authorOf(md) {
  const info = lastUpdateInfo(String(md || ''));
  return info && info.author != null ? unquote(info.author) : null;
}

/**
 * Problem 11: a NEW page gets `last_update: { date, author }` (the contributor). Fills in what
 * is missing and never changes values that are already there. Adds front matter when absent.
 */
export function ensureLastUpdate(md, { date, author }) {
  const text = String(md ?? '');
  const info = lastUpdateInfo(text);
  const dateLine = `  date: ${date}`;
  const authorLine = `  author: ${yamlValue(author)}`;
  if (!info) return `---\nlast_update:\n${dateLine}\n${authorLine}\n---\n\n${text.replace(/^\n+/, '')}`;
  const lines = info.lines.slice();
  if (info.at < 0) {
    lines.push('last_update:', dateLine, authorLine);
    return replaceFrontmatter(text, lines);
  }
  const add = [];
  if (info.dateLine < 0 || !unquote(info.date)) {
    if (info.dateLine >= 0) lines[info.dateLine] = dateLine; else add.push(dateLine);
  }
  if (info.authorLine < 0 || !unquote(info.author)) {
    if (info.authorLine >= 0) lines[info.authorLine] = authorLine; else add.push(authorLine);
  }
  if (!add.length && lines.every((l, i) => l === info.lines[i])) return text;
  lines.splice(info.end, 0, ...add);
  return replaceFrontmatter(text, lines);
}

/** Sets the author value (used to undo accidental author edits on existing pages). */
function setAuthor(md, rawValue) {
  const info = lastUpdateInfo(md);
  if (!info) return md;
  const lines = info.lines.slice();
  if (info.authorLine >= 0) {
    lines[info.authorLine] = lines[info.authorLine].replace(/^([ \t]+author\s*:\s*).*$/, `$1${rawValue}`);
  } else if (info.at >= 0) {
    lines.splice(info.end, 0, `  author: ${rawValue}`);
  } else {
    lines.push('last_update:', `  author: ${rawValue}`);
  }
  return replaceFrontmatter(md, lines);
}

/**
 * Problem 11: never change the author of an existing page. Returns `final` with the author
 * value from `latest` put back when the contributor changed or removed it.
 */
export function keepAuthor(final, latest) {
  const li = lastUpdateInfo(String(latest || ''));
  if (!li || li.author == null) return final;
  const fi = lastUpdateInfo(String(final || ''));
  if (!fi) return final; // front matter removed entirely: the checker reports that
  if (fi.author != null && unquote(fi.author) === unquote(li.author)) return final;
  return setAuthor(final, li.author.trim());
}

/** True when `name` is already one of the comma-separated authors. */
export function hasAuthor(md, name) {
  const a = authorOf(md);
  if (!a || !name) return false;
  const n = String(name).trim().toLowerCase();
  return a.split(',').some(x => x.trim().toLowerCase() === n);
}

/** "I made a substantial addition": appends ", Name" to the existing author line. */
export function addCoAuthor(md, name) {
  const text = String(md ?? '');
  const info = lastUpdateInfo(text);
  if (!info || info.authorLine < 0 || !name || hasAuthor(text, name)) return text;
  const lines = info.lines.slice();
  const raw = info.author.trim();
  const quoted = /^(["'])(.*)\1$/.exec(raw);
  const value = quoted ? `${quoted[1]}${quoted[2]}, ${name}${quoted[1]}` : yamlValue(`${raw}, ${name}`);
  lines[info.authorLine] = lines[info.authorLine].replace(/^([ \t]+author\s*:\s*).*$/, `$1${value}`);
  return replaceFrontmatter(text, lines);
}

/* ── resolving one pending change against the latest main ───────────────── */

/**
 * Decides what would be committed for one change. `latest` = { exists, text, sha } (text may be
 * null for binary files), or null when it could not be read.
 * Pure: exported for tests.
 */
export function resolveChange(path, change, latest, { author = '', date = todayISO() } = {}) {
  const f = {
    path, op: change.op, isNew: !!change.isNew, base: typeof change.base === 'string' ? change.base : null,
    ours: change.op === 'delete' ? '' : change.content, latest,
    kind: change.op === 'delete' ? 'delete' : change.encoding === 'base64' ? 'binary' : 'text',
    before: '', after: '', expectSha: undefined, notice: null, block: null,
    check: null, checking: false, noop: false,
  };
  if (f.kind === 'binary') {
    f.after = null;
    return f;
  }
  if (!latest) {
    f.block = { kind: 'fetch-failed' };
    return f;
  }

  if (f.kind === 'delete') {
    if (!latest.exists) { f.notice = 'already-deleted'; f.noop = true; return f; }
    f.before = latest.text ?? '';
    f.after = '';
    if (change.baseSha && change.baseSha !== latest.sha) { f.block = { kind: 'changed' }; return f; }
    f.expectSha = latest.sha; // delete exactly what was reviewed
    return f;
  }

  // text upsert
  let final = change.content;
  if (f.isNew || (!latest.exists && f.base === null && !change.baseHash)) {
    if (latest.exists) { f.block = { kind: 'exists' }; f.before = latest.text; f.after = change.content; return f; }
    f.isNew = true;
    if (isDocsPage(path) && author) final = ensureLastUpdate(final, { date, author });
    f.before = '';
    f.after = final;
    f.expectSha = null;
    return f;
  }
  if (!latest.exists) {
    // It existed when it was opened (base) but is gone now: removed or renamed meanwhile.
    f.block = { kind: 'missing' };
    f.before = f.base || '';
    f.after = change.content;
    return f;
  }

  f.before = latest.text;
  f.expectSha = latest.sha;
  if (f.base !== null) {
    const same = (change.baseSha && change.baseSha === latest.sha) || f.base === latest.text;
    if (!same) {
      const r = merge3(f.base, change.content, latest.text);
      if (r.conflicts) {
        f.block = { kind: 'conflict', regions: r.conflictRegions };
        f.after = change.content;
        f.expectSha = undefined;
        return f;
      }
      final = r.merged;
      f.notice = 'merged';
    }
  } else if (change.baseHash) {
    // Saved by an older editor version: only a fingerprint of the original is known.
    if (fingerprint(latest.text) !== change.baseHash) {
      f.block = { kind: 'stale-legacy' };
      f.after = change.content;
      f.expectSha = undefined;
      return f;
    }
  } else {
    f.notice = 'unverified';
  }
  if (isMarkdown(path)) {
    const kept = keepAuthor(final, latest.text);
    if (kept !== final) { final = kept; f.authorKept = true; }
  }
  f.after = final;
  f.noop = final === latest.text;
  return f;
}

/**
 * Builds the review for every pending change.
 * deps = { snapshot: { shas: Map, paths }, readBlob(sha) -> Promise<string>, author, date }
 */
export async function prepareReview(changes, { snapshot, readBlob, author = '', date = todayISO() }) {
  const entries = Object.entries(changes || {});
  return Promise.all(entries.map(async ([path, change]) => {
    const sha = snapshot.shas.get(path) ?? null;
    let latest;
    if (change.encoding === 'base64') latest = { exists: !!sha, text: null, sha };
    else if (!sha) latest = { exists: false, text: '', sha: null };
    else if (change.baseSha === sha && typeof change.base === 'string') latest = { exists: true, text: change.base, sha };
    else {
      try {
        latest = { exists: true, text: await readBlob(sha), sha };
      } catch {
        latest = null;
      }
    }
    return resolveChange(path, change, latest, { author, date });
  }));
}

/** Paths that will exist after the PR: current files + pending upserts − pending deletes. */
export function knownPathsAfter(snapshotPaths, files) {
  const known = new Set(snapshotPaths || []);
  for (const f of files) {
    if (f.op === 'delete') known.delete(f.path);
    else known.add(f.path);
  }
  return known;
}

/** Runs the checker on a file's final text. ctx = { check, knownPaths, referenceIds } */
export async function checkReviewFile(file, { check, knownPaths = null, referenceIds = null }) {
  if (file.kind !== 'text' || file.block) return { errors: [], warnings: [] };
  if (/\.json$/i.test(file.path)) {
    try {
      JSON.parse(file.after);
      return { errors: [], warnings: [] };
    } catch (e) {
      return {
        errors: [{ rule: 'json', line: 0, message: `This settings file is not valid JSON (${e.message}).`, hint: 'Undo the change to this file and try again.' }],
        warnings: [],
      };
    }
  }
  if (!isMarkdown(file.path) && !isSidebars(file.path)) return { errors: [], warnings: [] };
  const inDocs = /^(docs|i18n)\//.test(file.path) || isSidebars(file.path);
  try {
    return await check(file.after, {
      originalMd: file.isNew ? '' : file.before,
      path: file.path,
      knownPaths: inDocs ? knownPaths : null,
      referenceIds: inDocs ? referenceIds : null,
    });
  } catch (e) {
    return {
      errors: [],
      warnings: [{ rule: 'checker', line: 0, message: 'This page could not be fully checked.', hint: String(e?.message || e) }],
    };
  }
}

/** The final text that will be committed, after the optional co-author tick. */
export function finalText(file, { coAuthor = {}, name = '' } = {}) {
  if (file.kind !== 'text') return file.after;
  return coAuthor[file.path] ? addCoAuthor(file.after, name) : file.after;
}

/** Can this file get the "add me as co-author" tick? */
export function canCoAuthor(file, name) {
  return file.kind === 'text' && !file.isNew && !file.block && !file.noop && isDocsPage(file.path)
    && authorOf(file.after) != null && !!name && !hasAuthor(file.after, name);
}

/**
 * Footer state. Problems = checker errors + blocked files. Warnings never block.
 * @returns {{ loading, checking, problems, warnings, files, canSubmit, message }}
 */
export function reviewSummary(files, { loading = false, error = '' } = {}) {
  if (loading) return { loading: true, checking: true, problems: 0, warnings: 0, canSubmit: false, message: 'Getting the latest version of your pages from GitHub…' };
  if (error) return { loading: false, checking: false, problems: 1, warnings: 0, canSubmit: false, message: error };
  const list = files || [];
  const checking = list.some(f => f.checking || (f.kind === 'text' && !f.block && !f.check));
  const problems = list.reduce((n, f) => n + (f.block ? 1 : 0) + (f.check?.errors?.length || 0), 0);
  const warnings = list.reduce((n, f) => n + (f.check?.warnings?.length || 0), 0);
  const sendable = list.some(f => !f.noop);
  let message;
  if (checking) message = 'Checking your changes…';
  else if (problems) message = `${problems} problem${problems === 1 ? '' : 's'} to fix before you can submit`;
  else if (!sendable) message = 'There are no differences to send.';
  else message = warnings ? `All checks passed (${warnings} suggestion${warnings === 1 ? '' : 's'} you may want to look at)` : 'All checks passed';
  return { loading: false, checking, problems, warnings, canSubmit: !checking && !problems && sendable, message };
}

/** Changes for createStructurePR: final texts with the stale-base guard. */
export function commitChanges(files, opts = {}) {
  return files
    .filter(f => !f.noop && !f.block)
    .map(f => {
      if (f.kind === 'delete') return { path: f.path, op: 'delete', expectSha: f.expectSha };
      if (f.kind === 'binary') return { path: f.path, op: 'upsert', content: f.ours, encoding: 'base64' };
      return { path: f.path, op: 'upsert', content: finalText(f, opts), expectSha: f.expectSha };
    });
}

/** +N −M for one file (null for images). */
export function fileStats(file, opts = {}) {
  if (file.kind === 'binary') return null;
  return stats(diffLines(file.before || '', file.kind === 'delete' ? '' : finalText(file, opts) || ''));
}

/** Pull request body: who, the files with +N −M, and the check result. */
export function buildPrBody(files, { username = '', coAuthor = {}, name = '' } = {}) {
  const sent = files.filter(f => !f.noop && !f.block);
  const lines = sent.map(f => {
    if (f.kind === 'binary') return `- \`${f.path}\` (image)`;
    const s = fileStats(f, { coAuthor, name });
    const tag = f.kind === 'delete' ? ' (deleted)' : f.isNew ? ' (new)' : '';
    const merged = f.notice === 'merged' ? ', combined with a newer version on main' : '';
    return `- \`${f.path}\`${tag}: +${s.added} −${s.removed}${merged}`;
  });
  const warnings = sent.reduce((n, f) => n + (f.check?.warnings?.length || 0), 0);
  return [
    `Community-suggested playbook changes${username ? ` by @${username}` : ''}.`,
    '',
    '**Files changed:**',
    ...lines,
    '',
    `Checked in the editor: no syntax errors${warnings ? ` (${warnings} warning${warnings === 1 ? '' : 's'} shown to the contributor)` : ''}.`,
    '',
    '_Submitted via the Contribute editor._',
  ].join('\n');
}

/**
 * "Start again from the latest version": the newest text with every non-clashing edit of the
 * contributor re-applied; clashing regions keep the version on GitHub.
 */
export function reapplyOnLatest(file) {
  const latest = file.latest?.text ?? '';
  if (file.block?.kind !== 'conflict' || file.base === null) return latest;
  return merge3(file.base, latest, file.ours).merged;
}
