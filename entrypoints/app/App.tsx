import { useCallback, useEffect, useState } from 'react';
import CvTab from './cv/CvTab';
import { NavContext } from './nav';
import ScanTab from './scan/ScanTab';
import SettingsTab from './settings/SettingsTab';
import { APP_TABS, APP_TAB_STORAGE_KEY, hashForTab, resolveInitialTab, tabFromHash, type AppTab } from './tabs';

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('cv');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let remembered: unknown;
      try {
        const stored = await chrome.storage.local.get(APP_TAB_STORAGE_KEY);
        remembered = stored[APP_TAB_STORAGE_KEY];
      } catch {
        remembered = undefined;
      }
      if (cancelled) return;
      const initial = resolveInitialTab(window.location.hash, remembered);
      setActiveTab(initial);
      if (window.location.hash !== hashForTab(initial)) {
        window.history.replaceState(null, '', hashForTab(initial));
      }
      setReady(true);
    })();
    const onHash = () => {
      const t = tabFromHash(window.location.hash);
      if (t) setActiveTab(t);
      else if (window.location.hash) setActiveTab('cv');
    };
    window.addEventListener('hashchange', onHash);
    return () => {
      cancelled = true;
      window.removeEventListener('hashchange', onHash);
    };
  }, []);

  const goToTab = useCallback((tab: AppTab) => {
    setActiveTab(tab);
    const hash = hashForTab(tab);
    if (window.location.hash !== hash) window.location.hash = hash;
    void chrome.storage.local.set({ [APP_TAB_STORAGE_KEY]: tab }).catch(() => {});
  }, []);

  return (
    <NavContext.Provider value={{ activeTab, goToTab }}>
      <div className="flex min-h-screen flex-col">
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
          <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 px-6 py-3">
            <div>
              <h1 className="text-base font-bold text-slate-900">CareerOps Clip</h1>
              <p className="text-[11px] text-slate-500">CV → cv.md · Pengaturan LLM · Scan &amp; Triage</p>
            </div>
            <nav className="flex items-center gap-1" role="tablist" aria-label="Navigasi CareerOps Clip">
              {APP_TABS.map((t) => {
                const selected = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => goToTab(t.id)}
                    className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                      selected
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </nav>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 p-6">
          {!ready ? (
            <p className="text-sm text-slate-500">Memuat...</p>
          ) : (
            <>
              <section role="tabpanel" aria-label="Preview CV" hidden={activeTab !== 'cv'}>
                <CvTab />
              </section>
              <section role="tabpanel" aria-label="Pengaturan" hidden={activeTab !== 'settings'}>
                <SettingsTab />
              </section>
              <section role="tabpanel" aria-label="Scan & Triage" hidden={activeTab !== 'scan'}>
                <ScanTab />
              </section>
            </>
          )}
        </main>
      </div>
    </NavContext.Provider>
  );
}
