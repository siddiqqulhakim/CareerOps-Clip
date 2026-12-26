import { describe, expect, it } from 'vitest';
import { SOURCE_LABELS, sourceLabel } from '../src/core/source-labels';

describe('sourceLabel', () => {
  it('labels google_dork as Google Dork', () => {
    expect(sourceLabel('google_dork')).toBe('Google Dork');
    expect(sourceLabel('jobstreet')).toBe('JobStreet');
    expect(sourceLabel('kalibrr')).toBe('Kalibrr');
  });

  it('falls back to the raw id for unknown sources', () => {
    expect(sourceLabel('some_new_source')).toBe('some_new_source');
    expect(Object.keys(SOURCE_LABELS)).toContain('smartrecruiters');
  });
});
