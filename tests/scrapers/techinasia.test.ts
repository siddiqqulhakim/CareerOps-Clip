import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  findAppAssetPath,
  normalizeTechInAsiaJob,
  parseAlgoliaCredentials,
  techinasiaSource,
} from '../../src/scrapers/techinasia';
import algoliaFixture from '../fixtures/techinasia-algolia.json';

const fixturesDir = path.resolve(__dirname, '../fixtures');
const searchHtml = fs.readFileSync(path.join(fixturesDir, 'techinasia-search.html'), 'utf8');
const appJs = fs.readFileSync(path.join(fixturesDir, 'techinasia-app.js'), 'utf8');
const hit = (algoliaFixture as any).results[0].hits[0];

describe('Tech in Asia helpers', () => {
  it('finds the app bundle path in search HTML', () => {
    expect(findAppAssetPath(searchHtml)).toMatch(/^https:\/\/static\.techinasia\.com\/assets\/v5\/app\.[0-9a-f]{8}\.js$/);
  });

  it('parses Algolia credentials from the app bundle', () => {
    const creds = parseAlgoliaCredentials(appJs);
    expect(creds.appId).toMatch(/^[A-Za-z0-9]{6,16}$/);
    expect(creds.apiKey).toMatch(/^[A-Za-z0-9]{16,64}$/);
  });

  it('normalizes an Algolia hit', () => {
    const job = normalizeTechInAsiaJob(hit);
    expect(job).not.toBeNull();
    expect(job!.source).toBe('techinasia');
    expect(job!.title).toBe(hit.title);
    expect(job!.url).toMatch(/^https:\/\//);
    expect(job!.company).toBeTruthy();
    expect(job!.description).toBeTruthy();
    expect(typeof job!.postedAt).toBe('number');
  });

  it('calculates postedAt as UTC from naive timestamp', () => {
    const job = normalizeTechInAsiaJob({ ...hit, published_at: '2026-12-24 11:12:46' });
    expect(job!.postedAt).toBe(Date.parse('2026-12-24T11:12:46Z'));
  });

  it('drops hits without title', () => {
    expect(normalizeTechInAsiaJob({ ...hit, title: '' })).toBeNull();
  });
});

describe('techinasiaSource', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('discovers credentials and fetches the first Algolia page', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes('/jobs/search')) return new Response(searchHtml, { status: 200 });
      if (url.includes('static.techinasia.com')) return new Response(appJs, { status: 200 });
      if (url.includes('algolia.net')) {
        const body = JSON.stringify({ results: [{ hits: [hit], nbPages: 1 }] });
        return new Response(body, { status: 200 });
      }
      return new Response('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const jobs = await techinasiaSource.fetchJobs({ keywords: [], maxPages: 1, maxPostings: 10 });

    expect(jobs.length).toBeGreaterThanOrEqual(1);
    expect(jobs[0]!.source).toBe('techinasia');
    const algoliaCall = fetchMock.mock.calls.find((c) => String(c[0]).includes('algolia.net'))!;
    const reqBody = JSON.parse(String(algoliaCall[1].body));
    expect(reqBody.requests[0].params).toContain('hitsPerPage=1000');
  });
});
