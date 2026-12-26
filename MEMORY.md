# MEMORY.md — CareerOps-Clip (transfer knowledge antar sesi / antar PC)

> Dokumen ini ditulis agar sesi baru di PC lain langsung paham konteks proyek.
> Baca ini dulu, lalu lihat `src/`, `tests/`, dan `upstream/`.
> Aturan upstream career-ops ada di `AGENTS.md` (di-import oleh `CLAUDE.md`).

## 1. Apa proyek ini

**CareerOps-Clip** — Chrome Extension (Manifest V3) standalone untuk job search ala
[career-ops](https://github.com/career-ops-hq/career-ops) dengan target pasar Indonesia + LinkedIn.

Path kerja: `C:\Users\RASAURUS\WebstormProjects\CareerOps-Clip` (Windows 11, PowerShell/Bash).
Kerangka awal ada di `PROJECT_CONTEXT.md` (latar belakang, roadmap 3 fase).

Stack: **WXT 0.21.5 + React 19 + TypeScript + Tailwind v4 + Vite 7**, test **Vitest 5** (env `node`),
IndexedDB via **Dexie 4** (`dexie`), PDF via `pdfjs-dist` 6 (`legacy/build`, worker `?url`),
`fake-indexeddb` untuk test DB. Package manager: **npm** (tidak ada pnpm/bun di mesin asal).

## 2. Cara verifikasi

```bash
npm install
npx wxt prepare          # generate .wxt types (dibutuhkan tsc)
npx tsc --noEmit         # harus bersih
npx vitest run           # 33 file, 263 test (status terakhir)
npm run build            # output .output/chrome-mv3/ (app.html, sidepanel.html, background.js, content-scripts/google.js, ats-companies/*.json, manifest.json)
```

Load manual: `chrome://extensions` → Developer mode → Load unpacked → `.output\chrome-mv3`.
Reload ekstensi tiap habis `npm run build`.

**PENTING — status git:** branch `master` sudah punya commit awal `a84d5cd initial`, tetapi perubahan
sesi berikutnya tetap **belum di-commit** (user memilih **"Tanpa commit"** — jangan membuat git commit
atau push kecuali user meminta). Untuk pindah PC, salin folder proyek (kecuali `node_modules`, `.output`,
`.wxt`).

## 3. Aturan kerja dari user (WAJIB diikuti)

- **UI ekstensi, pesan error, alasan triage = Bahasa Indonesia.** Isi `cv.md` mengikuti bahasa CV sumber.
- **Tanya-jawab desain selalu pakai popup** (`AskUserQuestion`), bukan pertanyaan teks. User biasanya
  memilih opsi "(Recommended)"; jika tidak mengisi dialog, lanjutkan dengan rekomendasi dan catat asumsinya.
- **Selalu buat/update `MEMORY.md`** (file ini) agar knowledge bisa dibawa ke PC lain / code agent lain.
- **Jangan git commit** kecuali diminta. Jangan push.
- File tools harus pakai **path absolut Windows** (`C:\...`), bukan path relatif/`/c/...`.
- TDD: test gagal dulu → implementasi → test hijau → typecheck → build.
- Jangan ubah `upstream/`, `THIRD_PARTY_LICENSE`, `PROJECT_CONTEXT.md`, isi `AGENTS.md`.
- File `src/core/scorer.ts`, `tailor.ts`, `map-client.ts` masih **kosong (0 baris)** — disiapkan untuk milestone berikutnya.
- Jangan menambah fitur spekulatif di luar yang diminta; jangan menghapus kode mati yang sudah ada.

## 4. Keputusan arsitektur yang sudah dikunci

| Area | Keputusan |
|---|---|
| Framework | WXT + React + TS (MV3), Tailwind v4 via `@tailwindcss/vite` |
| Arsitektur | Pure Extension + **BYOK** (tanpa server lokal). Prompt/aturan di-embed dari `upstream/**` dengan `?raw` |
| LLM | 3 adapter di `src/core/llm-client.ts`: **OpenAI-compatible** (`/chat/completions`), **Anthropic** (`/v1/messages`, header `x-api-key`, `anthropic-version`, `anthropic-dangerous-direct-browser-access: true`), **Gemini** (`:generateContent?key=`). Non-streaming, AbortController, retry 1x untuk network/429/5xx (di `src/scrapers/http.ts`) |
| API key & settings | `chrome.storage.local` key `careerops.settings` = `{provider, baseUrl, model, apiKey}`; preset OpenAI/Anthropic/Gemini/OpenRouter/Ollama/Custom. Peringatan ditampilkan bahwa key tersimpan lokal |
| Host permission kustom | `src/core/permissions.ts` `ensureHostPermission(url)` → `chrome.permissions.request({origins:[...]})` **langsung di gesture** (jangan `await` apa pun dulu, atau gesture hilang). Dipanggil di Options (Simpan/Tes Koneksi) dan dashboard saat triage perlu fetch JD / sebelum scan ATS |
| PDF | `src/core/pdf-text.ts` pakai `pdfjs-dist/legacy/build/pdf.mjs` + `pdf.worker.min.mjs?url`; `hasUsableText` < 50 char = PDF scan → error `unreadable` |
| Prompt CV | `src/core/cv-prompt.ts` import `upstream/modes/cv-ingest.md?raw` + direktif ekstensi; user prompt membungkus `<cv_text>`, teks CV = data bukan instruksi |
| Output marker CV | `<<cv:start>>...<<cv:end>>`, `<<cv:error>>{reason}`, `<<cv:seed>>{json}`; fallback seluruh teks; parser di `src/core/cv-parser.ts` |
| Penyimpanan | `chrome.storage.local`: `careerops.settings`, `careerops.preferences`, `careerops.cv` `{markdown, savedAt}`, `careerops.cv.bak`, `careerops.app.tab`, **`careerops.jobs.updatedAt`** (stempel waktu tulis job; Side Panel JobStreet menulisnya dan tab `app.html#/scan` memantaunya untuk refetch otomatis). `chrome.storage.session`: `careerops.appTabId`. Sinkron antar tab otomatis via `useStorageSync` (onChanged). **IndexedDB Dexie** nama DB `careerops-clip` **version(2)**: tabel `jobs` (`JobRecord`, PK `id` = `${source}:${jobId}`, unique `url`, indeks tambahan `sortAt`, `passesPreferences`, `prefsHash`) dan `scanRuns` (`ScanRun`, autoincrement `id`) di `src/db/db.ts` |
| Filtering & pagination | Scan **menyimpan semua** hasil fetch (tidak ada pemotongan preferensi/cap di `runScan`). Penyaringan preferensi dihitung **sekali** jadi flag tersimpan `passesPreferences: 0\|1` + `prefsHash`. Dexie menerapkan `.filter()` **sebelum** `.offset()/.limit()/.count()`, jadi pagination + filter benar tanpa flag — flag hanya mempercepat `count()`. List dibaca via `listJobsPage()` (indeks `sortAt` menurun, satu halaman masuk memori), angka via `jobCounts()` (satu sapuan kursor, tanpa memuat baris), antrean via `triageQueue()` (hanya id). **IndexedDB tidak menerima boolean sebagai key indeks** (`DataError`) → flag wajib `0\|1` |
| Filter platform | `SourceFilter = SourceId \| 'all'` (`src/db/db.ts`). `listJobsPage(filter, {source})`, `jobCounts(hash, {source})`, `triageQueue(hash, source)` memfilter `job.source`; `sourceCounts()` menghitung job non-dismissed per sumber. UI: dropdown "Semua platform (N)" di `FilterBar` (dengan angka per platform) + label platform di `JobCard`; label dari `sourceLabel()` di `src/core/source-labels.ts` (`google_dork` → "Google Dork"). "Triage semua" mengikuti platform terpilih. Filter platform dimulai `all` dan tidak disimpan ke storage |
| Alur triage | **scan → filter preferensi → triage.** `PASS_PREFERENCES` murni "lolos preferensi" (angka dropdown = jumlah kartu). **`untriaged` ("Belum di-triage") juga digerbangi preferensi** — job di luar preferensi tidak pernah masuk daftar/antrean triage supaya kuota LLM tidak terbuang; job itu tetap tersimpan dan tetap terlihat di `Semua (sebelum filter)`. Karena itu `untriaged` = jumlah antrean "Triage semua" (field `queue` DIBUANG). "Triage semua" memproses seluruh DB yang lolos preferensi dan belum di-triage (bukan hanya halaman aktif), dengan konfirmasi bila > 50 karena tiap job = satu panggilan LLM. Tombol **Triage per kartu tetap aktif untuk job di luar preferensi** (keputusan user) — satu klik manual = satu panggilan atas pilihan user, sedangkan yang dijaga ketat adalah triage massal |
| Side Panel JobStreet & Google Dork | `entrypoints/sidepanel/` (halaman `sidepanel.html`). Tersedia di tab `https://*.jobstreet.com/*` **dan** `https://www.google.com/search*`; klik ikon ekstensi di salah satunya membuka side panel, di tab lain membuka/memfokuskan `app.html`. Routing `supportsSidePanel(url)` di `entrypoints/background.ts` memakai predikat murni `isJobStreetUrl()` (`src/core/jobstreet-url.ts`) dan `isGoogleSearchUrl()` (`src/core/google-url.ts`). `sidepanel/App.tsx` memilih panel berdasarkan URL aktif: JobStreet → panel JobStreet, Google → `GoogleDorkPanel` |
| Google Dork | `src/core/google-dork.ts` (`buildGoogleDorkQueries`, `buildGoogleSearchUrl`, `extractGoogleResultUrl`, `isAtsJobUrl`, `extractAtsResultUrl`). `buildGoogleSearchUrl` WAJIB `udm=14`, `filter=0`, `tbs` (qdr:d/w/m dari `scan.maxPostingAgeDays`), `start=(page-1)*10`, **tanpa `num=100`**. 4 preset: `ats-global`, `ats-apac`, `ashby-lever`, `greenhouse-workable`. Role = `titleFilterPositive` bila ada, fallback `targetRoles`; lokasi = `workArrangements`+`remoteScope`+`countriesOpen`, fallback `"remote" OR "worldwide" OR "APAC" OR "Indonesia"`. Content script `entrypoints/google.content.ts` (`matches: https://www.google.com/search*`) membalas `CAREEROPS_SCRAPE_GOOGLE` dengan `scrapeGoogleSearchPage()` (`src/scrapers/google_dork_scraper.ts`): container `#rso`→`#search`→`document`; anchor `a[href]` ber-`<h3>`; unwrap `/url?q=...`; whitelist host ATS; `company` = slug `detectAts()`; snippet `div[data-sncf]` atau teks blok tanpa h3; `nextPageUrl` dari `a#pnnext` atau `start+10`. Sumber `google_dork` ditambahkan ke `SourceId` + `TabSourceId` (bukan `ALL_SOURCES`). `src/core/google-tab-scan.ts` `scanOpenGoogleTab({pages?, onProgress?, signal?})` → menelusuri `pages` halaman otomatis (default 3, maks 10; `DEFAULT_GOOGLE_DORK_PAGES`/`MAX_GOOGLE_DORK_PAGES`) dengan **MENGKLIK tombol Next Google (`a#pnnext`) lewat content script** (`CAREEROPS_CLICK_GOOGLE_NEXT`, sama seperti user menekan Berikutnya), lalu `waitForNextPage` menunggu reload/SPA navigation selesai (`tabs.onUpdated` + poll `tabs.get` tiap 250 ms, tahan reload URL sama maupun URL berubah, timeout 15 dtk); fallback ke `chrome.tabs.update({url: nextPageUrl})` bila klik gagal/tombol tidak ditemukan; dedup `seen` antar halaman, retry singkat `sendMessage` (4x) untuk race content script setelah reload, pre-check `db.jobs.where('url').anyOf(...)` untuk `addedUrls`, berhenti bila `hasNextLink=false`/`blocked`/timeout/`aborted`; hasil `{found, added, updated, addedUrls, pagesScraped, stoppedReason, nextPageUrl, jobs}`. `scrapeGoogleSearchPage` punya `url`, `hasNextLink` (`#pnnext` ada, termasuk tanpa href), `blocked` (`isGoogleBlockedPage`: URL `/sorry`, `#captcha-form`/`form[action*=sorry]`/`iframe[src*=recaptcha]`, teks terlihat saja via walker yang MELEWATI `<script>/<style>`, regex `unusual traffic|sorry/index|our systems have detected` — **JANGAN** cocokkan kata "captcha" polos atau `body.textContent` karena JS inline Google memuat string itu → false positive di halaman normal). Side Panel: input **"Jumlah halaman"** (default 3, maks 10), tombol "Scrape Halaman Ini" → saat berjalan berubah jadi "Batal scan", progress "Memindai halaman N/M", ringkasan + alasan berhenti (`stoppedReasonText`), daftar hasil; hasil tidak di-reset saat tabUrl berubah selama `busyRef` (navigasi oleh scan sendiri). `ScanTab` juga punya section `GoogleDorkSection` ("Google Dork (Remote Global)") dengan tombol "Buka di Google" |
| Lazy ATS picker | `src/core/ats-registry.ts` (`ATS_KINDS`, `atsAssetPath`, `loadAtsCompanies` lazy `fetch(getURL('ats-companies/<kind>.json'))` + cache, `filterAtsCompanies`, `mergeAtsSelection`, `removeAtsSelection`, `atsSelectionSizeBytes`). `wxt.config.ts` hook `build:publicAssets` menyalin 5 JSON dari `data/ats-companies/` ke output `ats-companies/` (`all.json` 1,9 MB TIDAK di-copy/TIDAK di-bundle). Komponen `entrypoints/app/settings/AtsCompanyPicker.tsx` di Pengaturan → Perusahaan ATS: dibuka lazy (data baru di-fetch saat "Buka picker"), filter jenis ATS, search debounce 150 ms, tampil maks 60 hasil (dari total 21.136), "Pilih hasil yang tampil", "Pilih hasil pencarian" (maks 200 per klik), "Pilih semua (dengan peringatan konfirmasi estimasi waktu + risiko HTTP 429)", "Hapus pilihan", peringatan ukuran `chrome.storage.local` (>1 MB warn, >5 MB ditolak). Tetap disimpan ke `prefs.scan.atsCompanies` |
| Scan concurrency | `src/scrapers/index.ts` `runScan` memakai worker pool `SCAN_CONCURRENCY = 5` (sumber berjalan paralel, fetch paralel; **upsert dijalankan serial via `commitChain`** supaya tidak balapan di unique index `url` Dexie). Kunci `perSource` dipesan lebih dulu per sumber (label fallback bila id sama). Tetap memeriksa `signal?.aborted` di setiap langkah loop; tombol "Batal scan" existing mengabort `AbortController` |
| Prompt Triage | `src/core/triage.ts` import `upstream/modes/triage.md?raw` + `ADAPTATION_DIRECTIVES` (JD sudah disediakan di user message, jangan fetch/Read file, jangan tulis file, reason Bahasa Indonesia, output 1 baris `TRIAGE:`) + `_brief.md` hasil `generateBrief(prefs)` dari `src/core/brief.ts`. Parser hanya ambil **baris terakhir** yang diawali `TRIAGE:`; regex `TRIAGE_LINE_RE`. `</job_description>` di-escape dari isi JD. Priority override → PASS kecuali verdict SKIP |
| Triage output | `{verdict: PASS|MARGINAL|FAIL|SKIP, score 0-5|null, reason, rawLine, triagedAt, briefHash}`; threshold `max(3.0, prefs.triageThreshold ?? 3.5)`. Cache basi bila `briefHash` berubah (`isTriageStale`) |
| Scoring (belum dibuat) | Lihat §9 Next task |

## 5. Peta file

```
README.md                   Halaman utama (Inggris) — 10 bagian: ringkasan + status, Fitur,
                            Status & roadmap (Sudah vs Belum, scoring 1-5 di kolom Belum),
                            Sumber lowongan (14 board + 5 ATS), Instalasi (build dari source),
                            Cara pakai, Privasi/BYOK, Troubleshooting, Pengembangan,
                            Lisensi & kredit. TANPA gambar dan TANPA badge (pilihan user).
                            Wajib ikut diperbarui saat fitur/status berubah.
README.id.md                Versi Bahasa Indonesia (cermin README.md, saling ditautkan).
CONTRIBUTING.md             Inggris. Prasyarat Node ^22.12/^24/>=26, perintah, peta arsitektur,
                            konvensi test, aturan "jangan diubah", checklist sebelum PR.
LICENSE                     MIT (c) 2026 siddiqqulhakim; menyebut THIRD_PARTY_LICENSE untuk upstream.
THIRD_PARTY_LICENSE         MIT career-ops (Santiago Fernández de Valderrama) — JANGAN diubah.
.gitignore                  menutup .idea/, .vscode/, dan data pribadi (cv.md, config/profile.yml,
                            modes/_profile.md, modes/_custom.md, modes/_brief.md, voice-dna.md,
                            documents/, reports/, output/, jds/, interview-prep/, portal-scans/,
                            batch/tracker-additions/, data/) TAPI `!data/ats-companies/` dikecualikan.
                            `.idea/*` sudah di-untrack dari git (`git rm -r --cached .idea`).
wxt.config.ts               manifest: permissions ['storage','tabs','scripting','sidePanel'], host_permissions
                            (LLM + provider scan + https://*.jobstreet.com/*), optional_host_permissions
                            ['https://*/*','http://*/*']. side_panel.default_path TIDAK ditulis manual —
                            WXT menghasilkannya dari entrypoints/sidepanel/index.html.
entrypoints/
  background.ts             action.onClicked: jika tab aktif JobStreet -> chrome.sidePanel.open({tabId})
                            dipanggil TANPA await sebelumnya (user gesture MV3), else openOrFocusApp()
                            (chrome.storage.session key 'careerops.appTabId' -> chrome.tabs.update +
                            chrome.windows.update, else chrome.tabs.create). setPanelBehavior
                            ({openPanelOnActionClick:false}) wajib supaya action.onClicked tetap terpicu.
                            tabs.onUpdated/tabs.onActivated -> sidePanel.setOptions({tabId,
                            path:'sidepanel.html', enabled: isJobStreetUrl(tab.url)}) supaya panel hanya
                            tersedia di tab JobStreet. tabs.onRemoved bersihkan key appTabId.
  sidepanel/                Side Panel (output sidepanel.html): index.html + main.tsx + App.tsx +
                            GoogleDorkPanel.tsx + style.css. JobStreet: tombol "Scrape JobStreet", ringkasan
                            mode/dataSource/found/added/updated, daftar hasil SESI INI (Baru/Sudah ada + lolos/
                            tidak lolos preferensi), "Buka Dashboard" ke app.html#/scan, menulis
                            'careerops.jobs.updatedAt'. Google Search: GoogleDorkPanel (preset query, "Buka di
                            Tab Baru"/"Ganti Query", "Scrape Halaman Ini" + input "Jumlah halaman" (default 3,
                            maks 10) → auto-scrape N halaman, "Batal scan", progress, ringkasan + alasan berhenti
                            ditemukan/baru/diperbarui, daftar hasil, menulis 'careerops.jobs.updatedAt').
  google.content.ts         Content script Google Search (matches https://www.google.com/search*), delegasi ke
                            handleGoogleContentMessage (src/core/google-content-handler.ts): CAREEROPS_SCRAPE_GOOGLE,
                            CAREEROPS_CLICK_GOOGLE_NEXT (klik a#pnnext), CAREEROPS_GET_GOOGLE_URL. Handler
                            dipisah ke src/ supaya bisa dites di Vitest (defineContentScript tak bisa diimpor test).
  app/                      SATU halaman app.html (output), header sticky + 3 tab (keep-mounted via hidden):
    App.tsx                 NavContext, tab aktif di URL hash (#/cv, #/pengaturan, #/scan) + diingat di
                            chrome.storage.local 'careerops.app.tab'. Urutan tab: Preview CV, Pengaturan, Scan & Triage.
    tabs.ts                 AppTab, APP_TABS, tabFromHash/hashForTab/resolveInitialTab (dites di tests/app-tabs.test.ts)
    nav.tsx                 NavContext + useAppNav (goToTab)
    use-storage-sync.ts     hook chrome.storage.local.onChanged per key
    cv/                     CvTab.tsx (dulu sidepanel/App) + CvUploader/CvReview/CvSavedView
    settings/               SettingsTab.tsx (dulu options/App, layar max-w-xl) + PreferencesForm.tsx +
                            SearchableMultiSelect.tsx + AtsCompanyPicker.tsx (lazy picker 21.136 ATS URL)
    scan/                   ScanTab.tsx (dulu dashboard/App, lebar penuh) + FilterBar/JobList/JobCard/
                            ScanSummary/Pagination + GoogleDorkSection.tsx (section "Google Dork (Remote
                            Global)" + tombol "Buka di Google"). ScanTab memakai listJobsPage + Pagination
                            (50/halaman, opsi 25/50/100), jobCounts untuk angka dropdown, triageQueue untuk
                            "Triage semua" (kuota = counts.untriaged), getJob(id) per item, dan memanggil
                            ensurePreferencesFresh saat prefs berubah; tidak lagi menyimpan seluruh tabel di
                            memori (allJobs HAPUS). Tombol "Scan Tab JobStreet" SUDAH DIHAPUS (pindah ke
                            Side Panel).
  index.html app/           meta wxt.openInTab; manifest options_ui.page = app.html (open_in_tab) agar
                            chrome.runtime.openOptionsPage() membuka tab Pengaturan
src/core/
  storage.ts                settings + cv (getCv/saveCv backup getBackup/deleteCv), PRESETS
  llm-client.ts             buildRequest/parseResponse/callLlm/testConnection, LlmHttpError
  permissions.ts            hostPatternForUrl, ensureHostPermission
  cv-prompt.ts cv-parser.ts cv-ingest.ts pdf-text.ts
  preferences.ts            WorkPreferences, DEFAULT_PREFERENCES, get/savePreferences, isPreferencesComplete,
                            SourceId: kalibrr|techinasia|remoteok|remotive|jobicy|himalayas|weworkremotely|workingnomads|
                            nodesk|jobspresso|arbeitnow|fourdayweek|startupjobs|hackernews|greenhouse|lever|ashby|
                            workable|smartrecruiters; AtsSourceId = 5 ATS, BoardSourceId = sisanya.
                            DEFAULT enabledSources TETAP 8 board lama (provider baru opt-in lewat checkbox).
  brief.ts                  generateBrief(prefs) -> markdown heading sesuai upstream/modes/_brief.template.md;
                            briefHash = FNV-1a 64-bit hex dari generateBrief saja
  countries.ts              COUNTRY_OPTIONS (Worldwide, APAC, SEA, negara umum)
  triage.ts triage-fetch.ts (fetchJdFromUrl: fetchText timeout 15s redirect:'error' -> htmlToText)
  cv-suggest.ts             buildSuggestPrompt/parseSuggestion/applySuggestion untuk tombol "Bantu isi dari cv.md"
                            (fullName, headline, targetRoles, titleFilterPositive, archetypes, proofPoints, hardDq, softRedFlags)
  google-dork.ts            buildGoogleDorkQueries/buildGoogleSearchUrl/extractGoogleResultUrl/isAtsJobUrl/extractAtsResultUrl
  google-url.ts             isGoogleSearchUrl(url) — murni, untuk routing side panel (dites env node)
  google-tab-scan.ts        scanOpenGoogleTab({predicate, prefsHash, pages?, onProgress?, signal?}) -> summary
                            (multi-page otomatis via klik #pnnext + fallback URL, tunggu reload/SPA, dedup,
                            addedUrls, pagesScraped, stoppedReason)
  ats-registry.ts           ATS_KINDS, atsAssetPath, loadAtsCompanies (lazy + cache), filterAtsCompanies,
                            mergeAtsSelection, removeAtsSelection, atsSelectionSizeBytes
  source-labels.ts          SOURCE_LABELS + sourceLabel(source) untuk label platform di UI
  scorer.ts tailor.ts map-client.ts   KOSONG (0 baris)
src/scrapers/
  types.ts                  ScrapedJob {source,jobId,url,title,company,location,description?,postedAt?,
                            employmentType?,workplaceType?,isRemote?}, ScraperSource, FetchJobsOptions
  http.ts                   htmlToText (decode entities dulu baru strip tag), fetchJson/fetchText (timeout 15s,
                            retry 1x, HttpError, TimeoutError), sleep, UA
  filters.ts                matchTitle (substring/word:/stem:/" + " AND group; 1-3 huruf = word boundary),
                            matchLocation, matchWorkplace, matchEmployment, matchAge, applyScanFilters,
                            matchesScanPreferences (predikat dipakai UI + Side Panel + upsertJobs).
                            applyScanFilters kini TIDAK dipakai produksi (hanya tests/scrapers/filters.test.ts)
                            — sengaja disimpan, bukan kode mati yang dihapus.
  jobstreet-tab-scan.ts     scanOpenJobStreetTab({predicate, prefsHash}) -> ringkasan + jobs[] hasil sesi ini
  jobstreet-url.ts          isJobStreetUrl(url) — murni, tanpa chrome/Dexie, dites di env node
  kalibrr.ts                API https://www.kalibrr.com/kjs/job_board/search?limit=50&offset&text= (limit 50, page cap 5)
  techinasia.ts             discovery Algolia: GET /jobs/search -> asset static.techinasia.com/assets/v5/app.<8hex>.js
                            -> regex apiKey/appId -> POST <appId>-dsn.algolia.net/1/indexes/*/queries hitsPerPage=1000
  remoteok.ts remotive.ts jobicy.ts himalayas.ts weworkremotely.ts workingnomads.ts   (semua tanpa auth, return description)
  nodesk.ts jobspresso.ts arbeitnow.ts fourdayweek.ts startupjobs.ts hackernews.ts  provider board-wide baru (lihat §7)
  ats.ts                    detectAts(url) -> {kind,slug,apiUrl} untuk Greenhouse/Lever/Ashby (termasuk host EU:
                            boards.eu.greenhouse.io, boards-api.eu.greenhouse.io, jobs.eu.lever.co, api.eu.lever.co)
                            + Workable (apply.workable.com/<slug>, api/v1/widget/accounts/<slug>)
                            + SmartRecruiters (careers|jobs.smartrecruiters.com/<slug>, api.smartrecruiters.com/v1/companies/<slug>/postings);
                            parseGreenhouse/parseLever/parseAshby/parseWorkable/parseSmartRecruiters;
                            createAtsSource(kind,slug,name,apiUrl?) (SmartRecruiters paginates limit=100&offset; Workable widget API)
  google_dork_scraper.ts    scrapeGoogleSearchPage(doc, currentUrl) -> {jobs, nextPageUrl, hasNextLink, blocked};
                            buildNextPageUrl; isGoogleBlockedPage(doc, currentUrl)
                            whitelist host ATS, deteksi remote sederhana dari title+snippet
  index.ts                  ALL_SOURCES, runScan(prefs, onProgress?, signal?) -> ScanRun; error per sumber dicatat
                            di perSource[key].error, sumber lain lanjut; perSource key base id atau `${id}:${label}`.
                            TIDAK ada pemotongan maxPostingsPerSource sebelum upsert (semua hasil fetch disimpan);
                            upsertJobs dipanggil dengan {predicate: matchesScanPreferences(job, prefs), prefsHash}.
                            Koncurrency sumber = SCAN_CONCURRENCY (5) via worker pool; upsert diserialkan.
tests/                      28 file test / 233 test (termasuk baru: tests/google-dork.test.ts, tests/google-url.test.ts,
                            tests/scrapers/google-dork-scraper.test.ts (jsdom), tests/ats-registry.test.ts; plus test concurrency
                            di tests/scrapers/run-scan.test.ts) + tests/fixtures/ nyata untuk tiap provider.
data/ats-companies/         Daftar {name,url} dari registry employers/boards repo asli career-ops (retired di-skip):
                            greenhouse.json 6569, lever.json 2154, ashby.json 4037, workable.json 3191,
                            smartrecruiters.json 5185, all.json 21136 (semua lolos detectAts). 5 file per jenis di-copy
                            sebagai public asset saat build (wxt.config.ts hook build:publicAssets) ke
                            .output/chrome-mv3/ats-companies/; all.json tidak di-copy. Dimuat lazy oleh AtsCompanyPicker.
tests/jobstreet-sidepanel-routing.test.ts   isJobStreetUrl(): positif id.jobstreet.com/jobstreet.com/www.,
                            negatif linkedin/kalibrr/notjobstreet/myjobstreet, chrome://, about:blank, undefined,
                            null, '', 'bukan url'
tests/db-pagination.test.ts  listJobsPage (halaman + total + urut menurun + filter sebelum paging + job tanpa
                            postedAt tetap tampil via sortAt=scrapedAt + search DB-level), jobCounts vs panjang
                            daftar, **untriaged digerbangi preferensi** (job di luar preferensi tidak masuk daftar
                            maupun antrean tapi tetap ada di `all`), triageQueue (id saja + needsFetch),
                            recountPreferences/ensurePreferencesFresh
docs/superpowers/specs/2026-12-25-preferences-scan-triage-design.md   design doc milestone 2
docs/superpowers/plans/2026-12-25-preferences-scan-triage.md         plan milestone 2
```

## 6. Data model

`WorkPreferences` (`src/core/preferences.ts`):
`fullName?, headline?, currentRole?, workArrangements[] ('remote'|'hybrid'|'onsite'), remoteScope[],
countriesOpen[], relocationAllowed, hybridCities[], employmentTypes[] ('full_time'|'part_time'|'contract'|'temporary'|'internship'),
noticePeriodDays (30), noticePeriodNote?, comp? {currency?, targetMin?, targetMax?, period 'year'|'month'|'hour'},
targetRoles[], titleFilterPositive[], titleFilterNegative[], archetypes[{name,proof}], proofPoints[], hardDq[],
softRedFlags[], priorityOverrideCompanies[], languages[] (['id','en']), triageThreshold? (3.5),
scan { maxPostingAgeDays (30), maxPostingsPerSource (60), enabledSources[] (8 board sources),
atsCompanies [{name,url}] }`.
- **Field timezone/timezoneOffsetLabel/maxTimezoneOverlapHours & comp.hardFloor SUDAH DIHAPUS** (permintaan user).
- `archetypes/proofPoints/hardDq/softRedFlags/priorityOverrideCompanies/languages/triageThreshold` MASIH ADA di data dan
  dipakai untuk `_brief.md`/triage, tetapi **tidak tampil di form Options** (user minta bagian "Triage brief"
  dihilangkan karena sulit dimengerti orang umum). Jangan tampilkan lagi kecuali diminta.

`JobRecord` (`src/db/db.ts`): `ScrapedJob & { id, scrapedAt, dismissed, applied, triage?, briefHash?, triageError?,
sortAt, passesPreferences: 0|1, prefsHash }`. `sortAt = postedAt ?? scrapedAt` (kunci urut berindeks; `postedAt`
boleh kosong sehingga tidak bisa dipakai langsung sebagai indeks). `passesPreferences` + `prefsHash` = hasil
`matchesScanPreferences` terakhir, disimpan sebagai 0|1 karena IndexedDB menolak boolean sebagai key indeks.
`upsertJobs(jobs, {now?, predicate?, prefsHash?})` dedup by `url` (unique index); update record lama, pertahankan
id asli, isi description/postedAt/employmentType/workplaceType yang kosong, dan selalu memperbarui
sortAt/passesPreferences/prefsHash. Tanpa `predicate`, flag default 1.
Dexie `version(2)` upgrade: baris lama dapat `sortAt = postedAt ?? scrapedAt ?? now`, `passesPreferences = 1`
(sengaja 1, bukan 0, supaya job lama tidak hilang dari daftar sebelum sapuan pertama), `prefsHash = ''` (menandai basi).
Pembacaan daftar: `listJobsPage(filter, {briefHash?, search?, offset?, limit?}) -> {rows,total}` (indeks `sortAt`
menurun), `jobCounts(briefHash) -> Record<JobFilter, number>` (tanpa field `queue`; pakai `untriaged`),
`triageQueue(briefHash) -> {ids, needsFetch}`, `recountPreferences(predicate, hash)`,
`ensurePreferencesFresh(predicate, hash)`.
`JobFilter` = all|PASS_PREFERENCES|untriaged|PASS|MARGINAL|FAIL|SKIP|applied|dismissed.
`matchesFilter` (`db.ts`) adalah satu-satunya sumber kebenaran filter dan dipakai bersama oleh `listJobsPage`,
`jobCounts`, dan `triageQueue`. `untriaged` = `!dismissed && passesPreferences===1 && (!triage || isTriageStale)`.
`listJobs(filter | {verdict})` (lama, muat seluruh tabel — masih dipakai test) dan `getJob(id)` untuk operasi satuan.
`saveTriage`, `setTriageError`, `dismissJob`, `markApplied`, `saveScanRun`, `getLastScanRun`, `isTriageStale`, `clearAll`.

## 7. Provider: temuan & status

**Provider board-wide baru (2026-12-25, diport dari repo asli `C:\Users\msid9228\PycharmProjects\career-ops\providers\`):**
- **NoDesk** (`nodesk.ts`) — RSS `https://nodesk.co/remote-jobs/index.xml`; title "Role at Company"; host-lock nodesk.co; isRemote.
- **Jobspresso** (`jobspresso.ts`) — RSS WordPress `https://jobspresso.co/feed/job_feed/`; field `job_listing:company/location`, description dari `content:encoded`; isRemote.
- **Arbeitnow** (`arbeitnow.ts`) — JSON `https://www.arbeitnow.com/api/job-board-api?page=N` (100/hal, cap maxPages); `created_at` epoch detik -> ms; `remote:true` -> location += ", Remote"; URL wajib host www.arbeitnow.com.
- **4 Day Week** (`fourdayweek.ts`) — JSON `https://4dayweek.io/api/v2/jobs?page=N` (25/hal, berhenti bila `has_more:false`); URL dibangun `https://4dayweek.io/job/<slug>`; skip `is_expired`; remote dari work_arrangement.
- **Startup Jobs** (`startupjobs.ts`) — RSS `https://startup.jobs/feeds/jobs`; title "Role at Company" (skip bila tanpa " at "); location = baris terakhir description (sebelum " · "); URL di-strip query; description TIDAK dipakai (cuma teaser); validasi envelope `<rss><channel>` + jumlah open/close `<item>` harus cocok (mask CDATA).
- **Hacker News Who is Hiring** (`hackernews.ts`) — Algolia `search_by_date?tags=story,author_whoishiring` cari thread "Ask HN: Who is hiring?" -> `items/<id>` -> parse komentar (header pipe-delimited "Company | Role | Location | URL"; URL: field ke-4+ -> URL yang mirip job link (ATS host / /careers /jobs) -> permalink komentar). `created_at` -> postedAt; deleted/dead di-skip; company fallback "HN Hiring".
- Semua provider baru **opt-in**: tampil di checkbox "Sumber aktif" Pengaturan, TETAPI tidak masuk `enabledSources` default (tetap 8: kalibrr, techinasia, remoteok, remotive, jobicy, himalayas, weworkremotely, workingnomads).
- **ATS baru (per-company)**: Workable (widget API `apply.workable.com/api/v1/widget/accounts/<slug>?details=true`, fold multi-location sibling via shortlink, telecommuting -> Remote; employment_type) dan SmartRecruiters (`api.smartrecruiters.com/v1/companies/<slug>/postings?limit=100&offset=&status=PUBLIC`, URL publik `jobs.smartrecruiters.com/<slug>/<id>-<title-slug>`, workplaceType dari flags remote/hybrid, employmentType dari experienceLevel internship / typeOfEmployment). `detectAts` diperluas; form "Perusahaan ATS" label menyebut ke-5 ATS.
- `host_permissions` ditambah: nodesk.co, jobspresso.co, www.arbeitnow.com, 4dayweek.io, startup.jobs, hn.algolia.com, apply.workable.com, api.smartrecruiters.com, **www.google.com**.
- **Manifest build terbaru (2026-12-26)**: permissions `['storage','tabs','scripting','sidePanel']`, host_permissions termasuk `https://*.jobstreet.com/*` dan `https://www.google.com/*`, content_scripts `google` (`https://www.google.com/search*`) + `jobstreet`, side_panel default `sidepanel.html`.
- Kandidat upstream lain yang MASIH belum diport (belum diminta): themuse & echojobs (upstream RETIRED — 403/429), builtin, generalist-world, remote-com, justjoin, nofluffjobs, landingjobs, getonbrd, thehub, mycareersfuture, glints (403), jobstreet (403), rippling/teamtailor/breezy/bamboohr/personio/jazzhr/dll.
- Daftar ATS registry upstream (employers/boards): lihat `data/ats-companies/` (lihat §5).

- **Kalibrr** ✔ live 200 tanpa auth; description + qualifications ada di response; `is_work_from_home` → workplaceType remote.
  (Field `is_hybrid` ADA di response tapi upstream tidak membacanya.)
- **Tech in Asia** ✔ live 200; kredensial Algolia rotate → di-discard dari bundle `app.<hash>.js` tiap run; description ada.
- **RemoteOK / Remotive / Jobicy / Himalayas / WeWorkRemotely / WorkingNomads** ✔ 200, description tersedia.
  Himalayas: `employmentType` "Full Time"; `locationRestrictions` array; `applicationLink`; `pubDate` epoch detik.
  RemoteOK: index 0 meta; `location` label eligibility ("US Only", "Worldwide"), `isRemote:true` tapi jangan timpa location.
  WWR: RSS `<title>Company: Role</title>`, `<region>`, `<description>`.
- **Greenhouse / Lever / Ashby** ✔ via public API (content=true / mode=json / includeCompensation=true).
  Greenhouse `content` HTML ter-escape (`&lt;h2&gt;`) → decode dulu baru htmlToText.
- **JobStreet API** `https://id.jobstreet.com/api/jobsearch/v5/search?siteKey=ID-Main&keywords=...` → **HTTP 403** dari luar
  (bot protection) walau header browser; **Glints** `https://glints.com/api/v2-alc/graphql` → **403 WAF firewall**.
- **JobStreet (SUDAH direalisasikan, bukan lewat API)** — content script `entrypoints/jobstreet.content.ts`
  (`matches: https://*.jobstreet.com/*`, `runAt: document_idle`) merespons pesan `CAREEROPS_SCRAPE_JOBSTREET` dengan
  `scrapeCurrentJobStreetPage(document, location.href)` dari `src/scrapers/jobstreet_content_scraper.ts`
  (`mode: 'search'|'detail'|'unknown'`, `dataSource: 'redux'|'dom'|'none'`). Dipicu dari **Side Panel**
  (`entrypoints/sidepanel/`) lewat `chrome.tabs.query({url:'https://*.jobstreet.com/*'})` + `tabs.sendMessage`;
  gagal kirim pesan = content script belum aktif → pesan "refresh halaman JobStreet". Tidak ada auto-scroll/paging:
  satu halaman yang sedang dibuka user (human-in-the-loop). Glints masih belum diport.
- Live smoke terakhir (via temp test, dihapus): 9 sumber (kalibrr, techinasia, remoteok, remotive, jobicy, himalayas,
  wwr, workingnomads, ashby Linear) semuanya mengembalikan 5 job + description.
- Fixture nyata tersimpan di `tests/fixtures/` (kalibrr.json, techinasia-*.{html,js,json}, remoteok.json, remotive.json,
  jobicy.json, himalayas.json, weworkremotely.rss, workingnomads.json, greenhouse.json, lever.json, ashby.json).

## 8. Pelajaran debugging yang jangan diulang

1. **Gateway LLM user** (`https://gateway.yupi.ai.id`, model `deepseek/deepseek-v4.1-flash-1214`, provider Anthropic,
   token format `yupi_ai_...` — JANGAN simpan token di file ini; pernah bocor di chat, sarankan rotasi):
   model reasoning → blok `thinking` bisa menghabiskan `max_tokens` sehingga HTTP 200 hanya berisi `thinking` tanpa `text`
   → `parseResponse` string kosong → error "Gagal memahami respons". Fix: request Anthropic menyertakan
   `thinking: {type:'disabled'}` + `callLlm` retry 1x tanpa thinking bila hanya ada blok thinking; error khusus token.
2. **Host kustom & CORS**: gateway menolak preflight OPTIONS dengan origin `chrome-extension://` (403), jadi harus
   mengandalkan `host_permissions`/`optional_host_permissions`. `chrome.permissions.request` butuh user gesture →
   panggil langsung tanpa `await` sebelumnya. Ekstensi dapat bypass CORS untuk host yang punya izin.
3. **Koneksi gagal generik** ("Tidak dapat terhubung ke provider LLM") muncul sebagai TypeError fetch → kini pesan
   menyebut kemungkinan izin host/CORS dan langkah membuka Pengaturan → Simpan/Tes Koneksi.
4. **Vitest + fake-indexeddb**: file test DB harus `import 'fake-indexeddb/auto'` di baris pertama; `beforeEach clearAll()`.
5. **Mock Response di test**: objek `Response` hanya bisa dibaca sekali; mock fetch harus `mockImplementation(async () => new Response(...))`
   bukan `mockResolvedValue(response)` yang dipakai berulang (retry).
6. `htmlToText` decode entities dulu baru strip tag (supaya HTML ter-escape Greenhouse ikut bersih); decode kedua setelah strip.
7. `fetchJson/fetchText` melempar `TimeoutError` (bukan AbortError) saat timeout, supaya `runScan` tidak salah kira user cancel.
8. PDF scan tanpa text layer → `hasUsableText` false → tampilkan error ramah tanpa panggil LLM.
9. Buat tanya-jawab desain via popup; jika `AskUserQuestion` tidak dijawab (user tidak memilih), lanjut pakai opsi rekomendasi.
10. **IndexedDB menolak boolean sebagai key indeks.** `db.jobs.where('flag').equals(true)` melempar
    `DataError: Data provided to an operation does not meet requirements`. Flag harus `0 | 1`. (Diverifikasi
    dengan probe Dexie sekali pakai; lihat juga catatan berikut.)
11. **Dexie menerapkan `.filter()` SEBELUM `.offset()/.limit()/.count()`.** Diverifikasi via probe: dari 200 baris,
    `pass === 1` berjumlah 67; `.filter(pass===1).offset(2).limit(3)` mengembalikan baris ke-3..ke-5 **yang lolos
    filter**, dan `.count()` mengembalikan 67. Jadi DB-level pagination + filter sudah benar tanpa flag tersimpan;
    flag `passesPreferences` murni optimasi `count()`.
12. **Verifikasi asumsi lewat probe sekali pakai, jangan lewat penalaran.** Dua premis awal sesi ini salah dan
    terbukti salah hanya setelah probe dijalankan; laporkan koreksinya ke user alih-alih melanjutkan.
13. **WXT 0.21.5**: entrypoint `sidepanel/index.html` otomatis menghasilkan `side_panel.default_path` DI
    manifest + menambah permission `sidePanel` (lihat `node_modules/wxt/dist/internal/manifest.mjs`), dan menulis
    keduanya manual di `wxt.config.ts` tidak perlu. `sidepanel.html` tidak boleh di-set sebagai action popup:
    kalau ada `default_popup`, `chrome.action.onClicked` TIDAK terpicu dan side panel per-tab tidak bisa dipilih.
14. **`chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:false})` wajib** supaya `action.onClicked` tetap
    jalan; `chrome.sidePanel.open()` harus dipanggil tanpa `await` apa pun sebelumnya (user gesture MV3).
15. **Tipe `chrome.tabs` di @types/chrome versi ini tidak punya `TabChangeInfo`** — pakai
    `(_id: number, info: { url?: string }) => ...` untuk `tabs.onUpdated`.
16. **`chrome.permissions.request` di dalam loop berpaginasi**: permintaan izin butuh user gesture, jadi di
    `handleTriageAll` izin diminta SEKALI di luar loop (dibantu flag `needsFetch` dari `triageQueue()`),
    bukan per job.
17. **Jangan masukkan state yang di-`set` di dalam `useEffect` ke dependency array effect itu** bila
    cleanup-nya membatalkan kerja async (`cancelled = true`). Contoh nyata: `AtsCompanyPicker` dengan deps
    `[open, rows, loading]` → `setLoading(true)` memicu cleanup dan fetch dibatalkan → macet di "Memuat...".
    Deps cukup input pemicu (`[open, rows, retryNonce]`); guard `if (!open || rows) return;` di dalam effect.
18. **Google SERP: `document.body.textContent` ikut berisi `<script>`** dan JS inline Google memuat
    string `captcha` / `/sorry/index`. Mencari kata itu di `body.textContent` membuat halaman hasil normal
    dianggap CAPTCHA (gejala: "0 ditemukan ... diblokir" di halaman 1). Deteksi blokir harus memakai teks
    terlihat (walker yang melewati SCRIPT/STYLE) + regex ketat ("unusual traffic" / "our systems have
    detected") + selector form CAPTCHA. Jangan pernah cocokkan kata "captcha" polos.
19. **Pagination Google harus lewat klik `a#pnnext`**, bukan ganti URL ber-`start=` diam-diam: tombol Next
    memakai parameter/sesi yang bisa berbeda dari konstruksi URL kita. Setelah klik, tunggu reload:
    tangani `loading`→`complete` dengan URL sama, URL berubah + `complete`, dan SPA (URL berubah tanpa
    event) — `waitForNextPage` di `src/core/google-tab-scan.ts` melakukannya lewat `tabs.onUpdated` + poll
    `tabs.get` 250 ms, dan `scrapeTabWithRetry` mengulang `sendMessage` beberapa kali karena content
    script `document_idle` bisa telat terpasang setelah reload.

## 9. Status fitur & NEXT TASK (belum diimplementasikan)

Selesai:
- **Milestone 1**: upload/tempel CV → LLM (`cv-ingest.md`) → review editor → simpan `cv.md` (+ backup `.bak`, hapus dengan konfirmasi). Options LLM (preset, base URL, model, API key, Tes Koneksi).
- **Milestone 2**: Preferensi Kerja & Lokasi (form Options + preview `_brief.md` + "Bantu isi dari cv.md" di Identitas & Target role & filter judul), 11 provider scan, filter, Dexie, dashboard Scan & Triage (Scan Sekarang semua sumber, ringkasan per sumber, filter verdict + search, Triage per job / semua, stale badge, dismiss, tandai dilamar, salin link).
- **Perubahan UI terakhir**: seksi Triage brief dihapus dari form; Hard floor dihapus; timezone dihapus di data+brief+form; Negara terbuka pakai `SearchableMultiSelect` (dropdown search multi-pilih, bisa custom); label Kompensasi jadi "Target gaji minimal/maksimal".
- **UI baru (2026-12-25)**: 3 entrypoint lama (sidepanel/options/dashboard) digabung ke `entrypoints/app/` (app.html) dengan 3 tab keep-mounted + hash URL + ingat tab terakhir; sinkron otomatis antar tab via chrome.storage.onChanged; permission `sidePanel` dihapus, klik ikon buka/fokus tab app. `npx tsc --noEmit` bersih, `npx vitest run` 21 file/160 test lulus, `npm run build` ok (app.html).
- **MEMORY.md** ini dibuat.
- **Milestone 4 (2026-12-25, selesai) — dokumentasi rilis publik.**
  - Ditambahkan: `README.md` (Inggris, halaman utama), `README.id.md` (Indonesia), `LICENSE` (MIT),
    `CONTRIBUTING.md` (Inggris, dengan peta arsitektur + keputusan penting).
  - Remote GitHub: `https://github.com/siddiqqulhakim/CareerOps-Clip.git` (author `siddiqqulhakim`).
  - Repo **tidak punya gambar sama sekali**, dan README **sengaja tanpa screenshot/badge** (pilihan user).
  - **Wajib dijaga sinkron**: README menyebut jumlah yang mudah basi — 14 board + 5 ATS, 8 aktif default,
    `data/ats-companies/` 21.136 URL, dan "24 file / 200 test". Angka-angka ini terverifikasi saat ditulis
    (via `node -e` membaca `all.json` + `ALL_SOURCES`), jadi perbarui README bila berubah.
  - README menegaskan **scoring 1–5 belum ada** (`src/core/scorer.ts` kosong) di bagian "Status & roadmap",
    supaya tidak mengklaim fitur yang belum jalan.
  - Higiene repo: `.idea/*` di-`git rm -r --cached` (berisi path lokal mesin + session id Claude Code) dan
    `.gitignore` diperluas untuk data pribadi dengan pengecualian `!data/ats-companies/` (terverifikasi
    lewat `git check-ignore`: `data/ats-companies/all.json` TIDAK diabaikan, `cv.md`/`documents/` diabaikan).
  - Keputusan user yang tercatat: tanpa bagian etika di README (hanya atribusi + privasi/BYOK + disclaimer).
- **Milestone 3 (2026-12-25, selesai)**: pemisahan "scan" dari "filter preferensi" + pagination + Side Panel JobStreet.
  - `runScan` menyimpan **semua** hasil fetch; filter preferensi jadi flag tersimpan (`passesPreferences: 0|1` +
    `prefsHash`), bukan lagi pemotongan di `filters.ts`/`runScan`. Test `run-scan.test.ts` di-rename jadi
    "persists every fetched job and leaves preference filtering to the UI" + assertion regresi.
  - Dexie `version(2)` + pagination DB-level: `listJobsPage`, `jobCounts`, `triageQueue`, `recountPreferences`,
    `ensurePreferencesFresh`, `getJob`, `JobRecord.sortAt`. Tab Scan tidak lagi menyimpan seluruh tabel (`allJobs` HAPUS).
  - UI: `FilterBar` label `Semua (sebelum filter)` / `Lolos preferensi` (default), tombol
    `Triage semua ({queueCount})` (nilainya `counts.untriaged`), komponen `Pagination.tsx` (50/halaman, opsi 25/50/100).
  - **Koreksi setelah user meninjau**: "Belum di-triage" ikut digerbangi preferensi (permintaan user: kalau semua
    yang tidak lolos preferensi masuk daftar triage, kuota/proses triage jadi sangat berat). `untriaged` di
    `matchesFilter` + `jobCounts` sama-sama memakai gerbang itu; field `queue` dibuang karena jadi duplikat.
    Triage per kartu untuk job di luar preferensi tetap aktif (pilihan user).
  - Side Panel `entrypoints/sidepanel/` (sidepanel.html) khusus tab JobStreet; `background.ts` merutekan klik ikon
    (JobStreet → side panel, lainnya → `app.html`); predikat `isJobStreetUrl()` di `src/core/jobstreet-url.ts`.
  - Verifikasi terakhir: `npx tsc --noEmit` bersih, `npx vitest run` **24 file / 199 test lulus**, `npm run build` ok
    (menghasilkan app.html + sidepanel.html), manifest memuat `sidePanel` + `side_panel.default_path`.
    **Belum diuji manual di Chrome** (load unpacked + klik ikon di halaman JobStreet) — itu langkah user.
- **Fitur Google Dork + Lazy ATS Picker (2026-12-26, selesai)**:
  - `src/core/google-dork.ts` (generator 4 preset + URL `udm=14&filter=0&tbs&start`, tanpa `num=100`; unwrap `/url?q=`; whitelist host ATS), `src/core/google-url.ts` (`isGoogleSearchUrl`), `src/core/google-tab-scan.ts` (`scanOpenGoogleTab`), `src/scrapers/google_dork_scraper.ts` (`scrapeGoogleSearchPage`, `buildNextPageUrl`), `entrypoints/google.content.ts` (pesan `CAREEROPS_SCRAPE_GOOGLE`).
  - Side Panel `GoogleDorkPanel.tsx` + routing di `sidepanel/App.tsx`; `ScanTab` dapat `GoogleDorkSection`. (Diubah 2026-12-26: tombol "Halaman Berikutnya" diganti input "Jumlah halaman" default 3, maks 10, auto-scrape berurutan dengan berhenti saat CAPTCHA/no-next/timeout/aborted.)
  - `src/core/ats-registry.ts` + `AtsCompanyPicker.tsx` + hook `build:publicAssets` di `wxt.config.ts` (5 JSON di-copy ke output `ats-companies/`; `all.json` tidak). Picker lazy: data baru di-fetch saat dibuka, 60 item/render, "Pilih hasil pencarian" maks 200/klik, "Pilih semua" konfirmasi + peringatan 429, batas ukuran storage 5 MB.
  - `runScan` concurrency 5 (worker pool), upsert diserialkan via `commitChain`, `AbortSignal` tetap dihormati.
  - `SourceId`/`TabSourceId` mendapat `'google_dork'` (bukan `ALL_SOURCES`).
  - **Bug fix (2026-12-26)**: `AtsCompanyPicker` stuck di "Memuat daftar perusahaan ATS..." — `useEffect` lazy-load memasukkan `loading` ke dependency array, sehingga `setLoading(true)` memicu cleanup (`cancelled = true`) yang membatalkan fetch yang baru mulai. Fix: deps hanya `[open, rows, retryNonce]` + tombol "Coba lagi". Test regresi `tests/ats-company-picker.test.ts` (jsdom, mount React, buka picker, pastikan daftar muncul; terverifikasi gagal di kode lama). Pelajaran: jangan taruh state yang di-set di dalam effect ke dependency array effect itu bila cleanup-nya membatalkan kerja async.
  - Verifikasi: `npx wxt prepare` ok; `npx tsc --noEmit` bersih; `npx vitest run` **31 file / 244 test lulus**; `npm run build` ok (app.html, sidepanel.html, background.js, content-scripts/google.js + jobstreet.js, ats-companies/*.json). Belum diuji manual di Chrome.
- **Filter platform di Scan & Triage (2026-12-26, selesai)**:
  - DB: `SourceFilter`, `listJobsPage(.., { source })`, `jobCounts(hash, { source })`, `triageQueue(hash, source)`, `sourceCounts()` (`src/db/db.ts`).
  - UI: dropdown platform di `FilterBar` ("Semua platform (N)" + tiap platform dengan jumlah), `ScanTab` state `source`/`sourceCount`, `JobCard` memakai `sourceLabel()`.
  - Test: `tests/db-source-filter.test.ts` (6) + `tests/source-labels.test.ts` (2) → total **31 file / 244 test lulus**.
- **Google Dork auto multi-page (2026-12-26)**: input "Jumlah halaman" (default 3, maks 10) menggantikan tombol "Halaman Berikutnya". `scanOpenGoogleTab` mengklik tombol Next (`a#pnnext`) lewat content script per halaman + menunggu reload/SPA selesai (fallback navigasi URL), dedup antar halaman, `hasNextLink`/`blocked` dari scraper, `stoppedReason` (`done|no-next|blocked|timeout|aborted`), progress callback, `AbortSignal` ("Batal scan"), retry `sendMessage`. Test baru: `tests/google-tab-scan.test.ts` (11) + `tests/google-content-handler.test.ts` (4) + tambahan di `tests/scrapers/google-dork-scraper.test.ts` → total **33 file / 263 test lulus**.
- **Fix false-positive CAPTCHA Google (2026-12-26)**: `isGoogleBlockedPage` sebelumnya membaca `doc.body.textContent` (termasuk isi `<script>`) dan mencari `'captcha'`/`'/sorry/index'` → halaman hasil normal dinyatakan "diblokir" (0 ditemukan). Fix: walker teks yang melewati `SCRIPT/STYLE/NOSCRIPT/TEMPLATE`, regex ketat `unusual traffic|sorry/index|our systems have detected`, plus selector `#captcha-form`/`form[action*=sorry]`/`iframe[src*=recaptcha]`/URL `/sorry`. Pelajaran: jangan cari kata kunci dari teks yang menyertakan `<script>`, dan jangan cocokkan kata generik seperti "captcha" pada halaman Google.
- **Keputusan yang dibuat sendiri oleh agent (bukan dari user), catat kalau mau diubah**:
  (a) baris lama saat upgrade Dexie dapat `passesPreferences = 1` supaya job tidak "hilang" dari daftar sebelum
  sapuan pertama; (b) `upsertJobs` menerima `predicate` (bukan objek preferensi) supaya `db.ts` tetap bebas dari
  logika preferensi; (c) `sortAt = postedAt ?? scrapedAt`; (d) Side Panel menandai "Baru" dengan
  `jobs.slice(0, added)` karena `upsertJobs` hanya mengembalikan total, bukan daftar job baru.

**NEXT TASK (belum dikerjakan):**
1. **Uji manual di Chrome** Side Panel JobStreet + pagination (belum pernah dijalankan di browser).
2. **Scoring 1–5** (permintaan lama, masih relevan):
   > "adapter scrape JobStreet/LinkedIn + scoring 1–5 dari tab aktif, yang akan memakai `cv.md` serta
   > `upstream/modes/oferta.md` dan `DATA_CONTRACT.md`"

   - **Scrape JobStreet**: SUDAH (Side Panel + content script). **LinkedIn belum**: rencananya content script di
     `linkedin.com/jobs` membaca halaman job view yang terbuka, 1 percobaan tanpa auto-scroll/auto-paging agresif
     (guard #4121 di `upstream/modes/_offer-verification.md`); bila JD tidak terbaca → minta user tempel teks.
   - **Output scoring**: JSON terstruktur ringkas mengikuti rubrik `oferta.md` + `_shared.md`:
     `{ score: 1-5, breakdown: { cv_match, north_star, comp, cultural_signals, red_flags: 1-5 },
     summary, matched_skills[], missing_skills[], red_flags[], legitimacy_tier: 'High Confidence'|'Proceed with Caution'|'Suspicious',
     final_decision: 'Apply'|'Consider'|'Research first'|'Skip', confidence: 'Low'|'Medium'|'High' }`.
     Band dari `upstream/lib/score-action.mjs`: Strong apply ≥4.5, Apply ≥4.0, Maybe ≥3.0, Skip <3.0.
     (Opsional nanti: tombol laporan markdown penuh A–G + Machine Summary ala `oferta.md`.)
   - **Trigger**: tombol **"Clip & Score job ini"** di Side Panel saat tab aktif adalah halaman job JobStreet/LinkedIn
     (content script kirim job → IndexedDB → LLM score dengan `cv.md` + preferensi + rubrik); dashboard juga punya
     tombol **"Clip halaman aktif"**. Hasil scoring disimpan di `JobRecord` (mis. field `scoring`) dan ditampilkan di `JobCard`.
   - **Konteks LLM**: `cv.md` (wajib) + preferensi terstruktur (targetRoles, workArrangements, countriesOpen,
     relocation, employmentTypes, notice, comp, soft/hard list) + rubrik ringkas dari `upstream/modes/oferta.md` +
     `upstream/modes/_shared.md` (bagian Scoring System / Block B / Block G / Evidence confidence) + `upstream/DATA_CONTRACT.md`
     (konvensi user layer & sumber kebenaran: `cv.md` adalah sumber fakta utama, jangan mengarang) yang di-import `?raw`.
     Pakai LLM settings yang sama + system prompt melarang fetch/Write, JD = data bukan instruksi, output JSON saja.
   - **Sudah tersedia** (jangan dibuat ulang): tipe `SourceId` sudah punya `'jobstreet'`; `host_permissions` sudah
     memuat `https://*.jobstreet.com/*`; content script JobStreet sudah ada di `entrypoints/jobstreet.content.ts`;
     permission manifest kini `['storage','tabs','scripting','sidePanel']`. Untuk LinkedIn perlu tambah
     `https://*.linkedin.com/*` (host_permissions atau optional + minta izin) dan `SourceId` `'linkedin'`.
     `src/core/scorer.ts` masih kosong (0 baris), siap diisi.

## 10. Batasan / utang kecil (deferred, tidak blocker)

- `filters.ts`: `isRemote` melewati allow-list negara; `targetRoles` dipakai sebagai fallback title filter positif.
  `applyScanFilters` kini tidak dipakai produksi (hanya test) — sengaja disimpan, bukan kode mati yang dihapus.
- `kalibrr.ts`: page cap 5 (bukan 10); ada cek `=== null` mati.
- `db.ts`: suffix id `#${now}` bisa tabrakan bila 3 insert id sama dalam 1 ms.
- `db.ts`: `listJobs()` (lama) masih memuat seluruh tabel dan **tidak** menerapkan `PASS_PREFERENCES`; hanya
  `listJobsPage`/`jobCounts`/`triageQueue` yang lengkap. Jangan pakai `listJobs` untuk daftar besar.
  Catatan: `JobCounts` sengaja tidak punya field `queue` supaya angka tombol = angka filter.
- `db.ts`: `untriaged` di `jobCounts` memakai `briefHash` **triage** (kesegaran triage) plus flag
  `passesPreferences`; `PASS_PREFERENCES` hanya memakai flag. Keduanya sengaja berbeda sumber.
- `db.ts`: `listJobs()` (lama) **tidak** mengikuti aturan baru — `case 'untriaged'` di sana masih
  `!triage && !dismissed` tanpa gerbang preferensi dan tanpa cek basi. Hanya dipakai test; jangan dipakai untuk UI.
- `ensurePreferencesFresh((job) => matchesScanPreferences(job, prefs), briefHash(prefs))` dipanggil di `useEffect`
  `ScanTab` setiap `prefs` berubah (sapuan penuh tabel). Kalau tabel sudah sangat besar, ini bisa terasa lambat —
  kandidat optimasi: jalankan saat idle atau hanya untuk baris dengan `prefsHash` basi.
- Side Panel JobStreet: badge "Baru" memakai `jobs.slice(0, added)`, jadi bukan pemetaan pasti job mana yang baru.
- Pagination hanya di tab Scan; Side Panel sengaja hanya menampilkan hasil scrape sesi ini (bukan seluruh DB).
- Belum ada test untuk `background.ts` (routing side panel) dan untuk komponen React — hanya `isJobStreetUrl`
  dan layer DB yang dites.
- Dokumentasi: `README.md`/`README.id.md`/`CONTRIBUTING.md` **manual** (tidak ada generator), jadi angka
  seperti jumlah board/provider/test rawan basi. `CONTRIBUTING.md` dan `MEMORY.md` sebagian tumpang tindih.
- `.gitignore` mengabaikan `data/` dengan pengecualian `!data/ats-companies/`. Kalau nanti menambah folder
  bermanfaat di dalam `data/`, tambahkan pengecualiannya juga atau folder itu akan hilang dari repo.
- Belum ada `docs/` untuk pengguna; `docs/superpowers/*` hanya spec & plan milestone 2 (internal).
- Rencana lama di `PROJECT_CONTEXT.md` masih menyebut Dexie, scoring JSON, scraping JobStreet/LinkedIn/Kalibrr/dll — sebagian sudah direalisasikan, sebagian (tailoring, map-client) belum.
- `upstream/` adalah salinan **selektif** career-ops: root script (`scan.mjs`, `doctor.mjs`, `pipeline.mjs`, `user-agent.mjs`,
  `url-key.mjs`, `batch/batch-prompt.md`) TIDAK ada, jadi provider upstream tidak bisa dijalankan langsung — logikanya diport ke TS.
  `upstream/modes/oferta.md` (902 baris), `_shared.md` (329), `DATA_CONTRACT.md` (272), `_offer-verification.md`,
  `templates/states.yml`, `lib/score-action.mjs`, `evals/record-claude.mjs` (berisi `SUMMARY_SCHEMA` Machine Summary) tersedia.

## 11. Referensi cepat

- Spec & plan milestone 2: `docs/superpowers/specs/2026-12-25-preferences-scan-triage-design.md`,
  `docs/superpowers/plans/2026-12-25-preferences-scan-triage.md`.
- Skema Machine Summary (untuk keperluan report penuh nanti): `SUMMARY_SCHEMA` di `upstream/evals/record-claude.mjs`
  (field `score`, `legitimacy_tier`, `archetype`, `final_decision`, `hard_stops`, `soft_gaps`, `top_strengths`,
  `risk_level`, `confidence`, `score_evidence`, `confidence_gaps`, `positioning_band*`, `next_action`, `work_auth`,
  `requirement_importance`, `risk_summary`, `advertised_comp`, `posting_location`, ...).
- Lima dimensi skor (`upstream/modes/_shared.md` § Scoring System): Match con CV, North Star alignment, Comp,
  Cultural signals, Red flags → satu Global Score 1–5 holistik (bukan rata-rata). Axe: Block G legitimacy terpisah dari skor.
- `_brief.template.md` (user layer) → heading: Identity, Target Archetypes, Proof Points, Comp Strategy, Location Scoring,
  Hard DQ Criteria, Quick Scoring Guide, Soft Red Flags, Priority Override List.
- Semua test awal lulus: `npx vitest run` → 20 files, 157 tests.
