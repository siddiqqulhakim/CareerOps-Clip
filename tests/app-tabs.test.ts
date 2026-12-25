import { describe, expect, it } from 'vitest';
import { hashForTab, resolveInitialTab, tabFromHash } from '../entrypoints/app/tabs';

describe('app tabs', () => {
  it('maps known hashes to tabs', () => {
    expect(tabFromHash('#/cv')).toBeNull();
    expect(tabFromHash('#/pengaturan')).toBe('settings');
    expect(tabFromHash('#/settings')).toBe('settings');
    expect(tabFromHash('#/scan')).toBe('scan');
    expect(tabFromHash('#/unknown')).toBeNull();
    expect(tabFromHash('')).toBeNull();
  });

  it('produces hash per tab', () => {
    expect(hashForTab('cv')).toBe('#/cv');
    expect(hashForTab('settings')).toBe('#/pengaturan');
    expect(hashForTab('scan')).toBe('#/scan');
  });

  it('resolves initial tab: hash wins, then remembered, then default', () => {
    expect(resolveInitialTab('#/scan', 'settings')).toBe('scan');
    expect(resolveInitialTab('#/cv', 'settings')).toBe('settings');
    expect(resolveInitialTab('', 'scan')).toBe('scan');
    expect(resolveInitialTab('', 'bogus')).toBe('cv');
    expect(resolveInitialTab('', undefined)).toBe('cv');
  });
});
