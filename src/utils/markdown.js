/**
 * Shared markdown / frontmatter utilities used by EditModal, WysiwygEditor, and StructureEditor.
 */

import { renderInline, renderMarkdown, serializeHtml, serializeBody } from './mdBlocks.js';

export { encodeSrc, decodeSrc, renderCard, joinPage } from './mdBlocks.js';

/**
 * Splits `---` front matter from the body. The blank lines that follow the closing `---` belong to
 * `frontmatter`, so `frontmatter + htmlToMd(mdToHtml(content)) + '\n'` rebuilds the file exactly
 * (see src/utils/mdBlocks.js).
 */
export function splitFrontmatter(md) {
  if (String(md).charCodeAt(0) === 0xfeff) {
    // A byte-order mark (Windows editors) stays in front of everything, untouched.
    const r = splitFrontmatter(String(md).slice(1));
    return { frontmatter: '﻿' + r.frontmatter, content: r.content };
  }
  const m = String(md).match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return { frontmatter: '', content: md };
  let fm = `---\n${m[1]}\n---\n`;
  let content = m[2];
  if (!String(md).startsWith(fm)) return { frontmatter: fm, content }; // "---" at EOF without newline
  const lead = content.match(/^(?:[ \t]*\n)+/);
  if (lead && content.slice(lead[0].length).trim()) {
    fm += lead[0];
    content = content.slice(lead[0].length);
  }
  return { frontmatter: fm, content };
}

/**
 * Text of an uploaded file, ready to become a page: Windows line endings (CRLF / CR) become "\n"
 * and a leading byte-order mark is dropped (the editor and the checker work line by line on "\n").
 */
export function uploadText(text) {
  return String(text ?? '').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
}

export function slugify(str) {
  return String(str).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50);
}

export function setFrontmatterField(content, key, value) {
  const m = content.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (m) {
    const raw = m[1];
    const body = m[2];
    const newRaw = raw.match(new RegExp(`^${key}:`, 'm'))
      ? raw.replace(new RegExp(`^${key}:.*`, 'm'), `${key}: ${value}`)
      : `${raw}\n${key}: ${value}`;
    return `---\n${newRaw}\n---\n${body}`;
  }
  return `---\n${key}: ${value}\n---\n\n${content}`;
}

/** Renders inline markdown (one paragraph's text) to safe HTML. */
export function inlineMd(text) {
  return renderInline(String(text ?? ''));
}

/**
 * Markdown body -> editor HTML. Every top-level element carries its original source (data-md) and
 * the whitespace after it (data-gap); constructs the editor cannot edit become protected cards.
 */
export function mdToHtml(md) {
  return renderMarkdown(String(md ?? ''));
}

/**
 * Editor HTML -> markdown body. Cards and untouched blocks are written back byte for byte; only
 * edited or new blocks are serialised.
 */
export function htmlToMd(html) {
  // Remove empty anchor tags (id-only anchors from Word documents)
  const cleaned = String(html ?? '').replace(/<a\s+id="[^"]*">\s*<\/a>/g, '');
  return serializeHtml(cleaned);
}

/**
 * Editor HTML -> the exact page body, including the page's original trailing newline(s).
 * Save with joinPage(frontmatter, htmlToMdBody(html)) (byte-identical for every unedited page).
 */
export function htmlToMdBody(html) {
  const cleaned = String(html ?? '').replace(/<a\s+id="[^"]*">\s*<\/a>/g, '');
  return serializeBody(cleaned);
}

/* ── Embedded image extraction ───────────────────────────────────────── */

// Per-chapter co-located image folder (matches the repo convention: docs/<chapter>/images/).
export const IMAGE_DIR = 'images';

const IMG_EXT_BY_TYPE = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/bmp': 'bmp',
  'image/x-icon': 'ico',
  'image/avif': 'avif',
};

/** Maps a data-URI content type to a sensible file extension. */
function extForContentType(contentType) {
  if (IMG_EXT_BY_TYPE[contentType]) return IMG_EXT_BY_TYPE[contentType];
  const sub = (contentType.split('/')[1] || 'png').replace(/[^a-z0-9]/gi, '');
  return sub || 'png';
}

/**
 * Small deterministic string hash → short base36 token. Used to name extracted
 * images by their content, so re-running extraction on the same image yields the
 * same filename (idempotent — no duplicate images on repeated saves).
 */
function shortHash(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
  return (h.toString(36) + str.length.toString(36)).slice(0, 12);
}

/**
 * Replaces every embedded base64 data-URI image in `markdown` — both the
 * `![alt](data:…)` markdown form and raw `<img src="data:…">` HTML — with a
 * relative `images/<name>` reference, and returns the rewritten markdown plus
 * the list of image files to write alongside the page.
 *
 * Filenames are `<baseName>-<contentHash>.<ext>`, so identical images dedupe to
 * one file and repeated extraction is stable.
 *
 * @param {string} markdown
 * @param {string} baseName  slug used to prefix generated filenames (e.g. page slug)
 * @returns {{ markdown: string, assets: Array<{ name: string, base64: string, contentType: string }> }}
 */
export function extractDataUriImages(markdown, baseName) {
  const assets = [];
  const seen = new Set();
  const safeBase = slugify(baseName) || 'image';

  const register = (contentType, rawData) => {
    const base64 = rawData.replace(/\s+/g, '');
    const name = `${safeBase}-${shortHash(base64)}.${extForContentType(contentType)}`;
    if (!seen.has(name)) {
      seen.add(name);
      assets.push({ name, base64, contentType });
    }
    return `${IMAGE_DIR}/${name}`;
  };

  let out = String(markdown).replace(
    /!\[([^\]]*)\]\(\s*data:([^;,]+);base64,([^)\s]+)\s*\)/g,
    (_m, alt, contentType, data) => `![${alt}](${register(contentType, data)})`,
  );

  out = out.replace(
    /(<img\b[^>]*?\bsrc=["'])data:([^;,]+);base64,([^"']+)(["'][^>]*>)/gi,
    (_m, pre, contentType, data, post) => `${pre}${register(contentType, data)}${post}`,
  );

  return { markdown: out, assets };
}
