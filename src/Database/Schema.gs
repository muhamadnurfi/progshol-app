/**
 * WorkPlan - Definisi Skema 19 Entitas Database Google Sheets (Stage 2)
 *
 * Merujuk PRD Bagian 10: setiap entitas disimpan pada sheet terpisah dengan primary ID unik.
 */
var Schema = (function () {
  var SHEETS = {
    USERS: 'users',
    ROLES: 'roles',
    PERMISSIONS: 'permissions',
    ROLE_PERMISSIONS: 'role_permissions',
    DIVISIONS: 'divisions',
    WORK_YEARS: 'work_years',
    PROGRAMS: 'programs',
    PROGRAM_SUPPORTING_DIVISIONS: 'program_supporting_divisions',
    PROGRAM_MEMBERS: 'program_members',
    PROGRAM_APPROVALS: 'program_approvals',
    PROGRAM_BUDGETS: 'program_budgets',
    BUDGET_REVISIONS: 'budget_revisions',
    BUDGET_REVISION_APPROVALS: 'budget_revision_approvals',
    BUDGET_TRANSACTIONS: 'budget_transactions',
    BUDGET_REVIEWS: 'budget_reviews',
    PROGRAM_PROGRESS: 'program_progress',
    PROGRAM_EVALUATIONS: 'program_evaluations',
    PROGRAM_ATTACHMENTS: 'program_attachments',
    AUDIT_LOGS: 'audit_logs'
  };

  // Definisi kolom detail setiap sheet akan dilengkapi pada Stage 2.
  var TABLES = {};

  return {
    SHEETS: SHEETS,
    TABLES: TABLES
  };
})();
