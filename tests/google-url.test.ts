import { describe, expect, it } from 'vitest';
import { isGoogleSearchUrl } from '../src/core/google-url';

describe('isGoogleSearchUrl', () => {
  it('accepts Google web search result pages', () => {
    expect(isGoogleSearchUrl('https://www.google.com/search?q=site%3Ajobs.lever.co+data+analyst')).toBe(true);
    expect(isGoogleSearchUrl('https://www.google.com/search?q=test&udm=14&filter=0&start=10')).toBe(true);
    expect(isGoogleSearchUrl('https://google.com/search?q=test')).toBe(true);
    expect(isGoogleSearchUrl('http://www.google.com/search?q=test')).toBe(true);
  });

  it('rejects non-search Google pages and other hosts', () => {
    expect(isGoogleSearchUrl('https://www.google.com/')).toBe(false);
    expect(isGoogleSearchUrl('https://www.google.com/maps/search?q=x')).toBe(false);
    expect(isGoogleSearchUrl('https://mail.google.com/search?q=x')).toBe(false);
    expect(isGoogleSearchUrl('https://www.google.com.evil.com/search?q=x')).toBe(false);
    expect(isGoogleSearchUrl('https://www.google.co.id/search?q=x')).toBe(false);
    expect(isGoogleSearchUrl('https://www.linkedin.com/jobs/search?q=x')).toBe(false);
  });

  it('rejects non-http(s) schemes and empty input', () => {
    expect(isGoogleSearchUrl('chrome://extensions')).toBe(false);
    expect(isGoogleSearchUrl('chrome-extension://abc/app.html')).toBe(false);
    expect(isGoogleSearchUrl('about:blank')).toBe(false);
    expect(isGoogleSearchUrl(undefined)).toBe(false);
    expect(isGoogleSearchUrl(null)).toBe(false);
    expect(isGoogleSearchUrl('')).toBe(false);
    expect(isGoogleSearchUrl('bukan url')).toBe(false);
  });
});
