/* ==========================================================================
   18. CỔNG NẠP & CHỤP NHANH 360° — 1 Ô DUY NHẤT (CHÍNH THỨC v3.0.0)
       - Thay thế các nút tải file trùng lặp ở Tab 1, 5, 6, 10, 11 bằng 1 cổng
         thống nhất + nút 📸 Chụp giấy tờ trực tiếp (camera sau + nén 1280px).
       - Giữ nguyên toàn bộ thẻ <input type="file"> gốc ẩn trong DOM, không
         can thiệp vào 11 tệp nghiệp vụ lõi hay js/11-drive-sync-inbox.js.
       - Tự soi nhanh cấu trúc/nội dung file (.xlsx, .xls, .docx, .pdf, ảnh,
         .csv, .txt, .json, .chknbackup) -> phân loại 8 nhóm dữ liệu Đội CHKN
         -> hiển thị bảng kiểm duyệt (cho phép đổi loại & tick liên kết chéo)
         -> điều phối gọi lại đúng hàm xử lý gốc của từng phân hệ.
   ========================================================================== */
'use strict';

const UNIVERSAL_INTAKE_TYPES = [
  { key: 'schedule',          label: '📅 Lịch trực / Phân công ca (Tab 2–3)',      tab: 'att' },
  { key: 'leave_slip',        label: '📄 Đơn / Giấy nghỉ phép (Tab 11 + Tab 2)',   tab: 'annual' },
  { key: 'training_decision', label: '🎓 Quyết định / Kết quả đào tạo (Tab 5–6)',  tab: 'ocr' },
  { key: 'personal_info',     label: '👤 Thông tin / Hồ sơ cá nhân A–Z (Tab 5)',   tab: 'search' },
  { key: 'team_roster',       label: '👥 Danh sách Tổ trực 4 Tổ (Tab 1)',          tab: 'hr' },
  { key: 'avatars',           label: '🖼️ Ảnh thẻ 3×4 nhân sự (Tab 5)',            tab: 'search' },
  { key: 'equipment',         label: '🚒 Thiết bị / Phương tiện PCCC (Tab 10)',    tab: 'equip' },
  { key: 'backup_or_template',label: '📦 Sao lưu / Biểu mẫu hệ thống (Tab 4/9/11)',tab: 'sync' }
];

let universalIntakeQueue = []; // [{ id, file, name, size, ext, type, subKind, confidence, reason, crossLink, selected }]
let universalIntakeBusy = false;

