import { useCallback, useEffect, useState } from 'react';
import { briefHash } from '../../src/core/brief';
import { isGoogleSearchUrl } from '../../src/core/google-url';
import { isJobStreetUrl } from '../../src/core/jobstreet-url';
import { scanOpenJobStreetTab } from '../../src/core/jobstreet-tab-scan';
import { getPreferences } from '../../src/core/preferences';
import { matchesScanPreferences } from '../../src/scrapers/filters';
import type { ScrapedJob } from '../../src/scrapers/types';
import GoogleDorkPanel from './GoogleDorkPanel';

/** Kunci yang dipantau tab app.html#/scan untuk refetch otomatis. */
const JOBS_UPDATED_KEY = 'careerops.jobs.updatedAt';

interface Notice {
  modeLabel: string;
  dataSource: string;
  found: number;
  added: number;
  updated: number;
}

interface ResultRow {
  job: ScrapedJob;
  isNew: boolean;
  passes: boolean;
}

function modeLabelOf(mode: string): string {
  if (mode === 'detail') return 'detail lowongan';
  if (mode === 'search') return 'pencarian';
  return 'tidak dikenali';
}

function dataSourceLabelOf(source: string): string {
  if (source === 'redux') return 'data halaman';
  if (source === 'dom') return 'HTML halaman';
  return 'tidak ada';
}

function JobRow({ row }: { row: ResultRow }) {
  const { job, isNew, passes } = row;
  const arrangement = job.workplaceType ?? (job.isRemote ? 'remote' : undefined);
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
      <p className="mt-0.5 text-xs text-slate-600">{job.company}</p>
      <p className="text-xs text-slate-500">{job.location || 'Lokasi tidak disebutkan'}</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-1">
        <span
          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
            isNew ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'
          }`}
        >
          {isNew ? 'Baru' : 'Sudah ada'}
        </span>
        {arrangement && (
          <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
            {arrangement}
          </span>
        )}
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

export default function App() {
  const [tabId, setTabId] = useState<number | null>(null);
  const [tabUrl, setTabUrl] = useState('');
  const [googleTabId, setGoogleTabId] = useState<number | null>(null);
  const [rows, setRows] = useState<ResultRow[] | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const refreshTab = useCallback(async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      const url = tab?.url ?? '';
      setTabUrl(url);
      setTabId(isJobStreetUrl(url) ? tab?.id ?? null : null);
      setGoogleTabId(isGoogleSearchUrl(url) ? tab?.id ?? null : null);
    } catch {
      setTabUrl('');
      setTabId(null);
      setGoogleTabId(null);
    }
  }, []);

  useEffect(() => {
    void refreshTab();
  }, [refreshTab]);

  useEffect(() => {
    const onActivated = () => void refreshTab();
    const onUpdated = (_id: number, info: { url?: string }) => {
      if (info.url) void refreshTab();
    };
    chrome.tabs.onActivated.addListener(onActivated);
    chrome.tabs.onUpdated.addListener(onUpdated);
    return () => {
      chrome.tabs.onActivated.removeListener(onActivated);
      chrome.tabs.onUpdated.removeListener(onUpdated);
    };
  }, [refreshTab]);

  async function handleScrape() {
    setError('');
    setBusy(true);
    try {
      const [prefs, tab] = await Promise.all([
        getPreferences(),
        chrome.tabs.query({ active: true, lastFocusedWindow: true }),
      ]);
      const url = tab[0]?.url ?? '';
      if (!isJobStreetUrl(url)) {
        throw new Error(
          'Tab aktif bukan halaman JobStreet. Buka id.jobstreet.com lalu klik ikon CareerOps Clip lagi.',
        );
      }
      const res = await scanOpenJobStreetTab({
        predicate: (job) => matchesScanPreferences(job, prefs),
        prefsHash: briefHash(prefs),
      });
      const summary: Notice = {
        modeLabel: modeLabelOf(res.mode),
        dataSource: dataSourceLabelOf(res.dataSource),
        found: res.found,
        added: res.added,
        updated: res.updated,
      };
      setNotice(summary);
      // PENTING: baru tandai "baru" setelah notice dihitung, karena res.added
      // hanya memberi total — bukan job mana yang baru.
      const newUrls = new Set(res.jobs.slice(0, res.added).map((j) => j.url));
      setRows(
        res.jobs.map((job) => ({
          job,
          isNew: res.added > 0 && newUrls.has(job.url),
          passes: matchesScanPreferences(job, prefs),
        })),
      );
      try {
        await chrome.storage.local.set({ [JOBS_UPDATED_KEY]: Date.now() });
      } catch {
        // storage.local tidak tersedia — abaikan
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Scrape JobStreet gagal.');
    } finally {
      setBusy(false);
    }
  }

  function openDashboard() {
    const base = chrome.runtime.getURL('app.html');
    void chrome.tabs.create({ url: `${base}#/scan` });
  }

  const modeLabel = tabUrl.includes('/job/') || tabUrl.includes('jobId=') ? 'detail lowongan' : 'pencarian';

  if (isGoogleSearchUrl(tabUrl)) {
    return <GoogleDorkPanel tabId={googleTabId} tabUrl={tabUrl} onOpenDashboard={openDashboard} />;
  }

  return (
    <div className="flex min-h-screen flex-col gap-3 p-3">
      <header className="flex items-start justify-between gap-2">
        <div>
          <h1 className="text-sm font-bold text-slate-900">CareerOps — JobStreet</h1>
          <p className="text-[11px] text-slate-500">Scrape lowongan dari halaman JobStreet yang terbuka.</p>
        </div>
        <button
          type="button"
          onClick={openDashboard}
          className="shrink-0 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
        >
          Buka Dashboard
        </button>
      </header>

      <section className="rounded-lg border border-slate-200 bg-white p-2.5 text-[11px] text-slate-600">
        {tabId != null ? (
          <>
            <p>
              Tab aktif: <span className="font-semibold text-slate-800">{modeLabel}</span>
            </p>
            <p className="truncate text-slate-400" title={tabUrl}>
              {tabUrl}
            </p>
          </>
        ) : (
          <p className="text-amber-700">
            Tab aktif bukan halaman JobStreet. Buka id.jobstreet.com (pencarian atau detail lowongan) lalu
            klik ikon CareerOps Clip untuk membuka panel ini.
          </p>
        )}
      </section>

      <button
        type="button"
        disabled={busy || tabId == null}
        onClick={() => void handleScrape()}
        className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
      >
        {busy ? 'Memindai...' : 'Scrape JobStreet'}
      </button>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-[11px] text-red-700">
          {error}
        </div>
      )}

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-[11px] text-emerald-800">
          Mode {notice.modeLabel} ({notice.dataSource}) — {notice.found} ditemukan, {notice.added} baru,{' '}
          {notice.updated} diperbarui.
        </div>
      )}

      {rows && (
        <section className="flex flex-col gap-2">
          <h2 className="text-xs font-bold text-slate-700">Hasil scrape ({rows.length})</h2>
          {rows.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-300 bg-white p-4 text-center text-[11px] text-slate-500">
              Tidak ada lowongan terbaca di halaman ini.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {rows.map((row) => (
                <JobRow key={row.job.url} row={row} />
              ))}
            </ul>
          )}
          <p className="text-[10px] text-slate-400">
            Daftar di atas hanya hasil scrape sesi ini. Lihat seluruhnya di Dashboard.
          </p>
        </section>
      )}
    </div>
  );
}
