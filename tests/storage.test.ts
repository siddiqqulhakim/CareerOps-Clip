import { beforeEach, describe, expect, it } from 'vitest';
import {
  PRESETS,
  deleteCv,
  getBackup,
  getCv,
  getSettings,
  isSettingsComplete,
  saveCv,
  saveSettings,
} from '../src/core/storage';

function installFakeChrome() {
  const data: Record<string, unknown> = {};
  const local = {
    get: async (keys?: string | string[]) => {
      if (!keys) return { ...data };
      const list = Array.isArray(keys) ? keys : [keys];
      const out: Record<string, unknown> = {};
      for (const k of list) if (k in data) out[k] = data[k];
      return out;
    },
    set: async (items: Record<string, unknown>) => {
      Object.assign(data, items);
    },
    remove: async (keys: string | string[]) => {
      for (const k of Array.isArray(keys) ? keys : [keys]) delete data[k];
    },
  };
  (globalThis as any).chrome = { storage: { local } };
  return data;
}

describe('storage settings', () => {
  let store: Record<string, unknown>;
  beforeEach(() => {
    store = installFakeChrome();
  });

  it('returns null when no settings are saved', async () => {
    await expect(getSettings()).resolves.toBeNull();
  });

  it('round-trips settings through chrome.storage.local', async () => {
    const settings = {
      provider: 'openai' as const,
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      apiKey: 'sk-test',
    };

    await saveSettings(settings);

    await expect(getSettings()).resolves.toEqual(settings);
    expect(store['careerops.settings']).toEqual(settings);
  });

  it('treats settings as incomplete when required fields are empty', () => {
    expect(isSettingsComplete(null)).toBe(false);
    expect(
      isSettingsComplete({ provider: 'openai', baseUrl: 'x', model: 'y', apiKey: '' }),
    ).toBe(false);
    expect(
      isSettingsComplete({ provider: 'openai', baseUrl: 'x', model: '', apiKey: 'k' }),
    ).toBe(false);
    expect(
      isSettingsComplete({
        provider: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        model: 'gpt-4o-mini',
        apiKey: 'sk-test',
      }),
    ).toBe(true);
  });

  it('ships presets for openai, anthropic, gemini, openrouter, ollama and custom', () => {
    const ids = PRESETS.map((p) => p.id);
    expect(ids).toEqual(['openai', 'anthropic', 'gemini', 'openrouter', 'ollama', 'custom']);
    const anthropic = PRESETS.find((p) => p.id === 'anthropic')!;
    expect(anthropic.provider).toBe('anthropic');
    expect(anthropic.model).toBe('claude-sonnet-5-5');
  });
});

describe('cv store', () => {
  let store: Record<string, unknown>;
  beforeEach(() => {
    store = installFakeChrome();
  });

  it('returns null when no cv is saved', async () => {
    await expect(getCv()).resolves.toBeNull();
  });

  it('saves cv.md and returns it with a timestamp', async () => {
    const saved = await saveCv('# CV -- Jane');

    expect(saved.markdown).toBe('# CV -- Jane');
    expect(typeof saved.savedAt).toBe('string');
    const loaded = await getCv();
    expect(loaded?.markdown).toBe('# CV -- Jane');
  });

  it('backs up the previous cv.md before overwriting', async () => {
    await saveCv('# CV -- First');
    await saveCv('# CV -- Second');

    await expect(getCv()).resolves.toMatchObject({ markdown: '# CV -- Second' });
    await expect(getBackup()).resolves.toMatchObject({ markdown: '# CV -- First' });
  });

  it('does not create a backup on the first save', async () => {
    await saveCv('# CV -- First');
    await expect(getBackup()).resolves.toBeNull();
  });

  it('deletes cv.md but keeps the backup', async () => {
    await saveCv('# CV -- First');
    await saveCv('# CV -- Second');

    await deleteCv();

    await expect(getCv()).resolves.toBeNull();
    expect(store['careerops.cv']).toBeUndefined();
  });
});
