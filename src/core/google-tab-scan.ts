import { db, upsertJobs } from '../db/db';
import type { ScrapedJob } from '../scrapers/types';
import type { GoogleDorkScrapeResult, GoogleDorkJob } from '../scrapers/google_dork_scraper';
import { isGoogleSearchUrl } from './google-url';
import { GOOGLE_MSG } from './google-content-handler';

/** Default jumlah halaman yang di-scrape otomatis (halaman pertama + berikutnya). */
export const DEFAULT_GOOGLE_DORK_PAGES = 3;
/** Batas aman agar tidak memicu CAPTCHA Google. */
export const MAX_GOOGLE_DORK_PAGES = 10;
/** Batas waktu menunggu halaman berikutnya selesai dimuat. */
const PAGE_LOAD_TIMEOUT_MS = 15000;

export type GoogleScanStoppedReason = 'done' | 'no-next' | 'blocked' | 'timeout' | 'aborted';

export interface GoogleScanProgress {
  /** Halaman yang baru saja di-scrape (1-based). */
  page: number;
  total: number;
}

export interface GoogleTabScanSummary {
  url: string;
  found: number;
  added: number;
  updated: number;
  nextPageUrl: string | null;
  /** Jumlah halaman yang berhasil di-scrape (termasuk halaman awal). */
  pagesScraped: number;
  stoppedReason: GoogleScanStoppedReason;
  /** URL job yang benar-benar baru (untuk badge "Baru" di Side Panel). */
  addedUrls: string[];
  /** Hasil scrape sesi ini (gabungan semua halaman, sudah dedup). */
  jobs: ScrapedJob[];
}

interface ScrapeResponse {
  ok: boolean;
  result?: GoogleDorkScrapeResult;
  error?: string;
}

interface ClickNextResponse {
  ok: boolean;
  clicked?: boolean;
  url?: string;
  error?: string;
}

/**
 * Kirim pesan ke content script sebuah tab. Melempar bila content script belum
 * terpasang (mis. tepat setelah reload halaman).
 */
async function sendToTab<T>(tabId: number, message: unknown): Promise<T> {
  return (await chrome.tabs.sendMessage(tabId, message)) as T;
}

/** `sendScrape` dengan retry singkat: setelah page reload, content script
 * `document_idle` bisa telat terpasang beberapa ratus ms. */
async function scrapeTabWithRetry(tabId: number, signal?: AbortSignal): Promise<GoogleDorkScrapeResult> {
  let response: ScrapeResponse | undefined;
  let lastErr: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    if (signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    try {
      response = await sendToTab<ScrapeResponse>(tabId, { type: GOOGLE_MSG.scrape });
      lastErr = undefined;
      break;
    } catch (err) {
      lastErr = err;
      if (attempt < 3) await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
    }
  }
  if (lastErr !== undefined) {
    throw new Error(
      'Content script belum aktif di tab Google. Refresh halaman hasil Google lalu coba lagi.',
    );
  }
  if (!response?.ok || !response.result) {
    throw new Error(response?.error ?? 'Gagal membaca halaman hasil Google.');
  }
  return response.result;
}

/**
 * Tunggu sampai halaman benar-benar berganti halaman setelah klik Next.
 * Menangani dua perilaku Google:
 * - reload penuh (URL berubah + status 'loading' lalu 'complete'), atau
 * - navigasi SPA / AJAX (URL berubah tanpa event 'loading'), atau
 * - halaman yang me-reload dengan URL yang sama (fallback: `loading` lalu `complete`).
 * Selama menunggu, query URL tab dan ambil snapshot URL + status `complete`.
 */
