import { describe, expect, it } from 'vitest';
import { isJobStreetUrl } from '../src/core/jobstreet-url';

describe('isJobStreetUrl', () => {
  it('accepts JobStreet hosts, including subdomains', () => {
    expect(isJobStreetUrl('https://id.jobstreet.com/id/data-engineer-jobs')).toBe(true);
    expect(isJobStreetUrl('https://jobstreet.com/id/job/96581331')).toBe(true);
    expect(isJobStreetUrl('https://www.jobstreet.com/id/data-analyst-jobs')).toBe(true);
    expect(isJobStreetUrl('http://id.jobstreet.com/id/jobs')).toBe(true);
  });

  it('rejects non-JobStreet URLs', () => {
    expect(isJobStreetUrl('https://linkedin.com/jobs/view/123')).toBe(false);
    expect(isJobStreetUrl('https://www.linkedin.com/jobs/')).toBe(false);
    expect(isJobStreetUrl('https://kalibrr.com/c/acme/jobs/1')).toBe(false);
    expect(isJobStreetUrl('https://notjobstreet.com/id/jobs')).toBe(false);
    // look-alike host must not match: the dot before the label is required
    expect(isJobStreetUrl('https://myjobstreet.com/id/jobs')).toBe(false);
  });

  it('rejects non-http(s) schemes and empty input', () => {
    expect(isJobStreetUrl('chrome://extensions')).toBe(false);
    expect(isJobStreetUrl('chrome-extension://abc/app.html')).toBe(false);
    expect(isJobStreetUrl('about:blank')).toBe(false);
    expect(isJobStreetUrl(undefined)).toBe(false);
    expect(isJobStreetUrl(null)).toBe(false);
    expect(isJobStreetUrl('')).toBe(false);
    expect(isJobStreetUrl('bukan url')).toBe(false);
  });
});
