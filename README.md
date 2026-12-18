# Progshol

Sistem Manajemen Program Amal Solih Tahunan berbasis web dibangun menggunakan **Google Apps Script**, **Google Sheets**, **Google Drive**, dan **HTML/CSS/JavaScript (Chart.js)**.

Dokumen spesifikasi lengkap tersedia di [`docs/PRD.md`](docs/PRD.md) (Versi 1.2 — Final).

---

## Keputusan Arsitektur Utama

- **Model Deployment Web App**: `Execute as: Me (USER_DEPLOYING)` dan `Who has access: Anyone (ANYONE_ANONYMOUS)` agar seluruh pengguna dengan akun Gmail biasa dapat mengakses aplikasi tanpa memerlukan Google Workspace domain berbayar.
- **Autentikasi**: Login berbasis **email & password** dengan password hash + salt serta **session token** yang divalidasi di backend pada setiap request (`Auth.gs` & `Authorization.gs`).
- **Database**: Google Sheets dengan 19 sheet terpisah (satu sheet per entitas), relasi menggunakan ID unik, operasi batch, dan proteksi tulis menggunakan `LockService`.
- **File Storage**: Google Drive dengan folder terstruktur dan metadata tercatat di sheet `program_attachments`.
- **Namespace Modular**: Semua file `.gs` menggunakan pola modul `var NamaModul = (function () { ... })();` untuk menghindari tabrakan global namespace di Google Apps Script.

---

## Struktur Project

```text
.
├── docs/
│   └── PRD.md                      # Product Requirement Document v1.2
├── src/                            # rootDir untuk clasp (dikirim ke Google Apps Script)
│   ├── appsscript.json             # Manifest Apps Script (V8, Asia/Jakarta, OAuth scopes)
│   ├── Backend/                    # Entry point, config, auth, RBAC, DB layer, response, utils
│   ├── Database/                   # Schema 19 entitas, auto-setup Sheets/Drive, dan seed data
│   ├── Modules/                    # Layanan bisnis modular (Dashboard, Programs, Approvals, dst.)
│   └── Frontend/                   # Template HTML, CSS, JS, komponen, dan halaman
├── .clasp.json.example             # Template konfigurasi clasp (salin ke .clasp.json)
├── .claspignore                    # Filter file yang dikirim oleh clasp
├── .gitignore
├── package.json
└── README.md
```

---

## Panduan Setup Lokal & `clasp`

### 1. Instalasi Dependensi

```powershell
npm install
```

### 2. Aktifkan Google Apps Script API

Buka https://script.google.com/home/usersettings dan aktifkan **Google Apps Script API**.

### 3. Login & Hubungkan Project Apps Script

Untuk membuat project Apps Script baru:

```powershell
npm run clasp:login
npm run clasp:create
```

Atau jika sudah memiliki Script ID, salin `.clasp.json.example` menjadi `.clasp.json` lalu isi `scriptId`.

### 4. Preflight, Push & Deploy

```powershell
npm run preflight
npm run clasp:status
npm run clasp:push
npm run clasp:open
```

Panduan deployment lengkap (akun Gmail pribadi, auto-setup Google Sheets & Drive, Web App deployment, serta UAT) tersedia di [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

---

## Tahapan Pengembangan (Roadmap)

| Tahap | Fokus | Status |
|---|---|---|
| Stage 1 | Setup project, Antigravity, clasp, dan Git | Selesai |
| Stage 2 | Desain database Google Sheets (19 entitas + Setup & Seed) | Selesai |
| Stage 3 | Backend core dan utilitas (`Database.gs`, `LockService`, `CacheService`) | Selesai |
| Stage 4 | Authentication dan authorization (Login email/password, RBAC, BR-06) | Selesai |
| Stage 5 | Frontend layout dan dashboard per role | Selesai (Preview UI) |
| Stage 6 | Program management | Selesai |
| Stage 7 | Approval workflow (Keimaman) | Selesai |
| Stage 8 | Budget management dan budget revision | Selesai |
| Stage 9 | Finance pemeriksaan dan realisasi pengeluaran | Selesai |
| Stage 10 | Monitoring program | Selesai |
| Stage 11 | Evaluation | Selesai |
| Stage 12 | Reports dan analytics (Ekspor Excel & PDF) | Selesai |
| Stage 13 | Audit log | Selesai (terintegrasi di semua modul) |
| Stage 14 | Pengujian integrasi Frontend↔Backend dan keamanan | Selesai |
| Stage 15 | Deployment dan evaluasi penggunaan (`clasp` & GitHub) | Selesai (Siap Deploy) |
