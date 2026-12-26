import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PREFERENCES, type WorkPreferences } from '../../src/core/preferences';
import { clearAll, listJobs } from '../../src/db/db';
import { matchesScanPreferences } from '../../src/scrapers/filters';
import { runScan } from '../../src/scrapers/index';

function prefs(overrides: Partial<WorkPreferences> = {}): WorkPreferences {
  return { ...structuredClone(DEFAULT_PREFERENCES), ...overrides };
}

const remoteokFeed = [
  { last_updated: 1, legal: 'x' },
  {
    id: '1',
    position: 'Data Analyst',
    company: 'Acme',
    location: 'Worldwide',
    date: new Date().toISOString(),
    url: 'https://remoteok.com/remote-jobs/1',
    description: '<p>Analyze data</p>',
  },
  {
    id: '2',
    position: 'Chef',
    company: 'Kitchen',
    location: 'Worldwide',
    date: new Date().toISOString(),
    url: 'https://remoteok.com/remote-jobs/2',
    description: '<p>Cook</p>',
  },
];

describe('runScan', () => {
  beforeEach(async () => {
    await clearAll();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('persists every fetched job and leaves preference filtering to the UI', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(JSON.stringify(remoteokFeed), { status: 200 })));
    const p = prefs({ targetRoles: ['data analyst'], workArrangements: ['remote'] });
    const run = await runScan(p);
    // runScan no longer applies scan-time preference filtering: the dashboard's
    // "Lolos preferensi" (PASS_PREFERENCES) filter decides visibility instead.
    expect(run.perSource.remoteok).toMatchObject({ fetched: 2, added: 2 });
    expect(run.totalAdded).toBe(2);
    const jobs = await listJobs();
    expect(jobs).toHaveLength(2);
    expect(jobs.map((j) => j.title).sort()).toEqual(['Chef', 'Data Analyst']);
    // The non-matching job is stored but excluded by the preference filter.
    const chef = jobs.find((j) => j.title === 'Chef')!;
    expect(matchesScanPreferences(chef, p)).toBe(false);
  });

  it('records per-source error and continues when one source fails', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('remoteok.com')) return new Response('fail', { status: 500 });
      if (url.includes('workingnomads')) {
        return new Response(JSON.stringify([
          {
            id: 'w1',
            title: 'Data Analyst',
            url: 'https://www.workingnomads.com/job/go/1/',
            company_name: 'WN',
            location: 'Worldwide',
            pub_date: new Date().toISOString(),
            description: '<p>Analyze</p>',
          },
        ]), { status: 200 });
      }
      return new Response('nope', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const p = prefs({ targetRoles: ['data analyst'], scan: { ...DEFAULT_PREFERENCES.scan, enabledSources: ['remoteok', 'workingnomads'] } });
    const run = await runScan(p);
    expect(run.perSource.remoteok?.error).toBeTruthy();
    expect(run.perSource.workingnomads).toMatchObject({ fetched: 1, added: 1 });
    expect(run.totalAdded).toBe(1);
  });

  it('stops early when aborted without throwing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(JSON.stringify(remoteokFeed), { status: 200 })));
    const controller = new AbortController();
    controller.abort();
    const p = prefs({ targetRoles: ['data analyst'], scan: { ...DEFAULT_PREFERENCES.scan, enabledSources: ['remoteok', 'workingnomads'] } });
    const run = await runScan(p, undefined, controller.signal);
    expect(run).toBeDefined();
    expect(run.perSource.remoteok?.fetched ?? 0).toBe(0);
  });

  it('includes configured ATS companies as sources', async () => {
    const ashby = {
      jobs: [
        {
          id: 'a1',
          title: 'Data Analyst',
          location: 'Remote',
          jobUrl: 'https://jobs.ashbyhq.com/linear/a1',
          workplaceType: 'Remote',
          employmentType: 'FullTime',
          publishedAt: new Date().toISOString(),
          isRemote: true,
          descriptionPlain: 'Analyze data',
        },
      ],
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(ashby), { status: 200 })));
    const p = prefs({
      targetRoles: ['data analyst'],
      scan: {
        ...DEFAULT_PREFERENCES.scan,
        enabledSources: [],
        atsCompanies: [{ name: 'Linear', url: 'https://jobs.ashbyhq.com/linear' }],
      },
    });
    const run = await runScan(p);
    expect(run.perSource.ashby).toMatchObject({ fetched: 1, added: 1 });
    expect(run.totalAdded).toBe(1);
  });

  it('limits ATS concurrency with a worker pool and still completes all sources', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 15));
      inFlight--;
      if (url.includes('greenhouse')) {
        return new Response(JSON.stringify({ jobs: [] }), { status: 200 });
      }
      if (url.includes('lever')) return new Response(JSON.stringify([]), { status: 200 });
      if (url.includes('ashbyhq')) return new Response(JSON.stringify({ jobs: [] }), { status: 200 });
      if (url.includes('workable')) return new Response(JSON.stringify({ jobs: [] }), { status: 200 });
      return new Response(JSON.stringify({ content: [] }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const urls = [
      'https://job-boards.greenhouse.io/a1',
      'https://jobs.lever.co/a2',
      'https://jobs.ashbyhq.com/a3',
      'https://apply.workable.com/a4',
      'https://careers.smartrecruiters.com/a5',
      'https://job-boards.greenhouse.io/a6',
      'https://jobs.lever.co/a7',
      'https://jobs.ashbyhq.com/a8',
    ];
    const p = prefs({
      targetRoles: ['data analyst'],
      scan: {
        ...DEFAULT_PREFERENCES.scan,
        enabledSources: [],
        atsCompanies: urls.map((url, i) => ({ name: `Co${i}`, url })),
      },
    });
    const run = await runScan(p);
    expect(fetchMock).toHaveBeenCalledTimes(urls.length);
    expect(maxInFlight).toBeLessThanOrEqual(5);
    expect(maxInFlight).toBeGreaterThan(1);
    expect(Object.values(run.perSource).every((s) => !s.error)).toBe(true);
    expect(Object.keys(run.perSource)).toHaveLength(urls.length);
  });

  it('reports an error entry for an invalid ATS URL', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const p = prefs({
      targetRoles: ['data analyst'],
      scan: {
        ...DEFAULT_PREFERENCES.scan,
        enabledSources: [],
        atsCompanies: [{ name: 'Bad', url: 'https://example.com/careers' }],
      },
    });
    const run = await runScan(p);
    expect(Object.values(run.perSource)[0]?.error).toContain('URL ATS tidak dikenali');
  });
});

describe('runScan source shape errors', () => {
  it('records an error for a malformed response but still scans other sources', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('remoteok.com')) return new Response(JSON.stringify({ wrong: true }), { status: 200 });
      if (url.includes('workingnomads')) {
        return new Response(JSON.stringify([
          { id: 'w1', title: 'Data Analyst', url: 'https://www.workingnomads.com/job/go/1/', company_name: 'WN', location: 'Worldwide', pub_date: new Date().toISOString(), description: 'Analyze' },
        ]), { status: 200 });
      }
      return new Response('nope', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const p = prefs({ targetRoles: ['data analyst'], scan: { ...DEFAULT_PREFERENCES.scan, enabledSources: ['remoteok', 'workingnomads'] } });
    const run = await runScan(p);
    expect(run.perSource.remoteok?.error).toBeTruthy();
    expect(run.perSource.workingnomads?.added).toBe(1);
  }, 20000);
});
