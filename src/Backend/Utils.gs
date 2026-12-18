/**
 * Progshol - Utilitas Umum Backend & Password Hashing
 */
var Utils = (function () {
  // 50 putaran SHA-256 + per-user salt + server pepper: cepat di V8 GAS (~50-80ms) namun tetap kuat.
  // Hash lama (mis. sha256$1000$...) tetap didukung penuh lewat parseHashRounds() & otomatis di-upgrade saat login.
  var HASH_ROUNDS = 50;

  /**
   * Menghasilkan ID unik dengan prefix entitas (contoh: PRG-A1B2C3D4E5F6).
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

  /**
   * Konversi byte array signed Apps Script (-128..127) ke hex string.
   * @param {number[]} bytes
   * @returns {string}
   */
  function bytesToHex(bytes) {
    var hex = [];
    for (var i = 0; i < bytes.length; i++) {
      var b = bytes[i] < 0 ? bytes[i] + 256 : bytes[i];
      var h = b.toString(16);
      hex.push(h.length === 1 ? '0' + h : h);
    }
    return hex.join('');
  }

  /**
   * Menghasilkan random salt 32-hex per pengguna.
   * @returns {string}
   */
  function generateSalt() {
    return Utilities.getUuid().replace(/-/g, '');
  }

  /**
   * Menghasilkan hash password menggunakan SHA-256 berlapis + salt + pepper.
   * @param {string} password
   * @param {string} salt
   * @param {string=} pepper
   * @param {number=} roundsOverride
   * @returns {string}
   */
  function hashPassword(password, salt, pepper, roundsOverride) {
    var rounds = roundsOverride && roundsOverride > 0 ? Math.floor(roundsOverride) : HASH_ROUNDS;
    var p = pepper !== undefined ? String(pepper) : Config.ensureAuthPepper();
    var current = String(password || '') + ':' + String(salt || '') + ':' + p;
    for (var i = 0; i < rounds; i++) {
      var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, current, Utilities.Charset.UTF_8);
      current = bytesToHex(digest);
    }
    return 'sha256$' + rounds + '$' + current;
  }

  function parseHashRounds(storedHash) {
    var match = /^sha256\$(\d+)\$/.exec(String(storedHash || ''));
    return match ? Number(match[1]) : HASH_ROUNDS;
  }

  function needsHashRehash(storedHash) {
    return parseHashRounds(storedHash) !== HASH_ROUNDS;
  }

  /**
   * Perbandingan string constant-time untuk verifikasi hash/token.
   * @param {string} a
   * @param {string} b
   * @returns {boolean}
   */
  function safeEqual(a, b) {
    var strA = String(a || '');
    var strB = String(b || '');
    if (strA.length !== strB.length) return false;
    var diff = 0;
    for (var i = 0; i < strA.length; i++) {
      diff |= strA.charCodeAt(i) ^ strB.charCodeAt(i);
    }
    return diff === 0;
  }

  /**
   * Verifikasi plaintext password terhadap salt dan stored hash (kompatibel lintas jumlah putaran).
   * @param {string} password
   * @param {string} salt
   * @param {string} expectedHash
   * @param {string=} pepper
   * @returns {boolean}
   */
  function verifyPassword(password, salt, expectedHash, pepper) {
    if (!password || !salt || !expectedHash) return false;
    var rounds = parseHashRounds(expectedHash);
    var computed = hashPassword(password, salt, pepper, rounds);
    return safeEqual(computed, expectedHash);
  }

  return {
    generateId: generateId,
    nowIso: nowIso,
    cleanString: cleanString,
    toNumber: toNumber,
    toBoolean: toBoolean,
    bytesToHex: bytesToHex,
    generateSalt: generateSalt,
    hashPassword: hashPassword,
    needsHashRehash: needsHashRehash,
    safeEqual: safeEqual,
    verifyPassword: verifyPassword
  };
})();
