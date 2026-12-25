/**
 * CareerOps-Clip — JobStreet Indonesia (id.jobstreet.com) Scraper & Pattern Module
 *
 * Dirancang untuk langsung dimasukkan ke proyek CareerOps-Clip (WXT + TypeScript MV3),
 * selaras dengan tipe `ScrapedJob` di `src/scrapers/types.ts`.
 *
 * Temuan terverifikasi dari uji live (id.jobstreet.com):
 * 1. API publik `/api/jobsearch/v5/search` memblokir request luar (HTTP 403).
 * 2. `<script type="application/ld+json">` HANYA berisi `WebSite` (TIDAK ada `JobPosting`).
 * 3. URL filter UI menggabungkan workType & workArrangement secara berurutan:
 *    `https://id.jobstreet.com/id/{keyword}-jobs/full-time/remote?daterange=7&sortmode=ListedDate`
 * 4. `window.SEEK_REDUX_DATA` tertanam di SSR HTML awal, namun TIDAK ikut diperbarui saat
 *    user mengganti filter via SPA navigation. Gunakan DOM fallback (`data-automation`) bila
 *    ID kartu DOM berbeda dengan ID di Redux, atau fetch HTML URL target secara langsung.
 * 5. `workArrangements` di Redux berbentuk `{ data: [{ id: "1"|"2"|"3" }], displayText? }`;
 *    `displayText` kadang kosong sehingga mapping wajib membaca `data[].id` terlebih dulu.
 */

export type JobStreetSourceId = 'jobstreet';

export interface ScrapedJob {
  source: JobStreetSourceId;
  jobId: string;
  url: string;
  title: string;
  company: string;
  location: string;
  description?: string;
  postedAt?: string;
  employmentType?: string;
  workplaceType?: 'remote' | 'hybrid' | 'onsite';
  isRemote?: boolean;
  salary?: string;
}

export interface JobStreetSearchOptions {
  keywords: string;
  location?: string;
  workArrangement?: 'onsite' | 'hybrid' | 'remote';
  employmentType?: 'full_time' | 'part_time' | 'contract' | 'casual';
  /** 1 | 3 | 7 | 14 | 31 */
  dateListedDays?: number;
  sortMode?: 'KeywordRelevance' | 'ListedDate';
  page?: number;
}

export interface ScrapePageResult {
  mode: 'search' | 'detail' | 'unknown';
  url: string;
  dataSource: 'redux' | 'dom' | 'none';
  jobs: ScrapedJob[];
  detail: ScrapedJob | null;
  currentPage?: number;
  nextPageUrl?: string | null;
}

// ============================================================================
// 1. URL Builders & Job ID Extraction
// ============================================================================

const ARRANGEMENT_SLUG: Record<NonNullable<JobStreetSearchOptions['workArrangement']>, string> = {
  onsite: 'on-site',
  hybrid: 'hybrid',
  remote: 'remote',
};

const WORK_TYPE_SLUG: Record<NonNullable<JobStreetSearchOptions['employmentType']>, string> = {
  full_time: 'full-time',
  part_time: 'part-time',
  contract: 'contract-temp',
  casual: 'casual-vacation',
};

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-,]/g, '');
}

/**
 * Bangun URL pencarian SEO JobStreet Indonesia sesuai urutan filter UI asli.
 * Contoh:
 *   buildJobStreetSearchUrl({
 *     keywords: 'Data Engineer',
 *     employmentType: 'full_time',
 *     workArrangement: 'remote',
 *     dateListedDays: 7,
 *     sortMode: 'ListedDate',
 *   })
 *   -> "https://id.jobstreet.com/id/data-engineer-jobs/full-time/remote?sortmode=ListedDate&daterange=7"
 */
