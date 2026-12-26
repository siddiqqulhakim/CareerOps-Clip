import { describe, expect, it } from 'vitest';
import {
  buildGoogleDorkQueries,
  buildGoogleSearchUrl,
  extractAtsResultUrl,
  extractGoogleResultUrl,
  isAtsJobUrl,
} from '../src/core/google-dork';
import { DEFAULT_PREFERENCES, type WorkPreferences } from '../src/core/preferences';

function prefs(overrides: Partial<WorkPreferences> = {}): WorkPreferences {
  return { ...structuredClone(DEFAULT_PREFERENCES), ...overrides };
}

const ATS_SITES = [
  'site:boards.greenhouse.io',
  'site:jobs.lever.co',
  'site:jobs.ashbyhq.com',
  'site:apply.workable.com',
  'site:jobs.smartrecruiters.com',
];

describe('buildGoogleSearchUrl', () => {
  it('uses udm=14, filter=0, start and never num=100', () => {
    const url = new URL(buildGoogleSearchUrl('site:jobs.lever.co "data analyst"', { maxAgeDays: 7 }));
    expect(url.origin + url.pathname).toBe('https://www.google.com/search');
    expect(url.searchParams.get('q')).toBe('site:jobs.lever.co "data analyst"');
    expect(url.searchParams.get('udm')).toBe('14');
    expect(url.searchParams.get('filter')).toBe('0');
    expect(url.searchParams.get('tbs')).toBe('qdr:w');
    expect(url.searchParams.get('start')).toBe('0');
    expect(url.searchParams.has('num')).toBe(false);
    expect(buildGoogleSearchUrl('x')).not.toContain('num=');
  });

  it('maps maxAgeDays to the right tbs bucket', () => {
    expect(new URL(buildGoogleSearchUrl('x', { maxAgeDays: 1 })).searchParams.get('tbs')).toBe('qdr:d');
    expect(new URL(buildGoogleSearchUrl('x', { maxAgeDays: 7 })).searchParams.get('tbs')).toBe('qdr:w');
    expect(new URL(buildGoogleSearchUrl('x', { maxAgeDays: 30 })).searchParams.get('tbs')).toBe('qdr:m');
    expect(new URL(buildGoogleSearchUrl('x', { maxAgeDays: 31 })).searchParams.get('tbs')).toBe('qdr:m');
    expect(new URL(buildGoogleSearchUrl('x', { maxAgeDays: 0 })).searchParams.has('tbs')).toBe(false);
    expect(new URL(buildGoogleSearchUrl('x', { maxAgeDays: 400 })).searchParams.has('tbs')).toBe(false);
    expect(new URL(buildGoogleSearchUrl('x')).searchParams.has('tbs')).toBe(false);
  });

  it('computes start from the 1-based page number', () => {
    expect(new URL(buildGoogleSearchUrl('x', { page: 1 })).searchParams.get('start')).toBe('0');
    expect(new URL(buildGoogleSearchUrl('x', { page: 2 })).searchParams.get('start')).toBe('10');
    expect(new URL(buildGoogleSearchUrl('x', { page: 4 })).searchParams.get('start')).toBe('30');
    // invalid page falls back to page 1
    expect(new URL(buildGoogleSearchUrl('x', { page: 0 })).searchParams.get('start')).toBe('0');
  });
});

describe('buildGoogleDorkQueries', () => {
  it('returns ready-to-use presets with unique ids and search URLs', () => {
    const list = buildGoogleDorkQueries(
      prefs({ targetRoles: ['Data Analyst', 'Backend Engineer'], remoteScope: ['worldwide'], scan: { ...DEFAULT_PREFERENCES.scan, maxPostingAgeDays: 14 } }),
    );
    expect(list.length).toBeGreaterThanOrEqual(4);
    expect(new Set(list.map((p) => p.id)).size).toBe(list.length);
    for (const preset of list) {
      expect(preset.label.trim().length).toBeGreaterThan(0);
      expect(preset.query.length).toBeGreaterThan(0);
      expect(preset.searchUrl).toContain('https://www.google.com/search?');
      const url = new URL(preset.searchUrl);
      expect(url.searchParams.get('q')).toBe(preset.query);
      expect(url.searchParams.get('udm')).toBe('14');
      expect(url.searchParams.get('filter')).toBe('0');
      expect(url.searchParams.get('tbs')).toBe('qdr:m');
    }
  });

  it('includes the five ATS site: operators and target roles', () => {
    const list = buildGoogleDorkQueries(prefs({ targetRoles: ['Data Analyst', 'SQL Developer'] }));
    const global = list.find((p) => p.id === 'ats-global');
    expect(global).toBeDefined();
    for (const site of ATS_SITES) expect(global!.query).toContain(site);
    expect(global!.query).toContain('"Data Analyst"');
    expect(global!.query).toContain('"SQL Developer"');
    expect(global!.query).toMatch(/remote/i);
  });

  it('falls back to titleFilterPositive when targetRoles is empty, and to a default location phrase', () => {
    const list = buildGoogleDorkQueries(
      prefs({ targetRoles: [], titleFilterPositive: ['analyst', 'engineer'], remoteScope: [], countriesOpen: [] }),
    );
    const global = list.find((p) => p.id === 'ats-global')!;
    expect(global.query).toContain('"analyst"');
    expect(global.query).toContain('"engineer"');
    expect(global.query).toContain('"remote" OR "worldwide" OR "APAC" OR "Indonesia"');
  });

  it('has an APAC / Indonesia preset and split ATS presets', () => {
    const list = buildGoogleDorkQueries(
      prefs({ targetRoles: ['Data Analyst'], remoteScope: ['apac'], countriesOpen: ['Indonesia', 'Singapore'] }),
    );
    const apac = list.find((p) => p.id === 'ats-apac');
    expect(apac).toBeDefined();
    expect(apac!.label).toMatch(/APAC|Indonesia/i);
    expect(apac!.query).toContain('"Indonesia"');
    expect(apac!.query).toContain('"Singapore"');
    const ashbyLever = list.find((p) => p.id === 'ashby-lever');
    expect(ashbyLever).toBeDefined();
    expect(ashbyLever!.query).toContain('site:jobs.ashbyhq.com');
    expect(ashbyLever!.query).toContain('site:jobs.lever.co');
    const ghWorkable = list.find((p) => p.id === 'greenhouse-workable');
    expect(ghWorkable).toBeDefined();
    expect(ghWorkable!.query).toContain('site:boards.greenhouse.io');
    expect(ghWorkable!.query).toContain('site:apply.workable.com');
  });

  it('uses the user max posting age for searchUrl tbs', () => {
    const list = buildGoogleDorkQueries(
      prefs({ targetRoles: ['Data Analyst'], scan: { ...DEFAULT_PREFERENCES.scan, maxPostingAgeDays: 3 } }),
    );
    expect(new URL(list[0]!.searchUrl).searchParams.get('tbs')).toBe('qdr:w');
    const dayList = buildGoogleDorkQueries(
      prefs({ targetRoles: ['Data Analyst'], scan: { ...DEFAULT_PREFERENCES.scan, maxPostingAgeDays: 1 } }),
    );
    expect(new URL(dayList[0]!.searchUrl).searchParams.get('tbs')).toBe('qdr:d');
  });
});

