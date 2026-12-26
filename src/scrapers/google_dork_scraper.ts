/**
 * Scraper halaman hasil Google Search (SERP) untuk lowongan ATS.
 *
 * Sengaja TIDAK bergantung pada nama class CSS Google yang diacak. Strategi:
 * - container `#rso` (fallback `#search`, fallback `document`)
 * - semua `<a href>` yang membungkus `<h3>` = hasil organik
 * - URL di-unwrap (`/url?q=...`) lalu DI-FILTER whitelist host ATS
 * - `company` = slug dari `detectAts(url)`
 * - snippet = teks container terdekat (`div[data-sncf]` / parent blok tanpa `h3`)
 */
import {
  buildGoogleSearchUrl,
  extractAtsResultUrl,
  isAtsJobUrl,
} from '../core/google-dork';
import type { SourceId } from '../core/preferences';
import { detectAts } from './ats';

export interface GoogleDorkJob {
  source: SourceId;
  jobId: string;
  url: string;
  title: string;
  company: string;
  location: string;
  description?: string;
  isRemote?: boolean;
}

export interface GoogleDorkScrapeResult {
  jobs: GoogleDorkJob[];
  nextPageUrl: string | null;
  /** URL halaman yang di-scrape (dari `location.href` di content script). */
  url: string;
  /** True bila `a#pnnext` ada di halaman ini (masih ada halaman berikutnya). */
  hasNextLink: boolean;
  /** True bila halaman adalah CAPTCHA / "unusual traffic" (bukan hasil). */
  blocked: boolean;
}

const REMOTE_RE = /remote|worldwide|anywhere|\bwfh\b/i;
/** Teks khas halaman blokir Google. Sengaja TIDAK memakai kata "captcha" polos
 * dan TIDAK membaca `<script>`, supaya hasil normal yang kebetulan memuat kata
 * itu (judul lowongan, JS inline Google) tidak dianggap diblokir. */
const BLOCKED_TEXT_RE = /unusual traffic|sorry\/index|our systems have detected/i;

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);

/** Teks yang terlihat (tanpa isi `<script>`/`<style>`), dipotong agar murah. */
function visibleText(node: Node | null | undefined, budget = 3000): string {
  if (!node) return '';
  const parts: string[] = [];
  let remaining = budget;
  const walk = (n: Node): void => {
    if (remaining <= 0) return;
    if (n.nodeType === 3) {
      const t = (n.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (t) {
        parts.push(t);
        remaining -= t.length;
      }
      return;
    }
    if (n.nodeType !== 1 && n.nodeType !== 9 && n.nodeType !== 11) return;
    if (n.nodeType === 1 && SKIP_TAGS.has((n as Element).tagName)) return;
    const children = n.childNodes;
    for (let i = 0; i < children.length && remaining > 0; i++) walk(children[i]!);
  };
  walk(node);
  return parts.join(' ').slice(0, budget);
}

/** Deteksi halaman CAPTCHA / pemblokiran Google ("unusual traffic"). */
export function isGoogleBlockedPage(doc: Document, currentUrl = ''): boolean {
  try {
    const path = new URL(currentUrl, 'https://www.google.com').pathname.toLowerCase();
    if (path.includes('/sorry')) return true;
  } catch {
    // URL tidak valid — lanjut cek DOM
  }
  if (doc.querySelector('#captcha-form, form[action*="sorry"], iframe[src*="recaptcha"]')) {
    return true;
  }
  return BLOCKED_TEXT_RE.test(visibleText(doc.body));
}

function extractSnippet(anchor: HTMLAnchorElement): string {
  const parent = anchor.parentElement;
  if (!parent) return '';
  const sncf = parent.querySelector('[data-sncf]');
  if (sncf) return (sncf.textContent ?? '').replace(/\s+/g, ' ').trim();
  const block = anchor.closest('div');
  if (!block) return '';
  const text = (block.textContent ?? '')
    .split('\n')
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s && s !== (anchor.querySelector('h3')?.textContent ?? '').trim());
  return text.join(' ').slice(0, 500);
}

/** Naikkan `start` sebesar 10 dari URL Google Search saat ini. */
export function buildNextPageUrl(currentUrl: string): string {
  try {
    const u = new URL(currentUrl, 'https://www.google.com');
    const currentStart = Number(u.searchParams.get('start') ?? '0') || 0;
    u.searchParams.set('start', String(currentStart + 10));
    return u.toString();
  } catch {
    return buildGoogleSearchUrl('');
  }
}

export function scrapeGoogleSearchPage(
  doc: Document = document,
  currentUrl = location.href,
): GoogleDorkScrapeResult {
  if (isGoogleBlockedPage(doc, currentUrl)) {
    return { jobs: [], nextPageUrl: null, url: currentUrl, hasNextLink: false, blocked: true };
  }
  const container: ParentNode =
    doc.querySelector('#rso') ?? doc.querySelector('#search') ?? doc;

  const anchors = Array.from(container.querySelectorAll<HTMLAnchorElement>('a[href]')).filter((a) =>
    a.querySelector('h3'),
  );

  const seen = new Set<string>();
  const jobs: GoogleDorkJob[] = [];

  for (const anchor of anchors) {
    const rawHref = anchor.getAttribute('href') ?? '';
    const url = extractAtsResultUrl(rawHref) ?? (isAtsJobUrl(rawHref) ? rawHref : null);
    if (!url || seen.has(url)) continue;
    seen.add(url);

    const title = (anchor.querySelector('h3')?.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!title) continue;

    const ats = detectAts(url);
    const company = ats?.slug ?? '';
    const description = extractSnippet(anchor);
    const text = `${title} ${description}`;
    const job: GoogleDorkJob = {
      source: 'google_dork',
      jobId: url,
      url,
      title,
      company,
      location: '',
    };
    if (description) job.description = description;
    if (REMOTE_RE.test(text)) job.isRemote = true;
    jobs.push(job);
  }

  let nextPageUrl: string | null = null;
  const nextLink = doc.querySelector<HTMLAnchorElement>('a#pnnext, #pnnext');
  const nextHref = nextLink?.getAttribute('href');
  if (nextHref) {
    try {
      nextPageUrl = new URL(nextHref, 'https://www.google.com').toString();
    } catch {
      nextPageUrl = buildNextPageUrl(currentUrl);
    }
  } else {
    nextPageUrl = buildNextPageUrl(currentUrl);
  }

  // `#pnnext` tanpa href tetap berarti ada halaman berikutnya (tombol bisa
  // ditangani JS Google); navigasi berikutnya akan klik elemen tersebut.
  return { jobs, nextPageUrl, url: currentUrl, hasNextLink: Boolean(nextLink), blocked: false };
}
