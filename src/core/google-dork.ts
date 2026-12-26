import type { WorkPreferences } from './preferences';

const ATS_SITES = [
  'site:boards.greenhouse.io',
  'site:jobs.lever.co',
  'site:jobs.ashbyhq.com',
  'site:apply.workable.com',
  'site:jobs.smartrecruiters.com',
];

const ATS_HOST_RE =
  /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com)$/i;

const DEFAULT_LOCATION_CLAUSE = '"remote" OR "worldwide" OR "APAC" OR "Indonesia"';

export interface GoogleDorkPreset {
  id: string;
  label: string;
  query: string;
  searchUrl: string;
}

export interface GoogleSearchUrlOptions {
  maxAgeDays?: number;
  /** 1-based page number; `start = (page - 1) * 10`. */
  page?: number;
}

function termsToOr(terms: string[]): string {
  const clean = [...new Set(terms.map((t) => t.trim()).filter(Boolean))];
  if (!clean.length) return '';
  return clean.map((t) => `"${t.replace(/"/g, '')}"`).join(' OR ');
}

function roleTerms(prefs: WorkPreferences, limit: number): string[] {
  const positive = prefs.titleFilterPositive.map((t) => t.trim()).filter(Boolean);
  return (positive.length ? positive : prefs.targetRoles.map((t) => t.trim()).filter(Boolean)).slice(0, limit);
}

function locationClause(prefs: WorkPreferences): string {
  if (prefs.workArrangements.includes('remote')) {
    const scope = [...prefs.remoteScope, ...prefs.countriesOpen];
    if (scope.length) return termsToOr(['remote', ...scope]);
  } else if (prefs.countriesOpen.length) {
    return termsToOr(prefs.countriesOpen);
  }
  return DEFAULT_LOCATION_CLAUSE;
}

function composeQuery(sites: string[], roles: string[], loc: string): string {
  const parts: string[] = [];
  if (sites.length) parts.push(sites.length === 1 ? sites[0]! : sites.map((s) => `(${s})`).join(' OR '));
  if (roles.length) parts.push(`(${termsToOr(roles)})`);
  parts.push(`(${loc})`);
  return parts.join(' ');
}

function tbsForMaxAge(maxAgeDays?: number): string | undefined {
  if (!maxAgeDays || maxAgeDays <= 0) return undefined;
  if (maxAgeDays <= 1) return 'qdr:d';
  if (maxAgeDays <= 7) return 'qdr:w';
  if (maxAgeDays <= 31) return 'qdr:m';
  return undefined;
}

/**
 * URL Google Web-only (`udm=14`) dengan `filter=0` dan `start` kelipatan 10.
 * `num=100` sengaja TIDAK dipakai (dihapus Google sejak Sep 2025).
 */
export function buildGoogleSearchUrl(query: string, opts: GoogleSearchUrlOptions = {}): string {
  const url = new URL('https://www.google.com/search');
  url.searchParams.set('q', query);
  url.searchParams.set('udm', '14');
  url.searchParams.set('filter', '0');
  const tbs = tbsForMaxAge(opts.maxAgeDays);
  if (tbs) url.searchParams.set('tbs', tbs);
  const page = Math.max(1, Math.floor(opts.page ?? 1) || 1);
  url.searchParams.set('start', String((page - 1) * 10));
  return url.toString();
}

export function buildGoogleDorkQueries(prefs: WorkPreferences): GoogleDorkPreset[] {
  const maxAgeDays = prefs.scan.maxPostingAgeDays;
  const roles = roleTerms(prefs, 3);
  const loc = locationClause(prefs);
  const apacScope = [...prefs.countriesOpen, ...prefs.remoteScope];
  const apacTerms = [...apacScope, 'APAC', 'Indonesia', 'Singapore', 'Malaysia'].filter(Boolean);
  const apacLoc = termsToOr(apacTerms.length ? apacTerms : ['APAC', 'Indonesia']);
  const definitions: { id: string; label: string; query: string }[] = [
    {
      id: 'ats-global',
      label: 'ATS Global Remote',
      query: composeQuery(ATS_SITES, roles, loc),
    },
    {
      id: 'ats-apac',
      label: 'ATS APAC / Indonesia',
      query: composeQuery(ATS_SITES, roles, apacLoc),
    },
    {
      id: 'ashby-lever',
      label: 'Ashby & Lever Startups',
      query: composeQuery(['site:jobs.ashbyhq.com', 'site:jobs.lever.co'], roles, loc),
    },
    {
      id: 'greenhouse-workable',
      label: 'Greenhouse & Workable',
      query: composeQuery(['site:boards.greenhouse.io', 'site:apply.workable.com'], roles, loc),
    },
  ];
  return definitions.map((d) => ({
    ...d,
    searchUrl: buildGoogleSearchUrl(d.query, { maxAgeDays }),
  }));
}

/**
 * Ambil URL tujuan dari `href` hasil Google: unwrap `/url?q=...` atau
 * `https://www.google.com/url?q=...`, dan tolak skema selain http(s).
 */
export function extractGoogleResultUrl(href?: string | null): string | null {
  if (!href) return null;
  const raw = href.trim();
  if (!raw) return null;
  let candidate = raw;
  if (raw.startsWith('/url?')) {
    try {
      const q = new URL(raw, 'https://www.google.com').searchParams.get('q');
      if (q) candidate = q;
    } catch {
      return null;
    }
  } else if (raw.includes('google.com/url?')) {
    try {
      const q = new URL(raw).searchParams.get('q');
      if (q) candidate = q;
    } catch {
      return null;
    }
  }
  if (!/^https?:\/\//i.test(candidate)) return null;
  try {
    return new URL(candidate).toString();
  } catch {
    return null;
  }
}

export function isAtsJobUrl(url?: string | null): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    return ATS_HOST_RE.test(parsed.hostname);
  } catch {
    return false;
  }
}

export function extractAtsResultUrl(href?: string | null): string | null {
  const url = extractGoogleResultUrl(href);
  if (!url) return null;
  return isAtsJobUrl(url) ? url : null;
}
