# PROJECT CONTEXT: Career-Ops Chrome Extension (Indonesia + LinkedIn)

## 1. Latar Belakang & Tujuan
Membangun **Chrome Extension (Manifest V3)** sebagai **project baru yang terpisah (standalone repo)** — bukan di dalam repo `career-ops` — untuk mengadaptasi modul-modul inti dari [career-ops-hq/career-ops](https://github.com/career-ops-hq/career-ops) (MIT License, ~90.5k stars, 16.4k forks) serta menambahkan kemampuan **scrape on web** untuk portal kerja Indonesia dan LinkedIn.

**Alasan menjadi Chrome Extension:**
`career-ops` berbasis Node.js/AI CLI belum mendukung scraping portal kerja Indonesia maupun LinkedIn. Dengan ekstensi browser, user cukup **login secara manual** terlebih dahulu di portal kerja terkait, sehingga tidak perlu mengelola *headless browser* (Playwright/Puppeteer), cookie yang kedaluwarsa, atau captcha.

---

## 2. Fitur Utama yang Diinginkan
1. **Penerjemah CV (PDF → Markdown)**
    - Ekstrak teks PDF di browser menggunakan `pdf.js`.
    - Konversi ke format terstruktur (**Master CV `cv.md`**) melalui LLM prompt.
    - `cv.md` menjadi sumber tunggal yang selalu dibaca untuk scoring dan tailoring.
2. **Scoring Lowongan (1–5) terhadap CV**
    - Bandingkan teks JD dari tab aktif atau hasil scrape dengan `cv.md`.
    - Output wajib **JSON terstruktur** (`score`, `summary`, `matched_skills`, `missing_skills`, `red_flags`) untuk ditampilkan di Side Panel / badge overlay.
    - Terapkan **caching** berdasarkan `job_url` / `job_id` agar hemat token.
3. **Tailoring CV (ATS-friendly) & Cover Letter**
    - Adaptasi aturan *anti-hallucination* dari `career-ops` (hanya menyusun ulang & menonjolkan keyword relevan dari `cv.md`, tidak mengarang pengalaman).
    - Gunakan kalibrasi gaya bahasa (seperti `writing-samples/` di `career-ops`) agar tulisan natural.
    - Output: HTML-to-PDF (`window.print()` dengan CSS `@media print` satu kolom ramah ATS) atau via *renderer* `career-ops`/RenderCV jika memakai companion server.
4. **Integrasi `career-ops Map` & Scanner**
    - Tetap memakai modul scanner dan `career-ops Map` (peta/direktori lowongan dari puluhan ribu perusahaan + deteksi repost).
    - Satukan data dari `career-ops Map` dan hasil scrape portal Indonesia ke dalam satu format tracker/dashboard lokal sesuai `DATA_CONTRACT.md`.
5. **Scrape on Web (Human-in-the-Loop)**
    - Target portal: **JobStreet, Glints, Kalibrr, Indeed, Karir.com, Michael Page Indonesia, LinkedIn**, dll.
    - Syarat: User login terlebih dahulu ke portal tersebut sebelum melakukan scraping.

---

## 3. Keputusan Arsitektur
Karena Chrome Extension (Manifest V3) tidak bisa langsung menjalankan Node.js/CLI `career-ops`, ada dua opsi arsitektur:
- **Opsi A — Hybrid (Extension + Local Companion Server):** Ekstensi sebagai UI (Side Panel) & scraper tab aktif; pemrosesan berat dikirim ke server lokal (`http://localhost:xxxx`) yang menjalankan modul asli `career-ops`. Paling hemat tenaga karena tidak menulis ulang logika inti.
- **Opsi B — Standalone Extension (Pure Browser + BYOK):** User cukup install ekstensi dan memasukkan API Key LLM sendiri (Gemini/OpenAI/Anthropic) atau endpoint lokal (Ollama). Semua prompt/template di-port ke TypeScript. Paling praktis untuk user non-teknis.

**Keputusan Repository:** Project dibuat **terpisah** (bukan di dalam folder `career-ops`) untuk menghindari merge conflict saat upstream update, beda *build pipeline* (Vite/WXT/Plasmo vs Node 22.19+/Playwright), dan menjaga repo tetap ringan.

---

## 4. Mapping Modul dari `career-ops` → Folder `upstream/`
Salin hanya bagian yang relevan ke dalam folder `upstream/` (jangan dicampur ke `src/`):

**Wajib/Direkomendasikan Dicopy:**
- `modes/` — Definisi alur kerja/mode evaluasi, aturan bahasa, dan instruksi prompt inti.
- `AGENTS.md` — Aturan kanonikal agen AI (dipakai untuk konsistensi & anti-halusinasi).
- `writing-samples/` — Kalibrasi gaya bahasa untuk cover letter & ringkasan CV.
- `evals/` & `utils/` — Pola ekstraksi laporan (*Machine Summary*) dan konteks evaluasi API.
- `templates/` & `fonts/` — Template dasar CV/cover letter dan font OFL (*opsional:* `templates-registry/`).
- `employers/`, `providers/`, `config/`, `data-static/` — Daftar career board, parser ATS, aturan cooldown, dan deteksi repost/aggregator.
- `lib/` — Helper library (klasifikasi error, retry batch Gemini API).
- `DATA_CONTRACT.md` — Referensi skema data standar agar hasil scrape seragam dengan `career-ops Map`.
- `LICENSE` — MIT License dari `career-ops-hq/career-ops` (simpan sebagai `THIRD_PARTY_LICENSE`).

**TIDAK Perlu Dicopy:**
- Folder CLI spesifik: `.agents/`, `.antigravitycli/`, `.claude/`, `.claude-plugin/`, `.codex-plugin/`, `.cursor-plugin/`, `.grok/`, `.kimi/`, `.omp/`, `.opencode/`, `.qwen/`, `gemini-extension/`, `hooks/`, `*-directory/`.
- Dokumentasi multi-bahasa (`README.*.md`), `tests/`, `test-fixtures/`, `.github/`, `Dockerfile`.

---

## 5. Desain Modul *Scrape on Web*
Gunakan **Adapter / Provider Pattern** dengan skema standar:
```ts
interface ScrapedJob {
  source: "linkedin" | "jobstreet" | "glints" | "kalibrr" | "indeed" | "karir" | "michaelpage";
  jobId: string;
  url: string;
  title: string;
  company: string;
  location: string;
  salary?: string;
  description: string;
  postedAt?: string;
  scrapedAt: string;
}
```
### Strategi Scraping

- Prioritaskan **JSON-LD** (`<script type="application/ld+json">`) / *embedded state* sebelum bergantung pada CSS selector yang mudah berubah.
- Sediakan fallback CSS selector + **Manual Clip** (user sorot teks JD → klik kanan → `"Score with Extension"`).
- Wajib **Human-in-the-Loop** (khususnya LinkedIn): Hindari auto-paging, auto-scroll agresif, atau menembak API internal dari background script agar akun user aman dari rate-limit/checkpoint. Gunakan **Active Tab Scrape** dari daftar/halaman yang sudah dibuka user.

## 6. Tech Stack & Struktur Folder Target

- **Extension Framework:** WXT atau Plasmo (Vite + TypeScript + React, Manifest V3, Side Panel API, Content Scripts per domain).
- **PDF Parsing:** `pdf.js`.
- **Storage:** `chrome.storage.local` (config, `cv.md`, API key) + IndexedDB (`Dexie.js`) (hasil scrape, deduplikasi `source + jobId`, cache skor).

```text
my-career-ops-extension/
├── upstream/                 # Salinan terpilih dari career-ops
│   ├── modes/
│   ├── templates/
│   ├── fonts/
│   ├── writing-samples/
│   ├── employers/
│   ├── providers/
│   └── DATA_CONTRACT.md
├── src/
│   ├── entrypoints/          # Side panel UI, background service worker, options page
│   ├── scrapers/             # Adapter: linkedin, jobstreet, glints, kalibrr, indeed, karir, michaelpage
│   ├── core/
│   │   ├── cv-parser.ts      # PDF -> Markdown
│   │   ├── scorer.ts         # Scoring 1-5 + caching by jobId
│   │   ├── tailor.ts         # ATS CV & Cover Letter generator
│   │   └── map-client.ts     # Integrasi career-ops Map & scanner
│   ├── db/                   # IndexedDB (Dexie.js)
│   └── components/           # Komponen React untuk Side Panel
├── THIRD_PARTY_LICENSE       # MIT LICENSE dari career-ops
└── package.json
```

## 7. Roadmap MVP

- **Fase 1 (Core UI + Single Job):** Setup project, Side Panel UI, upload & konversi PDF → `cv.md`, Scoring 1–5 dari 1 tab aktif (mulai dari adapter LinkedIn dan JobStreet).
- **Fase 2 (Batch & Tracking):** Simpan hasil scrape ke IndexedDB + deduplikasi (`source + jobId`), tambah adapter Glints, Kalibrr, Indeed, Karir.com, Michael Page Indonesia.
- **Fase 3 (Tailoring & Map):** Integrasi generator CV/Cover Letter ATS-friendly dan penyatuan sumber data dengan scanner & career-ops Map.