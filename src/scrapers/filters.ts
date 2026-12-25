import type { WorkPreferences } from '../core/preferences';
import type { ScrapedJob, WorkplaceType } from './types';

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchTerm(title: string, rawTerm: string): boolean {
  const term = rawTerm.trim().toLowerCase();
  if (!term) return false;
  if (term.startsWith('word:')) {
    const kw = term.slice(5).trim();
    return new RegExp(`\\b${escapeRegex(kw)}\\b`, 'i').test(title);
  }
  if (term.startsWith('stem:')) {
    const kw = term.slice(5).trim();
    return new RegExp(`\\b${escapeRegex(kw)}`, 'i').test(title);
  }
  if (/^[a-z0-9]{1,3}$/i.test(term)) {
    return new RegExp(`\\b${escapeRegex(term)}\\b`, 'i').test(title);
  }
  return title.toLowerCase().includes(term);
}

function matchEntry(title: string, entry: string): boolean {
  const parts = entry.split(' + ').map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return false;
  return parts.every((p) => matchTerm(title, p));
}

export function matchTitle(title: string, positive: string[], negative: string[]): boolean {
  const pos = positive.map((s) => s.trim()).filter(Boolean);
  if (pos.length && !pos.some((p) => matchEntry(title, p))) return false;
  const neg = negative.map((s) => s.trim()).filter(Boolean);
  if (neg.some((n) => matchEntry(title, n))) return false;
  return true;
}

const REMOTE_RE = /remote|worldwide|anywhere|work from home|\bwfh\b/i;
const HYBRID_RE = /hybrid/i;
const ONSITE_RE = /on-?site|\bwfo\b/i;

const DEFAULT_LOCATION_TERMS = [
  'indonesia',
  'jakarta',
  'bandung',
  'surabaya',
  'yogyakarta',
  'bali',
  'sea',
  'apac',
  'asia',
  'singapore',
  'malaysia',
  'kuala lumpur',
];

export function matchLocation(job: ScrapedJob, prefs: WorkPreferences): boolean {
  const loc = (job.location || '').toLowerCase();
  if (!loc || job.isRemote) return true;
  if (prefs.workArrangements.includes('remote') && REMOTE_RE.test(loc)) return true;
  const allow = [
    ...prefs.countriesOpen,
    ...prefs.hybridCities,
    ...prefs.remoteScope,
    ...DEFAULT_LOCATION_TERMS,
  ]
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (allow.some((t) => loc.includes(t))) return true;
  // Location is scored by triage; the scan filter only rejects when the user
  // configured an explicit allow region and nothing matched.
  return !(prefs.countriesOpen.length || prefs.hybridCities.length || prefs.remoteScope.length);
}

export function detectWorkplace(job: ScrapedJob): WorkplaceType | undefined {
  if (job.workplaceType) return job.workplaceType;
  if (job.isRemote) return 'remote';
  const text = `${job.title} ${job.location}`;
  if (REMOTE_RE.test(text)) return 'remote';
  if (HYBRID_RE.test(text)) return 'hybrid';
  if (ONSITE_RE.test(text)) return 'onsite';
  return undefined;
}

export function matchWorkplace(job: ScrapedJob, prefs: WorkPreferences): boolean {
  if (!prefs.workArrangements.length) return true;
  const detected = detectWorkplace(job);
  if (!detected) return true;
  return prefs.workArrangements.includes(detected);
}

export function matchEmployment(job: ScrapedJob, prefs: WorkPreferences): boolean {
  if (!prefs.employmentTypes.length) return true;
  if (!job.employmentType) return true;
  return prefs.employmentTypes.includes(job.employmentType);
}

export function matchAge(job: ScrapedJob, maxAgeDays: number, now = Date.now()): boolean {
  if (!maxAgeDays || maxAgeDays <= 0) return true;
  if (job.postedAt == null) return true;
  return now - job.postedAt <= maxAgeDays * 86400000;
}

export function applyScanFilters(jobs: ScrapedJob[], prefs: WorkPreferences, now = Date.now()): ScrapedJob[] {
  const positive = prefs.titleFilterPositive.length ? prefs.titleFilterPositive : prefs.targetRoles;
  const negative = prefs.titleFilterNegative;
  const filtered = jobs.filter((j) => matchesScanPreferences(j, prefs, now));
  return filtered.slice(0, Math.max(0, prefs.scan.maxPostingsPerSource));
}

export function matchesScanPreferences(
    job: ScrapedJob,
    prefs: WorkPreferences,
    now = Date.now(),
): boolean {
  const positive = prefs.titleFilterPositive.length ? prefs.titleFilterPositive : prefs.targetRoles;
  const negative = prefs.titleFilterNegative;
  return (
      matchTitle(job.title, positive, negative) &&
      matchLocation(job, prefs) &&
      matchWorkplace(job, prefs) &&
      matchEmployment(job, prefs) &&
      matchAge(job, prefs.scan.maxPostingAgeDays, now)
  );
}