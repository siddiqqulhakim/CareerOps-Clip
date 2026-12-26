import Dexie, { type Collection, type Table } from 'dexie';
import type { ScrapedJob, SourceId } from '../scrapers/types';

/** Filter platform di UI: `'all'` berarti semua sumber. */
export type SourceFilter = SourceId | 'all';

export type JobFilter =
    | 'all'
    | 'PASS_PREFERENCES'
    | 'untriaged'
    | 'PASS'
    | 'MARGINAL'
    | 'FAIL'
    | 'SKIP'
    | 'applied'
    | 'dismissed';

export type Verdict = 'PASS' | 'MARGINAL' | 'FAIL' | 'SKIP';

export interface TriageResult {
  verdict: Verdict;
  score: number | null;
  reason: string;
  rawLine: string;
  triagedAt: number;
  briefHash: string;
}

export interface JobRecord extends ScrapedJob {
  id: string;
  scrapedAt: number;
  dismissed: boolean;
  applied: boolean;
  triage?: TriageResult;
  briefHash?: string;
  triageError?: string;
  /**
   * Kunci urut untuk pagination: `postedAt ?? scrapedAt`. `postedAt` boleh kosong
   * (RSS/ATS tertentu) sehingga tidak bisa dipakai langsung sebagai indeks urut —
   * baris tanpa `postedAt` akan hilang dari indeks.
   */
  sortAt: number;
  /**
   * Hasil `matchesScanPreferences` saat terakhir dihitung. Disimpan sebagai 0|1
   * karena IndexedDB menolak boolean sebagai key indeks (melempar DataError).
   */
  passesPreferences: 0 | 1;
  /** `briefHash` preferensi yang dipakai saat `passesPreferences` dihitung. */
  prefsHash: string;
}

export interface ScanRunPerSource {
  fetched: number;
  added: number;
  error?: string;
  truncated?: boolean;
}

export interface ScanRun {
  id?: number;
  startedAt: number;
  finishedAt?: number;
  perSource: Record<string, ScanRunPerSource>;
  totalFetched: number;
  totalAdded: number;
}

export class CareerDb extends Dexie {
  jobs!: Table<JobRecord, string>;
  scanRuns!: Table<ScanRun, number>;

  constructor() {
    super('careerops-clip');
    this.version(1).stores({
      jobs: 'id, url, source, company, triage.verdict, applied, dismissed, postedAt',
      scanRuns: '++id, startedAt',
    });
    // v2: pagination + flag preferensi. Baris lama diberi passesPreferences = 1
    // (bukan 0) supaya job tidak seolah hilang sebelum sapuan pertama berjalan;
    // prefsHash = '' membuatnya terdeteksi basi oleh ensurePreferencesFresh().
    this.version(2)
      .stores({
        jobs: 'id, url, source, company, triage.verdict, applied, dismissed, postedAt, sortAt, passesPreferences, prefsHash',
        scanRuns: '++id, startedAt',
      })
      .upgrade((tx) =>
        tx
          .table('jobs')
          .toCollection()
          .modify((rec: JobRecord) => {
            if (rec.sortAt == null) rec.sortAt = rec.postedAt ?? rec.scrapedAt ?? Date.now();
            if (rec.passesPreferences == null) rec.passesPreferences = 1;
            if (rec.prefsHash == null) rec.prefsHash = '';
          }),
      );
  }
}

export const db = new CareerDb();

export async function clearAll(): Promise<void> {
  await db.jobs.clear();
  await db.scanRuns.clear();
}

/** Predikat "lolos preferensi" (biasanya `matchesScanPreferences` yang di-pre-bind). */
export type PreferencesPredicate = (job: ScrapedJob) => boolean;

export interface UpsertOptions {
  now?: number;
  /** Bila diberikan, `passesPreferences` dihitung untuk tiap job yang ditulis. */
  predicate?: PreferencesPredicate;
  prefsHash?: string;
}

export async function upsertJobs(
  jobs: ScrapedJob[],
  opts: UpsertOptions = {},
): Promise<{ added: number; updated: number }> {
  const now = opts.now ?? Date.now();
  const hash = opts.prefsHash ?? '';
  let added = 0;
  let updated = 0;
  for (const job of jobs) {
    const flag: 0 | 1 = opts.predicate ? (opts.predicate(job) ? 1 : 0) : 1;
    const existing = await db.jobs.where('url').equals(job.url).first();
    if (existing) {
      const postedAt = existing.postedAt ?? job.postedAt;
      const patch: Partial<JobRecord> = {
        scrapedAt: now,
        sortAt: postedAt ?? existing.sortAt ?? now,
        passesPreferences: flag,
        prefsHash: hash,
      };
      if (!existing.description && job.description) patch.description = job.description;
      if (existing.postedAt == null && job.postedAt != null) patch.postedAt = job.postedAt;
      if (!existing.employmentType && job.employmentType) patch.employmentType = job.employmentType;
      if (!existing.workplaceType && job.workplaceType) patch.workplaceType = job.workplaceType;
      await db.jobs.update(existing.id, patch);
      updated++;
      continue;
    }
    let id = `${job.source}:${job.jobId}`;
    if (await db.jobs.get(id)) {
      id = `${id}#${now}`;
    }
    const record: JobRecord = {
      ...job,
      id,
      scrapedAt: now,
      dismissed: false,
      applied: false,
      sortAt: job.postedAt ?? now,
      passesPreferences: flag,
      prefsHash: hash,
    };
    await db.jobs.put(record);
    added++;
  }
  return { added, updated };
}

