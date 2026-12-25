import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearAll,
  db,
  dismissJob,
  getLastScanRun,
  isTriageStale,
  listJobs,
  markApplied,
  saveScanRun,
  saveTriage,
  setTriageError,
  upsertJobs,
} from '../src/db/db';
import type { ScrapedJob } from '../src/scrapers/types';

function job(overrides: Partial<ScrapedJob> = {}): ScrapedJob {
  return {
    source: 'kalibrr',
    jobId: '123',
    url: 'https://www.kalibrr.com/c/x/jobs/123/role',
    title: 'Data Analyst',
    company: 'Acme',
    location: 'Jakarta, Indonesia',
    description: 'Analyze data',
    ...overrides,
  };
}

const triage = (briefHash = 'abc') => ({
  verdict: 'PASS' as const,
  score: 4.2,
  reason: 'Cocok',
  rawLine: 'TRIAGE: PASS | Acme | Data Analyst | 4.2/5 | Cocok',
  triagedAt: Date.now(),
  briefHash,
});

describe('db', () => {
  beforeEach(async () => {
    await clearAll();
  });

  it('adds a new job with composite id and default flags', async () => {
    const res = await upsertJobs([job()]);
    expect(res).toEqual({ added: 1, updated: 0 });
    const jobs = await listJobs();
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.id).toBe('kalibrr:123');
    expect(jobs[0]!.dismissed).toBe(false);
    expect(jobs[0]!.applied).toBe(false);
  });

  it('dedups by url and keeps the original id, filling missing description', async () => {
    await upsertJobs([job({ description: undefined })]);
    const res = await upsertJobs([job({ source: 'techinasia', jobId: '999', description: 'Filled JD' })]);
    expect(res).toEqual({ added: 0, updated: 1 });
    const jobs = await listJobs();
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.id).toBe('kalibrr:123');
    expect(jobs[0]!.description).toBe('Filled JD');
  });

  it('persists triage and filters by verdict', async () => {
    await upsertJobs([job(), job({ jobId: '2', url: 'https://example.com/2' })]);
    await saveTriage('kalibrr:123', triage());
    expect(await listJobs({ verdict: 'PASS' })).toHaveLength(1);
    expect(await listJobs({ verdict: 'untriaged' })).toHaveLength(1);
  });

  it('stores triage errors', async () => {
    await upsertJobs([job()]);
    await setTriageError('kalibrr:123', 'JD tidak tersedia');
    const [j] = await listJobs();
    expect(j!.triageError).toBe('JD tidak tersedia');
  });

  it('detects stale triage by briefHash', async () => {
    await upsertJobs([job()]);
    await saveTriage('kalibrr:123', triage('old-hash'));
    const [j] = await listJobs();
    expect(isTriageStale(j!, 'old-hash')).toBe(false);
    expect(isTriageStale(j!, 'new-hash')).toBe(true);
  });

  it('toggles dismiss and applied flags and filters them', async () => {
    await upsertJobs([job(), job({ jobId: '2', url: 'https://example.com/2' })]);
    await dismissJob('kalibrr:123', true);
    await markApplied('kalibrr:123', true);
    expect(await listJobs({ verdict: 'dismissed' })).toHaveLength(1);
    expect(await listJobs({ verdict: 'applied' })).toHaveLength(1);
    expect(await listJobs({ verdict: 'all' })).toHaveLength(2);
  });

  it('saves and reads the last scan run', async () => {
    const run = {
      startedAt: 1000,
      finishedAt: 2000,
      perSource: { kalibrr: { fetched: 5, added: 2 } },
      totalFetched: 5,
      totalAdded: 2,
    };
    await saveScanRun(run);
    const last = await getLastScanRun();
    expect(last?.perSource.kalibrr).toEqual({ fetched: 5, added: 2 });
    expect(last?.totalAdded).toBe(2);
  });

  it('exposes the Dexie instance', () => {
    expect(db.name).toBe('careerops-clip');
  });
});
