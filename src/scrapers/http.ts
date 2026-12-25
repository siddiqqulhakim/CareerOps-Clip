export const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export class HttpError extends Error {
  status: number;
  url: string;
  constructor(status: number, url: string, message?: string) {
    super(message ?? `HTTP ${status} for ${url}`);
    this.name = 'HttpError';
    this.status = status;
    this.url = url;
  }
}

export class TimeoutError extends Error {
  url: string;
  constructor(url: string) {
    super(`Permintaan habis waktu (timeout): ${url}`);
    this.name = 'TimeoutError';
    this.url = url;
  }
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  ldquo: '“',
  rdquo: '”',
  bull: '•',
};

function decodeEntities(text: string): string {
  const safeFromCodePoint = (n: number): string =>
    Number.isFinite(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, code: string) => {
    if (code.startsWith('#x') || code.startsWith('#X')) {
      const n = parseInt(code.slice(2), 16);
      return safeFromCodePoint(n) || m;
    }
    if (code.startsWith('#')) {
      const n = parseInt(code.slice(1), 10);
      return safeFromCodePoint(n) || m;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? m;
  });
}

export function htmlToText(html: string): string {
  if (!html) return '';
  // Decode entities first so HTML-escaped markup (e.g. Greenhouse `&lt;h2&gt;`) is
  // stripped like normal tags; decode again after stripping for double-encoded text.
  let s = decodeEntities(html);
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  s = s.replace(/<\/?(p|div|br|li|ul|ol|h[1-6]|tr|section|article|header|footer)\b[^>]*>/gi, '\n');
  s = s.replace(/<li\b[^>]*>/gi, '\n- ');
  s = s.replace(/<[^<>]+>/g, ' ');
  s = decodeEntities(s);
  s = s.replace(/\r\n/g, '\n');
  s = s.replace(/[ \t\f\v]+/g, ' ');
  s = s.replace(/ *\n */g, '\n');
  s = s.replace(/\n{3,}/g, '\n\n');
  return s.trim();
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const err = new Error('aborted');
      err.name = 'AbortError';
      reject(err);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      const err = new Error('aborted');
      err.name = 'AbortError';
      reject(err);
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface FetchOptions extends RequestInit {
  timeoutMs?: number;
}

function isAbort(err: unknown): boolean {
  return (err as any)?.name === 'AbortError';
}

async function request(url: string, init: FetchOptions = {}, asJson: boolean): Promise<any> {
  const { timeoutMs = 15000, ...restInit } = init;
  const outerSignal = restInit.signal ?? undefined;
  const rest = { ...restInit, signal: outerSignal };
  const headers: Record<string, string> = {
    'user-agent': UA,
    ...(rest.headers as Record<string, string> | undefined),
  };
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    let timedOut = false;
    const onOuterAbort = () => controller.abort();
    if (rest.signal) {
      if (rest.signal.aborted) {
        const err = new Error('aborted');
        err.name = 'AbortError';
        throw err;
      }
      rest.signal.addEventListener('abort', onOuterAbort, { once: true });
    }
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    try {
      const res = await fetch(url, { ...rest, headers, signal: controller.signal });
      if (!res.ok) {
        if ((res.status === 429 || res.status >= 500) && attempt === 0) {
          await sleep(400, rest.signal);
          continue;
        }
        throw new HttpError(res.status, url);
      }
      if (asJson) return await res.json();
      return await res.text();
    } catch (err) {
      if (isAbort(err) && rest.signal?.aborted) throw err;
      if (err instanceof HttpError) throw err;
      if (timedOut) {
        lastError = new TimeoutError(url);
        continue;
      }
      lastError = err;
      if (attempt === 0) {
        try {
          await sleep(400, rest.signal);
          continue;
        } catch (e) {
          throw e;
        }
      }
    } finally {
      clearTimeout(timer);
      rest.signal?.removeEventListener('abort', onOuterAbort);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

export async function fetchJson<T = unknown>(url: string, init?: FetchOptions): Promise<T> {
  const { signal, ...rest } = init ?? {};
  return (await request(url, { ...rest, signal: signal ?? undefined }, true)) as T;
}

export async function fetchText(url: string, init?: FetchOptions): Promise<string> {
  const { signal, ...rest } = init ?? {};
  return (await request(url, { ...rest, signal: signal ?? undefined }, false)) as string;
}
