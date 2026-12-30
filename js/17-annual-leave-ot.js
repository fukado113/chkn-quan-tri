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
  updatedAt: '',
  lastSyncedAt: '',
  lastCapturedSchedDigest: '',
  leaveEntries: [], // { id, year, date, pid, mnv, name, team, code, doc, source }
  otEntries: [],    // { id, year, date, shift, rName, rMnv, rTeam, aName, why, source }
  quotaByKey: {},   // normName -> number (default 12)
  revisionLog: []   // { ts, range, source, addedLv, removedLv, addedOt, removedOt }
};

let annualSelectedYear = new Date().getFullYear(); // number | 'all'
let annualOtMonthFilter = 'all'; // 'all' | '01'..'12'
let annualSubTab = 'leave'; // leave | ot | backup
let annualSearchText = '';
let annualTeamFilter = 'all';
let annualEditingOtId = '';
let annualDriveDirty = false;
let annualDriveSyncStatus = 'idle'; // idle | dirty | syncing | offline | unconfigured | error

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
        updatedAt: String(raw.updatedAt || ''),
        lastSyncedAt: String(raw.lastSyncedAt || ''),
        lastCapturedSchedDigest: String(raw.lastCapturedSchedDigest || ''),
        leaveEntries: Array.isArray(raw.leaveEntries) ? raw.leaveEntries : [],
        otEntries: Array.isArray(raw.otEntries) ? raw.otEntries : [],
        quotaByKey: (raw.quotaByKey && typeof raw.quotaByKey === 'object') ? raw.quotaByKey : {},
        revisionLog: Array.isArray(raw.revisionLog) ? raw.revisionLog.slice(0, 30) : []
      };
      annualDriveDirty = !!raw._dirty;
    }
  } catch (_) {}
}

function saveAnnualLedger(opts = {}) {
  const fromRemote = !!(opts && opts.fromRemote) || (typeof isApplyingRemoteDriveSync === 'function' && isApplyingRemoteDriveSync());
  const synced = !!(opts && opts.synced);
  if (!fromRemote) {
    annualLedger.updatedAt = new Date().toISOString();
  }
  if (fromRemote || synced) {
    annualDriveDirty = false;
  } else {
    annualDriveDirty = true;
  }
  try {
    localStorage.setItem(ANNUAL_LEDGER_KEY, JSON.stringify({
      ...annualLedger,
      _dirty: annualDriveDirty
    }));
  } catch (e) {
    if (typeof showToast === 'function') showToast('⚠️ Lỗi lưu Sổ Tổng kết Năm: ' + (e.message || e), 'err');
  }
  updateAnnualTabBadge();
  if (typeof updateAnnualDriveSyncBadge === 'function') updateAnnualDriveSyncBadge();
  if (!fromRemote && !synced && !(opts && opts.silentNotify) && typeof notifyLocalDataChanged === 'function') {
    notifyLocalDataChanged('Sổ Phép & Tăng cường');
  }
}

function updateAnnualTabBadge() {
  const b = document.getElementById('bdgAnnual');
  if (!b) return;
  const isAll = String(annualSelectedYear) === 'all';
  const lvCnt = isAll
    ? annualLedger.leaveEntries.length
    : annualLedger.leaveEntries.filter(x => Number(x.year) === Number(annualSelectedYear)).length;
  const otCnt = isAll
    ? annualLedger.otEntries.length
    : annualLedger.otEntries.filter(x => Number(x.year) === Number(annualSelectedYear)).length;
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

/**
 * Đối soát thông minh theo khoảng ngày (dành cho lịch trực thay đổi liên tục giữa tuần:
 * VD Thứ 2 chia lịch, Thứ 6 sửa lại do có người ốm OM / nghỉ phép / đổi người tăng cường).
 * - Giữ nguyên 100% các ngày nằm NGOÀI coveredDates (không mất các tháng trước).
 * - Trong coveredDates: tự thay thế các dòng từ nguồn lịch trực bằng bản mới nhất,
 *   gỡ người tăng cường/nghỉ cũ đã hủy, giữ nguyên dòng ghi tay riêng, ghi Nhật ký thay đổi.
 */
function reconcileScheduleIntoAnnualLedger(newLeaves, newOts, coveredDates = [], sourceLabel = 'Lịch trực') {
  const dateSet = new Set((coveredDates || []).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''))));
  if (!dateSet.size) {
    const fallback = mergeIntoAnnualLedger(newLeaves, newOts);
    return { ...fallback, removedLv: 0, removedOt: 0 };
  }

  const normNewLeaves = [];
  const seenNewLv = new Set();
  for (const lv of (newLeaves || [])) {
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
      source: anClean(lv.source || sourceLabel)
    };
    const k = anLeaveKey(item);
    if (!seenNewLv.has(k)) {
      seenNewLv.add(k);
      normNewLeaves.push(item);
    }
  }

  const normNewOts = [];
  const seenNewOt = new Set();
  for (const ot of (newOts || [])) {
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
      source: anClean(ot.source || sourceLabel)
    };
    const k = anOtKey(item);
    if (!seenNewOt.has(k)) {
      seenNewOt.add(k);
      normNewOts.push(item);
    }
  }

  const isManualOt = x => String(x.source || '').includes('Ghi trực tiếp');
  const isOfficialSlip = x => /^Giấy phép/i.test(String(x.source || ''));

  // 1. Đối soát Phép / Ốm trong coveredDates
  const newLvPersonDate = new Set(normNewLeaves.map(x => `${x.date}|${anNorm(x.name)}`));
  const keptLeaves = [];
  const prevLvKeysInScope = new Set();
  let removedLv = 0;

  for (const cur of annualLedger.leaveEntries) {
    if (!dateSet.has(cur.date)) {
      keptLeaves.push(cur);
      continue;
    }
    const k = anLeaveKey(cur);
    if (seenNewLv.has(k)) {
      keptLeaves.push(cur);
      prevLvKeysInScope.add(k);
      continue;
    }
    // Giữ lại giấy phép riêng nếu bản lịch mới không có mã khác ghi đè cùng ngày+người
    if (isOfficialSlip(cur) && !newLvPersonDate.has(`${cur.date}|${anNorm(cur.name)}`)) {
      keptLeaves.push(cur);
      prevLvKeysInScope.add(k);
      continue;
    }
    removedLv++;
  }

  let addedLv = 0;
  for (const item of normNewLeaves) {
    const k = anLeaveKey(item);
    if (!prevLvKeysInScope.has(k)) {
      keptLeaves.push(item);
      prevLvKeysInScope.add(k);
      addedLv++;
    }
  }

  // 2. Đối soát Trực Tăng cường trong coveredDates
  const keptOts = [];
  const prevOtKeysInScope = new Set();
  let removedOt = 0;

  for (const cur of annualLedger.otEntries) {
    if (!dateSet.has(cur.date)) {
      keptOts.push(cur);
      continue;
    }
    const k = anOtKey(cur);
    if (seenNewOt.has(k)) {
      keptOts.push(cur);
      prevOtKeysInScope.add(k);
      continue;
    }
    if (isManualOt(cur)) {
      keptOts.push(cur);
      prevOtKeysInScope.add(k);
      continue;
    }
    removedOt++;
  }

  let addedOt = 0;
  for (const item of normNewOts) {
    const k = anOtKey(item);
    if (!prevOtKeysInScope.has(k)) {
      keptOts.push(item);
      prevOtKeysInScope.add(k);
      addedOt++;
    }
  }

  const changed = addedLv || removedLv || addedOt || removedOt;
  if (changed) {
    annualLedger.leaveEntries = keptLeaves.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name, 'vi'));
    annualLedger.otEntries = keptOts.sort((a, b) => a.date.localeCompare(b.date) || a.shift.localeCompare(b.shift, 'vi'));
    const sortedDates = Array.from(dateSet).sort();
    const rangeTxt = sortedDates.length > 1
      ? `${anFmtDM(sortedDates[0])}–${anFmtDM(sortedDates[sortedDates.length - 1])}`
      : anFmtDM(sortedDates[0]);
    if (!Array.isArray(annualLedger.revisionLog)) annualLedger.revisionLog = [];
    annualLedger.revisionLog.unshift({
      ts: new Date().toISOString(),
      range: rangeTxt,
      source: anClean(sourceLabel),
      addedLv,
      removedLv,
      addedOt,
      removedOt
    });
    annualLedger.revisionLog = annualLedger.revisionLog.slice(0, 30);
    saveAnnualLedger();
  }

  return { addedLv, removedLv, addedOt, removedOt };
}

function computeActiveScheduleDigest() {
  if (typeof state === 'undefined' || !state) return '';
  const leaves = Array.isArray(state.leaves)
    ? state.leaves.map(l => `${l.pid}|${l.code}|${l.from}|${l.to}`).sort()
    : [];
  const subs = [];
  if (state.schedDays && typeof state.schedDays === 'object') {
    for (const [iso, day] of Object.entries(state.schedDays)) {
      if (!day || !Array.isArray(day.shifts)) continue;
      for (const sh of day.shifts) {
        for (const s of (sh.subs || [])) {
          subs.push(`${iso}|${sh.idx}|${s.rPid}|${s.aPid || ''}|${s.why || ''}`);
        }
      }
    }
  }
  subs.sort();
  if (!leaves.length && !subs.length) return '';
  return anQuickHash(JSON.stringify({ leaves, subs }));
}

function hasActiveScheduleChangedSinceAnnualCapture() {
  const cur = computeActiveScheduleDigest();
  if (!cur) return false;
  return cur !== String(annualLedger.lastCapturedSchedDigest || '');
}

async function reconcileAndSyncAnnualNow() {
  captureCurrentScheduleToAnnualLedger();
  await saveAndSyncAnnualLedgerToDrive();
}

