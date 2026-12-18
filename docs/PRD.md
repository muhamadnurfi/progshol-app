# WORKPLAN
## Product Requirement Document (PRD)

**Versi:** 1.2 — Final  
**Status:** Final  
**Jenis Aplikasi:** Web-Based Annual Work Program Management System  
**Pengguna:** Satu organisasi  
**Bahasa:** Indonesia

---

# 1. Ringkasan Produk

## 1.1 Deskripsi Produk

WorkPlan merupakan aplikasi berbasis web untuk membantu organisasi mengelola seluruh program kerja tahunan secara terpusat.

Aplikasi digunakan untuk mengelola proses pengajuan program kerja setiap divisi, persetujuan oleh tim Keimaman, pemeriksaan anggaran oleh Divisi Keuangan, pelaksanaan, monitoring, hingga evaluasi program.

Setiap divisi dapat mengelola program kerjanya masing-masing, sementara Keimaman dan Keuangan dapat melakukan pengawasan sesuai tanggung jawabnya.

## 1.2 Latar Belakang

Pengelolaan program kerja secara manual berpotensi menimbulkan beberapa permasalahan:

- Informasi program kerja tersebar di berbagai dokumen.
- Sulit memantau status pengajuan dan persetujuan program.
- Pengawasan anggaran belum terpusat.
- Perkembangan pelaksanaan program sulit dipantau.
- Dokumentasi hasil dan evaluasi program tidak tersimpan secara terstruktur.
- Riwayat perubahan program dan anggaran sulit ditelusuri.

WorkPlan dibuat untuk menyelesaikan permasalahan tersebut melalui satu sistem pengelolaan program kerja yang terintegrasi.

## 1.3 Tujuan Produk

1. Memusatkan seluruh data program kerja organisasi.
2. Mempermudah setiap divisi mengajukan dan mengelola program kerja.
3. Memfasilitasi persetujuan program oleh tim Keimaman.
4. Mempermudah pemeriksaan dan monitoring anggaran oleh Keuangan.
5. Memantau perkembangan pelaksanaan program.
6. Mendokumentasikan hasil evaluasi program.
7. Menyediakan laporan program kerja dan anggaran secara terpusat.

## 1.4 Batasan Produk

- Aplikasi hanya digunakan oleh satu organisasi.
- Tidak menggunakan sistem multi-tenant.
- Setiap pengguna memiliki identitas akun masing-masing.
- Pengelolaan hak akses berdasarkan role dan divisi.
- Tidak menyediakan sistem akuntansi atau pembukuan keuangan lengkap.
- Tidak menyediakan sistem manajemen tugas yang kompleks.
- Tidak menyediakan persetujuan berlapis untuk evaluasi program.
- Mengutamakan penggunaan layanan Google agar biaya operasional dapat ditekan.

---

# 2. Struktur Organisasi

Aplikasi mengakomodasi lima divisi utama.

| Divisi | Tanggung Jawab |
|---|---|
| Keimaman | Mengawasi seluruh program dan memberikan persetujuan program kerja. |
| Keuangan | Memeriksa, mengevaluasi, dan memantau anggaran program. |
| Penerobos | Mengelola program pengajian dan kegiatan keagamaan. |
| Pengurus Muda-mudi | Mengelola program dan kegiatan kepemudaan. |
| PPG | Mengelola program caberawit dan kegiatan anak-anak sesuai lingkup PPG. |

Setiap program memiliki satu divisi penanggung jawab utama.

Jika program melibatkan divisi lain, divisi pendukung dapat dicatat tanpa perlu membuat sistem pengelolaan program bersama.

---

# 3. Pengguna dan Hak Akses

## 3.1 Jenis Pengguna

### A. Admin

Memiliki akses penuh terhadap pengelolaan sistem.

Hak akses:
- Mengelola akun pengguna.
- Mengatur role dan divisi pengguna.
- Mengelola data divisi.
- Mengatur tahun kerja.
- Melihat seluruh program dan anggaran.
- Mengakses seluruh laporan.
- Melihat audit log.
- Melakukan pengelolaan data sistem.

Admin tidak otomatis memiliki kewenangan persetujuan program kecuali juga diberikan kewenangan sebagai anggota tim Keimaman.

### B. Keimaman

