# Panduan Deployment & Operasional Progshol (Stage 15)

Panduan ini menjelaskan langkah lengkap untuk men-deploy **Progshol v1.0.0** ke **akun Gmail pribadi Anda** menggunakan `clasp`, menginisialisasi database Google Sheets (`Progshol_Database`) dan penyimpanan Google Drive (`Progshol_Storage`), serta mengelola sinkronisasi dengan GitHub.

---

## Bagian A — Persiapan Akun Gmail Pribadi & `clasp`

> **Penting:** Gunakan **akun Gmail pribadi Anda** (bukan akun Google lain/Antigravity) agar Spreadsheet database, Google Drive folder, dan Web App sepenuhnya berada di bawah kepemilikan akun pribadi Anda.

### 1. Aktifkan Google Apps Script API
1. Login ke browser menggunakan **akun Gmail pribadi Anda**.
2. Buka https://script.google.com/home/usersettings.
3. Aktifkan toggle **Google Apps Script API → ON**.

### 2. Pastikan Dependensi Terpasang
```powershell
npm install
npm run preflight
npm test
```

### 3. Login `clasp` dengan Akun Gmail Pribadi
```powershell
npm run clasp:login
```
- Browser akan membuka halaman OAuth Google.
- **Pilih akun Gmail pribadi Anda**, lalu klik **Allow / Izinkan**.
- Kredensial disimpan lokal di `~/.clasprc.json` (tidak pernah masuk ke Git).

### 4. Buat Project Apps Script & Push Kode
```powershell
npm run clasp:create
```
Perintah di atas otomatis membuat project baru bernama **Progshol** di akun Gmail pribadi Anda dan membuat file lokal `.clasp.json` (otomatis diabaikan oleh `.gitignore`).

Verifikasi daftar file yang akan dikirim (harus 37 file di dalam `src/`), lalu push:
```powershell
npm run clasp:status
npm run clasp:push
```

---

## Bagian B — Inisialisasi Database Google Sheets & Google Drive

Buka Apps Script Editor di browser:
```powershell
npm run clasp:open
```

### 1. Jalankan `setupProgsholDatabase`
1. Di Apps Script Editor, buka file `Database/Setup.gs`.
2. Pada dropdown fungsi di toolbar atas, pilih **`setupProgsholDatabase`** lalu klik **Run**.
3. Saat diminta **Authorization required**, klik **Review Permissions → pilih akun Gmail pribadi Anda → Advanced → Go to Progshol (unsafe) → Allow**.
4. Cek **Execution Log**:
   - Spreadsheet **`Progshol_Database`** dengan **19 sheet** (header `#123B36`/`#E4EEEA`, freeze baris 1) otomatis dibuat.
   - Folder Google Drive **`Progshol_Storage`** dengan 5 subfolder (`Programs`, `Transactions`, `Progress`, `Evaluations`, `Exports`) otomatis dibuat.
   - ID Spreadsheet, ID Drive Folder, dan `PROGSHOL_AUTH_PEPPER` otomatis tersimpan di **Project Settings → Script Properties**.

### 2. Jalankan `seedProgsholData` (Data Master Wajib)
1. Buka file `Database/Seed.gs`.
2. Pilih fungsi **`seedProgsholData`** lalu klik **Run**.
3. Sistem secara idempoten mengisi:
   - 4 Roles (`Admin`, `Keimaman`, `Keuangan`, `User Divisi`)
   - 22 Permissions & matriks `role_permissions`
   - 5 Divisi utama (`Keimaman`, `Keuangan`, `Penerobos`, `Pengurus Muda-mudi`, `PPG`)
   - Tahun Kerja aktif (`2026`)
   - 1 Akun **Admin awal** yang otomatis memakai **email Gmail pribadi Anda** (`Session.getEffectiveUser().getEmail()`).
4. **Salin password sementara Admin** yang tercetak satu kali di **Execution Log** (`Progshol-xxxxxxxx`).

### 3. *(Opsional untuk UAT / Uji Coba)* Jalankan `seedProgsholDemoData`
Jika ingin mengisi 6 akun contoh tiap role (termasuk 2 akun Keimaman untuk uji BR-06) serta 4 Program Amal Solih contoh:
- Pilih fungsi **`seedProgsholDemoData`** lalu klik **Run**.
- Password default 6 akun contoh: `ProgsholDemo2026!`.

