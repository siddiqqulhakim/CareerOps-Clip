import { useCallback, useEffect, useRef, useState } from 'react';
import { briefHash } from '../../src/core/brief';
import { buildGoogleDorkQueries, type GoogleDorkPreset } from '../../src/core/google-dork';
import {
  DEFAULT_GOOGLE_DORK_PAGES,
  MAX_GOOGLE_DORK_PAGES,
  scanOpenGoogleTab,
  type GoogleScanStoppedReason,
} from '../../src/core/google-tab-scan';
import { getPreferences, type WorkPreferences } from '../../src/core/preferences';
import { matchesScanPreferences } from '../../src/scrapers/filters';
import type { ScrapedJob } from '../../src/scrapers/types';

/** Kunci yang dipantau tab app.html#/scan untuk refetch otomatis. */
const JOBS_UPDATED_KEY = 'careerops.jobs.updatedAt';

interface Notice {
  found: number;
  added: number;
  updated: number;
  pagesScraped: number;
  stoppedReason: GoogleScanStoppedReason;
}

interface ResultRow {
  job: ScrapedJob;
  isNew: boolean;
  passes: boolean;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

function clampPages(raw: string): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(MAX_GOOGLE_DORK_PAGES, Math.floor(n));
}

function stoppedReasonText(reason: GoogleScanStoppedReason, pagesScraped: number, requested: number): string {
  switch (reason) {
    case 'no-next':
      return `Berhenti di halaman ${pagesScraped} — tidak ada halaman berikutnya.`;
    case 'blocked':
      return `Berhenti di halaman ${pagesScraped} — Google menampilkan CAPTCHA / memblokir permintaan. Selesaikan CAPTCHA di tab Google lalu coba lagi.`;
    case 'timeout':
      return `Berhenti di halaman ${pagesScraped} — halaman berikutnya tidak selesai dimuat dalam batas waktu.`;
    case 'aborted':
      return `Dibatalkan di halaman ${pagesScraped}. Hasil yang sudah terbaca tetap disimpan.`;
    case 'done':
    default:
      return `Selesai ${pagesScraped} dari ${requested} halaman.`;
  }
}

function GoogleResultRow({ row }: { row: ResultRow }) {
  const { job, isNew, passes } = row;
  return (
    <li className="rounded-lg border border-slate-200 bg-white p-2.5">
      <a
        href={job.url}
        target="_blank"
        rel="noreferrer"
        className="line-clamp-2 text-sm font-semibold text-blue-700 hover:underline"
      >
        {job.title}
      </a>
      <p className="mt-0.5 text-xs text-slate-600">{job.company || 'Perusahaan tidak diketahui'}</p>
      <p className="truncate text-xs text-slate-500" title={job.url}>
        {hostOf(job.url)}
      </p>
      <div className="mt-1.5 flex flex-wrap items-center gap-1">
        <span
          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
            isNew ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'
          }`}
        >
          {isNew ? 'Baru' : 'Sudah ada'}
        </span>
        <span
          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
            passes ? 'bg-blue-100 text-blue-700' : 'bg-amber-100 text-amber-700'
          }`}
        >
          {passes ? 'Lolos preferensi' : 'Di luar preferensi'}
        </span>
      </div>
    </li>
  );
}

