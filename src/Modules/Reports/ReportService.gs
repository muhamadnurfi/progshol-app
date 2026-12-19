/**
 * Progshol - Reports, Analytics & Export Service (Stage 12)
 *
 * Memenuhi PRD 4.9:
 * - Laporan Program Amal Solih (filter tahun, divisi, status, program)
 * - Laporan Anggaran (diajukan, disetujui, realisasi, sisa, per program & per divisi)
 * - Laporan Evaluasi (hasil, pencapaian target, kendala, rekomendasi perbaikan)
 * - Ekspor Excel (CSV UTF-8 BOM) & PDF (via Google Apps Script HtmlService/Blob + Drive Exports/)
 */
var ReportService = (function () {
  function requireReportAccess(actor) {
    Authorization.requirePermission(actor, 'reports.view_all');
  }

  function getFilteredPrograms(filters) {
    var f = filters || {};
    var rows = ProgramRepository.findAll({
      work_year_id: f.work_year_id,
      division_id: f.division_id,
      status: f.status,
      include_archived: f.include_archived !== false
    });
    if (f.program_id) {
      rows = rows.filter(function (p) { return p.id === f.program_id; });
    }
    return ProgramRepository.enrichProgramList(rows);
  }

  function generateProgramReport(actor, filters) {
    requireReportAccess(actor);
    var programs = getFilteredPrograms(filters);

    var byStatus = {};
    var byDivision = {};
    var completedCount = 0;

    for (var i = 0; i < programs.length; i++) {
      var p = programs[i];
      byStatus[p.status] = (byStatus[p.status] || 0) + 1;
      byDivision[p.division_name] = (byDivision[p.division_name] || 0) + 1;
      if (p.status === Config.PROGRAM_STATUS.SELESAI) completedCount++;
    }

    return {
      generated_at: Utils.nowIso(),
      filters: filters || {},
      summary: {
        total_programs: programs.length,
        completed_programs: completedCount,
        unfinished_programs: programs.length - completedCount,
        by_status: byStatus,
        by_division: byDivision
      },
      rows: programs
    };
  }

  function generateBudgetReport(actor, filters) {
    requireReportAccess(actor);
    var programs = getFilteredPrograms(filters);

    var sumProposed = 0;
    var sumApproved = 0;
    var sumRealized = 0;
    var divMap = {};

    for (var i = 0; i < programs.length; i++) {
      var p = programs[i];
      sumProposed += p.proposed_budget_total;
      sumApproved += p.approved_budget_total;
      sumRealized += p.total_realization;

      if (!divMap[p.division_id]) {
        divMap[p.division_id] = {
          division_id: p.division_id,
          division_name: p.division_name,
          program_count: 0,
          proposed_total: 0,
          approved_total: 0,
          realized_total: 0,
          remaining_total: 0
        };
      }
      var d = divMap[p.division_id];
      d.program_count++;
      d.proposed_total += p.proposed_budget_total;
      d.approved_total += p.approved_budget_total;
      d.realized_total += p.total_realization;
      d.remaining_total = Math.max(0, d.approved_total - d.realized_total);
    }

    var byDivision = Object.keys(divMap).map(function (k) { return divMap[k]; });

    return {
      generated_at: Utils.nowIso(),
      filters: filters || {},
      totals: {
        proposed_total: sumProposed,
        approved_total: sumApproved,
        realized_total: sumRealized,
        remaining_total: Math.max(0, sumApproved - sumRealized)
      },
      by_division: byDivision,
      rows: programs
    };
  }

  function generateEvaluationReport(actor, filters) {
    requireReportAccess(actor);
    var f = Object.assign({}, filters || {}, { status: Config.PROGRAM_STATUS.SELESAI });
    var finishedPrograms = getFilteredPrograms(f);
    var evaluations = Database.getAll(Schema.SHEETS.PROGRAM_EVALUATIONS);

    var evalByPrg = {};
    for (var i = 0; i < evaluations.length; i++) {
      evalByPrg[evaluations[i].program_id] = evaluations[i];
    }

    var evaluatedCount = 0;
    var rows = finishedPrograms.map(function (p) {
      var ev = evalByPrg[p.id] || null;
      var status = ev ? ev.evaluation_status : Config.EVALUATION_STATUS.BELUM;
      if (status === Config.EVALUATION_STATUS.SELESAI) evaluatedCount++;
      return {
        program_id: p.id,
        program_name: p.name,
        division_id: p.division_id,
        division_name: p.division_name,
        pic_name: p.pic_name,
        approved_budget_total: p.approved_budget_total,
        total_realization: p.total_realization,
        evaluation_status: status,
        execution_result: ev ? ev.execution_result : '',
        targets_achieved: ev ? ev.targets_achieved : '',
        targets_not_achieved: ev ? ev.targets_not_achieved : '',
        obstacles: ev ? ev.obstacles : '',
        recommendations: ev ? ev.recommendations : ''
      };
    });

    return {
      generated_at: Utils.nowIso(),
      filters: filters || {},
      summary: {
        total_finished: rows.length,
        evaluated_count: evaluatedCount,
        pending_evaluation_count: rows.length - evaluatedCount
      },
      rows: rows
    };
  }

  function csvEscape(val) {
    var str = val === null || val === undefined ? '' : String(val);
    // Cegah Excel CSV formula injection untuk sel yang diawali =, +, -, @
    if (/^[\s]*[=+\-@]/.test(str)) {
      str = "'" + str;
    }
    if (/[",\r\n]/.test(str)) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  }

  function buildTableData(reportType, actor, filters) {
    if (reportType === 'budgets') {
      var bRep = generateBudgetReport(actor, filters);
      return {
        title: 'Laporan Anggaran & Realisasi Progshol',
        headers: ['ID Program', 'Nama Program', 'Divisi', 'Status', 'Diajukan', 'Disetujui', 'Realisasi', 'Sisa'],
        rows: bRep.rows.map(function (p) {
          return [
            p.id,
            p.name,
            p.division_name,
            p.status,
            p.proposed_budget_total,
            p.approved_budget_total,
            p.total_realization,
            p.remaining_budget
          ];
        })
      };
    }

    if (reportType === 'evaluations') {
      var eRep = generateEvaluationReport(actor, filters);
      return {
        title: 'Laporan Evaluasi Program Amal Solih',
        headers: ['ID Program', 'Nama Program', 'Divisi', 'Status Evaluasi', 'Realisasi', 'Target Tercapai', 'Kendala', 'Rekomendasi'],
        rows: eRep.rows.map(function (r) {
          return [
            r.program_id,
            r.program_name,
            r.division_name,
            r.evaluation_status,
            r.total_realization,
            r.targets_achieved,
            r.obstacles,
            r.recommendations
          ];
        })
      };
    }

    var pRep = generateProgramReport(actor, filters);
    return {
      title: 'Laporan Program Amal Solih Progshol',
      headers: ['ID Program', 'Nama Program', 'Divisi', 'PIC Utama', 'Mulai', 'Selesai', 'Status', 'Progres (%)'],
      rows: pRep.rows.map(function (p) {
        return [
          p.id,
          p.name,
          p.division_name,
          p.pic_name,
          p.start_date,
          p.end_date,
          p.status,
          p.progress_percent
        ];
      })
    };
  }

  function htmlEscape(val) {
    return String(val === null || val === undefined ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function buildPrintableHtml(tableData) {
    var thead = '<tr>' + tableData.headers.map(function (h) { return '<th>' + htmlEscape(h) + '</th>'; }).join('') + '</tr>';
    var tbody = tableData.rows.map(function (r) {
      return '<tr>' + r.map(function (cell) { return '<td>' + htmlEscape(cell) + '</td>'; }).join('') + '</tr>';
    }).join('');

    return (
      '<!DOCTYPE html><html lang="id"><head><meta charset="UTF-8"><style>' +
      'body{font-family:Arial,sans-serif;font-size:11px;color:#123B36;}' +
      'h1{font-size:16px;margin:0 0 4px;}p{margin:0 0 12px;color:#52756e;}' +
      'table{width:100%;border-collapse:collapse;}th,td{border:1px solid #A9CDB8;padding:6px 8px;text-align:left;}' +
      'th{background:#123B36;color:#E4EEEA;}' +
      '</style></head><body>' +
      '<h1>' + htmlEscape(tableData.title) + '</h1>' +
      '<p>Dicetak pada: ' + htmlEscape(Utils.nowIso()) + '</p>' +
      '<table><thead>' + thead + '</thead><tbody>' + tbody + '</tbody></table>' +
      '</body></html>'
    );
  }

  function saveExportToDrive(blob) {
    var rootId = Config.getDriveRootFolderId();
    if (!rootId || typeof DriveApp === 'undefined') return null;
    var root = DriveApp.getFolderById(rootId);
    var iter = root.getFoldersByName('Exports');
    var folder = iter.hasNext() ? iter.next() : root.createFolder('Exports');
    var file = folder.createFile(blob);
    return {
      drive_file_id: file.getId(),
      drive_url: typeof file.getUrl === 'function' ? file.getUrl() : ''
    };
  }

  /**
   * Mengekspor laporan ke format CSV (Excel) atau PDF.
   * @param {Object} actor
   * @param {Object} payload { report_type: 'programs'|'budgets'|'evaluations', format: 'csv'|'pdf', filters?, save_to_drive?: boolean }
   * @returns {Object}
   */
  function exportReport(actor, payload) {
    requireReportAccess(actor);
    var data = payload || {};
    var reportType = Utils.cleanString(data.report_type) || 'programs';
    var format = Utils.cleanString(data.format).toLowerCase() || 'csv';

    if (['programs', 'budgets', 'evaluations'].indexOf(reportType) === -1) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Tipe laporan tidak valid.');
    }
    if (['csv', 'pdf'].indexOf(format) === -1) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Format ekspor harus csv atau pdf.');
    }

    var tableData = buildTableData(reportType, actor, data.filters || {});
    var stamp = Utilities.formatDate(new Date(), Config.TIMEZONE, 'yyyyMMdd_HHmmss');
    var baseName = 'Laporan_Progshol_' + reportType + '_' + stamp;
    var result;

    if (format === 'csv') {
      var lines = [tableData.headers.map(csvEscape).join(',')];
      for (var i = 0; i < tableData.rows.length; i++) {
        lines.push(tableData.rows[i].map(csvEscape).join(','));
      }
      var csvContent = '\uFEFF' + lines.join('\r\n');
      var fileName = baseName + '.csv';
      var driveMeta = data.save_to_drive
        ? saveExportToDrive(Utilities.newBlob(csvContent, 'text/csv', fileName))
        : null;
      result = {
        format: 'csv',
        file_name: fileName,
        mime_type: 'text/csv;charset=utf-8',
        content: csvContent,
        row_count: tableData.rows.length,
        drive: driveMeta
      };
    } else {
      var html = buildPrintableHtml(tableData);
      var pdfName = baseName + '.pdf';
      var htmlBlob = Utilities.newBlob(html, 'text/html', baseName + '.html');
      var pdfBlob = htmlBlob.getAs('application/pdf');
      pdfBlob.setName(pdfName);
      var pdfDrive = data.save_to_drive ? saveExportToDrive(pdfBlob) : null;
      result = {
        format: 'pdf',
        file_name: pdfName,
        mime_type: 'application/pdf',
        base64_data: Utilities.base64Encode(pdfBlob.getBytes()),
        row_count: tableData.rows.length,
        drive: pdfDrive
      };
    }

    AuditService.log(actor, 'REPORT_EXPORT', 'reports', reportType, '', {
      format: format,
      file_name: result.file_name,
      row_count: result.row_count
    });

    return result;
  }

  function registerRoutes(router) {
    router.register('reports.programs', {
      isPublic: false,
      handler: function (payload, ctx) { return generateProgramReport(ctx.user, payload); }
    });
    router.register('reports.budgets', {
      isPublic: false,
      handler: function (payload, ctx) { return generateBudgetReport(ctx.user, payload); }
    });
    router.register('reports.evaluations', {
      isPublic: false,
      handler: function (payload, ctx) { return generateEvaluationReport(ctx.user, payload); }
    });
    router.register('reports.export', {
      isPublic: false,
      handler: function (payload, ctx) { return exportReport(ctx.user, payload); }
    });
  }

  return {
    generateProgramReport: generateProgramReport,
    generateBudgetReport: generateBudgetReport,
    generateEvaluationReport: generateEvaluationReport,
    exportReport: exportReport,
    registerRoutes: registerRoutes
  };
})();