---

## Bagian C — Deploy sebagai Web App

1. Di Apps Script Editor, klik **Deploy → New deployment**.
2. Klik ikon gerigi (**Select type**) → pilih **Web app**.
3. Isi konfigurasi:
   - **Description**: `Progshol v1.0.0 — Production`
   - **Execute as**: **Me** (akun Gmail pribadi Anda)
   - **Who has access**: **Anyone**
4. Klik **Deploy**, lalu salin **Web app URL** (`https://script.google.com/macros/s/.../exec`).

### Verifikasi Login Pertama
1. Buka **Web app URL** di browser (sebaiknya uji juga di jendela Incognito untuk memastikan pengguna dengan akun Gmail apa pun bisa mengaksesnya).
2. Pastikan badge kanan atas bertuliskan **Terhubung Google Sheets** dan blok akun demo tidak tampil.
3. Login dengan **email Gmail pribadi Anda** dan **password sementara** dari Execution Log.
4. Modal **Wajib Ganti Password Awal** akan muncul otomatis → buat password permanen minimal 8 karakter.
5. Buka menu **Pengaturan** untuk memastikan status:
   - `Terhubung (19/19 sheet aktif)`
   - `Terhubung (Progshol_Storage)`

---

## Bagian D — Sinkronisasi & Update Berkala (GitHub + `clasp`)

Repositori GitHub terhubung ke `https://github.com/muhamadnurfi/progshol-app.git`.

Alur setiap kali ada perubahan kode di masa depan:
```powershell
npm run preflight
npm test
git add -A
git commit -m "feat: deskripsi perubahan"
git push origin main
npm run clasp:push
```
Lalu di Apps Script Editor: **Deploy → Manage deployments → ikon pensil (Edit) → Version: New version → Deploy** agar URL Web App tetap sama namun menjalankan versi kode terbaru.

---

## Bagian E — Checklist Evaluasi Penggunaan (18 Acceptance Criteria PRD Bagian 12)

- [ ] 1. Pengguna dapat login sesuai email & password masing-masing.
- [ ] 2. Navigasi & fitur hanya tampil dan dapat diakses sesuai role & divisi.
- [ ] 3. User Divisi dapat membuat, mengubah draft, dan mengajukan Program Amal Solih.
- [ ] 4. Tim Keimaman dapat menyetujui, meminta revisi, dan menolak pengajuan program.
- [ ] 5. Anggota Keimaman diblokir menyetujui pengajuannya sendiri (**BR-06**).
- [ ] 6. Keuangan dapat memeriksa dan memberi catatan anggaran setelah disetujui Keimaman (**BR-07, BR-08**).
- [ ] 7. Total komponen & total anggaran dihitung otomatis oleh sistem (**BR-09, BR-10**).
- [ ] 8. Revisi anggaran wajib melalui persetujuan Keimaman & menyimpan riwayat versi (**BR-11, BR-12, BR-13**).
- [ ] 9. Keuangan dapat mencatat realisasi pengeluaran dan sisa anggaran dihitung otomatis (**BR-14**).
- [ ] 10. Divisi dapat memperbarui progres program & mencatat kendala/dokumentasi (**BR-15**).
- [ ] 11. Divisi dapat mengisi evaluasi setelah program berstatus `Selesai` (**BR-16**).
- [ ] 12. Keimaman dapat memantau seluruh program & meninjau seluruh evaluasi (**BR-17**).
- [ ] 13. Sistem menghasilkan laporan program, anggaran, evaluasi & ekspor CSV/PDF.
- [ ] 14. Seluruh aktivitas penting tersimpan di `audit_logs` secara append-only (**BR-18**).
- [ ] 15. Data tahun kerja sebelumnya tetap dapat dilihat sebagai arsip.
- [ ] 16. Aplikasi berjalan lancar sebagai Google Apps Script Web App.
- [ ] 17. Struktur kode modular terjaga rapi di `src/`.
- [ ] 18. Perubahan kode tersinkronisasi melalui `clasp` dan GitHub.
