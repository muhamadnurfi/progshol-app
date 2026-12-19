/**
 * Progshol - Finance Service (Stage 9)
 *
 * Memenuhi PRD 4.5 & Aturan Bisnis:
 * - BR-07: Keuangan tidak menyetujui/menolak program (pemeriksaan bukan persetujuan kedua).
 * - BR-08: Pemeriksaan anggaran dilakukan setelah program disetujui Keimaman (termasuk pasca revisi anggaran).
 * - BR-14: Realisasi pengeluaran dicatat oleh Keuangan (atau Admin) berdasarkan komponen anggaran,
 *          dengan perhitungan total realisasi & sisa anggaran otomatis.
 */
var FinanceService = (function () {
  function getApprovedExecutionStatuses() {
    return [
      Config.PROGRAM_STATUS.DISETUJUI,
      Config.PROGRAM_STATUS.BERLANGSUNG,
      Config.PROGRAM_STATUS.SELESAI
    ];
  }

  function getValidReviewStatuses() {
    return [
      Config.REVIEW_STATUS.SUDAH_DIPERIKSA,
      Config.REVIEW_STATUS.PERLU_KLARIFIKASI
    ];
  }

  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  function normalizeYmd(val) {
    var s = Utils.cleanString(val);
    if (/^\d{4}-\d{2}-\d{2}T/.test(s)) s = s.substring(0, 10);
    return s;
  }

  function buildUserNameMap() {
    var map = {};
    var users = UserRepository.findAllUsers();
    for (var i = 0; i < users.length; i++) {
      map[users[i].id] = users[i].full_name;
    }
    return map;
  }

  function isApprovedForFinance(program) {
    return getApprovedExecutionStatuses().indexOf(program.status) !== -1;
  }

  /* ==================== PEMERIKSAAN ANGGARAN (BR-07 & BR-08) ==================== */

  /**
   * Menampilkan daftar program yang sudah disetujui Keimaman beserta status pemeriksaan Keuangan
   * pada versi anggaran aktif saat ini (otomatis kembali "Belum Diperiksa" bila ada revisi anggaran baru disetujui).
   *
   * @param {Object} actor
   * @param {Object=} filters { work_year_id?: string, division_id?: string, only_pending?: boolean }
   * @returns {Object[]}
   */
  function listReviewQueue(actor, filters) {
    Authorization.requireAuth(actor);
    var f = Object.assign({}, filters || {});
    if (actor.role_code === Config.ROLES.USER_DIVISI) {
      f.division_id = actor.division_id;
    }

    var programs = ProgramRepository.enrichProgramList(ProgramRepository.findAll(f)).filter(isApprovedForFinance);
    var reviews = Database.getAll(Schema.SHEETS.BUDGET_REVIEWS);
    var userMap = buildUserNameMap();

    var reviewsByPrg = {};
    for (var i = 0; i < reviews.length; i++) {
      var r = reviews[i];
      if (!reviewsByPrg[r.program_id]) reviewsByPrg[r.program_id] = [];
      reviewsByPrg[r.program_id].push(
        Object.assign({}, r, {
          budget_version: Utils.toNumber(r.budget_version, 1),
          reviewer_name: userMap[r.reviewer_user_id] || r.reviewer_user_id
        })
      );
    }

    var result = programs.map(function (p) {
      var prgReviews = (reviewsByPrg[p.id] || []).slice().sort(function (a, b) {
        return String(b.reviewed_at || '').localeCompare(String(a.reviewed_at || ''));
      });
      var activeVer = Utils.toNumber(p.active_budget_version, 1);
      var currentVerReviews = prgReviews.filter(function (rv) {
        return rv.budget_version === activeVer;
      });
      var latestCurrent = currentVerReviews.length ? currentVerReviews[0] : null;
      var reviewStatus = latestCurrent ? latestCurrent.review_status : 'Belum Diperiksa';

      return Object.assign({}, p, {
        current_review_status: reviewStatus,
        needs_review: reviewStatus !== Config.REVIEW_STATUS.SUDAH_DIPERIKSA,
        latest_review: latestCurrent,
        review_history: prgReviews
      });
    });

    if (f.only_pending) {
      return result.filter(function (item) { return item.needs_review; });
    }
    return result;
  }

  /**
   * Menyimpan catatan pemeriksaan kelayakan anggaran oleh Keuangan.
   * Tidak pernah mengubah status persetujuan program milik Keimaman (BR-07).
   *
   * @param {Object} actor
   * @param {Object} payload { program_id: string, review_status: string, note: string }
   * @returns {Object}
   */
  function submitReview(actor, payload) {
    Authorization.requireCanReviewBudget(actor);
    var data = payload || {};
    var programId = Utils.cleanString(data.program_id || data.id);
    var reviewStatus = Utils.cleanString(data.review_status || data.status);
    var note = Utils.cleanString(data.note);

    if (!programId) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'ID program wajib diisi.');
    }
    if (getValidReviewStatuses().indexOf(reviewStatus) === -1) {
      throw Response.createError(
        Response.CODES.VALIDATION_ERROR,
        'Status pemeriksaan tidak valid. Pilihan: Sudah Diperiksa atau Perlu Klarifikasi.'
      );
    }
    if (!note) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Catatan pemeriksaan / rekomendasi wajib diisi.');
    }

    return Database.withLock(function () {
      var program = ProgramRepository.findById(programId, { bypassCache: true });
      if (!program) {
        throw Response.createError(Response.CODES.NOT_FOUND, 'Program "' + programId + '" tidak ditemukan.');
      }
      if (!isApprovedForFinance(program)) {
        throw Response.createError(
          Response.CODES.CONFLICT,
          'Pemeriksaan Keuangan hanya dapat dilakukan setelah program disetujui oleh Keimaman (BR-08).'
        );
      }

      var budgetVersion = Utils.toNumber(program.active_budget_version, 1);
      var review = Database.insert(Schema.SHEETS.BUDGET_REVIEWS, {
        program_id: programId,
        budget_version: budgetVersion,
        reviewer_user_id: actor.id,
        review_status: reviewStatus,
        note: note,
        reviewed_at: Utils.nowIso()
      });

      AuditService.log(
        actor,
        'BUDGET_REVIEW',
        Schema.SHEETS.BUDGET_REVIEWS,
        review.id,
        '',
        { program_id: programId, budget_version: budgetVersion, review_status: reviewStatus, note: note }
      );

      return review;
    });
  }

  /* ==================== REALISASI PENGELUARAN (BR-14) ==================== */

  function computeProgramBudgetSummary(programId) {
    var program = ProgramRepository.findById(programId);
    var approvedTotal = program ? Utils.toNumber(program.approved_budget_total, 0) : 0;
    var transactions = Database.findWhere(Schema.SHEETS.BUDGET_TRANSACTIONS, { program_id: programId });
    var totalRealization = transactions.reduce(function (sum, t) {
      return sum + Utils.toNumber(t.amount, 0);
    }, 0);
    var remaining = approvedTotal - totalRealization;

    return {
      program_id: programId,
      approved_budget_total: approvedTotal,
      total_realization: totalRealization,
      remaining_budget: remaining,
      over_budget_warning: approvedTotal > 0 && totalRealization > approvedTotal,
      transaction_count: transactions.length
    };
  }

  function listTransactions(actor, filters) {
    Authorization.requireAuth(actor);
    var f = filters || {};

    var transactions = Database.getAll(Schema.SHEETS.BUDGET_TRANSACTIONS);
    var programs = Database.getAll(Schema.SHEETS.PROGRAMS);
    var userMap = buildUserNameMap();

    var prgMap = {};
    for (var i = 0; i < programs.length; i++) {
      prgMap[programs[i].id] = programs[i];
    }

    var filtered = transactions.filter(function (t) {
      var prg = prgMap[t.program_id];
      if (!prg) return false;
      if (f.program_id && t.program_id !== f.program_id) return false;
      if (f.work_year_id && prg.work_year_id !== f.work_year_id) return false;
      if (f.division_id && prg.division_id !== f.division_id) return false;
      if (f.budget_item_id && t.budget_item_id !== f.budget_item_id) return false;
      if (!Authorization.canAccessProgram(actor, prg)) return false;
      return true;
    });

    filtered.sort(function (a, b) {
      var byDate = String(b.transaction_date || '').localeCompare(String(a.transaction_date || ''));
      if (byDate !== 0) return byDate;
      return String(b.created_at || '').localeCompare(String(a.created_at || ''));
    });

    return filtered.map(function (t) {
      var prg = prgMap[t.program_id];
      return Object.assign({}, t, {
        amount: Utils.toNumber(t.amount, 0),
        program_name: prg ? prg.name : t.program_id,
        division_id: prg ? prg.division_id : '',
        recorded_by_name: userMap[t.recorded_by] || t.recorded_by
      });
    });
  }

  /**
   * Mencatat transaksi realisasi pengeluaran berdasarkan komponen anggaran (BR-14).
   * @param {Object} actor
   * @param {Object} payload { program_id, budget_item_id, transaction_date, amount, description, attachment_id? }
   * @returns {{ transaction: Object, budget_summary: Object }}
   */
  function recordTransaction(actor, payload) {
    Authorization.requireCanRecordRealization(actor);
    var data = payload || {};
    var programId = Utils.cleanString(data.program_id);
    var budgetItemId = Utils.cleanString(data.budget_item_id);
    var trxDate = normalizeYmd(data.transaction_date);
    var amount = Utils.toNumber(data.amount, 0);
    var description = Utils.cleanString(data.description);
    var attachmentId = Utils.cleanString(data.attachment_id);

    if (!programId || !budgetItemId) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Program dan komponen anggaran wajib dipilih.');
    }
    if (!trxDate || !DATE_RE.test(trxDate)) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Tanggal transaksi wajib menggunakan format YYYY-MM-DD.');
    }
    if (amount <= 0) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Nominal realisasi harus lebih besar dari 0.');
    }
    if (!description) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Deskripsi pengeluaran wajib diisi.');
    }

    return Database.withLock(function () {
      var program = ProgramRepository.findById(programId, { bypassCache: true });
      if (!program) {
        throw Response.createError(Response.CODES.NOT_FOUND, 'Program "' + programId + '" tidak ditemukan.');
      }
      if (!isApprovedForFinance(program)) {
        throw Response.createError(
          Response.CODES.CONFLICT,
          'Realisasi pengeluaran hanya dapat dicatat untuk program yang sudah disetujui Keimaman (BR-05).'
        );
      }

      var budgetItem = Database.findById(Schema.SHEETS.PROGRAM_BUDGETS, budgetItemId, { bypassCache: true });
      if (!budgetItem || budgetItem.program_id !== programId) {
        throw Response.createError(
          Response.CODES.VALIDATION_ERROR,
          'Komponen anggaran tidak ditemukan atau tidak sesuai dengan program terpilih.'
        );
      }
      if (!Utils.toBoolean(budgetItem.is_active)) {
        throw Response.createError(
          Response.CODES.CONFLICT,
          'Komponen anggaran ini sudah tidak aktif (versi anggaran lama). Pilih komponen anggaran versi terbaru.'
        );
      }

      var trx = Database.insert(Schema.SHEETS.BUDGET_TRANSACTIONS, {
        program_id: programId,
        budget_item_id: budgetItemId,
        budget_item_name_snapshot: budgetItem.item_name,
        transaction_date: trxDate,
        amount: Math.round(amount),
        description: description,
        attachment_id: attachmentId,
        recorded_by: actor.id
      });

      var summary = computeProgramBudgetSummary(programId);

      AuditService.log(
        actor,
        'REALIZATION_RECORD',
        Schema.SHEETS.BUDGET_TRANSACTIONS,
        trx.id,
        '',
        {
          program_id: programId,
          budget_item_name: budgetItem.item_name,
          amount: trx.amount,
          total_realization: summary.total_realization,
          remaining_budget: summary.remaining_budget
        }
      );

      return {
        transaction: trx,
        budget_summary: summary
      };
    });
  }

  function updateTransaction(actor, payload) {
    Authorization.requireCanRecordRealization(actor);
    var data = payload || {};
    var id = Utils.cleanString(data.id || data.transaction_id);
    if (!id) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'ID transaksi wajib diisi.');
    }

    return Database.withLock(function () {
      var existing = Database.findById(Schema.SHEETS.BUDGET_TRANSACTIONS, id, { bypassCache: true });
      if (!existing) {
        throw Response.createError(Response.CODES.NOT_FOUND, 'Transaksi "' + id + '" tidak ditemukan.');
      }

      var patch = {};
      if (data.transaction_date !== undefined) {
        var d = normalizeYmd(data.transaction_date);
        if (!DATE_RE.test(d)) {
          throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Tanggal transaksi wajib format YYYY-MM-DD.');
        }
        patch.transaction_date = d;
      }
      if (data.amount !== undefined) {
        var amt = Utils.toNumber(data.amount, 0);
        if (amt <= 0) {
          throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Nominal realisasi harus lebih besar dari 0.');
        }
        patch.amount = Math.round(amt);
      }
      if (data.description !== undefined) {
        var desc = Utils.cleanString(data.description);
        if (!desc) throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Deskripsi pengeluaran wajib diisi.');
        patch.description = desc;
      }
      if (data.attachment_id !== undefined) {
        patch.attachment_id = Utils.cleanString(data.attachment_id);
      }

      var updated = Database.updateById(Schema.SHEETS.BUDGET_TRANSACTIONS, id, patch);
      var summary = computeProgramBudgetSummary(existing.program_id);

      AuditService.log(
        actor,
        'REALIZATION_UPDATE',
        Schema.SHEETS.BUDGET_TRANSACTIONS,
        id,
        { amount: updated.before.amount, description: updated.before.description },
        { amount: updated.after.amount, description: updated.after.description }
      );

      return {
        transaction: updated.after,
        budget_summary: summary
      };
    });
  }

  function deleteTransaction(actor, transactionId) {
    Authorization.requireCanRecordRealization(actor);
    var id = Utils.cleanString(transactionId);
    if (!id) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'ID transaksi wajib diisi.');
    }

    return Database.withLock(function () {
      var deleted = Database.deleteById(Schema.SHEETS.BUDGET_TRANSACTIONS, id);
      var summary = computeProgramBudgetSummary(deleted.program_id);

      AuditService.log(
        actor,
        'REALIZATION_DELETE',
        Schema.SHEETS.BUDGET_TRANSACTIONS,
        id,
        { program_id: deleted.program_id, amount: deleted.amount, description: deleted.description },
        ''
      );

      return {
        deleted: true,
        id: id,
        budget_summary: summary
      };
    });
  }

  function registerRoutes(router) {
    router.register('finance.reviewQueue', {
      isPublic: false,
      handler: function (payload, ctx) { return listReviewQueue(ctx.user, payload); }
    });
    router.register('finance.submitReview', {
      isPublic: false,
      handler: function (payload, ctx) { return submitReview(ctx.user, payload); }
    });
    router.register('finance.transactions.list', {
      isPublic: false,
      handler: function (payload, ctx) { return listTransactions(ctx.user, payload); }
    });
    router.register('finance.transactions.record', {
      isPublic: false,
      handler: function (payload, ctx) { return recordTransaction(ctx.user, payload); }
    });
    router.register('finance.transactions.update', {
      isPublic: false,
      handler: function (payload, ctx) { return updateTransaction(ctx.user, payload); }
    });
    router.register('finance.transactions.delete', {
      isPublic: false,
      handler: function (payload, ctx) { return deleteTransaction(ctx.user, payload.id || payload.transaction_id); }
    });
  }

  return {
    listReviewQueue: listReviewQueue,
    submitReview: submitReview,
    listTransactions: listTransactions,
    recordTransaction: recordTransaction,
    updateTransaction: updateTransaction,
    deleteTransaction: deleteTransaction,
    computeProgramBudgetSummary: computeProgramBudgetSummary,
    registerRoutes: registerRoutes
  };
})();
