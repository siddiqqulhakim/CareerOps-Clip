import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scanOpenGoogleTab } from '../src/core/google-tab-scan';
import { clearAll, listJobs } from '../src/db/db';
import type { GoogleDorkScrapeResult } from '../src/scrapers/google_dork_scraper';

const PAGE1_URL = 'https://www.google.com/search?q=test&udm=14';
const PAGE2_URL = 'https://www.google.com/search?q=test&udm=14&start=10';
const PAGE3_URL = 'https://www.google.com/search?q=test&udm=14&start=20';

function pageResult(url: string, overrides: Partial<GoogleDorkScrapeResult> = {}): GoogleDorkScrapeResult {
  return {
    jobs: [
      {
        source: 'google_dork',
        jobId: 'https://jobs.lever.co/acme/1',
        url: 'https://jobs.lever.co/acme/1',
        title: 'Data Analyst',
        company: 'acme',
        location: '',
      },
    ],
    nextPageUrl: url.includes('start=10')
      ? PAGE3_URL
      : url.includes('start=20')
        ? 'https://www.google.com/search?q=test&udm=14&start=30'
        : PAGE2_URL,
    url,
    hasNextLink: true,
    blocked: false,
    ...overrides,
  };
}

function job(url: string, title: string) {
  return {
    source: 'google_dork' as const,
    jobId: url,
    url,
    title,
    company: 'acme',
    location: '',
  };
}

interface StubOptions {
  /** Map URL halaman -> hasil scrape. */
  pages?: Map<string, GoogleDorkScrapeResult>;
  /** Map URL halaman -> URL berikutnya saat tombol Next diklik. */
  next?: Map<string, string>;
  /** Override respons clickNext. */
  clickResponse?: (url: string) => { ok: boolean; clicked?: boolean; error?: string } | null;
}

function stubChrome(initialUrl: string, opts: StubOptions = {}) {
  const tab: { id: number; active: boolean; url: string; status: string } = {
    id: 7,
    active: true,
    url: initialUrl,
    status: 'complete',
  };
  const updatedListeners: Array<(id: number, info: { status?: string; url?: string }) => void> = [];
  const clickCalls: number[] = [];
  const updateCalls: string[] = [];
  let messageHandler: ((id: number, msg: any) => Promise<any> | any) | null = null;
  let clickResponseOverride: ((url: string) => { ok: boolean; clicked?: boolean; error?: string } | null) | null = null;

  const emitUpdated = (info: { status?: string; url?: string }) => {
    for (const cb of [...updatedListeners]) cb(tab.id, info);
  };

  const sendMessage = vi.fn().mockImplementation(async (id: number, msg: any) => {
    if (msg?.type === 'CAREEROPS_CLICK_GOOGLE_NEXT') {
      clickCalls.push(id);
      const responder = clickResponseOverride ?? opts.clickResponse;
      if (responder) {
        const custom = responder(tab.url);
        if (custom) return custom;
      }
      const nextUrl = opts.next?.get(tab.url);
      if (!nextUrl) return { ok: true, clicked: false };
      // Simulasikan page reload: URL berganti lalu 'complete' setelah tick.
      tab.url = nextUrl;
      tab.status = 'loading';
      setTimeout(() => {
        tab.status = 'complete';
        emitUpdated({ status: 'complete', url: tab.url });
      }, 5);
      return { ok: true, clicked: true };
    }
    if (messageHandler) return messageHandler(id, msg);
    return { ok: false, error: 'no handler' };
  });

  const chrome = {
    tabs: {
      query: vi.fn().mockImplementation(async () => [{ ...tab }]),
      get: vi.fn().mockImplementation(async () => ({ ...tab })),
      sendMessage,
      update: vi.fn().mockImplementation(async (_id: number, props: { url?: string }) => {
        const url = String(props.url);
        updateCalls.push(url);
        tab.url = url;
        tab.status = 'loading';
        setTimeout(() => {
          tab.status = 'complete';
          emitUpdated({ status: 'complete', url: tab.url });
        }, 5);
        return { ...tab };
      }),
      onUpdated: {
        addListener: vi.fn((cb: (id: number, info: { status?: string; url?: string }) => void) => {
          updatedListeners.push(cb);
        }),
        removeListener: vi.fn((cb: (id: number, info: { status?: string; url?: string }) => void) => {
          const i = updatedListeners.indexOf(cb);
          if (i >= 0) updatedListeners.splice(i, 1);
        }),
      },
    },
  };

  return {
    chrome,
    tab,
    sendMessage,
    clickCalls,
    updateCalls,
    emitUpdated,
    setMessageHandler: (h: (id: number, msg: any) => Promise<any> | any) => {
      messageHandler = h;
    },
    setClickResponse: (
      r: ((url: string) => { ok: boolean; clicked?: boolean; error?: string } | null) | null,
    ) => {
      clickResponseOverride = r;
    },
    getPage: (url: string, fallback?: GoogleDorkScrapeResult) =>
      opts.pages?.get(url) ?? fallback ?? pageResult(url, { jobs: [], hasNextLink: false }),
  };
}

