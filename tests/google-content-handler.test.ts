// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { handleGoogleContentMessage } from '../src/core/google-content-handler';

function docFrom(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

const URL = 'https://www.google.com/search?q=test&udm=14';

describe('handleGoogleContentMessage', () => {
  it('scrapes the page for CAREEROPS_SCRAPE_GOOGLE', () => {
    const doc = docFrom('<div id="rso"><a href="https://jobs.lever.co/acme/1"><h3>Data Analyst</h3></a></div>');
    const res = handleGoogleContentMessage({ type: 'CAREEROPS_SCRAPE_GOOGLE' }, doc, URL);
    expect(res?.ok).toBe(true);
    if (!res || !res.ok || !('result' in res)) throw new Error('expected scrape result');
    expect(res.result.jobs).toHaveLength(1);
    expect(res.result.url).toBe(URL);
  });

  it('returns the current URL for CAREEROPS_GET_GOOGLE_URL', () => {
    const res = handleGoogleContentMessage({ type: 'CAREEROPS_GET_GOOGLE_URL' }, docFrom('<div></div>'), URL);
    expect(res).toEqual({ ok: true, url: URL });
  });

  it('clicks #pnnext for CAREEROPS_CLICK_GOOGLE_NEXT and reports whether it exists', () => {
    const html = '<div id="rso"></div><a id="pnnext" href="/search?q=test&start=10">Next</a>';
    const doc = docFrom(html);
    const link = doc.querySelector<HTMLAnchorElement>('a#pnnext')!;
    const click = vi.fn();
    link.click = click;

    const res = handleGoogleContentMessage({ type: 'CAREEROPS_CLICK_GOOGLE_NEXT' }, doc, URL);
    expect(res).toEqual({ ok: true, clicked: true });
    expect(click).toHaveBeenCalledTimes(1);

    const noNext = handleGoogleContentMessage({ type: 'CAREEROPS_CLICK_GOOGLE_NEXT' }, docFrom('<div id="rso"></div>'), URL);
    expect(noNext).toEqual({ ok: true, clicked: false });
  });

  it('returns null for unrelated messages', () => {
    expect(handleGoogleContentMessage({ type: 'OTHER' }, docFrom('<div></div>'), URL)).toBeNull();
    expect(handleGoogleContentMessage(null, docFrom('<div></div>'), URL)).toBeNull();
  });
});