Memiliki kewenangan mengawasi dan menyetujui program kerja seluruh divisi.

Hak akses:
- Melihat seluruh program kerja.
- Mengajukan program kerja Keimaman sendiri.
- Meninjau pengajuan program.
- Menyetujui program.
- Menolak program.
- Meminta revisi program.
- Menyetujui atau menolak revisi anggaran.
- Melihat monitoring seluruh program.
- Melihat evaluasi program.
- Mengakses laporan organisasi.

Anggota Keimaman tidak boleh menyetujui pengajuan program miliknya sendiri. Pengajuan tersebut harus diperiksa anggota tim Keimaman lainnya yang memiliki kewenangan persetujuan.

### C. Keuangan

Memiliki akses terhadap pemeriksaan dan monitoring keuangan.

Hak akses:
- Melihat anggaran program yang diajukan.
- Melakukan pemeriksaan dan evaluasi kelayakan anggaran setelah program disetujui Keimaman.
- Memberikan catatan atau rekomendasi anggaran.
- Melihat anggaran yang disetujui.
- Mencatat realisasi pengeluaran.
- Melihat sisa anggaran.
- Memantau penggunaan anggaran.
- Melihat laporan keuangan program.

Keuangan tidak memiliki kewenangan menyetujui atau menolak program. Persetujuan program sepenuhnya berada pada tim Keimaman.

### D. User Divisi

Pengguna dari Penerobos, Pengurus Muda-mudi, dan PPG.

Hak akses:
- Membuat program kerja.
- Menyimpan program sebagai draft.
- Mengajukan program kerja.
- Memperbaiki pengajuan yang diminta revisi.
- Melihat status persetujuan.
- Mengelola program yang menjadi tanggung jawab divisinya.
- Memperbarui progres pelaksanaan.
- Mencatat kendala dan dokumentasi.
- Mengisi evaluasi program.
- Melihat anggaran program divisinya.

## 3.2 Matriks Hak Akses

| Fitur | Admin | Keimaman | Keuangan | User Divisi |
|---|---|---|---|---|
| Manajemen pengguna | Ya | Tidak | Tidak | Tidak |
| Melihat seluruh program | Ya | Ya | Ya | Tidak |
| Membuat program | Ya | Ya | Tidak | Ya |
| Mengajukan program | Sesuai kewenangan | Ya | Tidak | Ya |
| Menyetujui program | Jika berwenang sebagai Keimaman | Ya | Tidak | Tidak |
| Meminta revisi program | Jika berwenang sebagai Keimaman | Ya | Tidak | Tidak |
| Memeriksa anggaran | Ya | Ya | Ya | Program sendiri |
| Mencatat realisasi anggaran | Ya | Tidak | Ya | Tidak |
| Mengubah progres | Ya | Ya | Tidak | Program sendiri |
| Mengisi evaluasi | Ya | Ya | Tidak | Program sendiri |
| Melihat audit log | Ya | Sesuai kewenangan | Sesuai kebutuhan | Tidak |

Seluruh pembatasan hak akses wajib divalidasi pada sisi backend.

---

# 4. Modul Utama Aplikasi

## 4.1 Authentication dan User Management

Fitur:
- Login.
- Logout.
- Pengelolaan akun pengguna.
- Pengaturan role pengguna.
- Pengaturan divisi pengguna.
- Aktivasi dan penonaktifan akun.
- Penggantian password atau pengelolaan identitas akun sesuai mekanisme autentikasi yang dipilih.

Setiap pengguna memiliki satu role utama dan, apabila relevan, satu divisi.

Autentikasi harus dirancang dengan mempertimbangkan model deployment Google Apps Script dan identitas Google pengguna.

## 4.2 Dashboard

Dashboard menampilkan informasi berdasarkan hak akses pengguna.

**Dashboard Admin**
- Total program kerja organisasi.
- Jumlah program berdasarkan status.
- Total anggaran yang diajukan.
- Total anggaran yang disetujui.
- Total realisasi anggaran.
- Ringkasan program per divisi.
- Aktivitas terbaru.

**Dashboard Keimaman**
- Seluruh program kerja.
- Pengajuan yang menunggu persetujuan.
- Program yang membutuhkan revisi.
- Program yang ditolak.
- Program yang sedang berjalan.
- Program yang terlambat atau bermasalah.
- Perbandingan anggaran dan realisasi.
- Ringkasan evaluasi program.

