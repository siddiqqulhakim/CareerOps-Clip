# Contributing to CareerOps-Clip

Thanks for taking a look. This document covers how to run the project, how the code is laid out, and
the decisions that are easy to get wrong.

Before your first edit, also read `AGENTS.md` (the rules inherited from the career-ops project this is
based on) and `MEMORY.md` (a running log of context, decisions and known debt). Those two files are the
authoritative record; this document is the short version.

## Prerequisites

Node.js `^22.12`, `^24`, or `>=26` — the intersection of what Vite, WXT and Vitest support — plus npm.

```bash
npm install      # also runs `wxt prepare` via postinstall
npm run dev      # dev mode with hot reload
```

To test a build in Chrome: `npm run build`, then `chrome://extensions` → Developer mode → **Load
unpacked** → `.output/chrome-mv3`. After every rebuild, press **Reload** on the extension card —
Chrome keeps running the previous build otherwise.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | WXT dev mode, hot reload |
| `npm run build` | Production build into `.output/chrome-mv3` |
| `npm run compile` | `tsc --noEmit` — type check, must be clean |
| `npm test` | `vitest run` — the full suite |
| `npm run test:watch` | Vitest in watch mode |

There is no linter or formatter configured, so a clean `tsc --noEmit` plus a green `vitest run` is the
bar.

## Layout

```
entrypoints/
  background.ts        Service worker: routes the toolbar click (JobStreet → side panel, else app tab)
  jobstreet.content.ts Content script on *.jobstreet.com, responds to CAREEROPS_SCRAPE_JOBSTREET
  app/                 The main app page (app.html): CV, Settings, Scan & Triage tabs
  sidepanel/           The JobStreet side panel (sidepanel.html)
src/core/              LLM client, storage, preferences, brief, triage, CV ingest/parse, permissions
src/db/db.ts           The only module that reads or writes IndexedDB
src/scrapers/          Job sources, shared http/filters helpers, ATS detection, runScan
tests/                 Vitest suites plus real recorded fixtures per provider
upstream/              Verbatim copy of career-ops prompt/mode files (do not edit)
```

## Architecture notes

### Only one module touches the database

`src/db/db.ts` owns IndexedDB. In particular, **`matchesFilter` is the single source of truth for what
each filter means**, and `listJobsPage`, `jobCounts` and `triageQueue` all route through it. Do not
re-implement filtering in a component: if the counts and the rendered list ever disagree, that is the
bug you introduced.

Two schema details are load-bearing:

- **`passesPreferences` is `0 | 1`, never a boolean.** IndexedDB rejects booleans as index keys
  (`DataError: Data provided to an operation does not meet requirements`).
- **`sortAt = postedAt ?? scrapedAt`.** `postedAt` is optional, and a row whose indexed field is
  `undefined` is absent from that index — so paging on `postedAt` directly would silently drop postings.

When you change the schema, add a new `version(N).stores(...)` block with an `.upgrade()` that fills the
new fields, and leave shipped version blocks untouched. Note that Dexie applies `.filter()` **before**
`.offset()/.limit()/.count()`, so paging a filtered collection is correct — but a stored flag is still
worth it because it makes `count()` cheap.

### Preference filtering happens once, at write time

`runScan` stores every fetched posting. The preference decision is computed once per posting and stored
as `passesPreferences` + `prefsHash` instead of being thrown away at scan time. When preferences change,
`ensurePreferencesFresh(predicate, hash)` re-runs the sweep for rows whose hash is stale. If you add a
write path for jobs, pass `{ predicate, prefsHash }` so the flag stays meaningful.

### Triage is gated by preferences on purpose

`untriaged` includes `passesPreferences === 1`, so "Triage semua" never queues postings the user's
preferences already rejected — each triage is a paid LLM call. Single-posting triage stays available
from the unfiltered view. Keep that asymmetry if you touch the triage queue.

### Manifest pieces are generated, not hand-written

WXT derives the manifest from the entrypoint tree. `entrypoints/sidepanel/index.html` is what produces
`side_panel.default_path` and the `sidePanel` permission, and `sidepanel.html` deliberately is **not**
the action popup: with a `default_popup` set, `chrome.action.onClicked` never fires and the per-tab side
panel cannot be offered. `chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false })` is
required in `background.ts` for the same reason.

`chrome.sidePanel.open()` must be called with **no `await` before it** — it needs the user gesture, so
adding an `await` earlier in the handler silently breaks it.

### Scrapers

Implement `ScraperSource` and register it in `ALL_SOURCES` (`src/scrapers/index.ts`). A source that
throws does not abort the scan: `runScan` records the error under `perSource[key].error` and continues,
so prefer throwing a clear message over returning partial garbage. Booking a host also means adding it
to `host_permissions` in `wxt.config.ts`.

Verify a provider against a real recorded response, and save it under `tests/fixtures/` — the existing
suites lean on fixtures rather than live network calls.

### Prompts come from upstream

Triage and CV prompts embed `upstream/modes/*.md` through Vite `?raw` imports. Never edit files under
`upstream/` to customise behaviour, and never put user-specific content into shared mode files — user
data belongs in the user-layer files described in `AGENTS.md`.

### Never fabricate candidate facts

Anything user-facing that makes a claim about the candidate (CV, cover letters, application answers)
must be traceable to a user-authored source. Do not hardcode metrics. `AGENTS.md` has the full rule;
the short version is that keywords may be rephrased but never invented.

## Testing conventions

- **DB tests** must `import 'fake-indexeddb/auto'` as the first line and call `clearAll()` in
  `beforeEach`.
- **Mocking `fetch`**: use `mockImplementation(async () => new Response(...))`, not `mockResolvedValue`,
  because a `Response` body can only be read once and the HTTP helpers retry.
- The Vitest environment is `node`. Keep logic that has no DOM dependency in `src/` so it stays testable
  without a browser — that is why `isJobStreetUrl` lives in `src/core/jobstreet-url.ts` rather than in
  the entrypoint.
- There are no component tests. UI changes are verified by building and loading the extension.

## User-facing text is Indonesian

All UI copy, error messages and triage reason text are written in Bahasa Indonesia, regardless of the
language of the job description. The CV content itself follows the language of the source CV.

## What not to touch

- `upstream/` and `THIRD_PARTY_LICENSE` — verbatim third-party material.
- `PROJECT_CONTEXT.md` — the original design brief.
- Personal data paths listed in `.gitignore` (`cv.md`, `documents/`, `reports/`, `output/`, `jds/`,
  `batch/tracker-additions/`). Never commit a real CV, API key, or scrape result. `data/ats-companies/`
  is the deliberate exception — it is public URL data and is meant to be committed.

## Before opening a pull request

1. `npx tsc --noEmit` is clean.
2. `npx vitest run` is green (add or update tests for behaviour changes, not just for new files).
3. `npm run build` succeeds.
4. The change is scoped. One focused PR is much easier to review than a mixed one; if you also touched
   `src/db/db.ts`, say so explicitly in the description, since schema changes affect existing installs.
5. If you changed a filter or the triage queue, make sure the dropdown counts still match the rendered
   list — that agreement is the invariant the whole tab rests on.
