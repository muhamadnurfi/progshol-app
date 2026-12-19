/**
 * Progshol - Program Repository (Stage 6)
 *
 * Akses data entitas `programs` beserta seluruh tabel relasinya:
 * supporting divisions, members, budgets, approvals, reviews, revisions,
 * transactions, progress, evaluations, dan attachments.
 */
var ProgramRepository = (function () {
  function findById(programId, options) {
    return Database.findById(Schema.SHEETS.PROGRAMS, programId, options);
  }

  function findAll(filters) {
    var f = filters || {};
    var rows = Database.getAll(Schema.SHEETS.PROGRAMS);
    var search = Utils.cleanString(f.search).toLowerCase();

    return rows.filter(function (p) {
      if (f.work_year_id && p.work_year_id !== f.work_year_id) return false;
      if (f.division_id && p.division_id !== f.division_id) return false;
      if (f.status && p.status !== f.status) return false;
      if (!f.include_archived && Utils.toBoolean(p.is_archived)) return false;
      if (search) {
        var hay = (p.id + ' ' + p.name + ' ' + p.pic_name + ' ' + p.description).toLowerCase();
        if (hay.indexOf(search) === -1) return false;
      }
      return true;
    });
  }

  function buildDivisionMap() {
    var map = {};
    var divs = UserRepository.getAllDivisions();
    for (var i = 0; i < divs.length; i++) {
      map[divs[i].id] = divs[i].name;
    }
    return map;
  }

  /**
   * Memperkaya daftar program secara batch (menghindari query N+1).
   * @param {Object[]} programs
   * @returns {Object[]}
   */
  function enrichProgramList(programs) {
    if (!programs.length) return [];

    var divMap = buildDivisionMap();
    var allSupport = Database.getAll(Schema.SHEETS.PROGRAM_SUPPORTING_DIVISIONS);
    var allBudgets = Database.getAll(Schema.SHEETS.PROGRAM_BUDGETS);
    var allTrx = Database.getAll(Schema.SHEETS.BUDGET_TRANSACTIONS);

    var supportByPrg = {};
    for (var i = 0; i < allSupport.length; i++) {
      var pid = allSupport[i].program_id;
      if (!supportByPrg[pid]) supportByPrg[pid] = [];
      supportByPrg[pid].push({
        division_id: allSupport[i].division_id,
        division_name: divMap[allSupport[i].division_id] || allSupport[i].division_id
      });
    }

    var budgetCountByPrg = {};
    for (var b = 0; b < allBudgets.length; b++) {
      if (!Utils.toBoolean(allBudgets[b].is_active)) continue;
      var bpid = allBudgets[b].program_id;
      budgetCountByPrg[bpid] = (budgetCountByPrg[bpid] || 0) + 1;
    }

    var realByPrg = {};
    for (var t = 0; t < allTrx.length; t++) {
      var tpid = allTrx[t].program_id;
      realByPrg[tpid] = (realByPrg[tpid] || 0) + Utils.toNumber(allTrx[t].amount, 0);
    }

    return programs.map(function (p) {
      var proposed = Utils.toNumber(p.proposed_budget_total, 0);
      var approved = Utils.toNumber(p.approved_budget_total, 0);
      var realized = realByPrg[p.id] || 0;
      return Object.assign({}, p, {
        progress_percent: Utils.toNumber(p.progress_percent, 0),
        proposed_budget_total: proposed,
        approved_budget_total: approved,
        active_budget_version: Utils.toNumber(p.active_budget_version, 1),
        is_archived: Utils.toBoolean(p.is_archived),
        division_name: divMap[p.division_id] || p.division_id,
        supporting_divisions: supportByPrg[p.id] || [],
        budget_item_count: budgetCountByPrg[p.id] || 0,
        total_realization: realized,
        remaining_budget: approved > 0 ? approved - realized : 0
      });
    });
  }

  /**
   * Mengambil seluruh detail program beserta seluruh entitas relasinya.
   * @param {string} programId
   * @returns {Object|null}
   */
  function getDetailBundle(programId) {
    var program = findById(programId);
    if (!program) return null;

    var divMap = buildDivisionMap();
    var supporting = Database.findWhere(Schema.SHEETS.PROGRAM_SUPPORTING_DIVISIONS, { program_id: programId }).map(function (s) {
      return Object.assign({}, s, { division_name: divMap[s.division_id] || s.division_id });
    });
    var members = Database.findWhere(Schema.SHEETS.PROGRAM_MEMBERS, { program_id: programId });
    var allBudgets = Database.findWhere(Schema.SHEETS.PROGRAM_BUDGETS, { program_id: programId });
    var activeBudgets = allBudgets.filter(function (b) { return Utils.toBoolean(b.is_active); });
    var approvals = Database.findWhere(Schema.SHEETS.PROGRAM_APPROVALS, { program_id: programId });
    var reviews = Database.findWhere(Schema.SHEETS.BUDGET_REVIEWS, { program_id: programId });
    var revisions = Database.findWhere(Schema.SHEETS.BUDGET_REVISIONS, { program_id: programId });
    var transactions = Database.findWhere(Schema.SHEETS.BUDGET_TRANSACTIONS, { program_id: programId });
    var progressLogs = Database.findWhere(Schema.SHEETS.PROGRAM_PROGRESS, { program_id: programId });
    var evaluation = Database.findOneWhere(Schema.SHEETS.PROGRAM_EVALUATIONS, { program_id: programId });
    var attachments = Database.findWhere(Schema.SHEETS.PROGRAM_ATTACHMENTS, { program_id: programId });

    var totalRealization = transactions.reduce(function (sum, t) {
      return sum + Utils.toNumber(t.amount, 0);
    }, 0);
    var approvedBudget = Utils.toNumber(program.approved_budget_total, 0);

    return Object.assign({}, program, {
      progress_percent: Utils.toNumber(program.progress_percent, 0),
      proposed_budget_total: Utils.toNumber(program.proposed_budget_total, 0),
      approved_budget_total: approvedBudget,
      active_budget_version: Utils.toNumber(program.active_budget_version, 1),
      is_archived: Utils.toBoolean(program.is_archived),
      division_name: divMap[program.division_id] || program.division_id,
      supporting_divisions: supporting,
      members: members,
      budgets: activeBudgets,
      budget_history: allBudgets,
      approvals: approvals,
      budget_reviews: reviews,
      budget_revisions: revisions,
      transactions: transactions,
      total_realization: totalRealization,
      remaining_budget: approvedBudget > 0 ? approvedBudget - totalRealization : 0,
      progress_logs: progressLogs,
      evaluation: evaluation,
      attachments: attachments
    });
  }

  function replaceSupportingDivisions(programId, divisionIds) {
    Database.deleteWhere(Schema.SHEETS.PROGRAM_SUPPORTING_DIVISIONS, { program_id: programId });
    if (!divisionIds || !divisionIds.length) return [];
    var rows = divisionIds.map(function (divId) {
      return { program_id: programId, division_id: divId };
    });
    return Database.insertMany(Schema.SHEETS.PROGRAM_SUPPORTING_DIVISIONS, rows);
  }

  function replaceMembers(programId, members) {
    Database.deleteWhere(Schema.SHEETS.PROGRAM_MEMBERS, { program_id: programId });
    if (!members || !members.length) return [];
    var rows = members.map(function (m) {
      return {
        program_id: programId,
        user_id: m.user_id || '',
        member_name: m.member_name,
        role_in_program: m.role_in_program || 'Anggota'
      };
    });
    return Database.insertMany(Schema.SHEETS.PROGRAM_MEMBERS, rows);
  }

  function replaceInitialBudgets(programId, items) {
    Database.deleteWhere(Schema.SHEETS.PROGRAM_BUDGETS, function (row) {
      return row.program_id === programId && Utils.toNumber(row.budget_version, 1) === 1;
    });
    if (!items || !items.length) return [];
    var rows = items.map(function (it) {
      return {
        program_id: programId,
        budget_version: 1,
        revision_id: '',
        item_name: it.item_name,
        description: it.description || '',
        quantity: it.quantity,
        unit: it.unit || 'paket',
        unit_price: it.unit_price,
        total_amount: it.total_amount,
        is_active: true
      };
    });
    return Database.insertMany(Schema.SHEETS.PROGRAM_BUDGETS, rows);
  }

  function deleteAllDraftChildren(programId) {
    Database.deleteWhere(Schema.SHEETS.PROGRAM_SUPPORTING_DIVISIONS, { program_id: programId });
    Database.deleteWhere(Schema.SHEETS.PROGRAM_MEMBERS, { program_id: programId });
    Database.deleteWhere(Schema.SHEETS.PROGRAM_BUDGETS, { program_id: programId });
    Database.deleteWhere(Schema.SHEETS.PROGRAM_ATTACHMENTS, { program_id: programId });
  }

  return {
    findById: findById,
    findAll: findAll,
    enrichProgramList: enrichProgramList,
    getDetailBundle: getDetailBundle,
    replaceSupportingDivisions: replaceSupportingDivisions,
    replaceMembers: replaceMembers,
    replaceInitialBudgets: replaceInitialBudgets,
    deleteAllDraftChildren: deleteAllDraftChildren
  };
})();
