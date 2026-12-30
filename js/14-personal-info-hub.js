/* ==========================================================================
   14. KHO THÔNG TIN TỔNG HỢP (A–Z) & XUẤT THÔNG TIN CÁ NHÂN
       - Nạp bất kỳ file nào (Excel/CSV/Word/PDF/Ảnh OCR/TXT) -> tự bắt khớp nhân sự
         và gom mọi thông tin vào hồ sơ cá nhân (trường chuẩn + extraFields mở rộng)
       - Xem trước & duyệt trước khi ghi (chống ghi đè nhầm dữ liệu cũ)
       - Xuất Excel (.xlsx) Thông tin cá nhân A–Z (có tick chọn trường muốn xuất)
       - Xuất Phiếu Lý lịch Cá nhân A–Z (Word .docx nhúng ảnh 3×4 & In A4 / PDF)
   ========================================================================== */
'use strict';

let infoHubPendingItems = [];
let infoHubSourceFiles = [];
let infoHubSelectedExportFields = null; // null = mặc định chọn tất cả
let infoHubDetectedFields = []; // Danh sách các trường phát hiện trong lần nạp hiện tại
let infoHubMergeMode = 'fillEmpty';
let infoHubPreviewErrors = [];
let infoHubLockedSkippedOutside = 0;
let infoHubPreviewImageUrls = [];

const INFO_HUB_BASE_FIELDS = [
  { key: 'mnv', label: 'Mã nhân viên (MNV)', group: 'basic' },
  { key: 'hoTen', label: 'Họ và tên', group: 'basic' },
  { key: 'ngaySinh', label: 'Ngày sinh', group: 'basic' },
  { key: 'noiSinh', label: 'Nơi sinh', group: 'basic' },
  { key: 'cccd', label: 'Số CCCD', group: 'basic' },
  { key: 'ngayCap', label: 'Ngày cấp CCCD', group: 'basic' },
  { key: 'sdt', label: 'Số điện thoại', group: 'basic' },
  { key: 'email', label: 'Email', group: 'basic' },
  { key: 'noiO', label: 'Nơi ở hiện tại', group: 'basic' },
  { key: 'queQuan', label: 'Quê quán', group: 'basic' },
  { key: 'chucVu', label: 'Chức vụ', group: 'work' },
  { key: 'donVi', label: 'Đơn vị công tác', group: 'work' },
  { key: 'toTruc', label: 'Tổ trực / Kíp', group: 'work' },
  { key: 'sectionGroup', label: 'Nhóm / Bộ phận', group: 'work' },
  { key: 'sectionSub', label: 'Trạm / Phân tổ', group: 'work' },
  { key: 'trinhDoChuyenMon', label: 'Trình độ chuyên môn', group: 'work' },
  { key: 'giayPhepKTVHTB', label: 'Giấy phép / Năng định', group: 'work' },
  { key: 'ngoaiNguTinHoc', label: 'Ngoại ngữ / Tin học', group: 'work' }
];

const INFO_HUB_STD_HEADER_MAP = [
  { key: 'mnv', rx: /^(mnv|ma\s*nv|ma\s*nhan\s*vien|ma\s*cb|ma\s*so|so\s*hieu|code)$/i },
  { key: 'hoTen', rx: /^(ho\s*va\s*ten|ho\s*ten|ten\s*nhan\s*vien|ho\s*ten\s*day\s*du|full\s*name)$/i },
  { key: 'ngaySinh', rx: /^(ngay\s*sinh|nam\s*sinh|ngay\s*thang\s*nam\s*sinh|dob|sinh\s*ngay)$/i },
  { key: 'noiSinh', rx: /^(noi\s*sinh)$/i },
  { key: 'cccd', rx: /^(cccd|so\s*cccd|cmnd|so\s*cmnd|cmnd\s*cccd|cccd\s*cmnd|so\s*dinh\s*danh)$/i },
  { key: 'ngayCap', rx: /^(ngay\s*cap|ngay\s*cap\s*cccd|ngay\s*cap\s*cmnd)$/i },
  { key: 'sdt', rx: /^(sdt|so\s*dt|dien\s*thoai|so\s*dien\s*thoai|di\s*dong|phone|mobile|lien\s*he)$/i },
  { key: 'email', rx: /^(email|e\s*mail|thu\s*dien\s*tu|gmail)$/i },
  { key: 'noiO', rx: /^(noi\s*o|noi\s*o\s*hien\s*tai|dia\s*chi|cho\s*o\s*hien\s*nay|thuong\s*tru|tam\s*tru)$/i },
  { key: 'queQuan', rx: /^(que\s*quan|nguyen\s*quan)$/i },
  { key: 'chucVu', rx: /^(chuc\s*vu|chuc\s*danh|vi\s*tri|cong\s*viec)$/i },
  { key: 'donVi', rx: /^(don\s*vi|phong\s*ban|bo\s*phan|co\s*quan|doi)$/i },
  { key: 'toTruc', rx: /^(to\s*truc|to|kip|kip\s*truc|ca\s*truc)$/i },
  { key: 'trinhDoChuyenMon', rx: /^(trinh\s*do|trinh\s*do\s*chuyen\s*mon|hoc\s*van|bang\s*cap)$/i },
  { key: 'giayPhepKTVHTB', rx: /^(giay\s*phep|nang\s*dinh|giay\s*phep\s*ktvhtb)$/i },
  { key: 'ngoaiNguTinHoc', rx: /^(ngoai\s*ngu|tin\s*hoc|ngoai\s*ngu\s*tin\s*hoc)$/i }
];

