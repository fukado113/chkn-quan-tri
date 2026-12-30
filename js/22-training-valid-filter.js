/* ==========================================================================
   22. LỌC MÔN HỌC CÒN HẠN (TAB 8) & ẨN MÔN HẾT HẠN KHI XUẤT EXCEL (v3.3.0)
       - Không sửa 1 byte nào của 11 tệp nghiệp vụ lõi (js/09, js/10...).
       - Bọc mỏng không xâm lấn:
         1) getRadarAllAlertRows & renderRadar: hỗ trợ thêm 2 chế độ
            'valid' (🟢 Còn hạn) và 'all_status' (📋 Tất cả trạng thái) cho
            bất kỳ 1 môn hoặc nhiều môn nào được chọn ở Tab 8.
         2) openHrExportCenterModal & exportFullXlsx: thêm tùy chọn
            "☑️ Ẩn các môn đã hết hạn khi xuất Excel" (lọc trên bản sao sạch,
            không ảnh hưởng dữ liệu gốc; sao lưu hệ thống vẫn giữ 100%).
   ========================================================================== */
'use strict';

const CHKN_HIDE_EXPIRED_XLSX_KEY = 'chkn.export_hide_expired.v1';

function isHideExpiredExcelEnabled() {
  try {
    return localStorage.getItem(CHKN_HIDE_EXPIRED_XLSX_KEY) === '1';
  } catch (_) {
    return false;
  }
}

function setHideExpiredExcelEnabled(enabled) {
  const on = !!enabled;
  try {
    localStorage.setItem(CHKN_HIDE_EXPIRED_XLSX_KEY, on ? '1' : '0');
  } catch (_) {}
  if (typeof document !== 'undefined') {
    ['chkHrExpHideExpired', 'chkModalExpHideExpired'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.checked = on;
    });
  }
  return on;
}

function filterExpiredTrainingsForExcel(list) {
  if (!Array.isArray(list)) return [];
  const evalItemFn = typeof evaluateTrainingItem === 'function' ? evaluateTrainingItem : null;
  const evalFn = typeof evaluateExpiry === 'function' ? evaluateExpiry : null;
  return list.map(r => {
    if (!r || typeof r !== 'object') return r;
    const clone = Object.assign({}, r);
    if (Array.isArray(r.trainings)) {
      clone.trainings = r.trainings.filter(t => {
        if (!t) return false;
        const ev = evalItemFn ? evalItemFn(t) : (evalFn ? evalFn(t.daoTaoLai) : null);
        return !ev || ev.status !== 'expired';
      });
    }
    return clone;
  });
}

function buildRadarRowsForExtendedStatus(statusMode, teamFilter) {
  const rows = [];
  const tf = String(teamFilter || 'all');
  const normFn = typeof norm === 'function'
    ? norm
    : s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const evalItemFn = typeof evaluateTrainingItem === 'function' ? evaluateTrainingItem : null;
  const evalFn = typeof evaluateExpiry === 'function' ? evaluateExpiry : () => ({ status: 'untrained', label: 'Chưa ĐT' });
  const cleanDateFn = typeof cleanDirtyDateStr === 'function' ? cleanDirtyDateStr : s => String(s || '').trim();
  const srcRecords = typeof records !== 'undefined' && Array.isArray(records) ? records : [];

  const matchesStatus = st => {
    if (statusMode === 'valid') return st === 'valid';
    if (statusMode === 'all_status') {
      return st === 'valid' || st === 'soon' || st === 'expired' || st === 'untrained';
    }
    return false;
  };

  const normTeamKey = r => {
    const t = String((r && r.toTruc) || '').trim();
    const m = t.match(/([1-4])/);
    if (m) return m[1];
    if (/hành\s*chính|\bhc\b/i.test(t)) return '5';
    return '0';
  };

  srcRecords.forEach(r => {
    if (!r) return;
    const rTeamKey = normTeamKey(r);
    if (tf !== 'all' && rTeamKey !== tf) return;

    if (r.giayPhepKTVHTB && !normFn(r.giayPhepKTVHTB).includes('khong can')) {
      const expMatch = r.giayPhepKTVHTB.match(/hết hạn:\s*([^\|\n]+)/i);
      if (expMatch) {
        const ev = evalFn(expMatch[1]);
        if (matchesStatus(ev.status)) {
          rows.push({
            ev,
            r,
            teamLabel: r.toTruc || '',
            subjectKey: 'ktvhtb',
            subjectStt: 999,
            subject: 'Giấy phép, năng định KTVHTB',
            year: '-',
            retrain: cleanDateFn(expMatch[1]),
            canCu: r.giayPhepKTVHTB
          });
        }
      }
    }

    (r.trainings || []).forEach(t => {
      if (!t) return;
      const ev = evalItemFn ? evalItemFn(t) : evalFn(t.daoTaoLai);
      if (matchesStatus(ev.status)) {
        rows.push({
          ev,
          r,
          teamLabel: r.toTruc || '',
          subjectKey: 'sub_' + t.stt,
          subjectStt: Number(t.stt) || 0,
          subject: t.chuyenDe,
          year: t.namHoc,
          retrain: t.daoTaoLai,
          canCu: t.canCu
        });
      }
    });
  });

  return rows;
}