// ---------------------------------------------------------------------------
// Filter bersama untuk pagination & hitungan
// ---------------------------------------------------------------------------

function matchesFilter(job: JobRecord, filter: JobFilter, briefHash: string): boolean {
  switch (filter) {
    case 'all':
      return !job.dismissed;
    case 'PASS_PREFERENCES':
      return !job.dismissed && job.passesPreferences === 1;
    case 'untriaged':
      // Alur: scan → filter preferensi → triage. Job di luar preferensi tidak
      // pernah masuk daftar/antrean triage, supaya kuota LLM tidak terbuang.
      return (
        !job.dismissed &&
        job.passesPreferences === 1 &&
        (!job.triage || isTriageStale(job, briefHash))
      );
    case 'dismissed':
      return job.dismissed;
    case 'applied':
      return job.applied;
    default:
      return job.triage?.verdict === filter && !job.dismissed;
  }
}

function matchesSearch(job: JobRecord, query: string): boolean {
  if (!query) return true;
  return job.title.toLowerCase().includes(query) || job.company.toLowerCase().includes(query);
}

function orderedCollection(): Collection<JobRecord, string, JobRecord> {
  return db.jobs.orderBy('sortAt').reverse();
}

export interface ListJobsPageOptions {
  briefHash?: string;
  search?: string;
  offset?: number;
  limit?: number;
  /** Filter platform (sumber); `'all'`/kosong = semua platform. */
  source?: SourceFilter;
}

function matchesSource(job: JobRecord, source?: SourceFilter): boolean {
  return !source || source === 'all' || job.source === source;
}

/**
 * Satu halaman daftar job, dibaca lewat indeks `sortAt` sehingga hanya satu
 * halaman yang masuk memori. Dexie menerapkan `.filter()` sebelum
 * `.offset()/.limit()/.count()`, jadi halaman berisi baris ke-N..ke-M *yang lolos
 * filter*, bukan penyaringan atas N baris pertama.
 */
export async function listJobsPage(
  filter: JobFilter,
  opts: ListJobsPageOptions = {},
): Promise<{ rows: JobRecord[]; total: number }> {
  const hash = opts.briefHash ?? '';
  const query = (opts.search ?? '').trim().toLowerCase();
  let coll = orderedCollection().filter(
    (j) => matchesFilter(j, filter, hash) && matchesSource(j, opts.source),
  );
  if (query) coll = coll.filter((j) => matchesSearch(j, query));
  const total = await coll.count();
  const offset = Math.max(0, opts.offset ?? 0);
  const limit = Math.max(1, opts.limit ?? 50);
  const rows = await coll.offset(offset).limit(limit).toArray();
  return { rows, total };
}

/** `untriaged` sekaligus menjadi jumlah antrean "Triage semua" (sudah digerbangi preferensi). */
export type JobCounts = Record<JobFilter, number>;

/**
 * Semua angka filter dalam satu sapuan kursor (tanpa memuat baris ke memori),
 * sehingga angka di dropdown selalu sepakat dengan daftar yang dirender.
 * `untriaged` ikut memakai gerbang preferensi, sama seperti `matchesFilter`.
 * Bila `opts.source` diberikan, hitungan hanya mencakup platform tersebut
 * (kecuali `dismissed` yang tetap total supaya job tersembunyi tetap bisa ditemukan).
 */
export async function jobCounts(briefHash: string, opts: { source?: SourceFilter } = {}): Promise<JobCounts> {
  const acc: JobCounts = {
    all: 0,
    PASS_PREFERENCES: 0,
    untriaged: 0,
    PASS: 0,
    MARGINAL: 0,
    FAIL: 0,
    SKIP: 0,
    applied: 0,
    dismissed: 0,
  };
  const source = opts.source;
  await db.jobs.toCollection().each((job) => {
    if (job.dismissed) {
      if (matchesSource(job, source)) acc.dismissed++;
      return;
    }
    if (!matchesSource(job, source)) return;
    acc.all++;
    if (job.passesPreferences === 1) {
      acc.PASS_PREFERENCES++;
      if (!job.triage || isTriageStale(job, briefHash)) acc.untriaged++;
    }
    if (job.triage) acc[job.triage.verdict]++;
    if (job.applied) acc.applied++;
  });
  return acc;
}

