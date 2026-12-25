import { fetchText, htmlToText } from './http';
import type { FetchJobsOptions, ScrapedJob, ScraperSource } from './types';

const FEED_HOST = 'startup.jobs';
const FEED_URL = `https://${FEED_HOST}/feeds/jobs`;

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
    if (parsed.protocol !== 'https:' || parsed.hostname !== FEED_HOST) return '';
    return `https://${parsed.hostname}${parsed.pathname}`;
  } catch {
    return '';
  }
}

function maskCdataAndComments(str: string): string {
  return str.replace(/<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->/g, (m) => '#'.repeat(m.length));
}

const ENVELOPE_RE = /<rss\b[^>]*>[\s\S]*<channel\b[^>]*>[\s\S]*<\/channel>[\s\S]*<\/rss>/i;

function splitTitleCompany(rawTitle: string): { title: string; company: string } | null {
  const idx = rawTitle.lastIndexOf(' at ');
  if (idx === -1) return null;
  const title = rawTitle.slice(0, idx).trim();
  const company = rawTitle.slice(idx + 4).trim().replace(/^bei\s+/i, '');
  if (!title || !company) return null;
  return { title, company };
}

function extractLocation(description: string): string {
  if (!description) return '';
  const lines = description.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return '';
  const last = lines[lines.length - 1]!;
  const sep = last.indexOf(' · ');
  return (sep === -1 ? last : last.slice(0, sep)).trim();
}

export function parseStartupJobsFeed(xml: string): ScrapedJob[] {
  if (typeof xml !== 'string') {
    throw new Error(`startupjobs: unexpected feed response — expected an <rss><channel> envelope, got: ${typeof xml}`);
  }
  const maskedXml = maskCdataAndComments(xml);
  if (!ENVELOPE_RE.test(maskedXml)) {
    throw new Error(`startupjobs: unexpected feed response — expected an <rss><channel> envelope, got: ${xml.length}-char body`);
  }
  const maskedChannelBody = (maskedXml.match(/<channel\b[^>]*>([\s\S]*)<\/channel>/i) || [, ''])[1]!;
  const openItems = (maskedChannelBody.match(/<item\b/gi) || []).length;
  const closedItems = (maskedChannelBody.match(/<\/item>/gi) || []).length;
  if (openItems !== closedItems) {
    throw new Error(`startupjobs: malformed feed — ${openItems} <item> open tag(s) but ${closedItems} </item> close tag(s)`);
  }
  const blocks: string[] = [];
  for (const m of maskedXml.matchAll(/<item\b[^>]*>[\s\S]*?<\/item>/gi)) {
    blocks.push(xml.slice(m.index!, m.index! + m[0].length));
  }
  const jobs: ScrapedJob[] = [];
  for (const item of blocks) {
    const url = cleanUrl(tagText(item, 'link'));
    if (!url) continue;
    const rawTitle = tagText(item, 'title');
    if (!rawTitle) continue;
    const split = splitTitleCompany(rawTitle);
    if (!split) continue;
    const description = tagText(item, 'description');
    const postedAt = toEpochMs(tagText(item, 'pubDate'));
    let jobId = url;
    try {
      const parts = new URL(url).pathname.split('/').filter(Boolean);
      jobId = parts[parts.length - 1] || url;
    } catch {
      // keep url
    }
    const job: ScrapedJob = {
      source: 'startupjobs',
      jobId,
      url,
      title: split.title,
      company: split.company,
      location: extractLocation(description),
    };
    if (postedAt != null) job.postedAt = postedAt;
    jobs.push(job);
  }
  return jobs;
}

export const startupjobsSource: ScraperSource = {
  id: 'startupjobs',
  label: 'Startup Jobs',
  async fetchJobs(opts: FetchJobsOptions): Promise<ScrapedJob[]> {
    const xml = await fetchText(FEED_URL, { signal: opts.signal, redirect: 'error' });
    return parseStartupJobsFeed(xml).slice(0, opts.maxPostings);
  },
};