function infoHubNorm(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function infoHubCleanLabel(raw) {
  return String(raw || '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').replace(/[:：]+$/, '').trim();
}

function infoHubMapStdKey(rawHeader) {
  const n = infoHubNorm(rawHeader);
  if (!n || n === 'stt' || n === 'st t' || n === 'tt' || n === 'no') return '__skip__';
  for (const rule of INFO_HUB_STD_HEADER_MAP) {
    if (rule.rx.test(n)) return rule.key;
  }
  return '';
}

function infoHubCollectAllExtraKeys(recList = null) {
  const list = Array.isArray(recList) ? recList : (Array.isArray(records) ? records : []);
  const counts = new Map();
  for (const r of list) {
    if (!r || !r.extraFields || typeof r.extraFields !== 'object') continue;
    for (const [k, v] of Object.entries(r.extraFields)) {
      const ck = infoHubCleanLabel(k);
      if (!ck || !String(v ?? '').trim()) continue;
      counts.set(ck, (counts.get(ck) || 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'vi'))
    .map(([key, count]) => ({ key, count }));
}

function renderInfoHubStats() {
  const box = document.getElementById('infoHubStatsBar');
  if (!box) return;
  const list = Array.isArray(records) ? records : [];
  const extras = infoHubCollectAllExtraKeys(list);
  const peopleWithExtra = list.filter(r => r && r.extraFields && Object.values(r.extraFields).some(v => String(v ?? '').trim())).length;

  let html = `<div class="row center" style="gap:6px;flex-wrap:wrap">`;
  html += `<span class="pill teal">👥 <b>${list.length}</b> hồ sơ nhân sự</span>`;
  html += `<span class="pill ${extras.length ? 'valid' : 'none'}">🗂️ <b>${extras.length}</b> trường thông tin mở rộng A–Z</span>`;
  if (extras.length) {
    html += `<span class="pill">📋 <b>${peopleWithExtra}/${list.length}</b> người đã có dữ liệu mở rộng</span>`;
  }
  html += `</div>`;

  if (extras.length) {
    const top = extras.slice(0, 14);
    html += `<div class="row center" style="gap:5px;flex-wrap:wrap;margin-top:8px">`;
    html += `<span class="small muted" style="margin-right:2px">Trường A–Z đang có:</span>`;
    for (const ex of top) {
      html += `<button type="button" class="hint-chip" data-field="${esc(ex.key)}" onclick="filterHrByInfoHubField(this.dataset.field)" title="Bấm để lọc nhân sự có trường '${esc(ex.key)}'">${esc(ex.key)} <b>(${ex.count})</b></button>`;
    }
    if (extras.length > top.length) {
      html += `<span class="small muted">+${extras.length - top.length} trường khác</span>`;
    }
    html += `</div>`;
  }
  box.innerHTML = html;
}

function filterHrByInfoHubField(fieldName) {
  const inp = document.getElementById('inpSearchHrTable');
  if (inp) {
    inp.value = fieldName;
    if (typeof renderMainTable === 'function') renderMainTable();
    inp.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

/* ==========================================================================
   PHẦN 1: ĐỌC MỌI ĐỊNH DẠNG FILE (EXCEL / CSV / WORD / PDF / ẢNH OCR / TXT)
   ========================================================================== */
function infoHubFindStaffMatch({ mnv, cccd, hoTen }) {
  const list = Array.isArray(records) ? records : [];
  const cMnv = String(mnv || '').replace(/\s+/g, '').replace(/^0+/, '').toLowerCase();
  const cCccd = String(cccd || '').replace(/\D+/g, '');
  const cName = infoHubNorm(hoTen);

  if (cMnv && !/^auto/.test(cMnv)) {
    const hit = list.find(r => String(r.mnv || '').replace(/\s+/g, '').replace(/^0+/, '').toLowerCase() === cMnv);
    if (hit) return { record: hit, via: 'MNV' };
  }
  if (cCccd && cCccd.length >= 9) {
    const hit = list.find(r => String(r.cccd || '').replace(/\D+/g, '') === cCccd);
    if (hit) return { record: hit, via: 'CCCD' };
  }
  if (cName && cName.length >= 4) {
    const hit = list.find(r => infoHubNorm(r.hoTen) === cName);
    if (hit) return { record: hit, via: 'Họ tên' };
    // Khớp gần đúng nếu chuỗi chứa đầy đủ họ tên nhân sự
    const subHits = list.filter(r => {
      const rn = infoHubNorm(r.hoTen);
      return rn.length >= 6 && (cName.includes(rn) || rn.includes(cName));
    });
    if (subHits.length === 1) return { record: subHits[0], via: 'Họ tên gần đúng', isFuzzyMatch: true };
  }
  if (typeof fuzzyMatchChknStaff === 'function') {
    const fm = fuzzyMatchChknStaff({ mnv, cccd, hoTen }, list);
    if (fm) return fm;
  }
  return null;
}

function infoHubExtractMatrixEntries(matrix, sourceName) {
  const extracted = [];
  if (!Array.isArray(matrix) || !matrix.length) return extracted;

  // Tìm dòng tiêu đề tốt nhất trong 20 dòng đầu
  let headerRowIdx = -1;
  let bestScore = -1;
  for (let r = 0; r < Math.min(matrix.length, 20); r++) {
    const row = (matrix[r] || []).map(v => infoHubCleanLabel(v));
    const nonEmpty = row.filter(Boolean).length;
    if (nonEmpty < 2) continue;
    let score = 0;
    for (const cell of row) {
      const n = infoHubNorm(cell);
      if (!n) continue;
      if (/^(ho\s*va\s*ten|ho\s*ten|ten\s*nhan\s*vien|ho\s*dem)$/.test(n)) score += 6;
      else if (/^(mnv|ma\s*nv|ma\s*nhan\s*vien|cccd|so\s*cccd|ngay\s*sinh|chuc\s*vu|sdt|dien\s*thoai|don\s*vi|que\s*quan|stt)$/.test(n)) score += 3;
      else if (cell.length <= 45 && !/^\d+([.,/]\d+)*$/.test(cell)) score += 0.4;
    }
    if (score > bestScore && score >= 4) {
      bestScore = score;
      headerRowIdx = r;
    }
  }

  // Trường hợp bảng 2 cột dạng "Nhãn | Giá trị" của 1 cá nhân (không có bảng danh sách)
  if (headerRowIdx < 0) {
    const pairs = [];
    let fullText = '';
    for (const row of matrix) {
      const vals = (row || []).map(v => String(v ?? '').trim()).filter(Boolean);
      if (vals.length === 2 && vals[0].length <= 60) {
        pairs.push([infoHubCleanLabel(vals[0]), vals[1]]);
      }
      if (vals.length) fullText += vals.join(' ') + '\n';
    }
    if (pairs.length >= 2) {
      const kvRes = infoHubExtractFromKeyValuePairs(pairs, fullText, sourceName);
      if (kvRes.length) return kvRes;
    }
    return extracted;
  }

  // Gộp các dòng tiêu đề phụ nhiều tầng (gộp dọc/ngang 2–4 dòng, VD: "Trong ngành hàng không" -> "Ngày", hoặc "Họ" | "Tên")
  const rawH1 = matrix[headerRowIdx] || [];
  let dataStart = headerRowIdx + 1;
  let headers = rawH1.map(v => infoHubCleanLabel(v));

  const initColMnv = headers.findIndex(h => infoHubMapStdKey(h) === 'mnv');
  const initColCccd = headers.findIndex(h => infoHubMapStdKey(h) === 'cccd');
  const initColName = headers.findIndex(h => infoHubMapStdKey(h) === 'hoTen');
  const initColHoDem = headers.findIndex(h => /^(ho\s*dem|ho\s*va\s*ten\s*dem|ho)$/.test(infoHubNorm(h)));

  for (let subR = headerRowIdx + 1; subR < Math.min(matrix.length, headerRowIdx + 5); subR++) {
    const rawSub = matrix[subR] || [];
    const cleanedSub = rawSub.map(v => infoHubCleanLabel(v));
    const nonEmptyCells = cleanedSub.filter(Boolean);
    if (!nonEmptyCells.length) {
      dataStart = subR + 1;
      continue;
    }

    // Kiểm tra xem dòng này có phải dòng dữ liệu nhân sự thật không
    const subMnv = initColMnv >= 0 ? cleanedSub[initColMnv] : '';
    const subCccd = initColCccd >= 0 ? cleanedSub[initColCccd] : '';
    const subName = initColName >= 0 ? cleanedSub[initColName] : '';
    const subHoDem = initColHoDem >= 0 ? cleanedSub[initColHoDem] : '';

    const mnvLooksData = !!subMnv && /\d{3,}/.test(subMnv);
    const cccdLooksData = !!subCccd && /\d{9,12}/.test(subCccd.replace(/\D+/g, ''));
    const subHeaderTokenRx = /^(stt|st\s*t|tt|ma\s*nv|mnv|ho|ho\s*dem|ho\s*va\s*ten|ten|ngay|thang|nam|ngay\s*cap|noi\s*cap|\(\d+\)|\d{1,2})$/;
    const nameLooksData = !!subName && !subHeaderTokenRx.test(infoHubNorm(subName)) && subName.split(/\s+/).length >= 2;
    const hoDemLooksData = !!subHoDem && !subHeaderTokenRx.test(infoHubNorm(subHoDem));
    const hasDateOrSerial = cleanedSub.some(c =>
      /\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/.test(c) ||
      /^\d{4}-\d{1,2}-\d{1,2}$/.test(c) ||
      (/^\d{5}(?:\.\d+)?$/.test(c) && Number(c) >= 10000 && Number(c) <= 70000) ||
      /^\d{9,12}$/.test(c.replace(/\D+/g, ''))
    );

    if (mnvLooksData || cccdLooksData || nameLooksData || hoDemLooksData || hasDateOrSerial) {
      break;
    }

    // Dòng đánh số thứ tự cột dạng (1), (2), (3)... -> bỏ qua, không nối vào tên cột
    const isColNumberRow = nonEmptyCells.every(c => /^\(?\d{1,2}\)?$/.test(c) || /^[A-Z]$/i.test(c));
    if (isColNumberRow) {
      dataStart = subR + 1;
      continue;
    }

    // Gộp dòng tiêu đề phụ này vào headers (hỗ trợ cả ô gộp ngang cha -> con)
    const maxLen = Math.max(headers.length, cleanedSub.length);
    let lastParent = '';
    for (let c = 0; c < maxLen; c++) {
      const a = headers[c] || '';
      const b = cleanedSub[c] || '';
      if (a && !b) {
        lastParent = '';
        headers[c] = a;
      } else if (a && b) {
        lastParent = a;
        headers[c] = infoHubNorm(a) !== infoHubNorm(b) ? `${a} - ${b}` : a;
      } else if (!a && b) {
        headers[c] = lastParent ? `${lastParent} - ${b}` : b;
      } else {
        headers[c] = '';
      }
    }
    dataStart = subR + 1;
  }

  const colMnv = headers.findIndex(h => infoHubMapStdKey(h) === 'mnv');
  const colCccd = headers.findIndex(h => infoHubMapStdKey(h) === 'cccd');
  const colName = headers.findIndex(h => infoHubMapStdKey(h) === 'hoTen');
  const colHoDem = headers.findIndex(h => /^(ho\s*dem|ho\s*va\s*ten\s*dem|ho)$/.test(infoHubNorm(h)));
  const colTen = headers.findIndex((h, idx) => idx !== colHoDem && /^(ten)$/.test(infoHubNorm(h)));

  if (colMnv < 0 && colCccd < 0 && colName < 0 && (colHoDem < 0 || colTen < 0)) {
    return extracted;
  }

  for (let r = dataStart; r < matrix.length; r++) {
    const row = matrix[r] || [];
    const mnv = colMnv >= 0 ? String(row[colMnv] ?? '').trim() : '';
    const cccd = colCccd >= 0 ? String(row[colCccd] ?? '').trim() : '';
    let hoTen = colName >= 0 ? String(row[colName] ?? '').trim() : '';
    if (!hoTen && colHoDem >= 0 && colTen >= 0) {
      hoTen = `${String(row[colHoDem] ?? '').trim()} ${String(row[colTen] ?? '').trim()}`.trim();
    }
    if (!mnv && !cccd && !hoTen) continue;
    // Bỏ qua dòng tổng cộng / tiêu đề nhóm
    if (/^(tong\s*cong|tong\s*so|cong|stt|ho\s*va\s*ten)$/.test(infoHubNorm(hoTen))) continue;

    const stdFields = {};
    const extraFields = {};
    for (let c = 0; c < headers.length; c++) {
      if (c === colHoDem || c === colTen) continue;
      const hLabel = headers[c];
      if (!hLabel) continue;
      let val = String(row[c] ?? '').trim();
      if (!val) continue;
      const stdKey = infoHubMapStdKey(hLabel);
      if (stdKey === '__skip__') continue;
      if (typeof normalizeExcelDateStr === 'function') {
        val = normalizeExcelDateStr(val, stdKey || hLabel);
      }
      if (stdKey) {
        stdFields[stdKey] = stdKey === 'cccd' && typeof normalizeCccd === 'function' ? normalizeCccd(val) : val;
      } else {
        extraFields[hLabel] = val;
      }
    }
    if (hoTen && !stdFields.hoTen) stdFields.hoTen = hoTen;
    if (mnv && !stdFields.mnv) stdFields.mnv = mnv;
    if (cccd && !stdFields.cccd) stdFields.cccd = cccd;

    if (Object.keys(stdFields).length > 0 || Object.keys(extraFields).length > 0) {
      extracted.push({ mnv, cccd, hoTen, stdFields, extraFields, sourceName });
    }
  }
  return extracted;
}

function infoHubExtractFromKeyValuePairs(pairs, fullText, sourceName) {
  const stdFields = {};
  const extraFields = {};
  for (const [rawK, rawV] of pairs) {
    const k = infoHubCleanLabel(rawK);
    const v = String(rawV || '').trim();
    if (!k || !v || k.length > 65) continue;
    const stdKey = infoHubMapStdKey(k);
    if (stdKey === '__skip__') continue;
    if (stdKey) stdFields[stdKey] = v;
    else extraFields[k] = v;
  }

  let match = infoHubFindStaffMatch({
    mnv: stdFields.mnv,
    cccd: stdFields.cccd,
    hoTen: stdFields.hoTen
  });
  if (!match && fullText) {
    const nt = infoHubNorm(fullText);
    const hits = (records || []).filter(r => {
      const rn = infoHubNorm(r.hoTen);
      return rn.length >= 6 && nt.includes(rn);
    });
    if (hits.length === 1) {
      match = { record: hits[0], via: 'Nhận diện trong văn bản' };
    }
  }
  if (!match && !stdFields.hoTen && !stdFields.mnv) return [];
  return [{
    mnv: stdFields.mnv || (match ? match.record.mnv : ''),
    cccd: stdFields.cccd || (match ? match.record.cccd : ''),
    hoTen: stdFields.hoTen || (match ? match.record.hoTen : ''),
    stdFields,
    extraFields,
    sourceName
  }];
}

function infoHubDetectOcrDateFieldLabel(normText) {
  if (/trong\s*nganh\s*hang\s*khong|vao\s*nganh\s*hang\s*khong|nganh\s*hang\s*khong/.test(normText)) {
    return { kind: 'extra', key: 'Ngày vào ngành hàng không' };
  }
  if (/ngay\s*vao\s*dang/.test(normText)) return { kind: 'extra', key: 'Ngày vào Đảng' };
  if (/ngay\s*tuyen\s*dung|ngay\s*vao\s*cong\s*ty|ngay\s*vao\s*don\s*vi/.test(normText)) {
    return { kind: 'extra', key: 'Ngày tuyển dụng' };
  }
  if (/ngay\s*cap\s*cccd|ngay\s*cap\s*cmnd/.test(normText)) return { kind: 'std', key: 'ngayCap' };
  if (/ngay\s*sinh|nam\s*sinh/.test(normText)) return { kind: 'std', key: 'ngaySinh' };
  return { kind: 'extra', key: 'Ngày (từ OCR)' };
}

function infoHubExtractFromPlainText(text, sourceName) {
  const cleanText = String(text || '').replace(/\r/g, '\n');
  const lines = cleanText.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (!lines.length) return [];

  // 1. Khớp nhân sự theo Họ tên HOẶC MNV (giữ đúng thứ tự xuất hiện từ trên xuống dưới trong văn bản/ảnh OCR)
  const nt = infoHubNorm(cleanText);
  const rawLower = cleanText.toLowerCase();
  const matchedWithPos = [];
  for (const r of (records || [])) {
    if (!r) continue;
    const rn = infoHubNorm(r.hoTen);
    const mnvRaw = String(r.mnv || '').replace(/\s+/g, '');
    let pos = -1;
    if (rn.length >= 6) {
      const idx = nt.indexOf(rn);
      if (idx >= 0) pos = idx;
    }
    if (pos < 0 && mnvRaw.length >= 5 && /^\d+$/.test(mnvRaw)) {
      const mIdx = rawLower.indexOf(mnvRaw.toLowerCase());
      if (mIdx >= 0) pos = mIdx;
    }
    if (pos >= 0) {
      matchedWithPos.push({ rec: r, pos, normName: rn, mnvRaw });
    }
  }
  matchedWithPos.sort((a, b) => a.pos - b.pos);
  const matchedPeople = matchedWithPos.map(x => x.rec);

  // 2. Trích các dòng dạng "Nhãn: Giá trị"
  const pairs = [];
  for (const ln of lines) {
    const m = /^([^:：]{2,55})[:：]\s*(.+)$/.exec(ln);
    if (m && m[2].trim()) {
      pairs.push([m[1].trim(), m[2].trim()]);
    }
  }

  // Nếu khớp đúng 1 nhân sự (hồ sơ cá nhân / lý lịch 1 người)
  if (matchedPeople.length === 1) {
    if (pairs.length >= 1) {
      return infoHubExtractFromKeyValuePairs(pairs, cleanText, sourceName);
    }
    const p = matchedPeople[0];
    const baseTitle = sourceName.replace(/\.[^.]+$/, '').replace(/[_\-]+/g, ' ').trim() || 'Thông tin bổ sung';
    const snippet = lines.slice(0, 6).join(' | ').slice(0, 320);
    return [{
      mnv: p.mnv,
      cccd: p.cccd,
      hoTen: p.hoTen,
      stdFields: {},
      extraFields: { [baseTitle]: snippet },
      sourceName
    }];
  }

  // Nếu khớp nhiều nhân sự trong cùng văn bản (danh sách / quyết định / bảng biểu OCR)
  if (matchedPeople.length > 1) {
    const baseTitle = sourceName.replace(/\.[^.]+$/, '').replace(/[_\-]+/g, ' ').trim() || 'Thông tin từ tài liệu';
    const dateFieldTarget = infoHubDetectOcrDateFieldLabel(nt);
    const dateRx = /\b(\d{1,2}[/.-]\d{1,2}[/.-](?:19|20)\d{2})\b/g;

    // Xác định đoạn văn bản riêng của từng người (không để lẫn tên người khác trên cùng 1 dòng OCR bị dồn)
    const segments = matchedWithPos.map((entry, idx) => {
      const p = entry.rec;
      const hitLine = lines.find(ln => {
        const nln = infoHubNorm(ln);
        if (entry.normName.length >= 6 && nln.includes(entry.normName)) return true;
        if (entry.mnvRaw.length >= 5 && ln.includes(entry.mnvRaw)) return true;
        return false;
      }) || '';
      if (!hitLine) return { rec: p, seg: '' };

      // Kiểm tra xem hitLine có chứa nhiều nhân sự cùng lúc không (lỗi Google OCR dồn nhiều dòng bảng thành 1 dòng)
      const peopleOnSameLine = matchedWithPos.filter(other => {
        const nln = infoHubNorm(hitLine);
        if (other.normName.length >= 6 && nln.includes(other.normName)) return true;
        if (other.mnvRaw.length >= 5 && hitLine.includes(other.mnvRaw)) return true;
        return false;
      });

      if (peopleOnSameLine.length <= 1) {
        return { rec: p, seg: hitLine };
      }

      // Cắt đúng đoạn thuộc về riêng nhân sự này giữa vị trí của họ và nhân sự kế tiếp trên cùng dòng
      const positionsOnLine = peopleOnSameLine.map(o => {
        const nameRe = o.rec.hoTen ? new RegExp(o.rec.hoTen.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') : null;
        let pIdx = nameRe ? hitLine.search(nameRe) : -1;
        if (pIdx < 0 && o.mnvRaw.length >= 5) pIdx = hitLine.indexOf(o.mnvRaw);
        return { mnv: o.rec.mnv, idx: pIdx };
      }).filter(x => x.idx >= 0).sort((a, b) => a.idx - b.idx);

      const myPosIdx = positionsOnLine.findIndex(x => x.mnv === p.mnv);
      if (myPosIdx < 0) return { rec: p, seg: '' };
      const start = positionsOnLine[myPosIdx].idx;
      const end = myPosIdx + 1 < positionsOnLine.length ? positionsOnLine[myPosIdx + 1].idx : hitLine.length;
      return { rec: p, seg: hitLine.slice(start, end).trim(), isMergedLine: true };
    });

    // Kiểm tra xem từng đoạn riêng đã có ngày chưa; nếu chưa, kiểm tra cột ngày tách rời của Google Drive OCR
    const perRowDates = segments.map(s => {
      const m = s.seg.match(/\b(\d{1,2}[/.-]\d{1,2}[/.-](?:19|20)\d{2})\b/);
      return m ? m[1] : '';
    });
    const hasInlineDates = perRowDates.filter(Boolean).length >= Math.max(2, Math.floor(matchedPeople.length * 0.5));

    // Thu thập toàn bộ mốc ngày dạng DD/MM/YYYY hoặc DD.MM.YYYY trong văn bản OCR (loại bỏ ngày trong tên file)
    let columnarDates = null;
    if (!hasInlineDates) {
      const allDates = [];
      for (const ln of lines) {
        let m;
        dateRx.lastIndex = 0;
        while ((m = dateRx.exec(ln)) !== null) {
          allDates.push(m[1]);
        }
      }
      if (allDates.length === matchedPeople.length && allDates.length >= 2) {
        columnarDates = allDates;
      } else if (allDates.length > 0 && allDates.length !== matchedPeople.length) {
        // Thử tìm 1 đoạn liên tiếp các dòng chỉ chứa ngày có đúng số lượng bằng matchedPeople.length
        const pureDateLines = lines.map(ln => {
          const m = /^[\s|·\-]*(\d{1,2}[/.-]\d{1,2}[/.-](?:19|20)\d{2})[\s|·\-]*$/.exec(ln);
          return m ? m[1] : null;
        });
        let run = [];
        for (const d of pureDateLines) {
          if (d) run.push(d);
          else {
            if (run.length === matchedPeople.length) { columnarDates = run.slice(); break; }
            run = [];
          }
        }
        if (!columnarDates && run.length === matchedPeople.length) columnarDates = run.slice();
        if (!columnarDates && allDates.length >= 2 && Array.isArray(infoHubPreviewErrors)) {
          infoHubPreviewErrors.push(`Ảnh OCR "${sourceName}" nhận ${matchedPeople.length} nhân sự nhưng có ${allDates.length} mốc ngày (lệch dòng) — đã để trống cột ngày để tránh ghép nhầm người. Nên chụp trọn vẹn bảng không cắt mép hoặc nạp file Excel/Word gốc.`);
        }
      }
    }

    const out = [];
    for (let i = 0; i < segments.length; i++) {
      const { rec: p, seg, isMergedLine } = segments[i];
      const stdFields = {};
      const extraFields = {};

      const cccdM = seg.match(/\b(0\d{11})\b/);
      if (cccdM) stdFields.cccd = cccdM[1];
      const phoneM = seg.match(/\b(0[35789]\d{8})\b/);
      if (phoneM) stdFields.sdt = phoneM[1];
      const emailM = seg.match(/\b[^\s@]+@[^\s@]+\.[^\s@]{2,}\b/);
      if (emailM) stdFields.email = emailM[0];

      const rowDate = perRowDates[i] || (columnarDates ? columnarDates[i] : '');
      if (rowDate) {
        if (dateFieldTarget.kind === 'std') stdFields[dateFieldTarget.key] = rowDate;
        else extraFields[dateFieldTarget.key] = rowDate;
      }

      // Chỉ lưu phần text phụ nếu thực sự có nội dung bổ sung (không phải dòng OCR bị dồn chỉ còn STT/MNV)
      if (!rowDate && !isMergedLine && seg) {
        const cleanedVal = seg
          .replace(new RegExp(p.hoTen.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), '')
          .replace(p.mnv ? new RegExp(p.mnv.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g') : /$^/, '')
          .replace(/^[\s\-–.,;:|0-9]+|[\s\-–.,;:|]+$/g, '')
          .trim();
        if (cleanedVal && cleanedVal.length >= 2) {
          extraFields[baseTitle] = cleanedVal.slice(0, 260);
        }
      }

      if (Object.keys(stdFields).length > 0 || Object.keys(extraFields).length > 0) {
        out.push({
          mnv: p.mnv,
          cccd: p.cccd,
          hoTen: p.hoTen,
          stdFields,
          extraFields,
          sourceName
        });
      }
    }
    return out;
  }

  // Không khớp ai nhưng có cặp Key:Value mang Họ tên
  if (pairs.length >= 2) {
    return infoHubExtractFromKeyValuePairs(pairs, cleanText, sourceName);
  }
  return [];
}

async function infoHubParseSingleFile(file) {
  const name = file.name || 'Tài liệu';
  const lower = name.toLowerCase();
  const buf = await file.arrayBuffer();

  // 1. Excel (.xlsx / .xls / .csv)
  if (/\.(xlsx|xls|csv)$/i.test(lower)) {
    const results = [];
    let sheets = null;
    if (lower.endsWith('.xlsx') && typeof readXlsxToMatrixByZip === 'function') {
      try { sheets = await readXlsxToMatrixByZip(buf); } catch (_) {}
    }
    if (!sheets || !sheets.length) {
      if (typeof ensureLib === 'function') await ensureLib('XLSX');
      if (typeof XLSX !== 'undefined') {
        const wb = XLSX.read(buf, { type: 'array' });
        sheets = wb.SheetNames.map(sn => ({
          name: sn,
          rows: XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: false, defval: '' })
        }));
      }
    }
    for (const sh of (sheets || [])) {
      const items = infoHubExtractMatrixEntries(sh.rows || [], `${name} (${sh.name})`);
      results.push(...items);
    }
    return results;
  }

  // 2. Word (.docx)
  if (lower.endsWith('.docx')) {
    const results = [];
    const zip = await readZip(buf);
    const docEntry = zip.get('word/document.xml');
    if (!docEntry) return results;
    const xmlStr = await entryText(docEntry);
    const doc = parseXml(xmlStr);
    const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

    const getCellText = el => {
      const paras = Array.from(el.getElementsByTagNameNS(W_NS, 'p'));
      return paras.map(p => Array.from(p.getElementsByTagNameNS(W_NS, 't')).map(t => t.textContent || '').join('')).join(' ').replace(/\s+/g, ' ').trim();
    };

    const tables = Array.from(doc.getElementsByTagNameNS(W_NS, 'tbl'));
    for (const tbl of tables) {
      const rows = Array.from(tbl.getElementsByTagNameNS(W_NS, 'tr')).map(tr =>
        Array.from(tr.children).filter(c => c.localName === 'tc').map(tc => getCellText(tc))
      );
      if (rows.length >= 2) {
        results.push(...infoHubExtractMatrixEntries(rows, name));
      }
    }
    if (!results.length) {
      const allParas = Array.from(doc.getElementsByTagNameNS(W_NS, 'p'))
        .map(p => Array.from(p.getElementsByTagNameNS(W_NS, 't')).map(t => t.textContent || '').join('').trim())
        .filter(Boolean)
        .join('\n');
      results.push(...infoHubExtractFromPlainText(allParas, name));
    }
    return results;
  }

  // 3. Text (.txt)
  if (lower.endsWith('.txt')) {
    const txt = new TextDecoder('utf-8').decode(new Uint8Array(buf));
    return infoHubExtractFromPlainText(txt, name);
  }

  // 4. PDF (.pdf)
  if (lower.endsWith('.pdf')) {
    if (typeof ensureLib === 'function') await ensureLib('pdfjsLib');
    if (typeof pdfjsLib === 'undefined') throw new Error('Chưa tải được thư viện đọc PDF (cần mạng lần đầu).');
    const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
    try {
      let combinedText = '';
      const maxPages = Math.min(pdf.numPages, 15);
      for (let p = 1; p <= maxPages; p++) {
        const page = await pdf.getPage(p);
        const tc = await page.getTextContent();
        const pageTxt = tc.items.map(it => it.str || '').join(' ').replace(/\s+/g, ' ').trim();
        if (pageTxt.length >= 25) {
          combinedText += pageTxt + '\n';
        } else {
          // Trang PDF scan -> chạy OCR
          const vp = page.getViewport({ scale: 1.8 });
          const canvas = document.createElement('canvas');
          canvas.width = vp.width;
          canvas.height = vp.height;
          try {
            await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
            let ocrTxt = '';
            if (typeof recognizeCanvasSimple === 'function') {
              const r = await recognizeCanvasSimple(canvas);
              ocrTxt = (r && r.text) || (typeof r === 'string' ? r : '');
            } else {
              if (typeof ensureLib === 'function') await ensureLib('Tesseract');
              if (typeof Tesseract !== 'undefined') {
                const r = await Tesseract.recognize(canvas, 'vie');
                ocrTxt = r?.data?.text || '';
              }
            }
            if (ocrTxt) combinedText += ocrTxt + '\n';
          } finally {
            canvas.width = 0;
            canvas.height = 0;
          }
        }
      }
      return infoHubExtractFromPlainText(combinedText, name);
    } finally {
      if (pdf && typeof pdf.destroy === 'function') { try { await pdf.destroy(); } catch (_) {} }
    }
  }

  // 5. Ảnh (PNG / JPG / WEBP...) -> OCR 4 lớp (Bridge v2.6 tables + cắt dải bảng + tẩy dấu đỏ)
  if (/\.(png|jpe?g|webp|bmp)$/i.test(lower) || (file.type && file.type.startsWith('image/'))) {
    if (typeof runHardenedOcrForFile === 'function') {
      const ocrRes = await runHardenedOcrForFile(file);
      return infoHubParseFromOcrResult(ocrRes, name);
    }
    const imgUrl = URL.createObjectURL(file);
    let canvas = null;
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = imgUrl;
      });
      canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      canvas.getContext('2d').drawImage(img, 0, 0);
      let ocrTxt = '';
      if (typeof recognizeCanvasSimple === 'function') {
        const r = await recognizeCanvasSimple(canvas);
        ocrTxt = (r && r.text) || (typeof r === 'string' ? r : '');
      } else {
        if (typeof ensureLib === 'function') await ensureLib('Tesseract');
        if (typeof Tesseract !== 'undefined') {
          const r = await Tesseract.recognize(canvas, 'vie');
          ocrTxt = r?.data?.text || '';
        }
      }
      return infoHubExtractFromPlainText(ocrTxt, name);
    } finally {
      if (canvas) { canvas.width = 0; canvas.height = 0; }
      URL.revokeObjectURL(imgUrl);
    }
  }

  return [];
}

function infoHubSanitizeRawEntries(entries) {
  if (!Array.isArray(entries) || typeof sanitizeOcrFieldValue !== 'function') return entries || [];
  return entries.map(entry => {
    const stdFields = {};
    const extraFields = {};
    const fieldMeta = { ...(entry.fieldMeta || {}) };
    for (const [k, v] of Object.entries(entry.stdFields || {})) {
      if (k === 'hoTen' || k === 'mnv') { stdFields[k] = v; continue; }
      const s = sanitizeOcrFieldValue(v, k, infoHubStdLabelOf(k));
      stdFields[k] = s.value;
      if (s.suspect) fieldMeta[`std:${k}`] = { suspect: true, reason: s.reason };
    }
    for (const [k, v] of Object.entries(entry.extraFields || {})) {
      const s = sanitizeOcrFieldValue(v, '', k);
      extraFields[k] = s.value;
      if (s.suspect) fieldMeta[`extra:${k}`] = { suspect: true, reason: s.reason };
    }
    return { ...entry, stdFields, extraFields, fieldMeta };
  });
}

function infoHubParseFromOcrResult(ocrRes, sourceName) {
  if (!ocrRes || !ocrRes.ok) return [];
  const rawTables = Array.isArray(ocrRes.tables) ? ocrRes.tables : [];
  if (rawTables.length) {
    const mergedTables = typeof mergeMultiPageTables === 'function' ? mergeMultiPageTables(rawTables) : rawTables;
    const fromTables = [];
    for (const tbl of mergedTables) {
      fromTables.push(...infoHubExtractMatrixEntries(tbl, sourceName));
    }
    if (fromTables.length) {
      return infoHubSanitizeRawEntries(fromTables);
    }
  }
  if (ocrRes.text) {
    return infoHubSanitizeRawEntries(infoHubExtractFromPlainText(ocrRes.text, sourceName));
  }
  return [];
}

async function handleInfoHubFilesSelected(fileList, preParsedList = null) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  const box = document.getElementById('infoHubPreviewBox');
  if (box) {
    box.hidden = false;
    box.innerHTML = `<div class="small">⏳ Đang đọc và phân tích <b>${files.length}</b> tệp thông tin A–Z...</div>`;
  }

  infoHubSourceFiles = files.map(f => f.name);
  const rawEntries = [];
  const errors = [];

  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const pre = Array.isArray(preParsedList) ? preParsedList[i] : null;
    try {
      if (pre && (pre.text || (Array.isArray(pre.tables) && pre.tables.length))) {
        const items = infoHubParseFromOcrResult({ ok: true, text: pre.text || '', tables: pre.tables || [] }, f.name);
        rawEntries.push(...items);
      } else {
        const items = await infoHubParseSingleFile(f);
        rawEntries.push(...items);
      }
    } catch (err) {
      errors.push(`${f.name}: ${err && err.message ? err.message : String(err)}`);
    }
  }

  // Gom các dòng thuộc cùng 1 nhân sự lại thành 1 bản đề xuất sạch sẽ
  const grouped = new Map();
  for (const item of rawEntries) {
    const match = infoHubFindStaffMatch(item);
    const key = match ? `REC:${match.record.mnv}` : `NEW:${infoHubNorm(item.hoTen || item.mnv || item.cccd)}`;
    if (!grouped.has(key)) {
      grouped.set(key, {
        key,
        matchedRecord: match ? match.record : null,
        matchVia: match ? match.via : 'Chưa có trong danh sách',
        isFuzzyMatch: !!(match && match.isFuzzyMatch),
        mnv: item.mnv || (match ? match.record.mnv : ''),
        hoTen: (match ? match.record.hoTen : item.hoTen) || item.mnv || 'Chưa rõ tên',
        stdFields: {},
        extraFields: {},
        fieldMeta: {},
        sources: new Set(),
        checked: !!(match && !match.isFuzzyMatch)
      });
    }
    const g = grouped.get(key);
    g.sources.add(item.sourceName);
    if (item.fieldMeta && typeof item.fieldMeta === 'object') {
      Object.assign(g.fieldMeta, item.fieldMeta);
    }
    for (const [k, v] of Object.entries(item.stdFields || {})) {
      if (v && !g.stdFields[k]) g.stdFields[k] = v;
    }
    for (const [k, v] of Object.entries(item.extraFields || {})) {
      if (v) g.extraFields[k] = v;
    }
  }

  infoHubPendingItems = Array.from(grouped.values()).filter(g =>
    Object.keys(g.stdFields).length > 0 || Object.keys(g.extraFields).length > 0
  );
  infoHubMergeMode = 'fillEmpty';
  infoHubPreviewErrors = errors;
  infoHubLockedSkippedOutside = 0;

  const rosterLocked = (typeof isRosterLocked === 'function' && isRosterLocked() && records.length > 0);
  if (rosterLocked && infoHubPendingItems.length) {
    const beforeLen = infoHubPendingItems.length;
    infoHubPendingItems = infoHubPendingItems.filter(it => !!it.matchedRecord);
    infoHubLockedSkippedOutside = beforeLen - infoHubPendingItems.length;
  }

  // Giải phóng ảnh xem trước cũ (nếu có) và tạo Object URL cho các tệp ảnh gốc mới để đối chiếu
  infoHubRevokePreviewImageUrls();
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    for (const f of files) {
      const isImg = f && (/\.(png|jpe?g|webp|bmp)$/i.test(f.name || '') || (f.type && f.type.startsWith('image/')));
      if (isImg) {
        try {
          infoHubPreviewImageUrls.push({ name: f.name || 'Ảnh gốc', url: URL.createObjectURL(f) });
        } catch (_) {}
      }
    }
  }

  // Khởi tạo tập trường được chọn mặc định cho từng nhân sự (tự bỏ chọn ô suspect để chống ghi sai)
  for (const it of infoHubPendingItems) {
    const { fields } = infoHubAnalyzeItemFields(it);
    const meta = it.fieldMeta || {};
    it.selectedFields = new Set(fields.filter(f => !(meta[f.id] && meta[f.id].suspect)).map(f => f.id));
    if (it.matchedRecord && (it.selectedFields.size === 0 || it.isFuzzyMatch)) {
      it.checked = false;
    }
  }

  renderInfoHubPreview(errors);
}

