import path from 'node:path';
import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

// Daftar perusahaan ATS (per jenis) di `data/ats-companies/` di-copy sebagai
// public asset ekstensi secara LAZY oleh picker (`fetch(getURL(...))`), tidak
// dibundel ke JS awal. `all.json` (gabungan 1,9 MB) sengaja tidak di-copy.
const ATS_ASSET_KINDS = ['greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters'] as const;

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  hooks: {
    'build:publicAssets': (wxt, files) => {
      for (const kind of ATS_ASSET_KINDS) {
        files.push({
          absoluteSrc: path.resolve(wxt.config.root, 'data', 'ats-companies', `${kind}.json`),
          relativeDest: `ats-companies/${kind}.json`,
        });
      }
    },
  },
  vite: () => ({
    plugins: [tailwindcss()],
  }),
  manifest: {
    name: 'CareerOps Clip',
    description:
      'Chrome Extension untuk CareerOps: konversi CV PDF ke cv.md dan (segera) scoring lowongan Indonesia.',
    // 'sidePanel' juga ditambahkan otomatis oleh WXT karena ada entrypoint
    // sidepanel/, tapi ditulis eksplisit supaya niatnya jelas.
    // `side_panel.default_path` TIDAK ditulis di sini: WXT menghasilkannya dari
    // entrypoints/sidepanel/index.html.
    permissions: ['storage', 'tabs', 'scripting', 'sidePanel'],
    host_permissions: [
      'https://api.openai.com/*',
      'https://api.anthropic.com/*',
      'https://generativelanguage.googleapis.com/*',
      'https://openrouter.ai/*',
      'http://localhost/*',
      'http://127.0.0.1/*',
      'https://www.kalibrr.com/*',
      'https://*.kalibrr.com/*',
      'https://www.techinasia.com/*',
      'https://static.techinasia.com/*',
      'https://*.algolia.net/*',
      'https://remoteok.com/*',
      'https://remotive.com/*',
      'https://jobicy.com/*',
      'https://himalayas.app/*',
      'https://weworkremotely.com/*',
      'https://www.workingnomads.com/*',
      'https://boards-api.greenhouse.io/*',
      'https://boards-api.eu.greenhouse.io/*',
      'https://api.lever.co/*',
      'https://api.eu.lever.co/*',
      'https://api.ashbyhq.com/*',
      'https://nodesk.co/*',
      'https://jobspresso.co/*',
      'https://www.arbeitnow.com/*',
      'https://4dayweek.io/*',
      'https://startup.jobs/*',
      'https://hn.algolia.com/*',
      'https://apply.workable.com/*',
      'https://api.smartrecruiters.com/*',
      'https://*.jobstreet.com/*',
      'https://www.google.com/*',
    ],
    optional_host_permissions: ['https://*/*', 'http://*/*'],
    action: {
      default_title: 'Buka CareerOps Clip',
    },
    options_ui: {
      page: 'app.html',
      open_in_tab: true,
    },
  },
});
