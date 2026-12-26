// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  buildNextPageUrl,
  isGoogleBlockedPage,
  scrapeGoogleSearchPage,
} from '../../src/scrapers/google_dork_scraper';

const SERP_HTML = `
<div id="search">
  <div id="rso">
    <div class="MjjYud">
      <div class="g">
        <a href="/url?q=https%3A%2F%2Fjob-boards.greenhouse.io%2Facme%2Fjobs%2F123&sa=U&ved=x">
          <h3>Data Analyst at Acme</h3>
        </a>
        <div data-sncf="1">Remote worldwide · SQL and Python · $90k</div>
      </div>
    </div>
    <div class="MjjYud">
      <div class="g">
        <a href="https://jobs.lever.co/beta/abc-123">
          <h3>Backend Engineer</h3>
        </a>
        <div data-sncf="1">Remote (APAC) · Go, Postgres</div>
      </div>
    </div>
    <div class="MjjYud">
      <div class="g">
        <a href="https://www.linkedin.com/jobs/view/999"><h3>Data Analyst — LinkedIn</h3></a>
        <div data-sncf="1">Not an ATS</div>
      </div>
    </div>
    <div class="MjjYud">
      <div class="g">
        <a href="https://www.google.com/aclk?sa=l&adurl=https://example.com"><h3>Sponsored job</h3></a>
      </div>
    </div>
    <div class="MjjYud">
      <div class="g">
        <a href="https://jobs.ashbyhq.com/linear/abc"><h3>Data Analyst</h3></a>
      </div>
    </div>
    <div class="MjjYud">
      <div class="g">
        <a href="https://jobs.ashbyhq.com/linear/abc"><h3>Data Analyst</h3></a>
      </div>
    </div>
  </div>
  <a id="pnnext" href="/search?q=site%3Ajobs.lever.co+data+analyst&start=10&udm=14">Next</a>
</div>`;

