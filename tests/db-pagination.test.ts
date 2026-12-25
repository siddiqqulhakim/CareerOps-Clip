import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearAll,
  ensurePreferencesFresh,
  jobCounts,
  listJobsPage,
  recountPreferences,
  saveTriage,
  triageQueue,
  upsertJobs,
} from '../src/db/db';
import type { ScrapedJob } from '../src/scrapers/types';

/** Predikat tiruan "lolos preferensi": hanya judul yang memuat "Analyst". */
const predicate = (job: ScrapedJob) => job.title.includes('Analyst');

const HASH = 'hash-baru';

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

async function seed(count: number): Promise<void> {
  const jobs: ScrapedJob[] = [];
  for (let i = 1; i <= count; i++) {
    jobs.push(job({ jobId: String(i), url: `https://id.jobstreet.com/id/job/${i}`, postedAt: i * 1000 }));
  }
  await upsertJobs(jobs, { predicate, prefsHash: HASH });
}

describe('listJobsPage', () => {
  beforeEach(async () => {
    await clearAll();
  });

  it('returns one page of rows ordered newest-first with the full total', async () => {
    await seed(120);
    const first = await listJobsPage('all', { briefHash: HASH, offset: 0, limit: 50 });
    expect(first.total).toBe(120);
    expect(first.rows).toHaveLength(50);
    expect(first.rows[0]!.url).toBe('https://id.jobstreet.com/id/job/120');
    expect(first.rows[49]!.url).toBe('https://id.jobstreet.com/id/job/71');

    const third = await listJobsPage('all', { briefHash: HASH, offset: 100, limit: 50 });
    expect(third.total).toBe(120);
    expect(third.rows).toHaveLength(20);
    expect(third.rows[19]!.url).toBe('https://id.jobstreet.com/id/job/1');
  });

  it('filters preference before paging, so page 1 holds matching rows only', async () => {
    await upsertJobs(
      [
        job({ jobId: 'a', url: 'https://id.jobstreet.com/id/job/a', title: 'Chef', postedAt: 9000 }),
        job({ jobId: 'b', url: 'https://id.jobstreet.com/id/job/b', title: 'Data Analyst', postedAt: 8000 }),
        job({ jobId: 'c', url: 'https://id.jobstreet.com/id/job/c', title: 'Chef', postedAt: 7000 }),
        job({ jobId: 'd', url: 'https://id.jobstreet.com/id/job/d', title: 'Data Analyst', postedAt: 6000 }),
      ],
      { predicate, prefsHash: HASH },
    );
    const result = await listJobsPage('PASS_PREFERENCES', { briefHash: HASH, offset: 0, limit: 50 });
    expect(result.total).toBe(2);
    expect(result.rows.map((r) => r.url)).toEqual([
      'https://id.jobstreet.com/id/job/b',
      'https://id.jobstreet.com/id/job/d',
    ]);
  });

  it('keeps jobs without postedAt visible by falling back to scrapedAt', async () => {
    await upsertJobs(
      [
        job({ jobId: 'x', url: 'https://id.jobstreet.com/id/job/x', description: undefined }),
        job({ jobId: 'y', url: 'https://id.jobstreet.com/id/job/y', postedAt: 5000 }),
      ],
      { predicate, prefsHash: HASH, now: 12345 },
    );
    const result = await listJobsPage('all', { briefHash: HASH, offset: 0, limit: 50 });
    expect(result.total).toBe(2);
    const undated = result.rows.find((r) => r.url.endsWith('/x'))!;
    expect(undated.sortAt).toBe(12345);
    expect(result.rows[0]!.url.endsWith('/x')).toBe(true);
  });

  it('applies the search query at the database level', async () => {
    await seed(10);
    const result = await listJobsPage('all', { briefHash: HASH, search: 'acme', offset: 0, limit: 50 });
    expect(result.total).toBe(10);
    const none = await listJobsPage('all', { briefHash: HASH, search: 'tidak ada', offset: 0, limit: 50 });
    expect(none.total).toBe(0);
    expect(none.rows).toEqual([]);
  });
});