**Dashboard Keuangan**
- Total anggaran yang diajukan.
- Total anggaran yang disetujui.
- Total realisasi pengeluaran.
- Sisa anggaran.
- Penggunaan anggaran per divisi.
- Penggunaan anggaran per program.
- Daftar program yang memerlukan pemeriksaan anggaran.

**Dashboard User Divisi**
- Total program divisi.
- Program berdasarkan status.
- Pengajuan yang membutuhkan revisi.
- Program yang sedang berjalan.
- Jadwal program mendatang.
- Ringkasan anggaran divisi.
- Progres program.

## 4.3 Program Management

Setiap program kerja memiliki informasi:

| Field | Keterangan |
|---|---|
| ID Program | Identitas unik program |
| Nama Program | Nama kegiatan/program |
| Deskripsi | Penjelasan program |
| Tujuan | Tujuan pelaksanaan |
| Tahun Kerja | Tahun program |
| Divisi Penanggung Jawab | Divisi pemilik program |
| Divisi Pendukung | Divisi lain yang terlibat, jika ada |
| Tanggal Mulai | Rencana awal kegiatan |
| Tanggal Selesai | Rencana akhir kegiatan |
| PIC Utama | Satu orang penanggung jawab |
| Anggota Pelaksana | Anggota tim pendukung |
| Sasaran | Target peserta atau penerima manfaat |
| Output | Hasil yang diharapkan |
| Anggaran | Rincian kebutuhan anggaran |
| Status | Status program |
| Progres | Persentase perkembangan |
| Lampiran | Dokumen pendukung |

Fitur:
- Membuat program.
- Mengubah program.
- Menghapus program draft.
- Menyimpan program sebagai draft.
- Mengajukan program.
- Melihat detail program.
- Melihat riwayat perubahan.
- Memfilter program berdasarkan divisi, tahun, dan status.
- Mengarsipkan program sesuai kewenangan.

Program yang sudah diajukan tidak dapat diubah secara langsung selama menunggu keputusan. Jika perlu perbaikan, pengaju menggunakan mekanisme revisi.

## 4.4 Program Approval

Persetujuan program sepenuhnya menjadi tanggung jawab tim Keimaman.

Status program:
- Draft.
- Diajukan.
- Revisi.
- Ditolak.
- Disetujui.
- Berlangsung.
- Selesai.

Alur:
1. Divisi membuat program dan rincian anggaran.
2. Divisi mengajukan program.
3. Tim Keimaman memeriksa pengajuan.
4. Keimaman dapat menyetujui, meminta revisi, atau menolak program.
5. Jika diminta revisi, divisi memperbaiki pengajuan dan mengajukannya kembali.
6. Jika disetujui, program diteruskan untuk pemeriksaan anggaran oleh Keuangan dan persiapan pelaksanaan.

Setiap keputusan menyimpan:
- Pengguna yang memberikan keputusan.
- Tanggal dan waktu keputusan.
- Jenis keputusan.
- Catatan atau alasan keputusan.

Pengaju dari Keimaman tidak boleh menyetujui pengajuannya sendiri.

## 4.5 Budget Management

Pengelolaan anggaran menggunakan rincian per kebutuhan.

Contoh:

| Komponen | Anggaran |
|---|---:|
| Konsumsi | Rp2.000.000 |
| Perlengkapan | Rp1.500.000 |
| Transportasi | Rp1.000.000 |
| Dokumentasi | Rp500.000 |
| **Total** | **Rp5.000.000** |

Setiap komponen anggaran memiliki:
- Nama kebutuhan.
- Deskripsi kebutuhan.
- Kuantitas.
- Satuan.
- Harga satuan.
- Total komponen.

Sistem menghitung total komponen dari kuantitas dikalikan harga satuan, kemudian menghitung total anggaran program.

Ringkasan anggaran:
- Total anggaran diajukan.
- Total anggaran disetujui.
- Total realisasi.
- Sisa anggaran.

**Pemeriksaan Keuangan**

Setelah Keimaman menyetujui program, Keuangan melakukan pemeriksaan dan evaluasi kelayakan anggaran.

Keuangan dapat memberikan catatan pemeriksaan, rekomendasi, dan permintaan klarifikasi.

