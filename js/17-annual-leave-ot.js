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

function anResolveStaffByName(rawName) {
  const n = anNorm(rawName);
  if (!n) return null;
  const list = (typeof state !== 'undefined' && Array.isArray(state.staff)) ? state.staff : [];
  for (const p of list) {
    if (p && p.name && anNorm(p.name) === n) return p;
  }
  for (const p of list) {
    if (!p || !p.name) continue;
    const pn = anNorm(p.name);
    if (pn.endsWith(' ' + n) || n.endsWith(' ' + pn)) return p;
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

    if (days[0] && days[0].iso) {
      annualSelectedYear = Number(days[0].iso.slice(0, 4)) || annualSelectedYear;
    }
    const { addedLv, addedOt } = mergeIntoAnnualLedger(newLeaves, newOts);
    renderAnnualTab();
    if (typeof showToast === 'function') {
      showToast(`📥 Đã đọc ${days.length} ngày từ "${file.name}" vào Sổ Năm ${annualSelectedYear}: +${addedLv} ngày phép, +${addedOt} lượt tăng cường!`, 'ok');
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

function parseLeaveSlipText(rawText, sourceName = '') {
  const text = String(rawText || '').replace(/\u00a0/g, ' ');
  const normText = anNorm(text);
  const staffList = (typeof state !== 'undefined' && Array.isArray(state.staff))
    ? state.staff.filter(p => p && p.active !== false)
    : [];

  // 1. Xác định loại nghỉ phép từ nội dung giấy
  let code = 'F';
  if (/(nghi\s*om|benh\s*vien|dieu\s*tri|\bom\b)/.test(normText)) code = 'OM';
  else if (/(cong\s*tac|cu\s*di\s*hoc|huan\s*luyen|dao\s*tao|tap\s*huan|\bct\b)/.test(normText)) code = 'CT';
  else if (/(thai\s*san|\bts\b)/.test(normText)) code = 'TS';
  else if (/(khong\s*luong|\bko\b)/.test(normText)) code = 'KO';
  else if (/(viec\s*rieng|doi\s*ca|\bdc\b)/.test(normText)) code = 'DC';

  // 2. Bắt số công văn / quyết định (nếu có)
  const docM = /(?:số|cv|qđ|giấy\s*phép)\s*[:.]?\s*([0-9]{1,5}\s*\/[A-ZĐ0-9\-]+)/i.exec(text);
  const doc = docM ? anClean(docM[1]) : anClean(sourceName.replace(/\.[^.]+$/, ''));

  // 3. Bắt khoảng ngày nghỉ ("từ ngày DD/MM/YYYY đến ngày DD/MM/YYYY" hoặc "từ DD/MM đến DD/MM/YYYY")
  let fromIso = '', toIso = '';
  const rangeRx = /t[ừu]\s*(?:ng[àa]y\s*)?(\d{1,2})\s*[\/\-\.]\s*(\d{1,2})(?:\s*[\/\-\.]\s*(\d{2,4}))?\s*(?:đ[ếe]n|t[ớo]i|[-–—])\s*(?:h[ếe]t\s*)?(?:ng[àa]y\s*)?(\d{1,2})\s*[\/\-\.]\s*(\d{1,2})(?:\s*[\/\-\.]\s*(\d{2,4}))?/i;
  const rm = rangeRx.exec(text);
  if (rm) {
    const yrEnd = rm[6] || rm[3] || String(annualSelectedYear);
    const yrStart = rm[3] || yrEnd;
    fromIso = anParseDateToIso(rm[1], rm[2], yrStart);
    toIso = anParseDateToIso(rm[4], rm[5], yrEnd);
  } else {
    const singleRx = /ng[àa]y\s*(\d{1,2})\s*[\/\-\.]\s*(\d{1,2})\s*[\/\-\.]\s*(\d{2,4})/i;
    const sm = singleRx.exec(text);
    if (sm) {
      fromIso = anParseDateToIso(sm[1], sm[2], sm[3]);
      toIso = fromIso;
    }
  }

  // 4. Tìm tất cả nhân sự Đội CHKN có tên hoặc MNV xuất hiện trong giấy phép
  const matchedStaff = [];
  const seenIds = new Set();
  for (const p of staffList) {
    const pn = anNorm(p.name);
    const mnv = anClean(p.code || '').replace(/^0+/, '');
    const hitName = pn && pn.length >= 5 && normText.includes(pn);
    const hitMnv = mnv && mnv.length >= 4 && new RegExp(`\\b0*${mnv}\\b`).test(text);
    if ((hitName || hitMnv) && !seenIds.has(p.id)) {
      seenIds.add(p.id);
      matchedStaff.push(p);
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

async function extractTextFromAnySlipFile(file) {
  const lower = String(file.name || '').toLowerCase();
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
    const pdf = await pdfLib.getDocument({ data: await file.arrayBuffer() }).promise;
    let txt = '';
    for (let i = 1; i <= Math.min(pdf.numPages, 5); i++) {
      const page = await pdf.getPage(i);
      const tc = await page.getTextContent();
      txt += tc.items.map(it => it.str || '').join(' ') + '\n';
    }
    if (txt.trim().length < 20 && typeof ensureLib === 'function') {
      const Tess = await ensureLib('Tesseract');
      if (Tess) {
        const page = await pdf.getPage(1);
        const vp = page.getViewport({ scale: 2 });
        const cvs = document.createElement('canvas');
        cvs.width = vp.width; cvs.height = vp.height;
        await page.render({ canvasContext: cvs.getContext('2d'), viewport: vp }).promise;
        const r = await Tess.recognize(cvs, 'vie');
        txt = (r && r.data && r.data.text) ? r.data.text : txt;
      }
    }
    return txt;
  }
  if (/\.(png|jpe?g|webp|bmp)$/i.test(lower)) {
    const Tess = typeof ensureLib === 'function' ? await ensureLib('Tesseract') : window.Tesseract;
    if (!Tess) throw new Error('Chưa tải được bộ OCR ảnh (Tesseract).');
    const r = await Tess.recognize(file, 'vie');
    return (r && r.data && r.data.text) ? r.data.text : '';
  }
  return file.text();
}

async function importLeaveSlipToAnnualAndSchedule(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  const box = document.getElementById('annualSlipPreviewBox');
  if (box) {
    box.hidden = false;
    box.innerHTML = '<div class="msg info small">⏳ Đang đọc giấy nghỉ phép &amp; tự nhận diện nhân sự, Tổ trực, ngày nghỉ…</div>';
  }
  const found = [];
  const errors = [];
  for (const f of files) {
    try {
      const txt = await extractTextFromAnySlipFile(f);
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

  const rowsHtml = annualPendingSlips.map((s, i) => {
    const teamLbl = s.team === 5 ? 'Hành chính' : (s.team ? `Tổ ${s.team}` : 'Chưa phân tổ');
    const daysCnt = anExpandDates(s.from, s.to).length;
    return `
      <tr>
        <td style="text-align:center"><input type="checkbox" ${s.checked ? 'checked' : ''} onchange="annualPendingSlips[${i}].checked=this.checked" /></td>
        <td><b>${esc(s.name)}</b><div class="small muted">${esc(s.mnv)}</div></td>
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
        <b>📄 Đã nhận diện ${annualPendingSlips.length} đơn nghỉ phép &amp; tự khớp Tổ trực:</b>
        <div class="row center" style="gap:6px;flex-wrap:wrap">
          <button type="button" class="btn sm" onclick="commitAnnualSlips(false)">✅ Chỉ lưu vào Sổ Phép Năm</button>
          <button type="button" class="btn sm teal" onclick="commitAnnualSlips(true)">⚡ Lưu Sổ Năm + Tự động Chia Lịch trực luôn</button>
          <button type="button" class="btn sm ghost" onclick="clearAnnualSlipPreview()">✕ Hủy</button>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th style="width:36px">Chọn</th>
              <th>Nhân sự Đội CHKN</th>
              <th>Tổ (Tự nhận diện)</th>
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
