import type { ScanRun } from '../../../src/db/db';

function formatTime(ts: number): string {
  return new Date(ts).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
}

export default function ScanSummary({ run, live }: { run: ScanRun | null; live: Record<string, string> }) {
  const liveEntries = Object.entries(live);
  if (!run && liveEntries.length === 0) return null;
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-sm font-semibold text-slate-800">Ringkasan scan terakhir</p>
      {run && (
        <p className="text-xs text-slate-500">
          {formatTime(run.startedAt)} — {run.totalFetched} ditemukan, {run.totalAdded} ditambahkan
        </p>
      )}
      {liveEntries.length > 0 && (
        <ul className="mt-2 space-y-1 text-xs text-blue-700">
          {liveEntries.map(([source, text]) => (
            <li key={source}>
              {source}: {text}
            </li>
          ))}
        </ul>
      )}
      {run && (
        <ul className="mt-2 space-y-1 text-xs">
          {Object.entries(run.perSource).map(([source, info]) => (
            <li key={source} className={info.error ? 'text-red-600' : 'text-slate-600'}>
              <span className="font-medium">{source}</span>: {info.error ? `error — ${info.error}` : `${info.fetched} ditemukan, ${info.added} ditambah`}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
