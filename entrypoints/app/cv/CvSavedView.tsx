import { useState } from 'react';

interface Props {
  markdown: string;
  savedAt: string;
  onEdit: () => void;
  onUploadNew: () => void;
  onDelete: () => void;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
}

export default function CvSavedView({ markdown, savedAt, onEdit, onUploadNew, onDelete }: Props) {
  const [confirmDelete, setConfirmDelete] = useState(false);

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-lg border border-green-200 bg-green-50 p-3">
        <p className="text-sm font-semibold text-green-800">cv.md tersimpan</p>
        <p className="text-xs text-green-700">
          Disimpan di browser ini (chrome.storage.local) pada {formatDate(savedAt)}.
        </p>
      </div>

      <div className="rounded-lg bg-white p-3 shadow-sm">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Preview cv.md</p>
        <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-slate-800">
          {markdown}
        </pre>
      </div>

      <div className="flex flex-col gap-2">
        <button
          type="button"
          onClick={onEdit}
          className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700"
        >
          Edit
        </button>
        <button
          type="button"
          onClick={onUploadNew}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
        >
          Upload CV baru
        </button>
        {confirmDelete ? (
          <div className="rounded-lg border border-red-200 bg-red-50 p-2">
            <p className="mb-2 text-xs text-red-700">Hapus cv.md yang tersimpan? Tindakan ini tidak bisa dibatalkan.</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setConfirmDelete(false);
                  onDelete();
                }}
                className="flex-1 rounded-lg bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-700"
              >
                Ya, hapus
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
              >
                Batal
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="rounded-lg border border-red-300 bg-white px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50"
          >
            Hapus cv.md
          </button>
        )}
      </div>
    </div>
  );
}
