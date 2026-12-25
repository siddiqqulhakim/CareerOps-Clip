import { useEffect, useRef } from 'react';

/**
 * Subscribe to chrome.storage.local changes for the given keys.
 * The callback receives the set of changed keys. Safe when chrome.storage is absent (tests/SSR).
 */
export function useStorageSync(keys: string[], onChange: (changedKeys: string[]) => void): void {
  const cbRef = useRef(onChange);
  cbRef.current = onChange;
  const keySig = keys.join('|');

  useEffect(() => {
    const storage = (globalThis as any).chrome?.storage?.local;
    if (!storage?.onChanged?.addListener) return;
    const watched = new Set(keySig.split('|').filter(Boolean));
    const listener = (changes: Record<string, unknown>, areaName?: string) => {
      if (areaName && areaName !== 'local') return;
      const changed = Object.keys(changes).filter((k) => watched.has(k));
      if (changed.length) cbRef.current(changed);
    };
    storage.onChanged.addListener(listener);
    return () => storage.onChanged.removeListener(listener);
  }, [keySig]);
}