function infoHubValEquals(a, b, fieldKey = '') {
  const s1 = String(a ?? '').trim();
  const s2 = String(b ?? '').trim();
  if (!s1 && !s2) return true;
  if (fieldKey === 'cccd' || fieldKey === 'sdt') {
    return s1.replace(/\D+/g, '') === s2.replace(/\D+/g, '');
  }
  return s1.replace(/\s+/g, ' ').toLowerCase() === s2.replace(/\s+/g, ' ').toLowerCase();
}

function infoHubStdLabelOf(k) {
  return (INFO_HUB_BASE_FIELDS.find(f => f.key === k)?.label || k);
}

function infoHubAnalyzeItemFields(it) {
  const rec = it.matchedRecord;
  const fields = [];
  let pNew = 0, pDiff = 0, pDup = 0;

  for (const [k, v] of Object.entries(it.stdFields || {})) {
    if (k === 'hoTen' || k === 'mnv' || !v) continue;
    const oldV = rec ? String(rec[k] || '').trim() : '';
    if (oldV && infoHubValEquals(oldV, v, k)) {
      pDup++;
      continue;
    }
    const isDiff = !!oldV;
    if (isDiff) pDiff++; else pNew++;
    fields.push({
      id: `std:${k}`,
      kind: 'std',
      key: k,
      label: infoHubStdLabelOf(k),
      value: v,
      oldValue: oldV,
      isDiff
    });
  }
  for (const [k, v] of Object.entries(it.extraFields || {})) {
    if (!k || !v) continue;
    const oldV = rec && rec.extraFields ? String(rec.extraFields[k] || '').trim() : '';
    if (oldV && infoHubValEquals(oldV, v, k)) {
      pDup++;
      continue;
    }
    const isDiff = !!oldV;
    if (isDiff) pDiff++; else pNew++;
    fields.push({
      id: `extra:${k}`,
      kind: 'extra',
      key: k,
      label: k,
      value: v,
      oldValue: oldV,
      isDiff
    });
  }
  return { fields, pNew, pDiff, pDup };
}

