import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFERENCES, type WorkPreferences } from '../../src/core/preferences';
import { applyScanFilters, matchAge, matchEmployment, matchLocation, matchTitle, matchWorkplace } from '../../src/scrapers/filters';
import type { ScrapedJob } from '../../src/scrapers/types';

function job(overrides: Partial<ScrapedJob> = {}): ScrapedJob {
  return {
    source: 'remoteok',
    jobId: '1',
    url: 'https://example.com/1',
    title: 'Data Analyst',
    company: 'Acme',
    location: 'Remote',
    ...overrides,
  };
}

function prefs(overrides: Partial<WorkPreferences> = {}): WorkPreferences {
  return { ...structuredClone(DEFAULT_PREFERENCES), ...overrides };
}

describe('matchTitle', () => {
  it('matches substring case-insensitively', () => {
    expect(matchTitle('Senior Data Analyst', ['analyst'], [])).toBe(true);
    expect(matchTitle('Data Engineer', ['analyst'], [])).toBe(false);
  });

  it('treats short keywords (<=3 letters) on word boundaries', () => {
    expect(matchTitle('AI Engineer', ['AI'], [])).toBe(true);
    expect(matchTitle('Maintenance Engineer', ['AI'], [])).toBe(false);
  });

  it('supports word: and stem: prefixes', () => {
    expect(matchTitle('Operations Intern', ['analyst'], ['word:intern'])).toBe(false);
    expect(matchTitle('Internal Tools Engineer', ['analyst', 'internal tools'], ['word:intern'])).toBe(true);
    expect(matchTitle('Agents Engineer', ['stem:agent'], [])).toBe(true);
    expect(matchTitle('Reagents Engineer', ['stem:agent'], [])).toBe(false);
  });

  it('supports + AND groups', () => {
    expect(matchTitle('Data Analyst', ['data + analyst'], [])).toBe(true);
    expect(matchTitle('Data Engineer', ['data + analyst'], [])).toBe(false);
  });

  it('passes everything when positive list is empty', () => {
    expect(matchTitle('Anything', [], ['intern'])).toBe(true);
  });
});

describe('matchLocation', () => {
  it('passes remote jobs and Indonesian jobs, passes empty location', () => {
    const p = prefs({ countriesOpen: ['Indonesia'] });
    expect(matchLocation(job({ location: 'Remote' }), p)).toBe(true);
    expect(matchLocation(job({ location: 'Jakarta, Indonesia' }), p)).toBe(true);
    expect(matchLocation(job({ location: '' }), p)).toBe(true);
  });
});

describe('matchWorkplace', () => {
  it('drops onsite when only remote wanted', () => {
    const p = prefs({ workArrangements: ['remote'] });
    expect(matchWorkplace(job({ workplaceType: 'onsite', location: 'Jakarta' }), p)).toBe(false);
    expect(matchWorkplace(job({ workplaceType: 'remote', location: 'Worldwide' }), p)).toBe(true);
  });

  it('detects keywords from location and passes unknown', () => {
    const p = prefs({ workArrangements: ['remote'] });
    expect(matchWorkplace(job({ location: 'Work from home' }), p)).toBe(true);
    expect(matchWorkplace(job({ location: 'Jakarta' }), p)).toBe(true);
    expect(matchWorkplace(job({ location: 'On-site Jakarta' }), p)).toBe(false);
  });
});

describe('matchEmployment', () => {
  it('filters by employment type when both sides known', () => {
    const p = prefs({ employmentTypes: ['full_time'] });
    expect(matchEmployment(job({ employmentType: 'contract' }), p)).toBe(false);
    expect(matchEmployment(job({ employmentType: 'full_time' }), p)).toBe(true);
    expect(matchEmployment(job(), p)).toBe(true);
  });
});

describe('matchAge', () => {
  const now = Date.now();
  it('drops old postings and keeps undated', () => {
    expect(matchAge(job({ postedAt: now - 45 * 86400000 }), 30, now)).toBe(false);
    expect(matchAge(job({ postedAt: now - 5 * 86400000 }), 30, now)).toBe(true);
    expect(matchAge(job(), 30, now)).toBe(true);
  });
});

describe('applyScanFilters', () => {
  it('composes filters and caps maxPostingsPerSource', () => {
    const now = Date.now();
    const p = prefs({
      targetRoles: ['analyst'],
      titleFilterPositive: ['analyst'],
      workArrangements: ['remote'],
      scan: { ...DEFAULT_PREFERENCES.scan, maxPostingAgeDays: 30, maxPostingsPerSource: 2 },
    });
    const jobs = [
      job({ jobId: '1', title: 'Data Analyst', postedAt: now }),
      job({ jobId: '2', title: 'Data Analyst II', postedAt: now }),
      job({ jobId: '3', title: 'Data Analyst III', postedAt: now }),
    ];
    expect(applyScanFilters(jobs, p, now)).toHaveLength(2);
  });
});
