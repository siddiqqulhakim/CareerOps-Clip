import { useRef, useState } from 'react';
import { extractTextFromPdf } from '../../../src/core/pdf-text';
import { hasUsableText } from '../../../src/core/cv-parser';

interface Props {
  disabled: boolean;
  busy: boolean;
  onConvert: (text: string) => void;
  onCancel: () => void;
}

type Tab = 'pdf' | 'paste';

export default function CvUploader({ disabled, busy, onConvert, onCancel }: Props) {
  const [tab, setTab] = useState<Tab>('pdf');
  const [pdfText, setPdfText] = useState('');
  const [pdfName, setPdfName] = useState('');
  const [pdfError, setPdfError] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [pasted, setPasted] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setPdfError('');
    setPdfText('');
    setPdfName(file.name);
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setPdfError('File harus berformat PDF.');
      return;
    }
    setExtracting(true);
    try {
      const buffer = await file.arrayBuffer();
      const text = await extractTextFromPdf(buffer);
      if (!hasUsableText(text)) {
        setPdfError('CV tidak bisa dibaca dari PDF ini (kemungkinan hasil scan). Coba tempel teks CV secara manual.');
        return;
      }
      setPdfText(text);
    } catch {
      setPdfError('Gagal membaca file PDF. Pastikan file tidak rusak dan bukan PDF terenkripsi.');
    } finally {
      setExtracting(false);
    }
  }

  const activeText = tab === 'pdf' ? pdfText : pasted;
  const canConvert = !disabled && !busy && !extracting && hasUsableText(activeText);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex rounded-lg bg-slate-200 p-1 text-sm">
        <button
          type="button"
          onClick={() => setTab('pdf')}
          className={`flex-1 rounded-md px-3 py-1.5 font-medium ${tab === 'pdf' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
        >
          Unggah PDF
        </button>
        <button
          type="button"
          onClick={() => setTab('paste')}
          className={`flex-1 rounded-md px-3 py-1.5 font-medium ${tab === 'paste' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
        >
          Tempel Teks CV
        </button>
      </div>

      {tab === 'pdf' ? (
        <div>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              void handleFile(e.dataTransfer.files?.[0]);
            }}
            onClick={() => inputRef.current?.click()}
            className={`cursor-pointer rounded-xl border-2 border-dashed p-6 text-center text-sm transition ${
              dragOver ? 'border-blue-500 bg-blue-50' : 'border-slate-300 bg-white hover:border-slate-400'
            }`}
          >
            <div className="mb-1 text-2xl" aria-hidden>
              📄
            </div>
            {extracting ? (
              <p className="text-slate-600">Membaca PDF...</p>
            ) : pdfName ? (
              <>
                <p className="font-medium text-slate-800">{pdfName}</p>
                <p className="text-xs text-slate-500">Klik atau seret file lain untuk mengganti</p>
              </>
            ) : (
              <>
                <p className="font-medium text-slate-800">Klik untuk pilih PDF</p>
                <p className="text-xs text-slate-500">atau seret & lepas file CV (PDF) di sini</p>
              </>
            )}
          </div>
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(e) => {
              void handleFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          {pdfText && !pdfError && (
            <p className="mt-2 text-xs text-green-700">
              Teks terekstrak: {pdfText.length.toLocaleString('id-ID')} karakter
            </p>
          )}
          {pdfError && <p className="mt-2 text-xs text-red-600">{pdfError}</p>}
        </div>
      ) : (
        <textarea
          value={pasted}
          onChange={(e) => setPasted(e.target.value)}
          rows={12}
          placeholder="Tempel teks CV Anda di sini..."
          className="w-full resize-y rounded-lg border border-slate-300 bg-white p-3 text-sm focus:border-blue-500 focus:outline-none"
        />
      )}

      <div className="flex gap-2">
        <button
          type="button"
          disabled={!canConvert}
          onClick={() => onConvert(activeText)}
          className="flex-1 rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          Konversi ke cv.md
        </button>
        {busy && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            Batal
          </button>
        )}
      </div>

      {busy && (
        <div className="flex items-center gap-2 rounded-lg bg-blue-50 p-3 text-sm text-blue-800">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
          Mengonversi CV dengan LLM...
        </div>
      )}
    </div>
  );
}
