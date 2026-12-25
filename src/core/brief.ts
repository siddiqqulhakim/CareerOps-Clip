import type { WorkPreferences } from './preferences';

function bullets(items: string[], fallback = '- (belum diisi)'): string {
  const clean = items.map((s) => s.trim()).filter(Boolean);
  if (!clean.length) return fallback;
  return clean.map((s) => `- ${s}`).join('\n');
}

function locationScoring(prefs: WorkPreferences): string {
  const lines: string[] = [];
  if (prefs.workArrangements.includes('remote')) {
    const scope = prefs.remoteScope.length ? prefs.remoteScope.join(', ') : 'worldwide';
    lines.push(`- Fully remote (${scope}) → **5.0**`);
  }
  if (prefs.workArrangements.includes('hybrid')) {
    const cities = prefs.hybridCities.length ? ` (${prefs.hybridCities.join(', ')})` : '';
    lines.push(`- Hybrid${cities} → **4.0–5.0**`);
  }
  if (prefs.workArrangements.includes('onsite')) {
    lines.push('- On-site → **3.0** bila lokal, lebih rendah bila butuh relokasi');
  }
  if (!lines.length) lines.push('- (work arrangement belum diisi)');
  if (prefs.countriesOpen.length) lines.push(`- Negara terbuka: ${prefs.countriesOpen.join(', ')}`);
  if (prefs.relocationAllowed) lines.push('- Relokasi diizinkan');
  return lines.join('\n');
}

function compStrategy(prefs: WorkPreferences): string {
  const comp = prefs.comp;
  const lines: string[] = ['| Target | Requirement |', '|--------|-------------|'];
  if (comp && (comp.targetMin != null || comp.targetMax != null)) {
    const cur = comp.currency ? ` ${comp.currency}` : '';
    const range =
      comp.targetMin != null && comp.targetMax != null
        ? `${comp.targetMin}–${comp.targetMax}${cur}`
        : `${comp.targetMin ?? comp.targetMax}${cur}`;
    lines.push(`| ~${range} | per ${comp.period} |`);
  } else {
    lines.push('| (belum diisi) | — |');
  }
  return lines.join('\n');
}

export function generateBrief(prefs: WorkPreferences): string {
  const name = (prefs.fullName ?? '').trim() || 'Kandidat';
  const outputLang = prefs.languages.includes('id') ? 'id' : 'en';
  const archetypeRows = prefs.archetypes
    .map((a, i) => `| ${i + 1} | **${a.name}** | ${a.proof} |`)
    .join('\n');
  const identityLines: string[] = [];
  const identityHead = [prefs.headline, prefs.currentRole].filter(Boolean).join(' — ');
  identityLines.push(identityHead || name);
  if (prefs.targetRoles.length) identityLines.push(`Target roles: ${prefs.targetRoles.join(', ')}`);
  identityLines.push(`Notice period: ${prefs.noticePeriodDays} days${prefs.noticePeriodNote ? ` (${prefs.noticePeriodNote})` : ''}`);
  identityLines.push(
    `Employment types: ${prefs.employmentTypes.length ? prefs.employmentTypes.join(', ') : 'semua'}`,
  );

  return [
    `# ${name} — Triage Brief`,
    '',
    '## Identity',
    identityLines.join('\n'),
    '',
    '## Target Archetypes',
    '| # | Archetype | What they buy (your proof) |',
    '|---|-----------|----------------------------|',
    archetypeRows || '| 1 | (belum diisi) | — |',
    '',
    '## Proof Points (use exact metrics in matching)',
    bullets(prefs.proofPoints),
    '',
    '## Comp Strategy',
    compStrategy(prefs),
    '',
    '## Location Scoring',
    locationScoring(prefs),
    '',
    '## Hard DQ Criteria — instant FAIL (< 3.0)',
    bullets(prefs.hardDq, '- (tidak ada hard DQ terdefinisi)'),
    '',
    '## Quick Scoring Guide',
    `Bands relative to triage_threshold (default 3.5, floor 3.0). Pass threshold: ${Math.max(3.0, prefs.triageThreshold ?? 3.5)}.`,
    '',
    '| Score | Verdict | What it means |',
    '|-------|---------|---------------|',
    '| ≥ threshold (default 3.5) | **PASS** | Clears the bar |',
    '| 3.0 – (threshold − 0.1) | **MARGINAL** | Borderline |',
    '| < 3.0 | **FAIL** | Does not clear the bar |',
    '',
    'Weights: Archetype fit 35%, Comp 25%, Location 25%, CV match 15%; Soft red flags −0.5 each.',
    '',
    '## Soft Red Flags (−0.5 each, additive)',
    bullets(prefs.softRedFlags, '- (tidak ada)'),
    '',
    '## Priority Override List — always return PASS regardless of score',
    bullets(prefs.priorityOverrideCompanies, '- (tidak ada)'),
    '',
    `Output language for human-facing reason field: language.output = ${outputLang}.`,
    '',
  ].join('\n');
}

export function briefHash(prefs: WorkPreferences): string {
  const text = generateBrief(prefs);
  // FNV-1a 64-bit via BigInt
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < text.length; i++) {
    hash ^= BigInt(text.charCodeAt(i));
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, '0');
}
