import { useCallback, useEffect, useRef, useState } from 'react';
import { briefHash } from '../../../src/core/brief';
import { triageJob } from '../../../src/core/triage';
import { fetchJdFromUrl } from '../../../src/core/triage-fetch';
import { isPreferencesComplete, getPreferences, type WorkPreferences } from '../../../src/core/preferences';
import { getCv, getSettings, isSettingsComplete } from '../../../src/core/storage';
import type { LlmSettings } from '../../../src/core/llm-client';
import {
  dismissJob,
  ensurePreferencesFresh,
  getJob,
  getLastScanRun,
  jobCounts,
  listJobsPage,
  markApplied,
  saveTriage,
  setTriageError,
  sourceCounts,
  triageQueue,
  type JobCounts,
  type JobFilter,
  type JobRecord,
  type ScanRun,
  type SourceFilter,
} from '../../../src/db/db';
import { matchesScanPreferences } from '../../../src/scrapers/filters';
import { runScan, type ScanProgressEvent } from '../../../src/scrapers/index';
import FilterBar from './FilterBar';
import GoogleDorkSection from './GoogleDorkSection';
import JobList from './JobList';
import Pagination from './Pagination';
import ScanSummary from './ScanSummary';
import { useAppNav } from '../nav';
import { useStorageSync } from '../use-storage-sync';

const DEFAULT_PAGE_SIZE = 50;
/** Ambang konfirmasi "Triage semua" — tiap lowongan = satu panggilan LLM. */
const TRIAGE_CONFIRM_THRESHOLD = 50;

