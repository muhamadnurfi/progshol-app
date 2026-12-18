/**
 * WorkPlan - Initial Data Seeder (Stage 2)
 *
 * Mengisi data awal:
 * - 4 Roles (Admin, Keimaman, Keuangan, User Divisi)
 * - Permissions & role_permissions
 * - 5 Divisi utama (Keimaman, Keuangan, Penerobos, Pengurus Muda-mudi, PPG)
 * - Tahun kerja aktif default
 * - Akun Admin awal
 */
var Seed = (function () {
  function run() {
    throw new Error('Data seeder akan diimplementasikan pada Stage 2.');
  }

  return {
    run: run
  };
})();

/**
 * Fungsi top-level agar mudah dijalankan langsung dari Apps Script Editor.
 */
function seedWorkPlanData() {
  return Seed.run();
}