function captureCurrentScheduleToAnnualLedger() {
  const staffMap = new Map();
  if (typeof state !== 'undefined' && Array.isArray(state.staff)) {
    state.staff.forEach(p => staffMap.set(p.id, p));
  }

  const newLeaves = [];
  const coveredDates = new Set();
  if (typeof state !== 'undefined' && Array.isArray(state.leaves)) {
    for (const lv of state.leaves) {
      const p = staffMap.get(lv.pid);
      if (!p || !p.name) continue;
      const dates = anExpandDates(lv.from, lv.to);
      for (const iso of dates) {
        coveredDates.add(iso);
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
      if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) coveredDates.add(iso);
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

  if (!newLeaves.length && !newOts.length && !coveredDates.size) {
    if (typeof showToast === 'function') showToast('Hiện chưa có dữ liệu Phép hoặc Tăng cường trên Lịch trực (Tab 1–2) để chốt.', 'warn');
    return { addedLv: 0, removedLv: 0, addedOt: 0, removedOt: 0 };
  }

  // Tự chuyển năm đang xem sang năm của dữ liệu vừa chốt nếu khác
  const sampleDate = (newLeaves[0] && newLeaves[0].date) || (newOts[0] && newOts[0].date) || Array.from(coveredDates)[0];
  if (sampleDate && annualSelectedYear !== 'all') annualSelectedYear = Number(sampleDate.slice(0, 4)) || annualSelectedYear;

  const res = reconcileScheduleIntoAnnualLedger(newLeaves, newOts, Array.from(coveredDates), 'Lịch trực trên App');
  annualLedger.lastCapturedSchedDigest = computeActiveScheduleDigest();
  if (!res.addedLv && !res.removedLv && !res.addedOt && !res.removedOt) {
    try { localStorage.setItem(ANNUAL_LEDGER_KEY, JSON.stringify({ ...annualLedger, _dirty: annualDriveDirty })); } catch (_) {}
  }
  renderAnnualTab();
  if (typeof renderDashActionStrip === 'function') renderDashActionStrip();
  if (typeof showToast === 'function') {
    const hasDiff = res.addedLv || res.removedLv || res.addedOt || res.removedOt;
    if (hasDiff) {
      const parts = [];
      if (res.addedLv) parts.push(`+${res.addedLv} ngày nghỉ/ốm`);
      if (res.removedLv) parts.push(`gỡ ${res.removedLv} ngày nghỉ đã hủy`);
      if (res.addedOt) parts.push(`+${res.addedOt} lượt tăng cường`);
      if (res.removedOt) parts.push(`gỡ ${res.removedOt} lượt TC đã đổi`);
      showToast(`📌 Đã đối soát lịch trực vào Sổ: ${parts.join(', ')}!`, 'ok');
    } else {
      showToast(`ℹ️ Sổ Phép & Tăng cường đã khớp 100% với lịch trực hiện tại.`, 'ok');
    }
  }
  return res;
}

function anResolveStaffByName(rawName) {
  const n = anNorm(rawName);
  if (!n) return null;
  const list = (typeof state !== 'undefined' && Array.isArray(state.staff)) ? state.staff : [];
  for (const p of list) {
    if (p && p.name && anNorm(p.name) === n) return p;
  }
  if (n.length >= 3) {
    const suffixHits = list.filter(p => {
      if (!p || !p.name) return false;
      const pn = anNorm(p.name);
      return pn.endsWith(' ' + n) || n.endsWith(' ' + pn);
    });
    if (suffixHits.length === 1) return suffixHits[0];
  }
  return null;
}

function anDetectMainShiftTeam(presentEntries) {
  const counts = new Map();
  for (const en of presentEntries) {
    const p = anResolveStaffByName(en.name);
    if (p && p.team >= 1 && p.team <= 4) {
      counts.set(p.team, (counts.get(p.team) || 0) + 1);
    }
  }
  let bestTeam = 0, bestCnt = 0;
  for (const [t, c] of counts.entries()) {
    if (c > bestCnt) { bestTeam = t; bestCnt = c; }
  }
  return bestCnt >= 2 ? bestTeam : 0;
}

async function importExternalScheduleToAnnualLedger(file) {
  if (!file) return;
  if (typeof parseExternalScheduleDoc !== 'function') {
    alert('Không tìm thấy bộ đọc file lịch trực (parseExternalScheduleDoc).');
    return;
  }
  try {
    // Lưu ý: parseExternalScheduleDoc trả về trực tiếp MẢNG [{ dn, iso, ngay, dem, raca, khac }]
    const parsed = await parseExternalScheduleDoc(file);
    const days = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.days) ? parsed.days : []);
    if (!days.length) {
      alert('Không đọc được ngày lịch trực nào từ tệp Word/Excel này. Hãy kiểm tra file có bảng chứa cột "Ca ngày" và "Ca đêm".');
      return;
    }

    const newLeaves = [];
    const newOts = [];
    const srcLabel = `File: ${file.name}`;

    for (const d of days) {
      if (!d || !d.iso) continue;
      const dayTxt = d.ngay || d.day || '';
      const nightTxt = d.dem || d.night || '';
      const noteTxt = d.khac || '';

      // 1. Trích xuất phép từ cột Khác / Ghi chú (hỗ trợ chuẩn định dạng file Word lịch trực)
      if (typeof parseLeaveNoteEntries === 'function' && noteTxt) {
        const lvs = parseLeaveNoteEntries(noteTxt) || [];
        for (const lv of lvs) {
          const p = anResolveStaffByName(lv.name);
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

      // 2. Quét Ca Ngày & Ca Đêm: lấy cả người vắng (F/OM/CT...) và người trực tăng cường (TC hoặc trực chéo tổ)
      const scanShiftText = (cellText, shiftName) => {
        if (!cellText || typeof parseShiftCellEntries !== 'function') return;
        const parsedCell = parseShiftCellEntries(cellText) || { present: [], absent: [] };
        const present = Array.isArray(parsedCell.present) ? parsedCell.present : [];
        const absent = Array.isArray(parsedCell.absent) ? parsedCell.absent : [];

        // Người ghi vắng trực tiếp trong ô ca
        for (const ab of absent) {
          const p = anResolveStaffByName(ab.name);
          const nm = p ? p.name : anClean(ab.name || '');
          if (!nm) continue;
          newLeaves.push({
            date: d.iso,
            pid: p ? p.id : '',
            mnv: p ? (p.code || '') : '',
            name: nm,
            team: p ? (p.team || 0) : 0,
            code: ab.absCode || 'F',
            doc: '',
            source: srcLabel
          });
        }

        // Xác định tổ chính của ca để nhận diện tự động người trực tăng cường từ tổ khác
        const mainTeam = anDetectMainShiftTeam(present);
        const rawLines = String(cellText).split(/\r?\n/);

        for (const en of present) {
          const p = anResolveStaffByName(en.name);
          const nm = p ? p.name : anClean(en.name || '');
          if (!nm) continue;
          const matchingLine = rawLines.find(l => anNorm(l).includes(anNorm(en.name))) || '';
          const hasTcTag = /(?:\(\s*tc\s*\)|\[\s*tc\s*\]|\bt[ăa]ng\s*c[ươu][ờo]ng\b|\btr[ựư]c\s*thay\b|\btc\b)/i.test(matchingLine);
          const isCrossTeam = !!(mainTeam && p && p.team >= 1 && p.team <= 4 && p.team !== mainTeam);
          if (hasTcTag || isCrossTeam) {
            newOts.push({
              date: d.iso,
              shift: shiftName,
              rName: nm,
              rMnv: p ? (p.code || '') : '',
              rTeam: p ? (p.team || 0) : 0,
              aName: '',
              why: hasTcTag ? 'Tăng cường (ghi TC trên lịch)' : `Tăng cường cho Tổ ${mainTeam}`,
              source: srcLabel
            });
          }
        }
      };

      scanShiftText(dayTxt, 'Ngày');
      scanShiftText(nightTxt, 'Đêm');

      // 3. Quét thêm dòng ghi chú tăng cường dạng "TC: Nguyễn A thay Trần B" trong cột Ghi chú
      if (noteTxt) {
        for (const line of String(noteTxt).split(/\r?\n/)) {
          const mTc = /(?:t[ăa]ng\s*c[ươu][ờo]ng|\btc\b)[^:;\n]*[:\-–]?\s*([^\(\n]+?)\s+(?:thay(?:\s*cho)?|→|->)\s+([^\(\n,;]+)/i.exec(line);
          if (mTc) {
            const rp = anResolveStaffByName(mTc[1]);
            const ap = anResolveStaffByName(mTc[2]);
            const rName = rp ? rp.name : anClean(mTc[1]);
            const aName = ap ? ap.name : anClean(mTc[2]);
            if (rName) {
              newOts.push({
                date: d.iso,
                shift: /đ[êe]m/i.test(line) ? 'Đêm' : 'Ngày',
                rName,
                rMnv: rp ? (rp.code || '') : '',
                rTeam: rp ? (rp.team || 0) : 0,
                aName,
                why: 'Tăng cường (từ ghi chú lịch)',
                source: srcLabel
              });
            }
          }
        }
      }
    }

    if (days[0] && days[0].iso && annualSelectedYear !== 'all') {
      annualSelectedYear = Number(days[0].iso.slice(0, 4)) || annualSelectedYear;
    }
    const covered = days.map(d => d.iso).filter(Boolean);
    const res = reconcileScheduleIntoAnnualLedger(newLeaves, newOts, covered, srcLabel);
    renderAnnualTab();
    if (typeof renderDashActionStrip === 'function') renderDashActionStrip();
    if (typeof showToast === 'function') {
      const parts = [];
      if (res.addedLv) parts.push(`+${res.addedLv} ngày nghỉ/ốm`);
      if (res.removedLv) parts.push(`gỡ ${res.removedLv} ngày nghỉ cũ`);
      if (res.addedOt) parts.push(`+${res.addedOt} lượt tăng cường`);
      if (res.removedOt) parts.push(`gỡ ${res.removedOt} lượt TC cũ`);
      showToast(
        parts.length
          ? `📥 Đã đối soát ${days.length} ngày từ "${file.name}": ${parts.join(', ')}!`
          : `📥 Đã kiểm tra ${days.length} ngày từ "${file.name}" — Sổ đã khớp 100%.`,
        'ok'
      );
    }
  } catch (err) {
    alert('Lỗi đọc file lịch trực vào Sổ Năm: ' + (err.message || err));
  }
}

/* ==========================================================================
   NẠP GIẤY NGHỈ PHÉP (WORD / PDF / ẢNH / EXCEL) -> TỰ NHẬN DIỆN TỔ -> CHIA LỊCH
   ========================================================================== */
let annualPendingSlips = [];

function anParseDateToIso(dayStr, monthStr, yearStr) {
  const d = Number(dayStr), m = Number(monthStr);
  let y = yearStr ? Number(yearStr) : annualSelectedYear;
  if (y < 100) y += 2000;
  if (!d || !m || m < 1 || m > 12 || d < 1 || d > 31) return '';
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCDate() !== d) return '';
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function anAddDaysIso(iso, deltaDays) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return '';
  const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + Number(deltaDays || 0)));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function parseLeaveSlipText(rawText, sourceName = '') {
  const text = String(rawText || '').replace(/\u00a0/g, ' ');
  // 0. Cắt bỏ phần chữ ký phê duyệt ở cuối tờ (tránh bắt nhầm Cán bộ quản lý trực tiếp / Thủ trưởng ký duyệt thành người xin nghỉ!)
  const signCutRx = /(?:c[áa]n\s*b[ộo]\s*qu[ảa]n\s*l[ýy]\s*tr[ựư]c\s*ti[ếe]p|th[ủu]\s*tr[ươu][ởo]ng\s*[đd][ơo]n\s*v[ịi]|x[áa]c\s*nh[ậa]n\s*c[ủu]a|ph[êe]\s*duy[ệe]t\s*c[ủu]a)/i;
  const signMatch = signCutRx.exec(text);
  const mainBody = signMatch ? text.slice(0, signMatch.index) : text;
  const normBody = anNorm(mainBody);

  const staffList = (typeof state !== 'undefined' && Array.isArray(state.staff))
    ? state.staff.filter(p => p && p.active !== false)
    : [];

  // 1. Xác định loại nghỉ phép từ dòng tiêu đề / lý do nghỉ (tránh dính "đơn vị công tác", "bộ phận công tác", viết tắt lẻ)
  const rawSlipLines = mainBody.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const titleLines = rawSlipLines.slice(0, 4).filter(l => /([đd][ơo]n|gi[ấa]y|ngh[ỉi]|c[ôo]ng\s*t[áa]c|thai\s*s[ảa]n|bhxh|[ốo]m)/i.test(l));
  const reasonLines = rawSlipLines.filter(l => /(l[ýy]\s*do|lo[ạa]i\s*ngh[ỉi]|ngh[ỉi]\s*ch[ếe]\s*[đd][ộo]|[đd][ềe]\s*ngh[ịi]\s*[đd][ươu][ợo]c\s*ngh[ỉi]|xin\s*ngh[ỉi]|h[ìi]nh\s*th[ứu]c\s*ngh[ỉi])/i.test(l));
  const codeScope = anNorm([...titleLines, ...reasonLines].join('\n'))
    .replace(/\b(?:don\s*vi|chuc\s*danh|noi|bo\s*phan)\s+cong\s*tac\b/g, ' ')
    .replace(/\b(?:cong\s*tac|dao\s*tao)\s+tai\b/g, ' ');
  let code = 'F';
  if (/(nghi\s*om|benh\s*vien|dieu\s*tri|(?:nghi|loai(?:\s*nghi)?\s*[:\-])\s*om\b)/.test(codeScope)) code = 'OM';
  else if (/(cu\s*di\s*hoc|di\s*cong\s*tac|nghi\s*cong\s*tac|huan\s*luyen|tap\s*huan|(?:nghi|loai(?:\s*nghi)?\s*[:\-])\s*ct\b)/.test(codeScope)) code = 'CT';
  else if (/(thai\s*san|(?:nghi|loai(?:\s*nghi)?\s*[:\-])\s*ts\b)/.test(codeScope)) code = 'TS';
  else if (/(khong\s*luong|(?:nghi|loai(?:\s*nghi)?\s*[:\-])\s*ko\b)/.test(codeScope)) code = 'KO';
  else if (/(viec\s*rieng|doi\s*ca|(?:nghi|loai(?:\s*nghi)?\s*[:\-])\s*dc\b)/.test(codeScope)) code = 'DC';

  // 2. Bắt số công văn / quyết định (nếu có)
  const docM = /(?:số|cv|qđ|giấy\s*phép)\s*[:.]?\s*([0-9]{1,5}\s*\/[A-ZĐ0-9\-]+)/i.exec(mainBody);
  const doc = docM ? anClean(docM[1]) : anClean(sourceName.replace(/\.[^.]+$/, ''));

  // 3. Bắt khoảng ngày nghỉ (ưu tiên vùng "Đề nghị được nghỉ phép / Thời gian", tránh lẫn "Ngày vào biên chế")
  const leaveSecIdx = mainBody.search(/(?:[đd][ềe]\s*ngh[ịi]\s*[đd][ươu][ợo]c\s*ngh[ỉi]|th[ờo]i\s*gian\s*[:\-]|xin\s*ngh[ỉi]\s*ph[ée]p|t[ừu]\s*ng[àa]y)/i);
  const dateScope = leaveSecIdx >= 0 ? mainBody.slice(leaveSecIdx) : mainBody;

  let fromIso = '', toIso = '';
  // Lớp 1: Bắt xuyên dòng "Từ ... DD/MM(/YYYY) ... đến/đên/den/tới/– ... DD/MM(/YYYY)"
  const rangeRx = /t[ừuừư]\s*(?:ng[àa]y\s*)?(\d{1,2})\s*[\/\-\.]\s*(\d{1,2})(?:\s*[\/\-\.]\s*(\d{2,4}))?[\s\S]{0,40}?(?:[đd][ếeêế]n|t[ớo]i|[-–—~]|->|→)\s*(?:h[ếe]t\s*)?(?:ng[àa]y\s*)?(\d{1,2})\s*[\/\-\.]\s*(\d{1,2})(?:\s*[\/\-\.]\s*(\d{2,4}))?/i;
  const rm = rangeRx.exec(dateScope) || rangeRx.exec(mainBody);
  if (rm) {
    const yrEnd = rm[6] || rm[3] || String(annualSelectedYear === 'all' ? new Date().getFullYear() : annualSelectedYear);
    const yrStart = rm[3] || yrEnd;
    fromIso = anParseDateToIso(rm[1], rm[2], yrStart);
    toIso = anParseDateToIso(rm[4], rm[5], yrEnd);
  }

  // Lớp 2: Nếu chữ "đến" bị OCR đọc mờ -> gom 2 mốc DD/MM/YYYY gần nhau ngay trong vùng "Thời gian"
  if (!fromIso || !toIso) {
    const allDates = [];
    const dRx = /\b(\d{1,2})\s*[\/\-\.]\s*(\d{1,2})\s*[\/\-\.]\s*(\d{2,4})\b/g;
    let dm;
    const minValidYear = new Date().getFullYear() - 1;
    while ((dm = dRx.exec(dateScope)) !== null) {
      const iso = anParseDateToIso(dm[1], dm[2], dm[3]);
      if (iso && Number(iso.slice(0, 4)) >= minValidYear) allDates.push(iso);
    }
    if (allDates.length >= 2) {
      fromIso = allDates[0];
      toIso = allDates[1] >= allDates[0] ? allDates[1] : allDates[0];
    } else if (allDates.length === 1 && !fromIso) {
      fromIso = allDates[0];
      toIso = allDates[0];
    }
  }

  // Lớp 3: Đối chiếu thêm "Số ngày nghỉ: 04 ngày" nếu chỉ bắt được ngày bắt đầu
  if (fromIso && (!toIso || toIso === fromIso)) {
    const daysM = /s[ốo]\s*ng[àa]y\s*ngh[ỉi]\s*[:\-]?\s*0?(\d{1,2})\s*ng[àa]y/i.exec(dateScope);
    if (daysM) {
      const nDays = Number(daysM[1]);
      if (nDays >= 2 && nDays <= 45) {
        toIso = anAddDaysIso(fromIso, nDays - 1);
      }
    }
  }

  // 4. Tìm nhân sự xin nghỉ: Ưu tiên TUYỆT ĐỐI dòng "Họ và tên:" & "Mã nhân viên:" ở phần đầu đơn
  const matchedStaff = [];
  const seenIds = new Set();
  const pushStaff = p => {
    if (p && !seenIds.has(p.id)) {
      seenIds.add(p.id);
      matchedStaff.push(p);
    }
  };

  const mnvLine = /(?:m[ãa]\s*nh[âa]n\s*vi[êe]n|mnv|m[ãa]\s*nv)\s*[:.]?\s*0?(\d{4,7})/i.exec(mainBody);
  if (mnvLine) {
    const targetCode = mnvLine[1].replace(/^0+/, '');
    const hitByMnv = staffList.find(p => anClean(p.code || '').replace(/^0+/, '') === targetCode);
    if (hitByMnv) pushStaff(hitByMnv);
  }

  const nameLine = /(?:h[ọo]\s*v[àa]\s*t[êe]n|h[ọo]\s*t[êe]n)\s*[:.]?\s*([^\n]{3,60})/i.exec(mainBody);
  if (nameLine && !matchedStaff.length) {
    const normApplicant = anNorm(nameLine[1]);
    const hitByName = staffList.find(p => {
      const pn = anNorm(p.name);
      return pn && pn.length >= 5 && (normApplicant.includes(pn) || pn.includes(normApplicant));
    });
    if (hitByName) pushStaff(hitByName);
  }

  // Chỉ quét toàn thân đơn (đã cắt phần chữ ký lãnh đạo) nếu không có mục "Họ và tên / Mã nhân viên" cá nhân
  if (!matchedStaff.length) {
    for (const p of staffList) {
      const pn = anNorm(p.name);
      const mnv = anClean(p.code || '').replace(/^0+/, '');
      const hitName = pn && pn.length >= 5 && normBody.includes(pn);
      const hitMnv = mnv && mnv.length >= 4 && new RegExp(`\\b0*${mnv}\\b`).test(mainBody);
      if (hitName || hitMnv) pushStaff(p);
    }
  }

  return matchedStaff.map(p => ({
    checked: true,
    pid: p.id,
    mnv: p.code || '',
    name: p.name,
    team: p.team || 0,
    code,
    from: fromIso || (typeof todayIso !== 'undefined' ? todayIso : new Date().toISOString().slice(0, 10)),
    to: toIso || fromIso || (typeof todayIso !== 'undefined' ? todayIso : new Date().toISOString().slice(0, 10)),
    doc,
    source: `Giấy phép: ${sourceName}`
  }));
}

async function extractTextFromAnySlipFile(file, preParsed = null) {
  if (preParsed && String(preParsed.text || '').trim().length >= 8) {
    return String(preParsed.text);
  }
  const lower = String((file && file.name) || '').toLowerCase();
  if (lower.endsWith('.docx')) {
    const JSZipLib = typeof ensureLib === 'function' ? await ensureLib('JSZip') : window.JSZip;
    if (!JSZipLib) throw new Error('Chưa tải được thư viện đọc Word (JSZip).');
    const zip = await JSZipLib.loadAsync(await file.arrayBuffer());
    const xml = await zip.file('word/document.xml')?.async('string');
    if (!xml) return '';
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    return Array.from(doc.getElementsByTagName('w:p')).map(p =>
      Array.from(p.getElementsByTagName('w:t')).map(t => t.textContent || '').join('')
    ).join('\n');
  }
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) {
    const XLSXLib = typeof ensureLib === 'function' ? await ensureLib('XLSX') : window.XLSX;
    if (!XLSXLib) throw new Error('Chưa tải được thư viện đọc Excel (XLSX).');
    const wb = XLSXLib.read(await file.arrayBuffer(), { type: 'array' });
    return wb.SheetNames.map(s => XLSXLib.utils.sheet_to_csv(wb.Sheets[s])).join('\n');
  }
  if (lower.endsWith('.pdf')) {
    const pdfLib = typeof ensureLib === 'function' ? await ensureLib('pdfjsLib') : window.pdfjsLib;
    if (!pdfLib) throw new Error('Chưa tải được thư viện đọc PDF.');
    let pdf = null;
    let tessWorker = null;
    try {
      pdf = await pdfLib.getDocument({ data: await file.arrayBuffer() }).promise;
      let txt = '';
      for (let i = 1; i <= Math.min(pdf.numPages, 5); i++) {
        const page = await pdf.getPage(i);
        const tc = await page.getTextContent();
        txt += tc.items.map(it => it.str || '').join(' ') + '\n';
      }
      if (txt.replace(/\s+/g, '').length < 25 && typeof document !== 'undefined') {
        const ocrTexts = [];
        const useDrive = typeof uiCanUseGoogleDriveOcr === 'function' && uiCanUseGoogleDriveOcr() && typeof ocrCallDriveImageTemp === 'function';
        for (let p = 1; p <= Math.min(pdf.numPages || 1, 2); p++) {
          const page = await pdf.getPage(p);
          const vp = page.getViewport({ scale: 1.8 });
          const cvs = document.createElement('canvas');
          let enhanced = cvs;
          try {
            cvs.width = vp.width; cvs.height = vp.height;
            await page.render({ canvasContext: cvs.getContext('2d'), viewport: vp }).promise;
            enhanced = typeof enhanceCanvasForOcr === 'function' ? enhanceCanvasForOcr(cvs) : cvs;
            let got = '';
            if (useDrive) {
              try {
                const dr = await ocrCallDriveImageTemp(enhanced, `${file.name}_p${p}.jpg`);
                if (dr && dr.ok && dr.text) got = dr.text;
              } catch (_) {}
            }
            if (!got && typeof ensureLib === 'function') {
              const Tess = await ensureLib('Tesseract');
              if (Tess) {
                if (!tessWorker && typeof Tess.createWorker === 'function') {
                  tessWorker = await Tess.createWorker('vie');
                }
                const r = tessWorker
                  ? await tessWorker.recognize(enhanced)
                  : await Tess.recognize(enhanced, 'vie');
                got = (r && r.data && r.data.text) ? r.data.text : '';
              }
            }
            if (got) ocrTexts.push(got);
          } finally {
            if (enhanced && enhanced !== cvs) { enhanced.width = 0; enhanced.height = 0; }
            cvs.width = 0; cvs.height = 0;
          }
        }
        if (ocrTexts.length) txt = ocrTexts.join('\n');
      }
      return txt;
    } finally {
      if (tessWorker && typeof tessWorker.terminate === 'function') {
        try { await tessWorker.terminate(); } catch (_) {}
      }
      if (pdf && typeof pdf.destroy === 'function') {
        try { await pdf.destroy(); } catch (_) {}
      }
    }
  }
  if (/\.(png|jpe?g|webp|bmp)$/i.test(lower) || (file && file.type && file.type.startsWith('image/'))) {
    // Ưu tiên OCR 4 lớp (lọc dấu đỏ + tăng tương phản + Google Drive OCR v2.6 -> fallback Tesseract offline)
    if (typeof runHardenedOcrForFile === 'function') {
      const hRes = await runHardenedOcrForFile(file);
      if (hRes && hRes.text) return String(hRes.text);
    }
    const Tess = typeof ensureLib === 'function' ? await ensureLib('Tesseract') : window.Tesseract;
    if (!Tess) throw new Error('Chưa tải được bộ OCR ảnh (Tesseract).');
    const r = await Tess.recognize(file, 'vie');
    return (r && r.data && r.data.text) ? r.data.text : '';
  }
  return file.text();
}

function checkShiftShortageForLeaveSlip(slip) {
  if (!slip || !slip.pid || !slip.from || !slip.to) return { level: 'none', text: '' };
  if (typeof state === 'undefined' || !state.schedDays || typeof state.schedDays !== 'object') {
    return { level: 'none', text: '' };
  }
  const staff = Array.isArray(state.staff) ? state.staff.find(p => String(p.id) === String(slip.pid)) : null;
  if (!staff || !staff.team || staff.team === 5) {
    return { level: 'ok', text: 'Khối HC (không ảnh hưởng ca)' };
  }
  const dates = anExpandDates(slip.from, slip.to);
  const warnings = [];
  let matchedDays = 0;

  for (const iso of dates) {
    const dayRec = state.schedDays[iso];
    if (!dayRec || !Array.isArray(dayRec.shifts)) continue;
    for (const sh of dayRec.shifts) {
      if (Number(sh.team) !== Number(staff.team) - 1) continue;
      matchedDays++;
      const minH = Number(sh.minH) || (state.config && Number(state.config.minH)) || 9;
      if (typeof getEffectiveShiftRoster === 'function') {
        try {
          const eff = getEffectiveShiftRoster(dayRec, sh.idx);
          const alreadyAbsent = eff.absentMap && eff.absentMap.has(staff.id);
          const remain = alreadyAbsent ? eff.presentCount : (eff.presentCount - 1);
          if (remain < minH) {
            warnings.push(`${anFmtDM(iso)} Ca ${sh.name || (sh.idx === 0 ? 'Ngày' : 'Đêm')}: còn ${remain}/${minH}`);
          }
        } catch (_) {}
      } else {
        const teamCount = state.staff.filter(p => p.active !== false && Number(p.team) === Number(staff.team)).length;
        if (teamCount - 1 < minH) {
          warnings.push(`${anFmtDM(iso)} Ca ${sh.name || (sh.idx === 0 ? 'Ngày' : 'Đêm')}: còn ${teamCount - 1}/${minH}`);
        }
      }
    }
  }

  if (warnings.length) {
    return { level: 'warn', text: `⚠️ Thiếu quân số: ${warnings.slice(0, 2).join(', ')}${warnings.length > 2 ? ` (+${warnings.length - 2})` : ''}` };
  }
  if (matchedDays > 0) {
    return { level: 'ok', text: `✅ Trùng ${matchedDays} ca (đủ người)` };
  }
  return { level: 'info', text: 'Chưa có lịch trực kỳ này' };
}

function updatePendingSlipStaff(idx, pidVal) {
  const s = annualPendingSlips[idx];
  if (!s) return;
  const staff = (typeof state !== 'undefined' && Array.isArray(state.staff))
    ? state.staff.find(p => String(p.id) === String(pidVal))
    : null;
  if (!staff) return;
  s.pid = staff.id;
  s.mnv = staff.code || '';
  s.name = staff.name;
  s.team = staff.team || 0;
  renderAnnualSlipPreview();
}

async function importLeaveSlipToAnnualAndSchedule(fileList, preParsedList = null) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  const box = document.getElementById('annualSlipPreviewBox');
  if (box) {
    box.hidden = false;
    box.innerHTML = `<div class="msg info small">⏳ Đang quét <b>${files.length} giấy nghỉ phép</b> (ưu tiên Google Drive OCR + lọc dấu đỏ), tự nhận diện Tổ &amp; kiểm tra thiếu quân số ca trực…</div>`;
  }
  const found = [];
  const errors = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const pre = Array.isArray(preParsedList) ? preParsedList[i] : null;
    try {
      const txt = await extractTextFromAnySlipFile(f, pre);
      const slips = parseLeaveSlipText(txt, f.name);
      found.push(...slips);
    } catch (err) {
      errors.push(`${f.name}: ${err.message || err}`);
    }
  }
  annualPendingSlips = found;
  renderAnnualSlipPreview(errors);
}

