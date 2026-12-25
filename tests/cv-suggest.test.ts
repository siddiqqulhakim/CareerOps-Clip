import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFERENCES, type WorkPreferences } from '../src/core/preferences';
import { applySuggestion, buildSuggestPrompt, parseSuggestion } from '../src/core/cv-suggest';

function prefs(overrides: Partial<WorkPreferences> = {}): WorkPreferences {
  return { ...structuredClone(DEFAULT_PREFERENCES), ...overrides };
}

describe('cv-suggest', () => {
  it('builds a prompt containing the CV and asking for JSON', () => {
    const { system, user } = buildSuggestPrompt('# CV -- Alex\nData analyst');
    expect(system.toLowerCase()).toContain('json');
    expect(system).toContain('targetRoles');
    expect(user).toContain('Data analyst');
  });

  it('parses a JSON block from the reply and tolerates prose around it', () => {
    const reply =
      'Here you go:\n```json\n{"targetRoles":["data analyst"],"archetypes":[{"name":"Analyst","proof":"SQL"}],"proofPoints":["Cut churn 10%"],"hardDq":["Clearance"],"softRedFlags":["On-call"]}\n```';
    const s = parseSuggestion(reply);
    expect(s.targetRoles).toEqual(['data analyst']);
    expect(s.archetypes).toEqual([{ name: 'Analyst', proof: 'SQL' }]);
    expect(s.proofPoints).toEqual(['Cut churn 10%']);
  });

  it('returns {} for malformed replies', () => {
    expect(parseSuggestion('no json here')).toEqual({});
    expect(parseSuggestion('{bad json}')).toEqual({});
  });

  it('fills only empty fields and keeps existing values', () => {
    const existing = prefs({ targetRoles: ['x'], proofPoints: [] });
    const merged = applySuggestion(existing, {
      targetRoles: ['y'],
      proofPoints: ['New proof'],
      hardDq: ['DQ'],
    });
    expect(merged.targetRoles).toEqual(['x']);
    expect(merged.proofPoints).toEqual(['New proof']);
    expect(merged.hardDq).toEqual(['DQ']);
  });

  it('also suggests fullName, headline and titleFilterPositive', () => {
    const { system } = buildSuggestPrompt('# CV -- Alex\nData analyst');
    expect(system).toContain('fullName');
    expect(system).toContain('headline');
    expect(system).toContain('titleFilterPositive');

    const s = parseSuggestion(
      '{"fullName":"Alex Chen","headline":"Data Analyst, 4 yrs","targetRoles":["data analyst"],"titleFilterPositive":["analyst","data analyst"]}',
    );
    expect(s.fullName).toBe('Alex Chen');
    expect(s.headline).toBe('Data Analyst, 4 yrs');
    expect(s.titleFilterPositive).toEqual(['analyst', 'data analyst']);
  });

  it('fills empty fullName/headline/titleFilterPositive but keeps existing ones', () => {
    const existing = prefs({ fullName: 'Keep Me', headline: '', titleFilterPositive: [] });
    const merged = applySuggestion(existing, {
      fullName: 'Other',
      headline: 'Suggested headline',
      titleFilterPositive: ['analyst'],
    });
    expect(merged.fullName).toBe('Keep Me');
    expect(merged.headline).toBe('Suggested headline');
    expect(merged.titleFilterPositive).toEqual(['analyst']);
  });
});
