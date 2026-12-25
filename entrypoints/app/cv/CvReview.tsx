import { useState } from 'react';

interface Props {
  markdown: string;
  seedTitle?: string;
  saving: boolean;
  busy: boolean;
  onChange: (markdown: string) => void;
  onSave: () => void;
  onRetry: () => void;
  onBack: () => void;
}

export default function CvReview({
  markdown,
  seedTitle,
  saving,
  busy,
  onChange,
  onSave,
  onRetry,
  onBack,
}: Props) {
  const [confirmRetry, setConfirmRetry] = useState(false);

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-lg bg-white p-3 shadow-sm">
        <p className="text-sm font-semibold text-slate-800">Review hasil cv.md</p>
        <p className="text-xs text-slate-500">
          Periksa dan edit markdown di bawah. Tidak ada yang disimpan sebelum Anda klik Simpan.
        </p>
        {seedTitle && (
          <p className="mt-1 text-xs text-slate-600">
            Target role (dari CV): <span className="font-medium">{seedTitle}</span>
          </p>
        )}
      </div>

      <textarea
        value={markdown}
        onChange={(e) => onChange(e.target.value)}
        rows={18}
        spellCheck={false}
        className="w-full resize-y rounded-lg border border-slate-300 bg-white p-3 font-mono text-xs leading-relaxed focus:border-blue-500 focus:outline-none"
      />

      <div className="flex flex-col gap-2">
        <button
          type="button"
          disabled={saving || !markdown.trim()}
          onClick={onSave}
          className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          {saving ? 'Menyimpan...' : 'Simpan cv.md'}
        </button>
        <div className="flex gap-2">
          {confirmRetry ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setConfirmRetry(false);
                  onRetry();
                }}
                className="flex-1 rounded-lg bg-amber-600 px-3 py-2 text-sm font-medium text-white hover:bg-amber-700 disabled:opacity-50"
              >
                Ya, konversi ulang
              </button>
              <button
                type="button"
                onClick={() => setConfirmRetry(false)}
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
              >
                Batal
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmRetry(true)}
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                Konversi Ulang
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={onBack}
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                Batal
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
