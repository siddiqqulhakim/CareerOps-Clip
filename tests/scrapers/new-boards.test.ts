import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { normaliseFourDayWeek, parseFourDayWeek } from '../../src/scrapers/fourdayweek';
import { fourdayweekSource } from '../../src/scrapers/fourdayweek';
import { arbeitnowSource, parseArbeitnow } from '../../src/scrapers/arbeitnow';
import { hackernewsSource, parseHnComment, resolveLatestThreadId } from '../../src/scrapers/hackernews';
import { jobspressoSource, parseJobspressoFeed } from '../../src/scrapers/jobspresso';
import { nodeskSource, parseNodeskFeed } from '../../src/scrapers/nodesk';
import { parseStartupJobsFeed, startupjobsSource } from '../../src/scrapers/startupjobs';

const dir = path.resolve(__dirname, '../fixtures');
const read = (f: string) => fs.readFileSync(path.join(dir, f), 'utf8');

describe('parseNodeskFeed', () => {
  it('splits "Role at Company" and keeps postedAt', () => {
    const jobs = parseNodeskFeed(read('nodesk.xml'));
    expect(jobs.length).toBeGreaterThan(2);
    const j = jobs[0]!;
    expect(j.source).toBe('nodesk');
    expect(j.title).toBe('Threat Researcher');
    expect(j.company).toBe('SOCRadar');
    expect(j.url).toBe('https://nodesk.co/remote-jobs/socradar-threat-researcher/');
    expect(typeof j.postedAt).toBe('number');
    expect(j.isRemote).toBe(true);
  });

  it('drops items on untrusted hosts', () => {
    const xml = `<rss><channel><item><title>A at B</title><link>https://evil.example/job/1</link></item>
      <item><title>C at D</title><link>https://nodesk.co/remote-jobs/c/</link></item></channel></rss>`;
    const jobs = parseNodeskFeed(xml);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.title).toBe('C');
  });

  it('fetchJobs reads the feed', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(read('nodesk.xml'), { status: 200 })));
    const jobs = await nodeskSource.fetchJobs({ keywords: [], maxPages: 1, maxPostings: 50 });
    expect(jobs.length).toBeGreaterThan(0);
    vi.unstubAllGlobals();
  });
});

describe('parseJobspressoFeed', () => {
  it('maps WordPress job feed items with company, location and description', () => {
    const jobs = parseJobspressoFeed(read('jobspresso.xml'));
    expect(jobs.length).toBeGreaterThan(0);
    const j = jobs[0]!;
    expect(j.source).toBe('jobspresso');
    expect(j.title).toBe('Brand Intern');
    expect(j.company).toBe('thatgamecompany');
    expect(j.location).toBe('Asia-Pacific');
    expect(j.url).toBe('https://jobspresso.co/job/brand-intern-thatgamecompany/');
    expect(j.description).toBeTruthy();
    expect(typeof j.postedAt).toBe('number');
    expect(j.isRemote).toBe(true);
  });

  it('drops off-host links', () => {
    const xml = `<rss><channel><item><title>X</title><link>https://evil.example/x</link></item></channel></rss>`;
    expect(parseJobspressoFeed(xml)).toHaveLength(0);
  });

  it('fetchJobs reads the feed', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(read('jobspresso.xml'), { status: 200 })));
    const jobs = await jobspressoSource.fetchJobs({ keywords: [], maxPages: 1, maxPostings: 50 });
    expect(jobs.length).toBeGreaterThan(0);
    vi.unstubAllGlobals();
  });
});

describe('parseArbeitnow', () => {
  it('maps jobs with description, location and epoch-seconds postedAt', () => {
    const jobs = parseArbeitnow(JSON.parse(read('arbeitnow.json')));
    expect(jobs.length).toBeGreaterThan(0);
    const j = jobs[0]!;
    expect(j.source).toBe('arbeitnow');
    expect(j.title).toBeTruthy();
    expect(j.url).toMatch(/^https:\/\/www\.arbeitnow\.com\//);
    expect(j.description).toBeTruthy();
    expect(j.description).not.toContain('<p>');
    expect(typeof j.postedAt).toBe('number');
  });

  it('drops off-host urls and empty titles', () => {
    const jobs = parseArbeitnow({
      data: [
        { title: 'Good', url: 'https://www.arbeitnow.com/jobs/a', company_name: 'A', location: 'Berlin', remote: true },
        { title: 'Bad', url: 'https://evil.example/jobs/a' },
        { title: '  ', url: 'https://www.arbeitnow.com/jobs/b' },
      ],
    });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.location).toBe('Berlin, Remote');
  });

  it('throws on unexpected payload', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(JSON.stringify({ ok: true }), { status: 200 })));
    await expect(arbeitnowSource.fetchJobs({ keywords: [], maxPages: 1, maxPostings: 5 })).rejects.toThrow(/arbeitnow/i);
    vi.unstubAllGlobals();
  });
});

