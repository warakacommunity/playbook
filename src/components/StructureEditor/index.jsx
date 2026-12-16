import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import ReactDOM, { flushSync } from 'react-dom';
import clsx from 'clsx';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import {
  fetchDocsTree,
  computeDocsTree,
  createStructurePR,
  fetchRawFile,
  fetchFileWithSha,
  verifyGitHubToken,
  rawUrl,
  describeGitHubError,
} from '@site/src/utils/github';
import mammoth from 'mammoth';
import { splitFrontmatter, uploadText, slugify, setFrontmatterField, mdToHtml, htmlToMd, htmlToMdBody, joinPage, extractDataUriImages, IMAGE_DIR } from '@site/src/utils/markdown';
import { WysiwygEditor } from '@site/src/components/WysiwygEditor';
import { AuthPanel } from './AuthPanel';
import { InlineForm, TreeRow } from './TreeRow';
import ReviewPanel from './ReviewPanel';
import SourceEditor from './SourceEditor';
import { useReview } from './useReview';
import { commitChanges, buildPrBody, reapplyOnLatest, isMarkdown, referenceIdsFrom } from './review';
import { useLocalStorage } from '@site/src/hooks/useLocalStorage';
import { trapTab } from '@site/src/utils/focusTrap';
import styles from './index.module.css';

const AUTH_KEY = 'masakhane_pb_auth';
const CHANGES_KEY = 'masakhane_pb_changes';
const PENDING_CHAPTERS_KEY = 'masakhane_pb_pending_chapters';
// Contributor text kept after "Start again from the latest version", so it can still be copied.
const RESCUED_KEY = 'masakhane_pb_rescued';

/*
 * Pending change entries (localStorage CHANGES_KEY), keyed by repo path:
 *   { op: 'upsert', content, base?, baseSha?, isNew?, baseHash?, encoding? } | { op: 'delete', baseSha? }
 * base/baseSha = the exact text and blob sha on main when the page was opened (for the review diff and
 * the three-way merge with newer upstream edits). isNew = created in the editor (must not exist yet).
 * baseHash = fingerprint written by older editor versions; entries without base still load.
 */

// All languages supported by the translation proxy
// European/Arabic/Swahili → Helsinki-NLP via HF; African languages → MyMemory
const SUPPORTED_AUTO_TRANSLATE = new Set(['fr', 'ar', 'sw', 'de', 'es', 'pt', 'ha', 'yo', 'am', 'ig', 'zu', 'om', 'so', 'rw']);

/**
 * Sends one text chunk to the translation proxy. Falls back to the original
 * `text` when the response lacks `translation_text` (e.g. empty or error body).
 */
async function autoTranslateChunk(text, tgtLang, proxyUrl) {
  const res = await fetch(proxyUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, tgt_lang: tgtLang }),
  });
  const contentType = res.headers.get('Content-Type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error(`Worker returned unexpected response (HTTP ${res.status}). Check TRANSLATION_PROXY_URL`);
  }
  const data = await res.json();
  if (data.error) {
    throw new Error(data.error);
  }
  return data[0]?.translation_text || text;
}

/**
 * Translates block-level text nodes in an HTML string in-place.
 * Replaces each block's `textContent` (not innerHTML), so any nested tags
 * (links, bold, code) are flattened — intentional to keep the proxy payload clean.
 * Blocks shorter than 3 chars are skipped to avoid wasting proxy quota.
 */
async function translateHtmlContent(html, tgtLang, proxyUrl) {
  const div = document.createElement('div');
  div.innerHTML = html;
  const blocks = Array.from(div.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, td, th'));
  for (const block of blocks) {
    const text = block.textContent.trim();
    if (text.length < 3) continue;
    block.textContent = await autoTranslateChunk(text, tgtLang, proxyUrl);
  }
  return div.innerHTML;
}


function starterPage(title, position) {
  return `---\nsidebar_position: ${position}\n---\n\n# ${title}\n\nAdd content here.\n`;
}

function starterCategory(label, position, description = '') {
  const link = description
    ? { type: 'generated-index', description }
    : { type: 'generated-index' };
  return JSON.stringify({ label, position, link }, null, 2);
}

/** Strip a leading chapter number ("11. ", "11- ", "11) ") from a typed title. */
function stripChapterNumber(title) {
  return String(title).replace(/^\s*\d+\s*[.\-)]\s+/, '').trim();
}

/**
 * Derive a top-level chapter's folder slug and display label from a raw title.
 * Convention (matches the hand-authored chapters): the folder name carries NO
 * number prefix — Docusaurus strips "NN-" from URLs anyway — and the chapter
 * number lives in `position` (ordering) plus a "NN. " prefix on the label.
 * Any number the author typed into the title is stripped first so it can't leak
 * back into the folder slug or get doubled in the label.
 */
function makeChapter(rawLabel, position) {
  const title = stripChapterNumber(rawLabel) || String(rawLabel).trim();
  return { slug: slugify(title), label: `${position}. ${title}` };
}

/* ── Modal content ───────────────────────────────────────────────────── */

/**
 * Full structure-editor UI mounted inside the modal portal.
 * @param {{ onClose: () => void }} props
 *   onClose — called when the user clicks × or presses Escape; the portal
 *   wrapper is responsible for unmounting this component.
 */
// Content-only unified editor: the tree mirrors the site sidebar (from
// structure.json, resolved from sidebars.js at build), contributors edit
// content only, and under-development chapters are locked. Set false to
// restore the full folder-based structural editor.
const CONTENT_ONLY = true;

// Within content-only mode, allow the sync-safe subset of structural edits:
// rename a page (writes sidebar_label) and add/upload a page into an
// autogenerated chapter (a group with `addDir`). Both reflect in the real
// sidebar after the PR merges + prebuild regenerates structure.json. Moves,
// deletes, and section changes stay off — they can't reflect without rewriting
// the hand-maintained sidebars.js.
const CONTENT_STRUCTURE_EDITS = true;

// A section can accept new pages when it's an autogenerated folder (addDir,
// file-only) or an explicit leaf chapter whose pages share one folder
// (addFolder, needs a sidebars.js append).
const isAddable = (node) => !!(node.addDir || node.addFolder);

// Real docs folder a section writes into: autogenerated chapters expose their
// folder via `addDir`; explicit leaf chapters via `addFolder`; structural-mode
// nodes use their path directly.
const sectionFolder = (node) =>
  node.addDir ? `docs/${node.addDir}` : node.addFolder ? `docs/${node.addFolder}` : node.path;

