export type WorkArrangement = 'remote' | 'hybrid' | 'onsite';

export type EmploymentType = 'full_time' | 'part_time' | 'contract' | 'temporary' | 'internship';

export type SourceId =
  | 'kalibrr'
  | 'techinasia'
  | 'remoteok'
  | 'remotive'
  | 'jobicy'
  | 'himalayas'
  | 'weworkremotely'
  | 'workingnomads'
  | 'nodesk'
  | 'jobspresso'
  | 'arbeitnow'
  | 'fourdayweek'
  | 'startupjobs'
  | 'hackernews'
  | 'greenhouse'
  | 'lever'
  | 'ashby'
  | 'workable'
  | 'smartrecruiters'
  | 'jobstreet'
  | 'google_dork';

export type AtsSourceId = 'greenhouse' | 'lever' | 'ashby' | 'workable' | 'smartrecruiters';
export type TabSourceId = 'jobstreet' | 'google_dork';
export type BoardSourceId = Exclude<SourceId, AtsSourceId | TabSourceId>;

export interface AtsCompany {
  name: string;
  url: string;
}

export interface WorkPreferences {
  fullName?: string;
  headline?: string;
  currentRole?: string;

  workArrangements: WorkArrangement[];
  remoteScope: string[];
  countriesOpen: string[];
  relocationAllowed: boolean;
  hybridCities: string[];

  employmentTypes: EmploymentType[];
  noticePeriodDays: number;
  noticePeriodNote?: string;

  comp?: {
    currency?: string;
    targetMin?: number;
    targetMax?: number;
    period: 'year' | 'month' | 'hour';
  };

  targetRoles: string[];
  titleFilterPositive: string[];
  titleFilterNegative: string[];
  archetypes: { name: string; proof: string }[];
  proofPoints: string[];
  hardDq: string[];
  softRedFlags: string[];
  priorityOverrideCompanies: string[];
  languages: string[];
  triageThreshold?: number;

  scan: {
    maxPostingAgeDays: number;
    maxPostingsPerSource: number;
    enabledSources: BoardSourceId[];
    atsCompanies: AtsCompany[];
  };
}

export const DEFAULT_PREFERENCES: WorkPreferences = {
  workArrangements: ['remote'],
  remoteScope: ['worldwide'],
  countriesOpen: [],
  relocationAllowed: false,
  hybridCities: [],
  employmentTypes: ['full_time'],
  noticePeriodDays: 30,
  targetRoles: [],
  titleFilterPositive: [],
  titleFilterNegative: [],
  archetypes: [],
  proofPoints: [],
  hardDq: [],
  softRedFlags: [],
  priorityOverrideCompanies: [],
  languages: ['id', 'en'],
  triageThreshold: 3.5,
  scan: {
    maxPostingAgeDays: 30,
    maxPostingsPerSource: 60,
    enabledSources: [
      'kalibrr',
      'techinasia',
      'remoteok',
      'remotive',
      'jobicy',
      'himalayas',
      'weworkremotely',
      'workingnomads',
    ],
    atsCompanies: [],
  },
};

const PREFERENCES_KEY = 'careerops.preferences';

function mergePreferences(stored: Partial<WorkPreferences> | undefined): WorkPreferences {
  if (!stored) return structuredClone(DEFAULT_PREFERENCES);
  const scan = {
    ...DEFAULT_PREFERENCES.scan,
    ...(stored.scan ?? {}),
    ...(stored.scan?.atsCompanies !== undefined ? { atsCompanies: stored.scan.atsCompanies } : {}),
  };
  return {
    ...structuredClone(DEFAULT_PREFERENCES),
    ...stored,
    scan,
  };
}

export async function getPreferences(): Promise<WorkPreferences> {
  const result = await chrome.storage.local.get(PREFERENCES_KEY);
  return mergePreferences(result[PREFERENCES_KEY] as Partial<WorkPreferences> | undefined);
}

export async function savePreferences(prefs: WorkPreferences): Promise<void> {
  await chrome.storage.local.set({ [PREFERENCES_KEY]: prefs });
}

export function isPreferencesComplete(prefs: WorkPreferences): boolean {
  return prefs.targetRoles.length > 0;
}
