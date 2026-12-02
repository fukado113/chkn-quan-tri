/* ==========================================================================
   17. SỔ TỔNG KẾT PHÉP NĂM & TRỰC TĂNG CƯỜNG — PHÂN HỆ TÁCH RIÊNG (TAB 11)
       - Lưu trữ độc lập tại localStorage key riêng (chkn.annual_ledger.v1),
         tách biệt khỏi state.leaves / state.schedDays theo tháng để sang tháng mới
         không bao giờ bị mất số liệu các tháng trước trong năm.
       - Tự động thu thập từ 2 nguồn (chống trùng tuyệt đối):
         1) Lịch trực & Nghỉ phép đang có trên App (Tab 1, 2, 3)
         2) File Lịch trực tải lên từ ngoài (.xlsx / .xls / .docx / .csv)
       - Có mục sao lưu & khôi phục riêng theo từng năm (.json) + Xuất Excel 3 Sheet.
   ========================================================================== */
'use strict';

const ANNUAL_LEDGER_KEY = 'chkn.annual_ledger.v1';

let annualLedger = {
  version: 1,
  leaveEntries: [], // { id, year, date, pid, mnv, name, team, code, doc, source }
  otEntries: [],    // { id, year, date, shift, rName, rMnv, rTeam, aName, why, source }
  quotaByKey: {}    // normName -> number (default 12)
};

let annualSelectedYear = new Date().getFullYear();
let annualSubTab = 'leave'; // leave | ot | backup
let annualSearchText = '';
let annualTeamFilter = 'all';

function anNorm(s) {
  return String(s ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function anClean(s) {
  return String(s ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function anFmtDM(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  return m ? `${m[3]}/${m[2]}` : String(iso || '');
}

function anFmtDMY(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || '');
}

function anExpandDates(fromIso, toIso) {
  const f = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(fromIso || ''));
  const t = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(toIso || fromIso || ''));
  if (!f || !t) return [];
  const start = Date.UTC(+f[1], +f[2] - 1, +f[3]);
  const end = Date.UTC(+t[1], +t[2] - 1, +t[3]);
  if (end < start) return [];
  const out = [];
  const maxDays = 120;
  for (let ts = start, n = 0; ts <= end && n < maxDays; ts += 86400000, n++) {
    const d = new Date(ts);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    out.push(`${y}-${m}-${day}`);
  }
  return out;
}

function anGroupConsecutiveDates(isoList) {
  const uniq = Array.from(new Set(isoList.filter(Boolean))).sort();
  if (!uniq.length) return [];
  const ranges = [];
  let s = uniq[0], prev = uniq[0], cnt = 1;
  const toUtc = iso => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : 0;
  };
  for (let i = 1; i < uniq.length; i++) {
    const cur = uniq[i];
    if (toUtc(cur) - toUtc(prev) === 86400000) {
      prev = cur;
      cnt++;
    } else {
      ranges.push({ from: s, to: prev, days: cnt });
      s = cur; prev = cur; cnt = 1;
    }
  }
  ranges.push({ from: s, to: prev, days: cnt });
  return ranges;
}

function anFormatRangesText(isoList) {
  const ranges = anGroupConsecutiveDates(isoList);
  return ranges.map(r => r.days > 1 ? `${anFmtDM(r.from)}–${anFmtDM(r.to)} (${r.days}n)` : `${anFmtDM(r.from)}`).join(', ');
}

function loadAnnualLedger() {
  try {
    const raw = JSON.parse(localStorage.getItem(ANNUAL_LEDGER_KEY) || 'null');
    if (raw && typeof raw === 'object') {
      annualLedger = {
        version: 1,
        leaveEntries: Array.isArray(raw.leaveEntries) ? raw.leaveEntries : [],
        otEntries: Array.isArray(raw.otEntries) ? raw.otEntries : [],
        quotaByKey: (raw.quotaByKey && typeof raw.quotaByKey === 'object') ? raw.quotaByKey : {}
      };
    }
  } catch (_) {}
}

