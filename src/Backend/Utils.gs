/**
 * WorkPlan - Utilitas Umum Backend
 */
var Utils = (function () {
  /**
   * Menghasilkan ID unik dengan prefix entitas (contoh: PRG-20261218-a1b2c3d4).
   * @param {string} prefix
   * @returns {string}
   */
  function generateId(prefix) {
    var uuid = Utilities.getUuid().replace(/-/g, '').substring(0, 12).toUpperCase();
    return (prefix ? prefix + '-' : '') + uuid;
  }

  /**
   * Timestamp ISO-8601 berbasis server backend.
   * @returns {string}
   */
  function nowIso() {
    return Utilities.formatDate(new Date(), Config.TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");
  }

  /**
   * Sanitasi string sederhana.
   * @param {*} value
   * @returns {string}
   */
  function cleanString(value) {
    if (value === null || value === undefined) {
      return '';
    }
    return String(value).trim();
  }

  /**
   * Konversi ke angka valid atau default.
   * @param {*} value
   * @param {number=} fallback
   * @returns {number}
   */
  function toNumber(value, fallback) {
    var num = Number(value);
    return isNaN(num) ? (fallback !== undefined ? fallback : 0) : num;
  }

  /**
   * Konversi ke boolean dari nilai spreadsheet.
   * @param {*} value
   * @returns {boolean}
   */
  function toBoolean(value) {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
      var normalized = value.trim().toLowerCase();
      return normalized === 'true' || normalized === '1' || normalized === 'ya';
    }
    return Boolean(value);
  }

  return {
    generateId: generateId,
    nowIso: nowIso,
    cleanString: cleanString,
    toNumber: toNumber,
    toBoolean: toBoolean
  };
})();
