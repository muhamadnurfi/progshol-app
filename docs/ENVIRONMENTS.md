# Panduan Environment Development & Production — Progshol

Progshol memisahkan **Development** (pengujian/demo) dan **Production** (operasional organisasi) menjadi dua project Google Apps Script dan dua Google Spreadsheet terpisah dengan satu basis kode di `src/`.

## 1. Arsitektur Isolasi

| Komponen | Development (`dev`) | Production (`prod`) |
|---|---|---|
| File binding clasp lokal (gitignored) | `.clasp.dev.json` | `.clasp.prod.json` |
| Script Property `PROGSHOL_ENV` | `development` | `production` |
| Nama Spreadsheet default | `Progshol_Database_DEV` | `Progshol_Database` |
| Nama Folder Drive default | `Progshol_Storage_DEV` | `Progshol_Storage` |
| Stempel sheet tersembunyi `_env` | `environment = development` | `environment = production` |
| Penanda UI | Banner & badge **DEVELOPMENT** + judul `[DEV]` | Tampilan normal (tanpa banner) |
| `seedProgsholDemoData()` | Diizinkan | **Ditolak (`FORBIDDEN`)** |
| `resetProgsholDevData()` / `reseedProgsholDevData()` | Diizinkan (wajib `{ confirm: 'RESET-DEV' }`) | **Ditolak (`FORBIDDEN`)** |

### Mekanisme Pengaman Berlapis (Fail-Closed)
1. **Isolasi clasp:** `scripts/clasp-env.js` menolak menjalankan perintah jika `scriptId` di `.clasp.dev.json` sama dengan `.clasp.prod.json`, dan selalu mengembalikan `.clasp.json` ke target DEV setelah perintah selesai.
2. **Isolasi server:** `Environment.requireConfigured()` menolak seluruh request API jika `PROGSHOL_ENV` belum diinisialisasi di Script Properties project tersebut.
3. **Verifikasi silang Spreadsheet:** `Database.getSpreadsheet()` selalu memeriksa sheet tersembunyi `_env` pada Spreadsheet. Jika project DEV diarahkan ke Spreadsheet PROD (atau sebaliknya), akses langsung ditolak (`ENV_MISMATCH`).
4. **Setup Production aman:** `setupProgsholDatabase()` di Production menolak membuat Spreadsheet baru jika `PROGSHOL_SPREADSHEET_ID` kosong kecuali dipanggil eksplisit dengan `{ allowCreate: true }`. Saat dijalankan ulang pada database yang sudah ada, hanya menambah sheet/kolom baru (additive-only) tanpa pernah menghapus atau menimpa data.

---

## 2. Aktivasi Awal (Sekali Saja)

### A. Mengaktifkan Development (Project Saat Ini)
Binding `.clasp.dev.json` sudah mengarah ke project testing saat ini.

1. Push kode terbaru ke DEV:
   ```powershell
   npm run dev:push
   ```
2. Buka Apps Script Editor DEV (`npm run dev:open`), lalu pilih & jalankan fungsi berikut dari dropdown **Run**:
   - `initProgsholDevEnvironment` *(menetapkan `PROGSHOL_ENV = development`)*
   - `setupProgsholDatabase` *(menstempel Spreadsheet DEV yang sudah ada dengan `_env=development`; data demo tidak dihapus)*
3. Perbarui deployment Web App DEV: **Deploy → Manage deployments → Edit → New version → Deploy**.

### B. Membuat & Mengaktifkan Production (Bersih untuk Organisasi)
1. Buat project Apps Script baru khusus Production:
   ```powershell
   npm run prod:create
   ```
   Perintah ini otomatis membuat project berjudul **Progshol**, menyimpan `scriptId` ke `.clasp.prod.json`, dan mengembalikan `.clasp.json` default ke DEV.
2. Cek isolasi binding:
   ```powershell
   npm run env:status
   ```
3. Push kode ke Production (ketik `PRODUCTION` saat diminta konfirmasi):
   ```powershell
   npm run prod:push
   ```
4. Buka Apps Script Editor PROD (`npm run prod:open`), lalu pilih & jalankan fungsi berikut dari dropdown **Run**:
   - `initProgsholProdEnvironment` *(menetapkan `PROGSHOL_ENV = production`)*
   - `setupProgsholProdInitialDatabase` *(membuat Spreadsheet `Progshol_Database` & folder `Progshol_Storage` Production pertama kali)*
   - `seedProgsholData` *(mengisi data master wajib & akun Admin pribadi Anda — tanpa data demo)*
   - Catat password sementara Admin dari **Execution log** (login pertama akan meminta ganti password).
5. Buat deployment Web App Production: **Deploy → New deployment → Web app** (`Execute as: Me`, `Who has access: Anyone`).

---

## 3. Alur Kerja Harian & Rilis DEV → PROD

### Pengembangan di DEV
- Push perubahan cepat: `npm run dev:push` (atau `npm run dev:watch`)
- Bersihkan data pengujian DEV (tetap mempertahankan master & user): jalankan `resetProgsholDevData({ confirm: 'RESET-DEV' })` di Editor DEV.
- Reset & isi ulang data demo segar: jalankan `reseedProgsholDevData({ confirm: 'RESET-DEV' })` di Editor DEV.

### Promosi / Rilis ke PROD
Data transaksional & dummy DEV **tidak pernah** disinkronkan ke Production. Hanya **kode** (dan migrasi skema/master bila ada) yang dipromosikan:

1. Pastikan seluruh fitur sudah lolos uji di Web App DEV.
2. Jalankan:
   ```powershell
   npm run prod:push
   ```
   Script otomatis menjalankan `npm run preflight` dan `npm test`, lalu meminta Anda mengetik `PRODUCTION`.
3. *(Hanya jika rilis menambah sheet/kolom/permission baru)* Buka `npm run prod:open` dan jalankan `setupProgsholDatabase()` (additive-only) serta `seedProgsholData()` (idempoten).
4. Publikasikan versi baru: **Deploy → Manage deployments → Edit → Version: New version → Deploy**.
5. **Rollback:** Jika perlu kembali ke versi sebelumnya, buka **Manage deployments → Edit** lalu pilih nomor **Version** sebelumnya (data Spreadsheet tetap utuh).

---

## 4. Ringkasan Perintah NPM

| Perintah | Fungsi |
|---|---|
| `npm run env:status` | Menampilkan status binding DEV, PROD, dan validasi isolasi `scriptId` |
| `npm run dev:push` | Push `src/` ke project Apps Script **Development** |
| `npm run dev:open` | Membuka Apps Script Editor **Development** |
| `npm run prod:create` | Membuat project Apps Script baru untuk **Production** (`.clasp.prod.json`) |
| `npm run prod:push` | Preflight + test + konfirmasi `PRODUCTION` → push `src/` ke **Production** |
| `npm run prod:open` | Membuka Apps Script Editor **Production** |
| `npm run preflight` | Pemeriksaan keamanan, `.gitignore`, manifest, dan isolasi DEV/PROD |
| `npm test` | Menjalankan seluruh pengujian otomatis |