describe('scrapeGoogleSearchPage', () => {
  it('extracts only whitelisted ATS results and dedupes by URL', () => {
    const doc = new DOMParser().parseFromString(SERP_HTML, 'text/html');
    const result = scrapeGoogleSearchPage(
      doc,
      'https://www.google.com/search?q=site%3Ajobs.lever.co+data+analyst&udm=14',
    );
    expect(result.jobs).toHaveLength(3);
    const urls = result.jobs.map((j) => j.url);
    expect(urls).toEqual([
      'https://job-boards.greenhouse.io/acme/jobs/123',
      'https://jobs.lever.co/beta/abc-123',
      'https://jobs.ashbyhq.com/linear/abc',
    ]);
    expect(urls).not.toContain('https://www.linkedin.com/jobs/view/999');
  });

  it('maps title, company slug from detectAts, snippet and source', () => {
    const doc = new DOMParser().parseFromString(SERP_HTML, 'text/html');
    const { jobs } = scrapeGoogleSearchPage(doc, 'https://www.google.com/search?q=x');
    const first = jobs[0]!;
    expect(first.source).toBe('google_dork');
    expect(first.title).toBe('Data Analyst at Acme');
    expect(first.company).toBe('acme');
    expect(first.location).toBe('');
    expect(first.description).toBe('Remote worldwide · SQL and Python · $90k');
    expect(first.isRemote).toBe(true);
    expect(first.jobId).toBe(first.url);
    const second = jobs[1]!;
    expect(second.company).toBe('beta');
    expect(second.isRemote).toBe(true);
    const third = jobs[2]!;
    expect(third.description).toBeUndefined();
  });

  it('prefers the a#pnnext href for the next page', () => {
    const doc = new DOMParser().parseFromString(SERP_HTML, 'text/html');
    const res = scrapeGoogleSearchPage(doc, 'https://www.google.com/search?q=x&udm=14');
    expect(res.nextPageUrl).toBe(
      'https://www.google.com/search?q=site%3Ajobs.lever.co+data+analyst&start=10&udm=14',
    );
    expect(res.hasNextLink).toBe(true);
    expect(res.blocked).toBe(false);
  });

  it('builds the next page URL by adding 10 to start when #pnnext is missing', () => {
    const doc = new DOMParser().parseFromString('<div id="rso"></div>', 'text/html');
    const res = scrapeGoogleSearchPage(
      doc,
      'https://www.google.com/search?q=test&udm=14&filter=0&start=20',
    );
    expect(res.nextPageUrl).toBe('https://www.google.com/search?q=test&udm=14&filter=0&start=30');
    expect(res.hasNextLink).toBe(false);
    expect(res.jobs).toEqual([]);
  });

  it('detects CAPTCHA / blocked pages and reports them', () => {
    expect(isGoogleBlockedPage(new DOMParser().parseFromString('<div id="captcha-form"></div>', 'text/html'))).toBe(true);
    expect(
      isGoogleBlockedPage(
        new DOMParser().parseFromString(
          '<body>Our systems have detected unusual traffic from your computer network.</body>',
          'text/html',
        ),
      ),
    ).toBe(true);
    expect(isGoogleBlockedPage(new DOMParser().parseFromString('<div>ok</div>', 'text/html'), 'https://www.google.com/sorry/index?q=x')).toBe(true);
    expect(isGoogleBlockedPage(new DOMParser().parseFromString(SERP_HTML, 'text/html'), 'https://www.google.com/search?q=x')).toBe(false);

    const blocked = scrapeGoogleSearchPage(
      new DOMParser().parseFromString('<body><form id="captcha-form"></form></body>', 'text/html'),
      'https://www.google.com/sorry/index?q=x',
    );
    expect(blocked.blocked).toBe(true);
    expect(blocked.jobs).toEqual([]);
    expect(blocked.hasNextLink).toBe(false);
    expect(blocked.nextPageUrl).toBeNull();
  });

  it('does not false-positive on captcha/sorry strings inside scripts or normal result text', () => {
    const html = `
      <div id="rso">
        <a href="https://jobs.lever.co/acme/1"><h3>CAPTCHA Engineer</h3></a>
        <div data-sncf="1">Solve captcha puzzles</div>
      </div>
      <script>var cfg = { sorry: '/sorry/index', captcha: 'captcha-form' };</script>`;
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(isGoogleBlockedPage(doc, 'https://www.google.com/search?q=captcha+engineer')).toBe(false);
    const res = scrapeGoogleSearchPage(doc, 'https://www.google.com/search?q=captcha+engineer');
    expect(res.blocked).toBe(false);
    expect(res.jobs).toHaveLength(1);
    expect(res.url).toBe('https://www.google.com/search?q=captcha+engineer');
  });

  it('still treats a real "unusual traffic" body text as blocked', () => {
    const doc = new DOMParser().parseFromString(
      '<body><div>Our systems have detected unusual traffic from your computer network.</div></body>',
      'text/html',
    );
    expect(isGoogleBlockedPage(doc, 'https://www.google.com/search?q=x')).toBe(true);
  });

  it('treats any #pnnext anchor as a next link even without href', () => {
    const doc = new DOMParser().parseFromString('<div id="rso"></div><a id="pnnext">Next</a>', 'text/html');
    const res = scrapeGoogleSearchPage(doc, 'https://www.google.com/search?q=x&start=0');
    expect(res.hasNextLink).toBe(true);
    expect(res.nextPageUrl).toBe('https://www.google.com/search?q=x&start=10');
  });

  it('falls back to #search and then document when #rso is absent', () => {
    const html = `<div id="search"><a href="https://jobs.lever.co/only/1"><h3>Only Role</h3></a></div>`;
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const res = scrapeGoogleSearchPage(doc, 'https://www.google.com/search?q=x');
    expect(res.jobs.map((j) => j.url)).toEqual(['https://jobs.lever.co/only/1']);
  });

  it('buildNextPageUrl preserves params and handles a missing start', () => {
    expect(buildNextPageUrl('https://www.google.com/search?q=a&udm=14')).toBe(
      'https://www.google.com/search?q=a&udm=14&start=10',
    );
    expect(buildNextPageUrl('https://www.google.com/search?q=a&start=0')).toBe(
      'https://www.google.com/search?q=a&start=10',
    );
  });
});