function waitForNextPage(
  tabId: number,
  fromUrl: string,
  signal?: AbortSignal,
): Promise<{ loaded: boolean; url: string; complete: boolean }> {
  return new Promise((resolve) => {
    let done = false;
    let loadingSeen = false;
    let sawCompleteAfterLoading = false;
    let lastUrl = fromUrl;

    const finish = (result: { loaded: boolean; url: string; complete: boolean }) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearInterval(poller);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      signal?.removeEventListener('abort', onAbort);
      resolve(result);
    };

    const check = () => {
      const urlChanged = lastUrl !== fromUrl;
      if (urlChanged) {
        // URL berubah: tunggu sampai halaman selesai dimuat (complete) atau
        // tetap stabil sebentar untuk SPA yang tidak mengirim status complete.
        if (sawCompleteAfterLoading) {
          finish({ loaded: true, url: lastUrl, complete: true });
        }
        return;
      }
      if (loadingSeen && sawCompleteAfterLoading) {
        // Reload dengan URL yang sama (mis. navigasi Google yang mempertahankan URL).
        finish({ loaded: true, url: lastUrl, complete: true });
      }
    };

    const onUpdated = (id: number, info: { status?: string; url?: string }) => {
      if (id !== tabId) return;
      if (info.url) lastUrl = info.url;
      if (info.status === 'loading') {
        loadingSeen = true;
        sawCompleteAfterLoading = false;
      }
      if (info.status === 'complete') sawCompleteAfterLoading = true;
      check();
    };

    const onAbort = () => finish({ loaded: false, url: lastUrl, complete: false });
    const timer = setTimeout(() => finish({ loaded: false, url: lastUrl, complete: false }), PAGE_LOAD_TIMEOUT_MS);

    // Poll tab secara berkala: menangkap SPA navigation (URL berubah tanpa event)
    // dan menutup celah event yang terlewat.
    const poller = setInterval(() => {
      void (async () => {
        if (done) return;
        try {
          const tab = await chrome.tabs.get(tabId);
          if (tab?.url) lastUrl = tab.url;
          if (tab?.status === 'complete') {
            // Status complete dari poll: anggap selesai hanya bila URL berubah
            // atau kita sudah pernah melihat loading sebelumnya.
            if (lastUrl !== fromUrl || loadingSeen) {
              finish({ loaded: true, url: lastUrl, complete: true });
            }
          } else if (tab?.status === 'loading') {
            loadingSeen = true;
            sawCompleteAfterLoading = false;
          }
        } catch {
          // tab mungkin ditutup — biarkan timeout menangani
        }
      })();
    }, 250);

    chrome.tabs.onUpdated.addListener(onUpdated);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function existingUrls(urls: string[]): Promise<Set<string>> {
  if (!urls.length) return new Set();
  const rows = await db.jobs.where('url').anyOf(urls).toArray();
  return new Set(rows.map((r) => r.url));
}

/**
 * Pindah ke halaman berikutnya dengan mengklik tombol Next Google (`a#pnnext`)
 * lewat content script — sama seperti user menekan "Berikutnya". Bila klik
 * gagal/tidak menemukan tombol, fallback ke navigasi URL `nextPageUrl` di tab
 * yang sama. Mengembalikan 'ok' bila halaman berikutnya sudah dimuat.
 */
async function goToNextPage(
  tabId: number,
  currentUrl: string,
  nextPageUrl: string | null,
  signal?: AbortSignal,
): Promise<{ status: 'ok' | 'no-next' | 'timeout' | 'aborted'; url: string }> {
  if (signal?.aborted) return { status: 'aborted', url: currentUrl };

  // Tunggu halaman baru siap SEBELUM klik, supaya reload tidak terlewat.
  const loadedPromise = waitForNextPage(tabId, currentUrl, signal);

  let clicked = false;
  let clickedUrl = currentUrl;
  try {
    const res = await sendToTab<ClickNextResponse>(tabId, { type: GOOGLE_MSG.clickNext });
    clicked = Boolean(res?.ok && res.clicked);
    if (typeof res?.url === 'string' && res.url) clickedUrl = res.url;
  } catch {
    clicked = false;
  }

  if (!clicked) {
    // Tombol Next tidak ada / content script tidak merespons klik.
    if (signal?.aborted) return { status: 'aborted', url: clickedUrl };
    if (nextPageUrl && nextPageUrl !== currentUrl) {
      // Fallback: navigasi langsung ke URL halaman berikutnya.
      try {
        await chrome.tabs.update(tabId, { url: nextPageUrl });
      } catch {
        return { status: 'timeout', url: clickedUrl };
      }
      const res = await waitForNextPage(tabId, currentUrl, signal);
      if (!res.loaded) {
        return { status: signal?.aborted ? 'aborted' : 'timeout', url: res.url || clickedUrl };
      }
      return { status: 'ok', url: res.url };
    }
    return { status: 'no-next', url: clickedUrl };
  }

  const res = await loadedPromise;
  if (!res.loaded) {
    return { status: signal?.aborted ? 'aborted' : 'timeout', url: res.url || clickedUrl };
  }
  return { status: 'ok', url: res.url || clickedUrl };
}

/**
 * Minta content script Google membaca halaman SERP yang sedang terbuka lalu
 * otomatis menelusuri beberapa halaman berikutnya (`pages`, default 3, maks 10)
 * dengan MENGKLIK tombol Next Google (`a#pnnext`) di tiap halaman — sama seperti
 * user menekan "Berikutnya" — dan menunggu reload/perpindahan halaman selesai
 * sebelum scrape halaman baru. Berhenti lebih awal bila tidak ada halaman
 * berikutnya, Google menampilkan CAPTCHA, halaman timeout, atau dibatalkan lewat
 * `signal`.
 */
export async function scanOpenGoogleTab(opts: {
  predicate?: (job: ScrapedJob) => boolean;
  prefsHash?: string;
  /** Jumlah halaman yang di-scrape (termasuk halaman awal). Default 3, maks 10. */
  pages?: number;
  onProgress?: (p: GoogleScanProgress) => void;
  signal?: AbortSignal;
} = {}): Promise<GoogleTabScanSummary> {
  const focusedTabs = await chrome.tabs.query({
    url: 'https://www.google.com/search*',
    lastFocusedWindow: true,
  });
  const allTabs =
    focusedTabs.length > 0
      ? focusedTabs
      : await chrome.tabs.query({ url: 'https://www.google.com/search*' });

  const target =
    allTabs.find((t) => t.active && isGoogleSearchUrl(t.url)) ??
    allTabs.find((t) => isGoogleSearchUrl(t.url));

  if (!target?.id) {
    throw new Error('Tidak ada tab hasil pencarian Google yang terbuka. Buka Google Search terlebih dulu.');
  }
  const tabId = target.id;
  const total = Math.min(
    MAX_GOOGLE_DORK_PAGES,
    Math.max(1, Math.floor(opts.pages ?? DEFAULT_GOOGLE_DORK_PAGES) || DEFAULT_GOOGLE_DORK_PAGES),
  );

  const seen = new Set<string>();
  const jobs: GoogleDorkJob[] = [];
  let pagesScraped = 0;
  let stoppedReason: GoogleScanStoppedReason = 'done';
  let nextPageUrl: string | null = null;
  let firstUrl = target.url ?? '';
  let currentUrl = target.url ?? '';

  for (let page = 1; page <= total; page++) {
    if (opts.signal?.aborted) {
      stoppedReason = 'aborted';
      break;
    }

    let result: GoogleDorkScrapeResult;
    try {
      result = await scrapeTabWithRetry(tabId, opts.signal);
    } catch (err) {
      if ((err as any)?.name === 'AbortError') {
        stoppedReason = 'aborted';
        break;
      }
      // Halaman terakhir yang gagal di-scrape setelah retry: simpan hasil yang ada.
      stoppedReason = 'timeout';
      break;
    }

    pagesScraped++;
    if (page === 1 && result.url) {
      firstUrl = result.url;
      currentUrl = result.url;
    }
    if (result.blocked) {
      stoppedReason = 'blocked';
      nextPageUrl = result.nextPageUrl;
      opts.onProgress?.({ page, total });
      break;
    }
    for (const job of result.jobs) {
      if (seen.has(job.url)) continue;
      seen.add(job.url);
      jobs.push(job);
    }
    nextPageUrl = result.nextPageUrl;
    opts.onProgress?.({ page, total });

    if (page >= total) {
      stoppedReason = 'done';
      break;
    }
    if (!result.hasNextLink) {
      stoppedReason = 'no-next';
      break;
    }

    const nav = await goToNextPage(tabId, result.url || currentUrl, result.nextPageUrl, opts.signal);
    if (nav.status !== 'ok') {
      stoppedReason = nav.status;
      break;
    }
    if (nav.url) currentUrl = nav.url;
  }

  const normalized = jobs as ScrapedJob[];
  const normalizedUrls = normalized.map((j) => j.url);
  const alreadyThere = await existingUrls(normalizedUrls);
  const { added, updated } = normalized.length
    ? await upsertJobs(normalized, { predicate: opts.predicate, prefsHash: opts.prefsHash })
    : { added: 0, updated: 0 };
  const addedUrls = normalizedUrls.filter((u) => !alreadyThere.has(u));

  return {
    url: firstUrl,
    found: normalized.length,
    added,
    updated,
    nextPageUrl,
    pagesScraped,
    stoppedReason,
    addedUrls,
    jobs: normalized,
  };
}