describe('fourdayweek', () => {
  it('normalises a job: slug url, company, location, remote, postedAt', () => {
    const j = normaliseFourDayWeek({
      slug: 'sdr-sprinto-123',
      title: 'Commercial SDR',
      is_expired: false,
      work_arrangement: 'remote',
      locations: [{ city: 'Delhi', country: 'India', work_arrangement: 'onsite' }],
      posted_at: '2026-12-23T08:40:30Z',
      company: { name: 'Sprinto' },
    });
    expect(j).toMatchObject({
      source: 'fourdayweek',
      title: 'Commercial SDR',
      url: 'https://4dayweek.io/job/sdr-sprinto-123',
      company: 'Sprinto',
      location: 'Delhi, India, Remote',
      postedAt: Date.parse('2026-12-23T08:40:30Z'),
    });
  });

  it('drops expired jobs and unsafe slugs', () => {
    expect(normaliseFourDayWeek({ slug: 'a', title: 'X', is_expired: true })).toBeNull();
    expect(normaliseFourDayWeek({ slug: 'bad/slug', title: 'X' })).toBeNull();
  });

  it('parses the fixture', () => {
    const jobs = parseFourDayWeek(JSON.parse(read('4dayweek.json')));
    expect(jobs.length).toBeGreaterThan(0);
    const j = jobs[0]!;
    expect(j.source).toBe('fourdayweek');
    expect(j.url).toMatch(/^https:\/\/4dayweek\.io\/job\//);
    expect(j.company).toBe('Sprinto');
    expect(typeof j.postedAt).toBe('number');
  });

  it('fetchJobs paginates until has_more=false', async () => {
    const page1 = { data: Array.from({ length: 25 }, (_, i) => ({ slug: `job-${i}-1`, title: `Job ${i}` })), has_more: true };
    const page2 = { data: [{ slug: 'c-3', title: 'Job C' }], has_more: false };
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      return new Response(JSON.stringify(url.includes('page=2') ? page2 : page1), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const jobs = await fourdayweekSource.fetchJobs({ keywords: [], maxPages: 5, maxPostings: 40 });
    expect(jobs).toHaveLength(26);
    expect(jobs[25]!.title).toBe('Job C');
    vi.unstubAllGlobals();
  });
});

describe('parseStartupJobsFeed', () => {
  it('parses fixture with "Role at Company" and location from description', () => {
    const jobs = parseStartupJobsFeed(read('startupjobs.xml'));
    expect(jobs.length).toBeGreaterThan(0);
    const j = jobs[0]!;
    expect(j.source).toBe('startupjobs');
    expect(j.title).toBe('Inside Sales Representative');
    expect(j.company).toBe('Weekday');
    expect(j.url).toBe('https://startup.jobs/inside-sales-representative-weekday-11135359');
    expect(j.location).toBe('India');
    expect(typeof j.postedAt).toBe('number');
    expect(j.description).toBeUndefined();
  });

  it('throws on non-RSS body', () => {
    expect(() => parseStartupJobsFeed('<html>error</html>')).toThrow(/startupjobs/i);
  });

  it('fetchJobs reads the feed', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(read('startupjobs.xml'), { status: 200 })));
    const jobs = await startupjobsSource.fetchJobs({ keywords: [], maxPages: 1, maxPostings: 50 });
    expect(jobs.length).toBeGreaterThan(0);
    vi.unstubAllGlobals();
  });
});

describe('hackernews', () => {
  it('picks the latest who-is-hiring thread', () => {
    const id = resolveLatestThreadId(JSON.parse(read('hnsearch.json')));
    expect(id).toMatch(/^\d+$/);
  });

  it('parses a pipe-delimited comment', () => {
    const comment =
      'Tasig | Founding engineer | REMOTE (US) | <a href="https:&#x2F;&#x2F;tasig.ai">https:&#x2F;&#x2F;tasig.ai</a><p>AI agent launching in small-business financing.';
    const parsed = parseHnComment(comment, 'https://news.ycombinator.com/item?id=1');
    expect(parsed).not.toBeNull();
    expect(parsed!.title).toContain('Tasig');
    expect(parsed!.company).toBe('Tasig');
    expect(parsed!.location).toBe('REMOTE (US)');
    expect(parsed!.url).toBe('https://tasig.ai');
  });

  it('returns null for empty or deleted text', () => {
    expect(parseHnComment('', 'x')).toBeNull();
    expect(parseHnComment('   ', 'x')).toBeNull();
  });

  it('fetchJobs finds thread, reads items, skips deleted', async () => {
    const search = { hits: [{ objectID: '42', title: 'Ask HN: Who is hiring? (December 2026)' }] };
    const item = {
      children: [
        { id: 1, text: 'Acme | Data Analyst | Jakarta | <a href="https:&#x2F;&#x2F;acme.example&#x2F;jobs&#x2F;1">apply</a><p>SQL and Python', created_at: '2026-12-20T10:00:00Z' },
        { id: 2, deleted: true, text: 'gone' },
        { id: 3, text: 'No pipe header <p>See <a href="https:&#x2F;&#x2F;acme.example&#x2F;careers">careers</a>' },
      ],
    };
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('search_by_date')) return new Response(JSON.stringify(search), { status: 200 });
      if (url.includes('/items/42')) return new Response(JSON.stringify(item), { status: 200 });
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const jobs = await hackernewsSource.fetchJobs({ keywords: [], maxPages: 1, maxPostings: 10 });
    expect(jobs).toHaveLength(2);
    expect(jobs[0]!.source).toBe('hackernews');
    expect(jobs[0]!.company).toBe('Acme');
    expect(jobs[0]!.url).toBe('https://acme.example/jobs/1');
    expect(jobs[0]!.postedAt).toBe(Date.parse('2026-12-20T10:00:00Z'));
    expect(jobs[1]!.company).toBe('HN Hiring');
    vi.unstubAllGlobals();
  });

  afterEach(() => vi.unstubAllGlobals());
});