function uiNorm(s) {
  return String(s ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function uiFmtSize(bytes) {
  const b = Number(bytes) || 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

function uiGetStaffList() {
  const list = [];
  const seen = new Set();
  const pushItem = (name, code) => {
    const n = uiNorm(name);
    if (!n || seen.has(n)) return;
    seen.add(n);
    list.push({ name: String(name || '').trim(), norm: n, code: String(code || '').trim().replace(/^0+/, '') });
  };
  if (typeof state !== 'undefined' && Array.isArray(state.staff)) {
    state.staff.forEach(p => p && pushItem(p.name, p.code));
  }
  if (typeof records !== 'undefined' && Array.isArray(records)) {
    records.forEach(r => r && pushItem(r.name, r.mnv));
  }
  return list;
}

function uiGetSubjectTokens() {
  if (typeof subjectCatalog === 'undefined' || !Array.isArray(subjectCatalog)) return [];
  return subjectCatalog.map(s => uiNorm(typeof s === 'string' ? s : (s && (s.name || s.label || s.code)))).filter(x => x.length >= 3);
}

/**
 * Bộ phân loại thuần logic (pure) cho 8 nhóm tệp của Đội CHKN.
 * Trả về: { type, subKind, confidence, reason, crossLink }
 */
function classifyIntakeDocument(info) {
  const fileName = String(info.fileName || '');
  const ext = String(info.ext || '').toLowerCase().replace(/^\./, '');
  const fnNorm = uiNorm(fileName);
  const textNorm = uiNorm(info.textSample || '');
  const headerNorm = uiNorm((info.headerCells || []).join(' '));
  const combined = `${fnNorm} ${headerNorm} ${textNorm}`.trim();
  const staffList = Array.isArray(info.staffList) ? info.staffList : [];
  const subjectTokens = Array.isArray(info.subjectTokens) ? info.subjectTokens : [];

  // 1. Tệp sao lưu .chknbackup
  if (ext === 'chknbackup') {
    return {
      type: 'backup_or_template',
      subKind: 'recovery_kit',
      confidence: 99,
      reason: 'Gói khôi phục toàn phần (.chknbackup)',
      crossLink: false
    };
  }

  // 2. Tệp JSON (Sổ Năm vs Sao lưu tổng)
  if (ext === 'json') {
    const j = info.jsonObj;
    if (j && (j.schema === 'chkn-annual-ledger-v1' || (Array.isArray(j.leaveEntries) && Array.isArray(j.otEntries)))) {
      return {
        type: 'backup_or_template',
        subKind: 'annual_json',
        confidence: 98,
        reason: 'Bản sao lưu Sổ Phép & Tăng cường (Tab 11)',
        crossLink: false
      };
    }
    return {
      type: 'backup_or_template',
      subKind: 'universal_json',
      confidence: 96,
      reason: 'Bản sao lưu dữ liệu hệ thống (.json)',
      crossLink: false
    };
  }

  // 3. Tệp Ảnh (.jpg/.jpeg/.png/.webp)
  if (['jpg', 'jpeg', 'png', 'webp', 'bmp'].includes(ext)) {
    // 3a. Khớp MNV hoặc Họ tên nhân sự -> Ảnh thẻ 3x4
    const matchedStaff = staffList.find(p => {
      if (p.code && p.code.length >= 4 && fnNorm.includes(p.code)) return true;
      if (p.norm.length >= 6 && fnNorm.includes(p.norm)) return true;
      return false;
    });
    const looksLikeDocImg = /\b(quyet dinh|qd|phep|nghi phep|don xin|chung chi|gcn|bang cap|lich truc)\b/.test(fnNorm);
    if (matchedStaff && !looksLikeDocImg) {
      return {
        type: 'avatars',
        subKind: 'avatar',
        confidence: 95,
        reason: `Tên ảnh khớp nhân sự Đội CHKN (${matchedStaff.name})`,
        crossLink: false
      };
    }
    if (/\b(nghi phep|giay phep|don xin nghi|phep nam)\b/.test(fnNorm)) {
      return {
        type: 'leave_slip',
        subKind: 'slip_image',
        confidence: 91,
        reason: 'Ảnh chụp Đơn / Giấy nghỉ phép -> nhận diện Tổ & chia lịch',
        crossLink: true
      };
    }
    return {
      type: 'training_decision',
      subKind: 'ocr_image',
      confidence: looksLikeDocImg ? 92 : 76,
      reason: looksLikeDocImg
        ? 'Ảnh chụp Quyết định / Chứng chỉ đào tạo -> Quét OCR (Tab 6)'
        : 'Ảnh tài liệu -> mặc định Quét OCR Quyết định (có thể đổi sang Giấy phép / Ảnh thẻ)',
      crossLink: true
    };
  }

  // 4. Tính điểm cho các tệp văn bản / bảng (.xlsx, .xls, .csv, .docx, .pdf, .txt)
  const scores = {
    schedule: 0,
    leave_slip: 0,
    training_decision: 0,
    personal_info: 0,
    team_roster: 0,
    equipment: 0,
    unit_template: 0
  };
  const reasons = {
    schedule: [],
    leave_slip: [],
    training_decision: [],
    personal_info: [],
    team_roster: [],
    equipment: [],
    unit_template: []
  };

  const addScore = (cat, pts, why) => {
    scores[cat] += pts;
    if (why && !reasons[cat].includes(why)) reasons[cat].push(why);
  };

  // --- Mẫu chấm công đơn vị (.xlsx) ---
  if (ext === 'xlsx') {
    const hasDayCols = /\b1\b.*\b15\b.*\b28\b/.test(headerNorm) || /\bcham cong\b/.test(combined);
    const hasUnitTplWords = /\b(mau cham cong|bang cham cong|tong cong|cong ngay|cong dem)\b/.test(combined);
    if (hasDayCols && hasUnitTplWords && !/\b(ca ngay|ca dem|ra ca)\b/.test(combined)) {
      addScore('unit_template', 85, 'Cấu trúc Biểu mẫu bảng chấm công 31 ngày của đơn vị');
    }
  }

  // --- Lịch trực / Phân công ca ---
  if (/\b(lich truc|phan cong truc|bang truc|truc ca)\b/.test(fnNorm)) addScore('schedule', 45, 'Tên file là Lịch trực');
  if (/\b(ca ngay|ca dem|ra ca)\b/.test(combined)) addScore('schedule', 45, 'Có cột Ca Ngày / Ca Đêm / Ra ca');
  if (/\b(lich truc|phan cong ca truc|truc chi huy|truc 4 to)\b/.test(textNorm)) addScore('schedule', 25, 'Nội dung phân công ca trực');
  if (/\b(0?[1-9]|[12]\d|3[01])\/(0?[1-9]|1[0-2])\b/.test(String(info.textSample || ''))) {
    const dateHits = (String(info.textSample || '').match(/\b(0?[1-9]|[12]\d|3[01])\/(0?[1-9]|1[0-2])\b/g) || []).length;
    if (dateHits >= 5) addScore('schedule', 25, `Thấy ${dateHits} mốc ngày trực`);
  }

  // --- Đơn / Giấy nghỉ phép ---
  if (/\b(nghi phep|giay phep|don xin nghi|phep nam)\b/.test(fnNorm)) addScore('leave_slip', 50, 'Tên file là Đơn / Giấy nghỉ phép');
  if (/\b(don xin nghi phep|giay nghi phep|xin nghi phep|nghi phep nam|kinh gui.*nghi phep)\b/.test(textNorm)) {
    addScore('leave_slip', 55, 'Nội dung Đơn / Giấy nghỉ phép');
  }
  if (/\b(tu ngay|den ngay|so ngay nghi)\b/.test(textNorm) && /\b(phep|nghi om|nghi bu|nghi viec rieng)\b/.test(textNorm)) {
    addScore('leave_slip', 30, 'Có khoảng ngày nghỉ phép');
  }

  // --- Quyết định / Kết quả đào tạo & Chứng chỉ ---
  if (/\b(quyet dinh|qd|dao tao|huan luyen|chung chi|gcn|ket qua)\b/.test(fnNorm)) {
    addScore('training_decision', 40, 'Tên file Quyết định / Đào tạo / Chứng chỉ');
  }
  if (/\b(quyet dinh|cong nhan ket qua|cap giay chung nhan|khoa huan luyen|hoan thanh khoa|chuong trinh huan luyen)\b/.test(textNorm)) {
    addScore('training_decision', 45, 'Nội dung Quyết định / Kết quả huấn luyện');
  }
  if (/\b(ngay cap|het han|hieu luc|so chung chi|so gcn|mon hoc|huan luyen dinh ky)\b/.test(combined)) {
    addScore('training_decision', 35, 'Có cột Ngày cấp / Hết hạn / Chứng chỉ');
  }
  const subjHits = subjectTokens.filter(tk => textNorm.includes(tk)).length;
  if (subjHits >= 2) addScore('training_decision', 25, `Khớp ${subjHits} môn đào tạo CHKN`);

  // --- Thông tin / Hồ sơ cá nhân (A–Z) ---
  if (/\b(trich ngang|ly lich|ho so|thong tin ca nhan|nhan su|danh ba)\b/.test(fnNorm)) {
    addScore('personal_info', 40, 'Tên file Hồ sơ / Trích ngang nhân sự');
  }
  const hrFieldWords = ['cccd', 'cmnd', 'ngay sinh', 'dien thoai', 'sdt', 'email', 'trinh do', 'dia chi', 'que quan', 'ngay vao', 'dan toc', 'ton giao', 'so the', 'bang lai'];
  const hrHits = hrFieldWords.filter(w => combined.includes(w)).length;
  if (hrHits >= 2) addScore('personal_info', 30 + hrHits * 10, `Có ${hrHits} trường thông tin cá nhân (CCCD, Ngày sinh, SĐT...)`);
  if (/\b(mnv|ma nhan vien|ma nv)\b/.test(headerNorm) && /\b(ho va ten|ho ten)\b/.test(headerNorm)) {
    addScore('personal_info', 25, 'Có cột MNV & Họ tên');
  }

  // --- Danh sách Tổ trực (Tab 1) ---
  if (['xlsx', 'xls', 'csv'].includes(ext)) {
    if (/\b(danh sach to|phan to|to truc|doi hinh)\b/.test(fnNorm)) addScore('team_roster', 45, 'Tên file Danh sách Tổ trực');
    if (/\b(to truc|chuc danh|vai tro)\b/.test(headerNorm) && /\b(ho va ten|ho ten)\b/.test(headerNorm) && hrHits < 2 && scores.training_decision < 30) {
      addScore('team_roster', 40, 'Bảng phân Tổ & Chức danh trực');
    }
  }

  // --- Thiết bị / Phương tiện PCCC (Tab 10) ---
  if (/\b(thiet bi|phuong tien|pccc|cnch|xe chua chay|dang kiem|kiem dinh|qd 238|nd 105|phu luc ttb|thong ke pt)\b/.test(fnNorm)) {
    addScore('equipment', 50, 'Tên file Phương tiện / Thiết bị / Kiểm định PCCC');
  }
  const eqWords = ['xe chua chay', 'rosenbauer', 'panther', 'titan', 'oshkosh', 'dang kiem', 'kiem dinh', 'bao hiem xe', 'bien so', 'lang phun', 'voi chua chay', 'may bom', 'binh bot', 'binh co2', 'scba', 'mat na phong doc', 'may cat', 'may phat dien', 'thang chua chay', 'be nuoc', 'tru nuoc', 'phuong tien pccc'];
  const eqHits = eqWords.filter(w => combined.includes(w)).length;
  if (eqHits >= 2) addScore('equipment', 35 + eqHits * 12, `Phát hiện ${eqHits} từ khóa phương tiện / thiết bị PCCC`);
  if (/\b\d{2}[a-z]{1,2}[-\s]?\d{3}(?:\.\d{2})?\b/.test(textNorm) && /(dang kiem|xe|kiem dinh|chua chay|bao hiem)/.test(combined)) {
    addScore('equipment', 35, 'Có biển số xe & thông tin đăng kiểm/kiểm định');
  }

  // PDF scan không có lớp chữ -> mặc định Quét OCR Quyết định (Tab 6)
  if (ext === 'pdf' && textNorm.length < 25 && Math.max(...Object.values(scores)) < 35) {
    return {
      type: 'training_decision',
      subKind: 'ocr_pdf',
      confidence: 78,
      reason: 'PDF dạng ảnh scan -> chuyển sang Quét OCR Quyết định (ưu tiên Google Drive OCR)',
      crossLink: true
    };
  }

  // Chọn loại có điểm cao nhất
  let bestKey = 'personal_info';
  let bestScore = -1;
  for (const [k, sc] of Object.entries(scores)) {
    if (sc > bestScore) {
      bestScore = sc;
      bestKey = k;
    }
  }

  if (bestKey === 'unit_template' && bestScore >= 60) {
    return {
      type: 'backup_or_template',
      subKind: 'unit_template',
      confidence: Math.min(97, bestScore),
      reason: reasons.unit_template.join(' · ') || 'Biểu mẫu chấm công Excel đơn vị',
      crossLink: false
    };
  }

  if (bestScore < 20) {
    // Fallback an toàn theo đuôi file
    if (ext === 'pdf') {
      return {
        type: 'training_decision',
        subKind: 'ocr_pdf',
        confidence: 65,
        reason: 'PDF chung -> mặc định Quét OCR Quyết định (chọn lại nếu là Giấy phép / Hồ sơ)',
        crossLink: true
      };
    }
    return {
      type: 'personal_info',
      subKind: 'info_hub',
      confidence: 60,
      reason: 'Tệp tài liệu chung -> mặc định gom vào Thông tin Tổng hợp (Tab 5)',
      crossLink: false
    };
  }

  let subKind = ext;
  if (bestKey === 'training_decision') {
    subKind = ext === 'pdf' ? 'ocr_pdf' : (['xlsx', 'xls', 'csv', 'docx'].includes(ext) ? 'smart_import' : 'ocr_image');
  } else if (bestKey === 'schedule') {
    subKind = 'external_schedule';
  } else if (bestKey === 'leave_slip') {
    subKind = 'leave_slip';
  }

  return {
    type: bestKey,
    subKind,
    confidence: Math.min(98, Math.max(65, 50 + Math.round(bestScore * 0.5))),
    reason: reasons[bestKey].slice(0, 2).join(' · ') || 'Nhận diện theo cấu trúc tệp',
    crossLink: bestKey === 'schedule' || bestKey === 'leave_slip' || (bestKey === 'training_decision' && (subKind === 'ocr_pdf' || subKind === 'ocr_image'))
  };
}

/**
 * Nhận diện nhanh nhân sự thuộc Đội CHKN Đà Nẵng trong văn bản (ưu tiên MNV 6 số trước, rồi Họ tên).
 * Đặc biệt hữu ích với bảng điểm toàn Tổng công ty ACV (60+ người từ nhiều Cảng).
 */
function detectChknStaffMatchesInText(rawText, staffList) {
  const txt = String(rawText || '');
  if (!txt || !Array.isArray(staffList) || !staffList.length) return [];
  const normTxt = uiNorm(txt);
  const digitsSet = new Set((txt.match(/\b0?\d{5,6}\b/g) || []).map(x => x.replace(/^0+/, '')));
  const hits = [];
  const seen = new Set();
  for (const p of staffList) {
    if (!p || !p.norm || seen.has(p.norm)) continue;
    const byCode = p.code && p.code.length >= 4 && digitsSet.has(p.code);
    const byName = p.norm.length >= 6 && normTxt.includes(p.norm);
    if (byCode || byName) {
      seen.add(p.norm);
      hits.push({ name: p.name, code: p.code, via: byCode ? 'MNV' : 'Tên' });
    }
  }
  return hits;
}

/**
 * Soi nhanh nội dung 1 file trực tiếp trên trình duyệt; nếu là PDF scan hoặc ảnh chụp
 * (không phải ảnh thẻ 3×4) và máy đang có mạng + nối Drive -> chạy Google Drive Pre-OCR
 * 1 lần duy nhất ngay tại đây để phân loại đúng từ nội dung thật & không quét lại lần 2.
 */
async function inspectFileForIntake(file) {
  const name = String(file.name || 'file');
  const ext = (name.split('.').pop() || '').toLowerCase();
  const isImage = ['jpg', 'jpeg', 'png', 'webp', 'bmp'].includes(ext);
  let textSample = '';
  let headerCells = [];
  let jsonObj = null;
  let preOcrText = '';
  let preOcrTables = [];
  let driveFileId = '';
  let usedPreOcr = false;
  let pdfDocForPreview = null;

  const staffList = uiGetStaffList();
  const fnNorm = uiNorm(name);
  const looksLikeAvatar = isImage &&
    !/\b(quyet dinh|qd|phep|nghi phep|don xin|chung chi|gcn|bang cap|lich truc)\b/.test(fnNorm) &&
    staffList.some(p => (p.code && p.code.length >= 4 && fnNorm.includes(p.code)) || (p.norm.length >= 6 && fnNorm.includes(p.norm)));

  try {
    if (ext === 'json') {
      const raw = await file.text();
      jsonObj = JSON.parse(raw);
    } else if (ext === 'txt' || ext === 'csv') {
      const raw = await file.text();
      textSample = raw.slice(0, 6000);
      headerCells = raw.split(/\r?\n/).slice(0, 5).join(' ').split(/[,\t;]+/).slice(0, 30);
    } else if (ext === 'docx') {
      const JSZipLib = typeof ensureLib === 'function' ? await ensureLib('JSZip') : window.JSZip;
      if (JSZipLib) {
        const zip = await JSZipLib.loadAsync(await file.arrayBuffer());
        const docXml = zip.file('word/document.xml');
        if (docXml) {
          const xmlStr = await docXml.async('string');
          textSample = xmlStr
            .replace(/<\/w:p>/g, '\n')
            .replace(/<\/w:tc>/g, ' | ')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .slice(0, 8000);
        }
      }
    } else if (ext === 'xlsx' || ext === 'xls') {
      const XLSXLib = typeof ensureLib === 'function' ? await ensureLib('XLSX') : window.XLSX;
      if (XLSXLib) {
        const wb = XLSXLib.read(await file.arrayBuffer(), { type: 'array', sheetRows: 45 });
        const firstSheet = wb.SheetNames[0];
        if (firstSheet) {
          const rows = XLSXLib.utils.sheet_to_json(wb.Sheets[firstSheet], { header: 1, defval: '' });
          headerCells = rows.slice(0, 8).flat().map(c => String(c || '').trim()).filter(Boolean).slice(0, 60);
          textSample = rows.slice(0, 40).map(r => r.join(' ')).join('\n').slice(0, 8000);
        }
      }
    } else if (ext === 'pdf') {
      const pdfLib = typeof ensureLib === 'function' ? await ensureLib('pdfjsLib') : window.pdfjsLib;
      if (pdfLib && typeof pdfLib.getDocument === 'function') {
        const doc = await pdfLib.getDocument({ data: await file.arrayBuffer() }).promise;
        pdfDocForPreview = doc;
        const maxPages = Math.min(doc.numPages || 1, 2);
        const parts = [];
        for (let p = 1; p <= maxPages; p++) {
          const page = await doc.getPage(p);
          const tc = await page.getTextContent();
          parts.push((tc.items || []).map(it => it.str || '').join(' '));
        }
        textSample = parts.join('\n').slice(0, 8000);
      }
    }
  } catch (_) {
    // Fallback nhẹ bằng tên file nếu tệp nén/scan đặc biệt
  }

  let page1Snap = '';
  let page1OcrText = '';

  // Google Drive Pre-OCR cho PDF scan (chữ rỗng) & Ảnh chụp tài liệu
  // Với PDF nhiều trang -> chỉ chụp & OCR nhanh ĐÚNG TRANG 1 (~1s) để phân loại và tái sử dụng khi bấm Xác nhận!
  const needsScanOcr = (ext === 'pdf' && textSample.replace(/\s+/g, '').length < 30) || (isImage && !looksLikeAvatar);
  if (needsScanOcr && uiCanUseGoogleDriveOcr()) {
    try {
      if (ext === 'pdf' && pdfDocForPreview && (pdfDocForPreview.numPages || 1) >= 2 && typeof document !== 'undefined' && typeof document.createElement === 'function') {
        renderUniversalIntakeQueue(`⚡ Đang chụp nhanh Trang 1 của "${name}" để nhận diện loại...`);
        const p1Url = await uiRenderPdfPageToJpeg(pdfDocForPreview, 1, 1280, 0.72);
        if (p1Url) {
          page1Snap = p1Url;
          const r1 = await callDriveBridge('ocrImageTemp', {
            fileName: `${name}_p1.jpg`,
            mimeType: 'image/jpeg',
            base64: p1Url.split(',')[1] || ''
          });
          if (r1 && r1.ok && (r1.text || (Array.isArray(r1.tables) && r1.tables.length))) {
            page1OcrText = String(r1.text || '');
            if (Array.isArray(r1.tables) && r1.tables.length) preOcrTables = r1.tables;
            textSample = (page1OcrText || JSON.stringify(preOcrTables)).slice(0, 12000);
            usedPreOcr = true;
          }
        }
      }
      if (!usedPreOcr) {
        renderUniversalIntakeQueue(`☁️ Google Drive OCR đang đọc nội dung thật của "${name}"...`);
        const gRes = await runGoogleDriveOcrForFile(file);
        if (gRes && gRes.ok && (gRes.text || (Array.isArray(gRes.tables) && gRes.tables.length))) {
          preOcrText = gRes.text || '';
          preOcrTables = Array.isArray(gRes.tables) ? gRes.tables : [];
          textSample = (preOcrText || JSON.stringify(preOcrTables)).slice(0, 12000);
          driveFileId = gRes.fileId || '';
          usedPreOcr = true;
        } else if (gRes && gRes.fileId) {
          driveFileId = gRes.fileId;
        }
      }
    } catch (_) {
      // Giữ nguyên luồng fallback an toàn
    }
  }

  // Khi đã có văn bản sạch từ Google Pre-OCR cho ảnh chụp, phân loại như văn bản thật thay vì chỉ đoán theo tên ảnh
  const cls = classifyIntakeDocument({
    fileName: name,
    ext: (isImage && usedPreOcr) ? 'txt' : ext,
    textSample,
    headerCells,
    jsonObj,
    staffList,
    subjectTokens: uiGetSubjectTokens()
  });

  // Giữ subKind gốc cho ảnh chụp khi là Quyết định đào tạo
  let finalSubKind = cls.subKind;
  if (cls.type === 'training_decision' && isImage) finalSubKind = 'ocr_image';
  if (cls.type === 'training_decision' && ext === 'pdf') finalSubKind = 'ocr_pdf';

  const chknMatches = detectChknStaffMatchesInText(preOcrText || page1OcrText || textSample, staffList);

  return {
    id: 'ui_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
    file,
    name,
    size: file.size || 0,
    ext,
    type: cls.type,
    subKind: finalSubKind,
    confidence: usedPreOcr ? Math.min(99, Math.max(cls.confidence, 92)) : cls.confidence,
    reason: usedPreOcr ? `☁️ Google OCR đọc sạch · ${cls.reason}` : cls.reason,
    crossLink: cls.crossLink,
    preOcrText,
    preOcrTables,
    page1Snap,
    page1OcrText,
    driveFileId,
    usedPreOcr,
    chknMatches,
    selected: true
  };
}

async function uiRenderPdfPageToJpeg(pdfDoc, pageNum, maxTargetDim = 1280, quality = 0.72) {
  const page = await pdfDoc.getPage(pageNum);
  const baseVp = page.getViewport({ scale: 1 });
  const maxDim = Math.max(baseVp.width || 1000, baseVp.height || 1000);
  const scale = Math.min(1.8, Math.max(1.0, maxTargetDim / maxDim));
  const vp = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(vp.width);
  canvas.height = Math.round(vp.height);
  const ctx = canvas.getContext('2d');
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  canvas.width = 0;
  canvas.height = 0;
  return dataUrl;
}

function openUniversalIntakeModal() {
  const bd = document.getElementById('universalIntakeModal');
  if (!bd) return;
  bd.classList.add('open');
  renderUniversalIntakeQueue();
}

function closeUniversalIntakeModal() {
  const bd = document.getElementById('universalIntakeModal');
  if (bd) bd.classList.remove('open');
}

function clearUniversalIntakeQueue() {
  universalIntakeQueue = [];
  renderUniversalIntakeQueue();
}

async function handleUniversalIntakeFiles(fileList) {
  const files = Array.from(fileList || []).filter(Boolean);
  if (!files.length) return;
  openUniversalIntakeModal();
  universalIntakeBusy = true;
  renderUniversalIntakeQueue(`🔍 Đang soi cấu trúc ${files.length} tệp để tự phân loại...`);

  const inspected = [];
  for (const f of files) {
    inspected.push(await inspectFileForIntake(f));
  }
  universalIntakeQueue = [...universalIntakeQueue, ...inspected];
  universalIntakeBusy = false;
  renderUniversalIntakeQueue();
}

/**
 * Nén ảnh chụp trực tiếp từ Camera điện thoại (thường 4–8MB) xuống ~1280px JPEG 0.76 (~110KB)
 * để tải lên Google Drive OCR siêu nhanh trong 1–2 giây mà vẫn nét căng chữ viết tay.
 */
async function uiCompressCapturedPhoto(file, maxTargetDim = 1280, quality = 0.76) {
  if (!file || typeof document === 'undefined' || typeof Image === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
    return file;
  }
  try {
    const objUrl = URL.createObjectURL(file);
    const img = await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = reject;
      im.src = objUrl;
    });
    URL.revokeObjectURL(objUrl);

    const w = img.naturalWidth || img.width || 0;
    const h = img.naturalHeight || img.height || 0;
    if (!w || !h) return file;
    const scale = Math.min(1, maxTargetDim / Math.max(w, h));
    const tw = Math.round(w * scale);
    const th = Math.round(h * scale);

    const canvas = document.createElement('canvas');
    canvas.width = tw;
    canvas.height = th;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, tw, th);

    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
    canvas.width = 0;
    canvas.height = 0;
    if (!blob) return file;

    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    const cleanName = (file.name && !/^image\./i.test(file.name)) ? file.name.replace(/\.[^.]+$/, '.jpg') : `ChupNhanh_${stamp}.jpg`;
    return typeof File === 'function' ? new File([blob], cleanName, { type: 'image/jpeg' }) : file;
  } catch (_) {
    return file;
  }
}