Pemeriksaan bukan persetujuan kedua dan tidak mengubah kewenangan persetujuan program milik Keimaman.

**Realisasi Anggaran**

Keuangan mencatat realisasi pengeluaran berdasarkan komponen kebutuhan.

Setiap transaksi menyimpan:
- Komponen anggaran.
- Tanggal transaksi.
- Nominal.
- Deskripsi pengeluaran.
- Bukti transaksi atau lampiran jika tersedia.

Sistem menghitung total realisasi dan sisa anggaran secara otomatis.

## 4.6 Budget Revision

Anggaran yang sudah disetujui dapat direvisi apabila terdapat perubahan kebutuhan.

Ketentuan:
- Pengajuan revisi wajib menyertakan alasan.
- Pengajuan memuat rincian anggaran baru.
- Revisi harus mendapatkan persetujuan Keimaman kembali.
- Keuangan melakukan pemeriksaan setelah revisi disetujui.
- Anggaran lama tetap berlaku selama revisi belum disetujui.
- Jika revisi ditolak, anggaran lama tetap berlaku.

Riwayat revisi harus disimpan agar perubahan anggaran dapat ditelusuri.

## 4.7 Program Monitoring

Informasi monitoring:
- Status pelaksanaan.
- Persentase progres.
- Tanggal pembaruan.
- Catatan perkembangan.
- Kendala.
- Dokumentasi kegiatan.

Divisi penanggung jawab dapat memperbarui progres program.

Keimaman dapat memantau seluruh program, sedangkan Keuangan dapat memantau informasi realisasi anggaran.

Persentase progres diperbarui oleh pengguna yang berwenang.

## 4.8 Program Evaluation

Setelah program berstatus Selesai, divisi penanggung jawab wajib mengisi evaluasi.

Informasi evaluasi:
- Hasil pelaksanaan.
- Target yang tercapai.
- Target yang tidak tercapai.
- Kendala pelaksanaan.
- Saran perbaikan.
- Total realisasi anggaran.
- Dokumentasi pendukung.

Keimaman dapat melihat dan meninjau evaluasi seluruh program.

Keuangan dapat memeriksa bagian realisasi anggaran.

Evaluasi tidak memerlukan persetujuan berlapis.

Status evaluasi:
- Belum Dievaluasi.
- Dalam Proses.
- Selesai Dievaluasi.

## 4.9 Reports dan Analytics

Sistem menyediakan laporan yang dapat difilter berdasarkan tahun, divisi, status, dan program.

**Laporan Program Kerja**
- Daftar seluruh program.
- Program per divisi.
- Program berdasarkan status.
- Program selesai dan belum selesai.

**Laporan Anggaran**
- Anggaran diajukan.
- Anggaran disetujui.
- Realisasi pengeluaran.
- Sisa anggaran.
- Rincian anggaran per program.
- Rekap anggaran per divisi.

**Laporan Evaluasi**
- Hasil evaluasi program.
- Pencapaian target.
- Kendala pelaksanaan.
- Rekomendasi perbaikan.

Fitur ekspor:
- Excel.
- PDF.

## 4.10 Audit Log

Sistem mencatat aktivitas penting yang memengaruhi data dan proses organisasi.

Aktivitas:
- Pembuatan dan perubahan program.
- Pengajuan program.
- Persetujuan program.
- Penolakan program.
- Permintaan revisi.
- Perubahan anggaran.
- Pengajuan dan persetujuan revisi anggaran.
- Pencatatan realisasi.
- Pembaruan progres.
- Pengisian evaluasi.
- Perubahan role atau divisi pengguna.
- Pengarsipan program.

Informasi audit log:
- Pengguna.
- Aktivitas.
- Data yang terpengaruh.
- Nilai sebelum perubahan jika relevan.
- Nilai setelah perubahan jika relevan.
- Tanggal dan waktu.

Audit log tidak dapat diubah oleh pengguna biasa.

---

# 5. Alur Bisnis Utama

## 5.1 Alur Pengajuan Program

