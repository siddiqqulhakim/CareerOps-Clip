import { scrapeGoogleSearchPage, type GoogleDorkScrapeResult } from '../scrapers/google_dork_scraper';

export const GOOGLE_MSG = {
  scrape: 'CAREEROPS_SCRAPE_GOOGLE',
  clickNext: 'CAREEROPS_CLICK_GOOGLE_NEXT',
  getUrl: 'CAREEROPS_GET_GOOGLE_URL',
} as const;

export type GoogleContentResponse =
  | { ok: true; result: GoogleDorkScrapeResult }
  | { ok: true; url: string }
  | { ok: true; clicked: boolean }
  | { ok: false; error: string };

/**
 * Handler pesan content script Google. Dipisah dari `entrypoints/google.content.ts`
 * supaya bisa dites di Vitest (tanpa `defineContentScript`).
 */
export function handleGoogleContentMessage(
  msg: any,
  doc: Document,
  currentUrl: string,
): GoogleContentResponse | null {
  if (!msg || typeof msg !== 'object') return null;
  try {
    if (msg.type === GOOGLE_MSG.scrape) {
      return { ok: true, result: scrapeGoogleSearchPage(doc, currentUrl) };
    }
    if (msg.type === GOOGLE_MSG.getUrl) {
      return { ok: true, url: currentUrl };
    }
    if (msg.type === GOOGLE_MSG.clickNext) {
      const next = doc.querySelector<HTMLElement>('a#pnnext, #pnnext');
      if (!next) return { ok: true, clicked: false };
      // Klik di dalam content script menjalankan handler Google atau mengikuti
      // href — sama seperti user menekan tombol "Berikutnya".
      next.click();
      return { ok: true, clicked: true };
    }
    return null;
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
