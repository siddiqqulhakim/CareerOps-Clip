import { fetchJson, htmlToText } from './http';
import type { EmploymentType, FetchJobsOptions, ScrapedJob, ScraperSource } from './types';

const FEED_URL = 'https://remotive.com/api/remote-jobs';

function normalizeEmployment(raw: unknown): EmploymentType | undefined {
  if (typeof raw !== 'string') return undefined;
  const v = raw.trim().toLowerCase().replace(/[-\s]/g, '_');
  if (v === 'full_time') return 'full_time';
  if (v === 'part_time') return 'part_time';
  if (v === 'contract' || v === 'contractor') return 'contract';
  if (v === 'temporary') return 'temporary';
  if (v === 'internship' || v === 'intern') return 'internship';
  return undefined;
}

function toEpochMs(value: unknown): number | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const v = value.trim();
  const hasOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(v);
  const parsed = Date.parse(/T\d/.test(v) && !hasOffset ? `${v}Z` : v);
  return Number.isNaN(parsed) ? undefined : parsed;
}

export function parseRemotive(json: any): ScrapedJob[] {
  if (!json || !Array.isArray(json.jobs)) return [];
  const out: ScrapedJob[] = [];
  for (const j of json.jobs) {
    if (!j || typeof j !== 'object') continue;
    const title = typeof j.title === 'string' ? j.title.trim() : '';
    if (!title) continue;
    const url = typeof j.url === 'string' ? j.url.trim() : '';
    if (!/^https?:\/\//i.test(url)) continue;
    const job: ScrapedJob = {
      source: 'remotive',
      jobId: String(j.id ?? url),
      url,
      title,
      company: typeof j.company_name === 'string' ? j.company_name.trim() : '',
      location: typeof j.candidate_required_location === 'string' ? j.candidate_required_location.trim() : '',
      isRemote: true,
    };
    if (typeof j.description === 'string') {
      const description = htmlToText(j.description);
      if (description) job.description = description;
    }
    const postedAt = toEpochMs(j.publication_date);
    if (postedAt != null) job.postedAt = postedAt;
    const employmentType = normalizeEmployment(j.job_type);
    if (employmentType) job.employmentType = employmentType;
    out.push(job);
  }
  return out;
}

export const remotiveSource: ScraperSource = {
  id: 'remotive',
  label: 'Remotive',
  async fetchJobs(opts: FetchJobsOptions): Promise<ScrapedJob[]> {
    const json = await fetchJson<any>(FEED_URL, { signal: opts.signal, redirect: 'error' });
    if (!json || !Array.isArray(json.jobs)) {
      throw new Error('remotive: unexpected API response — expected { jobs: [...] }');
    }
    return parseRemotive(json).slice(0, opts.maxPostings);
  },
};
