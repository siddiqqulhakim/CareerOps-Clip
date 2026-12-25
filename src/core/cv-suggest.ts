import type { WorkPreferences } from './preferences';

export type CvSuggestion = Partial<
  Pick<
    WorkPreferences,
    'fullName' | 'headline' | 'targetRoles' | 'titleFilterPositive' | 'archetypes' | 'proofPoints' | 'hardDq' | 'softRedFlags'
  >
>;

export function buildSuggestPrompt(cv: string): { system: string; user: string } {
  const system = [
    'You extract job-search preferences from a CV. Return ONLY a JSON object (no markdown fences, no prose) with this exact shape:',
    '{"fullName": string, "headline": string, "targetRoles": string[], "titleFilterPositive": string[], "archetypes": [{"name": string, "proof": string}], "proofPoints": string[], "hardDq": string[], "softRedFlags": string[]}',
    '- fullName: the candidate full name as written in the CV title/header.',
    '- headline: a short one-line professional headline (role + years), e.g. "Senior Backend Engineer, 6 yrs".',
    '- targetRoles: 2-5 realistic job titles this candidate should target, lowercase.',
    '- titleFilterPositive: 2-6 short keywords/phrases that appear in job titles matching this candidate, lowercase (e.g. "data analyst", "analyst", "backend engineer").',
    '- archetypes: 1-3 role archetypes with a one-line proof from the CV.',
    '- proofPoints: up to 5 quantified achievements copied faithfully from the CV (never invent numbers).',
    '- hardDq: likely hard disqualifiers (e.g. clearance, location, licensure) inferred cautiously; usually [].',
    '- softRedFlags: up to 3 role characteristics that would lower fit; usually [].',
    'Never invent facts that are not in the CV.',
  ].join('\n');
  const user = ['Extract preferences from the CV below.', '', '<cv_text>', cv, '</cv_text>'].join('\n');
  return { system, user };
}

export function parseSuggestion(reply: string): CvSuggestion {
  const start = reply.indexOf('{');
  if (start === -1) return {};
  let depth = 0;
  let end = -1;
  for (let i = start; i < reply.length; i++) {
    const ch = reply[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  if (end === -1) return {};
  try {
    const parsed = JSON.parse(reply.slice(start, end + 1));
    if (!parsed || typeof parsed !== 'object') return {};
    const out: CvSuggestion = {};
    if (typeof parsed.fullName === 'string' && parsed.fullName.trim()) out.fullName = parsed.fullName.trim();
    if (typeof parsed.headline === 'string' && parsed.headline.trim()) out.headline = parsed.headline.trim();
    if (Array.isArray(parsed.targetRoles)) out.targetRoles = parsed.targetRoles.map(String).filter(Boolean);
    if (Array.isArray(parsed.titleFilterPositive)) {
      out.titleFilterPositive = parsed.titleFilterPositive.map(String).map((s: string) => s.trim()).filter(Boolean);
    }
    if (Array.isArray(parsed.archetypes)) {
      out.archetypes = parsed.archetypes
        .filter((a: any) => a && typeof a.name === 'string')
        .map((a: any) => ({ name: String(a.name), proof: String(a.proof ?? '') }));
    }
    if (Array.isArray(parsed.proofPoints)) out.proofPoints = parsed.proofPoints.map(String).filter(Boolean);
    if (Array.isArray(parsed.hardDq)) out.hardDq = parsed.hardDq.map(String).filter(Boolean);
    if (Array.isArray(parsed.softRedFlags)) out.softRedFlags = parsed.softRedFlags.map(String).filter(Boolean);
    return out;
  } catch {
    return {};
  }
}

export function applySuggestion(prefs: WorkPreferences, suggestion: CvSuggestion): WorkPreferences {
  return {
    ...prefs,
    fullName: prefs.fullName?.trim() ? prefs.fullName : (suggestion.fullName ?? prefs.fullName),
    headline: prefs.headline?.trim() ? prefs.headline : (suggestion.headline ?? prefs.headline),
    targetRoles: prefs.targetRoles.length ? prefs.targetRoles : (suggestion.targetRoles ?? prefs.targetRoles),
    titleFilterPositive: prefs.titleFilterPositive.length
      ? prefs.titleFilterPositive
      : (suggestion.titleFilterPositive ?? prefs.titleFilterPositive),
    archetypes: prefs.archetypes.length ? prefs.archetypes : (suggestion.archetypes ?? prefs.archetypes),
    proofPoints: prefs.proofPoints.length ? prefs.proofPoints : (suggestion.proofPoints ?? prefs.proofPoints),
    hardDq: prefs.hardDq.length ? prefs.hardDq : (suggestion.hardDq ?? prefs.hardDq),
    softRedFlags: prefs.softRedFlags.length ? prefs.softRedFlags : (suggestion.softRedFlags ?? prefs.softRedFlags),
  };
}
