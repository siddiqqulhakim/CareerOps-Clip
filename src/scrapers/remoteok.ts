import { fetchJson, htmlToText } from './http';
import type { FetchJobsOptions, ScrapedJob, ScraperSource } from './types';

const FEED_URL = 'https://remoteok.com/api';

function jobIdFromUrl(url: string, fallback: string): string {
  try {
    const parts = new URL(url).pathname.split('/').filter(Boolean);
    return parts[parts.length - 1] || fallback;
  } catch {
    return fallback;
  }
}

export function parseRemoteOkFeed(data: any[]): ScrapedJob[] {
  if (!Array.isArray(data)) return [];
  const out: ScrapedJob[] = [];
  data.forEach((j, index) => {
    if (index === 0 && j && !j.position && (j.last_updated || j.legal)) return;
    if (!j || typeof j !== 'object') return;
    if (typeof j.position !== 'string' || !j.position.trim()) return;
    if (typeof j.url !== 'string' || !/^https?:\/\//i.test(j.url.trim())) return;
    const url = j.url.trim();
    const job: ScrapedJob = {
      source: 'remoteok',
      jobId: String(j.id ?? j.slug ?? jobIdFromUrl(url, `ro-${index}`)),
      url,
      title: j.position.trim(),
      company: typeof j.company === 'string' && j.company.trim() ? j.company.trim() : 'RemoteOK',
      location: typeof j.location === 'string' ? j.location.trim() : '',
      isRemote: true,
    };
    if (typeof j.description === 'string') {
      const description = htmlToText(j.description);
      if (description) job.description = description;
    }
    const postedAt = j.date ? Date.parse(j.date) : NaN;
    if (Number.isFinite(postedAt)) job.postedAt = postedAt;
    out.push(job);
  });
  return out;
}

export const remoteokSource: ScraperSource = {
  id: 'remoteok',
  label: 'RemoteOK',
  async fetchJobs(opts: FetchJobsOptions): Promise<ScrapedJob[]> {
    const data = await fetchJson<any>(FEED_URL, { signal: opts.signal, redirect: 'error' });
    if (!Array.isArray(data)) {
      throw new Error('remoteok: unexpected API response — expected a JSON array');
    }
    return parseRemoteOkFeed(data).slice(0, opts.maxPostings);
  },
};
