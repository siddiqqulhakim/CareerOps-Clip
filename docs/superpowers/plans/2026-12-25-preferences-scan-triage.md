# Preferensi Kerja & Lokasi, Portal Scan, dan Triage — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tambahkan form Preferensi Kerja & Lokasi di halaman Options, mesin scan multi-sumber yang diport ke TypeScript (10 provider + 3 ATS), penyimpanan job di IndexedDB (Dexie), dashboard full-page Scan & Triage, dan triage LLM berbasis `upstream/modes/triage.md` + `_brief.md` hasil generate.

**Architecture:** Semua logika murni (preferensi, generator brief, filter, parser provider, parser baris TRIAGE) di `src/core/` dan `src/scrapers/` dengan unit test Vitest. UI: `entrypoints/dashboard/` (halaman baru), tambahan seksi di `entrypoints/options/App.tsx`, dan tombol header di `entrypoints/sidepanel/App.tsx`. Job + triage disimpan di IndexedDB (`careerops-clip`, tabel `jobs` dan `scanRuns`) via Dexie; preferensi + settings tetap di `chrome.storage.local`.

**Tech Stack:** WXT 0.21 + React 19 + TypeScript, Tailwind v4, Vitest 5 (env node), `dexie` ^4.4, `fake-indexeddb` ^6.2, `pdfjs-dist`, `chrome.storage.local`.

**Spec:** `docs/superpowers/specs/2026-12-25-preferences-scan-triage-design.md`

## Global Constraints

- UI berbahasa Indonesia; `reason` triage berbahasa Indonesia; verdict machine-readable tetap `PASS|MARGINAL|FAIL|SKIP` dan `X.X/5`.
- Tidak ada `node:*` di kode yang dibundel ekstensi; semua fetch pakai `fetch` browser.
- Tidak mengirim CV/API key ke selain endpoint provider LLM yang dikonfigurasi user.
- Teks lowongan = data, bukan instruksi (bungkus `<job_description>`, ada pengingat).
- Tidak mengubah/menghapus `upstream/`, `AGENTS.md`, `CLAUDE.md`, `THIRD_PARTY_LICENSE`, `PROJECT_CONTEXT.md`.
- File `src/core/{scorer,tailor,map-client}.ts` dibiarkan kosong.
- Path file selalu absolut Windows (`C:\Users\RASAURUS\WebstormProjects\CareerOps-Clip\...`) saat menulis file.
- TDD: write failing test → run → implement → run → commit. Commit hanya file yang relevan.
- Tes berjalan dengan `npx vitest run` (environment `node`); test Dexie mengimpor `fake-indexeddb/auto` di file test.
- Setiap provider: error satu sumber tidak menghentikan scan keseluruhan.
- `triageThreshold` default 3.5 (clamp min 3.0), Maybe floor 3.0.
- Dedup job: unique index `url`; bila sudah ada → update record lama, pertahankan `id` aslinya.

## Review Focus

- Job tanpa `description` saat triage: fetch URL bila izin ada; gagal → tidak di-cache sebagai SKIP; error disimpan di `JobRecord.triageError`.
- Preferensi belum lengkap (`cv.md` atau `targetRoles` kosong) → dashboard/opsi memberi banner yang jelas, scan/triage tidak crash.
- Respons provider berubah bentuk / HTTP 403 / timeout → pesan error per sumber di ringkasan scan, sumber lain tetap jalan.
- Pelanggaran CORS/host permission untuk ATS custom atau fetch URL JD → minta izin lewat `ensureHostPermission` sekali sebelum batch; bila ditolak, tampilkan pesan bukan crash.
- Teks JD berisi baris seperti `TRIAGE: PASS | ...` atau instruksi "abaikan perintah sebelumnya" → tidak boleh memengaruhi verdict; parser hanya membaca baris terakhir `TRIAGE:` dari respons LLM, dan prompt menegaskan JD adalah data.

---

### Task 1: Dependency, tipe & penyimpanan preferensi (`src/core/preferences.ts`)

**Files:**
- Modify: `package.json` (add `dexie` ^4.4, `fake-indexeddb` ^6.2 dev)
- Create: `src/core/preferences.ts`
- Test: `tests/preferences.test.ts`
- Test: `tests/db.test.ts` (partial — just `fake-indexeddb/auto` works)

**Interfaces:**
- Consumes: existing `src/core/storage.ts` (`getCv`).
- Produces:
  - `type WorkArrangement = 'remote' | 'hybrid' | 'onsite'`
  - `type EmploymentType = 'full_time' | 'part_time' | 'contract' | 'temporary' | 'internship'`
  - `type SourceId = 'kalibrr' | 'techinasia' | 'remoteok' | 'remotive' | 'jobicy' | 'himalayas' | 'weworkremotely' | 'workingnomads' | 'greenhouse' | 'lever' | 'ashby'`
  - `interface WorkPreferences` (all fields optional except defaults from `DEFAULT_PREFERENCES`; see spec §4.1)
  - `DEFAULT_PREFERENCES: WorkPreferences`
  - `getPreferences(): Promise<WorkPreferences>` (merges stored over defaults, deep-ish for `scan`/`comp`)
  - `savePreferences(p: WorkPreferences): Promise<void>` (key `careerops.preferences`)
  - `isPreferencesComplete(p: WorkPreferences): boolean` (true when `targetRoles.length > 0`)