describe('jobCounts', () => {
  beforeEach(async () => {
    await clearAll();
  });

  it('agrees with the rendered list for every filter', async () => {
    await upsertJobs(
      [
        job({ jobId: '1', url: 'https://id.jobstreet.com/id/job/1', title: 'Data Analyst' }),
        job({ jobId: '2', url: 'https://id.jobstreet.com/id/job/2', title: 'Chef' }),
        job({ jobId: '3', url: 'https://id.jobstreet.com/id/job/3', title: 'Data Analyst' }),
      ],
      { predicate, prefsHash: HASH },
    );
    await saveTriage('jobstreet:1', {
      verdict: 'PASS',
      score: 4.2,
      reason: 'Cocok',
      rawLine: 'TRIAGE: PASS',
      triagedAt: Date.now(),
      briefHash: HASH,
    });

    const counts = await jobCounts(HASH);
    expect(counts.all).toBe(3);
    expect(counts.PASS_PREFERENCES).toBe(2);
    expect(counts.PASS).toBe(1);
    // "Belum di-triage" hanya berisi yang lolos preferensi: job 1 sudah di-triage,
    // job 2 ("Chef") tidak lolos preferensi, jadi sisanya job 3 saja.
    expect(counts.untriaged).toBe(1);

    // Angka filter harus sama dengan panjang daftar filter yang sama.
    for (const filter of ['all', 'PASS_PREFERENCES', 'untriaged', 'PASS'] as const) {
      const page = await listJobsPage(filter, { briefHash: HASH, offset: 0, limit: 100 });
      expect(page.total).toBe(counts[filter]);
    }
  });

  it('keeps jobs outside preferences out of the untriaged list', async () => {
    await upsertJobs(
      [
        job({ jobId: '1', url: 'https://id.jobstreet.com/id/job/1', title: 'Data Analyst' }),
        job({ jobId: '2', url: 'https://id.jobstreet.com/id/job/2', title: 'Chef' }),
      ],
      { predicate, prefsHash: HASH },
    );
    const page = await listJobsPage('untriaged', { briefHash: HASH, offset: 0, limit: 100 });
    expect(page.total).toBe(1);
    expect(page.rows.map((r) => r.url)).toEqual(['https://id.jobstreet.com/id/job/1']);

    // Job yang tidak lolos tetap tersimpan dan tetap terlihat di "Semua (sebelum filter)".
    const all = await listJobsPage('all', { briefHash: HASH, offset: 0, limit: 100 });
    expect(all.total).toBe(2);
  });
});

describe('triageQueue', () => {
  beforeEach(async () => {
    await clearAll();
  });

  it('returns only preference-passing untriaged ids and flags missing descriptions', async () => {
    await upsertJobs(
      [
        job({ jobId: '1', url: 'https://id.jobstreet.com/id/job/1', title: 'Data Analyst' }),
        job({ jobId: '2', url: 'https://id.jobstreet.com/id/job/2', title: 'Chef' }),
        job({
          jobId: '3',
          url: 'https://id.jobstreet.com/id/job/3',
          title: 'Data Analyst',
          description: undefined,
        }),
      ],
      { predicate, prefsHash: HASH },
    );
    const queue = await triageQueue(HASH);
    expect(queue.ids.sort()).toEqual(['jobstreet:1', 'jobstreet:3']);
    expect(queue.needsFetch).toBe(true);
    expect(queue.ids).not.toContain('jobstreet:2');
  });

  it('drops triaged jobs and reports no fetch need when descriptions exist', async () => {
    await upsertJobs([job()], { predicate, prefsHash: HASH });
    await saveTriage('jobstreet:1', {
      verdict: 'PASS',
      score: 4,
      reason: 'Cocok',
      rawLine: 'TRIAGE: PASS',
      triagedAt: Date.now(),
      briefHash: HASH,
    });
    const queue = await triageQueue(HASH);
    expect(queue.ids).toEqual([]);
    expect(queue.needsFetch).toBe(false);
  });
});

describe('preference flag maintenance', () => {
  beforeEach(async () => {
    await clearAll();
  });

  it('writes passesPreferences as 0|1 together with the prefsHash', async () => {
    await upsertJobs(
      [
        job({ jobId: '1', url: 'https://id.jobstreet.com/id/job/1', title: 'Data Analyst' }),
        job({ jobId: '2', url: 'https://id.jobstreet.com/id/job/2', title: 'Chef' }),
      ],
      { predicate, prefsHash: HASH },
    );
    const passed = await listJobsPage('PASS_PREFERENCES', { briefHash: HASH, offset: 0, limit: 10 });
    expect(passed.total).toBe(1);
    expect(passed.rows[0]!.passesPreferences).toBe(1);
    expect(passed.rows[0]!.prefsHash).toBe(HASH);
  });

  it('recounts only when the stored prefsHash is stale', async () => {
    await upsertJobs([job({ title: 'Chef' })], { predicate, prefsHash: HASH });
    expect(await ensurePreferencesFresh(predicate, HASH)).toBe(false);

    // Preferensi berubah → sapuan penuh dijalankan dan flag dihitung ulang.
    const ran = await ensurePreferencesFresh(predicate, 'hash-lain');
    expect(ran).toBe(true);
    const counts = await jobCounts('hash-lain');
    expect(counts.PASS_PREFERENCES).toBe(0);
    expect(counts.untriaged).toBe(0);
  });

  it('recountPreferences returns the scanned and passed totals', async () => {
    await upsertJobs(
      [
        job({ jobId: '1', url: 'https://id.jobstreet.com/id/job/1', title: 'Data Analyst' }),
        job({ jobId: '2', url: 'https://id.jobstreet.com/id/job/2', title: 'Chef' }),
      ],
      { prefsHash: HASH },
    );
    // Tanpa predikat, upsert menandai semua lolos — recalculation harus mengoreksi.
    const res = await recountPreferences(predicate, HASH);
    expect(res).toEqual({ scanned: 2, passed: 1 });
    expect((await jobCounts(HASH)).PASS_PREFERENCES).toBe(1);
  });
});
