import type { LlmSettings, ProviderId } from './llm-client';

export type { LlmSettings, ProviderId };

const SETTINGS_KEY = 'careerops.settings';
const CV_KEY = 'careerops.cv';
const CV_BAK_KEY = 'careerops.cv.bak';

export interface ProviderPreset {
  id: string;
  label: string;
  provider: ProviderId;
  baseUrl: string;
  model: string;
}

export const PRESETS: ProviderPreset[] = [
  { id: 'openai', label: 'OpenAI', provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  { id: 'anthropic', label: 'Anthropic', provider: 'anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude-sonnet-5-5' },
  { id: 'gemini', label: 'Google Gemini', provider: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com', model: 'gemini-2.5-flash' },
  { id: 'openrouter', label: 'OpenRouter', provider: 'openai', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini' },
  { id: 'ollama', label: 'Ollama (lokal)', provider: 'openai', baseUrl: 'http://localhost:11434/v1', model: 'llama3.1' },
  { id: 'custom', label: 'Custom', provider: 'openai', baseUrl: '', model: '' },
];

export function isSettingsComplete(settings: LlmSettings | null): settings is LlmSettings {
  return Boolean(
    settings && settings.baseUrl.trim() && settings.model.trim() && settings.apiKey.trim(),
  );
}

export async function getSettings(): Promise<LlmSettings | null> {
  const result = await chrome.storage.local.get(SETTINGS_KEY);
  return (result[SETTINGS_KEY] as LlmSettings | undefined) ?? null;
}

export async function saveSettings(settings: LlmSettings): Promise<void> {
  await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
}

export interface SavedCv {
  markdown: string;
  savedAt: string;
}

export async function getCv(): Promise<SavedCv | null> {
  const result = await chrome.storage.local.get(CV_KEY);
  return (result[CV_KEY] as SavedCv | undefined) ?? null;
}

export async function getBackup(): Promise<SavedCv | null> {
  const result = await chrome.storage.local.get(CV_BAK_KEY);
  return (result[CV_BAK_KEY] as SavedCv | undefined) ?? null;
}

export async function saveCv(markdown: string): Promise<SavedCv> {
  const previous = await getCv();
  if (previous) {
    await chrome.storage.local.set({ [CV_BAK_KEY]: previous });
  }
  const saved: SavedCv = { markdown, savedAt: new Date().toISOString() };
  await chrome.storage.local.set({ [CV_KEY]: saved });
  return saved;
}

export async function deleteCv(): Promise<void> {
  await chrome.storage.local.remove(CV_KEY);
}