describe('extractGoogleResultUrl', () => {
  it('unwraps Google /url?q= redirect links', () => {
    expect(
      extractGoogleResultUrl('/url?q=https%3A%2F%2Fjob-boards.greenhouse.io%2Facme%2Fjobs%2F123&sa=U&ved=abc'),
    ).toBe('https://job-boards.greenhouse.io/acme/jobs/123');
    expect(extractGoogleResultUrl('https://www.google.com/url?q=https://jobs.lever.co/acme/abc&sa=U')).toBe(
      'https://jobs.lever.co/acme/abc',
    );
  });

  it('passes through direct http(s) URLs', () => {
    expect(extractGoogleResultUrl('https://jobs.ashbyhq.com/linear/123')).toBe('https://jobs.ashbyhq.com/linear/123');
    expect(extractGoogleResultUrl('http://boards.greenhouse.io/acme')).toBe('http://boards.greenhouse.io/acme');
  });

  it('rejects relative, javascript:, empty and non-http links', () => {
    expect(extractGoogleResultUrl('/search?q=x')).toBeNull();
    expect(extractGoogleResultUrl('javascript:void(0)')).toBeNull();
    expect(extractGoogleResultUrl('#')).toBeNull();
    expect(extractGoogleResultUrl('')).toBeNull();
    expect(extractGoogleResultUrl(null)).toBeNull();
    expect(extractGoogleResultUrl(undefined)).toBeNull();
    expect(extractGoogleResultUrl('mailto:hr@example.com')).toBeNull();
  });
});

describe('isAtsJobUrl / extractAtsResultUrl', () => {
  it('accepts the five ATS hosts including subdomains and EU hosts', () => {
    expect(isAtsJobUrl('https://job-boards.greenhouse.io/acme/jobs/1')).toBe(true);
    expect(isAtsJobUrl('https://boards.eu.greenhouse.io/acme')).toBe(true);
    expect(isAtsJobUrl('https://jobs.eu.lever.co/acme/1')).toBe(true);
    expect(isAtsJobUrl('https://jobs.ashbyhq.com/linear/1')).toBe(true);
    expect(isAtsJobUrl('https://apply.workable.com/acme/j/ABC')).toBe(true);
    expect(isAtsJobUrl('https://jobs.smartrecruiters.com/Acme/123')).toBe(true);
  });

  it('rejects ads, non-ATS and look-alike hosts', () => {
    expect(isAtsJobUrl('https://www.google.com/aclk?sa=l')).toBe(false);
    expect(isAtsJobUrl('https://www.linkedin.com/jobs/view/1')).toBe(false);
    expect(isAtsJobUrl('https://notgreenhouse.io/acme')).toBe(false);
    expect(isAtsJobUrl('https://greenhouse.io.evil.com/acme')).toBe(false);
    expect(isAtsJobUrl('not a url')).toBe(false);
  });

  it('extractAtsResultUrl combines extraction and whitelist filtering', () => {
    expect(
      extractAtsResultUrl('/url?q=https%3A%2F%2Fjobs.lever.co%2Facme%2Fabc&sa=U'),
    ).toBe('https://jobs.lever.co/acme/abc');
    expect(extractAtsResultUrl('https://www.linkedin.com/jobs/view/1')).toBeNull();
    expect(extractAtsResultUrl('/url?q=https%3A%2F%2Fexample.com%2Fjob&sa=U')).toBeNull();
  });
});
