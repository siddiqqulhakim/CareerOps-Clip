import { afterEach, describe, expect, it, vi } from 'vitest';
import { HttpError, fetchJson, fetchText, htmlToText, sleep } from '../../src/scrapers/http';

describe('htmlToText', () => {
  it('strips tags, scripts and decodes entities', () => {
    const out = htmlToText('<p>Hello &amp; <b>world</b></p><script>x()</script><p>Next &lt;3</p>');
    expect(out).toContain('Hello & world');
    expect(out).toContain('Next <3');
    expect(out).not.toContain('x()');
  });

  it('keeps line breaks between blocks and collapses whitespace', () => {
    const out = htmlToText('<div>A\n\n  B</div><br><div>C</div>');
    expect(out).toMatch(/A\s+B/);
    expect(out).toContain('C');
  });

  it('handles empty input', () => {
    expect(htmlToText('')).toBe('');
  });
});

describe('fetch helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns parsed JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: 1 }), { status: 200 })));
    await expect(fetchJson('https://example.com/api')).resolves.toEqual({ ok: 1 });
  });

  it('retries once on 500 then succeeds', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('boom', { status: 500 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: 2 }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(fetchJson('https://example.com/api')).resolves.toEqual({ ok: 2 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('throws HttpError with status on 403', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('nope', { status: 403 })));
    await expect(fetchText('https://example.com/api')).rejects.toBeInstanceOf(HttpError);
    await expect(fetchText('https://example.com/api')).rejects.toMatchObject({ status: 403 });
  });

  it('respects AbortSignal', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((_url: string, init: RequestInit) => {
        return new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
          });
        });
      }),
    );
    const controller = new AbortController();
    const p = fetchJson('https://example.com/api', { signal: controller.signal });
    controller.abort();
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('sleep resolves and rejects on abort', async () => {
    await expect(sleep(1)).resolves.toBeUndefined();
    const controller = new AbortController();
    controller.abort();
    await expect(sleep(1000, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('timeout handling', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('throws a TimeoutError (not AbortError) when the request times out', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((_url: string, init: RequestInit) => {
        return new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
          });
        });
      }),
    );
    const { TimeoutError } = await import('../../src/scrapers/http');
    await expect(fetchJson('https://example.com/api', { timeoutMs: 10 })).rejects.toBeInstanceOf(TimeoutError);
    await expect(fetchJson('https://example.com/api', { timeoutMs: 10 })).rejects.toMatchObject({ name: 'TimeoutError' });
  });

  it('decodes invalid numeric entities without throwing', () => {
    expect(() => htmlToText('bad &#x110000; entity')).not.toThrow();
    expect(htmlToText('bad &#x110000; entity')).toContain('bad');
  });
});

describe('htmlToText double-escaped content', () => {
  it('strips tags after decoding entities', () => {
    const out = htmlToText('&lt;h2&gt;Title&lt;/h2&gt;&lt;p&gt;Body &amp;amp; more&lt;/p&gt;');
    expect(out).not.toContain('<h2>');
    expect(out).toContain('Title');
    expect(out).toContain('Body');
  });
});
