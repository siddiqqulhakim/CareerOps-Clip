import { useState } from 'react';
import { sourceLabel } from '../../../src/core/source-labels';
import type { JobRecord, Verdict } from '../../../src/db/db';

interface Props {
  job: JobRecord;
  stale: boolean;
  triaging: boolean;
  triageDisabled: boolean;
  onTriage: (job: JobRecord) => void;
  onDismiss: (job: JobRecord, next: boolean) => void;
  onApplied: (job: JobRecord, next: boolean) => void;
}

const VERDICT_STYLE: Record<Verdict, string> = {
  PASS: 'bg-green-100 text-green-800 border-green-300',
  MARGINAL: 'bg-amber-100 text-amber-800 border-amber-300',
  FAIL: 'bg-red-100 text-red-700 border-red-300',
  SKIP: 'bg-slate-100 text-slate-600 border-slate-300',
};

function formatDate(ts?: number): string {
  if (!ts) return '';
  return new Date(ts).toLocaleDateString('id-ID', { dateStyle: 'medium' });
}

export default function JobCard({ job, stale, triaging, triageDisabled, onTriage, onDismiss, onApplied }: Props) {
  const [copied, setCopied] = useState(false);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(job.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className={`rounded-xl border bg-white p-4 shadow-sm ${job.dismissed ? 'opacity-60' : 'border-slate-200'}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <a
            href={job.url}
            target="_blank"
            rel="noreferrer"
            className="text-sm font-semibold text-blue-700 hover:underline"
          >
            {job.title}
          </a>
          <p className="text-xs text-slate-600">
            {job.company}
            {job.location ? ` · ${job.location}` : ''}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400">
            {sourceLabel(job.source)}
            {job.postedAt ? ` · ${formatDate(job.postedAt)}` : ''}
            {job.applied ? ' · Dilamar' : ''}
            {job.dismissed ? ' · Disembunyikan' : ''}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {job.triage ? (
            <span className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${VERDICT_STYLE[job.triage.verdict]}`}>
              {job.triage.verdict}
              {job.triage.score != null ? ` ${job.triage.score}/5` : ''}
            </span>
          ) : (
            <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs text-slate-500">
              Belum di-triage
            </span>
          )}
          {stale && <span className="text-[11px] text-amber-600">Basi — preferensi berubah</span>}
        </div>
      </div>

      {job.triage?.reason && <p className="mt-2 text-xs text-slate-700">{job.triage.reason}</p>}
      {job.triageError && <p className="mt-2 text-xs text-red-600">{job.triageError}</p>}

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={triaging || triageDisabled}
          onClick={() => onTriage(job)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
        >
          {triaging ? 'Menilai...' : job.triage ? 'Triage ulang' : 'Triage'}
        </button>
        <a
          href={job.url}
          target="_blank"
          rel="noreferrer"
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
        >
          Buka
        </a>
        <button
          type="button"
          onClick={() => void copyLink()}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
        >
          {copied ? 'Tersalin' : 'Salin link'}
        </button>
        <button
          type="button"
          onClick={() => onApplied(job, !job.applied)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
        >
          {job.applied ? 'Batalkan dilamar' : 'Tandai dilamar'}
        </button>
        <button
          type="button"
          onClick={() => onDismiss(job, !job.dismissed)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
        >
          {job.dismissed ? 'Tampilkan lagi' : 'Sembunyikan'}
        </button>
      </div>
    </div>
  );
}
