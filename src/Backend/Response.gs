/**
 * Progshol - Standard API Response Builder & Error Codes
 */
var Response = (function () {
  var CODES = {
    VALIDATION_ERROR: 'VALIDATION_ERROR',
    UNAUTHORIZED: 'UNAUTHORIZED',
    FORBIDDEN: 'FORBIDDEN',
    NOT_FOUND: 'NOT_FOUND',
    CONFLICT: 'CONFLICT',
    LOCK_TIMEOUT: 'LOCK_TIMEOUT',
    NOT_IMPLEMENTED: 'NOT_IMPLEMENTED',
    INTERNAL_ERROR: 'INTERNAL_ERROR'
  };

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
        code: code || CODES.INTERNAL_ERROR,
        message: message || 'Permintaan gagal diproses.',
        details: details || null
      },
      meta: {}
    };
  }

  /**
   * Membuat Error terstruktur agar dapat ditangkap dan dipetakan rapi oleh apiDispatch.
   * @param {string} code
   * @param {string} message
   * @param {*=} details
   * @returns {Error}
   */
  function createError(code, message, details) {
    var err = new Error(message || 'Terjadi kesalahan.');
    err.code = code || CODES.INTERNAL_ERROR;
    err.details = details || null;
    return err;
  }

  return {
    CODES: CODES,
    ok: ok,
    fail: fail,
    createError: createError
  };
})();
