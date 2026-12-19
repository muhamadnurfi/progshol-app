/**
 * Progshol - Budget Management Service (Stage 8)
 *
 * Memenuhi PRD 4.5 & Aturan Bisnis:
 * - BR-09: Rincian anggaran per kebutuhan wajib
 * - BR-10: Total komponen & total anggaran dihitung otomatis di backend
 * - BR-13: Riwayat perubahan anggaran tersimpan berdasarkan budget_version
 */
var BudgetService = (function () {
  function getByProgramId(actor, programId) {
    Authorization.requireAuth(actor);
    var id = Utils.cleanString(programId);
    if (!id) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'ID program wajib diisi.');
    }

    var program = ProgramRepository.findById(id);
    if (!program) {
      throw Response.createError(Response.CODES.NOT_FOUND, 'Program "' + id + '" tidak ditemukan.');
    }
    Authorization.requireCanAccessProgram(actor, program);

    var allBudgets = Database.findWhere(Schema.SHEETS.PROGRAM_BUDGETS, { program_id: id });
    var transactions = Database.findWhere(Schema.SHEETS.BUDGET_TRANSACTIONS, { program_id: id });

    var realizedByItem = {};
    var totalRealization = 0;
    for (var t = 0; t < transactions.length; t++) {
      var amt = Utils.toNumber(transactions[t].amount, 0);
      totalRealization += amt;
      var itemId = transactions[t].budget_item_id;
      realizedByItem[itemId] = (realizedByItem[itemId] || 0) + amt;
    }

    var activeItems = [];
    var versionsMap = {};

    for (var i = 0; i < allBudgets.length; i++) {
      var b = allBudgets[i];
      var ver = Utils.toNumber(b.budget_version, 1);
      var total = Utils.toNumber(b.total_amount, 0);
      var itemReal = realizedByItem[b.id] || 0;
      var enriched = Object.assign({}, b, {
        budget_version: ver,
        quantity: Utils.toNumber(b.quantity, 0),
        unit_price: Utils.toNumber(b.unit_price, 0),
        total_amount: total,
        is_active: Utils.toBoolean(b.is_active),
        realized_amount: itemReal,
        remaining_amount: total - itemReal
      });

      if (!versionsMap[ver]) versionsMap[ver] = [];
      versionsMap[ver].push(enriched);

      if (enriched.is_active) {
        activeItems.push(enriched);
      }
    }

    var proposedTotal = Utils.toNumber(program.proposed_budget_total, 0);
    var approvedTotal = Utils.toNumber(program.approved_budget_total, 0);

    return {
      program_id: id,
      program_name: program.name,
      program_status: program.status,
      active_budget_version: Utils.toNumber(program.active_budget_version, 1),
      summary: {
        proposed_total: proposedTotal,
        approved_total: approvedTotal,
        total_realization: totalRealization,
        remaining_budget: approvedTotal > 0 ? approvedTotal - totalRealization : 0
      },
      active_items: activeItems,
      versions: versionsMap
    };
  }

  /**
   * Mengambil ringkasan anggaran seluruh program (sesuai scope role & filter tahun/divisi).
   * @param {Object} actor
   * @param {Object=} filters { work_year_id?: string, division_id?: string }
   * @returns {Object}
   */
  function getOverview(actor, filters) {
    Authorization.requireAuth(actor);
    var f = Object.assign({}, filters || {});
    if (actor.role_code === Config.ROLES.USER_DIVISI) {
      f.division_id = actor.division_id;
    }

    var programs = ProgramRepository.enrichProgramList(ProgramRepository.findAll(f));
    var totalProposed = 0;
    var totalApproved = 0;
    var totalRealized = 0;
    var byDivisionMap = {};

    for (var i = 0; i < programs.length; i++) {
      var p = programs[i];
      totalProposed += p.proposed_budget_total;
      totalApproved += p.approved_budget_total;
      totalRealized += p.total_realization;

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
      var d = byDivisionMap[p.division_id];
      d.program_count++;
      d.proposed_total += p.proposed_budget_total;
      d.approved_total += p.approved_budget_total;
      d.realized_total += p.total_realization;
      d.remaining_total = Math.max(0, d.approved_total - d.realized_total);
    }

    var byDivision = Object.keys(byDivisionMap).map(function (k) {
      return byDivisionMap[k];
    });

    return {
      totals: {
        proposed_total: totalProposed,
        approved_total: totalApproved,
        realized_total: totalRealized,
        remaining_total: Math.max(0, totalApproved - totalRealized)
      },
      by_division: byDivision,
      programs: programs
    };
  }

  /**
   * Memperbarui komponen anggaran secara langsung HANYA untuk program Draft atau Revisi.
   * Untuk program Disetujui/Berlangsung, wajib memakai alur BudgetRevisionService (BR-11).
   * @param {Object} actor
   * @param {Object} payload { program_id: string, items: Array }
   * @returns {Object}
   */
  function updateDraftBudgets(actor, payload) {
    Authorization.requireAuth(actor);
    var data = payload || {};
    var programId = Utils.cleanString(data.program_id || data.id);
    if (!programId) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'ID program wajib diisi.');
    }

    var validated = ProgramValidation.validateBudgetItems(data.items || data.budgets, true);

    Database.withLock(function () {
      var program = ProgramRepository.findById(programId, { bypassCache: true });
      if (!program) {
        throw Response.createError(Response.CODES.NOT_FOUND, 'Program "' + programId + '" tidak ditemukan.');
      }

      Authorization.requireCanManageProgram(actor, program);
      ProgramValidation.requireEditableStatus(program);

      var prevTotal = Utils.toNumber(program.proposed_budget_total, 0);
      ProgramRepository.replaceInitialBudgets(programId, validated.items);
      Database.updateById(Schema.SHEETS.PROGRAMS, programId, {
        proposed_budget_total: validated.total
      });
      AuditService.log(
        actor,
        'BUDGET_UPDATE',
        Schema.SHEETS.PROGRAMS,
        programId,
        { proposed_budget_total: prevTotal },
        { proposed_budget_total: validated.total, item_count: validated.items.length }
      );
    });

    return getByProgramId(actor, programId);
  }

  function registerRoutes(router) {
    router.register('budgets.overview', {
      isPublic: false,
      handler: function (payload, ctx) { return getOverview(ctx.user, payload); }
    });
    router.register('budgets.byProgram', {
      isPublic: false,
      handler: function (payload, ctx) { return getByProgramId(ctx.user, payload.program_id || payload.id); }
    });
    router.register('budgets.updateDraft', {
      isPublic: false,
      handler: function (payload, ctx) { return updateDraftBudgets(ctx.user, payload); }
    });
  }

  return {
    getByProgramId: getByProgramId,
    getOverview: getOverview,
    updateDraftBudgets: updateDraftBudgets,
    registerRoutes: registerRoutes
  };
})();
