import { isGoogleSearchUrl } from '../src/core/google-url';
import { isJobStreetUrl } from '../src/core/jobstreet-url';

const APP_PAGE = 'app.html';
const APP_TAB_ID_KEY = 'careerops.appTabId';
const SIDEPANEL_PAGE = 'sidepanel.html';

/** Side Panel tersedia di tab JobStreet dan halaman hasil Google Search. */
function supportsSidePanel(url?: string): boolean {
  return isJobStreetUrl(url) || isGoogleSearchUrl(url);
}

async function openOrFocusApp(): Promise<void> {
  const appUrl = chrome.runtime.getURL(APP_PAGE);
  try {
    const stored = await chrome.storage.session.get(APP_TAB_ID_KEY);
    const tabId = stored[APP_TAB_ID_KEY];
    if (typeof tabId === 'number') {
      try {
        const tab = await chrome.tabs.update(tabId, { active: true });
        if (tab?.windowId != null) {
          await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
        }
        return;
      } catch {
        // stale tab id (tab was closed) — fall through and open a new one
      }
    }
  } catch {
    // storage.session unavailable — fall through
  }
  await chrome.tabs.create({ url: appUrl });
}

/**
 * Side Panel hanya tersedia di tab JobStreet dan Google Search. `setOptions`
 * dipakai (bukan `setPanelBehavior`) supaya side panel per-tab bisa dimatikan.
 */
async function syncSidePanelAvailability(tabId: number, url?: string): Promise<void> {
  try {
    await chrome.sidePanel.setOptions({
      tabId,
      path: SIDEPANEL_PAGE,
      enabled: supportsSidePanel(url),
    });
  } catch {
    // tab sudah hilang / side panel tidak didukung — abaikan
  }
}

export default defineBackground(() => {
  // `openPanelOnActionClick: false` wajib supaya chrome.action.onClicked tetap
  // terpicu; kalau true, Chrome membuka side panel sendiri dan listener tidak jalan.
  chrome.sidePanel
    ?.setPanelBehavior?.({ openPanelOnActionClick: false })
    .catch(() => {});

  chrome.action.onClicked.addListener((tab) => {
    if (tab?.id != null && supportsSidePanel(tab.url)) {
      // USER GESTURE MV3: chrome.sidePanel.open() harus dipanggil tanpa `await`
      // apa pun sebelumnya, atau gesture-nya hilang dan open() ditolak.
      chrome.sidePanel.open({ tabId: tab.id }).catch(() => {
        void openOrFocusApp();
      });
      return;
    }
    void openOrFocusApp();
  });

  chrome.tabs.onRemoved.addListener((tabId) => {
    void (async () => {
      try {
        const stored = await chrome.storage.session.get(APP_TAB_ID_KEY);
        if (stored[APP_TAB_ID_KEY] === tabId) {
          await chrome.storage.session.remove(APP_TAB_ID_KEY);
        }
      } catch {
        // ignore
      }
    })();
  });

  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.url === undefined) return;
    void syncSidePanelAvailability(tabId, tab.url);
  });

  chrome.tabs.onActivated.addListener(({ tabId }) => {
    void (async () => {
      try {
        const tab = await chrome.tabs.get(tabId);
        await syncSidePanelAvailability(tabId, tab.url);
      } catch {
        // ignore
      }
    })();
  });
});