function saveAnnualLedger() {
  try {
    localStorage.setItem(ANNUAL_LEDGER_KEY, JSON.stringify(annualLedger));
  } catch (e) {
    if (typeof showToast === 'function') showToast('⚠️ Lỗi lưu Sổ Tổng kết Năm: ' + (e.message || e), 'err');
  }
  updateAnnualTabBadge();
}

function updateAnnualTabBadge() {
  const b = document.getElementById('bdgAnnual');
  if (!b) return;
  const lvCnt = annualLedger.leaveEntries.filter(x => Number(x.year) === Number(annualSelectedYear)).length;
  const otCnt = annualLedger.otEntries.filter(x => Number(x.year) === Number(annualSelectedYear)).length;
  b.textContent = `${lvCnt}P · ${otCnt}TC`;
}

function anLeaveKey(e) {
  return `${e.year}|${anNorm(e.name)}|${e.date}|${String(e.code || 'F').toUpperCase()}`;
}

function anOtKey(e) {
  return `${e.year}|${e.date}|${anNorm(e.shift)}|${anNorm(e.rName)}|${anNorm(e.aName || '')}`;
}

function mergeIntoAnnualLedger(newLeaves, newOts) {
  const lvSet = new Set(annualLedger.leaveEntries.map(anLeaveKey));
  const otSet = new Set(annualLedger.otEntries.map(anOtKey));
  let addedLv = 0, addedOt = 0;

  for (const lv of newLeaves) {
    if (!lv || !lv.date || !lv.name) continue;
    const year = Number(String(lv.date).slice(0, 4)) || annualSelectedYear;
    const item = {
      id: 'alv_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
      year,
      date: lv.date,
      pid: lv.pid || '',
      mnv: anClean(lv.mnv || ''),
      name: anClean(lv.name),
      team: Number(lv.team) || 0,
      code: String(lv.code || 'F').trim().toUpperCase(),
      doc: anClean(lv.doc || ''),
      source: anClean(lv.source || 'Lịch trực App')
    };
    const k = anLeaveKey(item);
    if (!lvSet.has(k)) {
      lvSet.add(k);
      annualLedger.leaveEntries.push(item);
      addedLv++;
    }
  }

  for (const ot of newOts) {
    if (!ot || !ot.date || !ot.rName) continue;
    const year = Number(String(ot.date).slice(0, 4)) || annualSelectedYear;
    const item = {
      id: 'aot_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
      year,
      date: ot.date,
      shift: anClean(ot.shift || 'Ngày'),
      rName: anClean(ot.rName),
      rMnv: anClean(ot.rMnv || ''),
      rTeam: Number(ot.rTeam) || 0,
      aName: anClean(ot.aName || ''),
      why: anClean(ot.why || ''),
      source: anClean(ot.source || 'Lịch trực App')
    };
    const k = anOtKey(item);
    if (!otSet.has(k)) {
      otSet.add(k);
      annualLedger.otEntries.push(item);
      addedOt++;
    }
  }

  if (addedLv || addedOt) {
    annualLedger.leaveEntries.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name, 'vi'));
    annualLedger.otEntries.sort((a, b) => a.date.localeCompare(b.date) || a.shift.localeCompare(b.shift, 'vi'));
    saveAnnualLedger();
  }
  return { addedLv, addedOt };
}