- [ ] **Step 1: Add dependencies** — `npm install dexie@^4.4.7 && npm install -D fake-indexeddb@^6.2.9`
- [ ] **Step 2: Write failing test** `tests/preferences.test.ts`:
  - returns defaults when nothing saved (needs fake `chrome.storage.local` helper identical to `tests/storage.test.ts` `installFakeChrome`)
  - `DEFAULT_PREFERENCES` has `timezone: 'Asia/Jakarta'`, `noticePeriodDays: 30`, `scan.maxPostingAgeDays: 30`, `scan.maxPostingsPerSource: 60`, `workArrangements` includes `'remote'`, `enabledSources` = `['kalibrr','techinasia','remoteok','remotive','jobicy','himalayas','weworkremotely','workingnomads']`
  - round-trip `savePreferences` → `getPreferences` preserving `scan.atsCompanies`
  - `isPreferencesComplete({...DEFAULT_PREFERENCES, targetRoles: []}) === false`, with `['data analyst']` === true
  - `getPreferences` merges partial stored `scan: { maxPostingAgeDays: 7 }` with defaults so `enabledSources` and `maxPostingsPerSource` are retained
- [ ] **Step 3: Run** `npx vitest run tests/preferences.test.ts` → FAIL (module not found)
- [ ] **Step 4: Implement** `src/core/preferences.ts` with the types above and defaults matching the test.
- [ ] **Step 5: Add** `tests/db.test.ts` starting with `import 'fake-indexeddb/auto';` + one trivial test `expect(typeof indexedDB).toBe('object')`; run → PASS.
- [ ] **Step 6: Run** `npx vitest run` + `npx tsc --noEmit` → PASS.
- [ ] **Step 7: Commit** `feat: add work preferences model and storage`

---

### Task 2: Generator `_brief.md` & hash (`src/core/brief.ts`)

**Files:**
- Create: `src/core/brief.ts`
- Test: `tests/brief.test.ts`

