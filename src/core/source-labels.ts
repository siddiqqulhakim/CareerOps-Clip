import type { SourceId } from './preferences';

/** Label tampilan Bahasa Indonesia/umum untuk tiap platform/sumber lowongan. */
export const SOURCE_LABELS: Record<string, string> = {
  kalibrr: 'Kalibrr',
  techinasia: 'Tech in Asia',
  remoteok: 'RemoteOK',
  remotive: 'Remotive',
  jobicy: 'Jobicy',
  himalayas: 'Himalayas',
  weworkremotely: 'We Work Remotely',
  workingnomads: 'Working Nomads',
  nodesk: 'NoDesk',
  jobspresso: 'Jobspresso',
  arbeitnow: 'Arbeitnow',
  fourdayweek: '4 Day Week',
  startupjobs: 'Startup Jobs',
  hackernews: 'Hacker News',
  greenhouse: 'Greenhouse',
  lever: 'Lever',
  ashby: 'Ashby',
  workable: 'Workable',
  smartrecruiters: 'SmartRecruiters',
  jobstreet: 'JobStreet',
  google_dork: 'Google Dork',
};

export function sourceLabel(source: SourceId | string): string {
  return SOURCE_LABELS[source] ?? source;
}
