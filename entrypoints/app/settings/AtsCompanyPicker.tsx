import { useEffect, useMemo, useState } from 'react';
import {
  ATS_KINDS,
  atsSelectionSizeBytes,
  filterAtsCompanies,
  loadAtsCompanies,
  mergeAtsSelection,
  removeAtsSelection,
  type AtsCompanyEntry,
} from '../../../src/core/ats-registry';
import type { AtsCompany, AtsSourceId } from '../../../src/core/preferences';

/** Maks item yang dirender ke DOM per halaman hasil (dari 21.136 total). */
const VISIBLE_LIMIT = 60;
/** Batas "Pilih hasil pencarian" per klik agar tidak memilih ribuan sekaligus. */
const SEARCH_BATCH_LIMIT = 200;
/** Peringatan ukuran pilihan di chrome.storage.local. */
const STORAGE_WARN_BYTES = 1_000_000;
/** Batas aman perkiraan ukuran pilihan (chrome.storage.local ~10 MB). */
const STORAGE_MAX_BYTES = 5_000_000;
/** Perkiraan kasar: rata-rata 0,6 detik per request dengan concurrency 5. */
const CONCURRENCY = 5;

const KIND_LABELS: Record<AtsSourceId, string> = {
  greenhouse: 'Greenhouse',
  lever: 'Lever',
  ashby: 'Ashby',
  workable: 'Workable',
  smartrecruiters: 'SmartRecruiters',
};

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} detik`;
  return `${Math.round(seconds / 60)} menit`;
}

function estimateScanSeconds(count: number): number {
  return Math.ceil(count / CONCURRENCY) * 0.6;
}

export default function AtsCompanyPicker({
  selected,
  onChange,
}: {
  selected: AtsCompany[];
  onChange: (next: AtsCompany[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<AtsCompanyEntry[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [kind, setKind] = useState<AtsSourceId | 'all'>('all');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [notice, setNotice] = useState('');
  const [retryNonce, setRetryNonce] = useState(0);

  // Debounce pencarian 150 ms.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), 150);
    return () => clearTimeout(t);
  }, [query]);

  // Lazy: data 21.136 URL baru di-fetch saat picker dibuka. Dependency sengaja
  // HANYA `open` + `rows` + `retryNonce` (bukan `loading`), karena memasukkan
  // `loading` membuat cleanup effect membatalkan fetch yang baru dimulai.
  useEffect(() => {
    if (!open || rows) return;
    let cancelled = false;
    setLoading(true);
    setLoadError('');
    (async () => {
      try {
        const lists = await Promise.all(ATS_KINDS.map((k) => loadAtsCompanies(k)));
        if (!cancelled) setRows(lists.flat());
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Gagal memuat data ATS.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, rows, retryNonce]);

  const filtered = useMemo(() => {
    if (!rows) return { items: [] as AtsCompanyEntry[], total: 0 };
    return filterAtsCompanies(rows, { query: debouncedQuery, kind, limit: VISIBLE_LIMIT });
  }, [rows, debouncedQuery, kind]);

  const selectedLower = useMemo(
    () => new Set(selected.map((c) => c.url.trim().toLowerCase())),
    [selected],
  );
  const selectedBytes = atsSelectionSizeBytes(selected);

  function addCompanies(incoming: { name: string; url: string }[], addedLabel: string) {
    const next = mergeAtsSelection(selected, incoming);
    if (atsSelectionSizeBytes(next) > STORAGE_MAX_BYTES) {
      setNotice(
        'Pilihan terlalu besar untuk disimpan di chrome.storage.local (maks. ~5 MB). Persempit pilihan Anda.',
      );
      return;
    }
    const added = next.length - selected.length;
    onChange(next);
    setNotice(`${addedLabel}: ${added} perusahaan ditambahkan (total ${next.length}).`);
  }

  function toggle(item: AtsCompanyEntry) {
    if (selectedLower.has(item.url.trim().toLowerCase())) {
      onChange(removeAtsSelection(selected, [item.url]));
    } else {
      addCompanies([item], 'Dipilih');
    }
  }

  function selectVisible() {
    addCompanies(filtered.items, `Pilih hasil yang tampil (${filtered.items.length})`);
  }

  function selectMatched() {
    if (!rows) return;
    const matched = filterAtsCompanies(rows, {
      query: debouncedQuery,
      kind,
      limit: SEARCH_BATCH_LIMIT,
    });
    addCompanies(matched.items, 'Pilih hasil pencarian');
    if (matched.total > matched.items.length) {
      setNotice(
        `Dibatasi ${matched.items.length} dari ${matched.total} hasil pencarian. Persempit pencarian atau klik lagi untuk lanjut.`,
      );
    }
  }

  function selectAll() {
    if (!rows) return;
    const all = rows.filter((r) => kind === 'all' || r.kind === kind);
    const estimate = formatDuration(estimateScanSeconds(all.length));
    const ok = window.confirm(
      `Pilih SEMUA ${all.length} perusahaan ATS?\n\n` +
        `Peringatan: scan ${all.length} sumber bisa memakan waktu ± ${estimate} dan berisiko HTTP 429 ` +
        `(rate limit) dari penyedia ATS. Gunakan hanya jika Anda benar-benar membutuhkannya.`,
    );
    if (!ok) return;
    addCompanies(all, 'Pilih semua');
  }

  function clearAll() {
    if (!selected.length) return;
    const ok = window.confirm(
      `Hapus semua ${selected.length} perusahaan ATS terpilih? (Termasuk yang ditambahkan manual.)`,
    );
    if (!ok) return;
    onChange([]);
    setNotice('Semua perusahaan ATS terpilih dihapus.');
  }

  const shown = filtered.items;
  const hiddenCount = filtered.total - shown.length;

  return (
    <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold text-slate-700">
            Picker daftar ATS (Greenhouse, Lever, Ashby, Workable, SmartRecruiters)
          </p>
          <p className="text-[11px] text-slate-500">
            {selected.length} perusahaan terpilih
            {selected.length > 0 && ` · ± ${formatBytes(selectedBytes)} · estimasi scan ${formatDuration(estimateScanSeconds(selected.length))}`}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
        >
          {open ? 'Tutup picker' : 'Buka picker (21.136 URL)'}
        </button>
      </div>

      {selectedBytes > STORAGE_WARN_BYTES && (
        <p className="mt-2 rounded border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-800">
          Pilihan sangat besar (± {formatBytes(selectedBytes)}). Scan akan memanggil ribuan API dan bisa terasa
          lambat; gunakan tombol Batal scan bila perlu.
        </p>
      )}

      {open && (
        <div className="mt-3 flex flex-col gap-2">
          {loading && <p className="text-xs text-slate-500">Memuat daftar perusahaan ATS...</p>}
          {loadError && (
            <div className="flex items-center gap-2">
              <p className="text-xs text-red-600">{loadError}</p>
              <button
                type="button"
                onClick={() => setRetryNonce((n) => n + 1)}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
              >
                Coba lagi
              </button>
            </div>
          )}

          {rows && (
            <>
              <div className="flex flex-wrap gap-2">
                <select
                  value={kind}
                  onChange={(e) => setKind(e.target.value as AtsSourceId | 'all')}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                  aria-label="Filter jenis ATS"
                >
                  <option value="all">Semua jenis ATS</option>
                  {ATS_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {KIND_LABELS[k]}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Cari nama perusahaan atau URL ATS..."
                  className="min-w-[180px] flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                />
              </div>

              <p className="text-[11px] text-slate-500">
                Menampilkan {shown.length} dari {filtered.total} hasil (total {rows.length} perusahaan).{' '}
                {hiddenCount > 0 && 'Persempit pencarian untuk melihat lebih banyak.'}
              </p>

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={shown.length === 0}
                  onClick={selectVisible}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  Pilih hasil yang tampil ({shown.length})
                </button>
                <button
                  type="button"
                  disabled={filtered.total === 0}
                  onClick={selectMatched}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  Pilih hasil pencarian (maks. {SEARCH_BATCH_LIMIT})
                </button>
                <button
                  type="button"
                  onClick={selectAll}
                  className="rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-800 hover:bg-amber-100"
                >
                  Pilih semua ({kind === 'all' ? rows.length : rows.filter((r) => r.kind === kind).length})
                </button>
                <button
                  type="button"
                  disabled={selected.length === 0}
                  onClick={clearAll}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                >
                  Hapus pilihan
                </button>
              </div>

              {notice && (
                <p role="status" className="rounded border border-blue-200 bg-blue-50 p-2 text-[11px] text-blue-800">
                  {notice}
                </p>
              )}

              <ul className="max-h-72 divide-y divide-slate-100 overflow-auto rounded-lg border border-slate-200 bg-white">
                {shown.map((c) => {
                  const checked = selectedLower.has(c.url.trim().toLowerCase());
                  return (
                    <li key={c.url} className="flex items-start gap-2 px-2.5 py-1.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggle(c)}
                        className="mt-0.5"
                        aria-label={`Pilih ${c.name}`}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium text-slate-800">{c.name}</p>
                        <p className="truncate font-mono text-[10px] text-slate-500" title={c.url}>
                          {c.url}
                        </p>
                      </div>
                      <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                        {KIND_LABELS[c.kind]}
                      </span>
                    </li>
                  );
                })}
                {shown.length === 0 && (
                  <li className="px-2.5 py-3 text-center text-xs text-slate-500">Tidak ada yang cocok.</li>
                )}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}
