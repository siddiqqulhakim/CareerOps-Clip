import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { jobicySource, parseJobicy } from '../../src/scrapers/jobicy';
import { himalayasSource, parseHimalayas } from '../../src/scrapers/himalayas';
import { parseRemoteOkFeed, remoteokSource } from '../../src/scrapers/remoteok';
import { parseRemotive, remotiveSource } from '../../src/scrapers/remotive';
import { parseWorkingNomads, workingnomadsSource } from '../../src/scrapers/workingnomads';
import { parseWwrRss, weworkremotelySource } from '../../src/scrapers/weworkremotely';

const dir = path.resolve(__dirname, '../fixtures');
const read = (f: string) => fs.readFileSync(path.join(dir, f), 'utf8');
const remoteok = JSON.parse(read('remoteok.json'));
const remotive = JSON.parse(read('remotive.json'));
const jobicy = JSON.parse(read('jobicy.json'));
const himalayas = JSON.parse(read('himalayas.json'));
const workingnomads = JSON.parse(read('workingnomads.json'));
const wwr = read('weworkremotely.rss');

describe('parseRemoteOkFeed', () => {
  it('skips the meta row and maps jobs keeping the location label', () => {
    const jobs = parseRemoteOkFeed(remoteok);
    expect(jobs.length).toBe(2);
    const j = jobs[0]!;
    expect(j.source).toBe('remoteok');
    expect(j.title).toBe('Senior Incident Response Technical Program Manager');
    expect(j.company).toBe('NVIDIA');
    expect(j.location).toBe('US Only');
    expect(j.isRemote).toBe(true);
    expect(j.description).toBeTruthy();
    expect(typeof j.postedAt).toBe('number');
    expect(j.url).toMatch(/^https?:\/\//);
  });
});

describe('parseRemotive', () => {
  it('maps jobs with employment type and description', () => {
    const jobs = parseRemotive(remotive);
    expect(jobs.length).toBe(2);
    const j = jobs[0]!;
    expect(j.source).toBe('remotive');
    expect(j.title).toBe('Senior React Full-stack Developer');
    expect(j.company).toBe('Lemon.io');
    expect(j.location).toContain('APAC');
    expect(j.employmentType).toBe('full_time');
    expect(j.description).toBeTruthy();
    expect(j.postedAt).toBe(Date.parse('2026-12-18T17:17:18Z'));
  });
});

describe('parseJobicy', () => {
  it('maps jobs and rejects non-jobicy hosts', () => {
    const jobs = parseJobicy(jobicy);
    expect(jobs.length).toBe(2);
    const j = jobs[0]!;
    expect(j.source).toBe('jobicy');
    expect(j.title).toContain('Sales Director');
    expect(j.url).toContain('jobicy.com');
    expect(j.location).toBe('France');
    expect(j.isRemote).toBe(true);
    expect(j.description).toBeTruthy();
    const bad = parseJobicy({ jobs: [{ ...jobicy.jobs[0], url: 'https://evil.example/x' }] });
    expect(bad).toHaveLength(0);
  });
});

describe('parseHimalayas', () => {
  it('maps jobs including description when present and restrictions as location', () => {
    const jobs = parseHimalayas(himalayas);
    expect(jobs.length).toBe(2);
    const j = jobs[0]!;
    expect(j.source).toBe('himalayas');
    expect(j.title).toBe('Infrastructure Security Engineer');
    expect(j.company).toBe('lemon.io');
    expect(j.location).toContain('Austria');
    expect(j.employmentType).toBe('full_time');
    expect(j.description).toBeTruthy();
    expect(j.isRemote).toBe(true);
    expect(typeof j.postedAt).toBe('number');
  });
});

describe('parseWwrRss', () => {
  it('parses company: title, region, description and link', () => {
    const jobs = parseWwrRss(wwr);
    expect(jobs.length).toBeGreaterThanOrEqual(1);
    const j = jobs[0]!;
    expect(j.source).toBe('weworkremotely');
    expect(j.company).toBe('Lemon.io');
    expect(j.title).toBe('Senior React Full-stack Developer');
    expect(j.location).toBe('Anywhere in the World');
    expect(j.description).toBeTruthy();
    expect(j.url).toMatch(/^https:\/\//);
    expect(typeof j.postedAt).toBe('number');
  });
});

describe('parseWorkingNomads', () => {
  it('maps the exposed jobs array', () => {
    const jobs = parseWorkingNomads(workingnomads);
    expect(jobs.length).toBe(3);
    const j = jobs[0]!;
    expect(j.source).toBe('workingnomads');
    expect(j.title).toBe('Senior Data Engineer');
    expect(j.company).toBe('lemon.io');
    expect(j.location).toContain('APAC');
    expect(j.description).toBeTruthy();
    expect(typeof j.postedAt).toBe('number');
  });
});

describe('fetchJobs live-shape (mocked fetch)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('remoteok fetches the feed', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(remoteok), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const jobs = await remoteokSource.fetchJobs({ keywords: [], maxPages: 1, maxPostings: 10 });
    expect(jobs.length).toBe(2);
    expect(String(fetchMock.mock.calls[0]![0])).toBe('https://remoteok.com/api');
  });

  it('remotive fetches the feed', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(remotive), { status: 200 })));
    const jobs = await remotiveSource.fetchJobs({ keywords: [], maxPages: 1, maxPostings: 10 });
    expect(jobs.length).toBe(2);
  });

  it('jobicy fetches with count params', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(jobicy), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const jobs = await jobicySource.fetchJobs({ keywords: [], maxPages: 1, maxPostings: 10 });
    expect(jobs.length).toBe(2);
    expect(String(fetchMock.mock.calls[0]![0])).toContain('jobicy.com/api/v2/remote-jobs');
  });

  it('himalayas uses search endpoint when keywords present', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(himalayas), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const jobs = await himalayasSource.fetchJobs({ keywords: ['engineer'], maxPages: 1, maxPostings: 10 });
    expect(jobs.length).toBe(2);
    expect(String(fetchMock.mock.calls[0]![0])).toContain('himalayas.app/jobs/api/search?q=engineer');
  });

  it('weworkremotely fetches RSS', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(wwr, { status: 200 })));
    const jobs = await weworkremotelySource.fetchJobs({ keywords: [], maxPages: 1, maxPostings: 10 });
    expect(jobs.length).toBeGreaterThanOrEqual(1);
  });

  it('workingnomads fetches the exposed jobs array', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(workingnomads), { status: 200 })));
    const jobs = await workingnomadsSource.fetchJobs({ keywords: [], maxPages: 1, maxPostings: 10 });
    expect(jobs.length).toBe(3);
  });
});
