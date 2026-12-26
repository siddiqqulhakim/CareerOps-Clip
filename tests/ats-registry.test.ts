import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ATS_KINDS,
  atsAssetPath,
  atsSelectionSizeBytes,
  clearAtsCache,
  filterAtsCompanies,
  loadAtsCompanies,
  mergeAtsSelection,
  removeAtsSelection,
  type AtsCompanyEntry,
} from '../src/core/ats-registry';
import type { AtsSourceId } from '../src/core/preferences';

const REPO = path.resolve(__dirname, '..');

function readData(kind: AtsSourceId): AtsCompanyEntry[] {
  const raw = JSON.parse(
    fs.readFileSync(path.join(REPO, 'data', 'ats-companies', `${kind}.json`), 'utf8'),
  ) as { name: string; url: string }[];
  return raw.map((c) => ({ ...c, kind }));
}

describe('atsAssetPath', () => {
  it('maps each ATS kind to a public asset path under ats-companies/', () => {
    expect(ATS_KINDS).toEqual(['greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters']);
    expect(atsAssetPath('greenhouse')).toBe('ats-companies/greenhouse.json');
    expect(atsAssetPath('smartrecruiters')).toBe('ats-companies/smartrecruiters.json');
  });
});

describe('filterAtsCompanies', () => {
  const sample: AtsCompanyEntry[] = [
    { name: 'Stripe', url: 'https://job-boards.greenhouse.io/stripe', kind: 'greenhouse' },
    { name: 'Linear', url: 'https://jobs.ashbyhq.com/linear', kind: 'ashby' },
    { name: 'Acme Corp', url: 'https://jobs.lever.co/acme', kind: 'lever' },
  ];

  it('matches name or URL case-insensitively and reports the full total', () => {
    const byName = filterAtsCompanies(sample, { query: 'STRIPE' });
    expect(byName.items.map((c) => c.name)).toEqual(['Stripe']);
    expect(byName.total).toBe(1);
    const byUrl = filterAtsCompanies(sample, { query: 'ashbyhq.com/lin' });
    expect(byUrl.items.map((c) => c.name)).toEqual(['Linear']);
    const broad = filterAtsCompanies(sample, { query: 'a' });
    expect(broad.total).toBeGreaterThanOrEqual(2);
  });

  it('filters by ATS kind and caps rendered items with limit while keeping total', () => {
    const filtered = filterAtsCompanies(sample, { kind: 'lever' });
    expect(filtered.items.map((c) => c.name)).toEqual(['Acme Corp']);
    expect(filtered.total).toBe(1);
    const limited = filterAtsCompanies(sample, { limit: 1 });
    expect(limited.items).toHaveLength(1);
    expect(limited.total).toBe(3);
  });

  it('works on the real bundled data files and finds known companies', () => {
    const gh = readData('greenhouse');
    const res = filterAtsCompanies(gh, { query: 'stripe', kind: 'greenhouse' });
    expect(res.total).toBeGreaterThanOrEqual(1);
    expect(res.items.some((c) => c.url.includes('stripe'))).toBe(true);
    expect(res.items.length).toBeLessThanOrEqual(50);
  });
});

describe('selection helpers', () => {
  it('mergeAtsSelection dedups by URL and preserves existing entries', () => {
    const existing = [{ name: 'Manual Co', url: 'https://jobs.lever.co/manual' }];
    const incoming: AtsCompanyEntry[] = [
      { name: 'Acme', url: 'https://jobs.ashbyhq.com/acme', kind: 'ashby' },
      { name: 'Acme Duplicate', url: 'https://jobs.ashbyhq.com/acme', kind: 'ashby' },
      { name: 'Manual Again', url: 'https://jobs.lever.co/manual', kind: 'lever' },
    ];
    const merged = mergeAtsSelection(existing, incoming);
    expect(merged).toHaveLength(2);
    expect(merged[0]).toEqual(existing[0]);
    expect(merged[1]).toEqual({ name: 'Acme', url: 'https://jobs.ashbyhq.com/acme' });
  });

  it('removeAtsSelection drops matching URLs', () => {
    const existing = [
      { name: 'A', url: 'https://jobs.lever.co/a' },
      { name: 'B', url: 'https://jobs.ashbyhq.com/b' },
    ];
    const next = removeAtsSelection(existing, ['https://jobs.lever.co/a']);
    expect(next).toEqual([{ name: 'B', url: 'https://jobs.ashbyhq.com/b' }]);
  });

  it('atsSelectionSizeBytes estimates serialized size (UTF-8)', () => {
    const bytes = atsSelectionSizeBytes([{ name: 'A', url: 'https://jobs.lever.co/a' }]);
    expect(bytes).toBe(new TextEncoder().encode(JSON.stringify([{ name: 'A', url: 'https://jobs.lever.co/a' }])).length);
  });
});

describe('loadAtsCompanies', () => {
  afterEach(() => {
    clearAtsCache();
    vi.unstubAllGlobals();
  });

  it('fetches the per-kind JSON lazily once and caches it', async () => {
    const fetchMock = vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify([{ name: 'Acme', url: 'https://jobs.lever.co/acme' }]), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const getURL = vi.fn((p: string) => `chrome-extension://id/${p}`);

    const first = await loadAtsCompanies('lever', getURL);
    const second = await loadAtsCompanies('lever', getURL);

    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ name: 'Acme', kind: 'lever' });
    expect(second).toBe(first);
    expect(getURL).toHaveBeenCalledWith('ats-companies/lever.json');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects on non-2xx with an Indonesian error message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response('nope', { status: 404 })));
    await expect(loadAtsCompanies('ashby', (p) => p)).rejects.toThrow(/Gagal memuat data ATS/);
  });
});