function captureCurrentScheduleToAnnualLedger() {
  const staffMap = new Map();
  if (typeof state !== 'undefined' && Array.isArray(state.staff)) {
    state.staff.forEach(p => staffMap.set(p.id, p));
  }

  const newLeaves = [];
  if (typeof state !== 'undefined' && Array.isArray(state.leaves)) {
    for (const lv of state.leaves) {
      const p = staffMap.get(lv.pid);
      if (!p || !p.name) continue;
      const dates = anExpandDates(lv.from, lv.to);
      for (const iso of dates) {
        newLeaves.push({
          date: iso,
          pid: p.id,
          mnv: p.code || '',
          name: p.name,
          team: p.team || 0,
          code: lv.code || 'F',
          doc: lv.doc || '',
          source: 'Lịch trực trên App'
        });
      }
    }
  }

  const newOts = [];
  if (typeof state !== 'undefined' && state.schedDays && typeof state.schedDays === 'object') {
    for (const [iso, day] of Object.entries(state.schedDays)) {
      if (!day || !Array.isArray(day.shifts)) continue;
      for (const sh of day.shifts) {
        const shiftName = sh.name || (sh.idx === 1 ? 'Đêm' : 'Ngày');
        for (const s of (sh.subs || [])) {
          const rp = staffMap.get(s.rPid);
          if (!rp || !rp.name) continue;
          const ap = staffMap.get(s.aPid);
          newOts.push({
            date: iso,
            shift: shiftName,
            rName: rp.name,
            rMnv: rp.code || '',
            rTeam: rp.team || 0,
            aName: ap ? ap.name : '',
            why: s.why || '',
            source: 'Lịch trực trên App'
          });
        }
      }
    }
  }

  if (!newLeaves.length && !newOts.length) {
    if (typeof showToast === 'function') showToast('Hiện chưa có dữ liệu Phép hoặc Tăng cường trên Lịch trực (Tab 1–2) để chốt.', 'warn');
    return { addedLv: 0, addedOt: 0 };
  }

  // Tự chuyển năm đang xem sang năm của dữ liệu vừa chốt nếu khác
  const sampleDate = (newLeaves[0] && newLeaves[0].date) || (newOts[0] && newOts[0].date);
  if (sampleDate) annualSelectedYear = Number(sampleDate.slice(0, 4)) || annualSelectedYear;

  const { addedLv, addedOt } = mergeIntoAnnualLedger(newLeaves, newOts);
  renderAnnualTab();
  if (typeof showToast === 'function') {
    if (addedLv || addedOt) {
      showToast(`📌 Đã chốt vào Sổ Năm ${annualSelectedYear}: +${addedLv} ngày nghỉ phép, +${addedOt} lượt trực tăng cường!`, 'ok');
    } else {
      showToast(`ℹ️ Toàn bộ dữ liệu Phép & Tăng cường hiện tại đã có sẵn trong Sổ Năm ${annualSelectedYear} (không ghi trùng).`, 'ok');
    }
  }
  return { addedLv, addedOt };
}

async function importExternalScheduleToAnnualLedger(file) {
  if (!file) return;
  if (typeof parseExternalScheduleDoc !== 'function') {
    alert('Không tìm thấy bộ đọc file lịch trực (parseExternalScheduleDoc).');
    return;
  }
  try {
    const parsed = await parseExternalScheduleDoc(file);
    if (!parsed || !Array.isArray(parsed.days) || !parsed.days.length) {
      alert('Không đọc được ngày lịch trực nào từ tệp này. Hãy kiểm tra định dạng bảng lịch trực.');
      return;
    }

    const staffByNorm = new Map();
    if (typeof state !== 'undefined' && Array.isArray(state.staff)) {
      state.staff.forEach(p => { if (p && p.name) staffByNorm.set(anNorm(p.name), p); });
    }
    const resolvePerson = rawName => {
      const n = anNorm(rawName);
      if (staffByNorm.has(n)) return staffByNorm.get(n);
      for (const [k, p] of staffByNorm.entries()) {
        if (k.endsWith(' ' + n) || n.endsWith(' ' + k)) return p;
      }
      return null;
    };

    const newLeaves = [];
    const newOts = [];
    const srcLabel = `File: ${file.name}`;

    for (const d of parsed.days) {
      if (!d || !d.iso) continue;
      // 1. Trích xuất phép từ cột Khác / Ghi chú
      if (typeof parseLeaveNoteEntries === 'function' && d.khac) {
        const lvs = parseLeaveNoteEntries(d.khac) || [];
        for (const lv of lvs) {
          const p = lv.pid && typeof state !== 'undefined' ? (state.staff.find(x => x.id === lv.pid) || resolvePerson(lv.name)) : resolvePerson(lv.name);
          const nm = p ? p.name : anClean(lv.name || '');
          if (!nm) continue;
          newLeaves.push({
            date: d.iso,
            pid: p ? p.id : '',
            mnv: p ? (p.code || '') : '',
            name: nm,
            team: p ? (p.team || 0) : 0,
            code: lv.code || 'F',
            doc: lv.doc || '',
            source: srcLabel
          });
        }
      }

      // 2. Trích xuất người trực tăng cường (TC) từ Ca Ngày & Ca Đêm
      const scanShift = (cellText, shiftName) => {
        if (!cellText || typeof parseShiftCellEntries !== 'function') return;
        const entries = parseShiftCellEntries(cellText) || [];
        for (const en of entries) {
          if (!en || !en.isSub) continue;
          const p = en.pid && typeof state !== 'undefined' ? (state.staff.find(x => x.id === en.pid) || resolvePerson(en.name)) : resolvePerson(en.name);
          const nm = p ? p.name : anClean(en.name || '');
          if (!nm) continue;
          newOts.push({
            date: d.iso,
            shift: shiftName,
            rName: nm,
            rMnv: p ? (p.code || '') : '',
            rTeam: p ? (p.team || 0) : 0,
            aName: anClean(en.replacesName || ''),
            why: 'Tăng cường (từ lịch tải lên)',
            source: srcLabel
          });
        }
      };
      scanShift(d.day, 'Ngày');
      scanShift(d.night, 'Đêm');
    }

    if (parsed.days[0] && parsed.days[0].iso) {
      annualSelectedYear = Number(parsed.days[0].iso.slice(0, 4)) || annualSelectedYear;
    }
    const { addedLv, addedOt } = mergeIntoAnnualLedger(newLeaves, newOts);
    renderAnnualTab();
    if (typeof showToast === 'function') {
      showToast(`📥 Đã đọc "${file.name}" vào Sổ Năm ${annualSelectedYear}: +${addedLv} ngày phép, +${addedOt} lượt tăng cường!`, 'ok');
    }
  } catch (err) {
    alert('Lỗi đọc file lịch trực vào Sổ Năm: ' + (err.message || err));
  }
}

