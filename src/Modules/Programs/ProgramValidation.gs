/**
 * Progshol - Program Amal Solih Validation (Stage 6)
 *
 * Menegakkan aturan bisnis:
 * - BR-01: Satu divisi penanggung jawab utama
 * - BR-02: Divisi pendukung opsional (tidak termasuk divisi utama)
 * - BR-03: Satu PIC utama wajib
 * - BR-04: Anggota pelaksana opsional (banyak orang)
 * - BR-09: Rincian anggaran per kebutuhan wajib
 * - BR-10: Total komponen & total anggaran dihitung otomatis oleh backend
 * - BR-20: Terkait satu tahun kerja valid
 */
var ProgramValidation = (function () {
  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  function validateDateString(dateStr, fieldLabel) {
    var val = Utils.cleanString(dateStr);
    // Normalisasi ISO timestamp (mis. 2026-11-20T00:00:00.000Z) menjadi YYYY-MM-DD
    if (/^\d{4}-\d{2}-\d{2}T/.test(val)) {
      val = val.substring(0, 10);
    }
    if (!val || !DATE_RE.test(val)) {
      throw Response.createError(
        Response.CODES.VALIDATION_ERROR,
        fieldLabel + ' wajib menggunakan format YYYY-MM-DD.'
      );
    }
    return val;
  }

  function resolveAndValidateDivision(actor, requestedDivisionId) {
    if (actor.role_code === Config.ROLES.KEUANGAN) {
      throw Response.createError(
        Response.CODES.FORBIDDEN,
        'Divisi Keuangan tidak memiliki kewenangan membuat atau mengubah program.'
      );
    }

    var divId;
    if (actor.role_code === Config.ROLES.USER_DIVISI) {
      divId = Utils.cleanString(actor.division_id);
      if (requestedDivisionId && Utils.cleanString(requestedDivisionId) !== divId) {
        throw Response.createError(
          Response.CODES.FORBIDDEN,
          'User Divisi hanya dapat membuat program untuk divisinya sendiri (BR-01).'
        );
      }
    } else if (actor.role_code === Config.ROLES.KEIMAMAN) {
      divId = Config.DIVISIONS.KEIMAMAN;
      if (requestedDivisionId && Utils.cleanString(requestedDivisionId) !== divId) {
        throw Response.createError(
          Response.CODES.FORBIDDEN,
          'Keimaman hanya dapat mengajukan program milik divisi Keimaman sendiri.'
        );
      }
    } else {
      // ADMIN
      divId = Utils.cleanString(requestedDivisionId);
    }

    if (!divId) {
      throw Response.createError(
        Response.CODES.VALIDATION_ERROR,
        'Divisi penanggung jawab utama wajib dipilih (BR-01).'
      );
    }

    var div = UserRepository.getDivisionById(divId);
    if (!div || !Utils.toBoolean(div.is_active)) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Divisi penanggung jawab tidak ditemukan atau nonaktif.');
    }
    if (div.id === Config.DIVISIONS.KEUANGAN) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Divisi Keuangan bukan divisi pemilik program kerja.');
    }

    return div.id;
  }

  function resolveAndValidateWorkYear(requestedWorkYearId) {
    var wyId = Utils.cleanString(requestedWorkYearId);
    if (wyId) {
      var found = Database.findById(Schema.SHEETS.WORK_YEARS, wyId);
      if (!found) {
        throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Tahun kerja "' + wyId + '" tidak ditemukan (BR-20).');
      }
      return found.id;
    }

    var active = UserRepository.getActiveWorkYear();
    if (!active) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Belum ada tahun kerja aktif yang dikonfigurasi (BR-20).');
    }
    return active.id;
  }

  function validateSupportingDivisions(rawList, primaryDivisionId) {
    if (!Array.isArray(rawList) || !rawList.length) return [];
    var unique = [];
    var seen = {};
    for (var i = 0; i < rawList.length; i++) {
      var id = Utils.cleanString(rawList[i]);
      if (!id || id === primaryDivisionId || seen[id]) continue;
      var div = UserRepository.getDivisionById(id);
      if (!div) {
        throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Divisi pendukung "' + id + '" tidak ditemukan.');
      }
      seen[id] = true;
      unique.push(id);
    }
    return unique;
  }

  function normalizeMembers(rawList) {
    if (!Array.isArray(rawList) || !rawList.length) return [];
    var out = [];
    for (var i = 0; i < rawList.length; i++) {
      var item = rawList[i];
      if (typeof item === 'string') {
        var nm = Utils.cleanString(item);
        if (nm) out.push({ user_id: '', member_name: nm, role_in_program: 'Anggota' });
      } else if (item && typeof item === 'object') {
        var name = Utils.cleanString(item.member_name || item.name);
        if (name) {
          out.push({
            user_id: Utils.cleanString(item.user_id),
            member_name: name,
            role_in_program: Utils.cleanString(item.role_in_program || item.role) || 'Anggota'
          });
        }
      }
    }
    return out;
  }

  /**
   * Memvalidasi komponen anggaran & menghitung total otomatis di backend (BR-09 & BR-10).
   * @param {Array} rawItems
   * @param {boolean} requireAtLeastOne
   * @returns {{ items: Object[], total: number }}
   */
  function validateBudgetItems(rawItems, requireAtLeastOne) {
    var list = Array.isArray(rawItems) ? rawItems : [];
    var normalized = [];
    var grandTotal = 0;

    for (var i = 0; i < list.length; i++) {
      var row = list[i] || {};
      var itemName = Utils.cleanString(row.item_name || row.name);
      if (!itemName) {
        throw Response.createError(
          Response.CODES.VALIDATION_ERROR,
          'Nama kebutuhan pada komponen anggaran baris ke-' + (i + 1) + ' wajib diisi.'
        );
      }

      var qty = Utils.toNumber(row.quantity !== undefined ? row.quantity : row.qty, 0);
      var unitPrice = Utils.toNumber(row.unit_price !== undefined ? row.unit_price : row.unitPrice, -1);

      if (qty <= 0) {
        throw Response.createError(
          Response.CODES.VALIDATION_ERROR,
          'Kuantitas komponen "' + itemName + '" harus lebih besar dari 0.'
        );
      }
      if (unitPrice < 0) {
        throw Response.createError(
          Response.CODES.VALIDATION_ERROR,
          'Harga satuan komponen "' + itemName + '" tidak boleh negatif.'
        );
      }

      var totalAmount = Math.round(qty * unitPrice);
      grandTotal += totalAmount;

      normalized.push({
        item_name: itemName,
        description: Utils.cleanString(row.description),
        quantity: qty,
        unit: Utils.cleanString(row.unit) || 'paket',
        unit_price: unitPrice,
        total_amount: totalAmount
      });
    }

    if (requireAtLeastOne && normalized.length === 0) {
      throw Response.createError(
        Response.CODES.VALIDATION_ERROR,
        'Program wajib memiliki minimal 1 komponen rincian anggaran (BR-09).'
      );
    }

    return {
      items: normalized,
      total: grandTotal
    };
  }

  function validateProgramInput(payload, actor, options) {
    var data = payload || {};
    var opts = options || {};
    var submitNow = Boolean(data.submitNow || opts.requireBudgets);

    var name = Utils.cleanString(data.name);
    var description = Utils.cleanString(data.description);
    var picName = Utils.cleanString(data.pic_name || data.picName);

    if (!name) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Nama Program Amal Solih wajib diisi.');
    }
    if (!description) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Deskripsi program wajib diisi.');
    }
    if (!picName) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'PIC utama wajib diisi (BR-03).');
    }

    var startDate = validateDateString(data.start_date || data.startDate, 'Tanggal mulai');
    var endDate = validateDateString(data.end_date || data.endDate, 'Tanggal selesai');
    if (endDate < startDate) {
      throw Response.createError(
        Response.CODES.VALIDATION_ERROR,
        'Tanggal selesai tidak boleh lebih awal dari tanggal mulai.'
      );
    }

    var divisionId = resolveAndValidateDivision(actor, data.division_id || data.divisionId);
    var workYearId = resolveAndValidateWorkYear(data.work_year_id || data.workYearId);
    var supportingDivisions = validateSupportingDivisions(
      data.supporting_division_ids || data.supportingDivisionIds,
      divisionId
    );
    var members = normalizeMembers(data.members);
    var budgetResult = validateBudgetItems(data.budgets, submitNow);

    return {
      program: {
        work_year_id: workYearId,
        division_id: divisionId,
        name: name,
        description: description,
        objective: Utils.cleanString(data.objective),
        start_date: startDate,
        end_date: endDate,
        pic_user_id: Utils.cleanString(data.pic_user_id || data.picUserId),
        pic_name: picName,
        target_audience: Utils.cleanString(data.target_audience || data.targetAudience),
        expected_output: Utils.cleanString(data.expected_output || data.expectedOutput),
        proposed_budget_total: budgetResult.total
      },
      supportingDivisions: supportingDivisions,
      members: members,
      budgets: budgetResult.items,
      budgetTotal: budgetResult.total
    };
  }

  function requireEditableStatus(program) {
    if (
      program.status !== Config.PROGRAM_STATUS.DRAFT &&
      program.status !== Config.PROGRAM_STATUS.REVISI
    ) {
      throw Response.createError(
        Response.CODES.CONFLICT,
        'Program berstatus "' + program.status + '" tidak dapat diubah langsung. Perubahan hanya diizinkan pada status Draft atau Revisi.'
      );
    }
  }

  function requireDeletableStatus(program) {
    if (program.status !== Config.PROGRAM_STATUS.DRAFT) {
      throw Response.createError(
        Response.CODES.CONFLICT,
        'Hanya program berstatus Draft yang dapat dihapus.'
      );
    }
  }

  return {
    validateProgramInput: validateProgramInput,
    validateBudgetItems: validateBudgetItems,
    requireEditableStatus: requireEditableStatus,
    requireDeletableStatus: requireDeletableStatus
  };
})();
