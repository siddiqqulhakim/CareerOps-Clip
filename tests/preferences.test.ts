import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_PREFERENCES,
  getPreferences,
  isPreferencesComplete,
  savePreferences,
} from '../src/core/preferences';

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

describe('preferences', () => {
  let store: Record<string, unknown>;
  beforeEach(() => {
    store = installFakeChrome();
  });

  it('returns defaults when nothing is saved', async () => {
    const prefs = await getPreferences();
    expect(prefs).not.toHaveProperty('timezone');
    expect(prefs).not.toHaveProperty('timezoneOffsetLabel');
    expect(prefs).not.toHaveProperty('maxTimezoneOverlapHours');
    expect(prefs.noticePeriodDays).toBe(30);
    expect(prefs.workArrangements).toContain('remote');
    expect(prefs.scan.maxPostingAgeDays).toBe(30);
    expect(prefs.scan.maxPostingsPerSource).toBe(60);
    expect(prefs.scan.enabledSources).toEqual([
      'kalibrr',
      'techinasia',
      'remoteok',
      'remotive',
      'jobicy',
      'himalayas',
      'weworkremotely',
      'workingnomads',
    ]);
  });

  it('round-trips preferences through chrome.storage.local', async () => {
    const prefs = {
      ...DEFAULT_PREFERENCES,
      targetRoles: ['data analyst'],
      scan: {
        ...DEFAULT_PREFERENCES.scan,
        atsCompanies: [{ name: 'Linear', url: 'https://jobs.ashbyhq.com/linear' }],
      },
    };
    await savePreferences(prefs);
    const loaded = await getPreferences();
    expect(loaded.targetRoles).toEqual(['data analyst']);
    expect(loaded.scan.atsCompanies).toEqual([{ name: 'Linear', url: 'https://jobs.ashbyhq.com/linear' }]);
    expect(store['careerops.preferences']).toBeDefined();
  });

  it('merges partial stored scan settings over defaults', async () => {
    store['careerops.preferences'] = { scan: { maxPostingAgeDays: 7 } };
    const prefs = await getPreferences();
    expect(prefs.scan.maxPostingAgeDays).toBe(7);
    expect(prefs.scan.maxPostingsPerSource).toBe(60);
    expect(prefs.scan.enabledSources).toHaveLength(8);
  });

  it('reports completeness based on targetRoles', () => {
    expect(isPreferencesComplete({ ...DEFAULT_PREFERENCES, targetRoles: [] })).toBe(false);
    expect(isPreferencesComplete({ ...DEFAULT_PREFERENCES, targetRoles: ['data analyst'] })).toBe(true);
  });
});