1. User Divisi login.
2. Membuat program kerja.
3. Mengisi informasi program.
4. Menambahkan rincian kebutuhan anggaran.
5. Menyimpan sebagai draft atau mengajukan program.
6. Tim Keimaman menerima pengajuan.
7. Keimaman melakukan pemeriksaan.
8. Keimaman menyetujui, meminta revisi, atau menolak program.
9. Jika disetujui, program diteruskan untuk pemeriksaan anggaran oleh Keuangan.
10. Program dapat dilaksanakan.
11. Divisi memperbarui progres.
12. Keuangan mencatat realisasi pengeluaran.
13. Setelah selesai, divisi mengisi evaluasi.

## 5.2 Alur Revisi Anggaran

1. Divisi mengajukan revisi anggaran.
2. Divisi memberikan alasan dan rincian anggaran baru.
3. Tim Keimaman memeriksa revisi.
4. Keimaman menyetujui atau menolak revisi.
5. Jika disetujui, anggaran baru berlaku.
6. Keuangan melakukan pemeriksaan dan menindaklanjuti perubahan anggaran.
7. Sistem menyimpan riwayat anggaran lama dan baru.

## 5.3 Alur Evaluasi Program

1. Program berubah menjadi Selesai.
2. Divisi mengisi evaluasi.
3. Divisi melengkapi hasil, target, kendala, saran, dan realisasi anggaran.
4. Keimaman dapat melihat hasil evaluasi.
5. Keuangan dapat memeriksa realisasi anggaran.
6. Evaluasi ditandai Selesai Dievaluasi setelah dilengkapi.

---

# 6. Aturan Bisnis (Business Rules)

| ID | Aturan |
|---|---|
| BR-01 | Setiap program wajib memiliki satu divisi penanggung jawab utama. |
| BR-02 | Divisi pendukung dapat dicatat tanpa menjadi pemilik program. |
| BR-03 | Setiap program wajib memiliki satu PIC utama. |
| BR-04 | Program dapat memiliki beberapa anggota pelaksana. |
| BR-05 | Program harus melalui persetujuan Keimaman sebelum dilaksanakan. |
| BR-06 | Pengaju program dari Keimaman tidak boleh menyetujui pengajuannya sendiri. |
| BR-07 | Keuangan tidak memiliki kewenangan menyetujui atau menolak program. |
| BR-08 | Keuangan melakukan pemeriksaan anggaran setelah persetujuan Keimaman. |
| BR-09 | Setiap program wajib memiliki rincian anggaran per kebutuhan. |
| BR-10 | Total anggaran dihitung otomatis dari seluruh komponen. |
| BR-11 | Revisi anggaran wajib mendapatkan persetujuan Keimaman kembali. |
| BR-12 | Anggaran lama tetap berlaku selama revisi belum disetujui. |
| BR-13 | Seluruh perubahan anggaran harus memiliki riwayat. |
| BR-14 | Realisasi pengeluaran dicatat oleh Keuangan. |
| BR-15 | Progres program diperbarui oleh divisi penanggung jawab. |
| BR-16 | Evaluasi wajib diisi setelah program selesai. |
| BR-17 | Keimaman dapat melihat seluruh program dan evaluasinya. |
| BR-18 | Setiap aktivitas penting dicatat dalam audit log. |
| BR-19 | Hak akses harus divalidasi di backend. |
| BR-20 | Setiap program terkait dengan satu tahun kerja. |

---

# 7. Periode Tahun Kerja

Sistem menggunakan periode tahun kalender, Januari sampai Desember.

Admin dapat:
- Membuat tahun kerja.
- Menentukan tahun kerja aktif.
- Melihat program tahun sebelumnya.
- Mengakses laporan berdasarkan tahun kerja.

Data program tahun sebelumnya tetap tersimpan dan dapat dilihat sebagai arsip.

---

# 8. Struktur Navigasi Aplikasi

### Admin
- Dashboard
- Program Kerja
- Anggaran
- Laporan
- Manajemen Pengguna
- Manajemen Divisi
- Tahun Kerja
- Audit Log
- Pengaturan

### Keimaman
- Dashboard
- Seluruh Program
- Persetujuan Program
- Revisi Anggaran
- Monitoring
- Evaluasi
- Laporan

### Keuangan
- Dashboard
- Anggaran Program
- Pemeriksaan Anggaran
- Realisasi Pengeluaran
- Laporan Keuangan

### User Divisi
- Dashboard
- Program Kerja Saya
- Pengajuan Program
- Monitoring Program
- Evaluasi Program

