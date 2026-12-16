import { useState, useEffect } from 'react';

/**
 * State persisted in localStorage. Returns [value, setValue, saveFailed]; saveFailed is true while
 * the latest value could not be stored (browser storage full or blocked), so callers can warn
 * that the work would be lost on reload.
 */
export function useLocalStorage(key, initialValue) {
  const [value, setValue] = useState(() => {
    if (typeof window === 'undefined') return initialValue;
    try {
      const raw = localStorage.getItem(key);
      return raw !== null ? JSON.parse(raw) : initialValue;
    } catch { return initialValue; }
  });
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    try {
      if (value === null || value === undefined) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, JSON.stringify(value));
      }
      setSaveFailed(false);
    } catch {
      setSaveFailed(true);
    }
  }, [key, value]);

  return [value, setValue, saveFailed];
}
