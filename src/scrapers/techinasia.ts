import { fetchJson, fetchText, htmlToText, sleep } from './http';
import type { FetchJobsOptions, ScrapedJob, ScraperSource } from './types';

const SITE_ORIGIN = 'https://www.techinasia.com';
const SEARCH_PAGE_URL = 'https://www.techinasia.com/jobs/search';
const ASSET_HOST = 'static.techinasia.com';
const INDEX = 'job_postings';
const HITS_PER_PAGE = 1000;
const DEFAULT_MAX_PAGES = 3;
const URL_SHORTENER_HOSTS = new Set(['bit.ly', 't.co', 'tinyurl.com', 'goo.gl', 'ow.ly']);

export function findAppAssetPath(html: string): string {
  if (typeof html !== 'string') throw new Error('techinasia: app asset lookup got no HTML');
  const m = html.match(/\/\/static\.techinasia\.com(\/assets\/v5\/app\.[0-9a-f]{8}\.js)/);
  if (!m) throw new Error('techinasia: could not find the app bundle in /jobs/search HTML');
  return `https://${ASSET_HOST}${m[1]}`;
}

export function parseAlgoliaCredentials(js: string): { appId: string; apiKey: string } {
  if (typeof js !== 'string') throw new Error('techinasia: credential lookup got no bundle');
  const m = js.match(/apiKey:\s*"([A-Za-z0-9]{16,64})"\s*,\s*appId:\s*"([A-Za-z0-9]{6,16})"/);
  if (!m) throw new Error('techinasia: Algolia credentials not found in the app bundle');
  const [, apiKey, appId] = m;
  return { appId: appId!, apiKey: apiKey! };
}

function algoliaEndpoint(appId: string, apiKey: string): string {
  const host = `${appId.toLowerCase()}-dsn.algolia.net`;
  const url = new URL(`https://${host}/1/indexes/*/queries`);
  url.searchParams.set('x-algolia-agent', 'Algolia for vanilla JavaScript 3.30.0;JS Helper 2.26.1');
  url.searchParams.set('x-algolia-application-id', appId);
  url.searchParams.set('x-algolia-api-key', apiKey);
  return url.href;
}

function parsePublishedAt(value: unknown): number | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const raw = value.trim();
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw) ? `${raw.replace(' ', 'T')}Z` : raw;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? undefined : ms;
}

function externalLinkOf(hit: any): string {
  const external = typeof hit?.external_link === 'string' ? hit.external_link.trim() : '';
  if (!external) return '';
  try {
    const parsed = new URL(external);
    if (parsed.protocol !== 'https:') return '';
    if (URL_SHORTENER_HOSTS.has(parsed.hostname.toLowerCase())) return '';
    return parsed.href;
  } catch {
    return '';
  }
}

function resolveTechInAsiaUrl(hit: any, sharedLinks?: Set<string>): string {
  const external = externalLinkOf(hit);
  if (external && !(sharedLinks && sharedLinks.has(external))) return external;
  const rawId = typeof hit?.id === 'string' ? hit.id.trim() : typeof hit?.objectID === 'string' ? hit.objectID.trim() : '';
  if (!rawId) return '';
  return `${SITE_ORIGIN}/jobs/${encodeURIComponent(rawId)}`;
}