Navigasi ditampilkan sesuai role dan hak akses pengguna.

---

# 9. Arsitektur Teknologi

## 9.1 Stack Teknologi

| Komponen | Teknologi |
|---|---|
| Frontend | HTML, CSS, JavaScript |
| Backend | Google Apps Script |
| Database | Google Sheets |
| File Storage | Google Drive |
| Hosting | Google Apps Script Web App |
| Grafik | Chart.js |
| Development Environment | Google Antigravity |
| Sinkronisasi Project | clasp |
| Version Control | Git |

## 9.2 Arsitektur Aplikasi

Aplikasi menggunakan arsitektur modular dengan pemisahan tanggung jawab frontend, backend, dan akses data.

**Frontend**
- Menampilkan halaman dan komponen antarmuka.
- Menangani interaksi pengguna.
- Mengirim permintaan ke backend melalui `google.script.run`.
- Menampilkan hasil dan pesan error.

**Backend**
- Memvalidasi data.
- Memeriksa autentikasi dan otorisasi.
- Menjalankan business logic.
- Mengelola proses program, persetujuan, anggaran, monitoring, dan evaluasi.
- Mengakses Google Sheets dan Google Drive.
- Mencatat audit log.

**Database**
- Google Sheets digunakan untuk menyimpan data terstruktur.
- Setiap entitas utama memiliki tabel atau sheet tersendiri.
- Setiap tabel memiliki primary identifier yang unik.
- Relasi antarentitas menggunakan ID, bukan nomor baris spreadsheet.

**File Storage**
- Google Drive digunakan untuk menyimpan dokumen dan lampiran.
- Database menyimpan metadata serta referensi file.
- Akses file harus mengikuti hak akses pengguna aplikasi.

## 9.3 Struktur Project

Project dikembangkan dalam satu project Google Apps Script dengan struktur file modular.

Struktur logis yang direkomendasikan:

```text
WorkPlan/
│
├── appsscript.json
├── .clasp.json
│
├── Backend/
│   ├── Code.gs
│   ├── Config.gs
│   ├── Auth.gs
│   ├── Authorization.gs
│   ├── Database.gs
│   ├── Response.gs
│   └── Utils.gs
│
├── Modules/
│   ├── Dashboard/
│   │   └── DashboardService.gs
│   │
│   ├── Programs/
│   │   ├── ProgramService.gs
│   │   ├── ProgramRepository.gs
│   │   └── ProgramValidation.gs
│   │
│   ├── Approvals/
│   │   └── ApprovalService.gs
│   │
│   ├── Budgets/
│   │   ├── BudgetService.gs
│   │   └── BudgetRevisionService.gs
│   │
│   ├── Finance/
│   │   └── FinanceService.gs
│   │
│   ├── Monitoring/
│   │   └── MonitoringService.gs
│   │
│   ├── Evaluations/
│   │   └── EvaluationService.gs
│   │
│   ├── Reports/
│   │   └── ReportService.gs
│   │
│   ├── Users/
│   │   ├── UserService.gs
│   │   └── UserRepository.gs
│   │
│   └── Audit/
│       └── AuditService.gs
│
├── Database/
│   ├── Schema.gs
│   ├── Setup.gs
│   └── Seed.gs
│
└── Frontend/
    ├── Index.html
    ├── Styles.html
    ├── Scripts.html
    ├── Components.html
    │
    └── Pages/
        ├── Dashboard.html
        ├── Programs.html
        ├── Approvals.html
        ├── Budgets.html
        ├── Monitoring.html
        ├── Evaluations.html
        └── Reports.html
```

Catatan implementasi:
- Struktur folder di atas merupakan pengelompokan logis. Apps Script mengelola file project dalam satu ruang file, bukan sistem folder lokal yang identik.
- File `.gs` dalam satu project berbagi global namespace. Penamaan fungsi harus konsisten dan tidak boleh saling bertabrakan.
- File HTML dapat dipisah menjadi partial/template dan dimasukkan menggunakan `HtmlService`.
- Pemisahan file bertujuan memudahkan maintenance, penggunaan ulang fungsi, dan pengembangan fitur secara bertahap.

## 9.4 Development Workflow

