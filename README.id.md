# CareerOps-Clip

**English: [README.md](README.md)**

Ekstensi Chrome (Manifest V3) yang menjalankan alur pencarian kerja berbantuan AI **sepenuhnya di
dalam browser Anda**: ubah CV menjadi Markdown, tentukan kriteria lowongan yang Anda cari, pindai job
board, lalu nilai tiap lowongan terhadap CV Anda — memakai API key LLM Anda sendiri, tanpa server
perantara.

Prioritas pasar Indonesia (Kalibrr, Tech in Asia, JobStreet), ditambah job board remote global dan
board ATS milik perusahaan.

> **Status: alpha (v0.1.0).** Satu-satunya cara resmi memakainya hari ini adalah **build dari source**
> — lihat [Instalasi](#instalasi). Belum tersedia di Chrome Web Store.

---

## Fitur

- **Unggah CV** — unggah CV dalam PDF (atau tempel teksnya) dan ubah menjadi Markdown memakai LLM
  Anda. PDF hasil pindaian yang tidak punya lapisan teks dideteksi dan ditolak dengan pesan jelas,
  bukan dikirim ke model.
- **Preferensi kerja** — target role, jenis kerja (remote/hybrid/on-site), negara, jenis kontrak, masa
  notice, target gaji, dan filter judul. Dari data ini dibuat brief yang bisa dibaca manusia dan
  dipakai saat triage.
- **Pindai lowongan** — 19 sumber: 14 job board plus board ATS per perusahaan. Lihat
  [Sumber lowongan](#sumber-lowongan).
- **Filter preferensi** — semua lowongan hasil scan tetap tersimpan; penyaringan memakai flag
  tersimpan, jadi Anda bisa mengubah preferensi nanti tanpa perlu scan ulang.
- **Pagination** — daftar lowongan dibaca per halaman dari database lokal (50 per halaman, pilihan
  25/50/100), sehingga hasil yang sangat banyak tidak perlu dimuat seluruhnya ke memori.
- **Triage** — minta LLM menilai tiap lowongan terhadap CV dan brief Anda, lalu dapatkan verdict
  (`PASS` / `MARGINAL` / `FAIL` / `SKIP`) beserta alasannya.
- **Side Panel JobStreet** — buka halaman pencarian atau detail lowongan JobStreet, klik ikon
  ekstensi, lalu scrape halaman itu dengan satu tombol. Tanpa auto-scroll atau auto-paging agresif: yang
  dibaca hanya halaman yang Anda buka.
- **Side Panel Google Dork** — hasilkan query Google berfokus ATS dari preferensi Anda, buka query di
  tab baru (mode Web `udm=14`, `filter=0`, filter umur), lalu scrape halaman hasil Google dari Side
  Panel. Hanya tautan ATS (Greenhouse, Lever, Ashby, Workable, SmartRecruiters) yang disimpan;
  pagination manual agar tidak memicu CAPTCHA.
- **Picker perusahaan ATS lazy** — cari 21.136 URL board ATS yang dibundel berdasarkan nama/URL dan
  jenis ATS tanpa membundel data ke skrip aplikasi atau merender semua baris sekaligus. Pemilihan massal
  dibatasi atau dikonfirmasi, dan scan ATS memakai concurrency 5 plus tombol Batal.
- **Penyimpanan lokal** — pengaturan dan CV di `chrome.storage.local`, data lowongan di IndexedDB.

---

## Status & roadmap

Bagian ini sengaja ditulis terbuka, karena daftar fitur saja akan melebih-lebihkan yang sudah jalan.

**Sudah tersedia**

| Fitur | Catatan |
|---|---|
| Unggah CV (PDF / tempel) → Markdown | Memakai LLM Anda; PDF pindaian ditolak |
| Preferensi kerja + brief otomatis | Tersimpan lokal |
| 14 job board + 5 board ATS | 8 board aktif secara default |
| Filter preferensi dengan flag tersimpan | Tetap benar walau preferensi diubah |
| Daftar lowongan berpaginasi | 50/halaman (25/50/100) |
| Triage LLM dengan verdict + alasan | `PASS` / `MARGINAL` / `FAIL` / `SKIP` |
| Scrape JobStreet dari Side Panel | Membaca halaman yang Anda buka |
| Generator Google Dork + scrape SERP | Whitelist khusus ATS, pagination manual |
| Picker ATS lazy (21.136 URL) | Filter cari/jenis, pilih massal dibatasi |
| Tandai sudah dilamar / sembunyikan lowongan | Pelacakan sederhana saja |

**Belum tersedia**

| Fitur | Status |
|---|---|
| Laporan skor numerik 1–5 | Belum ada (`src/core/scorer.ts` masih kosong) |
| Scrape LinkedIn | Belum ada; rencananya lewat Side Panel seperti JobStreet |
| Tailoring CV per lowongan | Belum ada |
| Cover letter | Belum ada |
| Pelacakan lamaran | Belum ada, selain penanda pada daftar lowongan |

---

## Sumber lowongan

**14 job board.** Delapan aktif secara default; sisanya opt-in lewat checkbox di Pengaturan →
**"Sumber aktif"**.

| Aktif default | Opt-in |
|---|---|
| Kalibrr, Tech in Asia, RemoteOK, Remotive, Jobicy, Himalayas, WeWorkRemotely, WorkingNomads | NoDesk, Jobspresso, Arbeitnow, 4 Day Week, Startup Jobs, Hacker News "Who is hiring?" |

**5 board ATS per perusahaan** (tambahkan URL perusahaan di Pengaturan → **"Perusahaan ATS"**, atau
pakai picker lazy di sana): Greenhouse, Lever, Ashby, Workable, SmartRecruiters.

**JobStreet** sengaja ditangani berbeda. API publiknya memblokir permintaan dari luar, jadi alih-alih
memindai dari sisi server, ekstensi membaca halaman JobStreet yang **sudah Anda buka** lewat content
script yang Anda picu dari Side Panel.

**Google Dork** adalah sumber manual, halaman demi halaman. Ekstensi membangun query dari target role,
cakupan remote/negara, dan umur posting Anda, membuka `google.com/search` dengan `udm=14`, `filter=0`,
dan `tbs`, lalu Side Panel membaca halaman hasil yang terbuka untuk tautan ATS yang di-whitelist. Tidak
ada auto-pagination atau auto-scroll, dan hasilnya disimpan di database lowongan yang sama.

Repositori ini juga menyertakan `data/ats-companies/` — 21.136 URL board ATS yang dihimpun dari
registry perusahaan publik, siap ditempel ke kolom "Perusahaan ATS". Data ini **sengaja** ikut
di-commit (isinya URL publik yang berguna untuk semua pengguna), berbeda dengan CV dan hasil scan Anda
yang dijaga `.gitignore` agar tidak masuk version control.

---

## Instalasi

Dibutuhkan Node.js `^22.12`, `^24`, atau `>=26` (irisan dari dukungan Vite, WXT, dan Vitest), plus npm.

```bash
git clone https://github.com/siddiqqulhakim/CareerOps-Clip.git
cd CareerOps-Clip
npm install
npm run build
```

`npm run build` menghasilkan ekstensi di `.output/chrome-mv3/`.

Lalu muat di Chrome:

1. Buka `chrome://extensions`
2. Aktifkan **Developer mode** (kanan atas)
3. Klik **Load unpacked**, pilih folder `.output/chrome-mv3`

**Penting:** setiap kali menjalankan `npm run build` lagi, kembali ke `chrome://extensions` dan tekan
**Reload** pada kartu ekstensi. Chrome tetap memakai build lama sampai Anda melakukannya.

---

## Cara pakai

1. **Tambahkan CV.** Buka ekstensi (klik ikon di toolbar akan membuka tab aplikasi), masuk ke tab
   **"Preview CV"**, unggah PDF atau tempel teksnya. Periksa hasil Markdown-nya lalu simpan.
2. **Sambungkan LLM.** Di **"Pengaturan"**, pilih preset provider (OpenAI, Anthropic, Gemini,
   OpenRouter, Ollama, atau endpoint custom yang kompatibel OpenAI), isi API key dan model, lalu pakai
   **"Tes Koneksi"** untuk memastikan sudah tersambung.
3. **Isi preferensi.** Masih di **"Pengaturan"**, lengkapi **"Preferensi Kerja & Lokasi"** — minimal
   target role. Ada tombol **"Bantu isi dari cv.md"** yang mengusulkan nilai dari CV Anda.
4. **Scan.** Buka tab **"Scan & Triage"** dan klik **"Scan Sekarang"**. Progres tampil per sumber, dan
   satu sumber yang gagal tidak menghentikan sumber lain.
5. **Periksa hasilnya.** Daftar default menampilkan **"Lolos preferensi"**. Pindah ke
   **"Semua (sebelum filter)"** untuk melihat semua lowongan tersimpan sebelum difilter. Kedua
   tampilan berpaginasi, dan kotak pencarian menyaring di database, bukan di memori.
6. **Triage.** Klik **"Triage"** pada satu lowongan, atau **"Triage semua"** untuk memproses seluruh
   antrean. Tiap lowongan = satu panggilan LLM, jadi antrean di atas 50 akan meminta konfirmasi dulu.
7. **JobStreet.** Buka halaman pencarian atau detail lowongan JobStreet, klik ikon ekstensi — yang
   terbuka adalah Side Panel, bukan tab — lalu klik **"Scrape JobStreet"**. Hasil sesi itu ditampilkan
   di panel, dan **"Buka Dashboard"** membawa Anda ke daftar lengkapnya.
8. **Google Dork.** Di **"Scan & Triage"** pakai bagian **"Google Dork (Remote Global)"** untuk membuka
   query di tab baru. Di halaman hasil Google, klik ikon ekstensi untuk membuka Side Panel, isi
   **"Jumlah halaman"** (default 3, maks 10), lalu klik **"Scrape Halaman Ini"**. Ekstensi mengklik
   tombol **Berikutnya** Google (`#pnnext`) halaman demi halaman di tab tersebut — menunggu reload /
   navigasi SPA selesai — lalu scrape tiap halaman (berhenti saat CAPTCHA, tidak ada halaman
   berikutnya, atau timeout, dan **"Batal scan"** membatalkan). Tautan ATS yang di-scrape disimpan ke
   database lowongan lokal yang sama dan tampil di dashboard.
9. **Picker ATS.** Di **"Pengaturan"** → **"Perusahaan ATS"**, buka picker lazy untuk mencari 21.136
   URL ATS berdasarkan nama/URL dan jenisnya, lalu pilih hasilnya. Pemilihan massal dibatasi/dikonfirmasi
   karena tiap perusahaan = satu request API saat scan; scan ATS memakai worker pool 5 dan bisa
   dihentikan dengan **"Batal scan"**.

Triage hanya mencakup lowongan yang lolos preferensi Anda, sehingga scan besar tidak berubah menjadi
tagihan LLM yang besar. Satu lowongan di luar preferensi tetap bisa Anda triage manual dari tampilan
tanpa filter.

---

## Privasi

**Teks CV dan teks lowongan Anda dikirim ke provider LLM yang Anda konfigurasi — bukan ke server milik
proyek ini.** Tidak ada backend: ekstensi berbicara langsung dari browser Anda ke provider pilihan
Anda, sehingga data Anda tunduk pada ketentuan dan kebijakan privasi provider tersebut.

- API key Anda disimpan di `chrome.storage.local`, di dalam profil browser Anda. Key itu tidak dikirim
  ke mana pun selain endpoint provider yang Anda isi sendiri.
- Data lowongan, hasil triage, dan CV Anda tersimpan lokal di `chrome.storage.local` dan IndexedDB.
- Ekstensi ini **tidak** mengirim lamaran, dan tidak pernah menekan Submit, Send, atau Apply atas nama
  Anda.
- Kalau Anda mengarahkannya ke gateway pihak ketiga alih-alih provider yang Anda percaya, teks CV dan
  lowongan Anda melewati gateway tersebut.

Perlakukan API key Anda seperti password. Kalau pernah dibagikan dalam bentuk teks biasa, sebaiknya
dirotasi.

---

## Troubleshooting

| Gejala | Penyebab | Solusi |
|---|---|---|
| "Tidak dapat terhubung ke provider LLM" | Host provider belum diizinkan, atau gateway custom menolak preflight CORS dari ekstensi | Buka **"Pengaturan"** lalu pakai **"Simpan"** / **"Tes Koneksi"** supaya ekstensi bisa meminta izin host. Gateway harus menerima permintaan dari origin `chrome-extension://`. |
| Side Panel bilang content script belum aktif | Halaman dimuat sebelum ekstensi di-(re)load | Refresh halaman JobStreet atau Google, lalu klik ikon lagi. |
| Klik ikon malah membuka tab, bukan Side Panel | Tab aktif bukan halaman JobStreet atau hasil Google | Itu memang perilaku yang diinginkan: Side Panel hanya tersedia di `*.jobstreet.com` dan `www.google.com/search*`. |
| Google menampilkan CAPTCHA atau tanpa hasil | Terlalu banyak permintaan otomatis (terlalu banyak halaman), blokir CAPTCHA asli, atau query terlalu sempit | Selesaikan CAPTCHA di tab Google, turunkan **"Jumlah halaman"** (default 3), atau sesuaikan/sempitkan query. |
| Scan ATS lambat atau kena HTTP 429 | Terlalu banyak perusahaan ATS dipilih sekaligus | Kurangi pilihan di picker, jaga scan tetap kecil, atau tekan **"Batal scan"**. |
| Ekstensi masih berperilaku seperti build lama | Chrome belum me-reload ekstensi unpacked | `chrome://extensions` → **Reload** pada kartu ekstensi. |
| Model/gateway tertentu mengembalikan respons kosong | Model reasoning bisa menghabiskan seluruh jatah token untuk blok thinking sehingga tidak ada teks tersisa | Pakai model non-reasoning, atau gateway yang mendukung mematikan thinking. Ekstensi sudah mencoba ulang sekali tanpa thinking. |
| CV PDF ditolak sebagai tidak terbaca | PDF pindaian tanpa lapisan teks | Tempel teks CV-nya daripada mengunggah file. |
| Hasil scan "0 ditemukan" | Filter judul tidak cocok dengan apa pun | Periksa target role di preferensi Anda; kosongkan filter judul untuk memperluas pencarian. |
| Daftar tampak kosong padahal scan menambah lowongan | Filter preferensi sedang menyembunyikannya | Ganti filter ke **"Semua (sebelum filter)"**. |
| Banyak lowongan berlabel "Di luar preferensi" | Preferensi Anda lebih sempit daripada hasil scan | Sesuaikan preferensinya; lowongan yang tersimpan akan dinilai ulang. |

---

## Pengembangan

```bash
npm run dev          # mode dev WXT dengan hot reload
npx tsc --noEmit     # cek tipe
npx vitest run       # jalankan test suite (33 file, 263 test)
npm run build        # build produksi ke .output/chrome-mv3
```

Stack: WXT 0.21, React 19, TypeScript, Tailwind CSS v4, Vite 7, Dexie 4 (IndexedDB), pdf.js,
Vitest 5 (environment Node). Lihat [CONTRIBUTING.md](CONTRIBUTING.md) (Inggris) untuk catatan
arsitektur dan konvensi yang mudah salah.

---

## Lisensi & kredit

MIT — lihat [LICENSE](LICENSE).

Proyek ini adalah implementasi ulang mandiri yang terinspirasi **[career-ops](https://github.com/career-ops-hq/career-ops)**
karya Santiago Fernández de Valderrama (MIT). Berkas prompt dan mode-nya di-embed apa adanya dari
proyek tersebut lewat import `?raw` Vite dan tetap tunduk pada lisensi proyek itu — lihat
[THIRD_PARTY_LICENSE](THIRD_PARTY_LICENSE). Provider yang dibundel adalah port TypeScript dari logika
upstream.

**Disclaimer.** Perangkat lunak ini disediakan "as is", tanpa jaminan apa pun. Keluaran LLM bisa salah
atau tidak lengkap, dan skor triage hanyalah saran, bukan nasihat. Keputusan untuk melamar — dan
segala sesuatu setelahnya — tetap milik Anda. Anda bertanggung jawab mematuhi ketentuan layanan situs
yang Anda pakai, termasuk job board dan provider LLM.
