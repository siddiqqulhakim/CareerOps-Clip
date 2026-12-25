import { fetchText, htmlToText } from '../scrapers/http';

export async function fetchJdFromUrl(url: string, signal?: AbortSignal): Promise<string> {
  const html = await fetchText(url, { timeoutMs: 15000, redirect: 'error', signal });
  return htmlToText(html);
}
