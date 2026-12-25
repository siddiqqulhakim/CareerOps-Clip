import { fetchText, htmlToText } from './http';
import type { EmploymentType, FetchJobsOptions, ScrapedJob, ScraperSource } from './types';

const FEED_URL = 'https://weworkremotely.com/remote-jobs.rss';

function decodeXmlEntities(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function tagText(item: string, tag: string): string {
  const m = item.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i'));
  return m ? decodeXmlEntities(m[1]!).trim() : '';
}

function parseEmployment(raw: string): EmploymentType | undefined {
  const v = raw.toLowerCase();
  if (/full[- ]?time/.test(v)) return 'full_time';
  if (/part[- ]?time/.test(v)) return 'part_time';
  if (/contract/.test(v)) return 'contract';
  if (/intern/.test(v)) return 'internship';
  return undefined;
}

export function parseWwrRss(xml: string): ScrapedJob[] {
  if (typeof xml !== 'string') return [];
  const items = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];
  const out: ScrapedJob[] = [];
  for (const item of items) {
    const rawTitle = tagText(item, 'title');
    const link = tagText(item, 'link');
    if (!rawTitle || !link) continue;
    let company = '';
    let title = rawTitle;
    const idx = rawTitle.indexOf(': ');
    if (idx > 0) {
      company = rawTitle.slice(0, idx).trim();
      title = rawTitle.slice(idx + 2).trim();
    }
    if (!title) continue;
    const region = tagText(item, 'region');
    const description = htmlToText(tagText(item, 'description'));
    const pubDate = tagText(item, 'pubDate');
    const postedAt = pubDate ? Date.parse(pubDate) : NaN;
    let jobId = link;
    try {
      const parts = new URL(link).pathname.split('/').filter(Boolean);
      jobId = parts[parts.length - 1] || link;
    } catch {
      // keep link
    }
    const typeText = `${tagText(item, 'type')} ${title}`;
    const employmentType = parseEmployment(typeText);
    const job: ScrapedJob = {
      source: 'weworkremotely',
      jobId,
      url: link,
      title,
      company,
      location: region,
      isRemote: true,
    };
    if (description) job.description = description;
    if (Number.isFinite(postedAt)) job.postedAt = postedAt;
    if (employmentType) job.employmentType = employmentType;
    out.push(job);
  }
  return out;
}

export const weworkremotelySource: ScraperSource = {
  id: 'weworkremotely',
  label: 'We Work Remotely',
  async fetchJobs(opts: FetchJobsOptions): Promise<ScrapedJob[]> {
    const xml = await fetchText(FEED_URL, { signal: opts.signal, redirect: 'error' });
    return parseWwrRss(xml).slice(0, opts.maxPostings);
  },
};