export function normalizeTechInAsiaJob(hit: any, fallbackCompany = '', sharedLinks?: Set<string>): ScrapedJob | null {
  if (!hit || typeof hit !== 'object') return null;
  const title = typeof hit.title === 'string' ? hit.title.trim() : '';
  if (!title) return null;
  const url = resolveTechInAsiaUrl(hit, sharedLinks);
  if (!url) return null;

  let companyName = '';
  const raw = hit.company;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.name === 'string') companyName = parsed.name.trim();
    } catch {
      // not JSON
    }
  } else if (raw && typeof raw === 'object' && typeof raw.name === 'string') {
    companyName = raw.name.trim();
  }
  const company = companyName || fallbackCompany || 'Tech in Asia';

  const parts: string[] = [];
  const city = hit.city;
  if (city && typeof city === 'object') {
    for (const key of ['name', 'country_name'] as const) {
      const v = typeof city[key] === 'string' ? city[key].trim() : '';
      if (v && !parts.includes(v)) parts.push(v);
    }
  }
  const isRemote = Boolean(hit.is_remote);
  if (isRemote && !parts.includes('Remote')) parts.push('Remote');

  const out: ScrapedJob = {
    source: 'techinasia',
    jobId: String(hit.id ?? hit.objectID ?? url),
    url,
    title,
    company,
    location: parts.join(', '),
  };
  const description = htmlToText(typeof hit.description === 'string' ? hit.description : '');
  if (description) out.description = description;
  const postedAt = parsePublishedAt(hit.published_at);
  if (postedAt != null) out.postedAt = postedAt;
  if (isRemote) out.workplaceType = 'remote';
  return out;
}

export const techinasiaSource: ScraperSource = {
  id: 'techinasia',
  label: 'Tech in Asia',
  async fetchJobs(opts: FetchJobsOptions): Promise<ScrapedJob[]> {
    let appId = '';
    let apiKey = '';
    const html = await fetchText(SEARCH_PAGE_URL, { signal: opts.signal, redirect: 'error' });
    const assetUrl = findAppAssetPath(html);
    const js = await fetchText(assetUrl, { signal: opts.signal, redirect: 'error' });
    const discovered = parseAlgoliaCredentials(js);
    appId = discovered.appId;
    apiKey = discovered.apiKey;
    const endpoint = algoliaEndpoint(appId, apiKey);

    const maxPages = Math.min(opts.maxPages || DEFAULT_MAX_PAGES, DEFAULT_MAX_PAGES);
    const hits: any[] = [];
    for (let page = 0; page < maxPages; page++) {
      if (opts.signal?.aborted) {
        const err = new Error('aborted');
        err.name = 'AbortError';
        throw err;
      }
      if (page > 0) await sleep(250, opts.signal);
      const body = JSON.stringify({
        requests: [{ indexName: INDEX, params: `query=&hitsPerPage=${HITS_PER_PAGE}&page=${page}` }],
      });
      const json: any = await fetchJson(endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json',
          referer: `${SITE_ORIGIN}/`,
        },
        body,
        signal: opts.signal,
        redirect: 'error',
      });
      if (json == null) break;
      if (Object.keys(json).length === 0) break;
      if (!Object.hasOwn(json, 'results')) {
        throw new Error(`techinasia: unexpected Algolia response on page ${page} — got keys: [${Object.keys(json).join(', ')}]`);
      }
      const result = Array.isArray(json.results) ? json.results[0] : null;
      if (!result) break;
      if (!Array.isArray(result.hits)) {
        throw new Error(`techinasia: unexpected Algolia response on page ${page} — expected results[0].hits`);
      }
      hits.push(...result.hits);
      const nbPages = Number.isFinite(result.nbPages) ? result.nbPages : null;
      if (nbPages !== null && page + 1 >= nbPages) break;
      if (result.hits.length < HITS_PER_PAGE) break;
    }

    const linkCounts = new Map<string, number>();
    for (const h of hits) {
      const l = externalLinkOf(h);
      if (l) linkCounts.set(l, (linkCounts.get(l) || 0) + 1);
    }
    const sharedLinks = new Set([...linkCounts.entries()].filter(([, n]) => n > 1).map(([l]) => l));

    const seen = new Set<string>();
    const out: ScrapedJob[] = [];
    for (const h of hits) {
      const job = normalizeTechInAsiaJob(h, '', sharedLinks);
      if (!job || seen.has(job.url)) continue;
      seen.add(job.url);
      out.push(job);
      if (out.length >= opts.maxPostings) break;
    }
    return out.slice(0, opts.maxPostings);
  },
};
