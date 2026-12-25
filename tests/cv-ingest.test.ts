import { afterEach, describe, expect, it, vi } from 'vitest';
import { convertCvText } from '../src/core/cv-ingest';
import type { LlmSettings } from '../src/core/llm-client';

const settings: LlmSettings = {
  provider: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
  apiKey: 'sk-test',
};

const longCv =
  'Alex Chen\nSoftware Engineer\nExperience: 6 years building ML systems and web apps in Jakarta.';

describe('convertCvText', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('rejects text too short to be a CV without calling the provider', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const result = await convertCvText('Page 1', settings);

    expect(result.kind).toBe('error');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns parsed cv markdown from the provider reply', async () => {
    const payload = {
      choices: [
        {
          message: {
            content: '<<cv:start>>\n# CV -- Alex Chen\n<<cv:end>>\n<<cv:seed>>{"title":"Engineer","roles":["Engineer"],"location":"Jakarta"}',
          },
        },
      ],
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(payload), { status: 200 })));

    const result = await convertCvText(longCv, settings);

    expect(result.kind).toBe('cv');
    if (result.kind === 'cv') {
      expect(result.markdown).toBe('# CV -- Alex Chen');
      expect(result.seed?.location).toBe('Jakarta');
    }
  });

  it('returns an error result when the provider reports an unreadable CV', async () => {
    const payload = { choices: [{ message: { content: '<<cv:error>>{"reason":"unreadable"}' } }] };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(payload), { status: 200 })));

    const result = await convertCvText(longCv, settings);

    expect(result).toEqual({ kind: 'error', reason: 'unreadable' });
  });
});
