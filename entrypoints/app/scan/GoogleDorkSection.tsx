import { useEffect, useState } from 'react';
import { buildGoogleDorkQueries, type GoogleDorkPreset } from '../../../src/core/google-dork';
import type { WorkPreferences } from '../../../src/core/preferences';

export default function GoogleDorkSection({ prefs }: { prefs: WorkPreferences | null }) {
  const [presets, setPresets] = useState<GoogleDorkPreset[]>([]);

  useEffect(() => {
    if (!prefs) return;
    setPresets(buildGoogleDorkQueries(prefs));
  }, [prefs]);

  if (!prefs) return null;

  function openInGoogle(preset: GoogleDorkPreset) {
    void chrome.tabs.create({ url: preset.searchUrl });
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-2">
        <h3 className="text-sm font-semibold text-slate-800">Google Dork (Remote Global)</h3>
        <p className="text-xs text-slate-500">
          Cari lowongan ATS global lewat Google Search. Buka query di tab baru, lalu klik ikon ekstensi CareerOps
          Clip untuk scrape hasilnya dari Side Panel.
        </p>
      </div>
      <ul className="flex flex-col gap-2">
        {presets.map((preset) => (
          <li key={preset.id} className="rounded-lg border border-slate-200 p-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-800">{preset.label}</p>
                <p className="mt-0.5 break-words font-mono text-[10px] text-slate-500">{preset.query}</p>
              </div>
              <button
                type="button"
                onClick={() => openInGoogle(preset)}
                className="shrink-0 rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Buka di Google
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