function switchAnnualSubTab(tabKey = 'leave') {
  const valid = ['leave', 'ot', 'backup'];
  annualSubTab = valid.includes(tabKey) ? tabKey : 'leave';
  valid.forEach(k => {
    const pane = document.getElementById(`annualSubPane-${k}`);
    const btn = document.getElementById(`annualSubBtn-${k}`);
    const active = k === annualSubTab;
    if (pane) pane.hidden = !active;
    if (btn) {
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    }
  });
}

function setAnnualYear(y) {
  annualSelectedYear = Number(y) || new Date().getFullYear();
  renderAnnualTab();
}

function editAnnualQuotaForPerson(personName) {
  const key = anNorm(personName);
  const cur = Number(annualLedger.quotaByKey[key]) || 12;
  const val = prompt(`Đặt số ngày phép năm tiêu chuẩn (F) cho "${personName}" (VD: 12, 14, 16):`, String(cur));
  if (val === null) return;
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0 || num > 60) return alert('Số ngày phép không hợp lệ (0–60).');
  annualLedger.quotaByKey[key] = num;
  saveAnnualLedger();
  renderAnnualTab();
}

function deleteAnnualOtEntry(id) {
  if (!confirm('Xóa lượt trực tăng cường này khỏi Sổ Năm?')) return;
  annualLedger.otEntries = annualLedger.otEntries.filter(x => x.id !== id);
  saveAnnualLedger();
  renderAnnualTab();
}

function exportAnnualLedgerJson() {
  const yr = Number(annualSelectedYear);
  const payload = {
    schema: 'chkn-annual-ledger-v1',
    year: yr,
    exportedAt: new Date().toISOString(),
    leaveEntries: annualLedger.leaveEntries.filter(x => Number(x.year) === yr),
    otEntries: annualLedger.otEntries.filter(x => Number(x.year) === yr),
    quotaByKey: annualLedger.quotaByKey
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const fname = `CHKN_SoNam_${yr}_${new Date().toISOString().slice(0, 10)}.json`;
  if (typeof openSmartExportModal === 'function') openSmartExportModal(blob, fname, 'schedExport');
  else if (typeof downloadBlobRaw === 'function') downloadBlobRaw(blob, fname);
}

async function importAnnualLedgerJson(file) {
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (!parsed || (!Array.isArray(parsed.leaveEntries) && !Array.isArray(parsed.otEntries))) {
      return alert('Tệp JSON không đúng định dạng Sổ Năm CHKN.');
    }
    if (parsed.quotaByKey && typeof parsed.quotaByKey === 'object') {
      Object.assign(annualLedger.quotaByKey, parsed.quotaByKey);
    }
    const { addedLv, addedOt } = mergeIntoAnnualLedger(parsed.leaveEntries || [], parsed.otEntries || []);
    if (parsed.year) annualSelectedYear = Number(parsed.year) || annualSelectedYear;
    saveAnnualLedger();
    renderAnnualTab();
    if (typeof showToast === 'function') {
      showToast(`♻️ Đã khôi phục Sổ Năm ${annualSelectedYear}: +${addedLv} ngày nghỉ, +${addedOt} lượt tăng cường!`, 'ok');
    }
  } catch (err) {
    alert('Lỗi đọc file sao lưu Sổ Năm: ' + (err.message || err));
  }
}

