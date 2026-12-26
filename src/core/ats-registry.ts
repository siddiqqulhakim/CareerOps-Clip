import type { AtsSourceId } from './preferences';

export type AtsCompanyEntry = {
  name: string;
  url: string;
  kind: AtsSourceId;
};

export const ATS_KINDS: AtsSourceId[] = [
  'greenhouse',
  'lever',
  'ashby',
  'workable',
  'smartrecruiters',
];

/** Path relatif di dalam public asset ekstensi (lihat `build:publicAssets` di wxt.config.ts). */
export function atsAssetPath(kind: AtsSourceId): string {
  return `ats-companies/${kind}.json`;
}

export type GetUrlFn = (path: string) => string;

const cache = new Map<AtsSourceId, AtsCompanyEntry[]>();

export function clearAtsCache(): void {
  cache.clear();
}

/**
 * Muat daftar perusahaan satu jenis ATS secara lazy (hanya saat picker dibuka)
 * lewat `fetch(chrome.runtime.getURL(path))`; hasilnya di-cache per jenis.
 */
export async function loadAtsCompanies(
  kind: AtsSourceId,
  getUrl: GetUrlFn = (p) => chrome.runtime.getURL(p),
): Promise<AtsCompanyEntry[]> {
  const cached = cache.get(kind);
  if (cached) return cached;

  const res = await fetch(getUrl(atsAssetPath(kind)));
  if (!res.ok) {
    throw new Error(`Gagal memuat data ATS (${kind}): HTTP ${res.status}`);
  }
  const raw = (await res.json()) as { name?: unknown; url?: unknown }[];
  const rows: AtsCompanyEntry[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const name = typeof item?.name === 'string' ? item.name : '';
      const url = typeof item?.url === 'string' ? item.url : '';
      if (!name || !url) continue;
      rows.push({ name, url, kind });
    }
  }
  cache.set(kind, rows);
  return rows;
}

export interface AtsFilterOptions {
  query?: string;
  kind?: AtsSourceId | 'all';
  limit?: number;
}

/**
 * Filter nama/URL (case-insensitive) + jenis ATS, lalu potong ke `limit` item
 * agar DOM tidak dirender 21.136 baris sekaligus. `total` tetap jumlah penuh.
 */
export function filterAtsCompanies(
  rows: AtsCompanyEntry[],
  opts: AtsFilterOptions = {},
): { items: AtsCompanyEntry[]; total: number } {
  const q = (opts.query ?? '').trim().toLowerCase();
  const kind = opts.kind ?? 'all';
  const matched: AtsCompanyEntry[] = [];
  for (const row of rows) {
    if (kind !== 'all' && row.kind !== kind) continue;
    if (
      q &&
      !row.name.toLowerCase().includes(q) &&
      !row.url.toLowerCase().includes(q)
    ) {
      continue;
    }
    matched.push(row);
  }
  const limit = Math.max(0, opts.limit ?? 50);
  return { items: matched.slice(0, limit), total: matched.length };
}

/** Kunci stabil untuk dedup/compare (url dinormalisasi lowercase). */
export function atsEntryKey(c: { name: string; url: string }): string {
  return c.url.trim().toLowerCase();
}

/**
 * Gabungkan perusahaan terpilih (format `AtsCompany { name, url }`) dengan
 * entri baru; duplikat berdasarkan URL diabaikan dan entri lama dipertahankan.
 */
export function mergeAtsSelection(
  existing: { name: string; url: string }[],
  incoming: { name: string; url: string }[],
): { name: string; url: string }[] {
  const seen = new Set(existing.map(atsEntryKey));
  const out = [...existing];
  for (const item of incoming) {
    const key = atsEntryKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name: item.name, url: item.url });
  }
  return out;
}

export function removeAtsSelection(
  existing: { name: string; url: string }[],
  urls: string[],
): { name: string; url: string }[] {
  const drop = new Set(urls.map((u) => u.trim().toLowerCase()));
  return existing.filter((c) => !drop.has(c.url.trim().toLowerCase()));
}

/** Perkiraan ukuran JSON (byte UTF-8) — untuk peringatan kuota `chrome.storage.local`. */
export function atsSelectionSizeBytes(selected: { name: string; url: string }[]): number {
  return new TextEncoder().encode(JSON.stringify(selected)).length;
}
