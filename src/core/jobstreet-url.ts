/**
 * Predikat URL JobStreet.
 *
 * File ini sengaja murni (tanpa `chrome`, tanpa Dexie) supaya bisa diimpor
 * `entrypoints/background.ts` sekaligus unit test dengan environment `node`.
 */
const JOBSTREET_HOST_RE = /(^|\.)jobstreet\.com$/i;

export function isJobStreetUrl(url?: string | null): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    return JOBSTREET_HOST_RE.test(parsed.hostname);
  } catch {
    return false;
  }
}