function buildAnnualSummaryData(year) {
  const yr = Number(year);
  const leaves = annualLedger.leaveEntries.filter(x => Number(x.year) === yr);
  const ots = annualLedger.otEntries.filter(x => Number(x.year) === yr);

  // Gom danh sách đầy đủ nhân sự từ state.staff + những ai xuất hiện trong Sổ Năm
  const peopleMap = new Map();
  const ensurePerson = (name, mnv = '', team = 0) => {
    const k = anNorm(name);
    if (!k) return null;
    if (!peopleMap.has(k)) {
      peopleMap.set(k, {
        key: k, name: anClean(name), mnv: anClean(mnv), team: Number(team) || 0,
        fDates: [], otherByCode: {}, otDayDates: [], otNightDates: [], otDetails: []
      });
    } else {
      const p = peopleMap.get(k);
      if (!p.mnv && mnv) p.mnv = anClean(mnv);
      if (!p.team && team) p.team = Number(team);
    }
    return peopleMap.get(k);
  };

  if (typeof state !== 'undefined' && Array.isArray(state.staff)) {
    state.staff.filter(p => p && p.active !== false).forEach(p => ensurePerson(p.name, p.code, p.team));
  }

  for (const lv of leaves) {
    const p = ensurePerson(lv.name, lv.mnv, lv.team);
    if (!p) continue;
    const code = String(lv.code || 'F').toUpperCase();
    if (code === 'F') p.fDates.push(lv.date);
    else {
      if (!p.otherByCode[code]) p.otherByCode[code] = [];
      p.otherByCode[code].push(lv.date);
    }
  }

  for (const ot of ots) {
    const p = ensurePerson(ot.rName, ot.rMnv, ot.rTeam);
    if (!p) continue;
    if (/đêm|dem/i.test(ot.shift)) p.otNightDates.push(ot.date);
    else p.otDayDates.push(ot.date);
    p.otDetails.push(ot);
  }

  const rows = Array.from(peopleMap.values()).map(p => {
    const quota = Number(annualLedger.quotaByKey[p.key]) || 12;
    const fUsed = new Set(p.fDates).size;
    const fRemain = quota - fUsed;
    const otherSummary = Object.entries(p.otherByCode)
      .map(([c, ds]) => `${c}: ${new Set(ds).size}n (${anFormatRangesText(ds)})`)
      .join(' · ');
    const otDay = p.otDayDates.length;
    const otNight = p.otNightDates.length;
    return {
      ...p,
      quota,
      fUsed,
      fRemain,
      fRangesText: anFormatRangesText(p.fDates),
      otherSummary,
      otDay,
      otNight,
      otTotal: otDay + otNight
    };
  });

  rows.sort((a, b) => (a.team || 9) - (b.team || 9) || a.name.localeCompare(b.name, 'vi'));
  return { yr, leaves, ots, rows };
}

