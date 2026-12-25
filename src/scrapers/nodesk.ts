import { fetchText, htmlToText } from './http';
import type { FetchJobsOptions, ScrapedJob, ScraperSource } from './types';

const FEED_URL = 'https://nodesk.co/remote-jobs/index.xml';
const TRUSTED_HOST = 'nodesk.co';

function toEpochMs(value: string): number | undefined {
  if (!value) return undefined;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? undefined : parsed;
}

/** Unwrap CDATA or decode entities, matching the upstream RSS helpers. */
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
    const trusted = host === TRUSTED_HOST || host.endsWith(`.${TRUSTED_HOST}`);
    return parsed.protocol === 'https:' && trusted ? parsed.href : '';
  } catch {
    return '';
  }
}

function splitTitle(rawTitle: string, defaultCompany: string): { title: string; company: string } {
  const text = rawTitle.trim();
  const lower = text.toLowerCase();
  const idx = lower.lastIndexOf(' at ');
  if (idx > 0) {
    const title = text.slice(0, idx).trim();
    const company = text.slice(idx + 4).trim();
    if (title && company) return { title, company };
  }
  return { title: text, company: defaultCompany };
}

export function parseNodeskFeed(xml: string, defaultCompany = 'NoDesk'): ScrapedJob[] {
  if (typeof xml !== 'string') return [];
  const fallback = typeof defaultCompany === 'string' && defaultCompany.trim() ? defaultCompany.trim() : 'NoDesk';
  const jobs: ScrapedJob[] = [];
  const blocks = xml.match(/<item\b[^>]*>[\s\S]*?<\/item>/gi) || [];
  for (const item of blocks) {
    const url = cleanUrl(tagText(item, 'link'));
    if (!url) continue;
    // The feed escapes titles twice: one more decode pass leaves clean text.
    const rawTitle = htmlToText(htmlToText(tagText(item, 'title')));
    if (!rawTitle) continue;
    const { title, company } = splitTitle(rawTitle, fallback);
    const postedAt = toEpochMs(tagText(item, 'pubDate'));
    const description = htmlToText(tagText(item, 'description'));
    let jobId = url;
    try {
      const parts = new URL(url).pathname.split('/').filter(Boolean);
      jobId = parts[parts.length - 1] || url;
    } catch {
      // keep url
    }
    const job: ScrapedJob = {
      source: 'nodesk',
      jobId,
      url,
      title,
      company,
      location: '',
      isRemote: true,
    };
    if (description) job.description = description;
    if (postedAt != null) job.postedAt = postedAt;
    jobs.push(job);
  }
  return jobs;
}

export const nodeskSource: ScraperSource = {
  id: 'nodesk',
  label: 'NoDesk',
  async fetchJobs(opts: FetchJobsOptions): Promise<ScrapedJob[]> {
    const xml = await fetchText(FEED_URL, { signal: opts.signal, redirect: 'error' });
    return parseNodeskFeed(xml).slice(0, opts.maxPostings);
  },
};
