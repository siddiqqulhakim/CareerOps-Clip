# CareerOps-Clip

**Bahasa Indonesia: [README.id.md](README.id.md)**

A Chrome extension (Manifest V3) that runs an AI-assisted job search entirely inside your browser:
turn your CV into Markdown, define what you are looking for, scan job boards, and triage each posting
against your CV — with your own LLM API key and no server in between.

Built for the Indonesian market first (Kalibrr, Tech in Asia, JobStreet) plus global remote boards and
company ATS boards.

> **Status: alpha (v0.1.0).** The only official way to use it today is to build it from source —
> see [Installation](#installation). A Chrome Web Store listing is not available yet.

---

## Features

- **CV ingest** — upload a CV as PDF (or paste text) and convert it to Markdown with your LLM.
  Scanned PDFs without a text layer are detected and rejected with a clear message instead of being
  sent to the model.
- **Work preferences** — target roles, work arrangement (remote/hybrid/on-site), countries, employment
  types, notice period, salary target, and title filters. A human-readable brief is generated from
  these and used by triage.
- **Job scanning** — 19 sources: 14 job boards plus per-company ATS boards. See
  [Job sources](#job-sources).
- **Preference filtering** — every scanned posting is stored; filtering happens through a stored flag
  so you can change your preferences later without re-scanning.
- **Pagination** — the job list is read page by page from the local database (50 per page, options
  25/50/100), so a very large result set never has to fit in memory.
- **Triage** — ask the LLM to score each posting against your CV and brief, and get a verdict
  (`PASS` / `MARGINAL` / `FAIL` / `SKIP`) with a written reason.
- **JobStreet side panel** — open a JobStreet search or job detail page, click the extension icon, and
  scrape that page with one button. No aggressive scrolling or pagination automation: it reads the
  page you opened.
- **Google Dork side panel** — generate ATS-focused Google queries from your preferences, open a
  query in a new tab (Web-only `udm=14`, `filter=0`, age filter), then scrape the Google results page
  from the side panel. Only ATS links (Greenhouse, Lever, Ashby, Workable, SmartRecruiters) are kept;
  pagination is manual so it does not trigger CAPTCHAs.
- **Lazy ATS company picker** — search the 21,136 bundled ATS board URLs by name/URL and ATS type
  without bundling the data into the app script or rendering all rows at once. Bulk selection is
  capped or confirmed, and scans run ATS sources with a concurrency limit of 5 plus a Cancel button.
- **Local-first storage** — settings and CV in `chrome.storage.local`, job postings in IndexedDB.

---

## Status & roadmap

This section is deliberately explicit, because a feature list alone would overstate what works today.

**Available now**

| Feature | Notes |
|---|---|
| CV upload (PDF / paste) → Markdown | Uses your LLM; scanned PDFs rejected |
| Work preferences + generated brief | Stored locally |
| 14 job boards + 5 ATS boards | 8 boards enabled by default |
| Preference filtering with a stored flag | Survives preference changes |
| Paginated job list | 50/page (25/50/100) |
| LLM triage with verdict + reason | `PASS` / `MARGINAL` / `FAIL` / `SKIP` |
| JobStreet scrape from the side panel | Reads the page you have open |
| Google Dork generator + SERP scrape | ATS-only whitelist, manual pagination |
| Lazy ATS picker (21,136 URLs) | Search/type filter, capped bulk select |
| Mark as applied / hide a posting | Light tracking only |

**Not available yet**

| Feature | Where it stands |
|---|---|
| Numeric 1–5 scoring report | Not implemented (`src/core/scorer.ts` is empty) |
| LinkedIn scraping | Not implemented; planned as a side-panel flow like JobStreet |
| CV tailoring per job | Not implemented |
| Cover letters | Not implemented |
| Application tracker | Not implemented beyond the job list flags |

---

## Job sources

**14 job boards.** Eight are enabled by default; the rest are opt-in via checkboxes in
Settings → **"Sumber aktif"**.

| Enabled by default | Opt-in |
|---|---|
| Kalibrr, Tech in Asia, RemoteOK, Remotive, Jobicy, Himalayas, WeWorkRemotely, WorkingNomads | NoDesk, Jobspresso, Arbeitnow, 4 Day Week, Startup Jobs, Hacker News "Who is hiring?" |

**5 per-company ATS boards** (add company URLs in Settings → **"Perusahaan ATS"**, or use the lazy
picker there): Greenhouse, Lever, Ashby, Workable, SmartRecruiters.

**JobStreet** works differently on purpose. Its public API blocks external requests, so instead of
scanning it server-side the extension reads the JobStreet page you already have open, through a content
script you trigger from the side panel.

**Google Dork** is a manual, page-by-page source. The extension builds queries from your target roles,
remote scope/countries and posting age, opens `google.com/search` with `udm=14`, `filter=0` and `tbs`,
and the side panel scrapes the open results page for whitelisted ATS links. It does not auto-paginate
or auto-scroll, and stores results in the same job database as other sources.

The repository also ships `data/ats-companies/` — 21,136 ATS board URLs collected from public company
registries, ready to paste into the "Perusahaan ATS" field. This data is intentionally committed (it is
public URL data, useful to every user), unlike your own CV and results, which `.gitignore` keeps out of
version control.

---

## Installation

Node.js `^22.12`, `^24`, or `>=26` is required (that is the intersection of what Vite, WXT and Vitest
support), plus npm.

```bash
git clone https://github.com/siddiqqulhakim/CareerOps-Clip.git
cd CareerOps-Clip
npm install
npm run build
```

`npm run build` writes the extension to `.output/chrome-mv3/`.

Then load it in Chrome:

1. Open `chrome://extensions`
2. Enable **Developer mode** (top right)
3. Click **Load unpacked** and select the `.output/chrome-mv3` folder

**Important:** every time you run `npm run build` again, go back to `chrome://extensions` and press
**Reload** on the extension card. Chrome keeps running the old build until you do.

---

## Usage

1. **Add your CV.** Open the extension (the toolbar icon opens the app tab), go to the
   **"Preview CV"** tab, and upload a PDF or paste the text. Review the Markdown result and save it.
2. **Connect an LLM.** In **"Pengaturan"**, pick a provider preset (OpenAI, Anthropic, Gemini,
   OpenRouter, Ollama, or a custom OpenAI-compatible endpoint), enter your API key and model, then use
   **"Tes Koneksi"** to confirm it works.
3. **Set your preferences.** Still in **"Pengaturan"**, fill in **"Preferensi Kerja & Lokasi"** —
   at minimum your target roles. There is a **"Bantu isi dari cv.md"** button that proposes values
   from your CV.
4. **Scan.** Go to the **"Scan & Triage"** tab and click **"Scan Sekarang"**. Progress is shown per
   source, and one failing source does not stop the others.
5. **Review the results.** The list defaults to **"Lolos preferensi"** (passes your preferences).
   Switch to **"Semua (sebelum filter)"** to see every stored posting before filtering. Both views are
   paginated, and the search box filters in the database rather than in memory.
6. **Triage.** Click **"Triage"** on a posting, or **"Triage semua"** to process the whole queue. Each
   posting costs one LLM call, so a queue larger than 50 asks for confirmation first.
7. **JobStreet.** Open any JobStreet search or job detail page, click the extension icon — the side
   panel opens instead of a tab — then click **"Scrape JobStreet"**. Results from that session are
   listed in the panel, and **"Buka Dashboard"** takes you to the full list.
8. **Google Dork.** In **"Scan & Triage"** use the **"Google Dork (Remote Global)"** section to open a
   generated query in a new tab. On the Google results page click the extension icon to open the side
   panel, set **"Jumlah halaman"** (default 3, max 10), then click **"Scrape Halaman Ini"**. The
   extension clicks the Google **Next** button (`#pnnext`) page by page in that tab — waiting for
   the reload/SPA navigation — and scrapes each page (it stops on CAPTCHA, no next page, or timeout,
   and **"Batal scan"** aborts). Scraped ATS links are saved to the same local job database and appear
   in the dashboard.
9. **ATS picker.** In **"Pengaturan"** → **"Perusahaan ATS"**, open the lazy picker to search the
   bundled 21,136 ATS URLs by name/URL and type, then select results. Bulk selection is capped or
   confirmed because each company is one API request during a scan; ATS scans use a worker pool of 5
   and can be stopped with **"Batal scan"**.

Triage only ever covers postings that pass your preferences, so a large scan does not turn into a large
LLM bill. You can still triage a single posting manually from the unfiltered view.

---

## Privacy

**Your CV text and job posting text are sent to the LLM provider you configure — not to any server
run by this project.** There is no backend: the extension talks directly from your browser to the
provider you choose, which means your data is handled under that provider's terms and privacy policy.

- Your API key is stored in `chrome.storage.local`, in your browser profile. It is never sent anywhere
  except the provider endpoint you configured.
- Job postings, triage results, and your CV are stored locally in `chrome.storage.local` and IndexedDB.
- The extension does not submit applications, and it never presses Submit, Send, or Apply on your
  behalf.
- If you point the extension at a third-party gateway instead of a provider you trust, your CV and
  posting text pass through that gateway.

Treat your API key like a password. If it has ever been shared in plain text, rotate it.

---

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| "Tidak dapat terhubung ke provider LLM" | The provider host is not permitted, or a custom gateway rejects the extension's CORS preflight | Open **"Pengaturan"** and use **"Simpan"** / **"Tes Koneksi"** so the extension can request the host permission. A gateway must accept requests from a `chrome-extension://` origin. |
| Side panel says the content script is not active | The page was loaded before the extension was (re)loaded | Reload the JobStreet or Google results page, then click the icon again. |
| Clicking the icon opens a tab instead of the side panel | The active tab is not a JobStreet or Google results page | That is intended: the side panel is only offered on `*.jobstreet.com` and `www.google.com/search*`. |
| Google returns a CAPTCHA or no results | Too many automated requests (too many pages), a real CAPTCHA block, or the query is too narrow | Solve the CAPTCHA in the Google tab, lower **"Jumlah halaman"** (default 3), or adjust/narrow the query. |
| ATS scan is slow or returns HTTP 429 | Too many ATS companies selected at once | Reduce the selection in the picker, keep scans small, or press **"Batal scan"**. |
| The extension still behaves like the old build | Chrome has not reloaded the unpacked extension | `chrome://extensions` → **Reload** on the extension card. |
| A key or model from a gateway returns an empty response | Reasoning models can spend the whole token budget on a thinking block, leaving no text | Use a non-reasoning model, or a gateway that supports disabling thinking. The extension already retries once without thinking. |
| PDF CV is rejected as unreadable | A scanned image PDF with no text layer | Paste the CV text instead of uploading the file. |
| A scan returns "0 ditemukan" | The title filter has nothing to match | Check the target roles in your preferences; leave the title filters empty to widen the search. |
| The list looks empty although a scan added jobs | The preference filter is hiding them | Switch the filter to **"Semua (sebelum filter)"**. |
| Many postings show "Di luar preferensi" | Your preferences are narrower than the scan | Adjust the preferences; the stored postings will be re-evaluated. |

---

## Development

```bash
npm run dev          # WXT dev mode with hot reload
npx tsc --noEmit     # type check
npx vitest run       # run the test suite (33 files, 263 tests)
npm run build        # production build into .output/chrome-mv3
```

Stack: WXT 0.21, React 19, TypeScript, Tailwind CSS v4, Vite 7, Dexie 4 (IndexedDB), pdf.js,
Vitest 5 (Node environment). See [CONTRIBUTING.md](CONTRIBUTING.md) for architecture notes and the
conventions that are easy to get wrong.

---

## License & credits

MIT — see [LICENSE](LICENSE).

This project is a standalone reimplementation inspired by **[career-ops](https://github.com/career-ops-hq/career-ops)**
by Santiago Fernández de Valderrama (MIT). Its prompt and mode files are embedded verbatim from that
project via Vite `?raw` imports and remain under that project's license — see
[THIRD_PARTY_LICENSE](THIRD_PARTY_LICENSE). The bundled providers are TypeScript ports of the upstream
logic.

**Disclaimer.** This software is provided "as is", without warranty of any kind. LLM output can be
wrong or incomplete, and triage scores are suggestions, not advice. The decision to apply — and
everything that follows — remains yours. You are responsible for complying with the terms of service of
any website you use it on, including the job boards and the LLM provider.
