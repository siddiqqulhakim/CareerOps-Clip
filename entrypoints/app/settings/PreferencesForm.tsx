import { useEffect, useState } from 'react';
import { buildSuggestPrompt, applySuggestion, parseSuggestion, type CvSuggestion } from '../../../src/core/cv-suggest';
import { COUNTRY_OPTIONS } from '../../../src/core/countries';
import { detectAts } from '../../../src/scrapers/ats';
import { generateBrief } from '../../../src/core/brief';
import { callLlm, type LlmSettings } from '../../../src/core/llm-client';
import {
  DEFAULT_PREFERENCES,
  getPreferences,
  isPreferencesComplete,
  savePreferences,
  type BoardSourceId,
  type EmploymentType,
  type WorkArrangement,
  type WorkPreferences,
} from '../../../src/core/preferences';
import { getCv, getSettings } from '../../../src/core/storage';
import { useStorageSync } from '../use-storage-sync';
import AtsCompanyPicker from './AtsCompanyPicker';
import SearchableMultiSelect from './SearchableMultiSelect';

const SOURCE_LABELS: { id: BoardSourceId; label: string }[] = [
  { id: 'kalibrr', label: 'Kalibrr' },
  { id: 'techinasia', label: 'Tech in Asia' },
  { id: 'remoteok', label: 'RemoteOK' },
  { id: 'remotive', label: 'Remotive' },
  { id: 'jobicy', label: 'Jobicy' },
  { id: 'himalayas', label: 'Himalayas' },
  { id: 'weworkremotely', label: 'We Work Remotely' },
  { id: 'workingnomads', label: 'Working Nomads' },
  { id: 'nodesk', label: 'NoDesk' },
  { id: 'jobspresso', label: 'Jobspresso' },
  { id: 'arbeitnow', label: 'Arbeitnow' },
  { id: 'fourdayweek', label: '4 Day Week' },
  { id: 'startupjobs', label: 'Startup Jobs' },
  { id: 'hackernews', label: 'Hacker News (Who is hiring?)' },
];

const ARRANGEMENTS: { id: WorkArrangement; label: string }[] = [
  { id: 'remote', label: 'Remote' },
  { id: 'hybrid', label: 'Hybrid' },
  { id: 'onsite', label: 'On-site' },
];

const EMPLOYMENT: { id: EmploymentType; label: string }[] = [
  { id: 'full_time', label: 'Full-time' },
  { id: 'part_time', label: 'Part-time' },
  { id: 'contract', label: 'Kontrak' },
  { id: 'temporary', label: 'Temporer' },
  { id: 'internship', label: 'Magang' },
];

type ListField =
  | 'remoteScope'
  | 'hybridCities'
  | 'targetRoles'
  | 'titleFilterPositive'
  | 'titleFilterNegative';

const CSV_FIELDS: ListField[] = ['remoteScope', 'hybridCities', 'targetRoles'];
const LINE_FIELDS: ListField[] = ['titleFilterPositive', 'titleFilterNegative'];

type SuggestScope = 'identity' | 'target';

