import { fetchJson, htmlToText } from './http';
import type { FetchJobsOptions, ScrapedJob, ScraperSource } from './types';

const FEED_URL = 'https://www.workingnomads.com/api/exposed_jobs/';

export function parseWorkingNomads(data: any[]): ScrapedJob[] {
  if (!Array.isArray(data)) return [];
  const out: ScrapedJob[] = [];
  for (const j of data) {
    if (!j || typeof j !== 'object') continue;
    const title = typeof j.title === 'string' ? j.title.trim() : '';
    const url = typeof j.url === 'string' ? j.url.trim() : '';
    if (!title || !/^https?:\/\//i.test(url)) continue;
    const job: ScrapedJob = {
      source: 'workingnomads',
      jobId: String(j.id ?? url),
      url,
      title,
      company: typeof j.company_name === 'string' ? j.company_name.trim() : '',
      location: typeof j.location === 'string' ? j.location.trim() : '',
      isRemote: true,
    };
    if (typeof j.description === 'string') {
      const description = htmlToText(j.description);
      if (description) job.description = description;
    }
    const postedAt = typeof j.pub_date === 'string' ? Date.parse(j.pub_date) : NaN;
    if (Number.isFinite(postedAt)) job.postedAt = postedAt;
    out.push(job);
  }
  return out;
}

export const workingnomadsSource: ScraperSource = {
  id: 'workingnomads',
  label: 'Working Nomads',
  async fetchJobs(opts: FetchJobsOptions): Promise<ScrapedJob[]> {
    const data = await fetchJson<any>(FEED_URL, { signal: opts.signal, redirect: 'error' });
    if (!Array.isArray(data)) {
      throw new Error('workingnomads: unexpected API response — expected a JSON array');
    }
    return parseWorkingNomads(data).slice(0, opts.maxPostings);
  },
};