function renderAnnualSlipPreview(errors = []) {
  const box = document.getElementById('annualSlipPreviewBox');
  if (!box) return;
  if (!annualPendingSlips.length) {
    box.hidden = false;
    box.innerHTML = `<div class="msg warn small">⚠️ Chưa nhận diện được nhân sự thuộc Đội CHKN trong giấy phép vừa tải.${errors.length ? '<br>' + esc(errors.join(' · ')) : ' Hãy đảm bảo danh sách nhân sự ở Tab 1 đã nạp và giấy phép có rõ Họ tên + ngày nghỉ (DD/MM/YYYY).'} <button type="button" class="btn sm ghost" onclick="clearAnnualSlipPreview()">Đóng</button></div>`;
    return;
  }

  const activeStaff = (typeof state !== 'undefined' && Array.isArray(state.staff))
    ? state.staff.filter(p => p && p.active !== false)
    : [];

  const rowsHtml = annualPendingSlips.map((s, i) => {
    const teamLbl = s.team === 5 ? 'Hành chính' : (s.team ? `Tổ ${s.team}` : 'Chưa phân tổ');
    const daysCnt = anExpandDates(s.from, s.to).length;
    const shortage = checkShiftShortageForLeaveSlip(s);
    const staffOpts = activeStaff.length
      ? activeStaff.map(p => `<option value="${esc(p.id)}" ${String(p.id) === String(s.pid) ? 'selected' : ''}>${esc(p.name)} (${p.team === 5 ? 'HC' : 'Tổ ' + (p.team || '?')})</option>`).join('')
      : `<option value="${esc(s.pid)}">${esc(s.name)}</option>`;
    const warnHtml = shortage.text
      ? `<div class="small" style="margin-top:3px;color:${shortage.level === 'warn' ? 'var(--bad)' : (shortage.level === 'ok' ? 'var(--ok)' : 'var(--mu)')};font-weight:${shortage.level === 'warn' ? '700' : '500'}">${esc(shortage.text)}</div>`
      : '';
    return `
      <tr>
        <td style="text-align:center"><input type="checkbox" ${s.checked ? 'checked' : ''} onchange="annualPendingSlips[${i}].checked=this.checked" /></td>
        <td>
          <select style="min-width:155px;font-weight:600" onchange="updatePendingSlipStaff(${i}, this.value)">${staffOpts}</select>
          ${warnHtml}
        </td>
        <td style="white-space:nowrap"><span class="pill teal">${esc(teamLbl)}</span></td>
        <td>
          <select onchange="annualPendingSlips[${i}].code=this.value" style="min-width:68px">
            ${['F','OM','CT','TS','DC','KO'].map(c => `<option value="${c}" ${s.code===c?'selected':''}>${c}</option>`).join('')}
          </select>
        </td>
        <td><input type="date" value="${esc(s.from)}" onchange="annualPendingSlips[${i}].from=this.value;renderAnnualSlipPreview()" /></td>
        <td><input type="date" value="${esc(s.to)}" onchange="annualPendingSlips[${i}].to=this.value;renderAnnualSlipPreview()" /></td>
        <td style="white-space:nowrap"><b>${daysCnt} ngày</b></td>
      </tr>
    `;
  }).join('');

  box.hidden = false;
  box.innerHTML = `
    <div class="panel-band" style="border:1px solid var(--teal);margin-top:10px">
      <div class="row center between" style="gap:8px;flex-wrap:wrap;margin-bottom:8px">
        <b>📄 Đã nhận diện ${annualPendingSlips.length} đơn nghỉ phép &amp; tự đối chiếu ca trực:</b>
        <div class="row center" style="gap:6px;flex-wrap:wrap">
          <button type="button" class="btn sm" onclick="commitAnnualSlips(false)">✅ Chỉ lưu vào Sổ Phép Năm</button>
          <button type="button" class="btn sm teal" onclick="commitAnnualSlips(true)">⚡ Lưu Sổ + Chia lại Lịch trực &amp; TC</button>
          <button type="button" class="btn sm ghost" onclick="clearAnnualSlipPreview()">✕ Hủy</button>
        </div>
      </div>
      ${errors.length ? `<div class="msg warn small" style="margin-bottom:8px">⚠️ ${esc(errors.join(' · '))}</div>` : ''}
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th style="width:36px">Chọn</th>
              <th>Nhân sự &amp; Cảnh báo ca trực</th>
              <th>Tổ</th>
              <th>Loại</th>
              <th>Từ ngày</th>
              <th>Đến ngày</th>
              <th>Số ngày</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    </div>
  `;
}

