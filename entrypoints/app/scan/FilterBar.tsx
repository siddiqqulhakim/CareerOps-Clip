import type { JobFilter, SourceFilter } from '../../../src/db/db';
import { sourceLabel } from '../../../src/core/source-labels';

const OPTIONS: { value: JobFilter; label: string }[] = [
  { value: 'all', label: 'Semua (sebelum filter)' },
  { value: 'PASS_PREFERENCES', label: 'Lolos preferensi' },
  { value: 'untriaged', label: 'Belum di-triage' },
  { value: 'PASS', label: 'PASS' },
  { value: 'MARGINAL', label: 'MARGINAL' },
  { value: 'FAIL', label: 'FAIL' },
  { value: 'SKIP', label: 'SKIP' },
  { value: 'applied', label: 'Dilamar' },
  { value: 'dismissed', label: 'Disembunyikan' },
];

interface Props {
  filter: JobFilter;
  counts: Record<JobFilter, number>;
  search: string;
  canTriageAll: boolean;
  triaging: boolean;
  onFilter: (f: JobFilter) => void;
  onSearch: (s: string) => void;
  onTriageAll: () => void;
  onCancelTriage: () => void;
  /** Jumlah antrean triage (lolos preferensi + belum di-triage). */
  queueCount: number;
  /** Platform/sumber terpilih; `'all'` = semua platform. */
  source: SourceFilter;
  sourceCounts: Record<string, number>;
  onSource: (s: SourceFilter) => void;
}

export default function FilterBar({
  filter,
  counts,
  search,
  canTriageAll,
  triaging,
  onFilter,
  onSearch,
  onTriageAll,
  onCancelTriage,
  queueCount,
  source,
  sourceCounts,
  onSource,
}: Props) {
  const totalSources = Object.entries(sourceCounts).reduce((sum, [, n]) => sum + n, 0);
  const sourceKeys = Object.keys(sourceCounts).sort((a, b) => sourceLabel(a).localeCompare(sourceLabel(b)));
  // Platform yang sedang dipilih tetap tampil walau jumlahnya 0 saat ini.
  if (source !== 'all' && !sourceKeys.includes(source)) sourceKeys.unshift(source);

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={source}
          onChange={(e) => onSource(e.target.value as SourceFilter)}
          aria-label="Filter platform"
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
        >
          <option value="all">Semua platform ({totalSources})</option>
          {sourceKeys.map((s) => (
            <option key={s} value={s}>
              {sourceLabel(s)} ({sourceCounts[s] ?? 0})
            </option>
          ))}
        </select>
        <select
          value={filter}
          onChange={(e) => onFilter(e.target.value as JobFilter)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
        >
          {OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label} ({counts[o.value] ?? 0})
            </option>
          ))}
        </select>
        <input
          type="search"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          placeholder="Cari judul / perusahaan..."
          className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
        />
        {triaging ? (
          <button
            type="button"
            onClick={onCancelTriage}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            Batal triage
          </button>
        ) : (
          <button
            type="button"
            disabled={!canTriageAll}
            onClick={onTriageAll}
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            Triage semua ({queueCount})
          </button>
        )}
      </div>
      <p className="text-[11px] text-slate-500">
        Alur: scan → filter preferensi → triage. Tombol &ldquo;Triage semua&rdquo; hanya memproses lowongan
        yang lolos preferensi dan belum di-triage{source !== 'all' ? ` (platform: ${sourceLabel(source)})` : ''}.
      </p>
    </div>
  );
}
