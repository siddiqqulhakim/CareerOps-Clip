import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchJdFromUrl } from '../src/core/triage-fetch';

describe('fetchJdFromUrl', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('fetches HTML and returns plain text without scripts', async () => {
    const html =
      '<html><body><h1>Data Analyst</h1><script>alert(1)</script><p>We need SQL and Python. ' +
      'This is a long job description so we can assert on text.</p></body></html>';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(html, { status: 200 })));
    const text = await fetchJdFromUrl('https://example.com/job');
    expect(text).toContain('Data Analyst');
    expect(text).toContain('We need SQL and Python');
    expect(text).not.toContain('alert(1)');
  });

  it('rejects on non-2xx', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('nope', { status: 403 })));
    await expect(fetchJdFromUrl('https://example.com/job')).rejects.toThrow();
  });
});

describe('fetchJdFromUrl redirect safety', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('does not follow redirects (prevents SSRF to localhost)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('ok', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await fetchJdFromUrl('https://example.com/job');
    expect(fetchMock.mock.calls[0]![1].redirect).toBe('error');
  });
});