Pengembangan dilakukan menggunakan Google Antigravity sebagai editor utama.

`clasp` digunakan untuk menghubungkan project lokal dengan Google Apps Script.

Alur kerja:
1. Membuat project Apps Script.
2. Menghubungkan project menggunakan clasp.
3. Mengembangkan kode di Antigravity.
4. Melakukan pengujian lokal dan pengujian pada Apps Script.
5. Mengirim perubahan menggunakan `clasp push`.
6. Melakukan deployment Web App.
7. Mengelola riwayat kode menggunakan Git.

Project lokal menjadi sumber utama pengembangan kode.

## 9.5 Keamanan dan Keterbatasan Platform

Implementasi harus memperhatikan:

- Validasi autentikasi pada setiap permintaan yang membutuhkan akses pengguna.
- Validasi role dan divisi pada backend.
- Tidak mempercayai role yang dikirim dari frontend.
- Penggunaan `LockService` untuk operasi tulis yang berpotensi berjalan bersamaan.
- Penggunaan operasi batch untuk mengurangi pembacaan dan penulisan spreadsheet.
- Penggunaan `CacheService` untuk data yang sesuai.
- Pembatasan akses Google Drive.
- Pengamanan konfigurasi dan credential.
- Penggunaan deployment dan otorisasi Google yang sesuai dengan model pengguna.
- Penanganan kuota dan waktu eksekusi Apps Script.

Aplikasi harus dirancang dengan asumsi bahwa Google Sheets memiliki keterbatasan dalam transaksi, konkurensi, dan volume data dibandingkan database relasional khusus.

---

# 10. Rancangan Entitas Database

Database awal menggunakan Google Sheets dengan sheet terpisah untuk setiap entitas.

| Entitas | Fungsi |
|---|---|
| users | Menyimpan data pengguna |
| roles | Menyimpan jenis role |
| permissions | Menyimpan daftar hak akses |
| role_permissions | Relasi role dan permission |
| divisions | Menyimpan data divisi |
| work_years | Menyimpan periode tahun kerja |
| programs | Menyimpan data program |
| program_supporting_divisions | Menyimpan divisi pendukung |
| program_members | Menyimpan anggota pelaksana |
| program_approvals | Menyimpan riwayat keputusan Keimaman |
| program_budgets | Menyimpan komponen anggaran program |
| budget_revisions | Menyimpan pengajuan revisi anggaran |
| budget_revision_approvals | Menyimpan keputusan revisi anggaran |
| budget_transactions | Menyimpan realisasi pengeluaran |
| budget_reviews | Menyimpan pemeriksaan dan catatan Keuangan |
| program_progress | Menyimpan riwayat perkembangan program |
| program_evaluations | Menyimpan evaluasi program |
| program_attachments | Menyimpan metadata lampiran |
| audit_logs | Menyimpan riwayat aktivitas sistem |

### Prinsip Penyimpanan Data

1. Setiap entitas memiliki ID unik.
2. Relasi antarentitas menggunakan ID.
3. Jangan menjadikan nomor baris spreadsheet sebagai identitas data.
4. Timestamp dibuat dan dikelola oleh backend.
5. Data historis penting tidak ditimpa tanpa menyimpan riwayatnya.
6. Operasi perubahan data penting harus memiliki audit log.
7. Penulisan data yang berkaitan harus dikelola secara konsisten.
8. Spreadsheet database hanya dapat diakses oleh pihak yang memiliki kewenangan pengelolaan sistem.

---

# 11. Ruang Lingkup MVP

Versi pertama berfokus pada kebutuhan inti organisasi.

## Prioritas MVP

1. Authentication dan manajemen pengguna.
2. Role dan hak akses.
3. Dashboard berdasarkan role.
4. Manajemen program kerja.
5. Pengajuan dan persetujuan program.
6. Rincian anggaran per kebutuhan.
7. Pemeriksaan anggaran oleh Keuangan.
8. Revisi anggaran dengan persetujuan Keimaman.
9. Pencatatan realisasi pengeluaran.
10. Monitoring progres program.
11. Evaluasi program.
12. Laporan program dan anggaran.
13. Audit log.

## Pengembangan Berikutnya

