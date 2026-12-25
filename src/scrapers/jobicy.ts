import { fetchJson, htmlToText } from './http';
import type { FetchJobsOptions, ScrapedJob, ScraperSource } from './types';

const FEED_URL = 'https://jobicy.com/api/v2/remote-jobs';

function decodeEntities(s: string): string {
  return htmlToText(s).trim() || s;
}

export function parseJobicy(json: any): ScrapedJob[] {
  if (!json || !Array.isArray(json.jobs)) return [];
  const out: ScrapedJob[] = [];
  for (const j of json.jobs) {
    if (!j || typeof j !== 'object') continue;
    const title = typeof j.jobTitle === 'string' ? decodeEntities(j.jobTitle) : '';
    if (!title) continue;
    const rawUrl = typeof j.url === 'string' ? j.url.trim() : '';
    let url = '';
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === 'https:' && (parsed.hostname === 'jobicy.com' || parsed.hostname === 'www.jobicy.com')) {
        url = parsed.href;
      }
    } catch {
      // invalid URL
    }
    if (!url) continue;
    const company = (typeof j.companyName === 'string' ? decodeEntities(j.companyName) : '') || 'Jobicy';
    const location = typeof j.jobGeo === 'string' ? decodeEntities(j.jobGeo) : '';
    const postedAt = typeof j.pubDate === 'string' ? Date.parse(j.pubDate) : NaN;
    const job: ScrapedJob = {
      source: 'jobicy',
      jobId: String(j.id ?? url),
      url,
      title,
      company,
      location,
      isRemote: true,
    };
    if (typeof j.jobDescription === 'string' && j.jobDescription.trim()) {
      job.description = htmlToText(j.jobDescription) || j.jobDescription;
    }
    if (Number.isFinite(postedAt)) job.postedAt = postedAt;
    out.push(job);
  }
  return out;
}

export const jobicySource: ScraperSource = {
  id: 'jobicy',
  label: 'Jobicy',
  async fetchJobs(opts: FetchJobsOptions): Promise<ScrapedJob[]> {
    const count = Math.min(Math.max(opts.maxPostings, 20), 100);
    const url = `${FEED_URL}?count=${count}`;
    const json = await fetchJson<any>(url, { signal: opts.signal, redirect: 'error' });
    if (!json || !Array.isArray(json.jobs)) {
      throw new Error('jobicy: unexpected API response — expected { jobs: [...] }');
    }
    return parseJobicy(json).slice(0, opts.maxPostings);
  },
};