describe('scanOpenGoogleTab multi-page', () => {
  beforeEach(async () => {
    await clearAll();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('clicks the Google Next button (#pnnext) page by page and waits for the reload', async () => {
    const pages = new Map<string, GoogleDorkScrapeResult>([
      [
        PAGE1_URL,
        pageResult(PAGE1_URL, {
          jobs: [job('https://jobs.lever.co/acme/1', 'Data Analyst')],
          nextPageUrl: PAGE2_URL,
        }),
      ],
      [
        PAGE2_URL,
        pageResult(PAGE2_URL, {
          jobs: [
            job('https://jobs.lever.co/acme/1', 'Data Analyst duplicate'),
            job('https://jobs.ashbyhq.com/beta/2', 'Backend Engineer'),
          ],
          nextPageUrl: PAGE3_URL,
        }),
      ],
      [
        PAGE3_URL,
        pageResult(PAGE3_URL, {
          jobs: [job('https://job-boards.greenhouse.io/gamma/3', 'Data Engineer')],
          nextPageUrl: 'https://www.google.com/search?q=test&udm=14&start=30',
        }),
      ],
    ]);
    const next = new Map([
      [PAGE1_URL, PAGE2_URL],
      [PAGE2_URL, PAGE3_URL],
    ]);
    const stub = stubChrome(PAGE1_URL, { pages, next });
    vi.stubGlobal('chrome', stub.chrome);
    stub.setMessageHandler((_id, msg) => {
      if (msg.type === 'CAREEROPS_SCRAPE_GOOGLE') {
        return { ok: true, result: stub.getPage(stub.tab.url) };
      }
      return { ok: false };
    });

    const progress: Array<{ page: number; total: number }> = [];
    const res = await scanOpenGoogleTab({ pages: 3, onProgress: (p) => progress.push(p) });

    // Dua kali klik tombol Next (halaman 1->2, 2->3); TIDAK ada navigasi URL paksa.
    expect(stub.clickCalls).toHaveLength(2);
    expect(stub.updateCalls).toEqual([]);
    expect(res.found).toBe(3);
    expect(res.added).toBe(3);
    expect(res.pagesScraped).toBe(3);
    expect(res.stoppedReason).toBe('done');
    expect(res.jobs.map((j) => j.url)).toEqual([
      'https://jobs.lever.co/acme/1',
      'https://jobs.ashbyhq.com/beta/2',
      'https://job-boards.greenhouse.io/gamma/3',
    ]);
    expect(res.addedUrls).toEqual(res.jobs.map((j) => j.url));
    expect(progress).toEqual([
      { page: 1, total: 3 },
      { page: 2, total: 3 },
      { page: 3, total: 3 },
    ]);
    expect(await listJobs()).toHaveLength(3);
    expect(stub.chrome.tabs.onUpdated.removeListener).toHaveBeenCalled();
  });

  it('falls back to navigating the next page URL when the Next button click reports no link', async () => {
    const pages = new Map<string, GoogleDorkScrapeResult>([
      [PAGE1_URL, pageResult(PAGE1_URL, { hasNextLink: true, nextPageUrl: PAGE2_URL })],
      [PAGE2_URL, pageResult(PAGE2_URL, { jobs: [], hasNextLink: false, nextPageUrl: null })],
    ]);
    const stub = stubChrome(PAGE1_URL, {
      pages,
      clickResponse: () => ({ ok: true, clicked: false }),
    });
    vi.stubGlobal('chrome', stub.chrome);
    stub.setMessageHandler((_id, msg) =>
      msg.type === 'CAREEROPS_SCRAPE_GOOGLE'
        ? { ok: true, result: stub.getPage(stub.tab.url) }
        : { ok: false },
    );

    const res = await scanOpenGoogleTab({ pages: 3 });
    expect(stub.updateCalls).toEqual([PAGE2_URL]);
    expect(res.pagesScraped).toBe(2);
    expect(res.stoppedReason).toBe('no-next');
  });

  it('falls back to URL navigation when clicking throws (content script detached)', async () => {
    const pages = new Map<string, GoogleDorkScrapeResult>([
      [PAGE1_URL, pageResult(PAGE1_URL, { hasNextLink: true, nextPageUrl: PAGE2_URL })],
      [PAGE2_URL, pageResult(PAGE2_URL, { jobs: [], hasNextLink: false, nextPageUrl: null })],
    ]);
    const stub = stubChrome(PAGE1_URL, { pages });
    vi.stubGlobal('chrome', stub.chrome);
    let clickAttempted = false;
    const baseImpl = stub.sendMessage.getMockImplementation()!;
    stub.sendMessage.mockImplementation(async (id: number, msg: any) => {
      if (msg.type === 'CAREEROPS_CLICK_GOOGLE_NEXT') {
        clickAttempted = true;
        throw new Error('message port closed');
      }
      return baseImpl(id, msg);
    });
    stub.setMessageHandler((_id, msg) =>
      msg.type === 'CAREEROPS_SCRAPE_GOOGLE'
        ? { ok: true, result: stub.getPage(stub.tab.url) }
        : { ok: false },
    );

    const res = await scanOpenGoogleTab({ pages: 3 });
    expect(clickAttempted).toBe(true);
    expect(stub.updateCalls).toEqual([PAGE2_URL]);
    expect(res.pagesScraped).toBe(2);
    expect(res.stoppedReason).toBe('no-next');
  });

  it('stops when the page has no next link', async () => {
    const stub = stubChrome(PAGE1_URL, {
      pages: new Map([[PAGE1_URL, pageResult(PAGE1_URL, { hasNextLink: false })]]),
    });
    vi.stubGlobal('chrome', stub.chrome);
    stub.setMessageHandler(() => ({ ok: true, result: stub.getPage(stub.tab.url) }));

    const res = await scanOpenGoogleTab({ pages: 5 });
    expect(stub.clickCalls).toEqual([]);
    expect(stub.updateCalls).toEqual([]);
    expect(res.pagesScraped).toBe(1);
    expect(res.stoppedReason).toBe('no-next');
  });

  it('stops early when the next page is a CAPTCHA / blocked page', async () => {
    const pages = new Map<string, GoogleDorkScrapeResult>([
      [PAGE1_URL, pageResult(PAGE1_URL, { hasNextLink: true, nextPageUrl: PAGE2_URL })],
      [
        PAGE2_URL,
        pageResult(PAGE2_URL, { jobs: [], blocked: true, hasNextLink: false, nextPageUrl: null }),
      ],
    ]);
    const stub = stubChrome(PAGE1_URL, { pages, next: new Map([[PAGE1_URL, PAGE2_URL]]) });
    vi.stubGlobal('chrome', stub.chrome);
    stub.setMessageHandler(() => ({ ok: true, result: stub.getPage(stub.tab.url) }));

    const res = await scanOpenGoogleTab({ pages: 3 });
    expect(res.pagesScraped).toBe(2);
    expect(res.stoppedReason).toBe('blocked');
    expect(res.found).toBe(1);
    expect(res.added).toBe(1);
  });

  it('stops without clicking when the first page is blocked', async () => {
    const stub = stubChrome(PAGE1_URL, {
      pages: new Map([
        [PAGE1_URL, pageResult(PAGE1_URL, { jobs: [], blocked: true, hasNextLink: false, nextPageUrl: null })],
      ]),
    });
    vi.stubGlobal('chrome', stub.chrome);
    stub.setMessageHandler(() => ({ ok: true, result: stub.getPage(stub.tab.url) }));

    const res = await scanOpenGoogleTab({ pages: 3 });
    expect(res.pagesScraped).toBe(1);
    expect(res.stoppedReason).toBe('blocked');
    expect(res.found).toBe(0);
    expect(stub.clickCalls).toEqual([]);
    expect(stub.updateCalls).toEqual([]);
  });

  it('clamps the page count to a safe maximum', async () => {
    const stub = stubChrome(PAGE1_URL);
    vi.stubGlobal('chrome', stub.chrome);
    let n = 0;
    stub.setMessageHandler(() => {
      n++;
      const url = `https://www.google.com/search?q=test&start=${(n - 1) * 10}`;
      return {
        ok: true,
        result: pageResult(url, {
          jobs: [job(`https://jobs.lever.co/acme/${n}`, `Role ${n}`)],
          hasNextLink: true,
        }),
      };
    });
    // Simulasikan tombol Next yang selalu ada: URL berubah setiap klik.
    const baseImpl = stub.sendMessage.getMockImplementation()!;
    stub.sendMessage.mockImplementation(async (id: number, msg: any) => {
      if (msg.type === 'CAREEROPS_CLICK_GOOGLE_NEXT') {
        stub.clickCalls.push(id);
        stub.tab.url = `https://www.google.com/search?q=test&start=${n * 10}`;
        stub.tab.status = 'loading';
        setTimeout(() => {
          stub.tab.status = 'complete';
          stub.emitUpdated({ status: 'complete', url: stub.tab.url });
        }, 1);
        return { ok: true, clicked: true };
      }
      return baseImpl(id, msg);
    });

    const res = await scanOpenGoogleTab({ pages: 999 });
    expect(res.pagesScraped).toBe(10);
    expect(res.stoppedReason).toBe('done');
  });

  it('times out waiting for the next page to reload', async () => {
    vi.useFakeTimers();
    const stub = stubChrome(PAGE1_URL);
    vi.stubGlobal('chrome', stub.chrome);
    // Next button ditemukan, tapi halaman tidak pernah reload.
    stub.setMessageHandler((_id, msg) => {
      if (msg.type === 'CAREEROPS_CLICK_GOOGLE_NEXT') return { ok: true, clicked: true };
      return { ok: true, result: pageResult(PAGE1_URL) };
    });
    // Pastikan stub default tidak jatuh ke fallback URL: klik mengaku berhasil.
    stub.setClickResponse(() => ({ ok: true, clicked: true }));
    const promise = scanOpenGoogleTab({ pages: 2 });
    await vi.advanceTimersByTimeAsync(16000);
    const res = await promise;
    expect(res.pagesScraped).toBe(1);
    expect(res.stoppedReason).toBe('timeout');
    expect(res.found).toBe(1);
  });

  it('retries when the content script is not attached yet after the reload', async () => {
    vi.useFakeTimers();
    const stub = stubChrome(PAGE1_URL);
    vi.stubGlobal('chrome', stub.chrome);
    let scrapeCalls = 0;
    stub.setMessageHandler((_id, msg) => {
      if (msg.type === 'CAREEROPS_SCRAPE_GOOGLE') {
        scrapeCalls++;
        if (scrapeCalls === 1) throw new Error('Could not establish connection. Receiving end does not exist.');
        return { ok: true, result: pageResult(PAGE1_URL, { hasNextLink: false }) };
      }
      return { ok: false };
    });
    const promise = scanOpenGoogleTab({ pages: 1 });
    await vi.advanceTimersByTimeAsync(600);
    const res = await promise;
    expect(scrapeCalls).toBe(2);
    expect(res.found).toBe(1);
  });

  it('retries scraping the next page until its content script responds', async () => {
    vi.useFakeTimers();
    const pages = new Map<string, GoogleDorkScrapeResult>([
      [PAGE1_URL, pageResult(PAGE1_URL, { hasNextLink: true, nextPageUrl: PAGE2_URL })],
      [PAGE2_URL, pageResult(PAGE2_URL, { jobs: [job('https://jobs.ashbyhq.com/beta/2', 'Engineer')], hasNextLink: false })],
    ]);
    const stub = stubChrome(PAGE1_URL, { pages, next: new Map([[PAGE1_URL, PAGE2_URL]]) });
    vi.stubGlobal('chrome', stub.chrome);
    let page2Failures = 0;
    stub.setMessageHandler((_id, msg) => {
      if (msg.type === 'CAREEROPS_SCRAPE_GOOGLE') {
        if (stub.tab.url === PAGE2_URL && page2Failures < 2) {
          page2Failures++;
          throw new Error('Receiving end does not exist');
        }
        return { ok: true, result: stub.getPage(stub.tab.url) };
      }
      return { ok: false };
    });
    const promise = scanOpenGoogleTab({ pages: 2 });
    await vi.advanceTimersByTimeAsync(3000);
    const res = await promise;
    expect(page2Failures).toBe(2);
    expect(res.pagesScraped).toBe(2);
    expect(res.found).toBe(2);
  });

  it('respects AbortSignal while waiting for the next page', async () => {
    const controller = new AbortController();
    const pages = new Map<string, GoogleDorkScrapeResult>([
      [PAGE1_URL, pageResult(PAGE1_URL, { hasNextLink: true, nextPageUrl: PAGE2_URL })],
    ]);
    const stub = stubChrome(PAGE1_URL, {
      pages,
      clickResponse: () => {
        controller.abort();
        return { ok: true, clicked: true };
      },
    });
    vi.stubGlobal('chrome', stub.chrome);
    stub.setMessageHandler(() => ({ ok: true, result: stub.getPage(stub.tab.url) }));

    const res = await scanOpenGoogleTab({ pages: 5, signal: controller.signal });
    expect(res.stoppedReason).toBe('aborted');
    expect(res.pagesScraped).toBe(1);
  });
});
