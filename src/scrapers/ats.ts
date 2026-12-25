import type { EmploymentType } from '../core/preferences';
import { fetchJson, htmlToText } from './http';
import type { FetchJobsOptions, ScrapedJob, ScraperSource, WorkplaceType } from './types';

export type AtsKind = 'greenhouse' | 'lever' | 'ashby' | 'workable' | 'smartrecruiters';

export interface AtsInfo {
  kind: AtsKind;
  slug: string;
  apiUrl: string;
}

export function detectAts(url: string): AtsInfo | null {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  const segs = parsed.pathname.split('/').filter(Boolean);

  // Greenhouse
  if (
    host === 'job-boards.greenhouse.io' ||
    host === 'boards.greenhouse.io' ||
    host === 'boards.eu.greenhouse.io' ||
    host === 'job-boards.eu.greenhouse.io' ||
    host === 'boards-api.greenhouse.io' ||
    host === 'boards-api.eu.greenhouse.io' ||
    host === 'api.greenhouse.io'
  ) {
    let slug = '';
    if (host.includes('boards-api') || host === 'api.greenhouse.io') {
      const i = segs.indexOf('boards');
      slug = i >= 0 ? (segs[i + 1] ?? '') : '';
      if (!slug && segs.length) slug = segs[segs.length - 2] ?? '';
    } else {
      slug = segs[0] ?? '';
    }
    if (!slug) return null;
    const apiBase = host.includes('eu') ? 'https://boards-api.eu.greenhouse.io' : 'https://boards-api.greenhouse.io';
    return { kind: 'greenhouse', slug, apiUrl: `${apiBase}/v1/boards/${slug}/jobs?content=true` };
  }

  // Lever
  if (host === 'jobs.lever.co' || host === 'jobs.eu.lever.co' || host === 'api.lever.co' || host === 'api.eu.lever.co') {
    let slug = '';
    if (host.startsWith('api')) {
      const i = segs.indexOf('postings');
      slug = i >= 0 ? (segs[i + 1] ?? '') : '';
    } else {
      slug = segs[0] ?? '';
    }
    if (!slug) return null;
    const apiBase = host.includes('.eu.') ? 'https://api.eu.lever.co' : 'https://api.lever.co';
    return { kind: 'lever', slug, apiUrl: `${apiBase}/v0/postings/${slug}?mode=json` };
  }

  // Ashby
  if (host === 'jobs.ashbyhq.com' || host === 'api.ashbyhq.com') {
    let slug = '';
    if (host === 'api.ashbyhq.com') {
      const i = segs.indexOf('job-board');
      slug = i >= 0 ? (segs[i + 1] ?? '') : '';
    } else {
      slug = segs[0] ?? '';
    }
    if (!slug) return null;
    return {
      kind: 'ashby',
      slug,
      apiUrl: `https://api.ashbyhq.com/posting-api/job-board/${slug}?includeCompensation=true`,
    };
  }

  // Workable — widget API: https://apply.workable.com/api/v1/widget/accounts/<slug>?details=true
  if (host === 'apply.workable.com' || host === 'workable.com' || host === 'www.workable.com') {
    let slug = '';
    if (host === 'apply.workable.com') {
      const first = segs[0]?.toLowerCase();
      if (!first || first === 'j') return null;
      if (first === 'api') {
        const m = parsed.pathname.match(/^\/api\/v\d+\/(?:widget\/)?accounts\/([^/]+)/i);
        slug = m?.[1] ?? '';
      } else {
        slug = segs[0] ?? '';
      }
    } else {
      const i = segs.indexOf('jobs');
      slug = i >= 0 ? (segs[i + 1] ?? '') : segs[0] ?? '';
    }
    if (!slug || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(slug)) return null;
    return {
      kind: 'workable',
      slug,
      apiUrl: `https://apply.workable.com/api/v1/widget/accounts/${slug}?details=true`,
    };
  }

  // SmartRecruiters — public postings API: https://api.smartrecruiters.com/v1/companies/<slug>/postings
  if (
    host === 'careers.smartrecruiters.com' ||
    host === 'jobs.smartrecruiters.com' ||
    host === 'api.smartrecruiters.com' ||
    host === 'www.smartrecruiters.com'
  ) {
    let slug = '';
    if (host === 'api.smartrecruiters.com') {
      const i = segs.indexOf('companies');
      slug = i >= 0 ? (segs[i + 1] ?? '') : '';
    } else {
      slug = segs[0] ?? '';
    }
    if (!slug) return null;
    return {
      kind: 'smartrecruiters',
      slug,
      apiUrl: `https://api.smartrecruiters.com/v1/companies/${slug}/postings?limit=100&offset=0&status=PUBLIC`,
    };
  }

  return null;
}