async function exportAnnualLedgerXlsx() {
  const XLSXLib = typeof ensureLib === 'function' ? await ensureLib('XLSX') : window.XLSX;
  if (!XLSXLib) return alert('Chưa tải được thư viện xuất Excel (XLSX).');
  const { yr, leaves, ots, rows } = buildAnnualSummaryData(annualSelectedYear);

  const wb = XLSXLib.utils.book_new();

  // Sheet 1: Tổng hợp Phép năm
  const sh1 = rows.map((r, i) => ({
    STT: i + 1,
    MNV: r.mnv,
    'Họ và tên': r.name,
    'Tổ': r.team === 5 ? 'HC' : (r.team ? `Tổ ${r.team}` : ''),
    'Tiêu chuẩn phép (F)': r.quota,
    'Đã nghỉ phép (F)': r.fUsed,
    'Còn lại (F)': r.fRemain,
    'Chi tiết ngày nghỉ phép F': r.fRangesText,
    'Các loại vắng khác (OM/CT/TS...)': r.otherSummary
  }));
  XLSXLib.utils.book_append_sheet(wb, XLSXLib.utils.json_to_sheet(sh1), `TongHop_Phep_${yr}`);

  // Sheet 2: Tổng hợp Tăng cường
  const sh2 = rows.slice().sort((a, b) => b.otTotal - a.otTotal || a.name.localeCompare(b.name, 'vi')).map((r, i) => ({
    STT: i + 1,
    MNV: r.mnv,
    'Họ và tên': r.name,
    'Tổ': r.team === 5 ? 'HC' : (r.team ? `Tổ ${r.team}` : ''),
    'Tổng lượt tăng cường': r.otTotal,
    'TC Ca Ngày': r.otDay,
    'TC Ca Đêm': r.otNight,
    'Các ngày trực tăng cường': r.otDetails.map(x => `${anFmtDM(x.date)}(${x.shift}${x.aName ? ' thay ' + x.aName : ''})`).join(', ')
  }));
  XLSXLib.utils.book_append_sheet(wb, XLSXLib.utils.json_to_sheet(sh2), `TongHop_TangCuong_${yr}`);

  // Sheet 3: Nhật ký chi tiết ngày phép & tăng cường
  const sh3 = [
    ...leaves.map(x => ({
      'Ngày': anFmtDMY(x.date),
      'Phân loại': 'Nghỉ phép / Vắng',
      'Họ và tên': x.name,
      'Tổ': x.team === 5 ? 'HC' : (x.team ? `Tổ ${x.team}` : ''),
      'Mã / Ca': x.code,
      'Chi tiết / Người được thay': x.doc || '',
      'Nguồn': x.source || ''
    })),
    ...ots.map(x => ({
      'Ngày': anFmtDMY(x.date),
      'Phân loại': 'Trực tăng cường',
      'Họ và tên': x.rName,
      'Tổ': x.rTeam === 5 ? 'HC' : (x.rTeam ? `Tổ ${x.rTeam}` : ''),
      'Mã / Ca': `TC ${x.shift}`,
      'Chi tiết / Người được thay': x.aName ? `Thay ${x.aName}${x.why ? ' · ' + x.why : ''}` : (x.why || ''),
      'Nguồn': x.source || ''
    }))
  ];
  XLSXLib.utils.book_append_sheet(wb, XLSXLib.utils.json_to_sheet(sh3), `NhatKy_ChiTiet_${yr}`);

  const out = XLSXLib.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const fname = `CHKN_TongKet_Phep_TangCuong_${yr}.xlsx`;
  if (typeof openSmartExportModal === 'function') openSmartExportModal(blob, fname, 'schedExport');
  else if (typeof downloadBlobRaw === 'function') downloadBlobRaw(blob, fname);
}

function copyAnnualZaloSummary() {
  const { yr, rows } = buildAnnualSummaryData(annualSelectedYear);
  const fList = rows.filter(r => r.fUsed > 0);
  const otList = rows.filter(r => r.otTotal > 0).sort((a, b) => b.otTotal - a.otTotal);
  const lines = [`📊 TỔNG KẾT PHÉP & TĂNG CƯỜNG ĐỘI CHKN — NĂM ${yr}`];
  lines.push(`\n🏖️ PHÉP NĂM (F): ${fList.length} nhân sự đã nghỉ`);
  fList.slice(0, 20).forEach(r => {
    lines.push(`• ${r.name}: ${r.fUsed}/${r.quota} ngày (còn ${r.fRemain}) — ${r.fRangesText}`);
  });
  lines.push(`\n⚡ TRỰC TĂNG CƯỜNG: ${otList.reduce((s, r) => s + r.otTotal, 0)} lượt`);
  otList.slice(0, 20).forEach(r => {
    lines.push(`• ${r.name}: ${r.otTotal} lượt (${r.otDay}N / ${r.otNight}Đ)`);
  });
  const text = lines.join('\n');
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => {
      if (typeof showToast === 'function') showToast('📋 Đã copy tóm tắt Phép & Tăng cường — sẵn sàng dán vào Zalo!', 'ok');
    }).catch(() => prompt('Copy nội dung:', text));
  } else {
    prompt('Copy nội dung:', text);
  }
}