function injectHideExpiredCheckboxInExportCenter() {
  if (typeof document === 'undefined') return;
  const grid = document.querySelector('#modalWrap .export-choice-grid');
  if (!grid || document.getElementById('chkHrExpHideExpired')) return;

  const box = document.createElement('label');
  box.style.cssText = 'display:flex;align-items:flex-start;gap:8px;padding:9px 11px;border-radius:10px;background:var(--sf-2);border:1px solid var(--ln);cursor:pointer;font-size:12.5px;line-height:1.4';
  box.innerHTML = `
    <input type="checkbox" id="chkHrExpHideExpired" ${isHideExpiredExcelEnabled() ? 'checked' : ''} onchange="setHideExpiredExcelEnabled(this.checked)" style="width:auto;margin-top:2px;accent-color:var(--teal)" />
    <span><b>🟢 Ẩn các môn đã hết hạn khi xuất Excel</b> <span class="muted">(chỉ ẩn trên file Excel xuất ra, dữ liệu gốc trong ứng dụng giữ nguyên 100%)</span></span>
  `;
  grid.parentNode.insertBefore(box, grid);
}

function installTrainingValidFilterHooks() {
  const g = typeof globalThis !== 'undefined' ? globalThis : window;
  if (!g || g.__chknTrainingValidFilterHooked) return;

  // 1. Bọc getRadarAllAlertRows để hỗ trợ 'valid' & 'all_status'
  if (typeof g.getRadarAllAlertRows === 'function') {
    const origGetRadar = g.getRadarAllAlertRows;
    g.getRadarAllAlertRows = function wrappedGetRadarAllAlertRows(statusMode, teamFilter) {
      if (statusMode === 'valid' || statusMode === 'all_status') {
        return buildRadarRowsForExtendedStatus(statusMode, teamFilter);
      }
      return origGetRadar.apply(this, arguments);
    };
  }

  // 2. Bọc renderRadar để tiêu đề cột chế độ Gom theo Nhân sự hiển thị đúng ngữ cảnh 'Còn hạn'
  if (typeof g.renderRadar === 'function') {
    const origRenderRadar = g.renderRadar;
    g.renderRadar = function wrappedRenderRadar(filterMode) {
      const res = origRenderRadar.apply(this, arguments);
      try {
        if (typeof document !== 'undefined' && typeof radarState !== 'undefined' && radarState && radarState.groupMode === 'person') {
          const thLast = document.querySelector('#radarTableHead tr th:last-child');
          if (thLast) {
            if (radarState.statusMode === 'valid') thLast.textContent = 'Danh sách môn đang còn hạn';
            else if (radarState.statusMode === 'all_status') thLast.textContent = 'Danh sách môn đào tạo';
          }
        }
      } catch (_) {}
      return res;
    };
  }

  // 3. Bọc openHrExportCenterModal để gắn ô tick "Ẩn các môn đã hết hạn khi xuất Excel"
  if (typeof g.openHrExportCenterModal === 'function') {
    const origOpenExp = g.openHrExportCenterModal;
    g.openHrExportCenterModal = function wrappedOpenHrExportCenterModal() {
      const res = origOpenExp.apply(this, arguments);
      injectHideExpiredCheckboxInExportCenter();
      return res;
    };
  }

  // 4. Bọc exportFullXlsx để ẩn môn hết hạn khi xuất (ưu tiên truyền cờ hideExpired xuống js/09c tránh mất môn trước ensureRecordShape)
  if (typeof g.exportFullXlsx === 'function') {
    const origExportFullXlsx = g.exportFullXlsx;
    g.exportFullXlsx = async function wrappedExportFullXlsx(isBackup = false, customList = null, scopeLabel = '', opts = null) {
      if (!isBackup && isHideExpiredExcelEnabled()) {
        const baseList = Array.isArray(customList)
          ? customList
          : (typeof records !== 'undefined' && Array.isArray(records) ? records : []);
        const nextLabel = scopeLabel ? `${scopeLabel}_AnMonHetHan` : 'AnMonHetHan';
        if (origExportFullXlsx._supportsHideExpiredOpt) {
          return origExportFullXlsx.call(this, false, baseList, nextLabel, { ...(opts || {}), hideExpired: true });
        }
        const cleanedList = filterExpiredTrainingsForExcel(baseList);
        return origExportFullXlsx.call(this, false, cleanedList, nextLabel);
      }
      return origExportFullXlsx.apply(this, arguments);
    };
  }

  // Đồng bộ trạng thái checkbox ở #editModal lúc khởi động
  if (typeof document !== 'undefined') {
    const modalChk = document.getElementById('chkModalExpHideExpired');
    if (modalChk) modalChk.checked = isHideExpiredExcelEnabled();
  }

  g.__chknTrainingValidFilterHooked = true;
}

if (typeof document !== 'undefined') {
  installTrainingValidFilterHooks();
}
