import { fetchText, htmlToText } from './http';
import type { FetchJobsOptions, ScrapedJob, ScraperSource } from './types';

const FEED_URL = 'https://jobspresso.co/feed/job_feed/';
const TRUSTED_HOST = 'jobspresso.co';

function toEpochMs(value: string): number | undefined {
  if (!value) return undefined;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? undefined : parsed;
}

function extractText(inner: string): string {
  const cdata = inner.match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/);
  if (cdata) return cdata[1]!.trim();
  return htmlToText(inner).trim();
}

function tagText(block: string, tag: string): string {
  const m = block.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'i'));
  return m ? extractText(m[1]!) : '';
}

function cleanUrl(value: string): string {
  if (!value) return '';
  try {
    const parsed = new URL(value.trim());
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol !== 'https:' || (host !== TRUSTED_HOST && !host.endsWith(`.${TRUSTED_HOST}`))) return '';
    return parsed.href;
  } catch {
    return '';
  }
}

export function parseJobspressoFeed(xml: string): ScrapedJob[] {
  if (typeof xml !== 'string') return [];
  const jobs: ScrapedJob[] = [];
  const blocks = xml.match(/<item\b[^>]*>[\s\S]*?<\/item>/gi) || [];
  for (const item of blocks) {
    const url = cleanUrl(tagText(item, 'link'));
    if (!url) continue;
    const title = tagText(item, 'title');
    if (!title) continue;
    const company = tagText(item, 'job_listing:company');
    const location = tagText(item, 'job_listing:location');
    const description = htmlToText(tagText(item, 'content:encoded'));
    const postedAt = toEpochMs(tagText(item, 'pubDate'));
    let jobId = url;
    try {
      const parts = new URL(url).pathname.split('/').filter(Boolean);
      jobId = parts[parts.length - 1] || url;
    } catch {
      // keep url
    }
    const job: ScrapedJob = {
      source: 'jobspresso',
      jobId,
      url,
      title,
      company,
      location,
      isRemote: true,
    };
    if (description) job.description = description;
    if (postedAt != null) job.postedAt = postedAt;
    jobs.push(job);
  }
  return jobs;
}

export const jobspressoSource: ScraperSource = {
  id: 'jobspresso',
  label: 'Jobspresso',
  async fetchJobs(opts: FetchJobsOptions): Promise<ScrapedJob[]> {
    const xml = await fetchText(FEED_URL, { signal: opts.signal, redirect: 'error' });
    return parseJobspressoFeed(xml).slice(0, opts.maxPostings);
  },
};
