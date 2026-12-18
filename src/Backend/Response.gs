/**
 * WorkPlan - Standard API Response Builder
 */
var Response = (function () {
  function ok(data, meta) {
    return {
      ok: true,
      data: data !== undefined ? data : null,
      error: null,
      meta: meta || {}
    };
  }

  function fail(code, message, details) {
    return {
      ok: false,
      data: null,
      error: {
        code: code || 'ERROR',
        message: message || 'Permintaan gagal diproses.',
        details: details || null
      },
      meta: {}
    };
  }

  return {
    ok: ok,
    fail: fail
  };
})();
