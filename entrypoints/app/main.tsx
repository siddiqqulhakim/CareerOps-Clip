import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './style.css';

// Remember this tab so the toolbar action can focus it instead of opening duplicates.
try {
  chrome.tabs.getCurrent((tab) => {
    if (tab?.id != null) {
      try {
        void chrome.storage.session.set({ 'careerops.appTabId': tab.id });
      } catch {
        // storage.session unavailable on very old browsers; ignore
      }
    }
  });
} catch {
  // ignore
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
