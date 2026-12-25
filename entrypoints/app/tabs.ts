export type AppTab = 'cv' | 'settings' | 'scan';

export const APP_TABS: { id: AppTab; label: string; hash: string }[] = [
  { id: 'cv', label: 'Preview CV', hash: '#/cv' },
  { id: 'settings', label: 'Pengaturan', hash: '#/pengaturan' },
  { id: 'scan', label: 'Scan & Triage', hash: '#/scan' },
];

export const DEFAULT_TAB: AppTab = 'cv';
export const APP_TAB_STORAGE_KEY = 'careerops.app.tab';

export function tabFromHash(hash: string): AppTab | null {
  const clean = hash.trim().toLowerCase();
  if (!clean || clean === '#' || clean === '#/' || clean === '#/cv' || clean === '#/preview-cv') return null;
  if (clean === '#/pengaturan' || clean === '#/settings' || clean === '#/options') return 'settings';
  if (clean === '#/scan' || clean === '#/triage') return 'scan';
  return null;
}

export function hashForTab(tab: AppTab): string {
  return APP_TABS.find((t) => t.id === tab)?.hash ?? '#/cv';
}

export function isAppTab(value: unknown): value is AppTab {
  return value === 'cv' || value === 'settings' || value === 'scan';
}

export function resolveInitialTab(hash: string, remembered: unknown): AppTab {
  return tabFromHash(hash) ?? (isAppTab(remembered) ? remembered : DEFAULT_TAB);
}
