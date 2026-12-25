export interface CvSeed {
  title: string;
  roles: string[];
  location: string;
}

export type CvParseResult =
  | { kind: 'cv'; markdown: string; seed?: CvSeed }
  | { kind: 'error'; reason: string };

const START_MARKER = '<<cv:start>>';
const END_MARKER = '<<cv:end>>';
const ERROR_MARKER = '<<cv:error>>';
const SEED_MARKER = '<<cv:seed>>';

function extractSeed(reply: string): CvSeed | undefined {
  const start = reply.indexOf(SEED_MARKER);
  if (start === -1) return undefined;
  const rest = reply.slice(start + SEED_MARKER.length);
  const end = rest.indexOf('}');
  if (end === -1) return undefined;
  try {
    const parsed = JSON.parse(rest.slice(0, end + 1));
    if (typeof parsed !== 'object' || parsed === null) return undefined;
    return {
      title: typeof parsed.title === 'string' ? parsed.title : '',
      roles: Array.isArray(parsed.roles) ? parsed.roles.map(String) : [],
      location: typeof parsed.location === 'string' ? parsed.location : '',
    };
  } catch {
    return undefined;
  }
}

export function parseCvOutput(reply: string): CvParseResult {
  if (reply.includes(ERROR_MARKER)) {
    const rest = reply.slice(reply.indexOf(ERROR_MARKER) + ERROR_MARKER.length);
    const match = rest.match(/\{[\s\S]*?\}/);
    let reason = 'unreadable';
    if (match) {
      try {
        const parsed = JSON.parse(match[0]);
        if (typeof parsed.reason === 'string' && parsed.reason) reason = parsed.reason;
      } catch {
        // keep default reason
      }
    }
    return { kind: 'error', reason };
  }

  const start = reply.indexOf(START_MARKER);
  const end = reply.indexOf(END_MARKER);
  if (start !== -1 && end !== -1 && end > start) {
    const markdown = reply.slice(start + START_MARKER.length, end).trim();
    if (markdown) {
      return { kind: 'cv', markdown, seed: extractSeed(reply) };
    }
  }

  const fallback = reply.trim();
  if (!fallback) return { kind: 'error', reason: 'empty' };
  return { kind: 'cv', markdown: fallback };
}

export const MIN_USABLE_TEXT_LENGTH = 50;

export function hasUsableText(text: string): boolean {
  return text.trim().length >= MIN_USABLE_TEXT_LENGTH;
}
