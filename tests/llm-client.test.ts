import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LlmHttpError,
  buildRequest,
  parseResponse,
  testConnection,
  type LlmSettings,
} from '../src/core/llm-client';

const openai: LlmSettings = {
  provider: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
  apiKey: 'sk-test',
};

const anthropic: LlmSettings = {
  provider: 'anthropic',
  baseUrl: 'https://api.anthropic.com',
  model: 'claude-sonnet-5-5',
  apiKey: 'sk-ant-test',
};

const gemini: LlmSettings = {
  provider: 'gemini',
  baseUrl: 'https://generativelanguage.googleapis.com',
  model: 'gemini-2.5-flash',
  apiKey: 'AIza-test',
};

describe('buildRequest', () => {
  it('builds an OpenAI-compatible chat completion request', () => {
    const req = buildRequest(openai, { system: 'SYS', user: 'USR' });

    expect(req.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(req.headers.Authorization).toBe('Bearer sk-test');
    const body = JSON.parse(req.body);
    expect(body.model).toBe('gpt-4o-mini');
    expect(body.messages).toEqual([
      { role: 'system', content: 'SYS' },
      { role: 'user', content: 'USR' },
    ]);
  });

  it('strips a trailing slash from the OpenAI-compatible base URL', () => {
    const req = buildRequest({ ...openai, baseUrl: 'http://localhost:11434/v1/' }, { system: 'S', user: 'U' });
    expect(req.url).toBe('http://localhost:11434/v1/chat/completions');
  });

  it('builds an Anthropic messages request', () => {
    const req = buildRequest(anthropic, { system: 'SYS', user: 'USR' });

    expect(req.url).toBe('https://api.anthropic.com/v1/messages');
    expect(req.headers['x-api-key']).toBe('sk-ant-test');
    expect(req.headers['anthropic-version']).toBe('2023-06-01');
    expect(req.headers['anthropic-dangerous-direct-browser-access']).toBe('true');
    const body = JSON.parse(req.body);
    expect(body.system).toBe('SYS');
    expect(body.messages).toEqual([{ role: 'user', content: 'USR' }]);
    expect(body.max_tokens).toBe(8192);
    expect(body.thinking).toEqual({ type: 'disabled' });
  });

  it('builds a Gemini generateContent request', () => {
    const req = buildRequest(gemini, { system: 'SYS', user: 'USR' });

    expect(req.url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=AIza-test',
    );
    const body = JSON.parse(req.body);
    expect(body.systemInstruction).toEqual({ parts: [{ text: 'SYS' }] });
    expect(body.contents).toEqual([{ role: 'user', parts: [{ text: 'USR' }] }]);
  });
});

describe('parseResponse', () => {
  it('parses an OpenAI-compatible response', () => {
    const data = { choices: [{ message: { content: 'hello' } }] };
    expect(parseResponse('openai', data)).toBe('hello');
  });

  it('parses an Anthropic response by joining text blocks', () => {
    const data = { content: [{ type: 'text', text: 'hel' }, { type: 'text', text: 'lo' }] };
    expect(parseResponse('anthropic', data)).toBe('hello');
  });

  it('parses a Gemini response', () => {
    const data = { candidates: [{ content: { parts: [{ text: 'hel' }, { text: 'lo' }] } }] };
    expect(parseResponse('gemini', data)).toBe('hello');
  });

  it('throws a friendly error for an unexpected response shape', () => {
    expect(() => parseResponse('openai', {})).toThrow(/respons/i);
  });

  it('throws a friendly error when an Anthropic response has only thinking blocks (truncated by max_tokens)', () => {
    const data = {
      stop_reason: 'max_tokens',
      content: [{ type: 'thinking', thinking: 'long reasoning without a final answer' }],
    };
    expect(() => parseResponse('anthropic', data)).toThrow(/max_tokens|token|respons/i);
  });
});

describe('callLlm Anthropic thinking fallback', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('retries once with thinking disabled when the first reply contains only thinking', async () => {
    const first = new Response(
      JSON.stringify({
        stop_reason: 'max_tokens',
        content: [{ type: 'thinking', thinking: 'reasoning only' }],
      }),
      { status: 200 },
    );
    const second = new Response(
      JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'hello' }] }),
      { status: 200 },
    );
    const fetchMock = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    vi.stubGlobal('fetch', fetchMock);

    const { callLlm } = await import('../src/core/llm-client');
    await expect(callLlm(anthropic, { system: 'S', user: 'U' })).resolves.toBe('hello');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const body2 = JSON.parse(fetchMock.mock.calls[1]![1]!.body as string);
    expect(body2.thinking).toEqual({ type: 'disabled' });
  });

  it('throws a token-specific error if the retry also returns only thinking', async () => {
    const onlyThinking = () =>
      new Response(
        JSON.stringify({
          stop_reason: 'max_tokens',
          content: [{ type: 'thinking', thinking: 'reasoning only' }],
        }),
        { status: 200 },
      );
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(onlyThinking()).mockResolvedValueOnce(onlyThinking()));

    const { callLlm } = await import('../src/core/llm-client');
    await expect(callLlm(anthropic, { system: 'S', user: 'U' })).rejects.toThrow(/token|max_tokens/i);
  });
});

describe('fetch integration', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('surfaces a 401 as an Indonesian auth error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Unauthorized', { status: 401 })));

    const { callLlm } = await import('../src/core/llm-client');
    await expect(callLlm(openai, { system: 'S', user: 'U' })).rejects.toThrow(LlmHttpError);
    await expect(callLlm(openai, { system: 'S', user: 'U' })).rejects.toThrow(/API key/i);
  });

  it('surfaces a 429 as a rate limit error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Too Many Requests', { status: 429 })));

    const { callLlm } = await import('../src/core/llm-client');
    await expect(callLlm(openai, { system: 'S', user: 'U' })).rejects.toThrow(/rate limit|batas/i);
  });

  it('returns parsed text on a successful call', async () => {
    const payload = { choices: [{ message: { content: 'OK' } }] };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(payload), { status: 200 })));

    const { callLlm } = await import('../src/core/llm-client');
    await expect(callLlm(openai, { system: 'S', user: 'U' })).resolves.toBe('OK');
  });

  it('testConnection returns ok on success', async () => {
    const payload = { choices: [{ message: { content: 'OK' } }] };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(payload), { status: 200 })));

    await expect(testConnection(openai)).resolves.toEqual({ ok: true });
  });

  it('mentions missing host permission / CORS when fetch rejects with a network error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    const { callLlm } = await import('../src/core/llm-client');
    await expect(callLlm(openai, { system: 'S', user: 'U' })).rejects.toThrow(/izin|CORS/i);
  });

  it('testConnection reports the failure reason without throwing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('nope', { status: 401 })));

    const result = await testConnection(openai);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/API key/i);
    }
  });
});
