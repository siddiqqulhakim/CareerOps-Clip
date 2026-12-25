export type ProviderId = 'openai' | 'anthropic' | 'gemini';

export interface LlmSettings {
  provider: ProviderId;
  baseUrl: string;
  model: string;
  apiKey: string;
}

export interface LlmPrompt {
  system: string;
  user: string;
}

export interface LlmRequest {
  url: string;
  headers: Record<string, string>;
  body: string;
}

export class LlmHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'LlmHttpError';
    this.status = status;
  }
}

function describeHttpError(status: number): string {
  if (status === 401 || status === 403) {
    return 'API key tidak valid atau tidak memiliki akses (HTTP ' + status + '). Periksa API key di Pengaturan.';
  }
  if (status === 429) {
    return 'Batas permintaan / rate limit tercapai (HTTP 429). Coba lagi beberapa saat.';
  }
  if (status >= 500) {
    return 'Server provider sedang bermasalah (HTTP ' + status + '). Coba lagi nanti.';
  }
  return 'Permintaan ke provider gagal (HTTP ' + status + ').';
}

export function buildRequest(settings: LlmSettings, prompt: LlmPrompt): LlmRequest {
  const base = settings.baseUrl.replace(/\/+$/, '');
  const { system, user } = prompt;

  if (settings.provider === 'anthropic') {
    const url = base.endsWith('/v1') ? base + '/messages' : base + '/v1/messages';
    return {
      url,
      headers: {
        'content-type': 'application/json',
        'x-api-key': settings.apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: settings.model,
        max_tokens: 8192,
        thinking: { type: 'disabled' },
        system,
        messages: [{ role: 'user', content: user }],
      }),
    };
  }

  if (settings.provider === 'gemini') {
    const url =
      base + '/v1beta/models/' + encodeURIComponent(settings.model) + ':generateContent?key=' + encodeURIComponent(settings.apiKey);
    return {
      url,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 8192 },
      }),
    };
  }

  return {
    url: base + '/chat/completions',
    headers: {
      'content-type': 'application/json',
      Authorization: 'Bearer ' + settings.apiKey,
    },
    body: JSON.stringify({
      model: settings.model,
      temperature: 0.2,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
  };
}

function hasOnlyThinkingBlocks(provider: ProviderId, data: unknown): boolean {
  if (provider !== 'anthropic') return false;
  const blocks = (data as any)?.content;
  if (!Array.isArray(blocks) || blocks.length === 0) return false;
  const hasText = blocks.some((b: any) => b?.type === 'text' && typeof b.text === 'string' && b.text.length > 0);
  const hasThinking = blocks.some((b: any) => b?.type === 'thinking');
  return hasThinking && !hasText;
}

export function parseResponse(provider: ProviderId, data: unknown): string {
  const d = data as any;

  if (provider === 'anthropic') {
    const blocks = d?.content;
    if (!Array.isArray(blocks)) {
      throw new Error('Format respons provider tidak dikenali.');
    }
    if (hasOnlyThinkingBlocks(provider, data)) {
      throw new Error(
        'Model menghabiskan batas token untuk proses berpikir (thinking) tanpa menghasilkan jawaban. Naikkan max_tokens atau gunakan model non-reasoning.',
      );
    }
    return blocks.map((b: any) => (typeof b?.text === 'string' ? b.text : '')).join('');
  }

  if (provider === 'gemini') {
    const parts = d?.candidates?.[0]?.content?.parts;
    if (!Array.isArray(parts)) {
      throw new Error('Format respons provider tidak dikenali.');
    }
    return parts.map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('');
  }

  const content = d?.choices?.[0]?.message?.content;
  if (typeof content !== 'string') {
    throw new Error('Format respons provider tidak dikenali.');
  }
  return content;
}

export async function callLlm(
  settings: LlmSettings,
  prompt: LlmPrompt,
  signal?: AbortSignal,
): Promise<string> {
  const req = buildRequest(settings, prompt);

  async function send(body: string): Promise<unknown> {
    let res: Response;
    try {
      res = await fetch(req.url, {
        method: 'POST',
        headers: req.headers,
        body,
        signal,
      });
    } catch (err) {
      if ((err as any)?.name === 'AbortError') throw err;
      throw new Error(
        'Tidak dapat terhubung ke provider LLM. Periksa koneksi internet dan Base URL. Jika Base URL adalah host kustom, buka Pengaturan, klik Simpan atau Tes Koneksi untuk memberi izin host (CORS/izin ekstensi), lalu coba lagi.',
      );
    }

    if (!res.ok) {
      throw new LlmHttpError(res.status, describeHttpError(res.status));
    }

    try {
      return await res.json();
    } catch {
      throw new Error('Respons provider bukan JSON yang valid.');
    }
  }

  const data = await send(req.body);
  try {
    return parseResponse(settings.provider, data);
  } catch (err) {
    // Reasoning models behind gateways ignore "thinking: disabled" and can burn the
    // whole token budget on thinking blocks, leaving no text. Retry once explicitly
    // asking the gateway to disable thinking (some gateways honour it only on retry).
    if (settings.provider !== 'anthropic' || !hasOnlyThinkingBlocks(settings.provider, data)) {
      throw err;
    }
    const retryBody = JSON.stringify({ ...JSON.parse(req.body), thinking: { type: 'disabled' } });
    const retryData = await send(retryBody);
    return parseResponse(settings.provider, retryData);
  }
}

export async function testConnection(
  settings: LlmSettings,
  signal?: AbortSignal,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await callLlm(settings, { system: 'You are a connection test.', user: 'Reply with OK' }, signal);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