function clearAnnualSlipPreview() {
  annualPendingSlips = [];
  const box = document.getElementById('annualSlipPreviewBox');
  if (box) { box.hidden = true; box.innerHTML = ''; }
}

function commitAnnualSlips(alsoUpdateSchedule = false) {
  const chosen = annualPendingSlips.filter(s => s.checked && s.from && s.to);
  if (!chosen.length) {
    if (typeof showToast === 'function') showToast('Chưa chọn đợt phép hợp lệ nào.', 'warn');
    return;
  }

  const newLeaves = [];
  for (const s of chosen) {
    for (const iso of anExpandDates(s.from, s.to)) {
      newLeaves.push({
        date: iso, pid: s.pid, mnv: s.mnv, name: s.name, team: s.team,
        code: s.code, doc: s.doc, source: s.source
      });
    }
  }
  if (chosen[0].from) annualSelectedYear = Number(chosen[0].from.slice(0, 4)) || annualSelectedYear;
  const { addedLv } = mergeIntoAnnualLedger(newLeaves, []);

  let schedMsg = '';
  if (alsoUpdateSchedule && typeof state !== 'undefined' && Array.isArray(state.leaves)) {
    let pushedToSched = 0;
    for (const s of chosen) {
      if (!s.pid) continue;
      const dup = state.leaves.some(x => x.pid === s.pid && x.code === s.code && x.from === s.from && x.to === s.to);
      if (!dup) {
        const nextId = typeof uid === 'function' ? uid() : Date.now();
        state.leaves.push({ id: nextId, pid: s.pid, code: s.code, from: s.from, to: s.to, doc: s.doc || '' });
        pushedToSched++;
      }
    }
    if (typeof generateSchedule === 'function') generateSchedule(true);
    if (typeof saveState === 'function') saveState();
    if (typeof renderAll === 'function') renderAll();
    // Đồng bộ lại các lượt tăng cường vừa tự chia ngược vào Sổ Năm
    const { addedOt } = captureCurrentScheduleToAnnualLedger();
    schedMsg = ` · Đã gắn ${pushedToSched} đợt phép vào Lịch trực & tự chia lại lịch (+${addedOt} lượt tăng cường)!`;
  }

  clearAnnualSlipPreview();
  renderAnnualTab();
  if (typeof showToast === 'function') {
    showToast(`✅ Đã lưu +${addedLv} ngày phép vào Sổ Năm ${annualSelectedYear}${schedMsg}`, 'ok');
  }
}

