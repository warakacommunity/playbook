/**
 * State of the "Review your changes" step, shared by StructureEditor and EditModal.
 *
 *   const review = useReview();
 *   review.start(changes, { token, author })   // fetch latest main, resolve stale bases, run the checker
 *   review.state = { open, loading, error, files, notice }
 *   review.coAuthor / review.toggleCoAuthor(path)
 *   review.close()
 *
 * Reads the latest versions through the GitHub API (tree snapshot + immutable blobs), never through
 * raw.githubusercontent (CDN-cached). knownPaths for the link and sidebar checks = files on main now
 * + pending new files − pending deletions; referenceIds = heading anchors of the newest
 * docs/references.md (the merged pending version when references.md is being edited).
 */
import { useCallback, useRef, useState } from 'react';
import { fetchHeadSnapshot, fetchBlobText, describeGitHubError } from '../../utils/github';
import { checkMarkdown } from '../../utils/mdCheck';
import { prepareReview, knownPathsAfter, referenceIdsFrom, checkReviewFile, todayISO } from './review';

const CLOSED = { open: false, loading: false, error: '', files: [], notice: '' };

function friendly(e) {
  if (e?.status) return describeGitHubError(e);
  const msg = String(e?.message || e);
  if (/Failed to fetch|NetworkError|network/i.test(msg)) return 'GitHub could not be reached. Check your internet connection and try again.';
  return `GitHub could not be reached (${msg.slice(0, 160)}). Please try again.`;
}

export function useReview() {
  const [state, setState] = useState(CLOSED);
  const [coAuthor, setCoAuthor] = useState({});
  const run = useRef(0);

  const start = useCallback(async (changes, { token, author = '', notice = '', check = checkMarkdown } = {}) => {
    const id = ++run.current;
    setState({ open: true, loading: true, error: '', files: [], notice });
    try {
      const snapshot = await fetchHeadSnapshot(token);
      const readBlob = sha => fetchBlobText(sha, token);
      const files = await prepareReview(changes, { snapshot, readBlob, author, date: todayISO() });
      if (id !== run.current) return;

      const known = knownPathsAfter(snapshot.paths, files);
      let referenceIds = null;
      const refFile = files.find(f => f.path === 'docs/references.md' && f.kind === 'text' && !f.block);
      if (refFile) referenceIds = referenceIdsFrom(refFile.after);
      else if (snapshot.shas.has('docs/references.md')) {
        try { referenceIds = referenceIdsFrom(await readBlob(snapshot.shas.get('docs/references.md'))); } catch { /* rule skipped */ }
      }
      if (id !== run.current) return;

      const marked = files.map(f => ({ ...f, checking: f.kind === 'text' && !f.block }));
      setState(s => ({ ...s, loading: false, files: marked }));
      await Promise.all(marked.filter(f => f.checking).map(async f => {
        const result = await checkReviewFile(f, { check, knownPaths: known, referenceIds });
        if (id !== run.current) return;
        setState(s => ({ ...s, files: s.files.map(x => (x.path === f.path ? { ...x, check: result, checking: false } : x)) }));
      }));
    } catch (e) {
      if (id !== run.current) return;
      setState(s => ({ ...s, loading: false, error: friendly(e) }));
    }
  }, []);

  const close = useCallback(() => {
    run.current++;
    setState(CLOSED);
  }, []);

  const toggleCoAuthor = useCallback(path => setCoAuthor(prev => ({ ...prev, [path]: !prev[path] })), []);

  return { state, start, close, coAuthor, setCoAuthor, toggleCoAuthor };
}