function splitCsv(value: string): string[] {
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function splitLines(value: string): string[] {
  return value
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

function toggle<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

function rawFromPrefs(p: WorkPreferences): Record<ListField, string> {
  const out = {} as Record<ListField, string>;
  for (const f of CSV_FIELDS) out[f] = (p[f] as string[]).join(', ');
  for (const f of LINE_FIELDS) out[f] = (p[f] as string[]).join('\n');
  return out;
}

const inputClass = 'rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm';
const labelClass = 'flex flex-col gap-1 text-sm';
const labelTextClass = 'font-medium text-slate-700';

export default function PreferencesForm() {
  const [prefs, setPrefs] = useState<WorkPreferences>(DEFAULT_PREFERENCES);
  const [raw, setRaw] = useState<Record<ListField, string>>(() => rawFromPrefs(DEFAULT_PREFERENCES));
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [suggesting, setSuggesting] = useState<SuggestScope | null>(null);
  const [atsError, setAtsError] = useState('');
  const [showBrief, setShowBrief] = useState(false);
  const [canSuggest, setCanSuggest] = useState(false);

  useEffect(() => {
    (async () => {
      const [p, cv, settings] = await Promise.all([getPreferences(), getCv(), getSettings()]);
      setPrefs(p);
      setRaw(rawFromPrefs(p));
      setCanSuggest(Boolean(cv?.markdown && settings?.apiKey && settings.baseUrl && settings.model));
      setLoaded(true);
    })();
  }, []);

  // Keep preferences/CV readiness in sync when other tabs (or windows) change them.
  useStorageSync(['careerops.preferences', 'careerops.cv', 'careerops.settings'], (changed) => {
    void (async () => {
      if (changed.includes('careerops.preferences')) {
        const p = await getPreferences();
        setPrefs(p);
        setRaw(rawFromPrefs(p));
      }
      if (changed.includes('careerops.cv') || changed.includes('careerops.settings')) {
        const [cv, settings] = await Promise.all([getCv(), getSettings()]);
        setCanSuggest(Boolean(cv?.markdown && settings?.apiKey && settings.baseUrl && settings.model));
      }
    })();
  });

  function update(patch: Partial<WorkPreferences>) {
    setPrefs((p) => ({ ...p, ...patch }));
  }

  function updateScan(patch: Partial<WorkPreferences['scan']>) {
    setPrefs((p) => ({ ...p, scan: { ...p.scan, ...patch } }));
  }

  function setRawField(field: ListField, value: string) {
    setRaw((r) => ({ ...r, [field]: value }));
  }

  function commitField(field: ListField) {
    const parser = CSV_FIELDS.includes(field) ? splitCsv : splitLines;
    update({ [field]: parser(raw[field]) } as Partial<WorkPreferences>);
  }

  function commitAllFields(current: WorkPreferences, rawOverride?: Record<ListField, string>): WorkPreferences {
    const r = rawOverride ?? raw;
    const next = { ...current };
    for (const f of CSV_FIELDS) (next as any)[f] = splitCsv(r[f]);
    for (const f of LINE_FIELDS) (next as any)[f] = splitLines(r[f]);
    return next;
  }

  async function handleSave() {
    setAtsError('');
    const cleaned: WorkPreferences = {
      ...prefs,
      scan: {
        ...prefs.scan,
        atsCompanies: prefs.scan.atsCompanies
          .map((c) => ({ name: c.name.trim(), url: c.url.trim() }))
          .filter((c) => c.url || c.name),
      },
    };
    for (const c of cleaned.scan.atsCompanies) {
      if (!c.url) {
        setAtsError(`URL ATS wajib diisi untuk perusahaan: ${c.name || '(tanpa nama)'}`);
        return;
      }
      if (!detectAts(c.url)) {
        setAtsError(`URL ATS tidak dikenali — gunakan URL Greenhouse/Lever/Ashby/Workable/SmartRecruiters: ${c.url}`);
        return;
      }
    }
    const next = commitAllFields(cleaned);
    await savePreferences(next);
    setPrefs(next);
    setMessage({ kind: 'ok', text: 'Preferensi tersimpan.' });
  }

  async function handleSuggest(scope: SuggestScope) {
    setMessage(null);
    const [cv, settings] = await Promise.all([getCv(), getSettings()]);
    if (!cv?.markdown) {
      setMessage({ kind: 'error', text: 'cv.md belum ada — buat dulu di tab Preview CV.' });
      return;
    }
    if (!settings?.apiKey || !settings.baseUrl || !settings.model) {
      setMessage({ kind: 'error', text: 'Pengaturan LLM belum lengkap — isi API key dulu.' });
      return;
    }
    setSuggesting(scope);
    try {
      const reply = await callLlm(settings as LlmSettings, buildSuggestPrompt(cv.markdown));
      const full = parseSuggestion(reply);
      const scoped: CvSuggestion =
        scope === 'identity'
          ? { fullName: full.fullName, headline: full.headline }
          : { targetRoles: full.targetRoles, titleFilterPositive: full.titleFilterPositive };
      setPrefs((p) => {
        const base = commitAllFields(p);
        const next = applySuggestion(base, scoped);
        setRaw(rawFromPrefs(next));
        return next;
      });
      setMessage({
        kind: 'ok',
        text:
          scope === 'identity'
            ? 'Nama lengkap & headline terisi dari cv.md — periksa lalu klik Simpan Preferensi.'
            : 'Target role & filter judul terisi dari cv.md — periksa lalu klik Simpan Preferensi.',
      });
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'Gagal meminta saran.' });
    } finally {
      setSuggesting(null);
    }
  }

  if (!loaded) return <p className="mt-6 text-sm text-slate-500">Memuat preferensi...</p>;

  const missing = !isPreferencesComplete(commitAllFields(prefs));
  const atsCompanies = prefs.scan.atsCompanies;

  return (
    <section className="mt-8">
      <h2 className="text-lg font-bold text-slate-900">Preferensi Kerja &amp; Lokasi</h2>
      <p className="mt-1 text-sm text-slate-500">
        Preferensi ini dipakai untuk filter scan dan menilai lowongan (triage).
      </p>
      {missing && (
        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
          Belum lengkap: isi minimal <strong>Target roles</strong> agar scan &amp; triage aktif. Tanpa <code>cv.md</code>{' '}
          (dibuat di tab Preview CV), konversi CV dan saran otomatis tidak tersedia.
        </div>
      )}

      <div className="mt-4 flex flex-col gap-4 rounded-xl bg-white p-6 shadow-sm">
        {/* Identitas */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-semibold text-slate-700">Identitas</p>
            <button
              type="button"
              disabled={suggesting !== null || !canSuggest}
              title={canSuggest ? '' : 'Butuh cv.md di tab Preview CV dan pengaturan LLM lengkap'}
              onClick={() => void handleSuggest('identity')}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {suggesting === 'identity' ? 'Mengusulkan...' : 'Bantu isi dari cv.md'}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className={labelClass}>
              <span className={labelTextClass}>Nama lengkap</span>
              <input type="text" value={prefs.fullName ?? ''} onChange={(e) => update({ fullName: e.target.value })} className={inputClass} />
            </label>
            <label className={labelClass}>
              <span className={labelTextClass}>Headline</span>
              <input
                type="text"
                value={prefs.headline ?? ''}
                onChange={(e) => update({ headline: e.target.value })}
                placeholder="Senior Backend Engineer, 6 yrs"
                className={inputClass}
              />
            </label>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 p-3">
          <p className="mb-2 text-sm font-semibold text-slate-700">Work arrangement</p>
          <div className="flex flex-wrap gap-3 text-sm">
            {ARRANGEMENTS.map((a) => (
              <label key={a.id} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={prefs.workArrangements.includes(a.id)}
                  onChange={() => update({ workArrangements: toggle(prefs.workArrangements, a.id) })}
                />
                {a.label}
              </label>
            ))}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <label className={labelClass}>
              <span className={labelTextClass}>Cakupan remote (pisahkan koma)</span>
              <input
                type="text"
                value={raw.remoteScope}
                onChange={(e) => setRawField('remoteScope', e.target.value)}
                onBlur={() => commitField('remoteScope')}
                placeholder="worldwide, apac, indonesia"
                className={inputClass}
              />
            </label>
            <label className={labelClass}>
              <span className={labelTextClass}>Kota hybrid (pisahkan koma)</span>
              <input
                type="text"
                value={raw.hybridCities}
                onChange={(e) => setRawField('hybridCities', e.target.value)}
                onBlur={() => commitField('hybridCities')}
                placeholder="Jakarta, Bandung"
                className={inputClass}
              />
            </label>
            <div className={labelClass}>
              <span className={labelTextClass}>Negara terbuka (pilih satu atau lebih)</span>
              <SearchableMultiSelect
                options={COUNTRY_OPTIONS}
                value={prefs.countriesOpen}
                onChange={(next) => update({ countriesOpen: next })}
                placeholder="Cari negara... (mis. Indonesia, Singapore, APAC)"
              />
            </div>
          </div>
          <label className="mt-3 flex items-center gap-1.5 text-sm">
            <input
              type="checkbox"
              checked={prefs.relocationAllowed}
              onChange={(e) => update({ relocationAllowed: e.target.checked })}
            />
            Relokasi diizinkan
          </label>
        </div>

        {/* Kontrak */}
        <div className="rounded-lg border border-slate-200 p-3">
          <p className="mb-2 text-sm font-semibold text-slate-700">Kontrak &amp; notice period</p>
          <div className="flex flex-wrap gap-3 text-sm">
            {EMPLOYMENT.map((t) => (
              <label key={t.id} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={prefs.employmentTypes.includes(t.id)}
                  onChange={() => update({ employmentTypes: toggle(prefs.employmentTypes, t.id) })}
                />
                {t.label}
              </label>
            ))}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <label className={labelClass}>
              <span className={labelTextClass}>Notice period (hari)</span>
              <input
                type="number"
                value={prefs.noticePeriodDays}
                onChange={(e) => update({ noticePeriodDays: Number(e.target.value) || 0 })}
                className={inputClass}
              />
            </label>
            <label className={labelClass}>
              <span className={labelTextClass}>Catatan notice period</span>
              <input
                type="text"
                value={prefs.noticePeriodNote ?? ''}
                onChange={(e) => update({ noticePeriodNote: e.target.value })}
                placeholder="1 bulan"
                className={inputClass}
              />
            </label>
          </div>
        </div>

        {/* Kompensasi */}
        <div className="rounded-lg border border-slate-200 p-3">
          <p className="mb-2 text-sm font-semibold text-slate-700">Kompensasi (opsional)</p>
          <div className="grid grid-cols-2 gap-3">
            <label className={labelClass}>
              <span className={labelTextClass}>Mata uang</span>
              <input
                type="text"
                value={prefs.comp?.currency ?? ''}
                onChange={(e) =>
                  update({ comp: { ...(prefs.comp ?? { period: 'year' }), currency: e.target.value } })
                }
                placeholder="IDR / USD"
                className={inputClass}
              />
            </label>
            <label className={labelClass}>
              <span className={labelTextClass}>Periode</span>
              <select
                value={prefs.comp?.period ?? 'year'}
                onChange={(e) =>
                  update({ comp: { ...(prefs.comp ?? { period: 'year' }), period: e.target.value as 'year' | 'month' | 'hour' } })
                }
                className={inputClass}
              >
                <option value="year">per tahun</option>
                <option value="month">per bulan</option>
                <option value="hour">per jam</option>
              </select>
            </label>
            <label className={labelClass}>
              <span className={labelTextClass}>Target gaji minimal</span>
              <input
                type="number"
                value={prefs.comp?.targetMin ?? ''}
                onChange={(e) =>
                  update({ comp: { ...(prefs.comp ?? { period: 'year' }), targetMin: e.target.value ? Number(e.target.value) : undefined } })
                }
                className={inputClass}
              />
            </label>
            <label className={labelClass}>
              <span className={labelTextClass}>Target gaji maksimal</span>
              <input
                type="number"
                value={prefs.comp?.targetMax ?? ''}
                onChange={(e) =>
                  update({ comp: { ...(prefs.comp ?? { period: 'year' }), targetMax: e.target.value ? Number(e.target.value) : undefined } })
                }
                className={inputClass}
              />
            </label>
          </div>
        </div>

        {/* Target role & filter */}
        <div className="rounded-lg border border-slate-200 p-3">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-semibold text-slate-700">Target role &amp; filter judul</p>
            <button
              type="button"
              disabled={suggesting !== null || !canSuggest}
              title={canSuggest ? '' : 'Butuh cv.md di tab Preview CV dan pengaturan LLM lengkap'}
              onClick={() => void handleSuggest('target')}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {suggesting === 'target' ? 'Mengusulkan...' : 'Bantu isi dari cv.md'}
            </button>
          </div>
          <label className={labelClass}>
            <span className={labelTextClass}>Target roles (pisahkan koma) — juga jadi keyword scan</span>
            <input
              type="text"
              value={raw.targetRoles}
              onChange={(e) => setRawField('targetRoles', e.target.value)}
              onBlur={() => commitField('targetRoles')}
              placeholder="data analyst, backend engineer"
              className={inputClass}
            />
          </label>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <label className={labelClass}>
              <span className={labelTextClass}>Title filter positif (1 per baris)</span>
              <textarea
                rows={3}
                value={raw.titleFilterPositive}
                onChange={(e) => setRawField('titleFilterPositive', e.target.value)}
                onBlur={() => commitField('titleFilterPositive')}
                placeholder={'analyst\nengineer'}
                className={inputClass}
              />
            </label>
            <label className={labelClass}>
              <span className={labelTextClass}>Title filter negatif (1 per baris)</span>
              <textarea
                rows={3}
                value={raw.titleFilterNegative}
                onChange={(e) => setRawField('titleFilterNegative', e.target.value)}
                onBlur={() => commitField('titleFilterNegative')}
                placeholder={'word:intern\nword:sales'}
                className={inputClass}
              />
            </label>
          </div>
        </div>

        {/* Scan settings */}
        <div className="rounded-lg border border-slate-200 p-3">
          <p className="mb-2 text-sm font-semibold text-slate-700">Pengaturan scan</p>
          <div className="grid grid-cols-2 gap-3">
            <label className={labelClass}>
              <span className={labelTextClass}>Umur posting maksimal (hari)</span>
              <input
                type="number"
                min={0}
                value={prefs.scan.maxPostingAgeDays}
                onChange={(e) => updateScan({ maxPostingAgeDays: Number(e.target.value) || 0 })}
                className={inputClass}
              />
            </label>
            <label className={labelClass}>
              <span className={labelTextClass}>Maks posting per sumber</span>
              <input
                type="number"
                min={1}
                value={prefs.scan.maxPostingsPerSource}
                onChange={(e) => updateScan({ maxPostingsPerSource: Number(e.target.value) || 60 })}
                className={inputClass}
              />
            </label>
          </div>

          <p className="mt-3 mb-1 text-sm font-medium text-slate-700">Sumber aktif</p>
          <div className="flex flex-wrap gap-3 text-sm">
            {SOURCE_LABELS.map((s) => (
              <label key={s.id} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={prefs.scan.enabledSources.includes(s.id)}
                  onChange={() => updateScan({ enabledSources: toggle(prefs.scan.enabledSources, s.id) })}
                />
                {s.label}
              </label>
            ))}
          </div>

          <p className="mt-3 mb-1 text-sm font-medium text-slate-700">Perusahaan ATS (Greenhouse/Lever/Ashby/Workable/SmartRecruiters)</p>
          <div className="flex flex-col gap-2">
            {atsCompanies.map((c, i) => (
              <div key={i} className="flex gap-2">
                <input
                  type="text"
                  value={c.name}
                  placeholder="Nama perusahaan"
                  onChange={(e) => {
                    const next = atsCompanies.map((x, idx) => (idx === i ? { ...x, name: e.target.value } : x));
                    updateScan({ atsCompanies: next });
                  }}
                  className={`${inputClass} w-1/3`}
                />
                <input
                  type="url"
                  value={c.url}
                  placeholder="https://jobs.ashbyhq.com/company"
                  onChange={(e) => {
                    const next = atsCompanies.map((x, idx) => (idx === i ? { ...x, url: e.target.value } : x));
                    updateScan({ atsCompanies: next });
                  }}
                  className={`${inputClass} flex-1 font-mono text-xs`}
                />
                <button
                  type="button"
                  onClick={() => updateScan({ atsCompanies: atsCompanies.filter((_, idx) => idx !== i) })}
                  className="rounded-lg border border-slate-300 px-2 text-xs text-slate-500 hover:bg-slate-100"
                  title="Hapus perusahaan"
                >
                  ✕
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => updateScan({ atsCompanies: [...atsCompanies, { name: '', url: '' }] })}
              className="self-start rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              + Tambah perusahaan ATS
            </button>
            {atsError && <p className="text-xs text-red-600">{atsError}</p>}
          </div>
          <AtsCompanyPicker
            selected={atsCompanies}
            onChange={(next) => updateScan({ atsCompanies: next })}
          />
        </div>

        {message && (
          <div
            role="status"
            className={`rounded-lg p-3 text-sm ${
              message.kind === 'ok'
                ? 'border border-green-200 bg-green-50 text-green-800'
                : message.kind === 'error'
                  ? 'border border-red-200 bg-red-50 text-red-700'
                  : 'border border-blue-200 bg-blue-50 text-blue-800'
            }`}
          >
            {message.text}
          </div>
        )}

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void handleSave()}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Simpan Preferensi
          </button>
          <button
            type="button"
            onClick={() => setShowBrief((v) => !v)}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            {showBrief ? 'Sembunyikan preview _brief.md' : 'Preview _brief.md'}
          </button>
        </div>

        {showBrief && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Preview _brief.md (read-only)</p>
            <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-slate-800">
              {generateBrief(commitAllFields(prefs))}
            </pre>
          </div>
        )}
      </div>
    </section>
  );
}