function infoHubComputeCommitStats() {
  const overwrite = infoHubMergeMode === 'overwrite';
  let peopleCount = 0;
  let fieldsCount = 0;
  for (const it of infoHubPendingItems) {
    if (!it.checked) continue;
    const sel = it.selectedFields instanceof Set ? it.selectedFields : new Set();
    const { fields } = infoHubAnalyzeItemFields(it);
    let writable = 0;
    for (const f of fields) {
      if (!sel.has(f.id)) continue;
      if (f.isDiff && !overwrite) continue;
      writable++;
    }
    if (writable > 0 || !it.matchedRecord) {
      peopleCount++;
      fieldsCount += writable;
    }
  }
  return { peopleCount, fieldsCount };
}

function renderInfoHubPreview(errors = null) {
  const box = document.getElementById('infoHubPreviewBox');
  if (!box) return;
  if (Array.isArray(errors)) infoHubPreviewErrors = errors;
  const activeErrors = infoHubPreviewErrors || [];
  const lockedSkippedOutside = infoHubLockedSkippedOutside || 0;

  const prevWrap = document.getElementById('ihPreviewTableWrap');
  const prevScrollTop = prevWrap ? prevWrap.scrollTop : 0;

  if (!infoHubPendingItems.length) {
    box.hidden = false;
    box.innerHTML = lockedSkippedOutside > 0
      ? `<div class="msg ok small">🔒 <b>Đã khóa danh sách cố định Đội CHKN:</b> Không có nhân sự nào thuộc Đội Cứu hỏa trong <b>${esc(infoHubSourceFiles.join(', '))}</b> (đã tự động bỏ qua <b>${lockedSkippedOutside} người ngoài Đội</b>). <button type="button" class="btn sm teal" onclick="clearInfoHubPreview()">Đóng</button></div>`
      : `<div class="msg warn small">⚠️ Chưa bóc tách được thông tin khớp với nhân sự nào từ <b>${esc(infoHubSourceFiles.join(', '))}</b>.` +
        (activeErrors.length ? `<br>Chi tiết lỗi: ${esc(activeErrors.join(' · '))}` : '<br>Gợi ý: Tệp Excel/Word nên có cột <b>Họ và tên</b> hoặc <b>MNV</b> hoặc <b>CCCD</b>; tệp văn bản/PDF cần có tên nhân sự rõ ràng.') +
        ` <button type="button" class="btn sm ghost" onclick="clearInfoHubPreview()">Đóng</button></div>`;
    return;
  }

  let totalNew = 0;
  let totalDiff = 0;
  let totalDup = 0;
  const fieldRegistry = new Map();

  const analyzedRows = infoHubPendingItems.map((it, idx) => {
    const rec = it.matchedRecord;
    const { fields, pNew, pDiff, pDup } = infoHubAnalyzeItemFields(it);
    if (!(it.selectedFields instanceof Set)) {
      it.selectedFields = new Set(fields.map(f => f.id));
    }

    totalNew += pNew;
    totalDiff += pDiff;
    totalDup += pDup;

    for (const f of fields) {
      if (!fieldRegistry.has(f.id)) {
        fieldRegistry.set(f.id, {
          id: f.id,
          kind: f.kind,
          key: f.key,
          label: f.label,
          totalCount: 0,
          selectedCount: 0
        });
      }
      const meta = fieldRegistry.get(f.id);
      meta.totalCount++;
      if (it.selectedFields.has(f.id)) meta.selectedCount++;
    }

    const hasChange = pNew > 0 || pDiff > 0 || !rec;
    if (rec && !hasChange) {
      it.checked = false;
    }

    return { it, idx, fields, pNew, pDiff, pDup, hasChange };
  });

  // Trường hợp TOÀN BỘ tệp đều trùng 100% với dữ liệu đã lưu -> thông báo rõ ràng & xác nhận không lưu!
  if (totalNew === 0 && totalDiff === 0 && totalDup > 0) {
    box.hidden = false;
    box.innerHTML = `
      <div class="msg ok small" style="margin-top:10px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
        <div>
          ✅ <b>Đã kiểm tra tệp <code>${esc(infoHubSourceFiles.join(', '))}</code>:</b> Toàn bộ <b>${totalDup} trường thông tin</b> của <b>${infoHubPendingItems.length} nhân sự</b> đều <b>TRÙNG Y HỆT</b> với dữ liệu hiện có trên hệ thống.<br>
          🛡️ <b>Xác nhận: Không có dữ liệu mới nào cần ghi — hệ thống đã tự động bỏ qua và KHÔNG lưu lặp.</b>
        </div>
        <button type="button" class="btn sm teal" onclick="clearInfoHubPreview()">Đã hiểu (Đóng)</button>
      </div>
    `;
    if (typeof showToast === 'function') {
      showToast(`ℹ️ Toàn bộ ${totalDup} thông tin bị trùng dữ liệu đã có — đã bỏ qua, không lưu lặp!`, 'warn');
    }
    return;
  }

  infoHubDetectedFields = Array.from(fieldRegistry.values());
  const fieldIdxMap = new Map(infoHubDetectedFields.map((f, i) => [f.id, i]));
  const selectedFieldTypesCount = infoHubDetectedFields.filter(f => f.selectedCount > 0).length;

  const fieldChipsHtml = infoHubDetectedFields.map((f, fIdx) => {
    const allSel = f.selectedCount === f.totalCount && f.totalCount > 0;
    const partSel = f.selectedCount > 0 && f.selectedCount < f.totalCount;
    const icon = allSel ? '☑' : (partSel ? '◐' : '☐');
    const countTxt = partSel ? `${f.selectedCount}/${f.totalCount}` : `${f.totalCount}`;
    const style = allSel
      ? 'cursor:pointer;font-size:11.5px;border:1px solid var(--teal);background:rgba(13,148,136,.12);color:var(--teal);font-weight:600;padding:4px 9px;border-radius:999px'
      : (partSel
        ? 'cursor:pointer;font-size:11.5px;border:1px solid #d97706;background:rgba(217,119,6,.12);color:#b45309;font-weight:600;padding:4px 9px;border-radius:999px'
        : 'cursor:pointer;font-size:11.5px;border:1px dashed var(--ln);background:var(--sf);color:var(--mut);opacity:.72;padding:4px 9px;border-radius:999px');
    return `<button type="button" onclick="toggleInfoHubGlobalField(${fIdx})" style="${style}" title="Bấm để bật/tắt trường '${esc(f.label)}' cho tất cả nhân sự">${icon} ${esc(f.label)} <span style="opacity:.8">(${countTxt})</span></button>`;
  }).join('');

  const matchedCount = infoHubPendingItems.filter(it => it.matchedRecord).length;
  const unmatchedCount = infoHubPendingItems.length - matchedCount;
  const overwrite = infoHubMergeMode === 'overwrite';

  const rowsHtml = analyzedRows.map(({ it, idx, fields, pDup, hasChange }) => {
    const metaMap = it.fieldMeta || {};
    const pills = fields.map(f => {
      const fIdx = fieldIdxMap.get(f.id);
      const isSel = it.selectedFields.has(f.id);
      const fMeta = metaMap[f.id] || {};
      const isSuspect = !!fMeta.suspect;
      const skippedByMode = isSel && f.isDiff && !overwrite;
      const baseCls = isSuspect
        ? 'pill soon'
        : (!isSel
          ? 'pill'
          : (f.isDiff ? 'pill soon' : (f.kind === 'std' ? 'pill valid' : 'pill teal')));
      const extraStyle = isSuspect
        ? 'cursor:pointer;font-size:11px;border:1.5px solid #d97706;background:rgba(245,158,11,.14);color:#b45309'
        : (!isSel
          ? 'cursor:pointer;font-size:11px;opacity:.42;text-decoration:line-through;border:1px dashed var(--ln);background:var(--sf-2);color:var(--mut)'
          : (skippedByMode
            ? 'cursor:pointer;font-size:11px;opacity:.7;border:1px dashed #d97706'
            : 'cursor:pointer;font-size:11px;border:1px solid rgba(0,0,0,.08)'));
      const mark = isSuspect ? '⚠️' : (isSel ? '☑' : '☐');
      const title = isSuspect
        ? `Cần kiểm tra: ${esc(fMeta.reason || 'Giá trị đáng ngờ')} — bấm nút ✎ bên cạnh để sửa nhanh`
        : (!isSel
          ? `Đang bỏ chọn — Bấm để chọn lại mục '${esc(f.label)}' cho ${esc(it.hoTen)}`
          : (skippedByMode
            ? `Đang bật chế độ Chỉ điền ô trống nên mục khác dữ liệu cũ này sẽ giữ nguyên. Chuyển sang 'Cập nhật đè' để ghi đè, hoặc bấm để bỏ chọn.`
            : `Bấm để bỏ chọn riêng mục '${esc(f.label)}' của ${esc(it.hoTen)}`));
      const bodyHtml = f.isDiff
        ? `${mark} <b>${esc(f.label)}:</b> <span style="text-decoration:line-through;opacity:.7">${esc(f.oldValue)}</span> → ${esc(f.value)}`
        : `${mark} <b>${esc(f.label)}:</b> ${esc(f.value)} <i>(mới)</i>`;
      return `<span style="display:inline-flex;align-items:center;gap:2px"><button type="button" class="${baseCls}" style="${extraStyle}" title="${title}" onclick="toggleInfoHubItemField(${idx}, ${fIdx})">${bodyHtml}</button><button type="button" onclick="editInfoHubItemField(${idx}, ${fIdx})" title="Sửa nhanh giá trị '${esc(f.label)}' của ${esc(it.hoTen)}" style="cursor:pointer;border:1px solid var(--ln);background:var(--sf);color:var(--mut);border-radius:6px;padding:1px 5px;font-size:11px;line-height:1.4">✎</button></span>`;
    });

    const dupNote = pDup > 0 ? `<span class="pill" style="font-size:11px;opacity:.78">⚪ Trùng ${pDup} mục (bỏ qua)</span>` : '';
    const selCountOnRow = fields.filter(f => it.selectedFields.has(f.id)).length;
    const rowDim = !hasChange || (it.matchedRecord && selCountOnRow === 0);
    const matchBadge = it.matchedRecord
      ? (it.isFuzzyMatch
        ? `<span style="color:#b45309;font-weight:600">⚠️ Khớp gần đúng (${esc(it.matchedRecord.mnv)}) — cần kiểm</span>`
        : `✅ Khớp ${esc(it.matchVia)} (${esc(it.matchedRecord.mnv)})`)
      : '🆕 Chưa có trong danh sách';

    return `
    <tr style="${rowDim ? 'opacity:.58' : ''}">
      <td style="text-align:center"><input type="checkbox" class="ih-row-chk" data-idx="${idx}" ${it.checked ? 'checked' : ''} ${!hasChange ? 'disabled' : ''} onchange="infoHubPendingItems[${idx}].checked=this.checked;updateInfoHubCommitCount()" /></td>
      <td>
        <b>${esc(typeof formatTitleCaseName === 'function' ? formatTitleCaseName(it.hoTen) : it.hoTen)}</b>
        <div class="small muted">${matchBadge}</div>
      </td>
      <td><div style="display:flex;flex-wrap:wrap;gap:5px">${pills.join('')}${dupNote}${!pills.length && !dupNote ? '<span class="muted small">Không có trường bổ sung</span>' : ''}</div></td>
    </tr>
  `;
  }).join('');

  const { peopleCount, fieldsCount } = infoHubComputeCommitStats();

  box.hidden = false;
  box.innerHTML = `
    <div style="border:1px solid var(--teal);border-radius:10px;padding:12px;background:var(--sf-2);margin-top:10px">
      <div class="row center between" style="gap:8px;flex-wrap:wrap;margin-bottom:8px">
        <div style="display:flex;flex-wrap:wrap;gap:5px;align-items:center">
          <b>📋 Xem trước dữ liệu A–Z (${infoHubSourceFiles.length} tệp):</b>
          <span class="pill valid">🟢 ${totalNew} mục mới</span>
          ${totalDiff ? `<span class="pill soon">🟡 ${totalDiff} mục khác dữ liệu cũ</span>` : ''}
          ${totalDup ? `<span class="pill">⚪ Bỏ qua ${totalDup} mục trùng (không lưu)</span>` : ''}
          ${unmatchedCount ? `<span class="pill">${unmatchedCount} người ngoài danh sách</span>` : ''}
          ${lockedSkippedOutside ? `<span class="pill teal">🔒 Đã tự bỏ qua ${lockedSkippedOutside} người ngoài Đội CHKN</span>` : ''}
        </div>
        <div class="row center" style="gap:6px">
          ${infoHubPreviewImageUrls.length ? `<button type="button" class="btn sm" onclick="openInfoHubSourceImageModal(0)" title="Mở ảnh gốc phóng to để đối chiếu dữ liệu OCR">👁️ Xem ảnh gốc${infoHubPreviewImageUrls.length > 1 ? ` (${infoHubPreviewImageUrls.length})` : ''}</button>` : ''}
          <button type="button" class="btn sm ghost" onclick="clearInfoHubPreview()">✕ Hủy bỏ</button>
        </div>
      </div>
      ${totalDup ? `<div class="small muted" style="margin-bottom:6px">ℹ️ Các thông tin trùng y hệt với dữ liệu đã có trong hồ sơ đã được <b>tự động loại bỏ (không lưu lặp)</b>.${totalDiff ? ' Các mục <b>khác dữ liệu cũ</b> hiển thị dạng <s>Cũ</s> → Mới để bạn kiểm tra.' : ''}</div>` : ''}
      ${activeErrors.length ? `<div class="msg warn small" style="margin-bottom:8px">⚠️ Lưu ý / Lỗi đọc tệp: ${esc(activeErrors.join(' · '))}</div>` : ''}
      ${infoHubDetectedFields.length ? `
        <div style="background:var(--sf);border:1px solid var(--ln);border-radius:8px;padding:8px 10px;margin-bottom:8px">
          <div class="row center between" style="gap:8px;flex-wrap:wrap;margin-bottom:6px">
            <span class="small">🎯 <b>Chọn trường thông tin sẽ ghi</b> (<b style="color:var(--teal)">${selectedFieldTypesCount}/${infoHubDetectedFields.length}</b> trường) <span class="muted">— bấm từng trường bên dưới, bấm từng thẻ để bật/tắt riêng, hoặc bấm <b>✎</b> để sửa nhanh:</span></span>
            <div class="row center" style="gap:5px">
              <button type="button" class="btn sm" onclick="toggleAllInfoHubFields(true)">Chọn hết trường</button>
              <button type="button" class="btn sm ghost" onclick="toggleAllInfoHubFields(false)">Bỏ chọn hết</button>
            </div>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:5px">${fieldChipsHtml}</div>
        </div>
      ` : ''}
      <div class="row center between" style="gap:10px;flex-wrap:wrap;margin-bottom:8px">
        <div class="row center" style="gap:12px;flex-wrap:wrap">
          <label class="chk small">
            <input type="radio" name="ihMergeMode" value="fillEmpty" ${!overwrite ? 'checked' : ''} onchange="setInfoHubMergeMode(this.value)" />
            <b>Chỉ điền vào ô còn trống</b> (bảo toàn dữ liệu cũ)
          </label>
          <label class="chk small">
            <input type="radio" name="ihMergeMode" value="overwrite" ${overwrite ? 'checked' : ''} onchange="setInfoHubMergeMode(this.value)" />
            Cập nhật đè các mục khác dữ liệu cũ
          </label>
        </div>
        <div class="row center" style="gap:6px">
          <button type="button" class="btn sm" onclick="toggleAllInfoHubRows(true)">Chọn tất cả có thay đổi</button>
          <button type="button" class="btn sm primary" id="btnCommitInfoHub" onclick="commitInfoHubPreview()">✅ Ghi vào Hồ sơ (<span id="ihCommitCount">${peopleCount} người · ${fieldsCount} mục</span>)</button>
        </div>
      </div>
      <div id="ihPreviewTableWrap" style="max-height:340px;overflow:auto;border:1px solid var(--ln);border-radius:8px;background:var(--sf)">
        <table class="tbl" style="margin:0">
          <thead><tr><th style="width:36px">Chọn</th><th style="min-width:170px">Nhân sự</th><th>Thay đổi sẽ ghi (bấm thẻ để bật/tắt · bấm ✎ để sửa nhanh)</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    </div>
  `;

  if (prevScrollTop > 0) {
    const newWrap = document.getElementById('ihPreviewTableWrap');
    if (newWrap) newWrap.scrollTop = prevScrollTop;
  }
}

