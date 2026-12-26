/**
 * Predikat URL Google Search result page (`https://www.google.com/search*`).
 *
 * File ini sengaja murni (tanpa `chrome`, tanpa Dexie) supaya bisa diimpor
 * `entrypoints/background.ts` sekaligus unit test dengan environment `node`.
 */
export function isGoogleSearchUrl(url?: string | null): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host !== 'google.com' && host !== 'www.google.com') return false;
    return parsed.pathname === '/search' || parsed.pathname.startsWith('/search/');
  } catch {
    return false;
  }
}