Fitur yang dapat dipertimbangkan:
- Notifikasi otomatis.
- Pengingat tenggat program.
- Grafik analisis kinerja tahunan.
- Perbandingan program antarperiode.
- Dokumentasi kegiatan yang lebih lengkap.
- Pengelolaan target dan indikator kinerja lebih terperinci.

Fitur tambahan tersebut tidak menjadi penghambat peluncuran MVP.

---

# 12. Acceptance Criteria

Aplikasi dianggap memenuhi kebutuhan awal apabila:

1. Pengguna dapat login sesuai akun masing-masing.
2. Setiap pengguna hanya dapat mengakses fitur sesuai hak aksesnya.
3. Divisi dapat membuat dan mengajukan program.
4. Tim Keimaman dapat menyetujui, menolak, dan meminta revisi program.
5. Pengaju tidak dapat menyetujui pengajuannya sendiri.
6. Keuangan dapat memeriksa dan memberikan catatan anggaran.
7. Sistem dapat menghitung total rincian anggaran secara otomatis.
8. Revisi anggaran harus melalui persetujuan Keimaman.
9. Keuangan dapat mencatat realisasi pengeluaran.
10. Divisi dapat memperbarui progres program.
11. Divisi dapat mengisi evaluasi setelah program selesai.
12. Keimaman dapat memantau seluruh program.
13. Sistem dapat menghasilkan laporan program dan anggaran.
14. Aktivitas penting tersimpan dalam audit log.
15. Data program tahun sebelumnya tetap dapat diakses.
16. Aplikasi dapat dijalankan sebagai Google Apps Script Web App.
17. Kode aplikasi terorganisasi secara modular.
18. Perubahan kode dapat disinkronkan melalui clasp.

---

# 13. Tahapan Pengembangan

Pengembangan dilakukan secara bertahap.

| Tahap | Fokus |
|---|---|
| Stage 1 | Setup project, Antigravity, clasp, dan Git |
| Stage 2 | Desain database Google Sheets |
| Stage 3 | Backend core dan utilitas |
| Stage 4 | Authentication dan authorization |
| Stage 5 | Frontend layout dan dashboard |
| Stage 6 | Program management |
| Stage 7 | Approval workflow |
| Stage 8 | Budget management dan budget revision |
| Stage 9 | Finance dan realisasi pengeluaran |
| Stage 10 | Monitoring program |
| Stage 11 | Evaluation |
| Stage 12 | Reports dan analytics |
| Stage 13 | Audit log |
| Stage 14 | Pengujian integrasi dan keamanan |
| Stage 15 | Deployment dan evaluasi penggunaan |

Setiap tahap harus selesai dan diuji sebelum melanjutkan ke tahap berikutnya.

---

# 14. Indikator Keberhasilan

Keberhasilan aplikasi diukur dari:

- Seluruh program kerja tahunan dapat dikelola melalui satu aplikasi.
- Pengajuan dan persetujuan program terdokumentasi.
- Anggaran dan realisasi dapat dipantau dengan mudah.
- Keimaman dapat melihat perkembangan seluruh program.
- Setiap divisi mengetahui tanggung jawab dan status programnya.
- Evaluasi program tersimpan dan dapat digunakan untuk perencanaan tahun berikutnya.
- Riwayat perubahan data dapat ditelusuri.
- Aplikasi dapat digunakan dengan biaya operasional serendah mungkin.

---

# 15. Penutup

WorkPlan dirancang sebagai sistem pengelolaan program kerja tahunan yang sederhana, terstruktur, dan terpusat.

Aplikasi dibangun menggunakan Google Apps Script, Google Sheets, dan Google Drive untuk memanfaatkan ekosistem Google serta menekan biaya infrastruktur.

Pengembangan dilakukan melalui Google Antigravity dengan bantuan clasp dan Git agar struktur kode tetap modular, mudah dipelihara, dan dapat dikembangkan secara bertahap.

Fokus utama aplikasi adalah memastikan setiap program kerja memiliki penanggung jawab yang jelas, melalui proses persetujuan yang tepat, memiliki rincian anggaran yang dapat diperiksa, dapat dipantau selama pelaksanaan, dan memiliki evaluasi setelah selesai.

WorkPlan tidak ditujukan untuk menggantikan seluruh proses administrasi organisasi, melainkan menjadi alat bantu utama dalam pengelolaan dan pengawasan program kerja tahunan.
