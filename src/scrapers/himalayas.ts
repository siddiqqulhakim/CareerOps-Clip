import { fetchJson, htmlToText } from './http';
import type { EmploymentType, FetchJobsOptions, ScrapedJob, ScraperSource } from './types';

const FEED_URL = 'https://himalayas.app/jobs/api?limit=20';
const SEARCH_URL = 'https://himalayas.app/jobs/api/search';

function normalizeEmployment(raw: unknown): EmploymentType | undefined {
  if (typeof raw !== 'string') return undefined;
  const v = raw.trim().toLowerCase().replace(/[-\s]/g, '_');
  if (v === 'full_time') return 'full_time';
  if (v === 'part_time') return 'part_time';
  if (v === 'contractor' || v === 'contract') return 'contract';
  if (v === 'temporary') return 'temporary';
  if (v === 'intern' || v === 'internship') return 'internship';
  return undefined;
}

function toEpochMs(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value < 1e12 ? value * 1000 : value;
  if (typeof value === 'string' && value.trim()) {
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? undefined : ms;
  }
  return undefined;
}

export function parseHimalayas(json: any): ScrapedJob[] {
  if (!json || !Array.isArray(json.jobs)) return [];
  const out: ScrapedJob[] = [];
  for (const item of json.jobs) {
    if (!item || typeof item !== 'object') continue;
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    if (!title) continue;
    const url = typeof item.applicationLink === 'string' && item.applicationLink.trim()
      ? item.applicationLink.trim()
      : typeof item.guid === 'string'
        ? item.guid.trim()
        : '';
    if (!url) continue;
    const location = Array.isArray(item.locationRestrictions)
      ? item.locationRestrictions.filter((x: unknown) => typeof x === 'string').join(', ')
      : '';
    const job: ScrapedJob = {
      source: 'himalayas',
      jobId: String(item.guid ?? item.applicationLink ?? url),
      url,
      title,
      company: typeof item.companyName === 'string' ? item.companyName.trim() : '',
      location,
      isRemote: true,
    };
    if (typeof item.description === 'string' && item.description.trim()) {
      job.description = htmlToText(item.description) || item.description;
    }
    const postedAt = toEpochMs(item.pubDate);
    if (postedAt != null) job.postedAt = postedAt;
    const employmentType = normalizeEmployment(item.employmentType);
    if (employmentType) job.employmentType = employmentType;
    out.push(job);
  }
  return out;
}

export const himalayasSource: ScraperSource = {
  id: 'himalayas',
  label: 'Himalayas',
  async fetchJobs(opts: FetchJobsOptions): Promise<ScrapedJob[]> {
    const seen = new Set<string>();
    const out: ScrapedJob[] = [];
    const keywords = opts.keywords.map((k) => k.trim()).filter(Boolean).slice(0, 3);
    const urls = keywords.length
      ? keywords.map((k) => `${SEARCH_URL}?q=${encodeURIComponent(k)}&limit=20`)
      : [FEED_URL];
    for (const url of urls) {
      const json = await fetchJson<any>(url, { signal: opts.signal, redirect: 'error' });
      if (!json || !Array.isArray(json.jobs)) {
        throw new Error('himalayas: unexpected API response — expected { jobs: [...] }');
      }
      for (const job of parseHimalayas(json)) {
        if (seen.has(job.url)) continue;
        seen.add(job.url);
        out.push(job);
        if (out.length >= opts.maxPostings) return out.slice(0, opts.maxPostings);
      }
    }
    return out.slice(0, opts.maxPostings);
  },
};
