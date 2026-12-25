import { fetchJson, htmlToText } from './http';
import type { FetchJobsOptions, ScrapedJob, ScraperSource } from './types';

const FEED_BASE = 'https://www.arbeitnow.com/api/job-board-api';
const TRUSTED_HOST = 'www.arbeitnow.com';
const PER_PAGE = 100;

export function parseArbeitnow(json: any): ScrapedJob[] {
  const rows = Array.isArray(json?.data) ? json.data : [];
  const out: ScrapedJob[] = [];
  for (const j of rows) {
    if (!j || typeof j !== 'object') continue;
    const title = typeof j.title === 'string' ? j.title.trim() : '';
    if (!title) continue;
    let url = '';
    const rawUrl = typeof j.url === 'string' ? j.url.trim() : '';
    if (rawUrl) {
      try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol === 'https:' && parsed.hostname === TRUSTED_HOST) url = parsed.href;
      } catch {
        // malformed URL → dropped
      }
    }
    if (!url) continue;
    const company =
      typeof j.company_name === 'string' && j.company_name.trim() ? j.company_name.trim() : 'Arbeitnow';
    const baseLocation = typeof j.location === 'string' ? j.location.trim() : '';
    const location = [baseLocation, j.remote === true ? 'Remote' : ''].filter(Boolean).join(', ');
    const job: ScrapedJob = {
      source: 'arbeitnow',
      jobId: typeof j.slug === 'string' && j.slug.trim() ? j.slug.trim() : url,
      url,
      title,
      company,
      location,
    };
    if (typeof j.description === 'string') {
      const description = htmlToText(j.description);
      if (description) job.description = description;
    }
    if (typeof j.created_at === 'number' && Number.isFinite(j.created_at)) job.postedAt = j.created_at * 1000;
    if (j.remote === true) job.isRemote = true;
    out.push(job);
  }
  return out;
}

export const arbeitnowSource: ScraperSource = {
  id: 'arbeitnow',
  label: 'Arbeitnow',
  async fetchJobs(opts: FetchJobsOptions): Promise<ScrapedJob[]> {
    const out: ScrapedJob[] = [];
    const maxPages = Math.max(1, Math.min(opts.maxPages, 50));
    for (let page = 1; page <= maxPages; page++) {
      const json = await fetchJson<any>(`${FEED_BASE}?page=${page}`, { signal: opts.signal, redirect: 'error' });
      if (!json || !Array.isArray(json.data)) {
        throw new Error(`arbeitnow: unexpected API response on page ${page} — expected { data: [...] }`);
      }
      out.push(...parseArbeitnow(json));
      if (json.data.length < PER_PAGE) break;
      if (out.length >= opts.maxPostings) break;
    }
    return out.slice(0, opts.maxPostings);
  },
};
