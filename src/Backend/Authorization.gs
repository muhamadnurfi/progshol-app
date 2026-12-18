/**
 * WorkPlan - Authorization / RBAC Service (Stage 4)
 *
 * Memvalidasi role, permission, kepemilikan divisi, dan aturan bisnis BR-06 / BR-19 di backend.
 */
var Authorization = (function () {
  function notImplemented() {
    throw new Error('Authorization module akan diimplementasikan pada Stage 4.');
  }

  return {
    requireRole: notImplemented,
    requirePermission: notImplemented,
    canAccessProgram: notImplemented,
    canApproveProgram: notImplemented
  };
})();
