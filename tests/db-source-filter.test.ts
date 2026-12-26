import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearAll,
  dismissJob,
  jobCounts,
  listJobsPage,
  sourceCounts,
  triageQueue,
  upsertJobs,
} from '../src/db/db';
import type { ScrapedJob } from '../src/scrapers/types';

const predicate = (job: ScrapedJob) => job.title.includes('Analyst');
const HASH = 'hash-source';

function job(overrides: Partial<ScrapedJob> = {}): ScrapedJob {
  return {
    source: 'jobstreet',
    jobId: '1',
    url: 'https://id.jobstreet.com/id/job/1',
    title: 'Data Analyst',
    company: 'Acme',
    location: 'Jakarta',
    description: 'Analisis data',
    ...overrides,
  };
}

async function seedMixed(): Promise<void> {
  await upsertJobs(
    [
      job({
        source: 'google_dork',
        jobId: 'https://jobs.lever.co/acme/1',
        url: 'https://jobs.lever.co/acme/1',
        title: 'Data Analyst',
        company: 'acme',
        postedAt: 5000,
      }),
      job({
        source: 'google_dork',
        jobId: 'https://jobs.lever.co/acme/2',
        url: 'https://jobs.lever.co/acme/2',
        title: 'Chef',
        company: 'acme',
        postedAt: 4000,
      }),
      job({ jobId: '3', url: 'https://id.jobstreet.com/id/job/3', title: 'Data Analyst', postedAt: 3000 }),
      job({
        source: 'remoteok',
        jobId: '4',
        url: 'https://remoteok.com/remote-jobs/4',
        title: 'Data Analyst',
        company: 'RemoteCo',
        postedAt: 2000,
      }),
    ],
    { predicate, prefsHash: HASH },
  );
}

describe('listJobsPage source (platform) filter', () => {
  beforeEach(async () => {
    await clearAll();
  });

  it('returns only jobs from the selected platform and the matching total', async () => {
    await seedMixed();
    const res = await listJobsPage('all', { briefHash: HASH, source: 'google_dork', offset: 0, limit: 50 });
    expect(res.total).toBe(2);
    expect(res.rows.map((r) => r.url)).toEqual([
      'https://jobs.lever.co/acme/1',
      'https://jobs.lever.co/acme/2',
    ]);
    expect(res.rows.every((r) => r.source === 'google_dork')).toBe(true);
  });

  it('combines platform with verdict filter, search and pagination', async () => {
    await seedMixed();
    const passed = await listJobsPage('PASS_PREFERENCES', {
      briefHash: HASH,
      source: 'google_dork',
      offset: 0,
      limit: 50,
    });
    expect(passed.total).toBe(1);
    expect(passed.rows[0]!.url).toBe('https://jobs.lever.co/acme/1');

    const searched = await listJobsPage('all', {
      briefHash: HASH,
      source: 'remoteok',
      search: 'remoteco',
      offset: 0,
      limit: 50,
    });
    expect(searched.total).toBe(1);

    const paged = await listJobsPage('all', { briefHash: HASH, source: 'google_dork', offset: 1, limit: 1 });
    expect(paged.total).toBe(2);
    expect(paged.rows.map((r) => r.url)).toEqual(['https://jobs.lever.co/acme/2']);
  });

  it('treats "all" as no platform filter and an unknown platform as empty', async () => {
    await seedMixed();
    const all = await listJobsPage('all', { briefHash: HASH, source: 'all', offset: 0, limit: 50 });
    expect(all.total).toBe(4);
    const none = await listJobsPage('all', { briefHash: HASH, source: 'kalibrr', offset: 0, limit: 50 });
    expect(none.total).toBe(0);
  });
});

describe('jobCounts with platform filter', () => {
  beforeEach(async () => {
    await clearAll();
  });

  it('counts only jobs on the selected platform', async () => {
    await seedMixed();
    const counts = await jobCounts(HASH, { source: 'google_dork' });
    expect(counts.all).toBe(2);
    expect(counts.PASS_PREFERENCES).toBe(1);
    expect(counts.untriaged).toBe(1);
    expect(counts.MARGINAL).toBe(0);

    const all = await jobCounts(HASH);
    expect(all.all).toBe(4);
    expect(all.untriaged).toBe(3);
  });
});

describe('triageQueue with platform filter', () => {
  beforeEach(async () => {
    await clearAll();
  });

  it('returns only ids from the selected platform', async () => {
    await seedMixed();
    const queue = await triageQueue(HASH, 'google_dork');
    expect(queue.ids).toEqual(['google_dork:https://jobs.lever.co/acme/1']);
    const other = await triageQueue(HASH, 'remoteok');
    expect(other.ids).toEqual(['remoteok:4']);
  });
});

describe('sourceCounts', () => {
  beforeEach(async () => {
    await clearAll();
  });

  it('groups non-dismissed jobs by source', async () => {
    await seedMixed();
    expect(await sourceCounts()).toEqual({ google_dork: 2, jobstreet: 1, remoteok: 1 });
    await dismissJob('jobstreet:3', true);
    expect(await sourceCounts()).toEqual({ google_dork: 2, remoteok: 1 });
  });
});
