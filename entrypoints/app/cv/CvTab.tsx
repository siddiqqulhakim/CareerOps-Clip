import { useCallback, useEffect, useRef, useState } from 'react';
import { convertCvText } from '../../../src/core/cv-ingest';
import type { LlmSettings } from '../../../src/core/llm-client';
import { ensureHostPermission } from '../../../src/core/permissions';
import { deleteCv, getCv, getSettings, isSettingsComplete, saveCv, type SavedCv } from '../../../src/core/storage';
import { useAppNav } from '../nav';
import { useStorageSync } from '../use-storage-sync';
import CvReview from './CvReview';
import CvSavedView from './CvSavedView';
import CvUploader from './CvUploader';

type View = 'input' | 'review' | 'saved';

export default function CvTab() {
  const { goToTab } = useAppNav();
  const [settings, setSettings] = useState<LlmSettings | null>(null);
  const [savedCv, setSavedCv] = useState<SavedCv | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [view, setView] = useState<View>('input');
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [seedTitle, setSeedTitle] = useState<string | undefined>();
  const [lastText, setLastText] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const viewRef = useRef<View>('input');
  viewRef.current = view;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [s, cv] = await Promise.all([getSettings(), getCv()]);
      if (cancelled) return;
      setSettings(s);
      setSavedCv(cv);
      if (cv) setView('saved');
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useStorageSync(['careerops.settings', 'careerops.cv'], (changed) => {
    void (async () => {
      if (changed.includes('careerops.settings')) {
        setSettings(await getSettings());
      }
      if (changed.includes('careerops.cv')) {
        const cv = await getCv();
        setSavedCv(cv);
        // Don't disturb an in-progress review or upload flow; only react when idle.
        if (!cv) {
          if (viewRef.current === 'saved') setView('input');
        } else if (viewRef.current === 'input' && !busy) {
          setView('saved');
        }
      }
    })();
  });

  const runConvert = useCallback(
    async (text: string, cfg: LlmSettings) => {
      setError('');
      setBusy(true);
      setLastText(text);
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const result = await convertCvText(text, cfg, controller.signal);
        if (result.kind === 'error') {
          setError(
            result.reason === 'unreadable'
              ? 'CV tidak bisa dibaca dari sumber ini. Coba tempel teks CV secara manual.'
              : 'Gagal memahami respons dari model. Coba lagi.',
          );
          return;
        }
        setDraft(result.markdown);
        setSeedTitle(result.seed?.title || undefined);
        setView('review');
      } catch (err) {
        if ((err as any)?.name === 'AbortError') {
          setError('Konversi dibatalkan.');
        } else {
          setError(err instanceof Error ? err.message : 'Terjadi kesalahan saat mengonversi CV.');
        }
      } finally {
        abortRef.current = null;
        setBusy(false);
      }
    },
    [],
  );

  function handleConvert(text: string) {
    if (!isSettingsComplete(settings)) {
      setError('Lengkapi pengaturan LLM terlebih dahulu.');
      return;
    }
    const cfg = settings;
    void (async () => {
      const granted = await ensureHostPermission(cfg.baseUrl);
      if (!granted) {
        setError(
          'Izin akses ke host provider ditolak. Buka Pengaturan, klik Simpan atau Tes Koneksi untuk memberi izin host.',
        );
        return;
      }
      await runConvert(text, cfg);
    })();
  }

  function handleCancel() {
    abortRef.current?.abort();
  }

  async function handleSave() {
    setSaving(true);
    setError('');
    try {
      const saved = await saveCv(draft);
      setSavedCv(saved);
      setView('saved');
    } catch {
      setError('Gagal menyimpan cv.md.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    await deleteCv();
    setSavedCv(null);
    setDraft('');
    setView('input');
  }

  const settingsReady = isSettingsComplete(settings);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-3">
      {!loaded ? (
        <p className="text-sm text-slate-500">Memuat...</p>
      ) : (
        <>
          {!settingsReady && view !== 'saved' && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              <p className="font-semibold">Pengaturan LLM belum lengkap.</p>
              <p className="mt-1">
                Buka{' '}
                <button
                  type="button"
                  onClick={() => goToTab('settings')}
                  className="inline-flex items-center gap-1 rounded-md px-1 text-xs font-medium text-blue-700 underline hover:text-blue-900"
                >
                  Pengaturan
                </button>{' '}
                untuk memilih provider dan memasukkan API key.
              </p>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700" role="alert">
              {error}
            </div>
          )}

          {view === 'input' && (
            <CvUploader disabled={!settingsReady} busy={busy} onConvert={handleConvert} onCancel={handleCancel} />
          )}

          {view === 'review' && (
            <CvReview
              markdown={draft}
              seedTitle={seedTitle}
              saving={saving}
              busy={busy}
              onChange={setDraft}
              onSave={() => void handleSave()}
              onRetry={() => handleConvert(lastText)}
              onBack={() => {
                setError('');
                setView(savedCv ? 'saved' : 'input');
              }}
            />
          )}

          {view === 'saved' && savedCv && (
            <CvSavedView
              markdown={savedCv.markdown}
              savedAt={savedCv.savedAt}
              onEdit={() => {
                setDraft(savedCv.markdown);
                setView('review');
              }}
              onUploadNew={() => {
                setError('');
                setDraft('');
                setView('input');
              }}
              onDelete={() => void handleDelete()}
            />
          )}

          <footer className="pt-2 text-[11px] leading-snug text-slate-400">
            API key dan cv.md disimpan lokal di browser ini (chrome.storage.local). Isi CV hanya dikirim ke provider LLM
            yang Anda pilih.
          </footer>
        </>
      )}
    </div>
  );
}
