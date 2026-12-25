import { describe, expect, it } from 'vitest';
import { briefHash, generateBrief } from '../src/core/brief';
import { DEFAULT_PREFERENCES, type WorkPreferences } from '../src/core/preferences';

function prefs(overrides: Partial<WorkPreferences> = {}): WorkPreferences {
  return {
    ...structuredClone(DEFAULT_PREFERENCES),
    fullName: 'Alex Chen',
    headline: 'Senior Backend Engineer, 6 yrs',
    targetRoles: ['backend engineer', 'data analyst'],
    archetypes: [{ name: 'Backend Engineer', proof: 'APIs in production' }],
    proofPoints: ['Cut latency 40%'],
    hardDq: ['Requires US security clearance'],
    softRedFlags: ['On-call rotation'],
    priorityOverrideCompanies: ['Acme'],
    ...overrides,
  } as WorkPreferences;
}

describe('generateBrief', () => {
  it('starts with the candidate name and includes every template heading', () => {
    const md = generateBrief(prefs());
    expect(md.startsWith('# Alex Chen — Triage Brief')).toBe(true);
    for (const heading of [
      '## Identity',
      '## Target Archetypes',
      '## Proof Points (use exact metrics in matching)',
      '## Comp Strategy',
      '## Location Scoring',
      '## Hard DQ Criteria — instant FAIL (< 3.0)',
      '## Quick Scoring Guide',
      '## Soft Red Flags (−0.5 each, additive)',
      '## Priority Override List — always return PASS regardless of score',
    ]) {
      expect(md).toContain(heading);
    }
  });

  it('falls back to Kandidat when fullName is empty', () => {
    expect(generateBrief(prefs({ fullName: '' })).startsWith('# Kandidat — Triage Brief')).toBe(true);
  });

  it('renders archetype table rows and list items', () => {
    const md = generateBrief(prefs());
    expect(md).toContain('| 1 | **Backend Engineer** | APIs in production |');
    expect(md).toContain('- Cut latency 40%');
    expect(md).toContain('- Requires US security clearance');
    expect(md).toContain('- On-call rotation');
    expect(md).toContain('- Acme');
  });

  it('renders the comp target range without any hard floor line', () => {
    const md = generateBrief(prefs({ comp: { targetMin: 15000000, targetMax: 25000000, currency: 'IDR', period: 'month' } }));
    expect(md).toContain('~15000000–25000000 IDR');
    expect(md).not.toContain('Hard floor');
    expect(generateBrief(prefs({ comp: undefined }))).not.toContain('Hard floor');
  });

  it('includes notice period and location scoring lines, without timezone', () => {
    const md = generateBrief(
      prefs({
        noticePeriodDays: 30,
        noticePeriodNote: '1 bulan',
        workArrangements: ['remote', 'hybrid'],
        remoteScope: ['worldwide'],
        countriesOpen: ['Indonesia'],
        hybridCities: ['Jakarta'],
      }),
    );
    expect(md).toContain('Notice period: 30 days');
    expect(md).toContain('Jakarta');
    expect(md).toContain('Indonesia');
    expect(md).toContain('language.output = id');
    expect(md.toLowerCase()).not.toContain('timezone');
  });
});

describe('briefHash', () => {
  it('is stable and changes when triage-relevant content changes', () => {
    const a = briefHash(prefs());
    const b = briefHash(prefs());
    expect(a).toBe(b);
    expect(a.length).toBeGreaterThan(8);
    expect(briefHash(prefs({ proofPoints: ['Different proof'] }))).not.toBe(a);
  });

  it('does not change when only scan limits change', () => {
    const a = briefHash(prefs());
    const b = briefHash(
      prefs({
        scan: { ...DEFAULT_PREFERENCES.scan, maxPostingsPerSource: 999, maxPostingAgeDays: 1 },
      }),
    );
    expect(b).toBe(a);
  });
});