// Label for a not-yet-committed page: prefer its sidebar_label / title / H1,
// else a title-cased filename.
function pendingLabel(path, content = '') {
  const fm = content.match(/^---\n([\s\S]*?)\n---/);
  const field = (k) => (fm && (fm[1].match(new RegExp(`^${k}:\\s*(.+)$`, 'm')) || [])[1]);
  const raw = field('sidebar_label') || field('title') || (content.match(/^#\s+(.+)$/m) || [])[1];
  if (raw) return raw.trim().replace(/^["']|["']$/g, '');
  return path.split('/').pop().replace(/\.mdx?$/, '').replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

// Show not-yet-merged new chapters as (empty) section nodes under their parent,
// so the contributor sees the chapter appear. Their pages are filled in by
// injectPendingAdds afterwards (the new chapter carries addDir, so its folder
// matches). A chapter is dropped once its first page is no longer pending.
function injectPendingChapters(nodes, pendingChapters, changes) {
  const active = (pendingChapters || []).filter((c) => changes[c.pagePath]?.op === 'upsert');
  if (!active.length) return nodes;
  const byParent = {};
  for (const c of active) {
    (byParent[c.parentPath] ||= []).push({
      type: 'section', slug: c.label, path: `group:pending:${c.folder}`, label: c.label,
      ready: true, pending: true, addDir: c.folder, children: [],
    });
  }
  return (function rebuild(ns) {
    return ns.map((n) => {
      if (n.type !== 'section') return n;
      const kids = rebuild(n.children);
      const add = byParent[n.path];
      return { ...n, children: add ? [...kids, ...add] : kids };
    });
  })(nodes);
}

// The content-only tree comes from structure.json and so is blind to uncommitted
// work. Inject each newly-added page (an upsert whose path isn't already in the
// tree) under the section whose folder it was placed in, so the contributor sees
// it appear where they added it — matched to the first section with that folder.
function injectPendingAdds(nodes, changes) {
  const existing = new Set();
  (function walk(ns) { for (const n of ns) { if (n.type === 'page') existing.add(n.path); else if (n.children) walk(n.children); } })(nodes);
  const sections = [];
  (function walk(ns) { for (const n of ns) { if (n.type === 'section') { sections.push(n); walk(n.children); } } })(nodes);

  const bySection = {};
  for (const [path, c] of Object.entries(changes || {})) {
    if (c.op !== 'upsert' || !path.startsWith('docs/') || !/\.mdx?$/.test(path) || existing.has(path)) continue;
    const dir = path.slice(0, path.lastIndexOf('/'));
    const sec = sections.find((s) => sectionFolder(s) === dir);
    if (!sec) continue;
    (bySection[sec.path] ||= []).push({
      type: 'page', path, slug: path.split('/').pop().replace(/\.mdx?$/, ''),
      label: pendingLabel(path, c.content), ready: true, children: [], pending: true,
    });
  }
  if (!Object.keys(bySection).length) return nodes;

  return (function rebuild(ns) {
    return ns.map((n) => {
      if (n.type !== 'section') return n;
      const kids = rebuild(n.children);
      const add = bySection[n.path];
      return { ...n, children: add ? [...kids, ...add] : kids };
    });
  })(nodes);
}

// Adapts structure.json into the tree-node shape the editor renders. Groups
// become section (container) nodes; docs become page nodes whose `path` is the
// source file, so the existing edit/PR flow is unchanged.
function structureToTree(nodes) {
  return (nodes || []).map((n) =>
    n.type === 'doc'
      ? { type: 'page', slug: n.id, path: n.path, label: n.label, ready: n.ready !== false, children: [] }
      : { type: 'section', slug: n.label, path: `group:${n.label}`, label: n.label, ready: true, addDir: n.addDir, addFolder: n.addFolder, sidebarAnchor: n.sidebarAnchor, chapterAnchor: n.chapterAnchor, children: structureToTree(n.items) },
  );
}

export function StructureEditorContent({ onClose: closeDialog }) {
  const { siteConfig } = useDocusaurusContext();
  const oauthClientId = siteConfig.customFields?.GITHUB_OAUTH_CLIENT_ID || '';
  const oauthProxyUrl    = siteConfig.customFields?.GITHUB_OAUTH_PROXY_URL || '';
  const translationProxy = siteConfig.customFields?.TRANSLATION_PROXY_URL || '';
  // On localhost the popup redirect_uri won't match GitHub's registered callback,
  // so we leave callbackUrl empty — canPopup becomes false and device flow is used instead.
  const oauthCallbackUrl = typeof window !== 'undefined' && window.location.hostname !== 'localhost'
    ? `${window.location.origin}${siteConfig.baseUrl}oauth-callback`
    : '';

  // Auth: read synchronously from localStorage so the first tree fetch can use the token
  const [auth, setAuth] = useLocalStorage(AUTH_KEY, null);

  // Content-only mode reads the structure from structure.json (same origin as
  // the deployed site), so the editor tree matches the sidebar exactly.
  const [structure, setStructure] = useState(null);
  const [structureError, setStructureError] = useState('');
  useEffect(() => {
    if (!CONTENT_ONLY) return;
    fetch(`${siteConfig.baseUrl}structure.json`)
      .then((r) => { if (!r.ok) throw new Error(`Could not load structure.json (${r.status})`); return r.json(); })
      .then(setStructure)
      .catch((e) => setStructureError(String(e.message || e)));
  }, []);

  // Tree data
  const [gitFiles, setGitFiles] = useState([]);
  const [catData, setCatData] = useState({});
  const [pageCache, setPageCache] = useState({});

  // Changes: persisted in localStorage
  const [changes, setChanges, changesNotStored] = useLocalStorage(CHANGES_KEY, {});
  // New chapters added under a section this session (folder + first page). Kept
  // separately so they can be rendered in the tree before the PR merges; a
  // chapter is dropped once its first page is no longer a pending change.
  const [pendingChapters, setPendingChapters] = useLocalStorage(PENDING_CHAPTERS_KEY, []);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [loadingPaths, setLoadingPaths] = useState(new Set());

  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(null);
  const [submitError, setSubmitError] = useState('');
  const review = useReview();                             // "Review your changes" step
  const [rescued, setRescued] = useLocalStorage(RESCUED_KEY, {});
  const [jump, setJump] = useState(null);                 // { line, nonce } for the Markdown tab

  const [expanded, setExpanded] = useState(new Set());
  const [activeForm, setActiveForm] = useState(null);
  const [rightPanel, setRightPanel] = useState(null);
  // Reference anchors for the citation dialog (suggestions + unknown-id warning). Loaded once,
  // the first time a page is opened; the pending references.md wins if it is being edited.
  const [refIdList, setRefIdList] = useState(null);
  const refIdsLoading = useRef(false);
  useEffect(() => {
    if (!rightPanel || refIdList || refIdsLoading.current) return;
    refIdsLoading.current = true;
    const pending = changesRef.current?.['docs/references.md'];
    const load = pending?.op === 'upsert'
      ? Promise.resolve(pending.content)
      : fetchRawFile('docs/references.md');
    load
      .then(md => setRefIdList(Array.from(referenceIdsFrom(md))))
      .catch(() => { refIdsLoading.current = false; }); // suggestions are optional
  }, [rightPanel, refIdList]);

  // Resizable dialog, panel splitter, and fullscreen
  const [modalSize, setModalSize] = useState({ width: 1120, height: 780 });
  const modalRef = useRef(null);
  const [modalPos,  setModalPos]  = useState(null); // { x, y } | null = centered
  const [leftWidth, setLeftWidth] = useState(320);
  const [leftHidden, setLeftHidden] = useState(false);
  // Phones and small tablets start full-screen: a floating 1120×780 window does not fit.
  const [fullscreen, setFullscreen] = useState(() => typeof window !== 'undefined' && window.innerWidth < 768);
  const [translateSplitWidth, setTranslateSplitWidth] = useState(null); // null = 50/50 until first drag
  const originalLeftWidthRef = useRef(320);

  // Data-URIs of images extracted this session, keyed by their repo image path.
  // Used to preview pending (not-yet-committed) images in the editor.
  const assetUris = useRef({});

  // Published files as first loaded this session: { [path]: { base: text, baseSha } }.
  const baseInfo = useRef({});
  // Always the latest committed `changes` (read right after flushSync).
  const changesRef = useRef(changes);
  changesRef.current = changes;
  const authorName = auth?.name || auth?.username || '';

  // Translation tab
  const [rightPanelTab, setRightPanelTab] = useState('edit'); // 'edit' (Visual) | 'source' (Markdown) | 'translate'
  const [translationLang, setTranslationLang] = useState('ha');
  const [translationHtml, setTranslationHtml] = useState('');
  const [translationDirty, setTranslationDirty] = useState(false);
  const [translateKey, setTranslateKey] = useState(0);
  const [translating, setTranslating] = useState(false);
  const [translateError, setTranslateError] = useState('');
  const [uploadPreview, setUploadPreview] = useState(null); // { fileName, title, titleFromH1, markdown }
  const [uploadBatch, setUploadBatch] = useState(null);    // [{ fileName, title, titleFromH1, markdown }]
  const [uploadPlacement, setUploadPlacement] = useState('page'); // 'page' | 'section' | 'subsection'
  const [uploadTargetSection, setUploadTargetSection] = useState('');
  const [uploadSectionName, setUploadSectionName] = useState('');

  // Auto-resize left panel when fork error appears/disappears
  useEffect(() => {
    const isForkError = submitError && submitError.includes('don\'t have write access');
    if (isForkError) {
      originalLeftWidthRef.current = leftWidth;
      setLeftWidth(550); // Wider for fork instructions
    } else if (submitError === '') {
      setLeftWidth(originalLeftWidthRef.current); // Restore original
    }
  }, [submitError]);

  function handleHeaderMouseDown(e) {
    if (fullscreen) return;
    if (e.target.closest('button')) return;
    e.preventDefault();
    const startLeft = modalPos ? modalPos.x : (window.innerWidth  - modalSize.width)  / 2;
    const startTop  = modalPos ? modalPos.y : (window.innerHeight - modalSize.height) / 2;
    const offsetX   = e.clientX - startLeft;
    const offsetY   = e.clientY - startTop;
    document.body.style.cursor     = 'move';
    document.body.style.userSelect = 'none';
    function onMove(ev) {
      setModalPos({
        x: Math.max(0, Math.min(window.innerWidth  - modalSize.width,  ev.clientX - offsetX)),
        y: Math.max(0, Math.min(window.innerHeight - modalSize.height, ev.clientY - offsetY)),
      });
    }
    function onUp() {
      document.body.style.cursor     = '';
      document.body.style.userSelect = '';
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup',   onUp);
    }
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup',   onUp);
  }

  function handleResizeMouseDown(e, dirs) {
    e.preventDefault();
    e.stopPropagation();
    const startX  = e.clientX;
    const startY  = e.clientY;
    const startW  = modalSize.width;
    const startH  = modalSize.height;
    const startLeft = modalPos ? modalPos.x : (window.innerWidth  - startW) / 2;
    const startTop  = modalPos ? modalPos.y : (window.innerHeight - startH) / 2;

    const cursorMap = {
      top: 'n-resize', bottom: 's-resize', left: 'w-resize', right: 'e-resize',
      'top-left': 'nw-resize', 'top-right': 'ne-resize',
      'bottom-left': 'sw-resize', 'bottom-right': 'se-resize',
    };
    const key = [dirs.top && 'top', dirs.bottom && 'bottom', dirs.left && 'left', dirs.right && 'right'].filter(Boolean).join('-');
    document.body.style.cursor     = cursorMap[key] || 'default';
    document.body.style.userSelect = 'none';

    function onMove(ev) {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      let newW = startW, newH = startH, newX = startLeft, newY = startTop;

      if (dirs.right)  newW = Math.max(600, Math.min(window.innerWidth  - startLeft - 8, startW + dx));
      if (dirs.bottom) newH = Math.max(400, Math.min(window.innerHeight - startTop  - 8, startH + dy));
      if (dirs.left)  { newW = Math.max(600, startW - dx); newX = startLeft + (startW - newW); }
      if (dirs.top)   { newH = Math.max(400, startH - dy); newY = startTop  + (startH - newH); }

      setModalSize({ width: newW, height: newH });
      setModalPos({ x: newX, y: newY });
    }
    function onUp() {
      document.body.style.cursor     = '';
      document.body.style.userSelect = '';
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup',   onUp);
    }
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup',   onUp);
  }

  const tree = useMemo(
    () => (CONTENT_ONLY
      ? injectPendingAdds(injectPendingChapters(structureToTree(structure?.tree), pendingChapters, changes), changes)
      : computeDocsTree(gitFiles, catData, changes)),
    [structure, gitFiles, catData, changes, pendingChapters],
  );

  // Fetch tree — use auth token when available (5000 req/hr vs 60/hr unauthenticated)
  const loadTree = useCallback((token) => {
    setLoading(true);
    setError('');
    return fetchDocsTree(token || null)
      .then(({ files, cats }) => {
        setGitFiles(files);
        setCatData(cats);
        // Keep sections collapsed by default
        setExpanded(new Set());
      })
      .catch(e => {
        const is403 = e.message?.includes('403');
        setError(is403
          ? 'GitHub rate limit reached. Sign in with GitHub below to load the tree.'
          : `Failed to load playbook tree: ${e.message}`);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { if (!CONTENT_ONLY) loadTree(auth?.token); }, []);  // initial load (structural mode only)

  // Retry tree load when user signs in (clears a previous 403 rate-limit error)
  const prevAuthToken = useRef(null);
  const uploadInputRef = useRef(null);
  useEffect(() => {
    if (CONTENT_ONLY) return;
    if (auth?.token && auth.token !== prevAuthToken.current && error?.includes('rate limit')) {
      prevAuthToken.current = auth.token;
      loadTree(auth.token);
    } else if (auth?.token) {
      prevAuthToken.current = auth.token;
    }
  }, [auth?.token, error, loadTree]);

  // Hide body overflow when modal is open
  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, []);

  /* ── Auth ─────────────────────────────────────────────────────────────── */

  async function handleConnect(token) {
    const info = await verifyGitHubToken(token);
    setAuth({ token, ...info });
  }

  function handleDisconnect() {
    setAuth(null);
  }

  /* ── Document upload ──────────────────────────────────────────────────── */

  async function extractPageImages(page, pdfjsLib) {
    const MIN_PX = 20;
    const images = [];
    const seen = new Set();

    let ops;
    try { ops = await page.getOperatorList(); } catch { return images; }

    async function fetchObj(name) {
      return new Promise(resolve => {
        try { page.objs.get(name, resolve); }
        catch { try { page.commonObjs.get(name, resolve); } catch { resolve(null); } }
      });
    }

    function renderToDataUrl(imgData) {
      if (!imgData?.data || imgData.width < MIN_PX || imgData.height < MIN_PX) return null;
      const canvas = document.createElement('canvas');
      canvas.width = imgData.width;
      canvas.height = imgData.height;
      const ctx = canvas.getContext('2d');
      const id = ctx.createImageData(imgData.width, imgData.height);
      id.data.set(imgData.data);
      ctx.putImageData(id, 0, 0);
      return canvas.toDataURL('image/png');
    }

    for (let i = 0; i < ops.fnArray.length; i++) {
      if (ops.fnArray[i] === pdfjsLib.OPS.paintImageXObject) {
        const name = ops.argsArray[i][0];
        if (seen.has(name)) continue;
        seen.add(name);
        const imgData = await fetchObj(name);
        const dataUrl = renderToDataUrl(imgData);
        if (dataUrl) images.push(dataUrl);

      } else if (ops.fnArray[i] === pdfjsLib.OPS.paintInlineImageXObject) {
        const imgData = ops.argsArray[i][0];
        const dataUrl = renderToDataUrl(imgData);
        if (dataUrl) images.push(dataUrl);
      }
    }
    return images;
  }

  async function pdfToMarkdown(pdf, pdfjsLib) {
    const pages = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const [content, images] = await Promise.all([
        page.getTextContent(),
        extractPageImages(page, pdfjsLib),
      ]);
      pages.push({ items: content.items, images });
    }

    const allItems = pages.flatMap(p => p.items).filter(item => item.str?.trim());
    const heights = allItems
      .map(item => Math.abs(item.transform?.[3] || 0))
      .filter(h => h > 2)
      .sort((a, b) => a - b);
    const bodySize = heights[Math.floor(heights.length * 0.4)] || 12;

    const mdParts = [];
    let paraBuffer = [];

    function flushPara() {
      if (paraBuffer.length) {
        mdParts.push(paraBuffer.join(' '));
        paraBuffer = [];
      }
    }

    for (const { items, images } of pages) {
      const sorted = [...items]
        .filter(item => item.str?.trim())
        .sort((a, b) => {
          const ay = a.transform?.[5] ?? 0;
          const by = b.transform?.[5] ?? 0;
          return by - ay || (a.transform?.[4] ?? 0) - (b.transform?.[4] ?? 0);
        });

      let lineY = null;
      let lineItems = [];
      let lineMaxH = 0;

      function flushLine() {
        if (!lineItems.length) return;
        const text = lineItems.map(i => i.str).join(' ').replace(/\s+/g, ' ').trim();
        if (!text) return;
        const ratio = lineMaxH / bodySize;
        if (ratio >= 1.8) { flushPara(); mdParts.push(`# ${text}`); }
        else if (ratio >= 1.4) { flushPara(); mdParts.push(`## ${text}`); }
        else if (ratio >= 1.15) { flushPara(); mdParts.push(`### ${text}`); }
        else paraBuffer.push(text);
        lineItems = [];
        lineMaxH = 0;
      }

      for (const item of sorted) {
        const y = item.transform?.[5] ?? 0;
        const h = Math.abs(item.transform?.[3] ?? bodySize);
        if (lineY === null || Math.abs(y - lineY) > bodySize * 0.5) {
          flushLine();
          lineY = y;
        }
        lineItems.push(item);
        lineMaxH = Math.max(lineMaxH, h);
      }
      flushLine();
      flushPara();

      // Append extracted images after each page's text
      for (const dataUrl of images) {
        mdParts.push(`![](${dataUrl})`);
      }
    }

    return mdParts.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  async function parseUploadFile(file) {
    const ext = file.name.split('.').pop().toLowerCase();
    let markdown = '';
    try {
      if (ext === 'pdf') {
        const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf');
        pdfjsLib.GlobalWorkerOptions.workerSrc =
          `//unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.js`;
        const arrayBuffer = await file.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        markdown = await pdfToMarkdown(pdf, pdfjsLib);
      } else if (ext === 'docx') {
        const arrayBuffer = await file.arrayBuffer();
        const result = await mammoth.convertToHtml({ arrayBuffer }, {
          styleMap: [
            'p[style-name="Heading 1"] => h1:fresh',
            'p[style-name="Heading 2"] => h2:fresh',
            'p[style-name="Heading 3"] => h3:fresh',
            'p[style-name="Heading 4"] => h4:fresh',
            'p[style-name="Heading 5"] => h5:fresh',
            'p[style-name="Heading 6"] => h6:fresh',
            'p[style-name="Normal"] => p:fresh',
          ],
          convertImage: mammoth.images.imgElement(image =>
            image.read('base64').then(b64 => ({
              src: `data:${image.contentType};base64,${b64}`,
            }))
          ),
        });
        markdown = htmlToMd(result.value);
      } else {
        const text = uploadText(await file.text());
        if (ext === 'md' || ext === 'mdx') markdown = text;
        else if (ext === 'txt') markdown = text.split(/\n{2,}/).map(p => p.trim()).filter(Boolean).map(p => p.replace(/\n/g, ' ')).join('\n\n');
        else if (ext === 'html' || ext === 'htm') markdown = htmlToMd(text);
        else return null;
      }
    } catch (err) {
      console.error('[upload] parse error:', file.name, err);
      return null;
    }
    // Split by h1 headings to create separate pages, preserving document order
    const h1Pattern = /^#\s+(.+)$/gm;
    const h1Matches = Array.from(markdown.matchAll(h1Pattern));

    if (h1Matches.length > 1) {
      // Multiple h1 headings: split into separate pages while preserving order
      const sections = [];

      for (let i = 0; i < h1Matches.length; i++) {
        const match = h1Matches[i];
        const title = match[1].trim();

        // Get the start position of this h1
        const startPos = match.index;

        // Get the start position of the next h1 (or end of markdown)
        const endPos = i + 1 < h1Matches.length
          ? h1Matches[i + 1].index
          : markdown.length;

        // Extract the section: from this h1 to the start of next h1
        const sectionMarkdown = markdown.substring(startPos, endPos).trim();

        sections.push({
          fileName: file.name,
          title,
          titleFromH1: true,
          markdown: sectionMarkdown
        });
      }

      return sections;
    } else {
      // Single h1 or no h1: treat as one page
      const h1 = markdown.match(/^#\s+(.+)$/m);
      const titleFromH1 = !!h1;
      const title = h1 ? h1[1].trim() : file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
      return [{ fileName: file.name, title, titleFromH1, markdown }];
    }
  }

  async function handleUploadFile(e) {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    e.target.value = '';

    // Content-only mode can only add pages into autogenerated chapters (addDir),
    // so default the target there and never offer the section/subsection
    // placements (which would need a sidebars.js edit to appear).
    const defaultSection = CONTENT_ONLY
      ? (flatSections(tree).find(isAddable)?.path ?? '')
      : (tree.find(n => n.type === 'section')?.path ?? '');

    // Parse all files and flatten results
    const allItems = (await Promise.all(files.map(parseUploadFile)))
      .filter(Boolean)
      .flat();

    if (!allItems.length) return;

    if (allItems.length === 1) {
      setUploadPreview(allItems[0]);
      setUploadPlacement('page');
      setUploadTargetSection(defaultSection);
      setUploadSectionName('');
    } else {
      setUploadBatch(allItems);
      setUploadPlacement(CONTENT_ONLY ? 'page' : 'section');
      setUploadTargetSection(defaultSection);
      setUploadSectionName('');
    }
  }

  function buildUploadContent(markdown, title, position) {
    const { frontmatter } = splitFrontmatter(markdown);
    if (!frontmatter) {
      return `---\nsidebar_position: ${position}\nsidebar_label: ${JSON.stringify(title)}\n---\n\n${markdown}`;
    }
    let c = setFrontmatterField(markdown, 'sidebar_position', position);
    c = setFrontmatterField(c, 'sidebar_label', JSON.stringify(title));
    return c;
  }

  function flatSections(nodes) {
    return nodes.flatMap(n =>
      n.type === 'section' ? [n, ...flatSections(n.children)] : []
    );
  }

  // Addable chapters (autogenerated folders) labelled with their sidebar path,
  // e.g. "Foundations › Data Collection", so the upload target matches what the
  // contributor sees in the sidebar rather than a bare flat list.
  function addableSectionOptions(nodes, trail = []) {
    const out = [];
    for (const n of nodes) {
      if (n.type !== 'section') continue;
      const here = [...trail, n.label];
      if (isAddable(n)) out.push({ path: n.path, label: here.join(' › ') });
      out.push(...addableSectionOptions(n.children, here));
    }
    return out;
  }

  // Explicit leaf chapters hardcode their pages in sidebars.js, so a new file is
  // invisible until its id is listed there. Insert the id on its own line right
  // after `sidebarAnchor` (an existing, unique direct member) — append-only, so
  // nothing is reordered or removed. The patched sidebars.js rides along in the
  // same PR; getPageContent accumulates edits so multiple adds compound safely.
  async function appendSidebarEntry(section, newDocId) {
    if (!section.sidebarAnchor) return;
    const src = await getPageContent('sidebars.js');
    if (src.includes(`'${newDocId}'`) || src.includes(`"${newDocId}"`)) return; // already listed
    const esc = section.sidebarAnchor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const anchorLineRe = new RegExp(`^([ \\t]*)(['"])${esc}\\2\\s*,?[ \\t]*$`, 'm');
    const m = src.match(anchorLineRe);
    if (!m) throw new Error(`Could not update sidebars.js: anchor "${section.sidebarAnchor}" not found`);
    const indent = m[1];
    const anchorLine = m[0].replace(/[\s,]*$/, ',');   // guarantee a trailing comma
    const newLine = `${indent}'${newDocId}',`;
    upsert('sidebars.js', src.replace(m[0], `${anchorLine}\n${newLine}`));
  }

  async function handleConfirmUpload() {
    if (!uploadPreview) return;
    const { title, markdown } = uploadPreview;
    const pageSlug = slugify(title);

    if (uploadPlacement === 'page') {
      const sectionNode = flatSections(tree).find(n => n.path === uploadTargetSection);
      if (!sectionNode) return;
      const path = `${sectionFolder(sectionNode)}/${pageSlug}.md`;
      const position = sectionNode.children.length + 1;
      upsert(path, buildUploadContent(markdown, title, position), { isNew: true });
      if (sectionNode.addFolder) {
        try { await appendSidebarEntry(sectionNode, `${sectionNode.addFolder}/${pageSlug}`); }
        catch (e) { setError(e.message); return; }
      }

    } else if (uploadPlacement === 'section') {
      const position = tree.filter(n => n.type === 'section')
        .reduce((m, n) => Math.max(m, isFinite(n.position) ? n.position : 0), 0) + 1;
      const { slug, label } = makeChapter(uploadSectionName.trim() || title, position);
      upsert(`docs/${slug}/_category_.json`, starterCategory(label, position), { isNew: true });
      upsert(`docs/${slug}/${pageSlug}.md`, buildUploadContent(markdown, title, 1), { isNew: true });
      setExpanded(prev => new Set([...prev, `docs/${slug}`]));

    } else if (uploadPlacement === 'subsection') {
      const parentNode = flatSections(tree).find(n => n.path === uploadTargetSection);
      if (!parentNode) return;
      const label = uploadSectionName.trim() || title;
      const subSlug = slugify(label);
      const subPath = `${parentNode.path}/${subSlug}`;
      const subPos = parentNode.children.length + 1;
      upsert(`${subPath}/_category_.json`, starterCategory(label, subPos), { isNew: true });
      upsert(`${subPath}/${pageSlug}.md`, buildUploadContent(markdown, title, 1), { isNew: true });
      setExpanded(prev => new Set([...prev, parentNode.path, subPath]));
    }

    setUploadPreview(null);
    setUploadTargetSection('');
    setUploadSectionName('');
  }

  async function handleConfirmBatch() {
    if (!uploadBatch?.length) return;

    if (uploadPlacement === 'page') {
      const sectionNode = flatSections(tree).find(n => n.path === uploadTargetSection);
      if (!sectionNode) return;
      for (let i = 0; i < uploadBatch.length; i++) {
        const item = uploadBatch[i];
        const slug = slugify(item.title);
        const path = `${sectionFolder(sectionNode)}/${slug}.md`;
        upsert(path, buildUploadContent(item.markdown, item.title, sectionNode.children.length + 1 + i), { isNew: true });
        if (sectionNode.addFolder) {
          try { await appendSidebarEntry(sectionNode, `${sectionNode.addFolder}/${slug}`); }
          catch (e) { setError(e.message); return; }
        }
      }

    } else if (uploadPlacement === 'section') {
      // Create ONE top-level section and add all items as pages within it
      const position = tree.filter(n => n.type === 'section')
        .reduce((m, n) => Math.max(m, isFinite(n.position) ? n.position : 0), 0) + 1;
      const { slug, label } = makeChapter(uploadSectionName.trim() || uploadBatch[0].title, position);
      upsert(`docs/${slug}/_category_.json`, starterCategory(label, position), { isNew: true });

      // Add all batch items as pages within this section, preserving order
      uploadBatch.forEach((item, i) => {
        upsert(`docs/${slug}/${slugify(item.title)}.md`, buildUploadContent(item.markdown, item.title, i + 1), { isNew: true });
      });
      setExpanded(prev => new Set([...prev, `docs/${slug}`]));

    } else if (uploadPlacement === 'subsection') {
      const parentNode = flatSections(tree).find(n => n.path === uploadTargetSection);
      if (!parentNode) return;
      const label = uploadSectionName.trim() || uploadBatch[0].title;
      const subSlug = slugify(label);
      const subPath = `${parentNode.path}/${subSlug}`;
      const subPos = parentNode.children.length + 1;
      upsert(`${subPath}/_category_.json`, starterCategory(label, subPos), { isNew: true });
      uploadBatch.forEach((item, i) => {
        upsert(`${subPath}/${slugify(item.title)}.md`, buildUploadContent(item.markdown, item.title, i + 1), { isNew: true });
      });
      setExpanded(prev => new Set([...prev, parentNode.path, subPath]));
    }

    setUploadBatch(null);
    setUploadTargetSection('');
    setUploadSectionName('');
  }

  /* ── Resize handlers ──────────────────────────────────────────────────── */

  function handleSplitterMouseDown(e) {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = leftWidth;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    function onMove(ev) {
      setLeftWidth(Math.max(180, Math.min(560, startWidth + ev.clientX - startX)));
    }
    function onUp() {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    }
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  function handleTranslateSplitterMouseDown(e) {
    e.preventDefault();
    const container = e.currentTarget.parentElement;
    const startX = e.clientX;
    const startWidth = translateSplitWidth ?? container.offsetWidth / 2;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    function onMove(ev) {
      const max = container.offsetWidth - 204;
      setTranslateSplitWidth(Math.max(200, Math.min(max, startWidth + ev.clientX - startX)));
    }
    function onUp() {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    }
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  /* ── Change helpers ─────────────────────────────────────────────────── */

  /**
   * Records a pending change. The original (base text + blob sha) is carried over from an
   * earlier entry for the same path, or taken from the version loaded this session;
   * `opts.isNew` marks a page created in the editor.
   */
  function upsert(path, content, opts = {}) {
    const withBase = (prev, change) => {
      const p = prev[path];
      if (p && p.op === 'upsert') {
        const keep = {};
        for (const k of ['base', 'baseSha', 'baseHash', 'isNew']) if (p[k] !== undefined) keep[k] = p[k];
        return { ...change, ...keep };
      }
      if (opts.isNew) return { ...change, isNew: true };
      const b = baseInfo.current[path];
      return b ? { ...change, base: b.base, baseSha: b.baseSha ?? null } : change;
    };
    // For markdown pages, extract any embedded base64 images into real files
    // co-located in an `images/` folder next to the page, and reference them by
    // a relative `images/<name>` path instead of bloating the page with data-URIs.
    if (typeof content === 'string' && isMarkdown(path)) {
      const dir = path.replace(/\/[^/]+$/, '');
      // Editor previews show committed images via their raw URL; turn those back
      // into co-located `images/` references before saving.
      const normalized = content.split(`${rawUrl(`${dir}/${IMAGE_DIR}/`)}`).join(`${IMAGE_DIR}/`);

      if (normalized.includes('data:')) {
        const baseName = path.replace(/^.*\//, '').replace(/\.[^.]+$/, '');
        const { markdown, assets } = extractDataUriImages(normalized, baseName);
        setChanges(prev => {
          const next = { ...prev, [path]: withBase(prev, { op: 'upsert', content: markdown }) };
          for (const a of assets) {
            const assetPath = `${dir}/${IMAGE_DIR}/${a.name}`;
            assetUris.current[assetPath] = `data:${a.contentType};base64,${a.base64}`;
            next[assetPath] = { op: 'upsert', content: a.base64, encoding: 'base64' };
          }
          return next;
        });
        return;
      }
      setChanges(prev => ({ ...prev, [path]: withBase(prev, { op: 'upsert', content: normalized }) }));
      return;
    }
    setChanges(prev => ({ ...prev, [path]: withBase(prev, { op: 'upsert', content }) }));
  }

  /**
   * Rewrites co-located `images/<file>` image references to a URL the browser
   * can actually render in the editor preview: the pending image's in-memory
   * data-URI when available, otherwise the committed raw GitHub URL.
   */
  function resolveAssetsForDisplay(md, mdPath) {
    const dir = mdPath.replace(/\/[^/]+$/, '');
    const toUrl = name => assetUris.current[`${dir}/${IMAGE_DIR}/${name}`] || rawUrl(`${dir}/${IMAGE_DIR}/${name}`);
    return String(md)
      .replace(/!\[([^\]]*)\]\((?:\.\/)?images\/([^)\s]+)\)/g, (_m, alt, name) => `![${alt}](${toUrl(name)})`)
      .replace(/(<img\b[^>]*?\bsrc=["'])(?:\.\/)?images\/([^"']+)(["'][^>]*>)/gi, (_m, pre, name, post) => `${pre}${toUrl(name)}${post}`);
  }

  function del(path) {
    setChanges(prev => {
      const next = { ...prev };
      if (prev[path]?.isNew) { delete next[path]; return next; } // never published: nothing to delete
      const sha = prev[path]?.baseSha ?? baseInfo.current[path]?.baseSha;
      next[path] = sha ? { op: 'delete', baseSha: sha } : { op: 'delete' };
      return next;
    });
  }

  /** Display-only image URLs back to the co-located `images/<file>` references. */
  function unresolveAssets(md, mdPath) {
    const dir = mdPath.replace(/\/[^/]+$/, '');
    let out = String(md).split(rawUrl(`${dir}/${IMAGE_DIR}/`)).join(`${IMAGE_DIR}/`);
    for (const [assetPath, uri] of Object.entries(assetUris.current)) {
      if (assetPath.startsWith(`${dir}/${IMAGE_DIR}/`) && out.includes(uri)) out = out.split(uri).join(assetPath.slice(dir.length + 1));
    }
    return out;
  }

  function undoChange(path) {
    setChanges(prev => { const n = { ...prev }; delete n[path]; return n; });
    if (rightPanel?.path === path) setRightPanel(null);
  }

  function clearAllChanges() {
    if (!window.confirm('Discard all pending changes?')) return;
    setChanges({});
    setPendingChapters([]);
    setRightPanel(null);
  }

  /**
   * The text to edit: the pending version if there is one, else the version on main, read
   * through the GitHub contents API (exact text + blob sha, not the CDN-cached raw file).
   * The published original is remembered in baseInfo so the change can store it.
   */
  async function getPageContent(path) {
    if (changesRef.current[path]?.op === 'upsert') return changesRef.current[path].content;
    if (pageCache[path] != null) return pageCache[path];
    let text;
    let sha = null;
    try {
      ({ text, sha } = await fetchFileWithSha(path, auth?.token));
    } catch (e) {
      if (e.status === 404) throw e;
      text = await fetchRawFile(path, { cache: 'no-store' }); // API unavailable (rate limit): no sha
    }
    baseInfo.current[path] = { base: text, baseSha: sha };
    setPageCache(prev => ({ ...prev, [path]: text }));
    return text;
  }

  function setNodeLoading(path, on) {
    setLoadingPaths(prev => {
      const n = new Set(prev);
      on ? n.add(path) : n.delete(path);
      return n;
    });
  }

  /* ── Right panel ─────────────────────────────────────────────────────── */

  /**
   * Builds the right-panel state for a file. Markdown pages open in the visual editor (or the
   * Markdown tab with `mode: 'source'`); other files (sidebars.js, JSON) only in the source tab.
   */
  function panelFor(path, md, { mode = 'visual', isNew = false } = {}) {
    const sourceOnly = !isMarkdown(path);
    const { frontmatter, content } = splitFrontmatter(md);
    return {
      path, frontmatter, isNew, sourceOnly,
      htmlContent: sourceOnly ? '' : mdToHtml(resolveAssetsForDisplay(content, path)),
      source: md,
      mode: sourceOnly ? 'source' : mode,
      version: Date.now(),
      fetching: false, dirty: false,
    };
  }

  function showPanel(panel) {
    setRightPanel(panel);
    setRightPanelTab(panel.mode === 'source' ? 'source' : 'edit');
  }

  async function handleEditSection(node) {
    const indexPath = `${node.path}/index.md`;
    if (rightPanel?.path === indexPath && !rightPanel.fetching) return;
    flushEdits();
    setRightPanel({ path: indexPath, htmlContent: null, frontmatter: '', fetching: true, dirty: false });
    setRightPanelTab('edit');
    setTranslationHtml('');
    setTranslationDirty(false);
    try {
      const md = await getPageContent(indexPath);
      openIfCurrent(indexPath, panelFor(indexPath, md, { isNew: !!changesRef.current[indexPath]?.isNew }));
    } catch {
      // File doesn't exist yet — open a blank starter (saved to pendingChanges on save)
      const starter = `---\nsidebar_label: ${JSON.stringify(node.label)}\nsidebar_position: 0\n---\n\n# ${node.label}\n`;
      openIfCurrent(indexPath, panelFor(indexPath, starter, { isNew: true }));
    }
  }

  async function handleEditPage(node) {
    if (rightPanel?.path === node.path && !rightPanel.fetching) return;
    await openFile(node.path);
  }

  /**
   * Opens a file in the right panel. `line` opens the Markdown tab at that line (used by the
   * review step); `content` opens the given text instead of loading it.
   */
  async function openFile(path, { line = 0, content = null } = {}) {
    flushEdits();
    setRightPanel({ path, htmlContent: null, frontmatter: '', fetching: true, dirty: false });
    setRightPanelTab('edit');
    setTranslationHtml('');
    setTranslationDirty(false);
    try {
      const md = content ?? await getPageContent(path);
      const panel = panelFor(path, md, { mode: line ? 'source' : 'visual', isNew: !!changesRef.current[path]?.isNew });
      setRightPanel(prev => (prev?.path === path ? panel : prev));
      setRightPanelTab(panel.mode === 'source' ? 'source' : 'edit');
      if (line) setJump({ line, nonce: Date.now() });
    } catch (e) {
      setError(`Could not load ${path}: ${describeGitHubError(e)}`);
      openIfCurrent(path, null);
    }
  }

  /** The full file text the right panel currently represents. */
  function panelText(panel) {
    if (panel.mode === 'source') return panel.source;
    return joinPage(panel.frontmatter, htmlToMdBody(panel.htmlContent));
  }

  function saveRightPanel() {
    if (!rightPanel || rightPanel.fetching) return;
    upsert(rightPanel.path, panelText(rightPanel), { isNew: rightPanel.isNew });
    setRightPanel(prev => ({ ...prev, dirty: false }));
  }

  /** Visual <-> Markdown without loss (block-preserving conversion both ways). */
  function switchMode(mode) {
    if (!rightPanel || rightPanel.fetching) return;
    if (mode === rightPanel.mode || rightPanel.sourceOnly) return;
    if (mode === 'source') {
      const source = unresolveAssets(panelText(rightPanel), rightPanel.path);
      setRightPanel(prev => ({ ...prev, mode: 'source', source }));
    } else {
      const { frontmatter, content } = splitFrontmatter(rightPanel.source);
      setRightPanel(prev => ({
        ...prev, mode: 'visual', frontmatter,
        htmlContent: mdToHtml(resolveAssetsForDisplay(content, prev.path)),
        version: Date.now(),
      }));
    }
  }

  function selectTab(tab) {
    if (tab === 'source') switchMode('source');
    else switchMode('visual'); // the Translation tab shows the visual version of the page
    setRightPanelTab(tab);
  }

  const hasUnsaved = !!auth && !!rightPanel && !rightPanel.fetching
    && (rightPanel.dirty || (translationDirty && !!translationHtml.trim()));

  /** Moves whatever is being typed into the pending changes, so nothing is lost. */
  function flushEdits() {
    if (!hasUnsaved) return;
    if (rightPanel.dirty) saveRightPanel();
    if (translationDirty && translationHtml.trim()) saveTranslation();
  }

  /** Shows a loaded page only if the user has not moved to another one meanwhile. */
  function openIfCurrent(path, panel) {
    setRightPanel(prev => (prev?.path === path ? panel : prev));
  }

  function onClose() {
    if (submitting) return; // closing mid-submit would keep changes that were already sent
    // flushSync so the pending changes reach localStorage before we unmount.
    flushSync(() => flushEdits());
    closeDialog();
  }

  // Closing the browser tab mid-edit cannot save in time, so ask first.
  useEffect(() => {
    if (!hasUnsaved) return undefined;
    const warn = e => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasUnsaved]);

  function translationFilePath(docPath, lang) {
    return `i18n/${lang}/docusaurus-plugin-content-docs/current/${docPath.replace(/^docs\//, '')}`;
  }

  function saveTranslation() {
    if (!rightPanel || !translationHtml.trim()) return;
    upsert(translationFilePath(rightPanel.path, translationLang), joinPage(rightPanel.frontmatter, htmlToMdBody(translationHtml)));
    setTranslationDirty(false);
  }

  async function gtTranslateBlock(text, tgtLang) {
    const res = await fetch(
      `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=${tgtLang}&dt=t&q=${encodeURIComponent(text)}`
    );
    if (!res.ok) throw new Error(`Google Translate API error: ${res.status}`);
    const data = await res.json();
    return (data[0] || []).map(item => item[0]).join('');
  }

  async function handleGoogleTranslate() {
    if (!rightPanel) return;
    setTranslating(true);
    setTranslateError('');
    try {
      const div = document.createElement('div');
      div.innerHTML = rightPanel.htmlContent;
      const blocks = Array.from(div.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, td, th'));
      for (const block of blocks) {
        const text = block.textContent.trim();
        if (text.length < 3) continue;
        block.textContent = await gtTranslateBlock(text, translationLang);
      }
      setTranslationHtml(div.innerHTML);
      setTranslateKey(k => k + 1);
    } catch (e) {
      setTranslateError(e.message || 'Google Translate failed');
    } finally {
      setTranslating(false);
    }
  }

  async function handleAutoTranslate() {
    if (!translationProxy || !rightPanel) return;
    setTranslating(true);
    setTranslateError('');
    setTranslationHtml('');
    try {
      const result = await translateHtmlContent(rightPanel.htmlContent, translationLang, translationProxy);
      setTranslationHtml(result);
      setTranslateKey(k => k + 1);
    } catch (e) {
      setTranslateError(e.message || 'Translation failed');
    } finally {
      setTranslating(false);
    }
  }

  /* ── Operations ─────────────────────────────────────────────────────── */

  function findSiblings(targetPath) {
    function search(nodes) {
      for (let i = 0; i < nodes.length; i++) {
        if (nodes[i].path === targetPath) return nodes;
        if (nodes[i].children?.length) {
          const r = search(nodes[i].children);
          if (r) return r;
        }
      }
      return null;
    }
    return search(tree) || [];
  }

  function addSection(rawLabel) {
    const position = tree.filter(n => n.type === 'section').reduce((m, n) => Math.max(m, isFinite(n.position) ? n.position : 0), 0) + 1;
    const { slug, label } = makeChapter(rawLabel, position);
    upsert(`docs/${slug}/_category_.json`, starterCategory(label, position), { isNew: true });
    upsert(`docs/${slug}/intro.md`, starterPage('Introduction', 1), { isNew: true });
    setExpanded(prev => new Set([...prev, `docs/${slug}`]));
  }

  async function addPage(sectionNode, label) {
    flushEdits();
    const slug = slugify(label);
    const position = sectionNode.children.length + 1;
    const path = `${sectionFolder(sectionNode)}/${slug}.md`;
    upsert(path, starterPage(label, position), { isNew: true });
    // Explicit leaf chapters also need the page listed in sidebars.js.
    if (sectionNode.addFolder) {
      try { await appendSidebarEntry(sectionNode, `${sectionNode.addFolder}/${slug}`); }
      catch (e) { setError(e.message); return; }
    }
    showPanel(panelFor(path, starterPage(label, position), { isNew: true }));
  }

  // Insert a brand-new autogenerated chapter into a container section's items
  // array in sidebars.js, anchored on the section's unique overview id. Places
  // the new chapter first in the section; append-style, nothing else is touched.
  async function insertChapterInSidebar(section, label, folder) {
    const src = await getPageContent('sidebars.js');
    const esc = section.chapterAnchor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const idIdx = src.search(new RegExp(`(['"])${esc}\\1`));
    if (idIdx < 0) throw new Error(`Could not update sidebars.js: section anchor "${section.chapterAnchor}" not found`);
    const arrIdx = src.indexOf('[', idIdx);
    if (arrIdx < 0) throw new Error('Could not locate the section items array in sidebars.js');
    const indent = (src.slice(arrIdx + 1).match(/\n([ \t]+)\S/) || [, '      '])[1];
    const insertion = `\n${indent}chapter(${JSON.stringify(label)}, ${JSON.stringify(folder)}),`;
    upsert('sidebars.js', src.slice(0, arrIdx + 1) + insertion + src.slice(arrIdx + 1));
  }

  async function addChapter(sectionNode, label) {
    flushEdits();
    const folder = slugify(label);
    const pagePath = `docs/${folder}/index.md`;
    try {
      await insertChapterInSidebar(sectionNode, label, folder);
    } catch (e) {
      setError(e.message);
      return;
    }
    upsert(pagePath, starterPage(label, 1), { isNew: true });
    setPendingChapters(prev => [
      ...prev.filter(c => c.folder !== folder),
      { parentPath: sectionNode.path, folder, label, pagePath, pageLabel: label },
    ]);
    setExpanded(prev => new Set([...prev, sectionNode.path, `group:pending:${folder}`]));
    showPanel(panelFor(pagePath, starterPage(label, 1), { isNew: true }));
  }

  async function addSubPage(pageNode, label) {
    const parentDir = pageNode.path.replace(/\/[^/]+\.md$/, '');
    const pageSlug = pageNode.slug;
    const newDirPath = `${parentDir}/${pageSlug}`;

    setNodeLoading(pageNode.path, true);
    try {
      const origContent = await getPageContent(pageNode.path);
      const newSlug = slugify(label);

      upsert(`${newDirPath}/_category_.json`, starterCategory(pageNode.label, pageNode.position != null && isFinite(pageNode.position) ? pageNode.position : 99), { isNew: true });
      upsert(`${newDirPath}/index.md`, origContent, { isNew: true });
      upsert(`${newDirPath}/${newSlug}.md`, starterPage(label, 2), { isNew: true });
      del(pageNode.path);
      if (rightPanel?.path === pageNode.path) setRightPanel(null);
      setExpanded(prev => new Set([...prev, newDirPath]));
    } catch (e) {
      setError(`Could not load page content: ${e.message}`);
    } finally {
      setNodeLoading(pageNode.path, false);
    }
  }

  function renameSection(node, newLabel) {
    const catPath = `${node.path}/_category_.json`;
    const existing = changes[catPath]?.op === 'upsert' ? JSON.parse(changes[catPath].content) : node.categoryData || {};
    upsert(catPath, JSON.stringify({ ...existing, label: newLabel }, null, 2));
  }

  async function renamePage(node, newLabel) {
    setNodeLoading(node.path, true);
    try {
      const content = await getPageContent(node.path);
      upsert(node.path, setFrontmatterField(content, 'sidebar_label', JSON.stringify(newLabel)));
    } catch (e) {
      setError(`Could not load page: ${e.message}`);
    } finally {
      setNodeLoading(node.path, false);
    }
  }

  function renameNode(node, newLabel) {
    if (node.type === 'section') renameSection(node, newLabel);
    else renamePage(node, newLabel);
  }

  async function moveSectionPosition(node, newPos) {
    const catPath = `${node.path}/_category_.json`;
    const existing = changes[catPath]?.op === 'upsert' ? JSON.parse(changes[catPath].content) : node.categoryData || {};
    upsert(catPath, JSON.stringify({ ...existing, position: newPos }, null, 2));
  }

  async function movePagePosition(node, newPos) {
    setNodeLoading(node.path, true);
    try {
      const content = await getPageContent(node.path);
      upsert(node.path, setFrontmatterField(content, 'sidebar_position', newPos));
    } catch (e) {
      setError(`Could not reorder page: ${e.message}`);
    } finally {
      setNodeLoading(node.path, false);
    }
  }

  async function moveNode(node, direction) {
    const siblings = findSiblings(node.path);
    const idx = siblings.findIndex(s => s.path === node.path);
    if (idx < 0) return;
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= siblings.length) return;
    const sibling = siblings[swapIdx];
    if (node.type === 'section') moveSectionPosition(node, swapIdx + 1);
    else await movePagePosition(node, swapIdx + 1);
    if (sibling.type === 'section') moveSectionPosition(sibling, idx + 1);
    else await movePagePosition(sibling, idx + 1);
  }

  function deleteNode(node) {
    if (!window.confirm(`Delete "${node.label}"? This cannot be undone until the PR is cancelled.`)) return;
    del(node.path);
    if (rightPanel?.path === node.path) setRightPanel(null);
  }

  /* ── Submit ─────────────────────────────────────────────────────────── */

  /**
   * Gathers every edit, then opens "Review your changes": the latest version of every file is
   * read from GitHub, newer upstream edits are merged in (or the file is blocked), and the checker
   * runs. Nothing is sent until the contributor presses "Create pull request" there.
   */
  function requestSubmit() {
    if (!auth?.token) { setSubmitError('Connect your GitHub account first.'); return; }
    flushSync(() => flushEdits()); // so changesRef holds what was just typed
    setSubmitError('');
    review.setCoAuthor({});
    review.start(changesRef.current, { token: auth.token, author: authorName });
  }

  function rerunReview(notice = '') {
    if (!auth?.token) return;
    review.start(changesRef.current, { token: auth.token, author: authorName, notice });
  }

  /** "Edit this page" / "Fix line N" in the review: close it and open that file. */
  function editFromReview(path, line) {
    review.close();
    openFile(path, { line: line || 0 });
  }

  /** "Remove from my changes" in the review. */
  function removeFromReview(path) {
    flushSync(() => undoChange(path));
    if (Object.keys(changesRef.current).length === 0) review.close();
    else rerunReview();
  }

  /**
   * "Start again from the latest version": the pending change is rebuilt on the newest text
   * (with every non-clashing edit re-applied), the contributor's full text is kept to copy from,
   * and the page opens in the Markdown tab at the first clash.
   */
  function restartFromLatest(file) {
    const latest = file.latest;
    if (!latest?.exists) return;
    const content = reapplyOnLatest(file);
    baseInfo.current[file.path] = { base: latest.text, baseSha: latest.sha };
    setPageCache(prev => ({ ...prev, [file.path]: latest.text }));
    setRescued(prev => ({ ...prev, [file.path]: { text: file.ours, savedAt: new Date().toISOString() } }));
    flushSync(() => setChanges(prev => ({
      ...prev,
      [file.path]: { op: 'upsert', content, base: latest.text, baseSha: latest.sha },
    })));
    review.close();
    const firstClash = file.block?.regions?.[0]?.oursStart || 0;
    openFile(file.path, { content, line: isMarkdown(file.path) ? Math.max(1, firstClash) : 1 });
  }

  async function handleSubmit() {
    if (!auth?.token) { setSubmitError('Connect your GitHub account first.'); return; }
    const files = review.state.files;
    const opts = { coAuthor: review.coAuthor, name: authorName };
    const changeList = commitChanges(files, opts);
    if (changeList.length === 0) { setSubmitError('No changes to submit.'); review.close(); return; }

    setSubmitting(true);
    setSubmitError('');
    try {
      const pr = await createStructurePR({
        token: auth.token,
        changes: changeList,
        prTitle: `Contribute: playbook edits (${changeList.length} file${changeList.length > 1 ? 's' : ''})`,
        prBody: buildPrBody(files, { ...opts, username: auth.username }),
      });
      setSuccess(pr);
      // Clear persisted changes after successful PR
      setChanges({});
      setPendingChapters([]);
      setRescued({});
      review.close();
    } catch (e) {
      if (e?.code === 'stale') {
        rerunReview('Some pages changed on GitHub while you were reviewing, so nothing was sent. The review below has been updated: please look at it again, then create the pull request.');
      } else {
        setSubmitError(describeGitHubError(e));
        review.close();
      }
    } finally {
      setSubmitting(false);
    }
  }

  const pendingList = Object.entries(changes).map(([path, c]) => ({ path, ...c }));

  /* ── Render ─────────────────────────────────────────────────────────── */

  return (
    <div
      className={styles.overlay}
      onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className={`${styles.modal}${fullscreen ? ` ${styles.modalFullscreen}` : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="Contribute to the Playbook"
        ref={modalRef}
        onKeyDown={e => trapTab(e, modalRef.current)}
        style={fullscreen ? undefined : {
          width: modalSize.width,
          height: modalSize.height,
          // Never larger than the window (the stored size is for big screens).
          maxWidth: 'calc(100vw - 16px)',
          maxHeight: 'calc(100dvh - 16px)',
          ...(modalPos ? { position: 'absolute', left: modalPos.x, top: modalPos.y } : {}),
        }}
      >
        {/* Header — drag to reposition */}
        <div className={styles.modalHeader} onMouseDown={handleHeaderMouseDown}>
          <div className={styles.headerLeft}>
            <h2 className={styles.modalTitle}>Contribute to the Playbook</h2>
          </div>
          <button className={styles.closeBtn} onClick={onClose} aria-label="Close">✕</button>
        </div>

        {/* Body */}
        <div className={styles.modalBody} style={{ position: 'relative' }}>
          {success ? (
            <div className={styles.successBox}>
              <div className={styles.successIcon}>✓</div>
              <p className={styles.successText}>Pull request created!</p>
              <a href={success.url} target="_blank" rel="noreferrer noopener" className={styles.prLink}>
                View PR #{success.number} on GitHub →
              </a>
              <p className={styles.successNote}>A maintainer will review and merge your changes. Thank you!</p>
              <p className={styles.successNote}>
                Any further edit you submit from here will be a new, separate pull request.
              </p>
              <button className={styles.closeSuccessBtn} onClick={onClose}>Close</button>
            </div>
          ) : (
            <div
              className={styles.editorLayout}
              style={{ gridTemplateColumns: leftHidden ? `32px 0px 1fr` : `${leftWidth}px 4px 1fr` }}
            >

              {/* ── Left panel ── */}
              <div className={`${styles.leftPanel}${leftHidden ? ` ${styles.leftPanelHidden}` : ''}`}>
                {leftHidden ? (
                  <button
                    className={styles.panelExpandTab}
                    onClick={() => setLeftHidden(false)}
                    title="Show structure panel"
                    type="button"
                  >
                    <span>❯</span>
                    <span className={styles.panelExpandLabel}>Structure</span>
                  </button>
                ) : (
                <div className={styles.treePanelHeader}>
                  <div className={styles.treePanelTitleRow}>
                    <span className={styles.treePanelTitle}>Playbook pages</span>
                    <button
                      className={styles.hideStructureBtn}
                      onClick={() => setLeftHidden(true)}
                      title="Hide structure panel"
                      type="button"
                    >
                      ❮
                    </button>
                  </div>
                  {(!CONTENT_ONLY || CONTENT_STRUCTURE_EDITS) && (
                  <div className={styles.treePanelHeaderActions}>
                    {!CONTENT_ONLY && (
                    <button
                      className={styles.addSectionBtn}
                      onClick={() => setActiveForm('root:add-section')}
                      disabled={!auth}
                      title={!auth ? 'Sign in with GitHub to make changes' : undefined}
                      type="button"
                    >
                      + Section
                    </button>
                    )}
                    <button
                      className={styles.uploadBtn}
                      disabled={!auth}
                      title={!auth ? 'Sign in with GitHub to upload a document' : 'Upload a document as a new page in a chapter'}
                      type="button"
                      onClick={() => uploadInputRef.current?.click()}
                    >
                      Upload document
                    </button>
                    <input
                      ref={uploadInputRef}
                      type="file"
                      accept=".md,.mdx,.txt,.html,.htm,.docx,.pdf"
                      multiple
                      style={{ display: 'none' }}
                      onChange={handleUploadFile}
                    />
                  </div>
                  )}
                </div>
                )}

                {!leftHidden && changesNotStored && (
                  <div className={styles.errorBox} role="alert">
                    This browser could not store your pending changes (its storage is full). They are kept only
                    while this window stays open: submit them now, or remove large images, so nothing is lost.
                  </div>
                )}
                {!leftHidden && CONTENT_ONLY && error && (
                  <div className={styles.errorBox} role="alert">
                    {error}{' '}
                    <button type="button" style={{ marginLeft: '0.5rem', fontSize: '0.8rem', cursor: 'pointer' }} onClick={() => setError('')}>Dismiss</button>
                  </div>
                )}
                {!leftHidden && (CONTENT_ONLY ? (!structure && !structureError) : loading) ? (
                  <div className={styles.stateBox}>Loading structure…</div>
                ) : (CONTENT_ONLY ? structureError : error) ? (
                  <div className={styles.errorBox}>
                    {CONTENT_ONLY ? structureError : error}
                    {error.includes('rate limit') && !auth && (
                      <p style={{ marginTop: '0.5rem', fontSize: '0.8rem', opacity: 0.85 }}>
                        Sign in with GitHub below to load the tree using your authenticated quota.
                      </p>
                    )}
                    {error.includes('rate limit') && auth && (
                      <button
                        type="button"
                        style={{ marginTop: '0.5rem', padding: '0.25rem 0.75rem', fontSize: '0.8rem', cursor: 'pointer' }}
                        onClick={() => loadTree(auth.token)}
                      >
                        Retry
                      </button>
                    )}
                  </div>
                ) : (
                  <div className={styles.treeScroll}>
                    {tree.map(node => (
                      <TreeRow
                        key={node.path}
                        node={node}
                        depth={0}
                        siblings={tree}
                        expanded={expanded}
                        onToggle={path => setExpanded(prev => {
                          const n = new Set(prev);
                          n.has(path) ? n.delete(path) : n.add(path);
                          return n;
                        })}
                        activeForm={activeForm}
                        onSetActiveForm={setActiveForm}
                        onAddPage={addPage}
                        onAddSection={addSection}
                        onAddChapter={addChapter}
                        onAddSubPage={addSubPage}
                        onRename={renameNode}
                        onMoveUp={n => moveNode(n, 'up')}
                        onMoveDown={n => moveNode(n, 'down')}
                        onDelete={deleteNode}
                        onEditPage={handleEditPage}
                        onEditSection={handleEditSection}
                        editingPath={rightPanel?.path}
                        loadingPaths={loadingPaths}
                        locked={!auth}
                        contentOnly={CONTENT_ONLY}
                        structureEdits={CONTENT_STRUCTURE_EDITS}
                      />
                    ))}

                    {activeForm === 'root:add-section' && (
                      <div style={{ paddingLeft: 8, paddingTop: 4 }}>
                        <InlineForm
                          placeholder="Section title, e.g. Evaluation Methods"
                          onConfirm={label => { addSection(label); setActiveForm(null); }}
                          onCancel={() => setActiveForm(null)}
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Footer: pending + auth + submit — hidden when panel is collapsed */}
                {!leftHidden && <div className={styles.leftPanelFooter}>
                  {pendingList.length > 0 && (
                    <div className={styles.pendingSection}>
                      <div className={styles.pendingSectionTitle}>
                        <span>
                          Pending changes
                          <span className={styles.changeCount}>{pendingList.length}</span>
                        </span>
                        <button
                          className={styles.clearAllBtn}
                          onClick={clearAllChanges}
                          type="button"
                          title="Discard all changes"
                        >
                          Clear all
                        </button>
                      </div>
                      <p className={styles.pendingHint}>
                        Keep editing other pages. Everything listed here goes into one pull request when you submit.
                      </p>
                      <ul className={styles.changeList}>
                        {pendingList.map(c => (
                          <li key={c.path} className={styles.changeItem}>
                            <span className={`${styles.changeOp} ${c.op === 'delete' ? styles.opDelete : styles.opUpsert}`}>
                              {c.op === 'delete' ? '–' : '+'}
                            </span>
                            <span className={styles.changePath} title={c.path}>
                              {c.path.replace('docs/', '')}
                            </span>
                            <button
                              className={styles.undoBtn}
                              onClick={() => undoChange(c.path)}
                              title="Undo"
                              type="button"
                            >
                              ↩
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <AuthPanel
                    auth={auth}
                    clientId={oauthClientId}
                    proxyUrl={oauthProxyUrl}
                    callbackUrl={oauthCallbackUrl}
                    onConnect={handleConnect}
                    onDisconnect={handleDisconnect}
                  />

                  {submitError && (() => {
                    // Extract fork URL if present
                    const forkUrlMatch = submitError.match(/https:\/\/github\.com\/[^/]+\/playbook/);
                    const forkUrl = forkUrlMatch ? forkUrlMatch[0] : null;
                    const isForkError = submitError.includes('don\'t have write access');

                    if (isForkError && forkUrl) {
                      return (
                        <div className={styles.submitErrorBox} style={{ display: 'flex', flexDirection: 'column', maxHeight: '70vh' }}>
                          <div className={styles.submitErrorHeader} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem' }}>
                            <span>Fork Required to Contribute</span>
                            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                              <button
                                className={clsx('button', styles.primaryButton)}
                                onClick={requestSubmit}
                                disabled={submitting}
                                style={{ padding: '0.35rem 0.8rem', fontSize: '0.8rem', whiteSpace: 'nowrap' }}
                                type="button"
                              >
                                {submitting ? 'Retrying…' : 'Retry'}
                              </button>
                              <button
                                className={styles.closeBtn}
                                onClick={() => setSubmitError('')}
                                type="button"
                              >✕</button>
                            </div>
                          </div>
                          <div className={styles.submitErrorBody} style={{ flex: 1, minHeight: 0, paddingTop: '0.75rem' }}>
                            <p style={{ marginTop: 0, fontSize: '0.9rem', color: '#666', marginBottom: '1rem' }}>
                              Follow these 3 steps to contribute:
                            </p>

                            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                              {/* Step 1 */}
                              <div style={{ display: 'flex', gap: '0.75rem' }}>
                                <div style={{ fontSize: '1.2rem', fontWeight: 'bold', color: '#2e8555', minWidth: '2rem', flexShrink: 0 }}>1</div>
                                <div style={{ flex: 1 }}>
                                  <div style={{ fontWeight: '600', marginBottom: '0.3rem' }}>Fork the repository</div>
                                  <button
                                    style={{
                                      background: 'none',
                                      border: 'none',
                                      color: '#0969da',
                                      cursor: 'pointer',
                                      textDecoration: 'underline',
                                      padding: 0,
                                      font: 'inherit',
                                      fontSize: '0.9rem'
                                    }}
                                    onClick={() => window.open(`https://github.com/warakacommunity/playbook/fork`, '_blank')}
                                    type="button"
                                  >
                                    Click here to fork on GitHub →
                                  </button>
                                </div>
                              </div>

                              {/* Step 2 */}
                              <div style={{ display: 'flex', gap: '0.75rem' }}>
                                <div style={{ fontSize: '1.2rem', fontWeight: 'bold', color: '#2e8555', minWidth: '2rem', flexShrink: 0 }}>2</div>
                                <div>
                                  <div style={{ fontWeight: '600' }}>Wait 10-15 seconds</div>
                                  <div style={{ fontSize: '0.9rem', color: '#666', marginTop: '0.2rem' }}>
                                    GitHub needs time to create your fork
                                  </div>
                                </div>
                              </div>

                              {/* Step 3 */}
                              <div style={{ display: 'flex', gap: '0.75rem' }}>
                                <div style={{ fontSize: '1.2rem', fontWeight: 'bold', color: '#2e8555', minWidth: '2rem', flexShrink: 0 }}>3</div>
                                <div style={{ flex: 1 }}>
                                  <div style={{ fontWeight: '600' }}>Click Retry (top right)</div>
                                  <div style={{ fontSize: '0.9rem', color: '#666', marginTop: '0.2rem' }}>
                                    Fork: <code style={{ background: '#f0f0f0', padding: '2px 4px', borderRadius: '3px', fontSize: '0.85rem' }}>{forkUrl.replace('https://github.com/', '')}</code>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                          <div style={{ borderTop: '1px solid #f5c6cb', padding: '0.75rem 1rem', display: 'flex', gap: '0.5rem', flexShrink: 0, backgroundColor: '#fff0f0', justifyContent: 'flex-end' }}>
                            <button
                              className={clsx('button', styles.secondaryButton)}
                              onClick={() => window.open(forkUrl, '_blank')}
                              style={{ padding: '0.35rem 0.8rem', fontSize: '0.8rem' }}
                              type="button"
                            >
                              View fork
                            </button>
                          </div>
                        </div>
                      );
                    }

                    // Fallback for other errors
                    return (
                      <div className={styles.submitErrorBox}>
                        <div className={styles.submitErrorHeader}>
                          <span>Cannot Submit PR</span>
                          <button
                            className={styles.closeBtn}
                            onClick={() => setSubmitError('')}
                            type="button"
                          >✕</button>
                        </div>
                        <div className={styles.submitErrorBody}>
                          <p style={{ whiteSpace: 'pre-wrap', lineHeight: '1.6' }}>{submitError}</p>
                          <div style={{ marginTop: '1rem', display: 'flex', gap: '0.5rem' }}>
                            <button
                              className={clsx('button', styles.primaryButton)}
                              onClick={requestSubmit}
                              disabled={submitting}
                              style={{ flex: 1 }}
                              type="button"
                            >
                              {submitting ? 'Retrying…' : 'Retry'}
                            </button>
                            <button
                              className={clsx('button', styles.secondaryButton)}
                              onClick={() => setSubmitError('')}
                              style={{ flex: 1 }}
                              type="button"
                            >
                              Dismiss
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  <div className={styles.submitRow}>
                    <button className={styles.cancelBtn} onClick={onClose} type="button">Close</button>
                    <button
                      className={styles.submitBtn}
                      onClick={requestSubmit}
                      disabled={submitting || (pendingList.length === 0 && !hasUnsaved) || !auth}
                      title={!auth ? 'Connect GitHub first' : pendingList.length === 0 && !hasUnsaved ? 'No changes to submit' : 'Submit every pending change as one pull request'}
                      type="button"
                    >
                      {submitting ? 'Creating PR…' : `Submit${pendingList.length > 0 ? ` (${pendingList.length})` : ''} as one PR`}
                    </button>
                  </div>
                </div>}
              </div>

              {/* ── Panel splitter ── */}
              <div
                className={styles.splitter}
                onMouseDown={handleSplitterMouseDown}
                title="Drag to resize panels"
              />

              {/* ── Right panel: content editor ── */}
              <div className={styles.rightPanel}>
                {rightPanel ? (
                  rightPanel.fetching ? (
                    <div className={styles.rightPanelPlaceholder}>
                      <span className={styles.rightPanelPlaceholderIcon}>⋯</span>
                      <p>Loading page content…</p>
                    </div>
                  ) : (
                    <>
                      {/* ── Tab bar ── */}
                      <div className={styles.rightPanelHeader}>
                        <div className={styles.rightPanelTabs} role="tablist" aria-label="Editing mode">
                          {!rightPanel.sourceOnly && (
                            <button
                              className={`${styles.rightPanelTab} ${rightPanelTab === 'edit' ? styles.rightPanelTabActive : ''}`}
                              onClick={() => selectTab('edit')}
                              role="tab"
                              aria-selected={rightPanelTab === 'edit'}
                              title="Edit the page as it will look"
                              type="button"
                            >
                              Visual
                            </button>
                          )}
                          <button
                            className={`${styles.rightPanelTab} ${rightPanelTab === 'source' ? styles.rightPanelTabActive : ''}`}
                            onClick={() => selectTab('source')}
                            role="tab"
                            aria-selected={rightPanelTab === 'source'}
                            title="Edit the Markdown text of the page directly"
                            type="button"
                          >
                            {rightPanel.sourceOnly ? 'Source' : 'Markdown'}
                          </button>
                          {!rightPanel.sourceOnly && !rightPanel.path.startsWith('i18n/') && (
                            <button
                              className={`${styles.rightPanelTab} ${rightPanelTab === 'translate' ? styles.rightPanelTabActive : ''}`}
                              onClick={() => selectTab('translate')}
                              role="tab"
                              aria-selected={rightPanelTab === 'translate'}
                              disabled={!auth}
                              title={!auth ? 'Sign in with GitHub to contribute translations' : undefined}
                              type="button"
                            >
                              Translation
                            </button>
                          )}
                        </div>
                        <div className={styles.rightPanelActions}>
                          {rightPanelTab !== 'translate' ? (
                            <button
                              className={styles.rightPanelSaveBtn}
                              type="button"
                              onClick={saveRightPanel}
                              disabled={!auth}
                              title={!auth ? 'Sign in with GitHub to save changes' : undefined}
                            >
                              Save to changes
                            </button>
                          ) : (
                            <button
                              className={styles.rightPanelSaveBtn}
                              type="button"
                              onClick={saveTranslation}
                              disabled={!auth || !translationHtml.trim()}
                              title={!auth ? 'Sign in with GitHub to save' : !translationHtml.trim() ? 'Add a translation first' : undefined}
                            >
                              Save translation
                            </button>
                          )}
                          <button
                            className={styles.rightPanelCloseBtn}
                            type="button"
                            onClick={() => { flushEdits(); setRightPanel(null); }}
                            title="Close editor"
                          >
                            ✕
                          </button>
                        </div>
                      </div>

                      {/* ── Text kept after "Start again from the latest version" ── */}
                      {rescued[rightPanel.path] && (
                        <div className={styles.rescuedBox} role="note">
                          <div className={styles.rescuedHead}>
                            <strong>Your earlier version of this page is kept here.</strong>
                            <span>The page now starts from the newest version, with your changes that did not clash already added. Copy what you still need from your earlier version.</span>
                          </div>
                          <details>
                            <summary>Show my earlier version</summary>
                            <textarea className={styles.rescuedText} readOnly rows={8} value={rescued[rightPanel.path].text} aria-label="Your earlier version of this page" />
                          </details>
                          <div className={styles.rescuedActions}>
                            <button
                              type="button"
                              className={clsx('button', styles.secondaryButton)}
                              onClick={() => { try { navigator.clipboard?.writeText(rescued[rightPanel.path].text); } catch { /* use the text box */ } }}
                            >
                              Copy my earlier version
                            </button>
                            <button
                              type="button"
                              className={clsx('button', styles.secondaryButton)}
                              onClick={() => setRescued(prev => { const n = { ...prev }; delete n[rightPanel.path]; return n; })}
                            >
                              I am done with it
                            </button>
                          </div>
                        </div>
                      )}

                      {/* ── Markdown (source) tab ── */}
                      {rightPanelTab === 'source' && (
                        <div className={styles.rightPanelBody} style={{ position: 'relative' }}>
                          <SourceEditor
                            key={`${rightPanel.path}-${rightPanel.version}`}
                            value={rightPanel.source ?? ''}
                            onChange={text => setRightPanel(prev => ({ ...prev, source: text, dirty: true }))}
                            path={rightPanel.path}
                            originalMd={changes[rightPanel.path]?.base ?? baseInfo.current[rightPanel.path]?.base ?? ''}
                            jump={jump}
                            disabled={!auth}
                          />
                          {!auth && (
                            <div className={styles.editorLockOverlay}>
                              <span className={styles.editorLockMsg}>
                                🔒 Sign in with GitHub to edit pages
                              </span>
                            </div>
                          )}
                        </div>
                      )}

                      {/* ── Visual tab ── */}
                      {rightPanelTab === 'edit' && (
                        <div className={styles.rightPanelBody} style={{ position: 'relative' }}>
                          <WysiwygEditor
                            key={`${rightPanel.path}-${rightPanel.version || 0}`}
                            initialHtml={rightPanel.htmlContent}
                            onChange={html => setRightPanel(prev => ({ ...prev, htmlContent: html, dirty: true }))}
                            onRequestSource={() => selectTab('source')}
                            pagePath={rightPanel.path}
                            referenceIds={refIdList || undefined}
                          />
                          {!auth && (
                            <div className={styles.editorLockOverlay}>
                              <span className={styles.editorLockMsg}>
                                🔒 Sign in with GitHub to edit pages
                              </span>
                            </div>
                          )}
                        </div>
                      )}

                      {/* ── Translation tab — side-by-side ── */}
                      {rightPanelTab === 'translate' && (
                        <div className={styles.translatePanel}>
                          {/* Toolbar */}
                          <div className={styles.translateToolbar}>
                            <label className={styles.translateLangLabel}>Target language</label>
                            <select
                              className={styles.translateLangSelect}
                              value={translationLang}
                              onChange={e => { flushEdits(); setTranslationLang(e.target.value); setTranslationHtml(''); setTranslationDirty(false); setTranslateError(''); }}
                            >
                              <option value="ha">Hausa</option>
                              <option value="am">Amharic</option>
                              <option value="sw">Swahili</option>
                              <option value="fr">Français</option>
                              <option value="pt">Português</option>
                            </select>
                            {translationProxy && (
                              <button
                                className={styles.translateAutoBtn}
                                type="button"
                                onClick={handleAutoTranslate}
                                disabled={translating || !SUPPORTED_AUTO_TRANSLATE.has(translationLang)}
                                title="Generate a draft translation (Helsinki-NLP for European languages, MyMemory for African languages)"
                              >
                                {translating ? 'Translating…' : 'Auto-translate'}
                              </button>
                            )}
                            <button
                              className={styles.translateOpenBtn}
                              type="button"
                              onClick={handleGoogleTranslate}
                              disabled={translating}
                              title="Translate using Google Translate API"
                            >
                              {translating ? 'Translating…' : '🌐 Google Translate'}
                            </button>
                          </div>
                          {translateError && (
                            <div className={styles.translateError}>
                              {translateError}
                            </div>
                          )}

                          {/* Side-by-side panes */}
                          <div
                            className={styles.translateSplitView}
                            style={{ gridTemplateColumns: translateSplitWidth ? `${translateSplitWidth}px 4px 1fr` : '1fr 4px 1fr' }}
                          >
                            {/* Left: original read-only */}
                            <div className={styles.translateSide}>
                              <div className={styles.translateSideHeader}>English (original)</div>
                              <div
                                className={styles.translateOriginalContent}
                                dangerouslySetInnerHTML={{ __html: rightPanel.htmlContent }}
                              />
                            </div>

                            <div
                              className={styles.splitter}
                              onMouseDown={handleTranslateSplitterMouseDown}
                              title="Drag to resize"
                            />

                            {/* Right: translation editor */}
                            <div className={styles.translateSide}>
                              <div className={styles.translateSideHeader}>
                                Translation
                              </div>
                              <div className={styles.translateEditorBody}>
                                <WysiwygEditor
                                  key={`${rightPanel.path}-${translationLang}-${translateKey}`}
                                  initialHtml={translationHtml}
                                  onChange={html => { setTranslationHtml(html); setTranslationDirty(true); }}
                                  pagePath={rightPanel.path}
                                  referenceIds={refIdList || undefined}
                                />
                                {!auth && (
                                  <div className={styles.editorLockOverlay}>
                                    <span className={styles.editorLockMsg}>
                                      🔒 Sign in with GitHub to save translations
                                    </span>
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      )}
                    </>
                  )
                ) : (
                  <div className={styles.rightPanelPlaceholder}>
                    <span className={styles.rightPanelPlaceholderIcon}>📄</span>
                    <p>Click <strong>✎</strong> next to any page to edit its content here.</p>
                    <p className={styles.rightPanelPlaceholderHint}>
                      Edit as many pages as you like: they are collected in this browser and go into one pull request when you submit.
                      You can close and reopen this dialog without losing your work.
                    </p>
                  </div>
                )}
              </div>

            </div>
          )}

        </div>

        {/* Footer bar */}
        <div className={styles.modalFooterBar}>
          <button
            type="button"
            className={styles.fullscreenBtn}
            onClick={() => setFullscreen(f => !f)}
            title={fullscreen ? 'Exit full screen' : 'Full screen'}
          >
            {fullscreen ? (
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M8 3v3a2 2 0 0 1-2 2H3"/><path d="M21 8h-3a2 2 0 0 1-2-2V3"/>
                <path d="M3 16h3a2 2 0 0 1 2 2v3"/><path d="M16 21v-3a2 2 0 0 1 2-2h3"/>
              </svg>
            ) : (
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/>
                <path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>
              </svg>
            )}
            {fullscreen ? 'Exit full screen' : 'Full screen'}
          </button>
        </div>

        {/* Review your changes before creating the pull request */}
        {review.state.open && (
          <div className={styles.confirmOverlay}>
            <ReviewPanel
              files={review.state.files}
              loading={review.state.loading}
              error={review.state.error}
              notice={review.state.notice}
              coAuthor={review.coAuthor}
              name={authorName}
              submitting={submitting}
              onToggleCoAuthor={review.toggleCoAuthor}
              onEdit={editFromReview}
              onRestart={restartFromLatest}
              onRemove={removeFromReview}
              onRetry={() => rerunReview()}
              onClose={() => { if (!submitting) review.close(); }}
              onSubmit={handleSubmit}
            />
          </div>
        )}

        {/* Upload preview overlay */}
        {uploadPreview && (
          <div className={styles.uploadOverlay}>
            <div className={styles.uploadPreviewPanel}>
              <div className={styles.uploadPreviewHeader}>
                <span className={styles.uploadPreviewFileName}>{uploadPreview.fileName}</span>
                <button
                  className={styles.closeBtn}
                  onClick={() => setUploadPreview(null)}
                  aria-label="Close preview"
                  type="button"
                >✕</button>
              </div>
              <div className={styles.uploadPreviewBody}>
                <div className={styles.uploadTitleRow}>
                  <label className={styles.uploadTitleLabel}>Page title</label>
                  <input
                    className={styles.uploadTitleInput}
                    value={uploadPreview.title}
                    onChange={e => {
                      const newTitle = e.target.value;
                      setUploadPreview(prev => ({
                        ...prev,
                        title: newTitle,
                        markdown: prev.titleFromH1
                          ? prev.markdown.replace(/^#\s+.+$/m, `# ${newTitle}`)
                          : prev.markdown,
                      }));
                    }}
                  />
                </div>
                <div
                  className={styles.uploadPreviewContent}
                  dangerouslySetInnerHTML={{ __html: mdToHtml(uploadPreview.markdown) }}
                />
              </div>
              <div className={styles.uploadPreviewFooter}>
                <div className={styles.uploadPlacement}>
                  <span className={styles.uploadTitleLabel}>Place as</span>
                  {!CONTENT_ONLY ? (
                    <div className={styles.uploadRadioGroup}>
                      {[
                        { value: 'page',       label: 'New page in section' },
                        { value: 'section',    label: 'New top-level section' },
                        { value: 'subsection', label: 'Sub-section under section' },
                      ].map(({ value, label }) => (
                        <label key={value} className={styles.uploadRadioLabel}>
                          <input
                            type="radio"
                            name="uploadPlacement"
                            value={value}
                            checked={uploadPlacement === value}
                            onChange={() => setUploadPlacement(value)}
                          />
                          {label}
                        </label>
                      ))}
                    </div>
                  ) : (
                    <span style={{ fontSize: '0.85rem', opacity: 0.8 }}>New page in an editable chapter</span>
                  )}

                  {(uploadPlacement === 'page' || uploadPlacement === 'subsection') && (
                    <div className={styles.uploadSectionPicker}>
                      <label className={styles.uploadTitleLabel}>
                        {CONTENT_ONLY ? 'Chapter' : uploadPlacement === 'page' ? 'Section' : 'Parent section'}
                      </label>
                      <select
                        className={styles.uploadSectionSelect}
                        value={uploadTargetSection}
                        onChange={e => setUploadTargetSection(e.target.value)}
                      >
                        {(CONTENT_ONLY ? addableSectionOptions(tree) : flatSections(tree)).map(n => (
                          <option key={n.path} value={n.path}>{n.label}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  {!CONTENT_ONLY && (uploadPlacement === 'section' || uploadPlacement === 'subsection') && (
                    <div className={styles.uploadSectionPicker}>
                      <label className={styles.uploadTitleLabel}>Section name</label>
                      <input
                        className={styles.uploadTitleInput}
                        placeholder={uploadPreview?.title}
                        value={uploadSectionName}
                        onChange={e => setUploadSectionName(e.target.value)}
                      />
                    </div>
                  )}
                </div>

                <div className={styles.uploadPreviewActions}>
                  <button
                    className={styles.cancelBtn}
                    onClick={() => setUploadPreview(null)}
                    type="button"
                  >Cancel</button>
                  <button
                    className={styles.submitBtn}
                    onClick={handleConfirmUpload}
                    disabled={
                      (uploadPlacement === 'page' || uploadPlacement === 'subsection') && !uploadTargetSection
                    }
                    type="button"
                  >Add to Playbook →</button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Batch upload overlay */}
        {uploadBatch && (
          <div className={styles.uploadOverlay}>
            <div className={styles.uploadPreviewPanel}>
              <div className={styles.uploadPreviewHeader}>
                <span className={styles.uploadPreviewFileName}>
                  Upload {uploadBatch.length} documents
                </span>
                <button
                  className={styles.closeBtn}
                  onClick={() => setUploadBatch(null)}
                  aria-label="Close"
                  type="button"
                >✕</button>
              </div>
              <div className={styles.uploadPreviewBody}>
                <div className={styles.batchList}>
                  {uploadBatch.map((item, idx) => (
                    <div key={idx} className={styles.batchItem}>
                      <span className={styles.batchItemName}>{item.fileName}</span>
                      <input
                        className={styles.uploadTitleInput}
                        value={item.title}
                        onChange={e => {
                          const newTitle = e.target.value;
                          setUploadBatch(prev => prev.map((it, i) => i !== idx ? it : {
                            ...it,
                            title: newTitle,
                            markdown: it.titleFromH1
                              ? it.markdown.replace(/^#\s+.+$/m, `# ${newTitle}`)
                              : it.markdown,
                          }));
                        }}
                      />
                      <button
                        className={styles.batchRemoveBtn}
                        type="button"
                        title="Remove from batch"
                        onClick={() => setUploadBatch(prev => prev.filter((_, i) => i !== idx))}
                      >✕</button>
                    </div>
                  ))}
                </div>
              </div>
              <div className={styles.uploadPreviewFooter}>
                <div className={styles.uploadPlacement}>
                  <span className={styles.uploadTitleLabel}>Place as</span>
                  {!CONTENT_ONLY ? (
                    <div className={styles.uploadRadioGroup}>
                      {[
                        { value: 'page',       label: 'Pages in existing section' },
                        { value: 'section',    label: 'New top-level section' },
                        { value: 'subsection', label: 'Sub-section under section' },
                      ].map(({ value, label }) => (
                        <label key={value} className={styles.uploadRadioLabel}>
                          <input
                            type="radio"
                            name="batchPlacement"
                            value={value}
                            checked={uploadPlacement === value}
                            onChange={() => setUploadPlacement(value)}
                          />
                          {label}
                        </label>
                      ))}
                    </div>
                  ) : (
                    <span style={{ fontSize: '0.85rem', opacity: 0.8 }}>New pages in an editable chapter</span>
                  )}
                  {(uploadPlacement === 'page' || uploadPlacement === 'subsection') && (
                    <div className={styles.uploadSectionPicker}>
                      <label className={styles.uploadTitleLabel}>
                        {CONTENT_ONLY ? 'Chapter' : uploadPlacement === 'page' ? 'Section' : 'Parent section'}
                      </label>
                      <select
                        className={styles.uploadSectionSelect}
                        value={uploadTargetSection}
                        onChange={e => setUploadTargetSection(e.target.value)}
                      >
                        {(CONTENT_ONLY ? addableSectionOptions(tree) : flatSections(tree)).map(n => (
                          <option key={n.path} value={n.path}>{n.label}</option>
                        ))}
                      </select>
                    </div>
                  )}
                  {!CONTENT_ONLY && (uploadPlacement === 'section' || uploadPlacement === 'subsection') && (
                    <div className={styles.uploadSectionPicker}>
                      <label className={styles.uploadTitleLabel}>Section name</label>
                      <input
                        className={styles.uploadTitleInput}
                        placeholder={uploadBatch[0]?.title}
                        value={uploadSectionName}
                        onChange={e => setUploadSectionName(e.target.value)}
                      />
                    </div>
                  )}
                </div>
                <div className={styles.uploadPreviewActions}>
                  <button
                    className={styles.cancelBtn}
                    onClick={() => setUploadBatch(null)}
                    type="button"
                  >Cancel</button>
                  <button
                    className={styles.submitBtn}
                    onClick={handleConfirmBatch}
                    disabled={
                      uploadBatch.length === 0 ||
                      ((uploadPlacement === 'page' || uploadPlacement === 'subsection') && !uploadTargetSection)
                    }
                    type="button"
                  >Add {uploadBatch.length} pages →</button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Resize handles — hidden in fullscreen */}
        {!fullscreen && <>
          <div className={styles.resizeN}  onMouseDown={e => handleResizeMouseDown(e, { top: true })} />
          <div className={styles.resizeS}  onMouseDown={e => handleResizeMouseDown(e, { bottom: true })} />
          <div className={styles.resizeW}  onMouseDown={e => handleResizeMouseDown(e, { left: true })} />
          <div className={styles.resizeE}  onMouseDown={e => handleResizeMouseDown(e, { right: true })} />
          <div className={styles.resizeNW} onMouseDown={e => handleResizeMouseDown(e, { top: true, left: true })} />
          <div className={styles.resizeNE} onMouseDown={e => handleResizeMouseDown(e, { top: true, right: true })} />
          <div className={styles.resizeSW} onMouseDown={e => handleResizeMouseDown(e, { bottom: true, left: true })} />
          <div className={styles.resizeSE} onMouseDown={e => handleResizeMouseDown(e, { bottom: true, right: true })} />
        </>}
      </div>
    </div>
  );
}

export default function StructureEditor({ className, label }) {
  const [open, setOpen] = useState(false);

  if (typeof window === 'undefined') return null;

  return (
    <>
      <button
        type="button"
        className={className || styles.openBtn}
        onClick={() => setOpen(true)}
        title={label || 'Edit playbook structure'}
        aria-label={label || 'Edit playbook structure'}
      >
        <span className={styles.openBtnIcon}>🌳</span>
        {label && <span>{label}</span>}
      </button>
      {open && ReactDOM.createPortal(
        <StructureEditorContent onClose={() => setOpen(false)} />,
        document.body,
      )}
    </>
  );
}