export interface TriageQueue {
  /** Primary key antrean triage (hanya id yang masuk memori). */
  ids: string[];
  /** True bila ada job antrean tanpa deskripsi — perlu izin host untuk fetch JD. */
  needsFetch: boolean;
}

/**
 * Antrean "Triage semua": lolos preferensi, belum di-triage / triage basi.
 * Dibaca lewat kursor sehingga tabel besar tidak dimuat seluruhnya ke memori;
 * yang disimpan hanya id, bukan record penuh.
 */
export async function triageQueue(briefHash: string, source?: SourceFilter): Promise<TriageQueue> {
  const ids: string[] = [];
  let needsFetch = false;
  await orderedCollection()
    .filter((j) => matchesFilter(j, 'PASS_PREFERENCES', briefHash))
    .filter((j) => !j.triage || isTriageStale(j, briefHash))
    .filter((j) => matchesSource(j, source))
    .each((job) => {
      ids.push(job.id);
      if (!job.description?.trim()) needsFetch = true;
    });
  return { ids, needsFetch };
}

/** Hitungan jumlah lowongan (tidak disembunyikan) per platform/sumber. */
export async function sourceCounts(): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  await db.jobs.toCollection().each((job) => {
    if (job.dismissed) return;
    counts[job.source] = (counts[job.source] ?? 0) + 1;
  });
  return counts;
}

// ---------------------------------------------------------------------------
// Flag preferensi (passesPreferences)
// ---------------------------------------------------------------------------

export async function recountPreferences(
  predicate: PreferencesPredicate,
  prefsHash: string,
): Promise<{ scanned: number; passed: number }> {
  let scanned = 0;
  let passed = 0;
  await db.jobs.toCollection().modify((rec) => {
    scanned++;
    const flag: 0 | 1 = predicate(rec) ? 1 : 0;
    if (flag === 1) passed++;
    rec.passesPreferences = flag;
    rec.prefsHash = prefsHash;
  });
  return { scanned, passed };
}

/**
 * Hitung ulang `passesPreferences` bila ada baris yang dihitung dengan
 * `prefsHash` berbeda. Mengembalikan `true` bila sapuan dijalankan.
 */
export async function ensurePreferencesFresh(
  predicate: PreferencesPredicate,
  prefsHash: string,
): Promise<boolean> {
  const stale = await db.jobs.where('prefsHash').notEqual(prefsHash).count();
  if (stale === 0) return false;
  await recountPreferences(predicate, prefsHash);
  return true;
}

// ---------------------------------------------------------------------------
// Operasi per-job
// ---------------------------------------------------------------------------

export async function getJob(id: string): Promise<JobRecord | undefined> {
  return db.jobs.get(id);
}

export async function listJobs(filterInput: JobFilter | { verdict?: JobFilter } = 'all'): Promise<JobRecord[]> {
  const filter: JobFilter = typeof filterInput === 'string' ? filterInput : (filterInput.verdict ?? 'all');
  let rows: JobRecord[];
  switch (filter) {
    case 'all':
      rows = await db.jobs.toArray();
      break;
    case 'untriaged':
      rows = (await db.jobs.toArray()).filter((j) => !j.triage && !j.dismissed);
      break;
    case 'dismissed':
      rows = await db.jobs.filter((j) => j.dismissed).toArray();
      break;
    case 'applied':
      rows = await db.jobs.filter((j) => j.applied).toArray();
      break;
    default:
      rows = (await db.jobs.toArray()).filter((j) => j.triage?.verdict === filter && !j.dismissed);
  }
  return rows.sort((a, b) => (b.postedAt ?? b.scrapedAt) - (a.postedAt ?? a.scrapedAt));
}

export async function saveTriage(id: string, result: TriageResult): Promise<void> {
  await db.jobs.update(id, { triage: result, briefHash: result.briefHash, triageError: undefined });
}

export async function setTriageError(id: string, message: string): Promise<void> {
  await db.jobs.update(id, { triageError: message });
}

export async function dismissJob(id: string, dismissed = true): Promise<void> {
  await db.jobs.update(id, { dismissed });
}

export async function markApplied(id: string, applied = true): Promise<void> {
  await db.jobs.update(id, { applied });
}

export async function saveScanRun(run: ScanRun): Promise<number> {
  return db.scanRuns.add(run);
}

export async function getLastScanRun(): Promise<ScanRun | null> {
  const runs = await db.scanRuns.orderBy('startedAt').reverse().limit(1).toArray();
  return runs[0] ?? null;
}

export function isTriageStale(job: JobRecord, briefHash: string): boolean {
  return Boolean(job.triage && job.triage.briefHash !== briefHash);
}