function setInfoHubMergeMode(mode) {
  infoHubMergeMode = mode === 'overwrite' ? 'overwrite' : 'fillEmpty';
  renderInfoHubPreview();
}

function toggleInfoHubGlobalField(fIdx) {
  const meta = infoHubDetectedFields[fIdx];
  if (!meta) return;
  const turnOn = meta.selectedCount === 0;
  for (const it of infoHubPendingItems) {
    const { fields } = infoHubAnalyzeItemFields(it);
    if (!fields.some(f => f.id === meta.id)) continue;
    if (!(it.selectedFields instanceof Set)) it.selectedFields = new Set();
    if (turnOn) {
      it.selectedFields.add(meta.id);
      if (it.matchedRecord) it.checked = true;
    } else {
      it.selectedFields.delete(meta.id);
      if (it.matchedRecord && it.selectedFields.size === 0) it.checked = false;
    }
  }
  renderInfoHubPreview();
}

function toggleAllInfoHubFields(selectAll) {
  for (const it of infoHubPendingItems) {
    const { fields } = infoHubAnalyzeItemFields(it);
    if (selectAll) {
      it.selectedFields = new Set(fields.map(f => f.id));
      if (it.matchedRecord && fields.length > 0) it.checked = true;
    } else {
      it.selectedFields = new Set();
      if (it.matchedRecord) it.checked = false;
    }
  }
  renderInfoHubPreview();
}

function toggleInfoHubItemField(idx, fIdx) {
  const it = infoHubPendingItems[idx];
  const meta = infoHubDetectedFields[fIdx];
  if (!it || !meta) return;
  if (!(it.selectedFields instanceof Set)) it.selectedFields = new Set();
  if (it.selectedFields.has(meta.id)) {
    it.selectedFields.delete(meta.id);
    if (it.matchedRecord && it.selectedFields.size === 0) it.checked = false;
  } else {
    it.selectedFields.add(meta.id);
    it.checked = true;
  }
  renderInfoHubPreview();
}

function applyInfoHubInlineFieldEdit(idx, fIdx, rawNewVal) {
  const it = infoHubPendingItems[idx];
  const meta = infoHubDetectedFields[fIdx];
  if (!it || !meta) return;
  const trimmed = String(rawNewVal ?? '').trim();
  if (!trimmed) return;

  const checked = (typeof sanitizeOcrFieldValue === 'function')
    ? sanitizeOcrFieldValue(trimmed, meta.kind === 'std' ? meta.key : '', meta.label)
    : { value: trimmed, suspect: false, reason: '' };

  if (meta.kind === 'std') it.stdFields[meta.key] = checked.value;
  else it.extraFields[meta.key] = checked.value;

  if (!it.fieldMeta || typeof it.fieldMeta !== 'object') it.fieldMeta = {};
  if (checked.suspect) {
    it.fieldMeta[meta.id] = { suspect: true, reason: checked.reason };
  } else {
    delete it.fieldMeta[meta.id];
    if (!(it.selectedFields instanceof Set)) it.selectedFields = new Set();
    it.selectedFields.add(meta.id);
    it.checked = true;
  }
  renderInfoHubPreview();
}

function editInfoHubItemField(idx, fIdx) {
  const it = infoHubPendingItems[idx];
  const meta = infoHubDetectedFields[fIdx];
  if (!it || !meta) return;
  const curVal = meta.kind === 'std' ? (it.stdFields[meta.key] || '') : (it.extraFields[meta.key] || '');
  const nextVal = prompt(`Sửa nhanh "${meta.label}" cho ${it.hoTen}:`, curVal);
  if (nextVal === null) return;
  applyInfoHubInlineFieldEdit(idx, fIdx, nextVal);
}

function openInfoHubSourceImageModal(imgIdx = 0) {
  if (!infoHubPreviewImageUrls.length || typeof openModal !== 'function') return;
  const safeIdx = Math.max(0, Math.min(infoHubPreviewImageUrls.length - 1, Number(imgIdx) || 0));
  const cur = infoHubPreviewImageUrls[safeIdx];
  const navHtml = infoHubPreviewImageUrls.length > 1
    ? `<div class="row center between" style="gap:8px;margin-bottom:8px">
         <button type="button" class="btn sm" ${safeIdx <= 0 ? 'disabled' : ''} onclick="openInfoHubSourceImageModal(${safeIdx - 1})">◀ Ảnh trước</button>
         <span class="small muted">${safeIdx + 1}/${infoHubPreviewImageUrls.length} — ${esc(cur.name)}</span>
         <button type="button" class="btn sm" ${safeIdx >= infoHubPreviewImageUrls.length - 1 ? 'disabled' : ''} onclick="openInfoHubSourceImageModal(${safeIdx + 1})">Ảnh sau ▶</button>
       </div>`
    : `<div class="small muted" style="margin-bottom:6px">Tệp gốc: <b>${esc(cur.name)}</b></div>`;

  const safeUrl = /^(blob:|data:image\/(png|jpe?g|webp|gif);base64,)/i.test(String(cur.url || '')) ? cur.url : '';
  openModal(
    '👁️ Ảnh gốc đối chiếu OCR',
    `${navHtml}<div style="max-height:72vh;overflow:auto;text-align:center;background:#0f172a;border-radius:8px;padding:8px">
       <img src="${esc(safeUrl)}" alt="${esc(cur.name)}" style="max-width:100%;height:auto;border-radius:4px" />
     </div>`,
    `<button type="button" class="btn primary" onclick="closeModal()">Đóng</button>`
  );
}

