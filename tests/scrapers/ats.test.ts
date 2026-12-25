import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createAtsSource,
  detectAts,
  parseAshby,
  parseGreenhouse,
  parseLever,
  parseSmartRecruiters,
  parseWorkable,
} from '../../src/scrapers/ats';
import ashbyFixture from '../fixtures/ashby.json';
import greenhouseFixture from '../fixtures/greenhouse.json';
import leverFixture from '../fixtures/lever.json';

describe('detectAts', () => {
  it('detects greenhouse, including EU hosts', () => {
    expect(detectAts('https://job-boards.greenhouse.io/stripe')).toMatchObject({
      kind: 'greenhouse',
      slug: 'stripe',
      apiUrl: 'https://boards-api.greenhouse.io/v1/boards/stripe/jobs?content=true',
    });
    expect(detectAts('https://boards.eu.greenhouse.io/acme')?.kind).toBe('greenhouse');
    expect(detectAts('https://boards-api.greenhouse.io/v1/boards/stripe')?.kind).toBe('greenhouse');
  });

  it('detects lever, including EU hosts', () => {
    expect(detectAts('https://jobs.lever.co/leverdemo')).toMatchObject({
      kind: 'lever',
      slug: 'leverdemo',
      apiUrl: 'https://api.lever.co/v0/postings/leverdemo?mode=json',
    });
    expect(detectAts('https://jobs.eu.lever.co/acme')?.apiUrl).toBe('https://api.eu.lever.co/v0/postings/acme?mode=json');
  });

  it('detects ashby', () => {
    expect(detectAts('https://jobs.ashbyhq.com/linear')).toMatchObject({
      kind: 'ashby',
      slug: 'linear',
      apiUrl: 'https://api.ashbyhq.com/posting-api/job-board/linear?includeCompensation=true',
    });
  });

  it('returns null for unrelated or invalid URLs', () => {
    expect(detectAts('https://example.com/careers')).toBeNull();
    expect(detectAts('not a url')).toBeNull();
  });
});

describe('parseGreenhouse', () => {
  it('maps jobs', () => {
    const jobs = parseGreenhouse(greenhouseFixture, 'Stripe');
    expect(jobs).toHaveLength(2);
    const j = jobs[0]!;
    expect(j.source).toBe('greenhouse');
    expect(j.title).toBe('Account Executive, AI Sales');
    expect(j.url).toBe('https://stripe.com/jobs/search?gh_jid=8332467');
    expect(j.location).toBe('San Francisco, CA');
    expect(j.company).toBe('Stripe');
    expect(j.description).toBeTruthy();
    expect(typeof j.postedAt).toBe('number');
  });
});

describe('parseLever', () => {
  it('maps jobs with commitment as employmentType and workplaceType', () => {
    const jobs = parseLever(leverFixture, 'Lever Demo');
    expect(jobs).toHaveLength(2);
    const j = jobs[0]!;
    expect(j.source).toBe('lever');
    expect(j.title).toBe('Customer Success Manager');
    expect(j.url).toContain('https://jobs.lever.co/leverdemo/');
    expect(j.location).toBe('Atlanta, Georgia');
    expect(j.company).toBe('Lever Demo');
    expect(j.employmentType).toBe('full_time');
    expect(j.description).toBeTruthy();
    expect(typeof j.postedAt).toBe('number');
  });
});

describe('parseAshby', () => {
  it('maps jobs with workplaceType and employmentType', () => {
    const jobs = parseAshby(ashbyFixture, 'Linear');
    expect(jobs).toHaveLength(2);
    const j = jobs[0]!;
    expect(j.source).toBe('ashby');
    expect(j.title).toBe('Senior / Staff Fullstack Engineer');
    expect(j.url).toBe('https://jobs.ashbyhq.com/linear/d3bc1ced-3ce4-4086-a050-555055dbb1ff');
    expect(j.location).toBe('Europe');
    expect(j.workplaceType).toBe('remote');
    expect(j.employmentType).toBe('full_time');
    expect(j.isRemote).toBe(true);
    expect(j.description).toBeTruthy();
    expect(typeof j.postedAt).toBe('number');
  });
});

describe('createAtsSource', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('fetches and parses the board', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(ashbyFixture), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const source = createAtsSource('ashby', 'linear', 'Linear');
    expect(source.id).toBe('ashby');
    expect(source.label).toBe('Linear (ashby)');
    const jobs = await source.fetchJobs({ keywords: [], maxPages: 1, maxPostings: 10 });
    expect(jobs).toHaveLength(2);
    expect(String(fetchMock.mock.calls[0]![0])).toBe(
      'https://api.ashbyhq.com/posting-api/job-board/linear?includeCompensation=true',
    );
  });
});