function toEpochMs(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? undefined : ms;
  }
  return undefined;
}

function normalizeEmploymentText(raw: unknown): EmploymentType | undefined {
  if (typeof raw !== 'string') return undefined;
  const v = raw.toLowerCase();
  if (/part[-\s]?time/.test(v)) return 'part_time';
  if (/full[-\s]?time|regular full/.test(v)) return 'full_time';
  if (/contract|contractor/.test(v)) return 'contract';
  if (/intern/.test(v)) return 'internship';
  if (/temporary|temp\b/.test(v)) return 'temporary';
  return undefined;
}

function normalizeWorkplace(raw: unknown): WorkplaceType | undefined {
  if (typeof raw !== 'string') return undefined;
  const v = raw.toLowerCase();
  if (v.includes('hybrid')) return 'hybrid';
  if (v.includes('remote')) return 'remote';
  if (v.includes('on-site') || v.includes('onsite') || v.includes('office')) return 'onsite';
  return undefined;
}

export function parseGreenhouse(json: any, companyName: string): ScrapedJob[] {
  const rows = Array.isArray(json) ? json : Array.isArray(json?.jobs) ? json.jobs : [];
  const out: ScrapedJob[] = [];
  for (const j of rows) {
    if (!j || typeof j !== 'object') continue;
    const title = typeof j.title === 'string' ? j.title.trim() : '';
    const url = typeof j.absolute_url === 'string' ? j.absolute_url.trim() : '';
    if (!title || !url) continue;
    const location = typeof j.location?.name === 'string' ? j.location.name.trim() : '';
    const job: ScrapedJob = {
      source: 'greenhouse',
      jobId: String(j.id ?? url),
      url,
      title,
      company: companyName || (typeof j.company_name === 'string' ? j.company_name : ''),
      location,
    };
    if (typeof j.content === 'string' && j.content.trim()) {
      // Greenhouse escapes its HTML (`&lt;h2&gt;...`), so decode entities first, then strip tags.
      const decoded = j.content.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
      const description = htmlToText(decoded);
      if (description) job.description = description;
    }
    const postedAt = toEpochMs(j.first_published) ?? toEpochMs(j.updated_at);
    if (postedAt != null) job.postedAt = postedAt;
    out.push(job);
  }
  return out;
}

export function parseLever(json: any, companyName: string): ScrapedJob[] {
  const rows = Array.isArray(json) ? json : [];
  const out: ScrapedJob[] = [];
  for (const j of rows) {
    if (!j || typeof j !== 'object') continue;
    const title = typeof j.text === 'string' ? j.text.trim() : '';
    const url = typeof j.hostedUrl === 'string' ? j.hostedUrl.trim() : '';
    if (!title || !url) continue;
    const cats = j.categories && typeof j.categories === 'object' ? j.categories : {};
    const location = typeof cats.location === 'string' ? cats.location.trim() : '';
    const job: ScrapedJob = {
      source: 'lever',
      jobId: String(j.id ?? url),
      url,
      title,
      company: companyName,
      location,
    };
    const description = typeof j.descriptionPlain === 'string' && j.descriptionPlain.trim()
      ? j.descriptionPlain.trim()
      : htmlToText([j.description, j.openingPlain].filter(Boolean).join(' '));
    if (description) job.description = description;
    const postedAt = toEpochMs(j.createdAt);
    if (postedAt != null) job.postedAt = postedAt;
    const employmentType = normalizeEmploymentText(cats.commitment);
    if (employmentType) job.employmentType = employmentType;
    const wp = normalizeWorkplace(j.workplaceType) ?? normalizeWorkplace(`${location} ${title}`);
    if (wp) job.workplaceType = wp;
    out.push(job);
  }
  return out;
}