export function buildJobStreetSearchUrl(opts: JobStreetSearchOptions): string {
  const kwSlug = slugify(opts.keywords);
  let path = kwSlug ? `/id/${kwSlug}-jobs` : '/id/jobs';

  if (opts.location?.trim()) {
    const locSlug = opts.location.trim().replace(/\s+/g, '-');
    path += `/in-${encodeURIComponent(locSlug)}`;
  }

  // Kedua segmen bisa digabung: /full-time/remote (employmentType dulu, lalu workArrangement)
  if (opts.employmentType) {
    path += `/${WORK_TYPE_SLUG[opts.employmentType]}`;
  }
  if (opts.workArrangement) {
    path += `/${ARRANGEMENT_SLUG[opts.workArrangement]}`;
  }

  const url = new URL(path, 'https://id.jobstreet.com');

  if (opts.dateListedDays && opts.dateListedDays > 0) {
    url.searchParams.set('daterange', String(opts.dateListedDays));
  }
  if (opts.sortMode && opts.sortMode !== 'KeywordRelevance') {
    url.searchParams.set('sortmode', opts.sortMode);
  }
  if (opts.page && opts.page > 1) {
    url.searchParams.set('page', String(opts.page));
  }

  return url.toString();
}

/**
 * Ekstrak jobId dari URL detail standalone (/id/job/96581331) maupun split-view (?jobId=96507308).
 */
export function extractJobIdFromUrl(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl, 'https://id.jobstreet.com');
    const queryId = u.searchParams.get('jobId');
    if (queryId && /^\d+$/.test(queryId)) return queryId;

    const pathMatch = u.pathname.match(/\/id\/job\/(\d+)/i) || u.pathname.match(/\/job\/(\d+)/i);
    return pathMatch?.[1] ?? null;
  } catch {
    return null;
  }
}

export function canonicalJobUrl(jobId: string): string {
  return `https://id.jobstreet.com/id/job/${jobId}`;
}

// ============================================================================
// 2. HTML/Text & Normalizer Utilities
// ============================================================================

