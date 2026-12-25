import { useEffect, useState } from 'react';
import { testConnection, type LlmSettings, type ProviderId } from '../../../src/core/llm-client';
import { ensureHostPermission } from '../../../src/core/permissions';
import { PRESETS, getSettings, saveSettings } from '../../../src/core/storage';
import { useAppNav } from '../nav';
import { useStorageSync } from '../use-storage-sync';
import PreferencesForm from './PreferencesForm';

const PROVIDER_OPTIONS: { value: ProviderId; label: string }[] = [
  { value: 'openai', label: 'OpenAI-compatible' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'gemini', label: 'Google Gemini' },
];

export default function SettingsTab() {
  const { goToTab } = useAppNav();
  const [presetId, setPresetId] = useState('openai');
  const [provider, setProvider] = useState<ProviderId>('openai');
  const [baseUrl, setBaseUrl] = useState(PRESETS[0]?.baseUrl ?? '');
  const [model, setModel] = useState(PRESETS[0]?.model ?? '');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    (async () => {
      const saved = await getSettings();
      if (saved) {
        const preset = PRESETS.find(
          (p) => p.provider === saved.provider && p.baseUrl === saved.baseUrl && p.model === saved.model,
        );
        setPresetId(preset?.id ?? 'custom');
        setProvider(saved.provider);
        setBaseUrl(saved.baseUrl);
        setModel(saved.model);
        setApiKey(saved.apiKey);
      }
      setLoaded(true);
    })();
  }, []);

  // If settings change from another tab/window, update the form fields.
  useStorageSync(['careerops.settings'], () => {
    void (async () => {
      const saved = await getSettings();
      if (!saved) return;
      const preset = PRESETS.find(
        (p) => p.provider === saved.provider && p.baseUrl === saved.baseUrl && p.model === saved.model,
      );
      setPresetId(preset?.id ?? 'custom');
      setProvider(saved.provider);
      setBaseUrl(saved.baseUrl);
      setModel(saved.model);
      setApiKey(saved.apiKey);
    })();
  });

  function applyPreset(id: string) {
    setPresetId(id);
    setMessage(null);
    const preset = PRESETS.find((p) => p.id === id);
    if (!preset) return;
    if (id === 'custom') {
      setBaseUrl('');
      setModel('');
      return;
    }
    setProvider(preset.provider);
    setBaseUrl(preset.baseUrl);
    setModel(preset.model);
  }

  function currentSettings(): LlmSettings {
    return { provider, baseUrl: baseUrl.trim(), model: model.trim(), apiKey: apiKey.trim() };
  }

  async function handleSave() {
    const cfg = currentSettings();
    if (!cfg.baseUrl || !cfg.model || !cfg.apiKey) {
      setMessage({ kind: 'error', text: 'Base URL, Model, dan API Key wajib diisi.' });
      return;
    }
    const granted = await ensureHostPermission(cfg.baseUrl);
    if (!granted) {
      setMessage({
        kind: 'error',
        text: 'Izin akses ke host provider ditolak. Ekstensi membutuhkan izin untuk menghubungi endpoint tersebut.',
      });
      return;
    }
    await saveSettings(cfg);
    setMessage({ kind: 'ok', text: 'Pengaturan tersimpan.' });
  }

  async function handleTest() {
    const cfg = currentSettings();
    if (!cfg.baseUrl || !cfg.model) {
      setMessage({ kind: 'error', text: 'Isi Base URL dan Model terlebih dahulu.' });
      return;
    }
    setTesting(true);
    setMessage({ kind: 'info', text: 'Menguji koneksi...' });
    const granted = await ensureHostPermission(cfg.baseUrl);
    if (!granted) {
      setTesting(false);
      setMessage({
        kind: 'error',
        text: 'Izin akses ke host provider ditolak. Ekstensi membutuhkan izin untuk menghubungi endpoint tersebut.',
      });
      return;
    }
    const result = await testConnection(cfg);
    setTesting(false);
    if (result.ok) {
      setMessage({ kind: 'ok', text: 'Koneksi berhasil! Provider merespons dengan baik.' });
    } else {
      setMessage({ kind: 'error', text: `Koneksi gagal: ${result.error}` });
    }
  }

  if (!loaded) return <p className="text-sm text-slate-500">Memuat...</p>;

  return (
    <div className="mx-auto max-w-xl">
      <h2 className="text-lg font-bold text-slate-900">Pengaturan CareerOps Clip</h2>
      <p className="mt-1 text-sm text-slate-500">
        Konfigurasi provider LLM (BYOK). API key disimpan lokal di browser ini dan hanya dikirim ke endpoint provider
        yang Anda pilih.
      </p>

      <div className="mt-4 flex flex-col gap-4 rounded-xl bg-white p-6 shadow-sm">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-slate-700">Provider</span>
          <select
            value={provider}
            onChange={(e) => setProvider(e.target.value as ProviderId)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2"
          >
            {PROVIDER_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-slate-700">Preset</span>
          <select
            value={presetId}
            onChange={(e) => applyPreset(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2"
          >
            {PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          <span className="text-xs text-slate-500">Memilih preset akan mengisi Provider, Base URL, dan Model.</span>
        </label>

        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-slate-700">Base URL</span>
          <input
            type="url"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="https://api.openai.com/v1"
            className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
          />
        </label>

        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-slate-700">Model</span>
          <input
            type="text"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="gpt-4o-mini"
            className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
          />
        </label>

        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-slate-700">API Key</span>
          <div className="flex gap-2">
            <input
              type={showKey ? 'text' : 'password'}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="sk-..."
              autoComplete="off"
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
            />
            <button
              type="button"
              onClick={() => setShowKey((v) => !v)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              {showKey ? 'Sembunyikan' : 'Tampilkan'}
            </button>
          </div>
        </label>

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
            Simpan
          </button>
          <button
            type="button"
            disabled={testing}
            onClick={() => void handleTest()}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            {testing ? 'Menguji...' : 'Tes Koneksi'}
          </button>
          <button
            type="button"
            onClick={() => goToTab('cv')}
            className="ml-auto rounded-lg px-4 py-2 text-sm font-medium text-slate-500 hover:bg-slate-100"
          >
            Buka Preview CV
          </button>
        </div>
      </div>

      <PreferencesForm />
    </div>
  );
}