function triggerQuickCameraCapture() {
  const inp = document.getElementById('universalCameraInput');
  if (inp) {
    inp.click();
    return;
  }
  openUniversalIntakeModal();
}

async function handleQuickCameraFiles(fileList) {
  const rawFiles = Array.from(fileList || []).filter(Boolean);
  if (!rawFiles.length) return;
  openUniversalIntakeModal();
  universalIntakeBusy = true;
  renderUniversalIntakeQueue(`📸 Đang nén ảnh chụp cho nét & nhẹ rồi gửi Google OCR...`);

  const compressed = [];
  for (const f of rawFiles) {
    compressed.push(await uiCompressCapturedPhoto(f, 1280, 0.76));
  }
  universalIntakeBusy = false;
  await handleUniversalIntakeFiles(compressed);
}

function uiCanUseGoogleDriveOcr() {
  return typeof callDriveBridge === 'function' &&
    typeof isDriveBridgeConfigured === 'function' &&
    isDriveBridgeConfigured() &&
    (typeof navigator === 'undefined' || navigator.onLine !== false);
}

async function uiFileToBase64(file) {
  if (!file) return '';
  if (typeof file.arrayBuffer === 'function') {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const chunk = 0x8000;
    let bin = '';
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }
  return '';
}

async function runGoogleDriveOcrForFile(file) {
  if (!uiCanUseGoogleDriveOcr()) return { ok: false, reason: 'offline_or_unconfigured' };
  const ext = String(file.name || '').split('.').pop().toLowerCase();
  const isImage = ['jpg', 'jpeg', 'png', 'webp', 'bmp'].includes(ext) || (file.type && file.type.startsWith('image/'));
  if (isImage && typeof runHardenedOcrForFile === 'function') {
    try {
      const hRes = await runHardenedOcrForFile(file);
      if (hRes && hRes.ok && (hRes.text || (hRes.tables && hRes.tables.length))) {
        return {
          ok: true,
          text: hRes.text || '',
          tables: hRes.tables || [],
          fileId: '', // Giữ rỗng để archiveIntakeItemToDrive tải nguyên file màu gốc lên Drive
          method: hRes.method || 'drive_ocr_vi'
        };
      }
    } catch (_) {}
  }

  const mime = file.type || (ext === 'pdf' ? 'application/pdf' : 'image/jpeg');
  const base64 = await uiFileToBase64(file);
  if (!base64) return { ok: false, reason: 'empty_file' };

  const res = await callDriveBridge('uploadToInbox', {
    fileName: file.name || ('QuyetDinh_' + Date.now() + '.' + ext),
    mimeType: mime,
    base64
  });
  const item = res && res.item;
  const tables = Array.isArray(res && res.tables) ? res.tables : [];
  if ((item && item.ocrOk && item.text && item.text.trim().length >= 20) || tables.length > 0) {
    return {
      ok: true,
      text: (item && item.text) || '',
      tables,
      fileId: (item && item.id) || res.id || '',
      method: (item && item.method) || 'drive_ocr_vi'
    };
  }
  return { ok: false, reason: 'drive_ocr_empty', fileId: (res && res.id) || '', tables: [] };
}

