import { afterEach, describe, expect, it, vi } from 'vitest';
import { kalibrrSource, parseKalibrrJob } from '../../src/scrapers/kalibrr';
import kalibrrFixture from '../fixtures/kalibrr.json';

const row = (kalibrrFixture as any).jobs[0];

describe('parseKalibrrJob', () => {
  it('maps a Kalibrr row into ScrapedJob', () => {
    const job = parseKalibrrJob(row);
    expect(job).not.toBeNull();
    expect(job!.source).toBe('kalibrr');
    expect(job!.title).toBe('Network Engineer');
    expect(job!.url).toBe('https://www.kalibrr.com/c/focusfolusiinfotamapt/jobs/277217/network-engineer');
    expect(job!.company).toContain('PT Focus Solusi Infotama');
    expect(job!.location).toContain('North Jakarta');
    expect(job!.description).toBeTruthy();
    expect(job!.description!.length).toBeGreaterThan(20);
    expect(typeof job!.postedAt).toBe('number');
  });

  it('adds Remote when is_work_from_home and workplaceType remote', () => {
    const job = parseKalibrrJob({ ...row, is_work_from_home: true });
    expect(job!.location).toContain('Remote');
    expect(job!.workplaceType).toBe('remote');
  });

  it('drops rows without id or name', () => {
    expect(parseKalibrrJob({ ...row, id: null })).toBeNull();
    expect(parseKalibrrJob({ ...row, name: '' })).toBeNull();
  });
});

describe('kalibrrSource', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('queries the API with keyword and maps the returned rows', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      const body = url.includes('offset=0')
        ? { count: 1, jobs: [row] }
        : { count: 1, jobs: [] };
      return new Response(JSON.stringify(body), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const jobs = await kalibrrSource.fetchJobs({ keywords: ['data analyst'], maxPages: 2, maxPostings: 10 });

    expect(jobs).toHaveLength(1);
    expect(String(fetchMock.mock.calls[0]![0])).toMatch(/text=data[+%20]analyst/);
    expect(String(fetchMock.mock.calls[0]![0])).toContain('limit=50');
  });
});