describe('ATS fixes', () => {
  it('decodes Greenhouse escaped HTML content before stripping tags', () => {
    const jobs = parseGreenhouse(greenhouseFixture, 'Stripe');
    expect(jobs[0]!.description).not.toContain('<h2>');
    expect(jobs[0]!.description).toContain('Who we are');
  });

  it('uses detected EU API URLs and detects boards-api.eu.greenhouse.io', () => {
    expect(detectAts('https://boards-api.eu.greenhouse.io/v1/boards/acme')?.apiUrl).toBe(
      'https://boards-api.eu.greenhouse.io/v1/boards/acme/jobs?content=true',
    );
    expect(detectAts('https://boards-api.eu.greenhouse.io/v1/boards/acme')?.kind).toBe('greenhouse');
    expect(detectAts('https://boards-api.greenhouse.io/v1/boards/acme')?.apiUrl).toBe(
      'https://boards-api.greenhouse.io/v1/boards/acme/jobs?content=true',
    );
  });
});

describe('shape-change errors', () => {
  it('throws on unexpected payloads instead of returning []', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 })));
    const { jobicySource } = await import('../../src/scrapers/jobicy');
    await expect(jobicySource.fetchJobs({ keywords: [], maxPages: 1, maxPostings: 5 })).rejects.toThrow(/jobicy/i);
    vi.unstubAllGlobals();
  });
});

describe('Workable & SmartRecruiters', () => {
  const readFixture = (f: string) => JSON.parse(fs.readFileSync(path.join(path.resolve(__dirname, '../fixtures'), f), 'utf8'));

  it('detects Workable board URLs', () => {
    expect(detectAts('https://apply.workable.com/digitalgenius')).toMatchObject({
      kind: 'workable',
      slug: 'digitalgenius',
      apiUrl: 'https://apply.workable.com/api/v1/widget/accounts/digitalgenius?details=true',
    });
    expect(detectAts('https://apply.workable.com/api/v1/widget/accounts/digitalgenius?details=true')?.kind).toBe('workable');
    expect(detectAts('https://apply.workable.com/j/A096ADECB7')).toBeNull();
  });

  it('detects SmartRecruiters board URLs', () => {
    expect(detectAts('https://careers.smartrecruiters.com/BoschGroup')).toMatchObject({
      kind: 'smartrecruiters',
      slug: 'BoschGroup',
      apiUrl: 'https://api.smartrecruiters.com/v1/companies/BoschGroup/postings?limit=100&offset=0&status=PUBLIC',
    });
    expect(detectAts('https://jobs.smartrecruiters.com/BoschGroup/744000168971539')?.kind).toBe('smartrecruiters');
    expect(detectAts('https://api.smartrecruiters.com/v1/companies/BoschGroup/postings')?.slug).toBe('BoschGroup');
  });

  it('parses Workable widget payload and folds multi-location siblings', () => {
    const jobs = parseWorkable(readFixture('workable.json'), 'DigitalGenius');
    expect(jobs.length).toBe(2);
    const j = jobs[0]!;
    expect(j.source).toBe('workable');
    expect(j.title).toBe('Sales Development Representative');
    expect(j.url).toBe('https://apply.workable.com/j/A096ADECB7');
    expect(j.location).toBe('New York, United States');
    expect(j.employmentType).toBe('full_time');
    expect(j.description).toBeTruthy();
    expect(typeof j.postedAt).toBe('number');
    const se = jobs.find((x) => x.title === 'Solutions Engineer')!;
    expect(se.location).toContain('Romania');
    expect(se.location).toContain('Greece');
    expect(se.location).toContain('Portugal');
    expect(se.isRemote).toBe(true);
  });

  it('parses SmartRecruiters postings payload', () => {
    const jobs = parseSmartRecruiters(readFixture('smartrecruiters.json'), 'Bosch Group', 'BoschGroup');
    expect(jobs.length).toBe(3);
    const j = jobs[0]!;
    expect(j.source).toBe('smartrecruiters');
    expect(j.title).toBeTruthy();
    expect(j.url).toMatch(/^https:\/\/jobs\.smartrecruiters\.com\/BoschGroup\//);
    expect(j.location).toContain('Wuxi');
    expect(j.workplaceType).toBe('onsite');
    expect(j.employmentType).toBe('full_time');
    expect(typeof j.postedAt).toBe('number');
  });

  it('createAtsSource fetches Workable widget endpoint', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => new Response(JSON.stringify(readFixture('workable.json')), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const source = createAtsSource('workable', 'digitalgenius', 'DigitalGenius');
    const jobs = await source.fetchJobs({ keywords: [], maxPages: 1, maxPostings: 10 });
    expect(jobs.length).toBeGreaterThan(0);
    expect(String(fetchMock.mock.calls[0]![0])).toBe('https://apply.workable.com/api/v1/widget/accounts/digitalgenius?details=true');
    vi.unstubAllGlobals();
  });

  it('createAtsSource fetches SmartRecruiters postings endpoint', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => new Response(JSON.stringify(readFixture('smartrecruiters.json')), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const source = createAtsSource('smartrecruiters', 'BoschGroup', 'Bosch Group');
    const jobs = await source.fetchJobs({ keywords: [], maxPages: 1, maxPostings: 10 });
    expect(jobs.length).toBe(3);
    expect(String(fetchMock.mock.calls[0]![0])).toContain('/v1/companies/BoschGroup/postings');
    vi.unstubAllGlobals();
  });
});