function updateUniversalIntakeItemType(id, newType) {
  const item = universalIntakeQueue.find(x => x.id === id);
  if (!item) return;
  item.type = newType;
  if (newType === 'training_decision') {
    item.subKind = item.ext === 'pdf' ? 'ocr_pdf' : (['jpg', 'jpeg', 'png', 'webp', 'bmp'].includes(item.ext) ? 'ocr_image' : 'smart_import');
    item.crossLink = (item.subKind === 'ocr_pdf' || item.subKind === 'ocr_image') ? uiCanUseGoogleDriveOcr() : false;
  } else if (newType === 'schedule') {
    item.subKind = 'external_schedule';
    item.crossLink = true;
  } else if (newType === 'leave_slip') {
    item.subKind = 'leave_slip';
    item.crossLink = true;
  } else if (newType === 'backup_or_template') {
    item.subKind = item.ext === 'chknbackup' ? 'recovery_kit' : (item.ext === 'xlsx' ? 'unit_template' : 'universal_json');
  }
  item.reason = 'Người dùng đã chọn thủ công';
  renderUniversalIntakeQueue();
}

function toggleUniversalIntakeItemCrossLink(id, checked) {
  const item = universalIntakeQueue.find(x => x.id === id);
  if (item) item.crossLink = !!checked;
}