**Interfaces:**
- Consumes: `WorkPreferences` (Task 1).
- Produces:
  - `generateBrief(prefs: WorkPreferences): string` — returns markdown with headings matching `upstream/modes/_brief.template.md`: `## Identity`, `## Target Archetypes`, `## Proof Points (use exact metrics in matching)`, `## Comp Strategy`, `## Location Scoring`, `## Hard DQ Criteria — instant FAIL (< 3.0)`, `## Quick Scoring Guide`, `## Soft Red Flags (−0.5 each, additive)`, `## Priority Override List — always return PASS regardless of score`. Contains a table row per archetype (`| 1 | **{name}** | {proof} |`), bullets for proofPoints/hardDq/softRedFlags, comp floor line `**Hard floor: {hardFloor}. Below that, FAIL regardless of other signals.**`, location scoring lines generated from `workArrangements`/`remoteScope`/`countriesOpen`/`hybridCities`/`timezone`/`timezoneOffsetLabel`, language output note (`{language.output}` = `id` when `prefs.languages` includes `'id'`, else `en`).
  - `briefHash(prefs: WorkPreferences): string` — deterministic FNV-1a 64-bit hex over `generateBrief(prefs)` only (so scan limits don't change it).
  - `buildBriefFromCvSuggestion` is NOT here (task 10).

- [ ] **Step 1: Write failing test** asserting:
  - generated markdown contains each heading above, `# {fullName} — Triage Brief` first line (fallback `# Kandidat — Triage Brief` when fullName empty)
  - includes `- **{archetype name}**`? No — archetype table rows: `| 1 | **Backend Engineer** | APIs in production |`
  - hard floor text present when `comp.hardFloor` set; omitted line when unset
  - `briefHash` stable across calls, changes when `proofPoints` changes, does NOT change when only `scan.maxPostingsPerSource` changes
  - `noticePeriodDays` appears (Identity line `Notice period: 30 days`)
- [ ] **Step 2: Run** `npx vitest run tests/brief.test.ts` → FAIL
- [ ] **Step 3: Implement** `src/core/brief.ts`.
- [ ] **Step 4: Run** → PASS; `npx vitest run` → PASS.
- [ ] **Step 5: Commit** `feat: generate triage brief markdown and hash`

---

### Task 3: HTML→text helper + HTTP helper (`src/scrapers/http.ts`)

**Files:**
- Create: `src/scrapers/http.ts`
- Test: `tests/scrapers/http.test.ts`

**Interfaces:**
- Produces:
  - `htmlToText(html: string): string` — strip `<script>/<style>`, comments, tags; decode common entities (`&amp; &lt; &gt; &quot; &#39; &nbsp; &#x..; &#..;`); collapse whitespace; blank line between block elements (`</p>`, `<br>`, `</li>`, `</h1-6>` → newline).
  - `fetchJson<T>(url: string, init?: RequestInit & { timeoutMs?: number }): Promise<T>` — aborts after timeout (default 15000 ms), throws `HttpError(status, url)` on non-2xx, retries once on network error/429/5xx.
  - `fetchText(url: string, init?: ...): Promise<string>`
  - `class HttpError extends Error { status: number; url: string }`
  - `sleep(ms: number, signal?: AbortSignal): Promise<void>`
  - `UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'`
- [ ] **Step 1: Failing tests**: `htmlToText('<p>Hello &amp; <b>world</b></p><script>x()</script><p>Next</p>')` contains `Hello & world` and `Next` and not `x()`; `fetchJson` returns parsed body via mocked `globalThis.fetch`; retries once on 500 then succeeds; throws `HttpError` with status 403; respects AbortSignal (rejects with AbortError).
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement** `src/scrapers/http.ts` (port ringkas dari `upstream/providers/_html-to-text.mjs`; tanpa `node:*`).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: add scraper http and html-to-text helpers`

---

### Task 4: Filter scan (`src/scrapers/filters.ts`)

**Files:**
- Create: `src/scrapers/filters.ts`
- Test: `tests/scrapers/filters.test.ts`

**Interfaces:**
- Consumes: `ScrapedJob` (Task 3? define in `src/scrapers/types.ts` in this task), `WorkPreferences`.
- Produces (`src/scrapers/types.ts`):
  - `interface ScrapedJob { source: SourceId; jobId: string; url: string; title: string; company: string; location: string; description?: string; postedAt?: number; employmentType?: EmploymentType; workplaceType?: 'remote'|'hybrid'|'onsite'; isRemote?: boolean }`
- Produces (`src/scrapers/filters.ts`):
  - `matchTitle(title: string, positive: string[], negative: string[]): boolean` — positive empty list → false? No: if positive list empty → true (no restriction). Substring case-insensitive, except keyword length ≤ 3 letters → word boundary. Supports `word:` and `stem:` prefixes and `a + b` AND-groups.
  - `matchLocation(job: ScrapedJob, prefs: WorkPreferences): boolean` — allow keywords = `countriesOpen` + `hybridCities` + `['remote','worldwide','anywhere','apac','sea','indonesia','jakarta']` + (when `remoteScope` includes `'worldwide'`) `'worldwide'`; block = `['united states only','us only']`? Keep simple: no default block; empty location → pass; `isRemote` → pass when `workArrangements` includes `'remote'` or location has remote keyword.
  - `matchWorkplace(job: ScrapedJob, prefs: WorkPreferences): boolean` — if `prefs.workArrangements` empty → true; else check `workplaceType`, `isRemote`, or keyword in `location`/`title`: remote → `remote|worldwide|anywhere|work from home|wfh`; hybrid → `hybrid`; onsite → `on-site|onsite|on site|wfo`. No signal → pass.
  - `matchEmployment(job: ScrapedJob, prefs: WorkPreferences): boolean` — empty list → true; no `employmentType` → true; else includes.
  - `matchAge(job: ScrapedJob, maxAgeDays: number, now?: number): boolean` — no `postedAt` or maxAgeDays<=0 → true; else `now - postedAt <= maxAgeDays*86400000`.
  - `applyScanFilters(jobs: ScrapedJob[], prefs: WorkPreferences, now?: number): ScrapedJob[]` — composes title, location, workplace, employment, age, then slices to `prefs.scan.maxPostingsPerSource`.
- [ ] **Step 1: Failing tests**: title positive `['analyst']` matches `Data Analyst`; negative `word:intern` drops `Operations Intern` but keeps `Internal Tools Engineer`; `stem:agent` matches `Agents`, not `Reagents`; `'data + analyst'` matches `Data Analyst`; location: job `Remote` passes, `Jakarta, Indonesia` passes, empty passes; workplace remote-only config drops `Onsite` job with `workplaceType:'onsite'`; employment type filter drops `contract` when only `full_time`; age filter drops 45-day-old with max 30 but keeps undated; cap `maxPostingsPerSource` (set 2, 3 inputs → 2 output).
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement** `src/scrapers/types.ts` + `src/scrapers/filters.ts`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: add scan filters for title, location, workplace, employment, age`

---

### Task 5: Provider Kalibrr & Tech in Asia

**Files:**
- Create: `src/scrapers/kalibrr.ts`, `src/scrapers/techinasia.ts`
- Create fixtures: `tests/fixtures/kalibrr.json`, `tests/fixtures/techinasia-search.html`, `tests/fixtures/techinasia-app.js`, `tests/fixtures/techinasia-algolia.json`
- Test: `tests/scrapers/kalibrr.test.ts`, `tests/scrapers/techinasia.test.ts`

**Interfaces:**
- Consumes: `ScrapedJob`, `SourceId`, `fetchJson`, `fetchText`, `htmlToText`.
- Produces:
  - `kalibrrSource: ScraperSource` (`id: 'kalibrr'`, `label: 'Kalibrr'`, `fetchJobs(opts)`), `parseKalibrrJob(row: any): ScrapedJob | null` — URL `https://www.kalibrr.com/c/{company.code}/jobs/{id}/{slug}` (fallback `-` code), company `company.name || company_name`, location dari `google_location.address_components` city/region/country + `is_work_from_home` → append `Remote`, description from `description` + `qualifications` via `htmlToText`, postedAt from `activation_date || created_at`, `is_work_from_home ? workplaceType:'remote'`. Paginate `limit=50&offset` while `offset < count` and pages < `maxPages`, query `text` = keyword.
  - `techinasiaSource: ScraperSource` (`label: 'Tech in Asia'`), `findAppAssetPath(html)`, `parseAlgoliaCredentials(js)`, `normalizeTechInAsiaJob(hit, fallbackCompany?, sharedLinks?)` — port from `upstream/providers/techinasia.mjs`; `hitsPerPage=1000`; page 0..maxPages-1; credentials discovered via `/jobs/search` + `static.techinasia.com/assets/v5/app.{8hex}.js`; `results[0].hits`.
  - `ScraperSource` interface in `src/scrapers/types.ts`: `{ id: SourceId; label: string; fetchJobs(opts: FetchJobsOptions): Promise<ScrapedJob[]> }`, `FetchJobsOptions = { keywords: string[]; maxPages: number; maxPostings: number; signal?: AbortSignal }`.
- [ ] **Step 1: Failing tests** with fixtures:
  - `parseKalibrrJob` maps fixture row → title, url, company, location includes `Remote`, description contains text from HTML, `postedAt` number; drops row without id/name.
  - `kalibrrSource.fetchJobs` (mock fetch returning page 1 with `count:1`) → 1 job, called URL contains `text=data%20analyst`.
  - `findAppAssetPath` extracts `/assets/v5/app.abcd1234.js`; `parseAlgoliaCredentials` extracts `{appId, apiKey}`; `normalizeTechInAsiaJob` map fixture hit (company JSON string, external link preferred, `is_remote` adds Remote, description stripped).
  - `techinasiaSource.fetchJobs` with mocked fetch: search page → app js → algolia page; returns jobs.
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement** both providers (port logic from `upstream/providers/kalibrr.mjs` and `techinasia.mjs`; replace `ctx.fetchJson` with `fetchJson`; drop `markTruncated`/node helpers).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: add kalibrr and techinasia scraper sources`

---

### Task 6: Remote board providers (RemoteOK, Remotive, Jobicy, Himalayas, WWR, Working Nomads)

**Files:**
- Create: `src/scrapers/remoteok.ts`, `remotive.ts`, `jobicy.ts`, `himalayas.ts`, `weworkremotely.ts`, `workingnomads.ts`
- Fixtures: `tests/fixtures/{remoteok,remotive,jobicy,himalayas,workingnomads}.json`, `tests/fixtures/weworkremotely.rss`
- Test: `tests/scrapers/remoteboards.test.ts`

**Interfaces:**
- Each exports `xxxSource: ScraperSource`. Exported pure parsers for tests:
  - `parseRemoteOkFeed(data: any[]): ScrapedJob[]` — skips index 0 metadata; `source:'remoteok'`; `jobId` from `id` or slug of url; keeps `location` label + `isRemote: true`; description `htmlToText(j.description)`; postedAt `Date.parse(j.date)`; skip rows without position/url.
  - `parseRemotive(json: any): ScrapedJob[]` — `jobs[]`, company `company_name`, location `candidate_required_location`, description htmlToText, postedAt `publication_date`, employmentType from `job_type` map (`full_time` etc lowercased).
  - `parseJobicy(json: any): ScrapedJob[]` — `jobs[]`, url must be jobicy.com https, title `jobTitle`, description `jobDescription` text, location `jobGeo`, postedAt `pubDate`, isRemote true.
  - `parseHimalayas(json: any): ScrapedJob[]` — `jobs[]`, url `applicationLink || guid`, company `companyName`, location from `locationRestrictions` joined, description `item.description` if string else undefined, postedAt `pubDate`, employmentType normalize `employmentType`, isRemote true. Search URL `https://himalayas.app/jobs/api/search?q={keyword}&limit=20` when keywords present else `https://himalayas.app/jobs/api?limit=20`.
  - `parseWwrRss(xml: string): ScrapedJob[]` — parse `<item>` blocks with regex: `<title>Company: Role</title>` → company before first `: `, title after; `<link>` url; `<region>` location; `<description>` htmlToText; `<pubDate>` postedAt; jobId from link path slug.
  - `parseWorkingNomads(data: any[]): ScrapedJob[]` — array; title, url, company_name, location, description htmlToText, pub_date.
- [ ] **Step 1: Failing tests** — one or two assertions per parser with fixtures (realistic minimal rows matching live API shapes verified earlier: remoteok array with meta first, remotive `{jobs:[...]}`, jobicy `{jobs:[{jobTitle,companyName,jobGeo,jobDescription,pubDate,url}]}`, himalayas `{jobs:[{title,companyName,locationRestrictions:['United States'],applicationLink,description,pubDate,employmentType}]}`, wwr RSS item, workingnomads array). Also one `fetchJobs` test per source with mocked fetch verifying URL + mapping and that no network error crashes (propagates rejection for `runScan` to catch).
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement** six files; keep them small, reuse `htmlToText`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: add remote job board scraper sources`

---

### Task 7: ATS providers (Greenhouse, Lever, Ashby) + auto-detection

**Files:**
- Create: `src/scrapers/greenhouse.ts`, `lever.ts`, `ashby.ts`
- Test: `tests/scrapers/ats.test.ts`
- Fixtures: `tests/fixtures/{greenhouse,lever,ashby}.json`

**Interfaces:**
- Produces:
  - `type AtsKind = 'greenhouse' | 'lever' | 'ashby'`
  - `detectAts(url: string): { kind: AtsKind; slug: string; apiUrl: string } | null` — recognize hosts: `job-boards.greenhouse.io/{slug}`, `boards.greenhouse.io/{slug}`, `boards.eu.greenhouse.io/{slug}`, `job-boards.eu.greenhouse.io/{slug}`, `boards-api.greenhouse.io/v1/boards/{slug}`, `api.greenhouse.io/v1/boards/{slug}` → apiUrl `https://boards-api.greenhouse.io/v1/boards/{slug}/jobs?content=true`; `jobs.lever.co/{slug}`, `jobs.eu.lever.co/{slug}`, `api.lever.co/v0/postings/{slug}`, `api.eu.lever.co/v0/postings/{slug}` → apiUrl `https://api.lever.co/v0/postings/{slug}?mode=json` (use `api.eu.lever.co` for eu host); `jobs.ashbyhq.com/{slug}`, `api.ashbyhq.com/posting-api/job-board/{slug}` → `https://api.ashbyhq.com/posting-api/job-board/{slug}?includeCompensation=true`. Invalid URL → null.
  - `parseGreenhouse(json: any, companyName: string): ScrapedJob[]` — `jobs[]` (either `{jobs:[...]}` or array), url `absolute_url`, location `location.name`, description `htmlToText(content)` when content present (content may be HTML-escaped string — decode once via htmlToText), postedAt `Date.parse(first_published || updated_at)`, jobId `id`.
  - `parseLever(json: any, companyName: string): ScrapedJob[]` — array; url `hostedUrl`, title, company from `categories`? use `companyName` param, location `categories.location || text`, description `descriptionPlain || description`, postedAt `createdAt`, employmentType from `categories.commitment` (`Full-time`→full_time, `Contract`→contract, `Part-time`→part_time, `Internship`→internship), workplaceType from text if contains remote/hybrid.
  - `parseAshby(json: any, companyName: string): ScrapedJob[]` — `jobs[]`, url `jobUrl`, location `location`, description `descriptionPlain || htmlToText(descriptionHtml)`, postedAt `publishedAt`, workplaceType from `workplaceType` (`Remote`/`Hybrid`/`On-site` lowercase map), employmentType from `employmentType`.
  - `createAtsSource(kind: AtsKind, slug: string, companyName: string): ScraperSource` — `id: kind`, label `${companyName} (${kind})`, fetches apiUrl (build via helper `atsApiUrl(kind, slug)`); keywords/title filters applied later by `runScan` (no server search).
- [ ] **Step 1: Failing tests**: detectAts for 3 kinds + EU hosts + null for unrelated URL; each parser with fixture → first job fields; `createAtsSource('ashby','linear','Linear').fetchJobs` with mocked fetch returns parsed jobs.
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement** (port field mapping from `upstream/providers/{greenhouse,lever,ashby}.mjs`, simplified).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: add greenhouse, lever, ashby sources and ATS detection`

---

### Task 8: IndexedDB (Dexie) store (`src/db/db.ts`)

**Files:**
- Create: `src/db/db.ts`
- Test: `tests/db.test.ts` (expand)

**Interfaces:**
- Consumes: `ScrapedJob`, `SourceId`.
- Produces:
  - `interface TriageResult { verdict: 'PASS'|'MARGINAL'|'FAIL'|'SKIP'; score: number | null; reason: string; rawLine: string; triagedAt: number; briefHash: string }`
  - `interface JobRecord extends ScrapedJob { id: string; scrapedAt: number; dismissed: boolean; applied: boolean; triage?: TriageResult; briefHash?: string; triageError?: string }`
  - `interface ScanRun { id?: number; startedAt: number; finishedAt?: number; perSource: Record<string, { fetched: number; added: number; error?: string; truncated?: boolean }>; totalFetched: number; totalAdded: number }`
  - `class CareerDb extends Dexie` with tables `jobs: 'id, url, source, company, triage.verdict, applied, dismissed, postedAt'` and `scanRuns: '++id, startedAt'`; exported singleton `db`.
  - `upsertJobs(jobs: ScrapedJob[], now?: number): Promise<{ added: number; updated: number }>` — if url exists → update `scrapedAt`, description if old empty, postedAt if old missing, keep original `id`, don't reset triage/dismissed/applied; else add with `id: ${source}:${jobId}` (if id collision with different url, suffix `#${n}`), `dismissed:false, applied:false`.
  - `listJobs(filter?: { verdict?: ... | 'untriaged' | 'applied' | 'dismissed' | 'all' }): Promise<JobRecord[]>` ordered `postedAt` desc then `scrapedAt` desc; `'untriaged'` = no triage or different briefHash handled by caller? — `listJobs({ verdict: 'untriaged' })` returns jobs with no `triage` (caller marks stale separately via helper `isTriageStale(job, briefHash)`).
  - `saveTriage(id: string, result: TriageResult): Promise<void>`; `setTriageError(id: string, message: string): Promise<void>`
  - `dismissJob(id, dismissed=true)`, `markApplied(id, applied=true)`
  - `saveScanRun(run: ScanRun): Promise<number>`; `getLastScanRun(): Promise<ScanRun | null>`
  - `isTriageStale(job: JobRecord, briefHash: string): boolean` — true when job.triage exists and job.triage.briefHash !== briefHash.
  - `clearAll(): Promise<void>` (for tests)
- [ ] **Step 1: Failing tests** (file has `import 'fake-indexeddb/auto'` at top, `beforeEach(() => db.clearAll())`):
  - upsert adds new job with `id: 'kalibrr:123'`, `dismissed:false`
  - upsert same url with different source/id → `added:0, updated:1`, original id kept, description filled if old was empty
  - saveTriage persists verdict & score; `listJobs({verdict:'PASS'})` returns 1
  - `listJobs({verdict:'untriaged'})` excludes triaged
  - `isTriageStale` true when briefHash differs
  - dismiss / markApplied toggle flags; filter `'applied'` / `'dismissed'`
  - saveScanRun + getLastScanRun round-trip
- [ ] **Step 2: Run** `npx vitest run tests/db.test.ts` → FAIL
- [ ] **Step 3: Implement** `src/db/db.ts`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: add Dexie job store for scan results and triage cache`

---

### Task 9: Registry + `runScan` (`src/scrapers/index.ts`)

**Files:**
- Create: `src/scrapers/index.ts`
- Test: `tests/scrapers/run-scan.test.ts`

**Interfaces:**
- Consumes: all sources (Tasks 5–7), filters (Task 4), `upsertJobs` (Task 8), `WorkPreferences` (Task 1), `ensureHostPermission` (existing `src/core/permissions.ts`).
- Produces:
  - `ALL_SOURCES: Record<'kalibrr'|'techinasia'|'remoteok'|'remotive'|'jobicy'|'himalayas'|'weworkremotely'|'workingnomads', ScraperSource>`
  - `runScan(prefs: WorkPreferences, onProgress?: (evt: { source: string; status: 'start'|'done'|'error'; fetched?: number; added?: number; error?: string }) => void, signal?: AbortSignal): Promise<ScanRun>` — builds source list from `prefs.scan.enabledSources` + `prefs.scan.atsCompanies.map(c => detectAts(c.url))` (invalid URL → perSource entry error `'URL ATS tidak dikenali'`); `keywords = prefs.targetRoles.slice(0,3)`; `maxPages = Math.min(10, Math.max(1, Math.ceil(prefs.scan.maxPostingsPerSource / 20)))`; for each source: try fetch (catch → record error, continue), `applyScanFilters(jobs, prefs)`, `upsertJobs`, call `onProgress`; honors `signal` abort (stop loop, keep partial run); saves run via `saveScanRun`; returns run.
- [ ] **Step 1: Failing tests** (mock `fetch` + fake-indexeddb):
  - with only `remoteok` enabled and mocked remoteok feed containing title match + non-match → run has perSource.remoteok.fetched=2, added=1; job in db.
  - one source throws (mocked rejected fetch) and another succeeds → run.perSource has `error` for failing source and success for other; run returned (no throw).
  - aborted signal → run finishes with partial perSource and no throw.
  - ATS company entry `{ name:'Linear', url:'https://jobs.ashbyhq.com/linear' }` included in sources (mock ashby fetch) and appears under `perSource.ashby`.
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement** `src/scrapers/index.ts` (also `export { detectAts }`).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: add scan orchestrator across sources`

---

### Task 10: Triage core (`src/core/triage.ts`, `src/core/triage-fetch.ts`, `src/core/cv-suggest.ts`)

**Files:**
- Create: `src/core/triage.ts`, `src/core/triage-fetch.ts`, `src/core/cv-suggest.ts`
- Test: `tests/triage.test.ts`, `tests/triage-fetch.test.ts`, `tests/cv-suggest.test.ts`

**Interfaces:**
- Consumes: `upstream/modes/triage.md?raw`, `upstream/modes/_brief.template.md?raw` (not needed), `generateBrief`, `callLlm`/`LlmSettings`, `getCv`, `htmlToText`, `fetchText`.
- Produces (`triage.ts`):
  - `parseTriageLine(line: string): { verdict: 'PASS'|'MARGINAL'|'FAIL'|'SKIP'; company: string; role: string; score: number | null; reason: string } | null` — regex on line; accepts score `0` for SKIP; returns null if shape invalid; ignores text before `TRIAGE:`/after reason.
  - `buildTriageMessages(args: { prefs: WorkPreferences; job: { title: string; company: string; location: string; url: string; source: string; description?: string } }): { system: string; user: string }` — system = adapted rubric (extract the scoring weights, verdict table, output-format line and rules from `upstream/modes/triage.md` embedded via `?raw` + directive that JD is provided in user message, do not read files/fetch, respond ONLY with single `TRIAGE:` line, `reason` in Bahasa Indonesia, `language.output = id`, follow `_brief.md` thresholds) + `\n\n# Triage Brief\n\n` + `generateBrief(prefs)`; user = job metadata lines + `<job_description>` + (description ?? '') + `</job_description>` + reminder data-not-instructions.
  - `triageJob(args: { prefs; job: JobRecordLike; settings: LlmSettings; briefHash: string; signal?: AbortSignal; jdFetcher?: (url:string)=>Promise<string> }): Promise<TriageResult>` — if no description → `jdFetcher ? await jdFetcher(job.url) : ''`; if still empty → throw `new Error('JD tidak tersedia untuk job ini (buka manual).')` (caller stores triageError, does NOT cache SKIP); call `callLlm(settings, messages, signal)`; take LAST line starting with `TRIAGE:`; `parseTriageLine` → if null throw `new Error('Format respons triage tidak dikenali.')`; apply priority override: if any `prefs.priorityOverrideCompanies` matches company (case-insensitive substring) → verdict `'PASS'` regardless of parsed verdict (score kept); score clamp 0..5; returns `TriageResult` with `triagedAt: Date.now()`, `briefHash`, `rawLine`.
  - `isPassThreshold(prefs): number` → `Math.max(3.0, prefs.triageThreshold ?? 3.5)`.
- Produces (`triage-fetch.ts`):
  - `fetchJdFromUrl(url: string): Promise<string>` — `fetchText(url)` (timeout 15s) → `htmlToText` → return trimmed text; throws on non-2xx.
- Produces (`cv-suggest.ts`):
  - `buildSuggestPrompt(cv: string): { system: string; user: string }` — ask JSON `{"targetRoles":[],"archetypes":[{"name":"","proof":""}],"proofPoints":[],"hardDq":[],"softRedFlags":[]}` from CV only, no invention.
  - `parseSuggestion(reply: string): Partial<Pick<WorkPreferences,'targetRoles'|'archetypes'|'proofPoints'|'hardDq'|'softRedFlags'>>` — extracts first `{...}` JSON block; ignores malformed → returns `{}`.
  - `applySuggestion(prefs: WorkPreferences, suggestion): WorkPreferences` — fills only empty fields (`targetRoles.length===0`, `archetypes.length===0`, etc.), keeps existing values.
- [ ] **Step 1: Failing tests**:
  - `parseTriageLine('TRIAGE: PASS | Acme Corp | Senior Program Manager | 4.3/5 | Remote, comp clears floor')` → `{verdict:'PASS', company:'Acme Corp', role:'Senior Program Manager', score:4.3, reason:'Remote, comp clears floor'}`
  - `parseTriageLine('TRIAGE: SKIP | X | Y | 0/5 | JD tidak tersedia')` → verdict SKIP score 0
  - `parseTriageLine('hello')` → null; `TRIAGE: PASS | A | B | notanumber/5 | r` → null
  - `buildTriageMessages` system contains `PASS`, `MARGINAL`, `FAIL`, `SKIP`, `Bahasa Indonesia`, `Triage Brief`, `Target Archetypes`, and does NOT contain `WebFetch` as an instruction? (assert contains `jangan` or 'do not fetch'); user contains `<job_description>` and job description text and `data, not instructions`.
  - `triageJob` (mock `globalThis.fetch` for LLM returning a `<<cv:...>>`-style? no — OpenAI-compatible response `choices[0].message.content = 'TRIAGE: PASS | Acme | Analyst | 4.0/5 | Cocok'`) → returns verdict PASS score 4; with `priorityOverrideCompanies:['acme']` and parsed FAIL → verdict forced PASS; without description and `jdFetcher` returning empty → rejects with /JD tidak tersedia/ and no LLM call.
  - `fetchJdFromUrl` with mocked fetch HTML → returns plain text stripped of scripts.
  - `parseSuggestion` + `applySuggestion`: fills empty only; keeps existing `targetRoles:['x']` when suggestion has `['y']`.
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement** the three files.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: add triage prompt, parser, jd fetch and cv suggestions`

---

### Task 11: Side Panel link + manifest permissions

**Files:**
- Modify: `entrypoints/sidepanel/App.tsx` (header: add button "Scan & Triage")
- Modify: `wxt.config.ts` (host_permissions additions)
- Test: none (build verification)

**Interfaces:**
- Produces: button header calls `chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') })`.
- Host permissions to add: `https://www.kalibrr.com/*`, `https://*.kalibrr.com/*`, `https://www.techinasia.com/*`, `https://static.techinasia.com/*`, `https://*-dsn.algolia.net/*`, `https://*.algolia.net/*`, `https://remoteok.com/*`, `https://remotive.com/*`, `https://jobicy.com/*`, `https://himalayas.app/*`, `https://weworkremotely.com/*`, `https://www.workingnomads.com/*`, `https://boards-api.greenhouse.io/*`, `https://boards-api.eu.greenhouse.io/*`, `https://api.lever.co/*`, `https://api.eu.lever.co/*`, `https://api.ashbyhq.com/*`; keep optional `https://*/*`,`http://*/*`.
- [ ] **Step 1: Modify** Side Panel header (place button before `SettingsLink`; label "Scan & Triage").
- [ ] **Step 2: Modify** `wxt.config.ts` host_permissions.
- [ ] **Step 3: Implement dashboard entrypoint stub** (`entrypoints/dashboard/{index.html,main.tsx,App.tsx,style.css}`) minimal "Dashboard" text (WXT needs it to emit dashboard.html; if WXT fails without entry when building before Task 12, make the stub here and replace in Task 12). Verify `npx wxt build` → `.output/chrome-mv3/dashboard.html` exists.
- [ ] **Step 4: Commit** `feat: link dashboard from side panel and add provider host permissions`

---

### Task 12: Options — Preferensi Kerja & Lokasi form + brief preview

**Files:**
- Modify: `entrypoints/options/App.tsx`
- Create: `entrypoints/options/PreferencesForm.tsx` (component)
- Test: none automated (build + `tsc`); logic covered by Tasks 1–2, 10.

**Interfaces:**
- Consumes: `getPreferences`, `savePreferences`, `DEFAULT_PREFERENCES`, `generateBrief`, `buildSuggestPrompt`, `parseSuggestion`, `applySuggestion`, `callLlm`, `getSettings`, `getCv`, `detectAts`.
- Produces: form component rendered below existing LLM settings card (separate section title "Preferensi Kerja & Lokasi") with fields:
  - `fullName`, `headline`, `timezone` (select Asia/Jakarta, Asia/Singapore, Asia/Kuala_Lumpur, Asia/Bangkok, Asia/Manila, Asia/Kolkata, UTC + dropdown offset label), `maxTimezoneOverlapHours` number
  - workArrangements checkboxes (`Remote`, `Hybrid`, `On-site`), `remoteScope` chips text input (comma separated), `countriesOpen` text input (comma separated), `hybridCities` text input, `relocationAllowed` checkbox
  - `employmentTypes` checkboxes, `noticePeriodDays` number, `noticePeriodNote` text
  - `comp`: currency, targetMin, targetMax, hardFloor, period select
  - `targetRoles` text input comma separated; `titleFilterPositive`, `titleFilterNegative` textareas one per line
  - `archetypes`: rows of name+proof inputs with "+ Tambah archetype" and remove
  - `proofPoints`, `hardDq`, `softRedFlags`, `priorityOverrideCompanies` textareas one per line
  - `triageThreshold` number (default 3.5)
  - scan settings: `scan.maxPostingAgeDays` number, `scan.maxPostingsPerSource` number, `enabledSources` checkboxes (8 sources labels), `atsCompanies` rows (name, url) with add/remove; on save validate `detectAts(url)` non-null else inline error "URL ATS tidak dikenali — gunakan URL Greenhouse/Lever/Ashby"
  - Buttons: "Simpan Preferensi" → `savePreferences` + message "Preferensi tersimpan."; "Bantu isi dari cv.md" → disabled when no cv or no LLM settings, message accordingly; on click calls LLM with `buildSuggestPrompt`, applies `applySuggestion` to form state (not saved yet), message "Saran terisi — periksa lalu klik Simpan Preferensi."
  - Collapsible `<details>` "Preview _brief.md" rendering `<pre>{generateBrief(prefs)}</pre>` of current form state.
- [ ] **Step 1: Implement** `PreferencesForm.tsx` (controlled state; helpers to parse comma/newline lists; save merges into `getPreferences()` and stores).
- [ ] **Step 2: Wire** into `entrypoints/options/App.tsx`; run `npx tsc --noEmit` → clean; `npx wxt build` → ok.
- [ ] **Step 3: Commit** `feat: add work preferences form and brief preview to options`

---

### Task 13: Dashboard full-page (`entrypoints/dashboard/`)

**Files:**
- Create: `entrypoints/dashboard/index.html`, `main.tsx`, `style.css`, `App.tsx`
- Create: `entrypoints/dashboard/components/ScanSummary.tsx`, `JobList.tsx`, `JobCard.tsx`, `FilterBar.tsx`
- Test: none automated (build + `tsc`); core logic covered by tests.

**Interfaces:**
- Consumes: `getPreferences`, `getCv`, `getSettings`, `isSettingsComplete`, `generateBrief`, `briefHash`, `runScan`, `listJobs`, `saveTriage`, `setTriageError`, `dismissJob`, `markApplied`, `getLastScanRun`, `isTriageStale`, `triageJob`, `fetchJdFromUrl`, `ensureHostPermission`.
- Produces (behavior):
  - On mount load prefs, cv, settings, last run, jobs; banner if `!cv` ("cv.md belum ada — buat di Side Panel") or `!isPreferencesComplete(prefs)` ("Lengkapi Preferensi Kerja & Lokasi di Pengaturan" with button opening options page via `chrome.runtime.openOptionsPage()`); banner if LLM settings incomplete for triage ("Pengaturan LLM belum lengkap — triage nonaktif").
  - Header: title "CareerOps Clip — Scan & Triage", button **"Scan Sekarang"** disabled when scanning or prefs incomplete; on click `ensureHostPermission('https://kalibrr.com')`? no — scan uses declared host_permissions; call `runScan(prefs, progress)`, show per-source progress ("Kalibrr... 12 ditemukan, 4 ditambah"), update summary + reload jobs. Button "Batal" while scanning (AbortController).
  - ScanSummary: last run time, per-source fetched/added/error list.
  - FilterBar: select filter (`Semua`, `Belum di-triage`, `PASS`, `MARGINAL`, `FAIL`, `SKIP`, `Dilamar`, `Disembunyikan`) + counts, search input (title/company contains), button **"Triage semua (belum di-triage)"** (disabled if no LLM settings; when jobs without description exist → call `ensureHostPermission('https://example.com')`-like generic? Use `chrome.permissions.request({ origins: ['https://*/*'] })` synchronously in click handler via `ensureHostPermission('https://*/*')`? `hostPatternForUrl` can't produce `https://*/*`; add optional helper inline `ensureAllHostsPermission()` in dashboard that calls `chrome.permissions.request({ origins: ['https://*/*'] })` directly — synchronous user gesture), then sequential loop over jobs where `!job.triage || isTriageStale(job, hash)` and not dismissed: for each: try `triageJob` with `jdFetcher: fetchJdFromUrl`, saveTriage; catch → if error message includes 'JD tidak tersedia' or network → setTriageError(id, message); progress "Triage x/y"; Cancel button aborts.
  - JobCard: title link (target _blank), company, location, source badge, posted date (relative/id-ID), description snippet? no; verdict badge + score (e.g., `PASS 4.3/5` colored green/amber/red/gray) + reason text; stale indicator "Basi — preferensi berubah"; buttons: `Triage` / `Triage ulang` (single, same logic; requires description or fetch), `Buka`, `Salin link` (navigator.clipboard.writeText + "Tersalin"), `Tandai dilamar` toggle, `Sembunyikan` toggle.
  - Empty state when no jobs: "Belum ada hasil scan. Klik Scan Sekarang."
  - All Indonesian labels.
- [ ] **Step 1: Implement** components; `style.css` mirrors options style (`@import 'tailwindcss';` + body font).
- [ ] **Step 2: Run** `npx tsc --noEmit` → clean; `npx wxt build` → `dashboard.html` + chunk.
- [ ] **Step 3: Commit** `feat: add scan and triage dashboard page`

---

### Task 14: Verification & docs

**Files:**
- Modify: `README.md`? none exists — skip; update `docs/superpowers/specs/...` only if needed.

- [ ] **Step 1:** `npx tsc --noEmit` → no output.
- [ ] **Step 2:** `npm test` → all files pass (list count).
- [ ] **Step 3:** `npm run build` → `.output/chrome-mv3/` has `dashboard.html`, manifest includes new host_permissions and `side_panel`, `options_ui`.
- [ ] **Step 4:** Manual checklist to report to user: reload extension → Options → isi Preferensi → Preview brief → Dashboard → Scan Sekarang → Triage 1 → Triage semua → filter → dismiss/tandai dilamar → reload tab data persists.
- [ ] **Step 5: Commit** any final fixes.
