import type { WorkPreferences } from '../core/preferences';
import { briefHash } from '../core/brief';
import { saveScanRun, upsertJobs, type ScanRun, type ScanRunPerSource } from '../db/db';
import { createAtsSource, detectAts } from './ats';
import { matchesScanPreferences } from './filters';
import { himalayasSource } from './himalayas';
import { jobicySource } from './jobicy';
import { arbeitnowSource } from './arbeitnow';
import { fourdayweekSource } from './fourdayweek';
import { hackernewsSource } from './hackernews';
import { jobspressoSource } from './jobspresso';
import { kalibrrSource } from './kalibrr';
import { nodeskSource } from './nodesk';
import { startupjobsSource } from './startupjobs';
import { remoteokSource } from './remoteok';
import { remotiveSource } from './remotive';
import { techinasiaSource } from './techinasia';
import type { BoardSourceId } from '../core/preferences';
import type { ScraperSource, SourceId } from './types';
import { weworkremotelySource } from './weworkremotely';
import { workingnomadsSource } from './workingnomads';

export { detectAts };

export const ALL_SOURCES: Record<BoardSourceId, ScraperSource> = {
  kalibrr: kalibrrSource,
  techinasia: techinasiaSource,
  remoteok: remoteokSource,
  remotive: remotiveSource,
  jobicy: jobicySource,
  himalayas: himalayasSource,
  weworkremotely: weworkremotelySource,
  workingnomads: workingnomadsSource,
  nodesk: nodeskSource,
  jobspresso: jobspressoSource,
  arbeitnow: arbeitnowSource,
  fourdayweek: fourdayweekSource,
  startupjobs: startupjobsSource,
  hackernews: hackernewsSource,
};

export interface ScanProgressEvent {
  source: string;
  status: 'start' | 'done' | 'error';
  fetched?: number;
  added?: number;
  error?: string;
}

/** Batas jumlah sumber yang di-fetch bersamaan (worker pool untuk banyak ATS). */
export const SCAN_CONCURRENCY = 5;

async function runWorkerPool<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>,
  signal?: AbortSignal,
): Promise<void> {
  let next = 0;
  const size = Math.max(1, Math.min(limit, items.length));
  const runners = Array.from({ length: size }, async () => {
    while (true) {
      if (signal?.aborted) return;
      const idx = next++;
      if (idx >= items.length) return;
      await worker(items[idx]!);
    }
  });
  await Promise.all(runners);
}

export async function runScan(
  prefs: WorkPreferences,
  onProgress?: (evt: ScanProgressEvent) => void,
  signal?: AbortSignal,
): Promise<ScanRun> {
  const startedAt = Date.now();
  const perSource: Record<string, ScanRunPerSource> = {};
  let totalFetched = 0;
  let totalAdded = 0;

  const sources: ScraperSource[] = prefs.scan.enabledSources
    .map((id) => ALL_SOURCES[id])
    .filter(Boolean);

  for (const company of prefs.scan.atsCompanies) {
    const detected = detectAts(company.url);
    if (!detected) {
      perSource[company.name || company.url] = {
        fetched: 0,
        added: 0,
        error: 'URL ATS tidak dikenali — gunakan URL Greenhouse/Lever/Ashby/Workable/SmartRecruiters',
      };
      continue;
    }
    const source = createAtsSource(detected.kind, detected.slug, company.name || detected.slug, detected.apiUrl);
    sources.push(source);
  }

  const keywords = prefs.targetRoles.map((r) => r.trim()).filter(Boolean).slice(0, 3);
  const maxPages = Math.min(10, Math.max(1, Math.ceil(prefs.scan.maxPostingsPerSource / 20)));
  const prefsHash = briefHash(prefs);

  // Kunci perSource ditentukan lebih dulu (urutan sumber) karena sumber yang
  // berjalan bersamaan tidak boleh saling menimpa kunci yang sama.
  const usedKeys = new Set(Object.keys(perSource));
  const keyed = sources.map((source) => {
    const base = String(source.id);
    let key = base;
    if (usedKeys.has(key)) {
      const labelKey = `${base}:${source.label}`;
      key = labelKey;
      let n = 2;
      while (usedKeys.has(key)) key = `${labelKey}#${n++}`;
    }
    usedKeys.add(key);
    return { source, key };
  });

  // Upsert dijalankan berurutan supaya dua sumber yang menemukan URL sama
  // tidak balapan di unique index `url` Dexie.
  let commitChain: Promise<void> = Promise.resolve();

  await runWorkerPool(
    keyed,
    SCAN_CONCURRENCY,
    async ({ source, key }) => {
      if (signal?.aborted) return;
      onProgress?.({ source: key, status: 'start' });
      try {
        const jobs = await source.fetchJobs({
          keywords,
          maxPages,
          maxPostings: prefs.scan.maxPostingsPerSource,
          signal,
        });
        // Submission: seluruh hasil fetch disimpan (tidak ada pemotongan
        // maxPostingsPerSource di sini) supaya "Semua (sebelum filter)" bisa
        // menampilkan apa adanya; penyaringan preferensi terjadi lewat flag.
        let added = 0;
        const commit = commitChain.then(async () => {
          const res = await upsertJobs(jobs, {
            predicate: (job) => matchesScanPreferences(job, prefs),
            prefsHash,
          });
          added = res.added;
        });
        commitChain = commit.catch(() => {});
        await commit;
        perSource[key] = { fetched: jobs.length, added };
        totalFetched += jobs.length;
        totalAdded += added;
        onProgress?.({ source: key, status: 'done', fetched: jobs.length, added });
      } catch (err) {
        if ((err as any)?.name === 'AbortError' && signal?.aborted) return;
        const message = err instanceof Error ? err.message : String(err);
        perSource[key] = { fetched: 0, added: 0, error: message };
        onProgress?.({ source: key, status: 'error', error: message });
      }
    },
    signal,
  );

  const run: ScanRun = {
    startedAt,
    finishedAt: Date.now(),
    perSource,
    totalFetched,
    totalAdded,
  };
  run.id = await saveScanRun(run);
  return run;
}