function infoHubRevokePreviewImageUrls() {
  if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    for (const item of infoHubPreviewImageUrls) {
      if (item && item.url) {
        try { URL.revokeObjectURL(item.url); } catch (_) {}
      }
    }
  }
  infoHubPreviewImageUrls = [];
}

function updateInfoHubCommitCount() {
  const el = document.getElementById('ihCommitCount');
  if (!el) return;
  const { peopleCount, fieldsCount } = infoHubComputeCommitStats();
  el.textContent = `${peopleCount} người · ${fieldsCount} mục`;
}

function toggleAllInfoHubRows(onlyMatched = true) {
  infoHubPendingItems.forEach((it, idx) => {
    const { fields } = infoHubAnalyzeItemFields(it);
    const hasSelectedField = (it.selectedFields instanceof Set) && fields.some(f => it.selectedFields.has(f.id));
    if (onlyMatched) {
      it.checked = !!it.matchedRecord && hasSelectedField;
    } else {
      it.checked = hasSelectedField || !it.matchedRecord;
    }
    const chk = document.querySelector(`.ih-row-chk[data-idx="${idx}"]`);
    if (chk) chk.checked = it.checked;
  });
  updateInfoHubCommitCount();
}

function clearInfoHubPreview() {
  infoHubRevokePreviewImageUrls();
  infoHubPendingItems = [];
  infoHubSourceFiles = [];
  infoHubDetectedFields = [];
  infoHubPreviewErrors = [];
  infoHubLockedSkippedOutside = 0;
  infoHubMergeMode = 'fillEmpty';
  const box = document.getElementById('infoHubPreviewBox');
  if (box) { box.hidden = true; box.innerHTML = ''; }
}

async function commitInfoHubPreview() {
  const selected = infoHubPendingItems.filter(it => it.checked);
  if (!selected.length) return alert('Chưa chọn nhân sự nào để ghi vào hồ sơ.');
  const modeEl = document.querySelector('input[name="ihMergeMode"]:checked');
  const overwrite = modeEl ? (modeEl.value === 'overwrite') : (infoHubMergeMode === 'overwrite');

  const { peopleCount, fieldsCount } = infoHubComputeCommitStats();
  if (peopleCount === 0 && fieldsCount === 0) {
    return alert('Chưa có trường thông tin nào được chọn để ghi vào hồ sơ. Hãy tích chọn ít nhất 1 trường thông tin.');
  }

  const recMap = new Map(records.map(r => [r.mnv, r]));
  let updatedPeople = 0;
  let createdPeople = 0;
  let updatedFieldsCount = 0;

  const rosterLocked = (typeof isRosterLocked === 'function' && isRosterLocked() && records.length > 0);
  for (const it of selected) {
    const selFields = it.selectedFields instanceof Set ? it.selectedFields : new Set();
    let target = it.matchedRecord ? recMap.get(it.matchedRecord.mnv) : null;
    const isNew = !target;
    if (isNew) {
      if (rosterLocked) continue;
      const newMnv = it.mnv || `AUTO-${Date.now().toString(36).toUpperCase().slice(-5)}-${Math.floor(Math.random() * 90 + 10)}`;
      target = {
        stt: String(records.length + 1),
        mnv: newMnv,
        hoTen: it.hoTen || newMnv,
        ngaySinh: '', noiSinh: '', noiO: '', queQuan: '',
        chucVu: '', donVi: '', cccd: '', ngayCap: '', sdt: '', email: '',
        sectionGroup: '', sectionSub: '', toTruc: '',
        trinhDoChuyenMon: '', giayPhepKTVHTB: '', ngoaiNguTinHoc: '',
        extraFields: {},
        trainings: []
      };
      records.push(target);
      recMap.set(newMnv, target);
      createdPeople++;
    }

    if (!target.extraFields || typeof target.extraFields !== 'object') target.extraFields = {};
    let personChangedFields = 0;

    for (const [k, v] of Object.entries(it.stdFields || {})) {
      if (k === 'mnv' || !v) continue;
      if (k === 'hoTen' && target.hoTen) continue;
      if (k !== 'hoTen' && !selFields.has(`std:${k}`)) continue;
      const cur = String(target[k] || '').trim();
      if (!cur || overwrite) {
        if (cur !== v) {
          target[k] = k === 'cccd' && typeof normalizeCccd === 'function' ? normalizeCccd(v) : v;
          updatedFieldsCount++;
          personChangedFields++;
        }
      }
    }
    for (const [k, v] of Object.entries(it.extraFields || {})) {
      if (!k || !v) continue;
      if (!selFields.has(`extra:${k}`)) continue;
      const cur = String(target.extraFields[k] || '').trim();
      if (!cur || overwrite) {
        if (cur !== v) {
          target.extraFields[k] = v;
          updatedFieldsCount++;
          personChangedFields++;
        }
      }
    }

    if (!isNew && personChangedFields > 0) {
      updatedPeople++;
    }
  }

  if (updatedFieldsCount === 0 && createdPeople === 0) {
    return alert('Không có mục nào đủ điều kiện ghi (có thể các mục đã chọn đều trùng hoặc khác dữ liệu cũ trong chế độ Chỉ điền ô trống).');
  }

  await saveAllToDB(records);
  clearInfoHubPreview();
  renderInfoHubStats();
  if (typeof renderMainTable === 'function') renderMainTable();
  if (typeof renderDashboardTab === 'function') renderDashboardTab();
  if (typeof showToast === 'function') {
    showToast(`✅ Đã cập nhật ${updatedFieldsCount} trường thông tin A–Z cho ${updatedPeople} nhân sự${createdPeople ? ` (+${createdPeople} hồ sơ mới)` : ''}!`);
  }
}

/* ==========================================================================
   PHẦN 2: TRUNG TÂM XUẤT THÔNG TIN CÁ NHÂN A–Z (EXCEL / WORD .DOCX / IN A4)
   ========================================================================== */
function getInfoHubFieldValue(rec, fieldKey) {
  if (!rec) return '';
  if (fieldKey.startsWith('extra:')) {
    const ek = fieldKey.slice(6);
    return String((rec.extraFields && rec.extraFields[ek]) || '').trim();
  }
  if (fieldKey === 'hoTen') {
    return typeof formatTitleCaseName === 'function' ? formatTitleCaseName(rec.hoTen || '') : (rec.hoTen || '');
  }
  if (fieldKey === '__trainSummary__') {
    const trs = Array.isArray(rec.trainings) ? rec.trainings : [];
    const done = trs.filter(t => {
      if (!t) return false;
      if (typeof evaluateTrainingItem === 'function') return !!evaluateTrainingItem(t).trained;
      const nh = String(t.namHoc || '').trim();
      const dl = String(t.daoTaoLai || '').trim();
      const isUntrained = s => !s || /^\*/.test(s) || /chưa\s*đào\s*tạo|chua\s*dao\s*tao/i.test(s);
      return !isUntrained(nh) || !isUntrained(dl);
    }).length;
    return done ? `${done}/${trs.length || 12} môn đã học` : 'Chưa cập nhật';
  }
  return String(rec[fieldKey] || '').trim();
}

function getInfoHubAllSelectableFields() {
  const extras = infoHubCollectAllExtraKeys();
  return [
    ...INFO_HUB_BASE_FIELDS.map(f => ({ id: f.key, label: f.label, group: f.group, count: null })),
    ...extras.map(ex => ({ id: `extra:${ex.key}`, label: ex.key, group: 'extra', count: ex.count })),
    { id: '__trainSummary__', label: 'Tóm tắt tình trạng đào tạo (số môn đã học)', group: 'training', count: null }
  ];
}

function openPersonalInfoExportModal(defaultFormat = 'xlsx') {
  if (!Array.isArray(records) || !records.length) {
    return alert('Chưa có hồ sơ nhân sự nào trong Tab 5 để xuất thông tin cá nhân.');
  }
  const fields = getInfoHubAllSelectableFields();
  if (!infoHubSelectedExportFields) {
    infoHubSelectedExportFields = new Set(fields.filter(f => f.group !== 'training').map(f => f.id));
  } else {
    // Tự động tick các trường mới vừa nạp thêm
    fields.filter(f => f.group === 'extra').forEach(f => {
      if (!infoHubSelectedExportFields.has(`__seen__:${f.id}`)) {
        infoHubSelectedExportFields.add(f.id);
        infoHubSelectedExportFields.add(`__seen__:${f.id}`);
      }
    });
  }

  const selCount = (typeof hrSelectedMnvs !== 'undefined' && hrSelectedMnvs) ? hrSelectedMnvs.size : 0;
  const peopleOptions = records.map(r => {
    const nm = typeof formatTitleCaseName === 'function' ? formatTitleCaseName(r.hoTen || r.mnv) : (r.hoTen || r.mnv);
    return `<option value="${esc(r.mnv)}">${esc(nm)} (${esc(r.mnv)})</option>`;
  }).join('');

  const renderGroupChks = (grpKey, title) => {
    const list = fields.filter(f => f.group === grpKey);
    if (!list.length) return '';
    return `
      <div style="margin-top:8px">
        <div class="small" style="font-weight:700;color:var(--teal);margin-bottom:4px">${title} (${list.length})</div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(195px,1fr));gap:4px 10px">
          ${list.map(f => `
            <label class="chk small" style="margin:0">
              <input type="checkbox" class="ih-exp-fld" data-grp="${grpKey}" value="${esc(f.id)}" ${infoHubSelectedExportFields.has(f.id) ? 'checked' : ''} />
              <span>${esc(f.label)}${f.count != null ? ` <span class="muted">(${f.count})</span>` : ''}</span>
            </label>
          `).join('')}
        </div>
      </div>
    `;
  };

  const bodyHtml = `
    <div style="display:flex;flex-direction:column;gap:10px">
      <div class="row" style="gap:10px;align-items:flex-end;flex-wrap:wrap">
        <label class="fld" style="min-width:210px;flex:1">Phạm vi nhân sự cần xuất
          <select id="selIhExpScope" onchange="document.getElementById('wrapIhExpSingle').style.display=this.value==='single'?'':'none'">
            ${selCount > 0 ? `<option value="selected" selected>Nhân sự đang tick chọn (${selCount} người)</option>` : ''}
            <option value="all" ${selCount === 0 ? 'selected' : ''}>Tất cả nhân sự (${records.length} người)</option>
            <option value="single">Chọn 1 nhân sự cụ thể</option>
          </select>
        </label>
        <label class="fld" id="wrapIhExpSingle" style="min-width:220px;flex:1;display:none">Chọn nhân sự
          <select id="selIhExpPerson">${peopleOptions}</select>
        </label>
      </div>

      <div style="border:1px solid var(--ln);border-radius:10px;padding:10px;background:var(--sf-2)">
        <div class="row center between" style="gap:6px;flex-wrap:wrap;margin-bottom:6px">
          <b>Chọn các trường thông tin cá nhân A–Z muốn xuất:</b>
          <div class="row center" style="gap:5px;flex-wrap:wrap">
            <button type="button" class="btn sm" onclick="ihToggleExpFields('all')">Chọn tất cả</button>
            <button type="button" class="btn sm" onclick="ihToggleExpFields('basic')">Chỉ Cơ bản</button>
            <button type="button" class="btn sm" onclick="ihToggleExpFields('extra')">Chỉ Mở rộng A–Z</button>
            <button type="button" class="btn sm ghost" onclick="ihToggleExpFields('none')">Bỏ chọn hết</button>
          </div>
        </div>
        <div style="max-height:260px;overflow:auto;padding-right:4px">
          ${renderGroupChks('basic', '1. Thông tin cá nhân & Liên hệ')}
          ${renderGroupChks('work', '2. Công tác, Tổ trực & Bằng cấp')}
          ${renderGroupChks('extra', '3. Dữ liệu mở rộng A–Z (gom từ mọi file đã nạp)')}
          ${renderGroupChks('training', '4. Tùy chọn Đào tạo')}
        </div>
      </div>

      <label class="chk small">
        <input type="checkbox" id="chkIhDocxIncludeTrainTable" />
        Khi xuất Phiếu Word / In A4: kèm thêm bảng chi tiết các môn đào tạo của nhân sự
      </label>
    </div>
  `;

  const footerHtml = `
    <button type="button" class="btn ${defaultFormat === 'xlsx' ? 'primary' : 'teal'}" onclick="runPersonalInfoExport('xlsx')">📊 Xuất Excel (.xlsx)</button>
    <button type="button" class="btn ${defaultFormat === 'docx' ? 'primary' : 'teal'}" onclick="runPersonalInfoExport('docx')">📄 Xuất Phiếu Word (.docx)</button>
    <button type="button" class="btn" onclick="runPersonalInfoExport('print')">🖨️ In A4 / Lưu PDF</button>
    <button type="button" class="btn ghost" onclick="closeModal()">Đóng</button>
  `;

  if (typeof openModal === 'function') {
    openModal('🗂️ Xuất File Thông Tin Cá Nhân (A–Z)', bodyHtml, footerHtml);
  }
}