function htmlToPlainText(html: string): string {
  if (!html) return '';
  const div = document.createElement('div');
  div.innerHTML = html;
  div.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  div.querySelectorAll('p, li, h1, h2, h3, h4, div').forEach((el) => {
    el.append('\n');
  });
  return (div.textContent ?? '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Mapping ID resmi JobStreet workArrangements:
 *   "1" = on-site (kantor)
 *   "2" = hybrid (hibrid)
 *   "3" = remote (jarak jauh)
 */
function normalizeWorkplaceType(raw: unknown): 'remote' | 'hybrid' | 'onsite' | undefined {
  if (raw && typeof raw === 'object') {
    const obj = raw as { data?: Array<{ id?: string | number }>; displayText?: string };
    if (Array.isArray(obj.data)) {
      const ids = obj.data.map((d) => String(d?.id ?? ''));
      if (ids.includes('3')) return 'remote';
      if (ids.includes('2')) return 'hybrid';
      if (ids.includes('1')) return 'onsite';
    }
    if (typeof obj.displayText === 'string') {
      const dt = obj.displayText.toLowerCase();
      if (dt.includes('remote') || dt.includes('jarak jauh') || dt.includes('wfh')) return 'remote';
      if (dt.includes('hybrid') || dt.includes('hibrid')) return 'hybrid';
      if (dt.includes('on-site') || dt.includes('onsite') || dt.includes('kantor')) return 'onsite';
    }
  }

  const s = JSON.stringify(raw ?? '').toLowerCase();
  if (s.includes('remote') || s.includes('jarak jauh') || s.includes('wfh')) return 'remote';
  if (s.includes('hybrid') || s.includes('hibrid')) return 'hybrid';
  if (s.includes('on-site') || s.includes('onsite') || s.includes('kantor')) return 'onsite';
  return undefined;
}

function normalizeEmploymentType(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const s = raw.toLowerCase();
  if (s.includes('full')) return 'full_time';
  if (s.includes('part')) return 'part_time';
  if (s.includes('contract') || s.includes('kontrak') || s.includes('temp')) return 'contract';
  if (s.includes('intern') || s.includes('magang')) return 'internship';
  if (s.includes('casual') || s.includes('kasual')) return 'temporary';
  return raw;
}

// ============================================================================
// 3. Ekstraksi `SEEK_REDUX_DATA` (Aman untuk Isolated World Content Script)
// ============================================================================

export function extractSeekReduxData(doc: Document = document): Record<string, any> | null {
  // Jika dijalankan pada document yang sedang aktif di MAIN world
  if (doc === document) {
    const win = window as unknown as Record<string, any>;
    if (win.SEEK_REDUX_DATA && typeof win.SEEK_REDUX_DATA === 'object') {
      return win.SEEK_REDUX_DATA;
    }
  }

  // Aman untuk isolated world & HTML hasil DOMParser
  const scripts = Array.from(doc.querySelectorAll('script:not([src])'));
  for (const script of scripts) {
    const text = script.textContent ?? '';
    if (!text.includes('SEEK_REDUX_DATA')) continue;

    const start = text.indexOf('{', text.indexOf('SEEK_REDUX_DATA'));
    if (start === -1) continue;
    const jsonStr = sliceBalancedJson(text, start);
    if (!jsonStr) continue;

    try {
      return JSON.parse(jsonStr);
    } catch {
      continue;
    }
  }
  return null;
}

function sliceBalancedJson(source: string, startIndex: number): string | null {
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = startIndex; i < source.length; i++) {
    const ch = source[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;

    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return source.slice(startIndex, i + 1);
    }
  }
  return null;
}

// ============================================================================
// 4. Parser Halaman Pencarian (Redux + DOM Fallback)
// ============================================================================

export function parseSearchResultsFromRedux(reduxData: Record<string, any>): ScrapedJob[] {
  const rawJobs: any[] = reduxData?.results?.results?.jobs ?? [];
  if (!Array.isArray(rawJobs)) return [];

  return rawJobs
    .filter((j) => j && j.id)
    .map((j): ScrapedJob => {
      const jobId = String(j.id);
      const locationParts: string[] = Array.isArray(j.locations)
        ? j.locations.map((loc: any) => loc?.label ?? loc?.name ?? '').filter(Boolean)
        : [];
      const workplaceType = normalizeWorkplaceType(j.workArrangements);
      const rawWorkTypes: string[] = Array.isArray(j.workTypes) ? j.workTypes : [];
      const teaserParts = [
        typeof j.teaser === 'string' ? j.teaser : '',
        ...(Array.isArray(j.bulletPoints) ? j.bulletPoints : []),
      ].filter(Boolean);

      return {
        source: 'jobstreet',
        jobId,
        url: canonicalJobUrl(jobId),
        title: String(j.title ?? '').trim(),
        company: String(j.companyName ?? j.advertiser?.description ?? 'Perusahaan tidak diketahui').trim(),
        location: locationParts.join(', ') || 'Indonesia',
        description: teaserParts.length ? teaserParts.join('\n• ') : undefined,
        postedAt: typeof j.listingDate === 'string' ? j.listingDate : undefined,
        employmentType: normalizeEmploymentType(rawWorkTypes[0]),
        workplaceType,
        isRemote: workplaceType === 'remote',
        salary: typeof j.salaryLabel === 'string' && j.salaryLabel.trim() ? j.salaryLabel.trim() : undefined,
      };
    });
}

export function parseSearchCardsFromDom(doc: Document = document): ScrapedJob[] {
  const cards = Array.from(
    doc.querySelectorAll('article[data-card-type="JobCard"], [data-automation="normalJob"]'),
  );

  const seen = new Set<string>();
  const jobs: ScrapedJob[] = [];

  for (const card of cards) {
    const titleEl = card.querySelector<HTMLAnchorElement>('[data-automation="jobTitle"]');
    const href = titleEl?.getAttribute('href') ?? '';
    const jobId = card.getAttribute('data-job-id') || extractJobIdFromUrl(href);
    if (!jobId || seen.has(jobId)) continue;
    seen.add(jobId);

    const companyEl = card.querySelector('[data-automation="jobCompany"]');
    const locationEl =
      card.querySelector('[data-automation="jobCardLocation"]') ||
      card.querySelector('[data-automation="jobLocation"]');
    const salaryEl = card.querySelector('[data-automation="jobSalary"]');
    const descEl = card.querySelector('[data-automation="jobShortDescription"]');
    const dateEl = card.querySelector('[data-automation="jobListingDate"]');

    jobs.push({
      source: 'jobstreet',
      jobId,
      url: canonicalJobUrl(jobId),
      title: (titleEl?.textContent ?? '').trim(),
      company: (companyEl?.textContent ?? '').trim() || 'Perusahaan tidak diketahui',
      location: (locationEl?.textContent ?? '').trim() || 'Indonesia',
      description: (descEl?.textContent ?? '').trim() || undefined,
      postedAt: (dateEl?.textContent ?? '').trim() || undefined,
      salary: (salaryEl?.textContent ?? '').trim() || undefined,
    });
  }

  return jobs;
}

// ============================================================================
// 5. Parser Halaman Detail (Standalone & Split-View)
// ============================================================================

export function parseJobDetailFromRedux(reduxData: Record<string, any>): ScrapedJob | null {
  const result = reduxData?.jobdetails?.result;
  const job = result?.job;
  if (!job || !job.id) return null;

  const jobId = String(job.id);
  const workplaceType = normalizeWorkplaceType(result?.workArrangements);
  const rawWorkType = Array.isArray(job.workTypes) ? job.workTypes[0] : job.workTypes?.label;
  const locationLabel =
    typeof job.location === 'string'
      ? job.location
      : job.location?.label ?? job.location?.area ?? 'Indonesia';
  const salaryLabel =
    typeof job.salary === 'string' ? job.salary : job.salary?.label ?? undefined;
  const contentHtml = typeof job.content === 'string' ? job.content : job.abstract ?? '';

  return {
    source: 'jobstreet',
    jobId,
    url: job.shareLink || canonicalJobUrl(jobId),
    title: String(job.title ?? '').trim(),
    company: String(job.advertiser?.name ?? job.advertiser?.description ?? 'Perusahaan tidak diketahui').trim(),
    location: String(locationLabel).trim(),
    description: htmlToPlainText(contentHtml) || undefined,
    postedAt: job.listedAt?.dateTimeUtc ?? job.listedAt?.label ?? undefined,
    employmentType: normalizeEmploymentType(rawWorkType),
    workplaceType,
    isRemote: workplaceType === 'remote',
    salary: salaryLabel ? String(salaryLabel).trim() : undefined,
  };
}

export function parseJobDetailFromDom(doc: Document = document, currentUrl = location.href): ScrapedJob | null {
  const container =
    doc.querySelector('[data-automation="splitViewJobDetailsWrapper"] [data-automation="jobDetailsPage"]') ||
    doc.querySelector('[data-automation="jobDetailsPage"]');
  if (!container) return null;

  const jobId = extractJobIdFromUrl(currentUrl);
  if (!jobId) return null;

  const title = (container.querySelector('[data-automation="job-detail-title"]')?.textContent ?? '').trim();
  const company =
    (container.querySelector('[data-automation="advertiser-name"]')?.textContent ?? '').trim() ||
    'Perusahaan tidak diketahui';
  const loc =
    (container.querySelector('[data-automation="job-detail-location"]')?.textContent ?? '').trim() || 'Indonesia';
  const workTypeRaw =
    (container.querySelector('[data-automation="job-detail-work-type"]')?.textContent ?? '').trim() || undefined;
  const salary =
    (container.querySelector('[data-automation="job-detail-salary"]')?.textContent ?? '').trim() || undefined;
  const jdEl = container.querySelector('[data-automation="jobAdDetails"]');
  const description = jdEl ? htmlToPlainText(jdEl.innerHTML) : undefined;

  if (!title) return null;

  return {
    source: 'jobstreet',
    jobId,
    url: canonicalJobUrl(jobId),
    title,
    company,
    location: loc,
    description,
    employmentType: normalizeEmploymentType(workTypeRaw),
    salary,
  };
}

// ============================================================================
// 6. Helper Pagination, SSR Fetch & Entry Point Utama
// ============================================================================

export function findNextPageUrl(doc: Document = document, currentUrl = location.href): string | null {
  const u = new URL(currentUrl);
  const currentPage = Number(u.searchParams.get('page') ?? '1') || 1;
  const nextPage = currentPage + 1;

  const nextLink =
    doc.querySelector<HTMLAnchorElement>(`[data-automation="page-${nextPage}"]`) ||
    doc.querySelector<HTMLAnchorElement>('a[rel="next"]');

  if (!nextLink?.getAttribute('href')) return null;
  return new URL(nextLink.getAttribute('href')!, 'https://id.jobstreet.com').toString();
}

/**
 * Fetch HTML SSR langsung dari konteks tab JobStreet yang sudah login.
 * Berguna untuk multi-keyword / pagination tanpa terkena state Redux basi akibat navigasi SPA.
 */
export async function fetchJobStreetSearchPage(
  opts: JobStreetSearchOptions,
): Promise<ScrapePageResult> {
  const url = buildJobStreetSearchUrl(opts);
  const res = await fetch(url, { credentials: 'include' });
  if (!res.ok) {
    throw new Error(`JobStreet HTTP ${res.status} untuk ${url}`);
  }
  const html = await res.text();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return scrapeCurrentJobStreetPage(doc, url);
}

/**
 * Entry point tunggal untuk dipanggil dari content script CareerOps-Clip.
 * Mendeteksi otomatis apakah data Redux masih sinkron dengan DOM (menghindari bug SPA stale state).
 */
export function scrapeCurrentJobStreetPage(
  doc: Document = document,
  currentUrl = location.href,
): ScrapePageResult {
  const u = new URL(currentUrl);
  const isStandaloneDetail = /\/id\/job\/\d+/i.test(u.pathname);
  const hasSplitViewJobId = /^\d+$/.test(u.searchParams.get('jobId') ?? '');
  const redux = extractSeekReduxData(doc);

  // 1. Halaman detail standalone
  if (isStandaloneDetail) {
    const urlJobId = extractJobIdFromUrl(currentUrl);
    if (redux) {
      const detail = parseJobDetailFromRedux(redux);
      if (detail && (!urlJobId || detail.jobId === urlJobId)) {
        return { mode: 'detail', url: currentUrl, dataSource: 'redux', jobs: [], detail };
      }
    }
    const domDetail = parseJobDetailFromDom(doc, currentUrl);
    return {
      mode: 'detail',
      url: currentUrl,
      dataSource: domDetail ? 'dom' : 'none',
      jobs: [],
      detail: domDetail,
    };
  }

  // 2. Halaman pencarian (bisa juga sedang membuka split-view detail)
  const splitDetail = hasSplitViewJobId ? parseJobDetailFromDom(doc, currentUrl) : null;
  const currentPage = Number(u.searchParams.get('page') ?? '1') || 1;
  const nextPageUrl = findNextPageUrl(doc, currentUrl);

  const domJobs = parseSearchCardsFromDom(doc);
  const reduxJobs = redux ? parseSearchResultsFromRedux(redux) : [];

  // Cek apakah Redux sinkron dengan DOM (saat user pindah filter SPA, Redux tetap berisi data SSR awal)
  const reduxIds = new Set(reduxJobs.map((j) => j.jobId));
  const isReduxInSync =
    reduxJobs.length > 0 &&
    (domJobs.length === 0 || domJobs.every((dj) => reduxIds.has(dj.jobId)));

  if (isReduxInSync) {
    return {
      mode: 'search',
      url: currentUrl,
      dataSource: 'redux',
      jobs: reduxJobs,
      detail: splitDetail,
      currentPage,
      nextPageUrl,
    };
  }

  return {
    mode: domJobs.length > 0 ? 'search' : 'unknown',
    url: currentUrl,
    dataSource: domJobs.length > 0 ? 'dom' : 'none',
    jobs: domJobs,
    detail: splitDetail,
    currentPage,
    nextPageUrl,
  };
}