function toggleUniversalIntakeItemSelected(id, checked) {
  const item = universalIntakeQueue.find(x => x.id === id);
  if (item) item.selected = !!checked;
  renderUniversalIntakeQueue();
}

function removeUniversalIntakeItem(id) {
  universalIntakeQueue = universalIntakeQueue.filter(x => x.id !== id);
  renderUniversalIntakeQueue();
}

function renderUniversalIntakeQueue(statusMsg = '') {
  const box = document.getElementById('universalIntakeList');
  const statusEl = document.getElementById('universalIntakeStatus');
  const btnRun = document.getElementById('btnRunUniversalIntake');
  if (statusEl) {
    statusEl.textContent = statusMsg || (
      universalIntakeQueue.length
        ? `Đã nhận diện ${universalIntakeQueue.length} tệp — kiểm tra nhanh bên dưới rồi bấm "Xác nhận xử lý".`
        : 'Chọn hoặc kéo thả bất kỳ file nào (Lịch trực, Giấy phép, Quyết định đào tạo, Hồ sơ nhân sự, Ảnh thẻ 3×4, Thiết bị, Sao lưu...).'
    );
  }
  const selectedCount = universalIntakeQueue.filter(x => x.selected).length;
  if (btnRun) {
    btnRun.disabled = universalIntakeBusy || !selectedCount;
    btnRun.textContent = selectedCount ? `✅ Xác nhận xử lý (${selectedCount} tệp)` : '✅ Xác nhận xử lý';
  }
  if (!box) return;

  if (!universalIntakeQueue.length) {
    box.innerHTML = `<div class="muted small" style="text-align:center;padding:18px">Chưa có tệp nào trong hàng chờ. Bạn có thể chọn cùng lúc nhiều tệp khác loại!</div>`;
    return;
  }

  const canDriveOcr = uiCanUseGoogleDriveOcr();
  const folderHintMap = {
    training_decision: '06_KhoTaiLieu_TuPhanLoai/QuyetDinh_DaoTao',
    leave_slip: '06_KhoTaiLieu_TuPhanLoai/Giay_NghiPhep',
    schedule: '06_KhoTaiLieu_TuPhanLoai/Lich_Truc',
    personal_info: '06_KhoTaiLieu_TuPhanLoai/ThongTin_CaNhan',
    equipment: '06_KhoTaiLieu_TuPhanLoai/ThietBi_PCCC'
  };

  box.innerHTML = universalIntakeQueue.map(it => {
    const optsHtml = UNIVERSAL_INTAKE_TYPES.map(t =>
      `<option value="${t.key}" ${t.key === it.type ? 'selected' : ''}>${esc(t.label)}</option>`
    ).join('');
    let crossHtml = '';
    if (it.type === 'schedule') {
      crossHtml = `<label class="small" style="display:inline-flex;align-items:center;gap:5px;margin-top:4px;cursor:pointer">
        <input type="checkbox" ${it.crossLink ? 'checked' : ''} onchange="toggleUniversalIntakeItemCrossLink('${esc(it.id)}', this.checked)" />
        Tự đối soát Phép / Ốm / Tăng cường vào Sổ Năm (Tab 11)
      </label>`;
    } else if (it.type === 'training_decision' && (it.subKind === 'ocr_pdf' || it.subKind === 'ocr_image')) {
      const checked = it.crossLink !== false && canDriveOcr;
      if (it.crossLink === undefined) it.crossLink = canDriveOcr;
      crossHtml = it.usedPreOcr
        ? `<div class="small" style="margin-top:4px;color:var(--teal);font-weight:600">✅ Đã đọc sạch sẵn bằng Google Drive OCR — bấm Xác nhận để duyệt ngay (không quét lại lần 2)</div>`
        : (canDriveOcr
          ? `<label class="small" style="display:inline-flex;align-items:center;gap:5px;margin-top:4px;cursor:pointer;color:var(--teal);font-weight:600">
              <input type="checkbox" ${checked ? 'checked' : ''} onchange="toggleUniversalIntakeItemCrossLink('${esc(it.id)}', this.checked)" />
              ☁️ Quét bằng Google Drive OCR siêu chuẩn
            </label>`
          : `<div class="small muted" style="margin-top:4px">↳ Chưa nối Google Drive (Tab 9) hoặc ngoại tuyến → sẽ quét bằng OCR cục bộ trên máy</div>`);
    } else if (it.type === 'leave_slip') {
      crossHtml = `<div class="small muted" style="margin-top:4px">↳ Tự nhận diện Tổ → mở khung duyệt Lưu Sổ Năm &amp; Chia lịch trực (Tab 11)${it.usedPreOcr ? ' · <b>Đã đọc sạch bằng Google OCR</b>' : ''}</div>`;
    } else if (it.usedPreOcr) {
      crossHtml = `<div class="small" style="margin-top:4px;color:var(--teal)">✅ Đã đọc sạch văn bản bằng Google Drive OCR</div>`;
    }

    const chknHtml = (Array.isArray(it.chknMatches) && it.chknMatches.length)
      ? `<div class="small" style="margin-top:4px;color:var(--teal);font-weight:600">🎯 Khớp ${it.chknMatches.length} nhân sự Đội CHKN Đà Nẵng: ${esc(it.chknMatches.slice(0, 6).map(m => m.name).join(', '))}${it.chknMatches.length > 6 ? '…' : ''}</div>`
      : '';
    const archiveHtml = (canDriveOcr && folderHintMap[it.type])
      ? `<div class="small muted" style="margin-top:2px">📁 Tự lưu bản gốc vào Drive: <code>${esc(folderHintMap[it.type])}</code></div>`
      : '';

    const confCls = it.confidence >= 85 ? 'valid' : (it.confidence >= 70 ? 'soon' : '');
    return `
      <div style="border:1px solid var(--ln);border-radius:10px;padding:10px 12px;margin-bottom:8px;background:var(--sf-2)">
        <div class="row center between" style="gap:8px;flex-wrap:wrap">
          <label class="row center" style="gap:8px;cursor:pointer;flex:1;min-width:180px">
            <input type="checkbox" ${it.selected ? 'checked' : ''} onchange="toggleUniversalIntakeItemSelected('${esc(it.id)}', this.checked)" />
            <div>
              <div style="font-weight:700;word-break:break-word">${esc(it.name)}</div>
              <div class="small muted">${uiFmtSize(it.size)} · ${esc(it.reason)}</div>
            </div>
          </label>
          <div class="row center" style="gap:6px">
            <span class="pill ${confCls}" style="font-size:11px">${it.confidence}%</span>
            <button type="button" class="btn sm ghost" onclick="removeUniversalIntakeItem('${esc(it.id)}')" title="Bỏ tệp này">✕</button>
          </div>
        </div>
        <div style="margin-top:8px">
          <select aria-label="Loại tệp xử lý" onchange="updateUniversalIntakeItemType('${esc(it.id)}', this.value)" style="width:100%">
            ${optsHtml}
          </select>
          ${chknHtml}
          ${crossHtml}
          ${archiveHtml}
        </div>
      </div>
    `;
  }).join('');
}

