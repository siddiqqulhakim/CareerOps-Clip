import { fetchJson, htmlToText, sleep } from './http';
import type { FetchJobsOptions, ScrapedJob, ScraperSource } from './types';

const DEFAULT_API = 'https://www.kalibrr.com/kjs/job_board/search';
const SITE_ORIGIN = 'https://www.kalibrr.com';
const PAGE_SIZE = 50;
const PAGE_SIZE_CAP = 200;
const DEFAULT_MAX_PAGES = 5;

function encodeSegment(value: string): string {
  try {
    return encodeURIComponent(value);
  } catch {
    return '';
  }
}

function toEpochMs(value: unknown): number | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? undefined : parsed;
}

function buildKalibrrUrl(row: any): string {
  const id = encodeSegment(String(row?.id ?? '').trim());
  if (!id) return '';
  const rawCode = typeof row?.company?.code === 'string' && row.company.code.trim() ? row.company.code.trim() : '-';
  const code = encodeSegment(rawCode);
  const rawSlug = typeof row.slug === 'string' ? row.slug.trim() : '';
  const slug = rawSlug ? encodeSegment(rawSlug) : '';
  if (code === null || slug === null) return '';
  return slug ? `${SITE_ORIGIN}/c/${code}/jobs/${id}/${slug}` : `${SITE_ORIGIN}/c/${code}/jobs/${id}`;
}

export function parseKalibrrJob(row: any, fallbackCompany = ''): ScrapedJob | null {
  if (!row || typeof row !== 'object') return null;
  const title = typeof row.name === 'string' ? row.name.trim() : '';
  if (!title) return null;
  const url = buildKalibrrUrl(row);
  if (!url) return null;

  const companyName = typeof row.company?.name === 'string' ? row.company.name.trim() : '';
  const company = companyName || (typeof row.company_name === 'string' ? row.company_name.trim() : '') || fallbackCompany;

  const parts: string[] = [];
  const addr = row.google_location?.address_components;
  if (addr && typeof addr === 'object') {
    for (const key of ['city', 'region', 'country']) {
      const v = typeof addr[key] === 'string' ? addr[key].trim() : '';
      if (v && !parts.includes(v)) parts.push(v);
    }
  }
  const isRemote = row.is_work_from_home === true;
  if (isRemote && !parts.includes('Remote')) parts.push('Remote');

  const job: ScrapedJob = {
    source: 'kalibrr',
    jobId: String(row.id),
    url,
    title,
    company,
    location: parts.join(', '),
  };
  const description = htmlToText([row.description, row.qualifications].filter(Boolean).join(' '));
  if (description) job.description = description;
  const postedAt = toEpochMs(row.activation_date) ?? toEpochMs(row.created_at);
  if (postedAt != null) job.postedAt = postedAt;
  if (isRemote) job.workplaceType = 'remote';
  return job;
}

export const kalibrrSource: ScraperSource = {
  id: 'kalibrr',
  label: 'Kalibrr',
  async fetchJobs(opts: FetchJobsOptions): Promise<ScrapedJob[]> {
    const keywords = opts.keywords.map((k) => k.trim()).filter(Boolean);
    const terms = keywords.length ? keywords.slice(0, 3) : [''];
    const seen = new Set<string>();
    const out: ScrapedJob[] = [];

    for (const term of terms) {
      let offset = 0;
      let total: number | null = null;
      for (let page = 0; page < Math.min(opts.maxPages || DEFAULT_MAX_PAGES, DEFAULT_MAX_PAGES); page++) {
        if (opts.signal?.aborted) {
          const err = new Error('aborted');
          err.name = 'AbortError';
          throw err;
        }
        if (page > 0) await sleep(250, opts.signal);
        const url = new URL(DEFAULT_API);
        url.searchParams.set('limit', String(PAGE_SIZE));
        url.searchParams.set('offset', String(offset));
        if (term) url.searchParams.set('text', term);
        const json: any = await fetchJson(url.href, { signal: opts.signal, redirect: 'error' });
        if (json == null) break;
        if (!Array.isArray(json.jobs)) {
          if (Object.keys(json).length === 0) break;
          throw new Error(`kalibrr: unexpected API response — expected { jobs: [...] }, got keys: [${Object.keys(json).join(', ')}]`);
        }
        if (total === null && Number.isFinite(json.count)) total = json.count;
        for (const row of json.jobs) {
          const job = parseKalibrrJob(row);
          if (!job || seen.has(job.url)) continue;
          seen.add(job.url);
          out.push(job);
          if (out.length >= opts.maxPostings) return out.slice(0, opts.maxPostings);
        }
        offset += PAGE_SIZE;
        if (total !== null && offset >= total) break;
        if (json.jobs.length < PAGE_SIZE) break;
      }
    }
    return out.slice(0, opts.maxPostings);
  },
};