function syncAnnualLeavesToActiveSchedule() {
  if (typeof state === 'undefined' || !Array.isArray(state.staff) || !state.staff.length) {
    if (typeof showToast === 'function') showToast('Chưa có danh sách nhân sự ở Tab 1 để chia lịch.', 'warn');
    return;
  }
  const yr = Number(annualSelectedYear);
  const startIso = (state.config && state.config.schedStart) ? state.config.schedStart : `${yr}-01-01`;
  const daysNum = (state.config && Number(state.config.schedDays)) ? Number(state.config.schedDays) : 30;
  const startDates = anExpandDates(startIso, `${yr}-12-31`).slice(0, daysNum);
  const endIso = startDates[startDates.length - 1] || startIso;

  const relevant = annualLedger.leaveEntries.filter(x => x.date >= startIso && x.date <= endIso);
  if (!relevant.length) {
    if (typeof showToast === 'function') showToast(`Không có ngày phép nào trong Sổ Năm nằm trong kỳ lịch hiện tại (${anFmtDMY(startIso)} – ${anFmtDMY(endIso)}).`, 'warn');
    return;
  }

  // Gom ngày liên tiếp theo (nhân sự + mã nghỉ) rồi gắn vào state.leaves
  const grouped = new Map();
  for (const lv of relevant) {
    const p = anResolveStaffByName(lv.name);
    if (!p) continue;
    const k = `${p.id}|${lv.code}`;
    if (!grouped.has(k)) grouped.set(k, { pid: p.id, code: lv.code, dates: [], doc: lv.doc || '' });
    grouped.get(k).dates.push(lv.date);
  }

  let addedToSched = 0;
  for (const g of grouped.values()) {
    for (const r of anGroupConsecutiveDates(g.dates)) {
      const dup = state.leaves.some(x => x.pid === g.pid && x.code === g.code && x.from === r.from && x.to === r.to);
      if (!dup) {
        state.leaves.push({ id: typeof uid === 'function' ? uid() : Date.now(), pid: g.pid, code: g.code, from: r.from, to: r.to, doc: g.doc });
        addedToSched++;
      }
    }
  }

  if (typeof generateSchedule === 'function') generateSchedule(true);
  if (typeof saveState === 'function') saveState();
  if (typeof renderAll === 'function') renderAll();
  captureCurrentScheduleToAnnualLedger();
  if (typeof showToast === 'function') {
    showToast(`🔄 Đã đồng bộ ${addedToSched} đợt phép từ Sổ Năm sang Lịch trực (${anFmtDM(startIso)}–${anFmtDM(endIso)}) & chia lại lịch!`, 'ok');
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
  annualSelectedYear = String(y) === 'all' ? 'all' : (Number(y) || new Date().getFullYear());
  renderAnnualTab();
}

function setAnnualOtMonth(m) {
  annualOtMonthFilter = (!m || m === 'all') ? 'all' : String(m).padStart(2, '0');
  const sel = document.getElementById('selAnnualOtMonth');
  if (sel) sel.value = annualOtMonthFilter;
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

function populateAnnualStaffDatalist() {
  const dl = document.getElementById('anStaffDatalist');
  if (!dl) return;
  const staff = (typeof state !== 'undefined' && Array.isArray(state.staff)) ? state.staff : [];
  dl.innerHTML = staff
    .filter(p => p && p.name && p.active !== false)
    .map(p => {
      const tLbl = p.team === 5 ? 'HC' : (p.team ? `Tổ ${p.team}` : '');
      return `<option value="${esc(p.name)}">${esc(tLbl)}</option>`;
    })
    .join('');
}

function resetAnnualOtForm() {
  annualEditingOtId = '';
  const dt = document.getElementById('anOtDate');
  const sh = document.getElementById('anOtShift');
  const rp = document.getElementById('anOtPerson');
  const ap = document.getElementById('anOtReplaced');
  const why = document.getElementById('anOtWhy');
  const title = document.getElementById('anOtFormTitle');
  const btn = document.getElementById('btnAnOtSubmit');
  const cancelBtn = document.getElementById('btnAnOtCancelEdit');
  if (dt && !dt.value) dt.value = new Date().toISOString().slice(0, 10);
  if (sh) sh.value = 'Ngày';
  if (rp) rp.value = '';
  if (ap) ap.value = '';
  if (why) why.value = '';
  if (title) title.textContent = '➕ Ghi nhận lượt Trực Tăng cường mới';
  if (btn) btn.textContent = '➕ Ghi vào Sổ';
  if (cancelBtn) cancelBtn.hidden = true;
}

function startEditAnnualOtEntry(id) {
  const item = annualLedger.otEntries.find(x => x.id === id);
  if (!item) return;
  annualEditingOtId = item.id;
  const dt = document.getElementById('anOtDate');
  const sh = document.getElementById('anOtShift');
  const rp = document.getElementById('anOtPerson');
  const ap = document.getElementById('anOtReplaced');
  const why = document.getElementById('anOtWhy');
  const title = document.getElementById('anOtFormTitle');
  const btn = document.getElementById('btnAnOtSubmit');
  const cancelBtn = document.getElementById('btnAnOtCancelEdit');
  if (dt) dt.value = item.date || '';
  if (sh) sh.value = /đêm|dem/i.test(item.shift) ? 'Đêm' : 'Ngày';
  if (rp) rp.value = item.rName || '';
  if (ap) ap.value = item.aName || '';
  if (why) why.value = item.why || '';
  if (title) title.textContent = `✏️ Đang sửa lượt Tăng cường ngày ${anFmtDMY(item.date)}`;
  if (btn) btn.textContent = '✅ Lưu chỉnh sửa';
  if (cancelBtn) cancelBtn.hidden = false;
  const card = document.getElementById('annualQuickOtCard');
  if (card && typeof card.scrollIntoView === 'function') card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function cancelEditAnnualOtEntry() {
  resetAnnualOtForm();
}

function addManualAnnualOtEntry(manualPayload = null) {
  const dateVal = manualPayload ? String(manualPayload.date || '').trim() : String(document.getElementById('anOtDate')?.value || '').trim();
  const shiftVal = manualPayload ? String(manualPayload.shift || 'Ngày').trim() : String(document.getElementById('anOtShift')?.value || 'Ngày').trim();
  const rawPerson = manualPayload ? String(manualPayload.rName || '').trim() : String(document.getElementById('anOtPerson')?.value || '').trim();
  const rawReplaced = manualPayload ? String(manualPayload.aName || '').trim() : String(document.getElementById('anOtReplaced')?.value || '').trim();
  const whyVal = manualPayload ? String(manualPayload.why || '').trim() : String(document.getElementById('anOtWhy')?.value || '').trim();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateVal)) {
    if (typeof showToast === 'function') showToast('⚠️ Vui lòng chọn đúng Ngày trực tăng cường.', 'warn');
    return null;
  }
  if (!rawPerson) {
    if (typeof showToast === 'function') showToast('⚠️ Vui lòng nhập họ tên Người trực tăng cường.', 'warn');
    return null;
  }

  const matchedR = anResolveStaffByName(rawPerson);
  const matchedA = rawReplaced ? anResolveStaffByName(rawReplaced) : null;
  const year = Number(dateVal.slice(0, 4)) || new Date().getFullYear();

  const entryData = {
    year,
    date: dateVal,
    shift: /đêm|dem/i.test(shiftVal) ? 'Đêm' : 'Ngày',
    rName: matchedR ? matchedR.name : anClean(rawPerson),
    rMnv: matchedR ? (matchedR.code || '') : '',
    rTeam: matchedR ? (Number(matchedR.team) || 0) : 0,
    aName: matchedA ? matchedA.name : anClean(rawReplaced),
    why: anClean(whyVal),
    source: 'Ghi trực tiếp Sổ TC'
  };

  if (annualEditingOtId && !manualPayload) {
    const idx = annualLedger.otEntries.findIndex(x => x.id === annualEditingOtId);
    if (idx >= 0) {
      annualLedger.otEntries[idx] = { ...annualLedger.otEntries[idx], ...entryData };
      annualLedger.otEntries.sort((a, b) => a.date.localeCompare(b.date) || a.shift.localeCompare(b.shift, 'vi'));
      saveAnnualLedger();
      resetAnnualOtForm();
      renderAnnualTab();
      if (typeof showToast === 'function') showToast(`✅ Đã cập nhật lượt tăng cường của ${entryData.rName}. Bấm "💾 Lưu & Đồng bộ Drive" để đẩy lên các thiết bị khác.`, 'ok');
      return annualLedger.otEntries[idx];
    }
  }

  const { addedOt } = mergeIntoAnnualLedger([], [entryData]);
  if (annualSelectedYear !== 'all' && Number(annualSelectedYear) !== year) {
    annualSelectedYear = year;
  }
  if (!manualPayload) resetAnnualOtForm();
  renderAnnualTab();
  if (typeof showToast === 'function') {
    showToast(
      addedOt
        ? `⚡ Đã ghi lượt tăng cường: ${entryData.rName} (${anFmtDMY(dateVal)} · Ca ${entryData.shift}). Bấm "💾 Lưu & Đồng bộ Drive" để đồng bộ!`
        : 'ℹ️ Lượt trực tăng cường này đã có sẵn trong Sổ.',
      addedOt ? 'ok' : 'warn'
    );
  }
  return entryData;
}

function deleteAnnualOtEntry(id) {
  if (!confirm('Xóa lượt trực tăng cường này khỏi Sổ?')) return;
  if (annualEditingOtId === id) resetAnnualOtForm();
  annualLedger.otEntries = annualLedger.otEntries.filter(x => x.id !== id);
  saveAnnualLedger();
  renderAnnualTab();
}

/* ==========================================================================
   ĐỒNG BỘ GOOGLE DRIVE TÁCH RIÊNG CHO TAB 11 (KHÔNG CAN THIỆP LÕI)
   - Bọc mỏng buildCoreSyncPayload / computeCanonicalCoreHash / applyCoreSyncPayload
     hoàn toàn bên trong file js/17-annual-leave-ot.js.
   - Khi nhấn "💾 Lưu & Đồng bộ Drive" -> đẩy lên CHKN_Core_Latest.json (tự mã hóa
     AES-256 nếu bật bảo mật) -> mọi thiết bị đang đăng nhập tự động tải về.
   - Nếu xóa Tab 11 & file js/17-annual-leave-ot.js -> 0% ảnh hưởng tới App gốc.
   ========================================================================== */

function anQuickHash(str) {
  if (typeof chknQuickHash === 'function') return chknQuickHash(str);
  if (typeof quickHashStr === 'function') return quickHashStr(str);
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function computeAnnualLedgerCanonicalStr(ledgerObj) {
  if (!ledgerObj || typeof ledgerObj !== 'object') return '';
  const leaves = Array.isArray(ledgerObj.leaveEntries)
    ? ledgerObj.leaveEntries.map(x => [x.year, x.date, anClean(x.name), x.team || 0, x.code || 'F', anClean(x.doc || '')]).sort()
    : [];
  const ots = Array.isArray(ledgerObj.otEntries)
    ? ledgerObj.otEntries.map(x => [x.year, x.date, anClean(x.shift), anClean(x.rName), x.rTeam || 0, anClean(x.aName || ''), anClean(x.why || '')]).sort()
    : [];
  const quotas = (ledgerObj.quotaByKey && typeof ledgerObj.quotaByKey === 'object')
    ? Object.keys(ledgerObj.quotaByKey).sort().map(k => [k, Number(ledgerObj.quotaByKey[k]) || 12])
    : [];
  if (!leaves.length && !ots.length && !quotas.length) return '';
  return JSON.stringify({ leaves, ots, quotas });
}

function buildAnnualLedgerSyncSnapshot() {
  const hasContent = annualLedger.leaveEntries.length > 0 ||
    annualLedger.otEntries.length > 0 ||
    Object.keys(annualLedger.quotaByKey || {}).length > 0 ||
    !!annualLedger.updatedAt;
  if (!hasContent) return null;
  return {
    version: 1,
    updatedAt: annualLedger.updatedAt || new Date().toISOString(),
    leaveEntries: annualLedger.leaveEntries,
    otEntries: annualLedger.otEntries,
    quotaByKey: annualLedger.quotaByKey || {},
    revisionLog: Array.isArray(annualLedger.revisionLog) ? annualLedger.revisionLog.slice(0, 30) : []
  };
}

function applyAnnualLedgerSyncSnapshot(snap) {
  if (!snap || typeof snap !== 'object') return false;
  const clock = typeof fmtSyncClockNow === 'function' ? fmtSyncClockNow() : new Date().toTimeString().slice(0, 5);
  annualLedger = {
    version: 1,
    updatedAt: String(snap.updatedAt || new Date().toISOString()),
    lastSyncedAt: clock,
    lastCapturedSchedDigest: annualLedger.lastCapturedSchedDigest || '',
    leaveEntries: Array.isArray(snap.leaveEntries) ? snap.leaveEntries : [],
    otEntries: Array.isArray(snap.otEntries) ? snap.otEntries : [],
    quotaByKey: (snap.quotaByKey && typeof snap.quotaByKey === 'object') ? snap.quotaByKey : {},
    revisionLog: Array.isArray(snap.revisionLog) ? snap.revisionLog.slice(0, 30) : []
  };
  annualDriveSyncStatus = 'idle';
  saveAnnualLedger({ fromRemote: true });
  renderAnnualTab();
  return true;
}

function updateAnnualDriveSyncBadge() {
  const b = document.getElementById('annualDriveSyncBadge');
  if (!b) return;
  const configured = typeof isDriveBridgeConfigured === 'function' && isDriveBridgeConfigured();
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;

  b.classList.remove('valid', 'soon', 'expired', 'teal');
  if (annualDriveSyncStatus === 'syncing') {
    b.classList.add('teal');
    b.textContent = '🔄 Đang lưu lên Drive & đồng bộ các thiết bị…';
    return;
  }
  if (!configured) {
    b.classList.add('soon');
    b.textContent = annualDriveDirty
      ? '💾 Đã lưu máy (chưa nối Drive ở Tab 9)'
      : '⚠️ Chưa kết nối Drive (cài ở Tab 9)';
    return;
  }
  if (offline) {
    b.classList.add('soon');
    b.textContent = annualDriveDirty
      ? '📴 Ngoại tuyến — chờ mạng để đẩy Drive'
      : '📴 Ngoại tuyến (đã lưu máy)';
    return;
  }
  if (annualDriveDirty) {
    b.classList.add('soon');
    b.textContent = '🟡 Có thay đổi chưa nhấn Lưu lên Drive';
    return;
  }
  b.classList.add('valid');
  b.textContent = annualLedger.lastSyncedAt
    ? `☁️ Đã đồng bộ Drive (${annualLedger.lastSyncedAt})`
    : '☁️ Sẵn sàng đồng bộ Drive';
}

function installAnnualLedgerDriveSyncHook() {
  const g = typeof globalThis !== 'undefined' ? globalThis : window;
  if (!g || g.__chknAnnualDriveHooked) return;

  // Ưu tiên Sổ đăng ký Miền dữ liệu chuẩn (js/01 + js/11) — không monkey-patch chồng lớp
  if (typeof g.registerSyncDomain === 'function') {
    g.registerSyncDomain({
      payloadKey: 'annualLedgerSandbox',
      hashTag: 'annual',
      lsKey: ANNUAL_LEDGER_KEY,
      exportSnapshot: buildAnnualLedgerSyncSnapshot,
      canonicalStr: computeAnnualLedgerCanonicalStr,
      applySnapshot: applyAnnualLedgerSyncSnapshot
    });
    g.__chknAnnualDriveHooked = true;
    return;
  }

  // Fallback cho môi trường test cô lập không nạp js/01
  if (typeof g.computeCanonicalCoreHash === 'function') {
    const origHash = g.computeCanonicalCoreHash;
    g.computeCanonicalCoreHash = function wrappedComputeCanonicalCoreHash(data) {
      const base = origHash(data);
      if (data && data.annualLedgerSandbox && typeof data.annualLedgerSandbox === 'object') {
        const canon = computeAnnualLedgerCanonicalStr(data.annualLedgerSandbox);
        if (canon) return anQuickHash(base + '|annual|' + canon);
      }
      return base;
    };
  }

  if (typeof g.buildCoreSyncPayload === 'function') {
    const origBuild = g.buildCoreSyncPayload;
    g.buildCoreSyncPayload = function wrappedBuildCoreSyncPayload() {
      const payload = origBuild();
      const snap = buildAnnualLedgerSyncSnapshot();
      if (payload && snap) {
        payload.annualLedgerSandbox = snap;
        if (typeof g.computeCanonicalCoreHash === 'function') {
          payload.coreHash = g.computeCanonicalCoreHash(payload);
        }
      }
      return payload;
    };
  }

  if (typeof g.applyCoreSyncPayload === 'function') {
    const origApply = g.applyCoreSyncPayload;
    g.applyCoreSyncPayload = async function wrappedApplyCoreSyncPayload(data) {
      const res = await origApply(data);
      if (data && data.annualLedgerSandbox && typeof data.annualLedgerSandbox === 'object') {
        applyAnnualLedgerSyncSnapshot(data.annualLedgerSandbox);
      }
      return res;
    };
  }

  g.__chknAnnualDriveHooked = true;
}

async function saveAndSyncAnnualLedgerToDrive() {
  // 1. Lưu chắc chắn xuống máy trước
  annualLedger.updatedAt = new Date().toISOString();
  saveAnnualLedger();

  const configured = typeof isDriveBridgeConfigured === 'function' && isDriveBridgeConfigured();
  if (!configured) {
    annualDriveSyncStatus = 'unconfigured';
    updateAnnualDriveSyncBadge();
    if (typeof showToast === 'function') {
      showToast('💾 Đã lưu Sổ trên máy này. Để tự lưu lên Drive & đồng bộ sang điện thoại/PC khác, hãy kết nối Google Drive ở Tab 9.', 'warn');
    }
    return { ok: true, localOnly: true };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    annualDriveSyncStatus = 'offline';
    if (typeof notifyLocalDataChanged === 'function') notifyLocalDataChanged('Sổ Phép & Tăng cường');
    updateAnnualDriveSyncBadge();
    if (typeof showToast === 'function') {
      showToast('📴 Đã lưu trên máy! Khi có mạng trở lại, ứng dụng sẽ tự động đẩy lên Drive & tải về các thiết bị khác.', 'warn');
    }
    return { ok: true, offline: true };
  }

  // 2. Đẩy ngay lên Google Drive qua máy đồng bộ 2 chiều sẵn có
  annualDriveSyncStatus = 'syncing';
  updateAnnualDriveSyncBadge();
  try {
    if (typeof driveCfg !== 'undefined' && driveCfg) {
      driveCfg.pendingLocalSync = true;
      driveCfg.pendingLocalEditedAt = new Date().toISOString();
      if (typeof persistDriveCfg === 'function') persistDriveCfg();
    }
    if (typeof syncWithDriveAuto !== 'function') {
      throw new Error('Không tìm thấy bộ đồng bộ Google Drive (Tab 9).');
    }
    const res = await syncWithDriveAuto('manual', { showFeedback: false });
    if (res && res.ok) {
      const clock = typeof fmtSyncClockNow === 'function' ? fmtSyncClockNow() : new Date().toTimeString().slice(0, 5);
      annualLedger.lastSyncedAt = clock;
      annualDriveSyncStatus = 'idle';
      saveAnnualLedger({ synced: true });
      if (typeof showToast === 'function') {
        showToast(`☁️ Đã lưu Sổ lên Google Drive lúc ${clock} — tất cả thiết bị đăng nhập sẽ tự động tải về!`, 'ok');
      }
      return { ok: true, action: res.action || 'pushed' };
    }
    annualDriveSyncStatus = (res && res.status) || 'error';
    updateAnnualDriveSyncBadge();
    if (typeof showToast === 'function') {
      const msg = (res && res.status === 'conflict')
        ? '⚠️ Drive có bản mới hơn từ thiết bị khác — hãy chọn bản chuẩn trong hộp thoại hiện ra.'
        : '⚠️ Đã lưu trên máy nhưng chưa đẩy lên Drive được. Vui lòng kiểm tra kết nối ở Tab 9.';
      showToast(msg, 'warn');
    }
    return { ok: false, status: res && res.status };
  } catch (err) {
    annualDriveSyncStatus = 'error';
    updateAnnualDriveSyncBadge();
    if (typeof showToast === 'function') {
      showToast('⚠️ Đã lưu trên máy, lỗi đồng bộ Drive: ' + (err.message || err), 'err');
    }
    return { ok: false, error: err.message || String(err) };
  }
}

async function pullAnnualLedgerFromDriveNow() {
  const configured = typeof isDriveBridgeConfigured === 'function' && isDriveBridgeConfigured();
  if (!configured) {
    if (typeof showToast === 'function') showToast('⚠️ Chưa kết nối Google Drive ở Tab 9.', 'warn');
    return { ok: false, status: 'unconfigured' };
  }
  annualDriveSyncStatus = 'syncing';
  updateAnnualDriveSyncBadge();
  try {
    const res = typeof syncWithDriveAuto === 'function'
      ? await syncWithDriveAuto('manual', { showFeedback: false })
      : { ok: false };
    annualDriveSyncStatus = res && res.ok ? 'idle' : 'error';
    updateAnnualDriveSyncBadge();
    if (res && res.ok && typeof showToast === 'function') {
      showToast(
        res.action === 'pulled'
          ? '☁️ Đã tải bản Sổ Phép & Tăng cường mới nhất từ Google Drive!'
          : '✅ Sổ trên thiết bị này đang khớp bản mới nhất trên Google Drive!',
        'ok'
      );
    }
    return res;
  } catch (err) {
    annualDriveSyncStatus = 'error';
    updateAnnualDriveSyncBadge();
    if (typeof showToast === 'function') showToast('⚠️ Lỗi tải từ Drive: ' + (err.message || err), 'err');
    return { ok: false, error: err.message || String(err) };
  }
}

function exportAnnualLedgerJson() {
  const isAll = String(annualSelectedYear) === 'all';
  const yr = isAll ? 'XuyenSuot' : Number(annualSelectedYear);
  const payload = {
    schema: 'chkn-annual-ledger-v1',
    year: isAll ? 'all' : Number(annualSelectedYear),
    exportedAt: new Date().toISOString(),
    leaveEntries: isAll ? annualLedger.leaveEntries : annualLedger.leaveEntries.filter(x => Number(x.year) === Number(annualSelectedYear)),
    otEntries: isAll ? annualLedger.otEntries : annualLedger.otEntries.filter(x => Number(x.year) === Number(annualSelectedYear)),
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
    if (parsed.year) annualSelectedYear = parsed.year === 'all' ? 'all' : (Number(parsed.year) || annualSelectedYear);
    saveAnnualLedger();
    renderAnnualTab();
    if (typeof showToast === 'function') {
      showToast(`♻️ Đã khôi phục Sổ: +${addedLv} ngày nghỉ, +${addedOt} lượt tăng cường! Bấm "💾 Lưu & Đồng bộ Drive" để đẩy lên các máy khác.`, 'ok');
    }
  } catch (err) {
    alert('Lỗi đọc file sao lưu Sổ Năm: ' + (err.message || err));
  }
}

function buildAnnualSummaryData(year, otMonth = 'all') {
  const isAll = String(year) === 'all';
  const yr = isAll ? 'all' : Number(year);
  const leaves = isAll
    ? annualLedger.leaveEntries.slice()
    : annualLedger.leaveEntries.filter(x => Number(x.year) === yr);
  const allYearOts = isAll
    ? annualLedger.otEntries.slice()
    : annualLedger.otEntries.filter(x => Number(x.year) === yr);
  const ots = (otMonth && otMonth !== 'all')
    ? allYearOts.filter(x => String(x.date || '').slice(5, 7) === String(otMonth).padStart(2, '0'))
    : allYearOts;

  // Gom danh sách đầy đủ nhân sự từ state.staff + những ai xuất hiện trong Sổ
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
  return { yr, leaves, ots, allYearOts, rows };
}

async function exportAnnualLedgerXlsx() {
  const XLSXLib = typeof ensureLib === 'function' ? await ensureLib('XLSX') : window.XLSX;
  if (!XLSXLib) return alert('Chưa tải được thư viện xuất Excel (XLSX).');
  const { yr, leaves, ots, rows } = buildAnnualSummaryData(annualSelectedYear, 'all');
  const yrLabel = yr === 'all' ? 'XuyenSuot' : String(yr);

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
  XLSXLib.utils.book_append_sheet(wb, XLSXLib.utils.json_to_sheet(sh1), `TongHop_Phep_${yrLabel}`.slice(0, 31));

  // Sheet 2: Tổng hợp Tăng cường
  const sh2 = rows.slice().sort((a, b) => b.otTotal - a.otTotal || a.name.localeCompare(b.name, 'vi')).map((r, i) => ({
    STT: i + 1,
    MNV: r.mnv,
    'Họ và tên': r.name,
    'Tổ': r.team === 5 ? 'HC' : (r.team ? `Tổ ${r.team}` : ''),
    'Tổng lượt tăng cường': r.otTotal,
    'TC Ca Ngày': r.otDay,
    'TC Ca Đêm': r.otNight,
    'Các ngày trực tăng cường': r.otDetails.map(x => `${anFmtDMY(x.date)}(${x.shift}${x.aName ? ' thay ' + x.aName : ''})`).join(', ')
  }));
  XLSXLib.utils.book_append_sheet(wb, XLSXLib.utils.json_to_sheet(sh2), `TongHop_TC_${yrLabel}`.slice(0, 31));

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
  XLSXLib.utils.book_append_sheet(wb, XLSXLib.utils.json_to_sheet(sh3), `NhatKy_${yrLabel}`.slice(0, 31));

  const out = XLSXLib.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const fname = `CHKN_TongKet_Phep_TangCuong_${yrLabel}.xlsx`;
  if (typeof openSmartExportModal === 'function') openSmartExportModal(blob, fname, 'schedExport');
  else if (typeof downloadBlobRaw === 'function') downloadBlobRaw(blob, fname);
}

function copyAnnualZaloSummary() {
  const { yr, rows } = buildAnnualSummaryData(annualSelectedYear, annualOtMonthFilter);
  const scopeLbl = yr === 'all' ? 'XUYÊN SUỐT' : `NĂM ${yr}`;
  const fList = rows.filter(r => r.fUsed > 0);
  const otList = rows.filter(r => r.otTotal > 0).sort((a, b) => b.otTotal - a.otTotal);
  const lines = [`📊 TỔNG KẾT PHÉP & TĂNG CƯỜNG ĐỘI CHKN — ${scopeLbl}`];
  lines.push(`\n🏖️ PHÉP NĂM (F): ${fList.length} nhân sự đã nghỉ`);
  fList.slice(0, 20).forEach(r => {
    lines.push(`• ${r.name}: ${r.fUsed}/${r.quota} ngày (còn ${r.fRemain}) — ${r.fRangesText}`);
  });
  const mLbl = annualOtMonthFilter !== 'all' ? ` (Tháng ${Number(annualOtMonthFilter)})` : '';
  lines.push(`\n⚡ TRỰC TĂNG CƯỜNG${mLbl}: ${otList.reduce((s, r) => s + r.otTotal, 0)} lượt`);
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
  const isAll = String(annualSelectedYear) === 'all';
  const lbl = isAll ? 'TOÀN BỘ Sổ Phép & Tăng cường xuyên suốt' : `Sổ Năm ${annualSelectedYear}`;
  if (!confirm(`Xóa dữ liệu ${lbl} trong phân hệ thử nghiệm này? (Không ảnh hưởng Tab 0–10)`)) return;
  if (isAll) {
    annualLedger.leaveEntries = [];
    annualLedger.otEntries = [];
  } else {
    const yr = Number(annualSelectedYear);
    annualLedger.leaveEntries = annualLedger.leaveEntries.filter(x => Number(x.year) !== yr);
    annualLedger.otEntries = annualLedger.otEntries.filter(x => Number(x.year) !== yr);
  }
  saveAnnualLedger();
  renderAnnualTab();
  if (typeof showToast === 'function') showToast(`🗑️ Đã xóa sạch dữ liệu ${lbl}. Bấm "💾 Lưu & Đồng bộ Drive" nếu muốn cập nhật lên Drive.`, 'warn');
}

function renderAnnualTab() {
  updateAnnualTabBadge();
  updateAnnualDriveSyncBadge();
  populateAnnualStaffDatalist();
  const dtInput = document.getElementById('anOtDate');
  if (dtInput && !dtInput.value) dtInput.value = new Date().toISOString().slice(0, 10);

  const { yr, leaves, ots, allYearOts, rows } = buildAnnualSummaryData(annualSelectedYear, annualOtMonthFilter);
  const scopeText = yr === 'all' ? 'xuyên suốt các năm' : `năm ${yr}`;

  // Cập nhật dropdown chọn năm (có thêm mục Xuyên suốt mọi năm)
  const selY = document.getElementById('selAnnualYear');
  if (selY) {
    const years = new Set([new Date().getFullYear()]);
    if (yr !== 'all') years.add(Number(yr));
    annualLedger.leaveEntries.forEach(x => years.add(Number(x.year)));
    annualLedger.otEntries.forEach(x => years.add(Number(x.year)));
    const sortedY = Array.from(years).filter(Boolean).sort((a, b) => b - a);
    selY.innerHTML =
      `<option value="all" ${yr === 'all' ? 'selected' : ''}>🌐 Xuyên suốt mọi năm</option>` +
      sortedY.map(y => `<option value="${y}" ${yr === y ? 'selected' : ''}>Năm ${y}</option>`).join('');
  }

  // KPI 4 thẻ
  const totalF = rows.reduce((s, r) => s + r.fUsed, 0);
  const totalOther = leaves.filter(x => String(x.code).toUpperCase() !== 'F').length;
  const totalOt = allYearOts.length;
  const warnPeople = rows.filter(r => r.fRemain <= 2 && r.fUsed > 0).length;

  const setT = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setT('anKpiF', String(totalF));
  setT('anKpiFSub', `${rows.filter(r => r.fUsed > 0).length} người đã nghỉ F`);
  setT('anKpiOther', String(totalOther));
  setT('anKpiOtherSub', 'OM · CT · TS · khác');
  setT('anKpiOt', String(totalOt));
  setT('anKpiOtSub', `${new Set(allYearOts.map(x => anNorm(x.rName))).size} người đã trực TC`);
  setT('anKpiWarn', String(warnPeople));
  setT('anKpiWarnSub', 'Còn ≤ 2 ngày hoặc vượt phép');

  // Dải thống kê tăng cường xuyên suốt T1 -> T12 (bấm để lọc nhanh tháng)
  const stripEl = document.getElementById('annualOtMonthlyStrip');
  if (stripEl) {
    const counts = new Array(12).fill(0);
    allYearOts.forEach(x => {
      const m = Number(String(x.date || '').slice(5, 7));
      if (m >= 1 && m <= 12) counts[m - 1]++;
    });
    const chips = [
      `<button type="button" class="btn sm ${annualOtMonthFilter === 'all' ? 'teal' : 'ghost'}" onclick="setAnnualOtMonth('all')">Tất cả (${allYearOts.length})</button>`
    ];
    for (let m = 1; m <= 12; m++) {
      const mm = String(m).padStart(2, '0');
      const active = annualOtMonthFilter === mm;
      const cnt = counts[m - 1];
      chips.push(
        `<button type="button" class="btn sm ${active ? 'teal' : (cnt ? '' : 'ghost')}" onclick="setAnnualOtMonth('${mm}')" style="min-width:62px">T${m}: <b>${cnt}</b></button>`
      );
    }
    stripEl.innerHTML = chips.join('');
  }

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
      lvBody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:20px" class="muted small">Chưa có dữ liệu Phép ${scopeText}. Hãy bấm <b>📌 Đối soát lịch App</b> hoặc <b>📄 Nạp Giấy phép</b>!</td></tr>`;
    } else {
      lvBody.innerHTML = filteredRows.map(r => {
        const teamLbl = r.team === 5 ? 'HC' : (r.team ? `Tổ ${r.team}` : '—');
        const remCls = r.fRemain < 0 ? 'expired' : (r.fRemain <= 2 ? 'soon' : 'valid');
        return `
          <tr>
            <td><b>${esc(r.name)}</b>${r.mnv ? `<div class="small muted">${esc(r.mnv)}</div>` : ''}</td>
            <td style="white-space:nowrap">${esc(teamLbl)}</td>
            <td style="white-space:nowrap">
              <button type="button" class="btn sm ghost" data-name="${esc(r.name)}" onclick="editAnnualQuotaForPerson(this.dataset.name)" title="Bấm để sửa số ngày phép tiêu chuẩn năm">${r.quota} ngày ✏️</button>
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
      otSumBody.innerHTML = `<tr><td colspan="5" style="text-align:center;padding:20px" class="muted small">Chưa có lượt trực tăng cường nào (${scopeText}${annualOtMonthFilter !== 'all' ? ' · Tháng ' + Number(annualOtMonthFilter) : ''}). Hãy ghi trực tiếp ở khung trên hoặc nạp file lịch trực!</td></tr>`;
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
      otLogBody.innerHTML = `<tr><td colspan="5" style="text-align:center;padding:16px" class="muted small">Chưa có nhật ký tăng cường (${scopeText}).</td></tr>`;
    } else {
      otLogBody.innerHTML = filteredOts.map(x => `
        <tr>
          <td style="white-space:nowrap"><b>${anFmtDMY(x.date)}</b></td>
          <td style="white-space:nowrap"><span class="pill ${/đêm|dem/i.test(x.shift) ? 'soon' : 'valid'}">Ca ${esc(x.shift)}</span></td>
          <td><b>${esc(x.rName)}</b></td>
          <td class="small">${x.aName ? `Thay <b>${esc(x.aName)}</b>` : '—'}${x.why ? ` · ${esc(x.why)}` : ''}</td>
          <td style="white-space:nowrap">
            <button type="button" class="btn sm ghost" data-id="${esc(x.id)}" onclick="startEditAnnualOtEntry(this.dataset.id)" title="Sửa dòng này">✏️</button>
            <button type="button" class="btn sm ghost" data-id="${esc(x.id)}" onclick="deleteAnnualOtEntry(this.dataset.id)" title="Xóa dòng này">✕</button>
          </td>
        </tr>
      `).join('');
    }
  }
  renderAnnualRevisionLogAndReminder();
}

function renderAnnualRevisionLogAndReminder() {
  const banner = document.getElementById('annualSchedChangedBanner');
  if (banner) {
    const changed = hasActiveScheduleChangedSinceAnnualCapture();
    banner.hidden = !changed;
  }
  const revBox = document.getElementById('annualRevisionLogList');
  if (revBox) {
    const logs = Array.isArray(annualLedger.revisionLog) ? annualLedger.revisionLog : [];
    if (!logs.length) {
      revBox.innerHTML = '<div class="muted small">Chưa có lịch sử điều chỉnh đối soát.</div>';
    } else {
      revBox.innerHTML = logs.slice(0, 12).map(l => {
        const tm = l.ts ? new Date(l.ts).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '';
        const parts = [];
        if (l.addedLv) parts.push(`+${l.addedLv} nghỉ/ốm`);
        if (l.removedLv) parts.push(`-${l.removedLv} nghỉ cũ`);
        if (l.addedOt) parts.push(`+${l.addedOt} TC`);
        if (l.removedOt) parts.push(`-${l.removedOt} TC cũ`);
        return `<div class="small" style="padding:4px 0;border-bottom:1px dashed var(--border)"><b>${esc(tm)}</b> · Kỳ <b>${esc(l.range || '')}</b> (${esc(l.source || '')}): ${esc(parts.join(', ') || 'Khớp')}</div>`;
      }).join('');
    }
  }
}

// Cài hook đồng bộ Google Drive ngay khi nạp tệp (sau js/11-drive-sync-inbox.js)
installAnnualLedgerDriveSyncHook();

if (typeof window !== 'undefined') {
  window.addEventListener('DOMContentLoaded', () => {
    installAnnualLedgerDriveSyncHook();
    loadAnnualLedger();
    renderAnnualTab();
  });
}