function uiFeedFilesToInput(inputId, files) {
  const inp = document.getElementById(inputId);
  if (!inp || !files || !files.length) return false;
  if (typeof DataTransfer !== 'undefined') {
    const dt = new DataTransfer();
    for (const f of files) dt.items.add(f);
    inp.files = dt.files;
  }
  inp.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

function uiMakeVirtualTextFile(origName, text) {
  const safeName = String(origName || 'ocr.txt').replace(/\.[^.]+$/, '') + '_GoogleOCR.txt';
  if (typeof File === 'function') {
    return new File([String(text || '')], safeName, { type: 'text/plain;charset=utf-8' });
  }
  return {
    name: safeName,
    type: 'text/plain',
    size: String(text || '').length,
    text: async () => String(text || '')
  };
}

/**
 * Tự động lưu / chuyển file gốc vào đúng thư mục phân loại trên Google Drive (Bridge v2.2).
 * Nếu người dùng chưa cập nhật Apps Script lên v2.2 -> bỏ qua êm ái, không làm lỗi luồng chính.
 */
async function archiveIntakeItemToDrive(item) {
  if (!item || !uiCanUseGoogleDriveOcr()) return { ok: false, skipped: true };
  const supported = ['training_decision', 'leave_slip', 'schedule', 'personal_info', 'equipment'];
  if (!supported.includes(item.type)) return { ok: false, skipped: true };
  try {
    const payload = { category: item.type };
    if (item.driveFileId) {
      payload.fileId = item.driveFileId;
    } else {
      const b64 = await uiFileToBase64(item.file);
      if (!b64) return { ok: false, skipped: true };
      payload.fileName = item.name;
      payload.mimeType = (item.file && item.file.type) || 'application/octet-stream';
      payload.base64 = b64;
    }
    const res = await callDriveBridge('archiveClassifiedFile', payload);
    return (res && res.ok) ? res : { ok: false };
  } catch (_) {
    return { ok: false, fallback: true };
  }
}

/**
 * Điều phối xử lý từng nhóm file bằng chính các hàm gốc đã kiểm chứng của App.
 */
async function executeUniversalIntakeQueue() {
  const chosen = universalIntakeQueue.filter(x => x.selected);
  if (!chosen.length || universalIntakeBusy) return;

  universalIntakeBusy = true;
  renderUniversalIntakeQueue('⏳ Đang chuyển tệp tới đúng phân hệ xử lý...');

  const byType = new Map();
  for (const item of chosen) {
    if (!byType.has(item.type)) byType.set(item.type, []);
    byType.get(item.type).push(item);
  }

  const summaryLogs = [];
  let targetTab = '';

  try {
    // 1. Tệp sao lưu / Biểu mẫu hệ thống
    if (byType.has('backup_or_template')) {
      for (const it of byType.get('backup_or_template')) {
        if (it.subKind === 'recovery_kit' && typeof importFullRecoveryKitFile === 'function') {
          await importFullRecoveryKitFile(it.file);
          summaryLogs.push(`📦 Khôi phục gói .chknbackup (${it.name})`);
          targetTab = 'sync';
        } else if (it.subKind === 'annual_json' && typeof importAnnualLedgerJson === 'function') {
          await importAnnualLedgerJson(it.file);
          summaryLogs.push(`📊 Khôi phục Sổ Năm (${it.name})`);
          targetTab = 'annual';
        } else if (it.subKind === 'unit_template') {
          uiFeedFilesToInput('inpTemplateFile', [it.file]);
          summaryLogs.push(`📋 Nạp Biểu mẫu chấm công đơn vị (${it.name})`);
          targetTab = 'exp';
        } else if (typeof importUniversalJsonFile === 'function') {
          await importUniversalJsonFile(it.file);
          summaryLogs.push(`📦 Khôi phục bản sao lưu JSON (${it.name})`);
          targetTab = 'sync';
        }
      }
    }

    // 2. Danh sách Tổ trực (Tab 1)
    if (byType.has('team_roster')) {
      const files = byType.get('team_roster').map(x => x.file);
      if (typeof switchTab === 'function') switchTab('hr');
      uiFeedFilesToInput('inpRosterFile', [files[0]]);
      summaryLogs.push(`👥 Nạp Danh sách Tổ trực (Tab 1: ${files[0].name})`);
      targetTab = 'hr';
    }

    // 3. Ảnh thẻ 3×4 (Tab 5)
    if (byType.has('avatars')) {
      const files = byType.get('avatars').map(x => x.file);
      if (typeof switchTab === 'function') switchTab('search');
      if (typeof handleBulkAvatarFilesSelected === 'function') {
        await handleBulkAvatarFilesSelected(files);
      } else {
        uiFeedFilesToInput('bulkAvatarInput', files);
      }
      summaryLogs.push(`🖼️ Nạp ${files.length} ảnh thẻ 3×4 (Tab 5)`);
      targetTab = 'search';
    }

    // 4. Thông tin / Hồ sơ cá nhân A–Z (Tab 5 Info Hub — truyền thẳng tables + text + giữ file ảnh gốc để soi)
    if (byType.has('personal_info')) {
      const items = byType.get('personal_info');
      const files = items.map(it => it.file);
      const preParsedList = items.map(it => (it.preOcrText || (it.preOcrTables && it.preOcrTables.length))
        ? { text: it.preOcrText || '', tables: it.preOcrTables || [] }
        : null);
      if (typeof switchTab === 'function') switchTab('search');
      if (typeof handleInfoHubFilesSelected === 'function') {
        await handleInfoHubFilesSelected(files, preParsedList);
      }
      summaryLogs.push(`👤 Gom ${files.length} tệp Thông tin cá nhân vào Info Hub (Tab 5)`);
      targetTab = 'search';
    }

    // 5. Thiết bị / Phương tiện PCCC (Tab 10 — truyền nguyên file + preOcrTables + preOcrText không mất cột bảng)
    if (byType.has('equipment')) {
      const items = byType.get('equipment');
      const files = items.map(it => it.file);
      const preParsedList = items.map(it => (it.preOcrText || it.page1OcrText || (it.preOcrTables && it.preOcrTables.length))
        ? { text: it.preOcrText || it.page1OcrText || '', tables: it.preOcrTables || [] }
        : null);
      if (typeof switchTab === 'function') switchTab('equip');
      if (typeof handleEquipFilesSelected === 'function') {
        await handleEquipFilesSelected(files, preParsedList);
      }
      summaryLogs.push(`🚒 Quét & nạp ${files.length} tệp Phương tiện / Thiết bị PCCC (Tab 10)`);
      targetTab = 'equip';
    }

    // 6. Quyết định / Kết quả đào tạo (Ưu tiên dùng lại preOcrText / Google Drive OCR -> Fallback Tesseract Tab 6)
    if (byType.has('training_decision')) {
      const items = byType.get('training_decision');
      const smartFiles = items.filter(x => x.subKind === 'smart_import').map(x => x.file);
      const pdfItems = items.filter(x => x.subKind === 'ocr_pdf');
      const imgItems = items.filter(x => x.subKind === 'ocr_image');

      if (smartFiles.length && typeof smartImportFiles === 'function') {
        if (typeof switchTab === 'function') switchTab('search');
        await smartImportFiles(smartFiles);
        summaryLogs.push(`🎓 Nạp ${smartFiles.length} file danh sách đào tạo (Tab 5)`);
        targetTab = 'search';
      }

      const ocrItems = [...pdfItems, ...imgItems];
      const driveOcrPages = [];
      const fallbackPdfs = [];
      const fallbackImgs = [];

      const getPdfPageCount = async f => {
        try {
          if (!f || !/\.pdf$/i.test(String(f.name || ''))) return 1;
          const pdfLib = typeof ensureLib === 'function' ? await ensureLib('pdfjsLib') : window.pdfjsLib;
          if (!pdfLib || typeof pdfLib.getDocument !== 'function') return 1;
          const doc = await pdfLib.getDocument({ data: await f.arrayBuffer() }).promise;
          return Math.max(1, Number(doc && doc.numPages) || 1);
        } catch (_) {
          return 1;
        }
      };

      const splitGoogleOcrIntoPages = (rawText, totalPages) => {
        const txt = String(rawText || '').trim();
        if (!txt) return [];
        const nPages = Math.max(1, Number(totalPages) || 1);

        // Lớp 1A: Ranh giới trang chính xác tuyệt đối từ CHKN_Drive_Bridge.gs v2.3 (===CHKN_PAGE_N===)
        if (/===CHKN_PAGE_\d+===/.test(txt)) {
          const chunks = [];
          const rx = /===CHKN_PAGE_(\d+)===\s*([\s\S]*?)(?====CHKN_PAGE_\d+===|$)/g;
          let m;
          while ((m = rx.exec(txt)) !== null) {
            const pNo = Number(m[1]) || (chunks.length + 1);
            const body = String(m[2] || '').replace(/\f/g, '').trim();
            if (body) chunks.push({ page: pNo, text: body, angle: 0, score: 98, source: 'google-drive-ocr' });
          }
          if (chunks.length >= 2) return chunks;
        }

        // Lớp 1B: Ký tự ngắt trang form-feed (\f)
        if (txt.includes('\f')) {
          const ffParts = txt.split('\f').map(s => s.trim()).filter(Boolean);
          if (ffParts.length >= 2) {
            return ffParts.map((t, i) => ({ page: i + 1, text: t, angle: 0, score: 98, source: 'google-drive-ocr' }));
          }
        }

        if (nPages <= 1) {
          return [{ page: 1, text: txt, angle: 0, score: 98, source: 'google-drive-ocr' }];
        }

        // Lớp 2 (dự phòng khi chưa cập nhật Bridge v2.4): Chia theo tỷ lệ ký tự đều cho đúng số trang PDF gốc
        const lines = txt.split(/\r?\n/);
        const totalChars = txt.length;
        const perPageChars = Math.max(1, Math.ceil(totalChars / nPages));
        const balanced = [];
        let curBuf = [];
        let curLen = 0;
        let pageNo = 1;
        for (const ln of lines) {
          curBuf.push(ln);
          curLen += ln.length + 1;
          if (curLen >= perPageChars && pageNo < nPages) {
            balanced.push({ page: pageNo, text: curBuf.join('\n').trim(), angle: 0, score: 98, source: 'google-drive-ocr' });
            curBuf = [];
            curLen = 0;
            pageNo++;
          }
        }
        if (curBuf.length) {
          balanced.push({ page: pageNo, text: curBuf.join('\n').trim(), angle: 0, score: 98, source: 'google-drive-ocr' });
        }
        return balanced.length ? balanced : [{ page: 1, text: txt, angle: 0, score: 98, source: 'google-drive-ocr' }];
      };

      // Phương án 1 (Tốc độ cao x3–4): Pipeline vừa chụp (1280px · JPEG 0.72) vừa gửi song song 5 trang/lượt lên Google OCR,
      // tái sử dụng luôn Trang 1 đã đọc ở bước xem trước -> gắn chết 1-1 window.__chknOcrPageSnapshots[page] (0% lệch trang!)
      const captureAndOcrPdfPagesOneByOne = async (pdfFile, queueItem) => {
        if (!pdfFile || !/\.pdf$/i.test(String(pdfFile.name || '')) || typeof document === 'undefined' || typeof document.createElement !== 'function') {
          return null;
        }
        const pdfLib = typeof ensureLib === 'function' ? await ensureLib('pdfjsLib') : window.pdfjsLib;
        if (!pdfLib || typeof pdfLib.getDocument !== 'function') return null;

        const doc = await pdfLib.getDocument({ data: await pdfFile.arrayBuffer() }).promise;
        const total = Math.max(1, Number(doc && doc.numPages) || 1);
        const snapshots = {};
        const results = new Array(total);
        let done = 0;
        let unsupportedBridge = false;
        const CONCURRENCY = 5;
        const inFlight = new Set();

        const scheduleOcr = (pageNo, dataUrl) => {
          const b64 = dataUrl.split(',')[1] || '';
          const p = (async () => {
            if (unsupportedBridge) return;
            try {
              const r = await callDriveBridge('ocrImageTemp', {
                fileName: `${pdfFile.name}_p${pageNo}.jpg`,
                mimeType: 'image/jpeg',
                base64: b64
              });
              if (r && r.ok === false && /Lệnh không hợp lệ/i.test(String(r.error || ''))) {
                unsupportedBridge = true;
                return;
              }
              results[pageNo - 1] = {
                page: pageNo,
                text: (r && r.text) ? String(r.text) : '',
                angle: 0,
                score: 98,
                source: 'google-drive-ocr-page'
              };
            } catch (_) {
              results[pageNo - 1] = { page: pageNo, text: '', angle: 0, score: 0, source: 'google-drive-ocr-page' };
            } finally {
              done++;
              renderUniversalIntakeQueue(`⚡ Vừa chụp vừa đọc Google OCR: xong ${done}/${total} trang (gắn chuẩn 1-1)...`);
            }
          })();
          inFlight.add(p);
          p.finally(() => inFlight.delete(p));
          return p;
        };

        for (let p = 1; p <= total; p++) {
          if (unsupportedBridge) break;
          // Tái sử dụng ngay Trang 1 nếu đã Pre-OCR ở bước xem trước!
          if (p === 1 && queueItem && queueItem.page1Snap && queueItem.page1OcrText) {
            snapshots[1] = queueItem.page1Snap;
            results[0] = { page: 1, text: queueItem.page1OcrText, angle: 0, score: 98, source: 'google-drive-ocr-page' };
            done++;
            renderUniversalIntakeQueue(`⚡ Đã tái sử dụng Trang 1/${total}, đang chụp & đọc song song các trang tiếp theo...`);
            continue;
          }
          // Giữ tối đa 5 luồng mạng song song
          while (inFlight.size >= CONCURRENCY) {
            await Promise.race(inFlight);
          }
          if (unsupportedBridge) break;
          const dataUrl = await uiRenderPdfPageToJpeg(doc, p, 1280, 0.72);
          snapshots[p] = dataUrl;
          scheduleOcr(p, dataUrl);
        }

        if (inFlight.size) await Promise.all(inFlight);

        if (typeof window !== 'undefined') {
          window.__chknOcrPageSnapshots = snapshots;
          window.__chknOcrTotalPages = total;
        }
        if (unsupportedBridge) return { unsupportedBridge: true, snapshots, total };
        return { ok: true, pages: results.filter(Boolean), snapshots, total };
      };

      // Reset kho ảnh chụp phiên trước trước khi chạy phiên mới
      if (typeof window !== 'undefined') {
        window.__chknOcrPageSnapshots = {};
        window.__chknOcrTotalPages = 0;
      }

      for (const it of ocrItems) {
        const wantDriveOcr = it.crossLink !== false && uiCanUseGoogleDriveOcr();
        if (wantDriveOcr && it.subKind === 'ocr_pdf') {
          try {
            const perPage = await captureAndOcrPdfPagesOneByOne(it.file, it);
            if (perPage && perPage.ok && perPage.pages && perPage.pages.length) {
              perPage.pages.forEach(p => driveOcrPages.push(p));
              summaryLogs.push(`📸+☁️ Đã chụp & OCR chuẩn 1-1 đủ ${perPage.total} trang "${it.name}" -> Tab 6`);
              continue;
            }
          } catch (_) {
            // Rơi về phương án gửi file nguyên bản nếu môi trường không có canvas
          }
        }
        if (it.preOcrText) {
          const nPages = await getPdfPageCount(it.file);
          const splitPages = splitGoogleOcrIntoPages(it.preOcrText, nPages);
          splitPages.forEach(p => driveOcrPages.push(p));
          summaryLogs.push(`☁️ Đã dùng kết quả Google OCR sạch "${it.name}" (${splitPages.length} trang) -> Tab 6`);
          continue;
        }
        if (wantDriveOcr) {
          renderUniversalIntakeQueue(`☁️ Đang gửi "${it.name}" lên Google Drive OCR siêu chuẩn...`);
          try {
            const gRes = await runGoogleDriveOcrForFile(it.file);
            if (gRes.ok && gRes.text) {
              it.preOcrText = gRes.text;
              if (gRes.fileId) it.driveFileId = gRes.fileId;
              if (it.subKind === 'ocr_image' && typeof window !== 'undefined') {
                const pIdx = driveOcrPages.length + 1;
                const b64 = await uiFileToBase64(it.file);
                if (b64) {
                  window.__chknOcrPageSnapshots[pIdx] = `data:${it.file.type || 'image/jpeg'};base64,${b64}`;
                  window.__chknOcrTotalPages = pIdx;
                }
              }
              const nPages = await getPdfPageCount(it.file);
              const splitPages = splitGoogleOcrIntoPages(gRes.text, nPages);
              splitPages.forEach(p => driveOcrPages.push(p));
              summaryLogs.push(`☁️ Google Drive OCR đã đọc sạch "${it.name}" (${splitPages.length} trang) -> Tab 6`);
              continue;
            }
          } catch (_) {
            // Rơi về OCR cục bộ an toàn
          }
        }
        if (it.subKind === 'ocr_pdf') fallbackPdfs.push(it.file);
        else fallbackImgs.push(it.file);
      }

      if (driveOcrPages.length) {
        if (typeof window !== 'undefined' && ocrItems[0] && ocrItems[0].file) {
          window.__lastUniversalOcrFile = ocrItems[0].file;
        }
        if (typeof switchTab === 'function') switchTab('ocr');
        if (typeof updateOcrProgress === 'function') {
          updateOcrProgress(100, `☁️ Google Drive OCR hoàn tất đọc ${driveOcrPages.length} trang Quyết định siêu chuẩn!`);
        }
        if (typeof analyzeScannedPages === 'function') {
          analyzeScannedPages(driveOcrPages);
        }
        targetTab = 'ocr';
      }
      if (fallbackPdfs.length) {
        if (typeof switchTab === 'function') switchTab('ocr');
        uiFeedFilesToInput('scanPdfInput', [fallbackPdfs[0]]);
        summaryLogs.push(`🎓 Chuyển PDF Quyết định sang Quét OCR cục bộ (Tab 6: ${fallbackPdfs[0].name})`);
        targetTab = 'ocr';
      }
      if (fallbackImgs.length) {
        if (typeof switchTab === 'function') switchTab('ocr');
        uiFeedFilesToInput('scanImagesInput', fallbackImgs);
        summaryLogs.push(`🎓 Chuyển ${fallbackImgs.length} ảnh Quyết định sang Quét OCR cục bộ (Tab 6)`);
        targetTab = 'ocr';
      }
    }

    // 7. Đơn / Giấy nghỉ phép (Tab 11 -> tự nhận Tổ + cảnh báo thiếu quân số + liên kết chia lịch Tab 2)
    if (byType.has('leave_slip')) {
      const items = byType.get('leave_slip');
      const files = items.map(it => it.file);
      const preParsedList = items.map(it => (it.preOcrText || it.page1OcrText)
        ? { text: it.preOcrText || it.page1OcrText || '' }
        : null);
      if (typeof switchTab === 'function') switchTab('annual');
      if (typeof importLeaveSlipToAnnualAndSchedule === 'function') {
        await importLeaveSlipToAnnualAndSchedule(files, preParsedList);
      }
      summaryLogs.push(`📄 Đọc ${files.length} Giấy nghỉ phép -> nhận diện Tổ & kiểm tra ca trực (Tab 11)`);
      targetTab = 'annual';
    }

    // 8. Lịch trực / Phân công ca (Tab 2–3 chấm công + đối soát liên tục vào Sổ Năm Tab 11)
    if (byType.has('schedule')) {
      const items = byType.get('schedule');
      const files = items.map(x => x.file);
      const wantAnnual = items.some(x => x.crossLink);
      if (wantAnnual && typeof importExternalScheduleToAnnualLedger === 'function') {
        for (const f of files) {
          await importExternalScheduleToAnnualLedger(f);
        }
        summaryLogs.push(`📊 Đã tự đối soát Phép/Ốm/Tăng cường từ ${files.length} lịch trực vào Sổ Năm (Tab 11)`);
      }
      if (typeof switchTab === 'function') switchTab('att');
      if (typeof openImportScheduleModal === 'function') {
        openImportScheduleModal({ fromAttendance: true });
        setTimeout(() => {
          uiFeedFilesToInput('mdlExtSchedFiles', files);
        }, 50);
      }
      summaryLogs.push(`📅 Mở đối chiếu ${files.length} lịch trực -> Tự chấm công (Tab 3)`);
      targetTab = 'att';
    }

    // 9. Tự động lưu bản gốc vào đúng thư mục phân loại trên Google Drive (Bridge v2.2 — êm ái nếu chưa nâng Bridge)
    let archivedCount = 0;
    for (const it of chosen) {
      const arc = await archiveIntakeItemToDrive(it);
      if (arc && arc.ok) archivedCount++;
    }
    if (archivedCount > 0) {
      summaryLogs.push(`📁 Đã phân loại & lưu ${archivedCount} bản gốc vào thư mục Google Drive`);
    }

    universalIntakeQueue = universalIntakeQueue.filter(x => !x.selected);
    closeUniversalIntakeModal();
    if (targetTab && typeof switchTab === 'function') switchTab(targetTab);
    renderDashActionStrip();
    if (typeof showToast === 'function' && summaryLogs.length) {
      showToast(`✨ Cổng nạp thông minh đã xử lý:\n${summaryLogs.join(' · ')}`, 'ok');
    }
    return { ok: true, summaryLogs, archivedCount };
  } catch (err) {
    if (typeof showToast === 'function') {
      showToast('⚠️ Lỗi khi điều phối tệp: ' + (err.message || err), 'err');
    }
    return { ok: false, error: err.message || String(err) };
  } finally {
    universalIntakeBusy = false;
    renderUniversalIntakeQueue();
  }
}

/**
 * Thanh "3 Việc Cần Làm Ngay" trên Tab 0 (Bảng điều hành) — chỉ hiển thị & nhảy nhanh, không sửa logic lõi.
 */
function renderDashActionStrip() {
  const host = document.getElementById('dashActionCenterStrip');
  if (!host) return;

  let expiringCount = 0;
  try {
    if (typeof records !== 'undefined' && Array.isArray(records) && typeof evaluateTrainingItem === 'function') {
      for (const r of records) {
        const list = (r && Array.isArray(r.trainings)) ? r.trainings : [];
        for (const item of list) {
          const ev = evaluateTrainingItem(item);
          if (ev && (ev.status === 'expired' || ev.status === 'soon')) expiringCount++;
        }
      }
    }
  } catch (_) {}

  const inboxCount = (typeof pendingInboxItems !== 'undefined' && Array.isArray(pendingInboxItems)) ? pendingInboxItems.length : 0;
  const schedChanged = typeof hasActiveScheduleChangedSinceAnnualCapture === 'function' && hasActiveScheduleChangedSinceAnnualCapture();
  const annualDirty = typeof annualDriveDirty !== 'undefined' && !!annualDriveDirty;
  const eqAlerts = (typeof getEquipAlertSummary === 'function')
    ? getEquipAlertSummary()
    : { total: 0, expired: 0, soon: 0 };

  host.innerHTML = `
    <div class="dash-action-strip-in">
      <div class="dash-action-chips">
        <span class="dash-action-lbl small">⚡ Cần lưu ý:</span>
        <button type="button" class="btn sm ${expiringCount ? 'danger' : 'ghost'}" onclick="switchTab('radar')" title="Xem danh sách chứng chỉ sắp hoặc đã hết hạn">
          ${expiringCount ? `🔴 ${expiringCount} CC sắp/hết hạn` : '🟢 Chứng chỉ ổn định'}
        </button>
        <button type="button" class="btn sm ${eqAlerts.expired ? 'danger' : (eqAlerts.soon ? 'warn' : 'ghost')}" onclick="switchTab('equip');if(typeof setEquipAlertFilter==='function')setEquipAlertFilter(${eqAlerts.total ? "'warn'" : "'all'"});" title="Xem hạn đăng kiểm, kiểm định và bảo hiểm phương tiện/thiết bị">
          ${eqAlerts.total ? `🚒 ${eqAlerts.total} PT/TB sắp/quá hạn` : '🚒 PT &amp; TB ổn định'}
        </button>
        <button type="button" class="btn sm ${inboxCount ? 'primary' : 'ghost'}" onclick="openInboxModal()" title="Mở Hộp thư Quyết định trên Google Drive">
          📥 Hộp thư Drive${inboxCount ? ` (${inboxCount})` : ''}
        </button>
        <button type="button" class="btn sm ${(schedChanged || annualDirty) ? 'teal' : 'ghost'}" onclick="switchTab('annual')" title="Mở Sổ Phép & Tăng cường xuyên suốt">
          ${schedChanged ? '⚡ Đối soát Sổ Năm' : (annualDirty ? '🟡 Sổ Năm chưa lưu' : '☁️ Sổ Năm đã khớp')}
        </button>
      </div>
      <button type="button" class="btn sm primary dash-action-upload-pc" onclick="openUniversalIntakeModal()" title="Nạp 1 hoặc nhiều file bất kỳ">
        📥 Nạp mọi file (1 nút)
      </button>
    </div>
  `;
}

function wireUniversalIntakeDropzone() {
  const dz = document.getElementById('universalIntakeDropzone');
  if (!dz || dz.dataset.wired) return;
  dz.dataset.wired = '1';
  ['dragenter', 'dragover'].forEach(ev => {
    dz.addEventListener(ev, e => {
      e.preventDefault();
      dz.style.borderColor = 'var(--teal)';
    });
  });
  ['dragleave', 'drop'].forEach(ev => {
    dz.addEventListener(ev, e => {
      e.preventDefault();
      dz.style.borderColor = '';
    });
  });
  dz.addEventListener('drop', e => {
    const fl = e.dataTransfer && e.dataTransfer.files;
    if (fl && fl.length) handleUniversalIntakeFiles(fl);
  });
}

if (typeof window !== 'undefined') {
  window.addEventListener('DOMContentLoaded', () => {
    wireUniversalIntakeDropzone();
    setTimeout(renderDashActionStrip, 350);
  });
}