export function parseAshby(json: any, companyName: string): ScrapedJob[] {
  const rows = Array.isArray(json?.jobs) ? json.jobs : [];
  const out: ScrapedJob[] = [];
  for (const j of rows) {
    if (!j || typeof j !== 'object') continue;
    const title = typeof j.title === 'string' ? j.title.trim() : '';
    const url = typeof j.jobUrl === 'string' ? j.jobUrl.trim() : '';
    if (!title || !url) continue;
    const job: ScrapedJob = {
      source: 'ashby',
      jobId: String(j.id ?? url),
      url,
      title,
      company: companyName,
      location: typeof j.location === 'string' ? j.location.trim() : '',
    };
    const description = typeof j.descriptionPlain === 'string' && j.descriptionPlain.trim()
      ? j.descriptionPlain.trim()
      : htmlToText(typeof j.descriptionHtml === 'string' ? j.descriptionHtml : '');
    if (description) job.description = description;
    const postedAt = toEpochMs(j.publishedAt);
    if (postedAt != null) job.postedAt = postedAt;
    const employmentType = normalizeEmploymentText(j.employmentType);
    if (employmentType) job.employmentType = employmentType;
    const wp = normalizeWorkplace(j.workplaceType);
    if (wp) job.workplaceType = wp;
    if (j.isRemote === true) job.isRemote = true;
    out.push(job);
  }
  return out;
}

export function parseWorkable(json: any, companyName: string): ScrapedJob[] {
  const rows = Array.isArray(json?.jobs) ? json.jobs : [];
  const out: ScrapedJob[] = [];
  const byUrl = new Map<string, { job: ScrapedJob; locations: Set<string>; tele: boolean }>();
  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue;
    const title = typeof raw.title === 'string' ? raw.title.trim() : '';
    if (!title) continue;
    let url = '';
    for (const candidate of [raw.shortlink, raw.url]) {
      if (typeof candidate !== 'string' || !candidate) continue;
      try {
        const parsed = new URL(candidate);
        if (parsed.protocol === 'https:' && parsed.hostname === 'apply.workable.com') {
          url = parsed.href;
          break;
        }
      } catch {
        // invalid
      }
    }
    if (!url) continue;
    const city = typeof raw.city === 'string' ? raw.city.trim() : '';
    const state = typeof raw.state === 'string' ? raw.state.trim() : '';
    const country = typeof raw.country === 'string' ? raw.country.trim() : '';
    const parts: string[] = [];
    if (city) parts.push(city);
    else if (state) parts.push(state);
    if (country) parts.push(country);
    const location = parts.length ? parts.join(', ') : raw.telecommuting ? 'Remote' : '';
    const tele = Boolean(raw.telecommuting);
    const merged = byUrl.get(url);
    if (merged) {
      if (location) merged.locations.add(location);
      if (tele) merged.tele = true;
      continue;
    }
    const job: ScrapedJob = {
      source: 'workable',
      jobId: String(raw.shortcode ?? raw.id ?? url),
      url,
      title,
      company: companyName,
      location,
    };
    if (typeof raw.description === 'string' && raw.description.trim()) {
      const description = htmlToText(raw.description);
      if (description) job.description = description;
    }
    const employmentType = normalizeEmploymentText(raw.employment_type);
    if (employmentType) job.employmentType = employmentType;
    const stamp = Date.parse(raw.published_on || raw.created_at || '');
    if (Number.isFinite(stamp)) job.postedAt = stamp;
    out.push(job);
    byUrl.set(url, { job, locations: new Set(location ? [location] : []), tele });
  }
  for (const { job, locations, tele } of byUrl.values()) {
    let location = [...locations].join(' · ');
    if (tele && !/remote/i.test(location)) {
      location = location ? `${location} · Remote` : 'Remote';
    }
    job.location = location;
    if (tele || /\bremote\b/i.test(job.location)) job.isRemote = true;
  }
  return out;
}