const EMPTY_COUNTS: JobCounts = {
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

function ensureAllHostsPermission(): Promise<boolean> {
  const permissions = (globalThis as any).chrome?.permissions;
  if (typeof permissions?.request !== 'function') return Promise.resolve(false);
  return Promise.resolve(permissions.request({ origins: ['https://*/*'] })).catch(() => false);
}

export default function ScanTab() {
  const { goToTab } = useAppNav();
  const [prefs, setPrefs] = useState<WorkPreferences | null>(null);
  const [cvReady, setCvReady] = useState(false);
  const [settings, setSettings] = useState<LlmSettings | null>(null);
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<JobCounts>(EMPTY_COUNTS);
  const [lastRun, setLastRun] = useState<ScanRun | null>(null);
  const [filter, setFilter] = useState<JobFilter>('PASS_PREFERENCES');
  const [source, setSource] = useState<SourceFilter>('all');
  const [sourceCount, setSourceCount] = useState<Record<string, number>>({});
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [loaded, setLoaded] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [live, setLive] = useState<Record<string, string>>({});
  const [triagingId, setTriagingId] = useState<string | null>(null);
  const [triagingAll, setTriagingAll] = useState(false);
  const [triageProgress, setTriageProgress] = useState('');
  const [error, setError] = useState('');
  const scanAbortRef = useRef<AbortController | null>(null);
  const triageAbortRef = useRef<AbortController | null>(null);

  /**
   * Satu halaman daftar + angka filter, dibaca langsung dari IndexedDB lewat
   * indeks `sortAt` sehingga hanya satu halaman yang masuk memori.
   */
  const refresh = useCallback(
    async (override?: { page?: number; filter?: JobFilter }) => {
      const activeFilter = override?.filter ?? filter;
      const activePage = override?.page ?? page;
      const h = prefs ? briefHash(prefs) : '';
      const [pageResult, countResult, run, perSource] = await Promise.all([
        listJobsPage(activeFilter, {
          briefHash: h,
          search,
          source,
          offset: (activePage - 1) * pageSize,
          limit: pageSize,
        }),
        jobCounts(h, { source }),
        getLastScanRun(),
        sourceCounts(),
      ]);
      setJobs(pageResult.rows);
      setTotal(pageResult.total);
      setCounts(countResult);
      setLastRun(run);
      setSourceCount(perSource);
    },
    [prefs, filter, source, search, page, pageSize],
  );

  useEffect(() => {
    (async () => {
      const [p, cv, s] = await Promise.all([getPreferences(), getCv(), getSettings()]);
      setPrefs(p);
      setCvReady(Boolean(cv?.markdown));
      setSettings(s);
      setLoaded(true);
    })();
  }, []);

  useEffect(() => {
    if (!loaded) return;
    void refresh();
  }, [loaded, refresh]);

  // Flag passesPreferences bisa basi kalau preferensi berubah sejak terakhir
  // dihitung. Dihitung ulang sekali saat tab dibuka / preferensi berubah, lalu
  // daftar di-refresh supaya angka dan kartu ikut benar.
  useEffect(() => {
    if (!prefs) return;
    const h = briefHash(prefs);
    void (async () => {
      const ran = await ensurePreferencesFresh((job) => matchesScanPreferences(job, prefs), h);
      if (ran) await refresh();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs]);

  // Kalau halaman aktif melewati jumlah halaman (mis. setelah sembunyikan job),
  // tarik kembali ke halaman terakhir yang masih ada isinya.
  useEffect(() => {
    const lastPage = Math.max(1, Math.ceil(total / pageSize));
    if (page > lastPage) setPage(lastPage);
  }, [total, pageSize, page]);

  const settingsReady = isSettingsComplete(settings);
  const prefsReady = prefs ? isPreferencesComplete(prefs) : false;
  const hash = prefs ? briefHash(prefs) : '';
  const canTriageAll = settingsReady && Boolean(prefs) && counts.untriaged > 0;

  function handleFilter(next: JobFilter) {
    setFilter(next);
    setPage(1);
  }

  function handleSource(next: SourceFilter) {
    setSource(next);
    setPage(1);
  }

  function handleSearch(next: string) {
    setSearch(next);
    setPage(1);
  }

  function handlePageSize(next: number) {
    setPageSize(next);
    setPage(1);
  }

  async function handleScan() {
    if (!prefs || !prefsReady) return;
    setError('');
    setLive({});
    setScanning(true);
    const controller = new AbortController();
    scanAbortRef.current = controller;
    const onProgress = (evt: ScanProgressEvent) => {
      setLive((prev) => ({
        ...prev,
        [evt.source]:
          evt.status === 'start'
            ? 'memindai...'
            : evt.status === 'done'
              ? `${evt.fetched ?? 0} ditemukan, ${evt.added ?? 0} ditambah`
              : `error — ${evt.error ?? ''}`,
      }));
    };
    try {
      const run = await runScan(prefs, onProgress, controller.signal);
      setLastRun(run);
      setPage(1);
      await refresh({ page: 1 });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Scan gagal.');
    } finally {
      scanAbortRef.current = null;
      setScanning(false);
    }
  }

  function handleCancelScan() {
    scanAbortRef.current?.abort();
  }

  async function runSingleTriage(job: JobRecord, cfg: LlmSettings, p: WorkPreferences, h: string, signal?: AbortSignal) {
    try {
      const result = await triageJob({
        prefs: p,
        job: {
          title: job.title,
          company: job.company,
          location: job.location,
          url: job.url,
          source: job.source,
          description: job.description,
          postedAtLabel: job.postedAt ? new Date(job.postedAt).toISOString().slice(0, 10) : undefined,
        },
        settings: cfg,
        briefHash: h,
        signal,
        jdFetcher: fetchJdFromUrl,
      });
      await saveTriage(job.id, result);
    } catch (err) {
      if ((err as any)?.name === 'AbortError') throw err;
      const message = err instanceof Error ? err.message : String(err);
      await setTriageError(job.id, message);
    }
  }

  async function handleTriageOne(job: JobRecord) {
    if (!prefs || !settingsReady || !settings) return;
    setError('');
    setTriagingId(job.id);
    let hostPermission = true;
    try {
      if (!job.description?.trim()) {
        hostPermission = await ensureAllHostsPermission();
        if (!hostPermission) {
          await setTriageError(job.id, 'Izin host diperlukan untuk mengambil JD');
          await refresh();
          return;
        }
      }
      await runSingleTriage(job, settings, prefs, hash);
      await refresh();
    } catch {
      // aborted
    } finally {
      setTriagingId(null);
    }
  }

  async function handleTriageAll() {
    if (!prefs || !settingsReady || !settings) return;
    // Alur: scan → filter preferensi → triage. Antrean hanya berisi lowongan
    // yang lolos preferensi dan belum di-triage.
    const queue = await triageQueue(hash, source);
    if (!queue.ids.length) return;
    if (queue.ids.length > TRIAGE_CONFIRM_THRESHOLD) {
      const proceed = window.confirm(
        `Triage ${queue.ids.length} lowongan? Setiap lowongan memakai satu panggilan LLM dan bisa memakan waktu lama.`,
      );
      if (!proceed) return;
    }
    setError('');
    setTriagingAll(true);
    const controller = new AbortController();
    triageAbortRef.current = controller;
    // Permintaan izin host butuh user gesture, jadi diminta sekali di luar loop.
    const hostPermission = queue.needsFetch ? await ensureAllHostsPermission() : true;
    try {
      for (let i = 0; i < queue.ids.length; i++) {
        if (controller.signal.aborted) break;
        const job = await getJob(queue.ids[i]!);
        if (!job) continue;
        if (queue.needsFetch && !hostPermission && !job.description?.trim()) {
          await setTriageError(job.id, 'Izin host diperlukan untuk mengambil JD');
          continue;
        }
        setTriageProgress(`Triage ${i + 1}/${queue.ids.length}: ${job.title}`);
        try {
          await runSingleTriage(job, settings, prefs, hash, controller.signal);
        } catch (err) {
          if ((err as any)?.name === 'AbortError') break;
        }
        await refresh();
      }
      if (!hostPermission) {
        setError('Izin host ditolak — sebagian job tanpa deskripsi ditandai error. Beri izin lalu triage ulang.');
      }
    } finally {
      triageAbortRef.current = null;
      setTriagingAll(false);
      setTriageProgress('');
      await refresh();
    }
  }

  function handleCancelTriage() {
    triageAbortRef.current?.abort();
  }

  async function handleDismiss(job: JobRecord, next: boolean) {
    await dismissJob(job.id, next);
    await refresh();
  }

  async function handleApplied(job: JobRecord, next: boolean) {
    await markApplied(job.id, next);
    await refresh();
  }

  function openOptions() {
    goToTab('settings');
  }

  // Keep CV/preferences/settings readiness in sync with the other tabs, and pick
  // up jobs written by the JobStreet side panel without a manual reload.
  useStorageSync(
    ['careerops.cv', 'careerops.settings', 'careerops.preferences', 'careerops.jobs.updatedAt'],
    (changed) => {
      void (async () => {
        if (changed.includes('careerops.cv')) {
          const cv = await getCv();
          setCvReady(Boolean(cv?.markdown));
        }
        if (changed.includes('careerops.settings')) {
          setSettings(await getSettings());
        }
        if (changed.includes('careerops.preferences')) {
          setPrefs(await getPreferences());
        }
        if (changed.includes('careerops.jobs.updatedAt')) {
          // Lowongan baru masuk ke urutan teratas, jadi kembali ke halaman 1.
          setPage(1);
          await refresh({ page: 1 });
        }
      })();
    },
  );

  if (!loaded) return <p className="p-8 text-sm text-slate-500">Memuat...</p>;

  return (
    <div className="w-full">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Scan &amp; Triage</h2>
          <p className="text-xs text-slate-500">
            Sumber: Kalibrr, Tech in Asia, remote boards, ATS perusahaan, dan Side Panel JobStreet.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {scanning ? (
            <button
              type="button"
              onClick={handleCancelScan}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
            >
              Batal scan
            </button>
          ) : (
            <button
              type="button"
              disabled={!prefsReady}
              onClick={() => void handleScan()}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              Scan Sekarang
            </button>
          )}
          <button
            type="button"
            onClick={openOptions}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            Pengaturan
          </button>
        </div>
      </header>

      {!cvReady && (
        <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          cv.md belum ada — buat di tab Preview CV terlebih dahulu.
        </div>
      )}
      {!prefsReady && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          <span>Lengkapi Preferensi Kerja &amp; Lokasi (minimal Target roles) di Pengaturan sebelum scan.</span>
          <button type="button" onClick={openOptions} className="rounded-lg border border-amber-300 bg-white px-3 py-1 text-xs font-medium">
            Buka Pengaturan
          </button>
        </div>
      )}
      {!settingsReady && (
        <div className="mb-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
          Pengaturan LLM belum lengkap — triage nonaktif.
        </div>
      )}
      {error && (
        <div role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {triageProgress && (
        <div className="mb-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">{triageProgress}</div>
      )}

      <div className="mb-3 flex flex-col gap-3">
        <ScanSummary run={lastRun} live={live} />
        <GoogleDorkSection prefs={prefs} />
        <FilterBar
          filter={filter}
          counts={counts}
          search={search}
          canTriageAll={canTriageAll}
          triaging={triagingAll}
          onFilter={handleFilter}
          onSearch={handleSearch}
          onTriageAll={() => void handleTriageAll()}
          onCancelTriage={handleCancelTriage}
          queueCount={counts.untriaged}
          source={source}
          sourceCounts={sourceCount}
          onSource={handleSource}
        />
      </div>

      {counts.all === 0 && !scanning ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
          Belum ada hasil scan. Klik Scan Sekarang. Untuk lowongan JobStreet, buka halaman JobStreet lalu klik ikon
          ekstensi CareerOps Clip (Side Panel).
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <JobList
            jobs={jobs}
            briefHash={hash}
            triagingId={triagingId}
            triageDisabled={!settingsReady || triagingAll}
            onTriage={(job) => void handleTriageOne(job)}
            onDismiss={(job, next) => void handleDismiss(job, next)}
            onApplied={(job, next) => void handleApplied(job, next)}
          />
          <Pagination
            page={page}
            pageSize={pageSize}
            total={total}
            onPage={setPage}
            onPageSize={handlePageSize}
          />
        </div>
      )}
    </div>
  );
}
