import { fetchJson, htmlToText } from './http';
import type { FetchJobsOptions, ScrapedJob, ScraperSource } from './types';

const SEARCH_URL =
  'https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&hitsPerPage=5';
const itemUrl = (id: string) => `https://hn.algolia.com/api/v1/items/${id}`;

const URL_RE = /https?:\/\/[^\s<>"')]+/g;
const JOBS_PATH_RE = /\/(?:careers?|jobs)(?:\/|$)/i;
const COMPANY_PLACEHOLDER_RE = /^[[<({]?\s*(?:company(?:\s+name)?|name)\s*[\]>)}]?$/i;

const ATS_HOSTS = [
  'greenhouse.io',
  'lever.co',
  'ashbyhq.com',
  'workdayjobs.com',
  'myworkdaysite.com',
  'smartrecruiters.com',
  'workable.com',
  'bamboohr.com',
  'icims.com',
  'taleo.net',
  'jobvite.com',
  'breezy.hr',
  'recruitee.com',
  'teamtailor.com',
  'personio.de',
  'personio.com',
  'rippling.com',
  'jazzhr.com',
  'applytojob.com',
  'ultipro.com',
  'successfactors.com',
];

function extractUrls(text: string): string[] {
  return (text.match(URL_RE) || []).map((u) => {
    let trimmed = u.replace(/[.,;!?)]+$/, '');
    const count = (ch: string) => trimmed.split(ch).length - 1;
    while (trimmed.endsWith(']') && count(']') > count('[')) trimmed = trimmed.slice(0, -1);
    return trimmed;
  });
}

function looksLikeJobUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  const host = u.hostname.toLowerCase();
  if (ATS_HOSTS.some((suffix) => host === suffix || host.endsWith(`.${suffix}`))) return true;
  return JOBS_PATH_RE.test(u.pathname);
}

function cleanCompany(field: string): string {
  const name = field
    .replace(URL_RE, '')
    .replace(/\(\s*\)|\[\s*\]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return COMPANY_PLACEHOLDER_RE.test(name) ? '' : name;
}

function anchorToHref(text: string): string {
  return text.replace(/<a\s[^>]*href="([^"]+)"[^>]*>[\s\S]*?<\/a>/gi, (_, href: string) => href);
}

/** Decode Algolia's HTML-escaped comment (`&#x2F;` etc.) to plain text. */
function decodeComment(text: string): string {
  return htmlToText(anchorToHref(text).replace(/<p>/gi, '\n'));
}

export interface HnParsed {
  title: string;
  url: string;
  company: string;
  location: string;
}

export function parseHnComment(text: string, fallbackUrl = ''): HnParsed | null {
  if (!text || typeof text !== 'string') return null;
  const plain = decodeComment(text);
  const lines = plain.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return null;
  const firstLine = lines[0]!;
  const parts = firstLine.split('|').map((p) => p.trim());
  let company = '';
  let location = '';
  if (parts.length >= 3) {
    company = cleanCompany(parts[0]!);
    location = parts[2]!.replace(/https?:\/\/\S+/g, '').trim();
  } else if (parts.length === 2) {
    company = cleanCompany(parts[0]!);
  }
  const title = firstLine.replace(/https?:\/\/[^\s]+/g, '').replace(/\s{2,}/g, ' ').trim();
  if (!title) return null;
  const url =
    extractUrls(parts.slice(3).join(' '))[0] ||
    extractUrls(plain).find(looksLikeJobUrl) ||
    fallbackUrl;
  if (!url) return null;
  return { title, url, company, location };
}

export function resolveLatestThreadId(data: any): string | null {
  const hits = data?.hits;
  if (!Array.isArray(hits) || !hits.length) return null;
  const RE = /ask\s+hn[:\s]+who\s+is\s+hiring/i;
  for (const hit of hits) {
    if (hit && typeof hit.objectID === 'string' && typeof hit.title === 'string') {
      if (RE.test(hit.title)) return hit.objectID;
    }
  }
  return null;
}

export function parseHnThread(item: any, threadId: string): ScrapedJob[] {
  const threadHnUrl = `https://news.ycombinator.com/item?id=${threadId}`;
  const children = item?.children;
  if (!Array.isArray(children)) return [];
  const jobs: ScrapedJob[] = [];
  for (const child of children) {
    if (!child || child.deleted || child.dead) continue;
    const text = typeof child.text === 'string' ? child.text : '';
    if (!text.trim()) continue;
    const commentId = child.id != null && child.id !== '' ? String(child.id) : '';
    const fallbackUrl = commentId ? `https://news.ycombinator.com/item?id=${encodeURIComponent(commentId)}` : threadHnUrl;
    const parsed = parseHnComment(text, fallbackUrl);
    if (!parsed) continue;
    const job: ScrapedJob = {
      source: 'hackernews',
      jobId: commentId || parsed.url,
      url: parsed.url,
      title: parsed.title,
      company: parsed.company || 'HN Hiring',
      location: parsed.location,
    };
    if (typeof child.created_at === 'string') {
      const ms = Date.parse(child.created_at);
      if (Number.isFinite(ms)) job.postedAt = ms;
    }
    jobs.push(job);
  }
  return jobs;
}

export const hackernewsSource: ScraperSource = {
  id: 'hackernews',
  label: 'Hacker News (Who is hiring?)',
  async fetchJobs(opts: FetchJobsOptions): Promise<ScrapedJob[]> {
    const search = await fetchJson<any>(SEARCH_URL, { signal: opts.signal, redirect: 'error' });
    const threadId = resolveLatestThreadId(search);
    if (!threadId) {
      throw new Error('hackernews: could not find "Ask HN: Who is hiring?" thread in search results');
    }
    const item = await fetchJson<any>(itemUrl(threadId), { signal: opts.signal, redirect: 'error' });
    if (!item || typeof item !== 'object') {
      throw new Error(`hackernews: unexpected item response for thread ${threadId}`);
    }
    return parseHnThread(item, threadId).slice(0, opts.maxPostings);
  },
};
