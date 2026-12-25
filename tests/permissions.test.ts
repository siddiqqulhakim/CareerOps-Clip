import { afterEach, describe, expect, it, vi } from 'vitest';
import { ensureHostPermission, hostPatternForUrl } from '../src/core/permissions';

describe('hostPatternForUrl', () => {
  it('builds an https origin pattern from a base URL', () => {
    expect(hostPatternForUrl('https://gateway.yupi.ai.id')).toBe('https://gateway.yupi.ai.id/*');
    expect(hostPatternForUrl('https://gateway.yupi.ai.id/v1/messages')).toBe(
      'https://gateway.yupi.ai.id/*',
    );
  });

  it('keeps the port for local providers', () => {
    expect(hostPatternForUrl('http://localhost:11434/v1')).toBe('http://localhost:11434/*');
  });

  it('returns null for an invalid URL', () => {
    expect(hostPatternForUrl('not a url')).toBeNull();
    expect(hostPatternForUrl('')).toBeNull();
  });
});

describe('ensureHostPermission', () => {
  afterEach(() => {
    delete (globalThis as any).chrome;
  });

  it('requests the origin permission directly and returns true when granted', async () => {
    const request = vi.fn().mockResolvedValue(true);
    (globalThis as any).chrome = { permissions: { request } };

    await expect(ensureHostPermission('https://gateway.yupi.ai.id')).resolves.toBe(true);
    expect(request).toHaveBeenCalledWith({ origins: ['https://gateway.yupi.ai.id/*'] });
  });

  it('returns false when the user denies the permission', async () => {
    (globalThis as any).chrome = { permissions: { request: vi.fn().mockResolvedValue(false) } };

    await expect(ensureHostPermission('https://gateway.yupi.ai.id')).resolves.toBe(false);
  });

  it('returns false for an invalid URL', async () => {
    (globalThis as any).chrome = { permissions: { request: vi.fn() } };

    await expect(ensureHostPermission('nope')).resolves.toBe(false);
  });

  it('returns false when the permissions API is unavailable', async () => {
    (globalThis as any).chrome = {};

    await expect(ensureHostPermission('https://gateway.yupi.ai.id')).resolves.toBe(false);
  });
});