function ihToggleExpFields(mode) {
  document.querySelectorAll('.ih-exp-fld').forEach(chk => {
    const grp = chk.dataset.grp || '';
    if (mode === 'all') chk.checked = grp !== 'training';
    else if (mode === 'basic') chk.checked = (grp === 'basic' || grp === 'work');
    else if (mode === 'extra') chk.checked = (chk.value === 'mnv' || chk.value === 'hoTen' || grp === 'extra');
    else chk.checked = false;
  });
}

function collectPersonalInfoExportParams() {
  const scope = document.getElementById('selIhExpScope')?.value || 'all';
  let targetList = records;
  if (scope === 'selected' && typeof hrSelectedMnvs !== 'undefined' && hrSelectedMnvs.size > 0) {
    targetList = records.filter(r => hrSelectedMnvs.has(r.mnv));
  } else if (scope === 'single') {
    const mnv = document.getElementById('selIhExpPerson')?.value || '';
    targetList = records.filter(r => r.mnv === mnv);
  }

  const allFields = getInfoHubAllSelectableFields();
  const checkedVals = new Set(Array.from(document.querySelectorAll('.ih-exp-fld:checked')).map(c => c.value));
  infoHubSelectedExportFields = new Set(checkedVals);
  allFields.filter(f => f.group === 'extra').forEach(f => infoHubSelectedExportFields.add(`__seen__:${f.id}`));

  const chosenFields = allFields.filter(f => checkedVals.has(f.id));
  const includeTrainTable = !!document.getElementById('chkIhDocxIncludeTrainTable')?.checked;
  return { targetList, chosenFields, includeTrainTable };
}

async function runPersonalInfoExport(fmt) {
  const { targetList, chosenFields, includeTrainTable } = collectPersonalInfoExportParams();
  if (!targetList.length) return alert('Không có nhân sự nào trong phạm vi đã chọn.');
  if (!chosenFields.length) return alert('Hãy tick chọn ít nhất 1 trường thông tin để xuất.');

  if (fmt === 'xlsx') {
    await exportPersonalInfoXlsx(targetList, chosenFields);
  } else if (fmt === 'docx') {
    await exportPersonalInfoDocx(targetList, chosenFields, includeTrainTable);
  } else if (fmt === 'print') {
    printPersonalInfoA4(targetList, chosenFields, includeTrainTable);
  }
}

async function exportPersonalInfoXlsx(targetList, chosenFields) {
  const totalCols = chosenFields.length + 1; // + cột STT
  const unitName = (state && state.config && state.config.unitName) ? state.config.unitName.toUpperCase() : 'ĐỘI CỨU HỎA KHẨN NGUY';
  const rows = [
    { r: 1, ht: 26, cells: [{ c: 1, s: 1, v: `THÔNG TIN CÁ NHÂN TỔNG HỢP (A–Z) — ${unitName}` }] },
    { r: 2, ht: 18, cells: [{ c: 1, s: 2, v: `Tổng số: ${targetList.length} nhân sự · ${chosenFields.length} trường thông tin · Xuất ngày ${new Date().toLocaleDateString('vi-VN')}` }] },
    { r: 4, ht: 28, cells: ['STT', ...chosenFields.map(f => f.label)].map((h, i) => ({ c: i + 1, s: 11, v: h })) }
  ];

  const colWidths = [6, ...chosenFields.map(f => Math.min(34, Math.max(13, f.label.length + 4)))];

  targetList.forEach((rec, idx) => {
    const zC = idx % 2 === 1 ? 16 : 5;
    const zL = idx % 2 === 1 ? 15 : 6;
    const cells = [{ c: 1, s: zC, v: idx + 1 }];
    chosenFields.forEach((f, fi) => {
      const val = getInfoHubFieldValue(rec, f.id);
      if (val.length + 3 > colWidths[fi + 1]) {
        colWidths[fi + 1] = Math.min(38, val.length + 3);
      }
      const isCentered = f.id === 'mnv' || f.id === 'ngaySinh' || f.id === 'cccd' || f.id === 'ngayCap' || f.id === 'sdt' || f.id === 'toTruc';
      cells.push({ c: fi + 2, s: isCentered ? zC : zL, v: val });
    });
    rows.push({ r: 5 + idx, ht: 22, cells });
  });

  const lastCol = typeof colName === 'function' ? colName(totalCols) : 'Z';
  const sheetDef = {
    name: 'ThongTin_CaNhan_AZ',
    cols: colWidths,
    rows,
    merges: [`A1:${lastCol}1`, `A2:${lastCol}2`],
    freezeRow: 4,
    freezeCol: Math.min(3, totalCols),
    repeatRows: 4,
    landscape: true,
    fitToHeight: 0
  };

  const blob = await createMultiSheetWorkbookBlob([sheetDef]);
  const stamp = new Date().toISOString().slice(0, 10);
  const fileName = targetList.length === 1
    ? `ThongTin_CaNhan_${infoHubNorm(targetList[0].hoTen || targetList[0].mnv).replace(/\s+/g, '_')}_${stamp}.xlsx`
    : `ThongTin_CaNhan_TongHop_AZ_${targetList.length}nguoi_${stamp}.xlsx`;
  if (typeof downloadBlob === 'function') {
    downloadBlob(blob, fileName, 'hrExport');
  } else if (typeof downloadBlobRaw === 'function') {
    downloadBlobRaw(blob, fileName);
  }
  if (typeof showToast === 'function') showToast(`📊 Đã xuất Excel Thông tin cá nhân A–Z (${targetList.length} người, ${chosenFields.length} cột)!`);
}

function dataUrlToUint8(dataUrl) {
  const m = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(String(dataUrl || ''));
  if (!m) return null;
  const mime = m[1].toLowerCase();
  const ext = mime.includes('png') ? 'png' : 'jpeg';
  const bin = atob(m[2]);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return { mime, ext, bytes: u8 };
}

async function exportPersonalInfoDocx(targetList, chosenFields, includeTrainTable = false) {
  const entries = new Map();
  const unitName = (state && state.config && state.config.unitName) ? state.config.unitName.toUpperCase() : 'ĐỘI CỨU HỎA KHẨN NGUY';
  const mediaRels = [];
  const mediaExts = new Set();
  let nextRid = 1;
  let nextDocPrId = 1;

  const docxPara = (text, opts = {}) => {
    const jc = opts.align ? `<w:jc w:val="${opts.align}"/>` : '';
    const sp = `<w:spacing w:before="${opts.before ?? 30}" w:after="${opts.after ?? 40}"/>`;
    const b = opts.bold ? '<w:b/>' : '';
    const sz = `<w:sz w:val="${(opts.size || 12) * 2}"/><w:szCs w:val="${(opts.size || 12) * 2}"/>`;
    const color = opts.color ? `<w:color w:val="${opts.color}"/>` : '';
    const pb = opts.pageBreakBefore ? '<w:pageBreakBefore/>' : '';
    return `<w:p><w:pPr>${pb}${jc}${sp}</w:pPr><w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>${b}${color}${sz}</w:rPr><w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r></w:p>`;
  };

  const docxImageRun = (rId, cxEmu = 1080000, cyEmu = 1440000) => {
    const id = nextDocPrId++;
    return `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="20" w:after="20"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="${cxEmu}" cy="${cyEmu}"/><wp:docPr id="${id}" name="Avatar${id}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="Avatar${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cxEmu}" cy="${cyEmu}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  };

  const tblBorders = `<w:tblBorders><w:top w:val="single" w:sz="4" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="4" w:color="CBD5E1"/><w:left w:val="single" w:sz="4" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:color="CBD5E1"/><w:insideH w:val="single" w:sz="4" w:color="E2E8F0"/><w:insideV w:val="single" w:sz="4" w:color="E2E8F0"/></w:tblBorders>`;

  const bodyParts = [];

  targetList.forEach((rec, pIdx) => {
    const prettyName = typeof formatTitleCaseName === 'function' ? formatTitleCaseName(rec.hoTen || rec.mnv) : (rec.hoTen || rec.mnv);
    bodyParts.push(docxPara(unitName, { align: 'center', bold: true, size: 11, color: '0F766E', pageBreakBefore: pIdx > 0, before: 0, after: 20 }));
    bodyParts.push(docxPara('PHIẾU THÔNG TIN CÁ NHÂN TỔNG HỢP (A–Z)', { align: 'center', bold: true, size: 15, color: '0F172A', before: 0, after: 40 }));
    bodyParts.push(docxPara(`${prettyName} · MNV: ${rec.mnv || '—'}`, { align: 'center', bold: true, size: 12, color: '0F766E', before: 0, after: 120 }));

    // Nếu có ảnh thẻ 3x4 -> đặt 1 bảng đầu trang gọn gồm Ảnh 3x4 bên trái + Tóm tắt chức danh bên phải
    const avInfo = rec.avatar ? dataUrlToUint8(rec.avatar) : null;
    if (avInfo) {
      const rId = `rIdImg${nextRid++}`;
      const mediaPath = `word/media/avatar_${pIdx + 1}.${avInfo.ext}`;
      putZipStored(entries, mediaPath, avInfo.bytes);
      mediaRels.push(`<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/avatar_${pIdx + 1}.${avInfo.ext}"/>`);
      mediaExts.add(avInfo.ext);
      bodyParts.push(
        `<w:tbl><w:tblPr><w:tblW w:w="9600" w:type="dxa"/>${tblBorders}</w:tblPr>` +
        `<w:tr>` +
        `<w:tc><w:tcPr><w:tcW w:w="2100" w:type="dxa"/><w:vAlign w:val="center"/></w:tcPr>${docxImageRun(rId, 1020000, 1360000)}</w:tc>` +
        `<w:tc><w:tcPr><w:tcW w:w="7500" w:type="dxa"/><w:vAlign w:val="center"/><w:shd w:val="clear" w:fill="F8FAFC"/></w:tcPr>` +
        docxPara(`Họ và tên: ${prettyName}`, { bold: true, size: 13, color: '0F172A', before: 40, after: 40 }) +
        docxPara(`Mã nhân viên: ${rec.mnv || '—'}   |   Tổ trực: ${rec.toTruc || '—'}`, { size: 11, before: 20, after: 40 }) +
        docxPara(`Chức vụ: ${rec.chucVu || '—'}`, { size: 11, before: 20, after: 40 }) +
        docxPara(`Đơn vị: ${rec.donVi || '—'}`, { size: 11, before: 20, after: 40 }) +
        docxPara(`Điện thoại: ${rec.sdt || '—'}   |   CCCD: ${rec.cccd || '—'}`, { size: 11, before: 20, after: 40 }) +
        `</w:tc></w:tr></w:tbl>`
      );
      bodyParts.push(docxPara('', { size: 6, before: 40, after: 40 }));
    }

    // Bảng thông tin A–Z đầy đủ
    const rowsXml = chosenFields.map((f, ri) => {
      const val = getInfoHubFieldValue(rec, f.id) || '—';
      const fill = ri % 2 === 1 ? '<w:shd w:val="clear" w:fill="F8FAFC"/>' : '';
      return `<w:tr>` +
        `<w:tc><w:tcPr><w:tcW w:w="3400" w:type="dxa"/>${fill}</w:tcPr>${docxPara(f.label, { bold: true, size: 11, before: 35, after: 35 })}</w:tc>` +
        `<w:tc><w:tcPr><w:tcW w:w="6200" w:type="dxa"/>${fill}</w:tcPr>${docxPara(val, { size: 11, before: 35, after: 35 })}</w:tc>` +
        `</w:tr>`;
    }).join('');
    bodyParts.push(`<w:tbl><w:tblPr><w:tblW w:w="9600" w:type="dxa"/>${tblBorders}</w:tblPr>${rowsXml}</w:tbl>`);

    // Tùy chọn kèm bảng đào tạo
    if (includeTrainTable && Array.isArray(rec.trainings) && rec.trainings.length) {
      bodyParts.push(docxPara('QUÁ TRÌNH ĐÀO TẠO & CHỨNG CHỈ', { bold: true, size: 12, color: '0F766E', before: 140, after: 60 }));
      const hdrRow = `<w:tr>` +
        `<w:tc><w:tcPr><w:tcW w:w="650" w:type="dxa"/><w:shd w:val="clear" w:fill="0F766E"/></w:tcPr>${docxPara('STT', { bold: true, size: 10, color: 'FFFFFF', align: 'center' })}</w:tc>` +
        `<w:tc><w:tcPr><w:tcW w:w="5150" w:type="dxa"/><w:shd w:val="clear" w:fill="0F766E"/></w:tcPr>${docxPara('Chuyên đề / Khóa học', { bold: true, size: 10, color: 'FFFFFF' })}</w:tc>` +
        `<w:tc><w:tcPr><w:tcW w:w="1800" w:type="dxa"/><w:shd w:val="clear" w:fill="0F766E"/></w:tcPr>${docxPara('Năm học / QĐ', { bold: true, size: 10, color: 'FFFFFF', align: 'center' })}</w:tc>` +
        `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/><w:shd w:val="clear" w:fill="0F766E"/></w:tcPr>${docxPara('Đào tạo lại', { bold: true, size: 10, color: 'FFFFFF', align: 'center' })}</w:tc>` +
        `</w:tr>`;
      const trRows = rec.trainings.map((t, ti) =>
        `<w:tr>` +
        `<w:tc><w:tcPr><w:tcW w:w="650" w:type="dxa"/></w:tcPr>${docxPara(String(t.stt || ti + 1), { size: 10, align: 'center' })}</w:tc>` +
        `<w:tc><w:tcPr><w:tcW w:w="5150" w:type="dxa"/></w:tcPr>${docxPara(t.chuyenDe || t.tenKhoa || t.name || '', { size: 10 })}</w:tc>` +
        `<w:tc><w:tcPr><w:tcW w:w="1800" w:type="dxa"/></w:tcPr>${docxPara(t.namHoc || '—', { size: 10, align: 'center' })}</w:tc>` +
        `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>${docxPara(t.daoTaoLai || '—', { size: 10, align: 'center' })}</w:tc>` +
        `</w:tr>`
      ).join('');
      bodyParts.push(`<w:tbl><w:tblPr><w:tblW w:w="9600" w:type="dxa"/>${tblBorders}</w:tblPr>${hdrRow}${trRows}</w:tbl>`);
    }
  });

  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>
    ${bodyParts.join('\n')}
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="850" w:right="850" w:bottom="850" w:left="950"/></w:sectPr>
  </w:body>
