import { fetchJson } from './http';
import type { FetchJobsOptions, ScrapedJob, ScraperSource } from './types';

const FEED_BASE = 'https://4dayweek.io/api/v2/jobs';
const JOB_BASE = 'https://4dayweek.io/job';
const PER_PAGE = 25;
const SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9-]*$/;

function toEpochMs(j: any): number | undefined {
  if (typeof j?.posted_at === 'string') {
    const ms = Date.parse(j.posted_at);
    if (!Number.isNaN(ms)) return ms;
  }
  return Number.isFinite(j?.posted) ? j.posted * 1000 : undefined;
}

export function normaliseFourDayWeek(j: any, fallbackCompany?: string): ScrapedJob | null {
  if (!j || typeof j !== 'object') return null;
  if (j.is_expired === true) return null;
  const title = typeof j.title === 'string' ? j.title.trim() : '';
  if (!title) return null;
  const slug = typeof j.slug === 'string' ? j.slug.trim() : '';
  if (!SLUG_RE.test(slug)) return null;
  const url = `${JOB_BASE}/${encodeURIComponent(slug)}`;
  const company =
    j.company && typeof j.company === 'object' && typeof j.company.name === 'string' && j.company.name.trim()
      ? j.company.name.trim()
      : typeof j.company_name === 'string' && j.company_name.trim()
        ? j.company_name.trim()
        : fallbackCompany?.trim() || '4 Day Week';
  const first = Array.isArray(j.locations) && j.locations[0] && typeof j.locations[0] === 'object' ? j.locations[0] : {};
  const city = typeof first.city === 'string' ? first.city.trim() : '';
  const country = typeof first.country === 'string' ? first.country.trim() : '';
  const base = [city, country].filter(Boolean).join(', ');
  const remote = j.work_arrangement === 'remote' || first.work_arrangement === 'remote';
  const location = [base, remote ? 'Remote' : ''].filter(Boolean).join(', ');
  const job: ScrapedJob = {
    source: 'fourdayweek',
    jobId: slug,
    url,
    title,
    company,
    location,
  };
  if (typeof j.description === 'string' && j.description.trim()) job.description = j.description.trim();
  const postedAt = toEpochMs(j);
  if (postedAt != null) job.postedAt = postedAt;
  if (remote) job.isRemote = true;
  return job;
}

export function parseFourDayWeek(json: any): ScrapedJob[] {
  const rows = Array.isArray(json?.data) ? json.data : [];
  const out: ScrapedJob[] = [];
  for (const row of rows) {
    const job = normaliseFourDayWeek(row);
    if (job) out.push(job);
  }
  return out;
}

export const fourdayweekSource: ScraperSource = {
  id: 'fourdayweek',
  label: '4 Day Week',
  async fetchJobs(opts: FetchJobsOptions): Promise<ScrapedJob[]> {
    const out: ScrapedJob[] = [];
    const maxPages = Math.max(1, Math.min(opts.maxPages, 50));
    for (let page = 1; page <= maxPages; page++) {
      const json = await fetchJson<any>(`${FEED_BASE}?page=${page}`, { signal: opts.signal, redirect: 'error' });
      if (!json || !Array.isArray(json.data)) {
        throw new Error(`4dayweek: unexpected API response on page ${page} — expected { data: [...] }`);
      }
      out.push(...parseFourDayWeek(json));
      if (json.has_more === false) break;
      if (json.data.length < PER_PAGE) break;
      if (out.length >= opts.maxPostings) break;
    }
    return out.slice(0, opts.maxPostings);
  },
};