export default function GoogleDorkPanel({
  tabId,
  tabUrl,
  onOpenDashboard,
}: {
  tabId: number | null;
  tabUrl: string;
  onOpenDashboard: () => void;
}) {
  const [prefs, setPrefs] = useState<WorkPreferences | null>(null);
  const [presets, setPresets] = useState<GoogleDorkPreset[]>([]);
  const [rows, setRows] = useState<ResultRow[] | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pagesInput, setPagesInput] = useState(String(DEFAULT_GOOGLE_DORK_PAGES));
  const [progress, setProgress] = useState<{ page: number; total: number } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const busyRef = useRef(false);

  const loadPresets = useCallback(async () => {
    const p = await getPreferences();
    setPrefs(p);
    setPresets(buildGoogleDorkQueries(p));
  }, []);

  useEffect(() => {
    void loadPresets();
  }, [loadPresets]);

  // Muat ulang preset saat preferensi berubah dari tab lain (mis. Pengaturan).
  useEffect(() => {
    const onChanged = (changes: Record<string, unknown>, area?: string) => {
      if (area === 'local' && 'careerops.preferences' in changes) void loadPresets();
    };
    chrome.storage.onChanged.addListener(onChanged);
    return () => chrome.storage.onChanged.removeListener(onChanged);
  }, [loadPresets]);

  // Halaman Google berganti karena navigasi dari luar scan (pindah preset /
  // user klik link) — hasil lama tidak berlaku. Saat scan multi-page berjalan,
  // perubahan URL adalah navigasi halaman oleh scan sendiri: jangan reset UI.
  useEffect(() => {
    if (busyRef.current) return;
    setRows(null);
    setNotice(null);
    setError('');
    setProgress(null);
  }, [tabUrl]);

  function openPreset(preset: GoogleDorkPreset) {
    void chrome.tabs.create({ url: preset.searchUrl });
  }

  function applyPresetHere(preset: GoogleDorkPreset) {
    if (tabId == null) return;
    abortRef.current?.abort();
    setRows(null);
    setNotice(null);
    setError('');
    setProgress(null);
    void chrome.tabs.update(tabId, { url: preset.searchUrl });
  }

  async function handleScrape() {
    setError('');
    setBusy(true);
    busyRef.current = true;
    const controller = new AbortController();
    abortRef.current = controller;
    const requested = clampPages(pagesInput);
    setProgress(null);
    try {
      const p = prefs ?? (await getPreferences());
      const res = await scanOpenGoogleTab({
        predicate: (job) => matchesScanPreferences(job, p),
        prefsHash: briefHash(p),
        pages: requested,
        signal: controller.signal,
        onProgress: (pr) => setProgress(pr),
      });
      setNotice({
        found: res.found,
        added: res.added,
        updated: res.updated,
        pagesScraped: res.pagesScraped,
        stoppedReason: res.stoppedReason,
      });
      const newUrls = new Set(res.addedUrls);
      setRows(
        res.jobs.map((job) => ({
          job,
          isNew: newUrls.has(job.url),
          passes: matchesScanPreferences(job, p),
        })),
      );
      try {
        await chrome.storage.local.set({ [JOBS_UPDATED_KEY]: Date.now() });
      } catch {
        // storage.local tidak tersedia — abaikan
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Scrape halaman Google gagal.');
    } finally {
      abortRef.current = null;
      busyRef.current = false;
      setBusy(false);
      setProgress(null);
    }
  }

  function handleCancel() {
    abortRef.current?.abort();
  }

  const displayedNotice = notice
    ? `${notice.found} ditemukan, ${notice.added} baru, ${notice.updated} diperbarui. ${stoppedReasonText(
        notice.stoppedReason,
        notice.pagesScraped,
        notice.stoppedReason === 'done' ? notice.pagesScraped : clampPages(pagesInput),
      )}`
    : '';

  return (
    <div className="flex min-h-screen flex-col gap-3 p-3">
      <header className="flex items-start justify-between gap-2">
        <div>
          <h1 className="text-sm font-bold text-slate-900">CareerOps — Google Dork</h1>
          <p className="text-[11px] text-slate-500">
            Cari lowongan remote dari ATS global lewat Google Search, lalu simpan hasilnya.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenDashboard}
          className="shrink-0 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
        >
          Buka Dashboard
        </button>
      </header>

      <section className="rounded-lg border border-slate-200 bg-white p-2.5 text-[11px] text-slate-600">
        {tabId != null ? (
          <>
            <p>
              Tab aktif: <span className="font-semibold text-slate-800">hasil pencarian Google</span>
            </p>
            <p className="truncate text-slate-400" title={tabUrl}>
              {tabUrl}
            </p>
          </>
        ) : (
          <p className="text-amber-700">
            Tab aktif bukan halaman hasil Google. Buka www.google.com/search?q=... lalu klik ikon
            CareerOps Clip untuk membuka panel ini.
          </p>
        )}
      </section>

      <label className="flex items-center gap-2 text-xs text-slate-700">
        <span className="font-medium">Jumlah halaman</span>
        <input
          type="number"
          min={1}
          max={MAX_GOOGLE_DORK_PAGES}
          step={1}
          value={pagesInput}
          disabled={busy}
          onChange={(e) => setPagesInput(e.target.value)}
          onBlur={() => setPagesInput(String(clampPages(pagesInput)))}
          className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm disabled:opacity-50"
          aria-label="Jumlah halaman yang di-scrape"
        />
        <span className="text-[10px] text-slate-400">(default {DEFAULT_GOOGLE_DORK_PAGES}, maks {MAX_GOOGLE_DORK_PAGES})</span>
      </label>

      {busy ? (
        <button
          type="button"
          onClick={handleCancel}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
        >
          Batal scan
        </button>
      ) : (
        <button
          type="button"
          disabled={tabId == null}
          onClick={() => void handleScrape()}
          className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          Scrape Halaman Ini
        </button>
      )}

      {progress && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 p-2.5 text-[11px] text-blue-800">
          Memindai halaman {progress.page}/{progress.total}...
        </div>
      )}
      <p className="-mt-1.5 text-[10px] text-slate-400">
        Halaman di-scrape otomatis berurutan di tab ini; berhenti bila tidak ada halaman berikutnya atau
        Google menampilkan CAPTCHA.
      </p>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-[11px] text-red-700">
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          className={`rounded-lg border p-2.5 text-[11px] ${
            notice.stoppedReason === 'blocked'
              ? 'border-amber-200 bg-amber-50 text-amber-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {displayedNotice}
        </div>
      )}

      {rows && (
        <section className="flex flex-col gap-2">
          <h2 className="text-xs font-bold text-slate-700">Hasil scrape ({rows.length})</h2>
          {rows.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-300 bg-white p-4 text-center text-[11px] text-slate-500">
              Tidak ada lowongan ATS terbaca di halaman ini.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {rows.map((row) => (
                <GoogleResultRow key={row.job.url} row={row} />
              ))}
            </ul>
          )}
          <p className="text-[10px] text-slate-400">
            Daftar di atas hanya hasil scrape sesi ini. Lihat seluruhnya di Dashboard.
          </p>
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="text-xs font-bold text-slate-700">Preset query dari preferensi</h2>
        {presets.length === 0 ? (
          <p className="text-[11px] text-slate-500">Memuat preset...</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {presets.map((preset) => (
              <li key={preset.id} className="rounded-lg border border-slate-200 bg-white p-2.5">
                <p className="text-xs font-semibold text-slate-800">{preset.label}</p>
                <p className="mt-0.5 break-words font-mono text-[10px] text-slate-500">{preset.query}</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => openPreset(preset)}
                    className="rounded-lg bg-blue-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                  >
                    Buka di Tab Baru
                  </button>
                  <button
                    type="button"
                    disabled={tabId == null || busy}
                    onClick={() => applyPresetHere(preset)}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Ganti Query
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="text-[10px] text-slate-400">
          Setelah halaman Google terbuka, klik Scrape Halaman Ini. Filter whitelist hanya menyimpan link ATS
          (Greenhouse, Lever, Ashby, Workable, SmartRecruiters).
        </p>
      </section>
    </div>
  );
}
