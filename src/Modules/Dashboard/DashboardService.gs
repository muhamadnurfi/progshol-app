/**
 * Progshol - Role-Based Dashboard Service (Stage 12)
 *
 * Memenuhi PRD 4.2 untuk seluruh 4 role:
 * - Admin: total program, status, anggaran/realisasi, per divisi, aktivitas terbaru.
 * - Keimaman: antrean persetujuan, revisi, ditolak, berjalan, terlambat, perbandingan anggaran, ringkasan evaluasi.
 * - Keuangan: total diajukan/disetujui/realisasi/sisa, per divisi, per program, daftar perlu pemeriksaan anggaran.
 * - User Divisi: program divisi per status, revisi, sedang berjalan, jadwal mendatang, anggaran & progres divisi.
 */
var DashboardService = (function () {
  function getAllStatuses() {
    return [
      Config.PROGRAM_STATUS.DRAFT,
      Config.PROGRAM_STATUS.DIAJUKAN,
      Config.PROGRAM_STATUS.REVISI,
      Config.PROGRAM_STATUS.DITOLAK,
      Config.PROGRAM_STATUS.DISETUJUI,
      Config.PROGRAM_STATUS.BERLANGSUNG,
      Config.PROGRAM_STATUS.SELESAI
    ];
  }

  function todayYmd() {
    return Utilities.formatDate(new Date(), Config.TIMEZONE, 'yyyy-MM-dd');
  }

  function resolveWorkYear(requestedWorkYearId) {
    var id = Utils.cleanString(requestedWorkYearId);
    if (id) {
      var found = Database.findById(Schema.SHEETS.WORK_YEARS, id);
      if (found) return found;
    }
    var active = UserRepository.getActiveWorkYear();
    if (active) return active;
    var all = UserRepository.getAllWorkYears();
    return all.length ? all[0] : null;
  }

  function getSummary(actor, filters) {
    Authorization.requireAuth(actor);
    var f = filters || {};
    var workYear = resolveWorkYear(f.work_year_id);
    var workYearId = workYear ? workYear.id : '';

    var programFilters = {
      work_year_id: workYearId,
      include_archived: Boolean(f.include_archived)
    };
    if (actor.role_code === Config.ROLES.USER_DIVISI) {
      programFilters.division_id = actor.division_id;
    }

    var programs = ProgramRepository.enrichProgramList(ProgramRepository.findAll(programFilters));
    var today = todayYmd();

    var byStatus = {};
    var allStatuses = getAllStatuses();
    for (var s = 0; s < allStatuses.length; s++) {
      byStatus[allStatuses[s]] = 0;
    }

    var totalProposed = 0;
    var totalApproved = 0;
    var totalRealized = 0;
    var delayedPrograms = [];
    var finishedIds = {};
    var programIdSet = {};
    var byDivisionMap = {};

    // Inisialisasi 5 divisi utama agar grafik selalu konsisten
    var divisions = UserRepository.getAllDivisions();
    for (var d = 0; d < divisions.length; d++) {
      if (actor.role_code === Config.ROLES.USER_DIVISI && divisions[d].id !== actor.division_id) continue;
      byDivisionMap[divisions[d].id] = {
        division_id: divisions[d].id,
        division_name: divisions[d].name,
        program_count: 0,
        proposed_total: 0,
        approved_total: 0,
        realized_total: 0,
        remaining_total: 0
      };
    }

    for (var i = 0; i < programs.length; i++) {
      var p = programs[i];
      programIdSet[p.id] = true;
      if (byStatus[p.status] !== undefined) byStatus[p.status]++;
      totalProposed += p.proposed_budget_total;
      totalApproved += p.approved_budget_total;
      totalRealized += p.total_realization;

      if (p.status === Config.PROGRAM_STATUS.SELESAI) {
        finishedIds[p.id] = true;
      }

      if (
        p.status !== Config.PROGRAM_STATUS.SELESAI &&
        p.status !== Config.PROGRAM_STATUS.DITOLAK &&
        p.status !== Config.PROGRAM_STATUS.DRAFT &&
        p.end_date &&
        p.end_date < today &&
        p.progress_percent < 100
      ) {
        delayedPrograms.push(p);
      }

      if (!byDivisionMap[p.division_id]) {
        byDivisionMap[p.division_id] = {
          division_id: p.division_id,
          division_name: p.division_name,
          program_count: 0,
          proposed_total: 0,
          approved_total: 0,
          realized_total: 0,
          remaining_total: 0
        };
      }
      var bucket = byDivisionMap[p.division_id];
      bucket.program_count++;
      bucket.proposed_total += p.proposed_budget_total;
      bucket.approved_total += p.approved_budget_total;
      bucket.realized_total += p.total_realization;
      bucket.remaining_total = Math.max(0, bucket.approved_total - bucket.realized_total);
    }

    // Hitung revisi anggaran menunggu
    var allRevisions = Database.getAll(Schema.SHEETS.BUDGET_REVISIONS);
    var pendingRevisions = allRevisions.filter(function (r) {
      return programIdSet[r.program_id] && r.status === Config.REVISION_STATUS.MENUNGGU;
    });

    // Hitung evaluasi selesai
    var allEvaluations = Database.getAll(Schema.SHEETS.PROGRAM_EVALUATIONS);
    var evaluatedCount = allEvaluations.filter(function (e) {
      return finishedIds[e.program_id] && e.evaluation_status === Config.EVALUATION_STATUS.SELESAI;
    }).length;

    // Antrean pemeriksaan Keuangan
    var reviewQueue = FinanceService.listReviewQueue(actor, {
      work_year_id: workYearId,
      only_pending: true
    });

    // Aktivitas terbaru (Admin, Keimaman, Keuangan)
    var recentActivities = [];
    if (Authorization.hasPermission(actor, 'audit.view')) {
      recentActivities = AuditService.list(actor, { limit: 8 });
    }

    // Jadwal mendatang (User Divisi & umum)
    var upcomingPrograms = programs
      .filter(function (p) {
        return (
          p.status === Config.PROGRAM_STATUS.DISETUJUI ||
          p.status === Config.PROGRAM_STATUS.BERLANGSUNG ||
          p.status === Config.PROGRAM_STATUS.REVISI
        );
      })
      .sort(function (a, b) {
        return String(a.start_date || '').localeCompare(String(b.start_date || ''));
      });

    var byDivision = Object.keys(byDivisionMap).map(function (k) {
      return byDivisionMap[k];
    });

    return {
      role_code: actor.role_code,
      work_year: workYear,
      counts: {
        total_programs: programs.length,
        by_status: byStatus,
        pending_approvals: byStatus[Config.PROGRAM_STATUS.DIAJUKAN],
        pending_budget_revisions: pendingRevisions.length,
        pending_budget_reviews: reviewQueue.length,
        delayed_programs: delayedPrograms.length,
        finished_programs: byStatus[Config.PROGRAM_STATUS.SELESAI],
        evaluated_programs: evaluatedCount
      },
      financials: {
        proposed_total: totalProposed,
        approved_total: totalApproved,
        realized_total: totalRealized,
        remaining_total: Math.max(0, totalApproved - totalRealized)
      },
      by_division: byDivision,
      delayed_programs: delayedPrograms,
      pending_review_programs: reviewQueue,
      upcoming_programs: upcomingPrograms,
      recent_activities: recentActivities
    };
  }

  function registerRoutes(router) {
    router.register('dashboard.summary', {
      isPublic: false,
      handler: function (payload, ctx) { return getSummary(ctx.user, payload); }
    });
  }

  return {
    getSummary: getSummary,
    registerRoutes: registerRoutes
  };
})();
