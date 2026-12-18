/**
 * WorkPlan - Authentication Service (Stage 4)
 *
 * Model autentikasi: Login email & password (custom auth + session token)
 * untuk deployment Web App "Execute as: Me" & "Who has access: Anyone".
 */
var Auth = (function () {
  function notImplemented() {
    throw new Error('Auth module akan diimplementasikan pada Stage 4.');
  }

  return {
    login: notImplemented,
    logout: notImplemented,
    verifySession: notImplemented,
    changePassword: notImplemented
  };
})();