</w:document>`;

  const contentTypes = [
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`,
    `<Default Extension="xml" ContentType="application/xml"/>`,
    ...(mediaExts.has('png') ? [`<Default Extension="png" ContentType="image/png"/>`] : []),
    ...(mediaExts.has('jpeg') ? [`<Default Extension="jpeg" ContentType="image/jpeg"/>`] : []),
    `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>`
  ].join('');

  await putZipXml(entries, '[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${contentTypes}</Types>`);
  await putZipXml(entries, '_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  await putZipXml(entries, 'word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${mediaRels.join('')}</Relationships>`);
  await putZipXml(entries, 'word/document.xml', docXml);

  const blob = await writeZip(entries, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  const stamp = new Date().toISOString().slice(0, 10);
  const fileName = targetList.length === 1
    ? `Phieu_ThongTin_${infoHubNorm(targetList[0].hoTen || targetList[0].mnv).replace(/\s+/g, '_')}_${stamp}.docx`
    : `Phieu_ThongTin_CaNhan_AZ_${targetList.length}nguoi_${stamp}.docx`;
  if (typeof downloadBlob === 'function') {
    downloadBlob(blob, fileName, 'hrExport');
  } else if (typeof downloadBlobRaw === 'function') {
    downloadBlobRaw(blob, fileName);
  }
  if (typeof showToast === 'function') showToast(`📄 Đã xuất Phiếu Thông tin cá nhân Word (${targetList.length} người)!`);
}

function printPersonalInfoA4(targetList, chosenFields, includeTrainTable = false) {
  const unitName = (state && state.config && state.config.unitName) ? state.config.unitName.toUpperCase() : 'ĐỘI CỨU HỎA KHẨN NGUY';
  const pagesHtml = targetList.map((rec, idx) => {
    const prettyName = typeof formatTitleCaseName === 'function' ? formatTitleCaseName(rec.hoTen || rec.mnv) : (rec.hoTen || rec.mnv);
    const safeAv = /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(String(rec.avatar || '')) ? rec.avatar : '';
    const avHtml = safeAv
      ? `<img src="${esc(safeAv)}" alt="Ảnh 3x4" style="width:3cm;height:4cm;object-fit:cover;border:1px solid #94a3b8;border-radius:4px" />`
      : `<div style="width:3cm;height:4cm;border:1px dashed #94a3b8;display:flex;align-items:center;justify-content:center;color:#94a3b8;font-size:11px">Ảnh 3×4</div>`;
    const rows = chosenFields.map(f =>
      `<tr><th style="width:36%;text-align:left;background:#f8fafc">${esc(f.label)}</th><td>${esc(getInfoHubFieldValue(rec, f.id) || '—')}</td></tr>`
    ).join('');
    const trainHtml = (includeTrainTable && Array.isArray(rec.trainings) && rec.trainings.length)
      ? `<h3 style="margin:14px 0 6px;color:#0f766e;font-size:13pt">QUÁ TRÌNH ĐÀO TẠO &amp; CHỨNG CHỈ</h3>
         <table><thead><tr><th style="width:40px">STT</th><th>Chuyên đề</th><th style="width:110px">Năm học</th><th style="width:110px">Đào tạo lại</th></tr></thead>
         <tbody>${rec.trainings.map((t, ti) => `<tr><td style="text-align:center">${t.stt || ti + 1}</td><td>${esc(t.chuyenDe || t.tenKhoa || t.name || '')}</td><td style="text-align:center">${esc(t.namHoc || '—')}</td><td style="text-align:center">${esc(t.daoTaoLai || '—')}</td></tr>`).join('')}</tbody></table>`
      : '';
    return `
      <section class="page" style="${idx > 0 ? 'page-break-before:always;' : ''}">
        <div style="text-align:center;margin-bottom:10px">
          <div style="font-weight:700;color:#0f766e;font-size:11pt">${esc(unitName)}</div>
          <h1 style="margin:4px 0 2px;font-size:16pt;letter-spacing:0.4px">PHIẾU THÔNG TIN CÁ NHÂN TỔNG HỢP (A–Z)</h1>
          <div style="font-size:10.5pt;color:#475569">Ngày xuất: ${new Date().toLocaleDateString('vi-VN')}</div>
        </div>
        <div style="display:flex;gap:14px;align-items:center;margin-bottom:12px;padding:10px;border:1px solid #cbd5e1;border-radius:6px;background:#f8fafc">
          ${avHtml}
          <div style="line-height:1.6;font-size:12pt">
            <div style="font-size:14pt;font-weight:700;color:#0f172a">${esc(prettyName)}</div>
            <div><b>MNV:</b> ${esc(rec.mnv || '—')} &nbsp;|&nbsp; <b>Tổ trực:</b> ${esc(rec.toTruc || '—')}</div>
            <div><b>Chức vụ:</b> ${esc(rec.chucVu || '—')}</div>
            <div><b>Đơn vị:</b> ${esc(rec.donVi || '—')}</div>
            <div><b>SĐT:</b> ${esc(rec.sdt || '—')} &nbsp;|&nbsp; <b>CCCD:</b> ${esc(rec.cccd || '—')}</div>
          </div>
        </div>
        <table><tbody>${rows}</tbody></table>
        ${trainHtml}
      </section>
    `;
  }).join('');

  const w = window.open('', '_blank', 'width=900,height=750');
  if (!w) return alert('Trình duyệt đang chặn cửa sổ bật lên (Popup). Hãy cho phép Popup để in A4.');
  w.document.write(`<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><title>Phiếu Thông tin Cá nhân A-Z</title>
    <style>
      body{font-family:"Times New Roman",Times,serif;margin:0;padding:16px;color:#0f172a;background:#fff}
      table{width:100%;border-collapse:collapse;font-size:11.5pt}
      th,td{border:1px solid #cbd5e1;padding:6px 8px;vertical-align:top}
      thead th{background:#0f766e;color:#fff}
      @media print{body{padding:0}@page{size:A4 portrait;margin:12mm}}
    </style>
  </head><body>${pagesHtml}<script>window.onload=function(){setTimeout(function(){window.print();},250);};</script></body></html>`);
  w.document.close();
}

function openHrQuickProfileModal(mnv) {
  const rec = (records || []).find(r => r.mnv === mnv);
  if (!rec) return;
  const prettyName = typeof formatTitleCaseName === 'function' ? formatTitleCaseName(rec.hoTen || rec.mnv) : (rec.hoTen || rec.mnv);
  const safeAv = /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(String(rec.avatar || '')) ? rec.avatar : '';
  const avHtml = safeAv
    ? `<img src="${esc(safeAv)}" alt="${esc(prettyName)}" style="width:68px;height:90px;object-fit:cover;border-radius:8px;border:1px solid var(--ln);flex-shrink:0" />`
    : '';

  const stdRows = INFO_HUB_BASE_FIELDS
    .map(f => ({ label: f.label, val: getInfoHubFieldValue(rec, f.id || f.key) }))
    .filter(x => x.val);

  const extraRows = Object.entries(rec.extraFields || {})
    .filter(([, v]) => String(v || '').trim())
    .map(([k, v]) => ({ label: k, val: String(v).trim() }));

  const trList = Array.isArray(rec.trainings) ? rec.trainings.filter(t => {
    if (!t) return false;
    if (typeof evaluateTrainingItem === 'function') return !!evaluateTrainingItem(t).trained;
    const nh = String(t.namHoc || '').trim();
    const dl = String(t.daoTaoLai || '').trim();
    const isUntrained = s => !s || /^\*/.test(s) || /chưa\s*đào\s*tạo|chua\s*dao\s*tao/i.test(s);
    return !isUntrained(nh) || !isUntrained(dl);
  }) : [];

  const renderRows = list => list.map(x => `
    <div style="display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px dashed var(--ln);font-size:13px">
      <span class="muted" style="flex-shrink:0">${esc(x.label)}</span>
      <b style="text-align:right;word-break:break-word">${esc(x.val)}</b>
    </div>
  `).join('');

  const bodyHtml = `
    <div style="display:flex;flex-direction:column;gap:12px">
      <div class="row center" style="gap:12px;padding:10px;border-radius:10px;background:var(--sf-2);border:1px solid var(--ln)">
        ${avHtml}
        <div style="min-width:0;flex:1">
          <div style="font-size:16px;font-weight:800">${esc(prettyName)}</div>
          <div class="small muted">${esc(rec.chucVu || 'Nhân viên CHKN')} · MNV: <b>${esc(rec.mnv || '—')}</b></div>
          ${rec.toTruc ? `<div class="small" style="margin-top:3px"><span class="pill teal">${esc(rec.toTruc)}</span>${rec.sectionSub ? ` <span class="pill">${esc(rec.sectionSub)}</span>` : ''}</div>` : ''}
          ${rec.sdt ? `<div style="margin-top:6px"><a class="btn sm teal" href="tel:${esc(rec.sdt.replace(/\s+/g, ''))}">📞 Gọi ${esc(rec.sdt)}</a></div>` : ''}
        </div>
      </div>

      <div>
        <div class="small" style="font-weight:800;color:var(--teal);margin-bottom:4px">THÔNG TIN CƠ BẢN &amp; CÔNG TÁC</div>
        ${renderRows(stdRows) || '<div class="small muted">Chưa có thông tin cơ bản.</div>'}
      </div>

      ${extraRows.length ? `<div>
        <div class="small" style="font-weight:800;color:var(--teal);margin-bottom:4px">THÔNG TIN MỞ RỘNG A–Z (${extraRows.length} mục)</div>
        ${renderRows(extraRows)}
      </div>` : ''}

      ${trList.length ? `<div>
        <div class="small" style="font-weight:800;color:var(--teal);margin-bottom:4px">ĐÀO TẠO &amp; CHỨNG CHỈ (${trList.length} môn đã có dữ liệu)</div>
        <div style="display:flex;flex-direction:column;gap:4px">
          ${trList.map(t => `<div class="small" style="padding:5px 8px;background:var(--sf-2);border-radius:6px"><b>${esc(t.chuyenDe || t.tenKhoa || t.name || '')}</b> · Học: ${esc(t.namHoc || '—')} · Hạn: <b>${esc(t.daoTaoLai || '—')}</b></div>`).join('')}
        </div>
      </div>` : ''}
    </div>
  `;

  const allSingleFields = [
    ...INFO_HUB_BASE_FIELDS.map(f => ({ id: f.key, label: f.label })),
    ...extraRows.map(x => ({ id: `extra:${x.label}`, label: x.label }))
  ];
  window.__quickProfileExportArgs = { rec, fields: allSingleFields };

  const footerHtml = `
    <button type="button" class="btn primary" data-mnv="${esc(rec.mnv)}" onclick="closeModal();openEditModal(this.dataset.mnv)">✏️ Sửa hồ sơ</button>
    <button type="button" class="btn teal" onclick="exportPersonalInfoDocx([window.__quickProfileExportArgs.rec], window.__quickProfileExportArgs.fields, true)">📄 Xuất Word</button>
    <button type="button" class="btn" onclick="printPersonalInfoA4([window.__quickProfileExportArgs.rec], window.__quickProfileExportArgs.fields, true)">🖨️ In A4</button>
    <button type="button" class="btn ghost" onclick="closeModal()">Đóng</button>
  `;

  if (typeof openModal === 'function') {
    openModal(`Hồ sơ A–Z · ${prettyName}`, bodyHtml, footerHtml);
  }
}

// Tự động cập nhật thanh thống kê trường A–Z khi tải trang
if (typeof window !== 'undefined') {
  window.addEventListener('load', () => {
    setTimeout(() => { if (typeof renderInfoHubStats === 'function') renderInfoHubStats(); }, 600);
  });
}