function clearAnnualYearData() {
  const yr = Number(annualSelectedYear);
  if (!confirm(`Xóa toàn bộ dữ liệu Sổ Năm ${yr} trong phân hệ thử nghiệm này? (Không ảnh hưởng Tab 0–10)`)) return;
  annualLedger.leaveEntries = annualLedger.leaveEntries.filter(x => Number(x.year) !== yr);
  annualLedger.otEntries = annualLedger.otEntries.filter(x => Number(x.year) !== yr);
  saveAnnualLedger();
  renderAnnualTab();
  if (typeof showToast === 'function') showToast(`🗑️ Đã xóa sạch dữ liệu Sổ Năm ${yr}.`, 'warn');
}

function renderAnnualTab() {
  updateAnnualTabBadge();
  const { yr, leaves, ots, rows } = buildAnnualSummaryData(annualSelectedYear);

  // Cập nhật dropdown chọn năm
  const selY = document.getElementById('selAnnualYear');
  if (selY) {
    const years = new Set([new Date().getFullYear(), yr]);
    annualLedger.leaveEntries.forEach(x => years.add(Number(x.year)));
    annualLedger.otEntries.forEach(x => years.add(Number(x.year)));
    const sortedY = Array.from(years).filter(Boolean).sort((a, b) => b - a);
    selY.innerHTML = sortedY.map(y => `<option value="${y}" ${y === yr ? 'selected' : ''}>Năm ${y}</option>`).join('');
  }

  // KPI 4 thẻ
  const totalF = rows.reduce((s, r) => s + r.fUsed, 0);
  const totalOther = leaves.filter(x => String(x.code).toUpperCase() !== 'F').length;
  const totalOt = ots.length;
  const warnPeople = rows.filter(r => r.fRemain <= 2 && r.fUsed > 0).length;

  const setT = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setT('anKpiF', String(totalF));
  setT('anKpiFSub', `${rows.filter(r => r.fUsed > 0).length} người đã nghỉ F`);
  setT('anKpiOther', String(totalOther));
  setT('anKpiOtherSub', 'OM · CT · TS · khác');
  setT('anKpiOt', String(totalOt));
  setT('anKpiOtSub', `${rows.filter(r => r.otTotal > 0).length} người đã trực TC`);
  setT('anKpiWarn', String(warnPeople));
  setT('anKpiWarnSub', 'Còn ≤ 2 ngày hoặc vượt phép');

  // Lọc theo từ khóa & Tổ
  const q = anNorm(annualSearchText);
  const filteredRows = rows.filter(r => {
    if (annualTeamFilter !== 'all' && String(r.team) !== String(annualTeamFilter)) return false;
    if (q && !anNorm(`${r.name} ${r.mnv} ${r.fRangesText} ${r.otherSummary}`).includes(q)) return false;
    return true;
  });

  // 1. Bảng Tổng kết Phép năm
  const lvBody = document.getElementById('annualLeaveTableBody');
  if (lvBody) {
    if (!filteredRows.length) {
      lvBody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:20px" class="muted small">Chưa có dữ liệu Phép năm ${yr}. Hãy bấm <b>📌 Chốt lịch hiện tại vào Sổ Năm</b> hoặc <b>📥 Nạp file lịch trực ngoài</b>!</td></tr>`;
    } else {
      lvBody.innerHTML = filteredRows.map(r => {
        const teamLbl = r.team === 5 ? 'HC' : (r.team ? `Tổ ${r.team}` : '—');
        const remCls = r.fRemain < 0 ? 'expired' : (r.fRemain <= 2 ? 'soon' : 'valid');
        return `
          <tr>
            <td><b>${esc(r.name)}</b>${r.mnv ? `<div class="small muted">${esc(r.mnv)}</div>` : ''}</td>
            <td style="white-space:nowrap">${esc(teamLbl)}</td>
            <td style="white-space:nowrap">
              <button type="button" class="btn sm ghost" onclick="editAnnualQuotaForPerson('${esc(r.name)}')" title="Bấm để sửa số ngày phép tiêu chuẩn năm">${r.quota} ngày ✏️</button>
            </td>
            <td style="white-space:nowrap"><b>${r.fUsed}</b> ngày</td>
            <td style="white-space:nowrap"><span class="pill ${remCls}">${r.fRemain} ngày</span></td>
            <td class="small">
              ${r.fRangesText ? `<div><b>F:</b> ${esc(r.fRangesText)}</div>` : '<span class="muted">Chưa nghỉ F</span>'}
              ${r.otherSummary ? `<div class="muted">${esc(r.otherSummary)}</div>` : ''}
            </td>
          </tr>
        `;
      }).join('');
    }
  }

  // 2. Bảng Tổng hợp Tăng cường theo người
  const otSumBody = document.getElementById('annualOtSummaryBody');
  if (otSumBody) {
    const otRows = filteredRows.slice().sort((a, b) => b.otTotal - a.otTotal || a.name.localeCompare(b.name, 'vi'));
    if (!otRows.some(r => r.otTotal > 0)) {
      otSumBody.innerHTML = `<tr><td colspan="5" style="text-align:center;padding:20px" class="muted small">Chưa có lượt trực tăng cường nào trong Sổ Năm ${yr}.</td></tr>`;
    } else {
      otSumBody.innerHTML = otRows.filter(r => r.otTotal > 0).map(r => {
        const teamLbl = r.team === 5 ? 'HC' : (r.team ? `Tổ ${r.team}` : '—');
        const detailTxt = r.otDetails.map(x => `${anFmtDM(x.date)} (${x.shift}${x.aName ? ' thay ' + x.aName : ''})`).join(', ');
        return `
          <tr>
            <td><b>${esc(r.name)}</b></td>
            <td style="white-space:nowrap">${esc(teamLbl)}</td>
            <td style="white-space:nowrap"><span class="pill teal">${r.otTotal} lượt</span></td>
            <td style="white-space:nowrap">${r.otDay} Ngày · ${r.otNight} Đêm</td>
            <td class="small">${esc(detailTxt)}</td>
          </tr>
        `;
      }).join('');
    }
  }

  // 3. Nhật ký chi tiết từng lượt tăng cường
  const otLogBody = document.getElementById('annualOtLogBody');
  if (otLogBody) {
    const filteredOts = ots.filter(x => {
      if (annualTeamFilter !== 'all' && String(x.rTeam) !== String(annualTeamFilter)) return false;
      if (q && !anNorm(`${x.rName} ${x.aName} ${x.date} ${x.why}`).includes(q)) return false;
      return true;
    }).slice().reverse();

    if (!filteredOts.length) {
      otLogBody.innerHTML = `<tr><td colspan="5" style="text-align:center;padding:16px" class="muted small">Chưa có nhật ký tăng cường năm ${yr}.</td></tr>`;
    } else {
      otLogBody.innerHTML = filteredOts.map(x => `
        <tr>
          <td style="white-space:nowrap"><b>${anFmtDMY(x.date)}</b></td>
          <td style="white-space:nowrap"><span class="pill ${/đêm|dem/i.test(x.shift) ? 'soon' : 'valid'}">Ca ${esc(x.shift)}</span></td>
          <td><b>${esc(x.rName)}</b></td>
          <td class="small">${x.aName ? `Thay <b>${esc(x.aName)}</b>` : '—'}${x.why ? ` · ${esc(x.why)}` : ''}</td>
          <td style="white-space:nowrap"><button type="button" class="btn sm ghost" onclick="deleteAnnualOtEntry('${esc(x.id)}')" title="Xóa dòng này">✕</button></td>
        </tr>
      `).join('');
    }
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('DOMContentLoaded', () => {
    loadAnnualLedger();
    renderAnnualTab();
  });
}