export function parseSmartRecruiters(json: any, companyName: string, slug?: string): ScrapedJob[] {
  const items = json && Array.isArray(json.content) ? json.content : [];
  const out: ScrapedJob[] = [];
  for (const j of items) {
    if (!j || typeof j !== 'object') continue;
    const title = typeof j.name === 'string' ? j.name.trim() : '';
    if (!title) continue;
    const loc = j.location || {};
    const fullLocation =
      String(loc.fullLocation || '')
        .split(',')
        .map((p: string) => p.trim())
        .filter(Boolean)
        .join(', ') ||
      [loc.city, loc.region, loc.country]
        .map((v: unknown) => (typeof v === 'string' ? v.trim() : ''))
        .filter(Boolean)
        .join(', ');
    const workModel = loc.hybrid === true ? 'Hybrid' : loc.remote ? 'Remote' : '';
    const location = [fullLocation, workModel].filter(Boolean).join(', ');
    const slugified = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    let url = '';
    let refSlug = '';
    if (typeof j.ref === 'string') {
      try {
        const ref = new URL(j.ref);
        const parts = ref.pathname.slice('/v1/companies/'.length).split('/').filter(Boolean);
        if (ref.protocol === 'https:' && ref.hostname === 'api.smartrecruiters.com' && parts.length === 3 && parts[1] === 'postings') {
          refSlug = parts[0] ?? '';
          url = `https://jobs.smartrecruiters.com/${refSlug}/${parts[2]}${slugified ? `-${slugified}` : ''}`;
        }
      } catch {
        // ignore
      }
    }
    if (!url && j.id != null) {
      const fallbackSlug =
        slug || refSlug || (companyName || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      if (fallbackSlug) {
        url = `https://jobs.smartrecruiters.com/${fallbackSlug}/${encodeURIComponent(String(j.id))}${slugified ? `-${slugified}` : ''}`;
      }
    }
    if (!url) continue;
    const job: ScrapedJob = {
      source: 'smartrecruiters',
      jobId: String(j.id ?? url),
      url,
      title,
      company: companyName,
      location,
    };
    const flagsKnown = typeof loc.remote === 'boolean' && typeof loc.hybrid === 'boolean';
    if (flagsKnown) job.workplaceType = loc.hybrid ? 'hybrid' : loc.remote ? 'remote' : 'onsite';
    const emp = normalizeEmploymentText(
      j.experienceLevel?.id === 'internship' ? 'Internship' : j.typeOfEmployment?.label,
    );
    if (emp) job.employmentType = emp;
    const postedAt = toEpochMs(j.releasedDate);
    if (postedAt != null) job.postedAt = postedAt;
    out.push(job);
  }
  return out;
}

export function createAtsSource(kind: AtsKind, slug: string, companyName: string, apiUrl?: string): ScraperSource {
  const apiBase =
    apiUrl ??
    (kind === 'greenhouse'
      ? `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`
      : kind === 'lever'
        ? `https://api.lever.co/v0/postings/${slug}?mode=json`
        : kind === 'ashby'
          ? `https://api.ashbyhq.com/posting-api/job-board/${slug}?includeCompensation=true`
          : kind === 'workable'
            ? `https://apply.workable.com/api/v1/widget/accounts/${slug}?details=true`
            : `https://api.smartrecruiters.com/v1/companies/${slug}/postings?limit=100&offset=0&status=PUBLIC`);
  return {
    id: kind,
    label: `${companyName} (${kind})`,
    async fetchJobs(opts: FetchJobsOptions): Promise<ScrapedJob[]> {
      if (kind === 'smartrecruiters') {
        const out: ScrapedJob[] = [];
        const pageSize = 100;
        for (let page = 0; page < Math.max(1, Math.min(opts.maxPages, 50)); page++) {
          const offset = page * pageSize;
          const url =
            apiUrl && page === 0
              ? apiUrl
              : `https://api.smartrecruiters.com/v1/companies/${slug}/postings?limit=${pageSize}&offset=${offset}&status=PUBLIC`;
          const json = await fetchJson<any>(url, { signal: opts.signal, redirect: 'error' });
          if (!json || !Array.isArray(json.content)) {
            throw new Error('smartrecruiters: unexpected API response — expected { content: [...] }');
          }
          out.push(...parseSmartRecruiters(json, companyName, slug));
          if (json.content.length < pageSize || out.length >= opts.maxPostings) break;
        }
        return out.slice(0, opts.maxPostings);
      }
      const json = await fetchJson<any>(apiBase, { signal: opts.signal, redirect: 'error' });
      let jobs: ScrapedJob[];
      if (kind === 'greenhouse') {
        if (!Array.isArray(json) && !Array.isArray(json?.jobs)) {
          throw new Error('greenhouse: unexpected API response — expected { jobs: [...] }');
        }
        jobs = parseGreenhouse(json, companyName);
      } else if (kind === 'lever') {
        if (!Array.isArray(json)) {
          throw new Error('lever: unexpected API response — expected an array');
        }
        jobs = parseLever(json, companyName);
      } else if (kind === 'ashby') {
        if (!json || !Array.isArray(json.jobs)) {
          throw new Error('ashby: unexpected API response — expected { jobs: [...] }');
        }
        jobs = parseAshby(json, companyName);
      } else {
        if (!json || !Array.isArray(json.jobs)) {
          throw new Error('workable: unexpected API response — expected { jobs: [...] }');
        }
        jobs = parseWorkable(json, companyName);
      }
      return jobs.slice(0, opts.maxPostings);
    },
  };
}
