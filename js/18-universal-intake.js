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

const INTAKE_FINGERPRINTS_KEY = 'chkn.intake_fingerprints.v1';
const INTAKE_AUTOCOMMIT_KEY = 'chkn.intake_autocommit.v1';
const AUTO_INTAKE_LOG_KEY = 'chkn.auto_intake_log.v1';

function uiQuickHash(str) {
  const s = String(str || '');
  let h1 = 0x811c9dc5;
  let h2 = 5381;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 = ((h2 << 5) + h2) ^ c;
  }
  return ((h1 >>> 0).toString(16).padStart(8, '0')) + ((h2 >>> 0).toString(16).padStart(8, '0'));
}

function uiIsRandomFileName(fileName) {
  const base = String(fileName || '').replace(/\.[^.]+$/, '').trim();
  if (!base) return true;
  return /^(?:img|dsc|pxl|mvimg|chupnhanh|photo|image|screenshot|scan|cam|whatsapp|viber|received|z\d{6,}|[0-9a-f]{8,})[\s_\-\d()]*$/i.test(base);
}

function computeIntakeContentFingerprint({ fileName, ext, size, text, tables }) {
  const flatTables = Array.isArray(tables) && tables.length
    ? tables.map(t => (Array.isArray(t) ? t.map(r => (Array.isArray(r) ? r.join('|') : '')).join('\n') : '')).join('\n')
    : '';
  const normBody = uiNorm(`${text || ''} ${flatTables}`).replace(/\s+/g, ' ').trim();
  if (normBody.length >= 25) {
    return 'txt_' + uiQuickHash(normBody.slice(0, 16000));
  }
  const cleanFn = uiNorm(String(fileName || '').replace(/\.[^.]+$/, ''));
  if (!cleanFn || Number(size || 0) <= 0) return '';
  return `bin_${String(ext || '').toLowerCase()}_${Number(size || 0)}_${uiQuickHash(cleanFn)}`;
}

function loadIntakeFingerprints() {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(INTAKE_FINGERPRINTS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (_) {
    return [];
  }
}

function saveIntakeFingerprints(list) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(INTAKE_FINGERPRINTS_KEY, JSON.stringify((list || []).slice(0, 200)));
  } catch (_) {}
}

function findDuplicateIntakeFingerprint(fp) {
  if (!fp) return null;
  const list = loadIntakeFingerprints();
  return list.find(x => x && x.fp === fp) || null;
}

function recordIntakeFingerprint(entry) {
  if (!entry || !entry.fp) return;
  const list = loadIntakeFingerprints().filter(x => x && x.fp !== entry.fp);
  list.unshift({
    fp: entry.fp,
    fileName: String(entry.fileName || ''),
    type: String(entry.type || ''),
    logId: String(entry.logId || ''),
    committedAt: entry.committedAt || new Date().toISOString()
  });
  saveIntakeFingerprints(list);
}

function removeIntakeFingerprint(fp) {
  if (!fp) return;
  const list = loadIntakeFingerprints().filter(x => x && x.fp !== fp);
  saveIntakeFingerprints(list);
}

/**
 * Bộ phân loại thuần logic (pure) cho 8 nhóm tệp của Đội CHKN.
 * Hỗ trợ phân loại chính xác bằng nội dung OCR thật ngay cả khi tên file ngẫu nhiên (IMG_xxx.jpg, z12345.jpg, scan.pdf).
 * Trả về: { type, subKind, confidence, reason, crossLink }
 */
function classifyIntakeDocument(info) {
  const fileName = String(info.fileName || '');
  const ext = String(info.ext || '').toLowerCase().replace(/^\./, '');
  const randomName = uiIsRandomFileName(fileName);
  const fnNorm = randomName ? '' : uiNorm(fileName);
  const rawFnNorm = uiNorm(fileName);
  const textNorm = uiNorm(info.textSample || '');
  const headerNorm = uiNorm((info.headerCells || []).join(' '));
  const combined = `${fnNorm} ${headerNorm} ${textNorm}`.trim();
  const staffList = Array.isArray(info.staffList) ? info.staffList : [];
  const subjectTokens = Array.isArray(info.subjectTokens) ? info.subjectTokens : [];
  const isImgExt = ['jpg', 'jpeg', 'png', 'webp', 'bmp'].includes(ext);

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

  // 3. Tệp Ảnh (.jpg/.jpeg/.png/.webp/.bmp)
  // Nếu đã đọc được văn bản OCR từ ảnh -> đi thẳng xuống bộ chấm điểm nội dung mục 4 thay vì đoán mò theo tên ảnh!
  if (isImgExt) {
    const hasOcrContent = textNorm.length >= 16 || headerNorm.length >= 12;
    const matchedStaff = !randomName && staffList.find(p => {
      if (p.code && p.code.length >= 4 && rawFnNorm.includes(p.code)) return true;
      if (p.norm.length >= 6 && rawFnNorm.includes(p.norm)) return true;
      return false;
    });
    const looksLikeDocImg = /\b(quyet dinh|qd|phep|nghi phep|don xin|chung chi|gcn|bang cap|lich truc|dang kiem|kiem dinh|bao hiem|thiet bi)\b/.test(rawFnNorm);
    if (matchedStaff && !looksLikeDocImg && textNorm.length < 30) {
      return {
        type: 'avatars',
        subKind: 'avatar',
        confidence: 95,
        reason: `Tên ảnh khớp nhân sự Đội CHKN (${matchedStaff.name})`,
        crossLink: false
      };
    }
    if (!hasOcrContent) {
      if (/\b(nghi phep|giay phep|don xin nghi|phep nam)\b/.test(rawFnNorm)) {
        return {
          type: 'leave_slip',
          subKind: 'slip_image',
          confidence: 91,
          reason: 'Ảnh chụp Đơn / Giấy nghỉ phép -> nhận diện Tổ & chia lịch',
          crossLink: true
        };
      }
      if (/\b(thiet bi|phuong tien|xe chua chay|dang kiem|kiem dinh|bao hiem)\b/.test(rawFnNorm)) {
        return {
          type: 'equipment',
          subKind: ext,
          confidence: 89,
          reason: 'Ảnh chụp Phương tiện / Đăng kiểm / Thiết bị PCCC (Tab 10)',
          crossLink: false
        };
      }
      if (/\b(lich truc|phan cong truc|bang truc)\b/.test(rawFnNorm)) {
        return {
          type: 'schedule',
          subKind: 'external_schedule',
          confidence: 88,
          reason: 'Ảnh Lịch trực / Phân công ca',
          crossLink: true
        };
      }
      return {
        type: 'training_decision',
        subKind: 'ocr_image',
        confidence: looksLikeDocImg ? 92 : 76,
        reason: looksLikeDocImg
          ? 'Ảnh chụp Quyết định / Chứng chỉ đào tạo -> Quét OCR (Tab 6)'
          : 'Ảnh tài liệu chưa có chữ Pre-OCR -> mặc định Quét OCR (có thể đổi loại)',
        crossLink: true
      };
    }
  }

  // 4. Tính điểm nội dung & cấu trúc bảng (.xlsx, .xls, .csv, .docx, .pdf, .txt, và cả ảnh đã có Pre-OCR)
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
      addScore('unit_template', 88, 'Cấu trúc Biểu mẫu bảng chấm công 31 ngày của đơn vị');
    }
  }

  // --- Lịch trực / Phân công ca ---
  if (/\b(lich truc|phan cong truc|bang truc|truc ca)\b/.test(fnNorm)) addScore('schedule', 45, 'Tên file là Lịch trực');
  if (/\b(ca ngay|ca dem|ra ca)\b/.test(combined)) addScore('schedule', 48, 'Có cột Ca Ngày / Ca Đêm / Ra ca');
  if (/\b(lich truc|phan cong ca truc|truc chi huy|truc 4 to)\b/.test(textNorm)) addScore('schedule', 28, 'Nội dung phân công ca trực');
  if (/\b(0?[1-9]|[12]\d|3[01])\/(0?[1-9]|1[0-2])\b/.test(String(info.textSample || ''))) {
    const dateHits = (String(info.textSample || '').match(/\b(0?[1-9]|[12]\d|3[01])\/(0?[1-9]|1[0-2])\b/g) || []).length;
    if (dateHits >= 5) addScore('schedule', 26, `Thấy ${dateHits} mốc ngày trực`);
  }

  // --- Đơn / Giấy nghỉ phép ---
  if (/\b(nghi phep|giay phep|don xin nghi|phep nam)\b/.test(fnNorm)) addScore('leave_slip', 50, 'Tên file là Đơn / Giấy nghỉ phép');
  if (/\b(don xin nghi phep|giay nghi phep|xin nghi phep|nghi phep nam|de nghi duoc nghi|m02b|kinh gui.*nghi phep)\b/.test(textNorm)) {
    addScore('leave_slip', 60, 'Nội dung Đơn / Giấy nghỉ phép');
  }
  if (/\b(tu ngay|den ngay|so ngay nghi|thoi gian nghi|ban giao cong viec)\b/.test(textNorm) && /\b(phep|nghi om|nghi bu|nghi viec rieng|cong tac|nghi)\b/.test(textNorm)) {
    addScore('leave_slip', 35, 'Có khoảng ngày nghỉ phép');
  }

  // --- Quyết định / Kết quả đào tạo & Chứng chỉ ---
  if (/\b(quyet dinh|qd|dao tao|huan luyen|chung chi|gcn|ket qua)\b/.test(fnNorm)) {
    addScore('training_decision', 40, 'Tên file Quyết định / Đào tạo / Chứng chỉ');
  }
  if (/\b(quyet dinh|cong nhan ket qua|cap giay chung nhan|khoa huan luyen|hoan thanh khoa|chuong trinh huan luyen|bang diem|danh sach hoc vien)\b/.test(textNorm)) {
    addScore('training_decision', 50, 'Nội dung Quyết định / Kết quả huấn luyện');
  }
  if (/\b(ngay cap|het han|hieu luc|so chung chi|so gcn|mon hoc|huan luyen dinh ky|dao tao lai)\b/.test(combined)) {
    addScore('training_decision', 36, 'Có cột Ngày cấp / Hết hạn / Chứng chỉ');
  }
  const subjHits = subjectTokens.filter(tk => textNorm.includes(tk)).length;
  if (subjHits >= 2) addScore('training_decision', 26, `Khớp ${subjHits} môn đào tạo CHKN`);
  else if (subjHits === 1 && scores.training_decision >= 35) addScore('training_decision', 16, 'Khớp chuyên đề đào tạo CHKN');

  // --- Thông tin / Hồ sơ cá nhân (A–Z) ---
  if (/\b(trich ngang|ly lich|ho so|thong tin ca nhan|nhan su|danh ba)\b/.test(fnNorm)) {
    addScore('personal_info', 40, 'Tên file Hồ sơ / Trích ngang nhân sự');
  }
  const hrFieldWords = ['cccd', 'cmnd', 'ngay sinh', 'dien thoai', 'sdt', 'email', 'trinh do', 'dia chi', 'que quan', 'ngay vao', 'dan toc', 'ton giao', 'so the', 'bang lai'];
  const hrHits = hrFieldWords.filter(w => combined.includes(w)).length;
  if (hrHits >= 2) addScore('personal_info', 30 + hrHits * 10, `Có ${hrHits} trường thông tin cá nhân (CCCD, Ngày sinh, SĐT...)`);
  if (/\b(mnv|ma nhan vien|ma nv)\b/.test(headerNorm) && /\b(ho va ten|ho ten)\b/.test(headerNorm)) {
    addScore('personal_info', 28, 'Có cột MNV & Họ tên');
  }

  // --- Danh sách Tổ trực (Tab 1) ---
  if (['xlsx', 'xls', 'csv'].includes(ext)) {
    if (/\b(danh sach to|phan to|to truc|doi hinh)\b/.test(fnNorm)) addScore('team_roster', 45, 'Tên file Danh sách Tổ trực');
    if (/\b(to truc|chuc danh|vai tro)\b/.test(headerNorm) && /\b(ho va ten|ho ten)\b/.test(headerNorm) && hrHits < 2 && scores.training_decision < 30) {
      addScore('team_roster', 42, 'Bảng phân Tổ & Chức danh trực');
    }
  }

  // --- Thiết bị / Phương tiện PCCC (Tab 10) ---
  if (/\b(thiet bi|phuong tien|pccc|cnch|xe chua chay|dang kiem|kiem dinh|qd 238|nd 105|phu luc ttb|thong ke pt)\b/.test(fnNorm)) {
    addScore('equipment', 50, 'Tên file Phương tiện / Thiết bị / Kiểm định PCCC');
  }
  const eqWords = [
    'xe chua chay', 'rosenbauer', 'panther', 'titan', 'oshkosh', 'dang kiem', 'kiem dinh',
    'giay chung nhan kiem dinh', 'tem kiem dinh', 'bien kiem soat', 'so khung', 'so may',
    'bao hiem xe', 'bao hiem trach nhiem dan su', 'bien so', 'lang phun', 'voi chua chay',
    'may bom', 'binh bot', 'binh co2', 'scba', 'mat na phong doc', 'may cat',
    'may phat dien', 'thang chua chay', 'be nuoc', 'tru nuoc', 'phuong tien pccc'
  ];
  const eqHits = eqWords.filter(w => combined.includes(w)).length;
  if (eqHits >= 2) addScore('equipment', 36 + eqHits * 12, `Phát hiện ${eqHits} từ khóa phương tiện / thiết bị PCCC`);
  const hasRepairedPlate = (typeof repairOcrPlateNo === 'function' && repairOcrPlateNo(info.textSample || '').valid)
    || /\b\d{2}[a-z]{1,2}[-\s]?\d{3}(?:\.\d{2}|\d{1,2})?\b/.test(textNorm);
  if (hasRepairedPlate && /(dang kiem|xe|kiem dinh|chua chay|bao hiem|bien kiem soat|so khung|panther|titan)/.test(combined)) {
    addScore('equipment', 42, 'Có biển số xe & thông tin đăng kiểm/bảo hiểm/PCCC');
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
    if (ext === 'pdf' || isImgExt) {
      return {
        type: 'training_decision',
        subKind: ext === 'pdf' ? 'ocr_pdf' : 'ocr_image',
        confidence: 65,
        reason: `${ext.toUpperCase()} chung -> mặc định Quét OCR Quyết định (chọn lại nếu là Giấy phép / Hồ sơ)`,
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
    subKind = isImgExt ? 'slip_image' : 'leave_slip';
  }

  return {
    type: bestKey,
    subKind,
    confidence: Math.min(98, Math.max(65, 52 + Math.round(bestScore * 0.54))),
    reason: reasons[bestKey].slice(0, 2).join(' · ') || 'Nhận diện theo nội dung tệp',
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

  // Google Drive Pre-OCR (hoặc OCR 4 lớp cục bộ khi ngoại tuyến) cho PDF scan & Ảnh chụp tài liệu
  // Với PDF nhiều trang -> chỉ chụp & tiền xử lý nét ĐÚNG TRANG 1 (~1s) để phân loại thật và tái sử dụng khi xử lý!
  const needsScanOcr = (ext === 'pdf' && textSample.replace(/\s+/g, '').length < 30) || (isImage && !looksLikeAvatar);
  let preOcrSourceLabel = '☁️ Google OCR đọc sạch';
  if (needsScanOcr && uiCanUseGoogleDriveOcr()) {
    try {
      if (ext === 'pdf' && pdfDocForPreview && (pdfDocForPreview.numPages || 1) >= 2 && typeof document !== 'undefined' && typeof document.createElement === 'function') {
        renderUniversalIntakeQueue(`⚡ Đang chụp & làm nét Trang 1 của "${name}" để nhận diện loại...`);
        const p1Url = await uiRenderPdfPageToJpeg(pdfDocForPreview, 1, 1400, 0.78);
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
  } else if (needsScanOcr && isImage && typeof runHardenedOcrForFile === 'function' && typeof document !== 'undefined' && typeof Image !== 'undefined') {
    // Ngoại tuyến hoặc chưa nối Drive: vẫn chạy tiền xử lý ảnh 4 lớp + OCR cục bộ để phân loại đúng ảnh IMG_xxx.jpg
    try {
      renderUniversalIntakeQueue(`🔍 Đang làm nét & đọc chữ cục bộ "${name}" để phân loại...`);
      const localRes = await runHardenedOcrForFile(file);
      if (localRes && localRes.ok && localRes.text) {
        preOcrText = String(localRes.text || '');
        preOcrTables = Array.isArray(localRes.tables) ? localRes.tables : [];
        textSample = preOcrText.slice(0, 12000);
        usedPreOcr = true;
        preOcrSourceLabel = '🔍 OCR 4 lớp đọc sạch';
      }
    } catch (_) {}
  }

  // Phân loại từ văn bản & bảng thật (không phụ thuộc tên file ngẫu nhiên)
  const cls = classifyIntakeDocument({
    fileName: name,
    ext,
    textSample,
    headerCells,
    jsonObj,
    staffList,
    subjectTokens: uiGetSubjectTokens()
  });

  // Giữ subKind gốc cho ảnh chụp / PDF khi là Quyết định đào tạo
  let finalSubKind = cls.subKind;
  if (cls.type === 'training_decision' && isImage) finalSubKind = 'ocr_image';
  if (cls.type === 'training_decision' && ext === 'pdf') finalSubKind = 'ocr_pdf';

  const extractedBody = preOcrText || page1OcrText || textSample;
  const chknMatches = detectChknStaffMatchesInText(extractedBody, staffList);
  const fingerprint = computeIntakeContentFingerprint({
    fileName: name,
    ext,
    size: file.size || 0,
    text: extractedBody,
    tables: preOcrTables
  });
  const duplicateOf = findDuplicateIntakeFingerprint(fingerprint);

  // Chỉ cộng điểm thưởng Pre-OCR khi nội dung thực sự khớp rõ (>= 80%), không đẩy bừa file mơ hồ lên >= 90%
  const finalConfidence = usedPreOcr
    ? (cls.confidence >= 80 ? Math.min(99, cls.confidence + 4) : cls.confidence)
    : cls.confidence;

  let finalReason = usedPreOcr ? `${preOcrSourceLabel} · ${cls.reason}` : cls.reason;
  if (duplicateOf) {
    finalReason = `♻️ Trùng nội dung với "${duplicateOf.fileName}" đã nạp trước đó · ${finalReason}`;
  }

  return {
    id: 'ui_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
    file,
    name,
    size: file.size || 0,
    ext,
    type: cls.type,
    subKind: finalSubKind,
    confidence: finalConfidence,
    reason: finalReason,
    crossLink: cls.crossLink,
    preOcrText,
    preOcrTables,
    page1Snap,
    page1OcrText,
    driveFileId,
    usedPreOcr,
    chknMatches,
    fingerprint,
    isDuplicate: !!duplicateOf,
    duplicateOf,
    autoPlan: null,
    selected: !duplicateOf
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
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  await page.render({ canvasContext: ctx, viewport: vp }).promise;

  let targetCanvas = canvas;
  if (typeof enhanceCanvasForOcr === 'function') {
    try {
      targetCanvas = enhanceCanvasForOcr(canvas, { minWidth: 1200, maxWidth: Math.max(1400, maxTargetDim) });
    } catch (_) {
      targetCanvas = canvas;
    }
  }
  const dataUrl = targetCanvas.toDataURL('image/jpeg', quality);
  if (targetCanvas !== canvas) {
    targetCanvas.width = 0;
    targetCanvas.height = 0;
  }
  canvas.width = 0;
  canvas.height = 0;
  return dataUrl;
}

/* ==========================================================================
   TỰ ĐỘNG GHI THẲNG (AUTO-COMMIT >= 90%) + GỘP THÔNG MINH + NHẬT KÝ HOÀN TÁC 1 CHẠM
   - Tự điền trường trống, giữ dữ liệu mới hơn theo ngày văn bản, dừng báo khi xung đột.
   - Lưu delta phẫu thuật riêng từng file để Hoàn tác 1 chạm không ảnh hưởng file nạp sau.
   ========================================================================== */

function isIntakeAutoCommitEnabled() {
  try {
    if (typeof localStorage === 'undefined') return true;
    const v = localStorage.getItem(INTAKE_AUTOCOMMIT_KEY);
    return v === null ? true : v !== '0';
  } catch (_) {
    return true;
  }
}

function setIntakeAutoCommitEnabled(enabled) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(INTAKE_AUTOCOMMIT_KEY, enabled ? '1' : '0');
    }
  } catch (_) {}
  const chk = document.getElementById('chkIntakeAutoCommit');
  if (chk) chk.checked = !!enabled;
}

function toggleIntakeAutoCommitUi(checked) {
  setIntakeAutoCommitEnabled(!!checked);
  renderUniversalIntakeQueue();
}

function loadAutoIntakeLogs() {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(AUTO_INTAKE_LOG_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (_) {
    return [];
  }
}

function saveAutoIntakeLogs(list) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(AUTO_INTAKE_LOG_KEY, JSON.stringify((list || []).slice(0, 40)));
  } catch (_) {}
}

function recordAutoIntakeLog(entry) {
  const logObj = {
    id: entry.id || ('alog_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6)),
    timestamp: entry.timestamp || new Date().toISOString(),
    fileName: String(entry.fileName || 'file'),
    type: String(entry.type || ''),
    confidence: Number(entry.confidence) || 90,
    tabsUpdated: Array.isArray(entry.tabsUpdated) ? entry.tabsUpdated : [],
    summary: String(entry.summary || ''),
    warnings: Array.isArray(entry.warnings) ? entry.warnings : [],
    fingerprint: String(entry.fingerprint || ''),
    undone: false,
    undoneAt: '',
    delta: entry.delta || null
  };
  const list = loadAutoIntakeLogs();
  list.unshift(logObj);
  saveAutoIntakeLogs(list);
  if (logObj.fingerprint) {
    recordIntakeFingerprint({
      fp: logObj.fingerprint,
      fileName: logObj.fileName,
      type: logObj.type,
      logId: logObj.id,
      committedAt: logObj.timestamp
    });
  }
  renderAutoIntakeLogUi();
  if (typeof renderDashActionStrip === 'function') renderDashActionStrip();
  return logObj;
}

function uiParseAnyDateMs(val) {
  const s = String(val || '').trim();
  if (!s) return 0;
  const mIso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (mIso) {
    const t = Date.UTC(Number(mIso[1]), Number(mIso[2]) - 1, Number(mIso[3]));
    return Number.isNaN(t) ? 0 : t;
  }
  const mDmy = /(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/.exec(s);
  if (mDmy) {
    let y = Number(mDmy[3]);
    if (y < 100) y += (y >= 50 ? 1900 : 2000);
    const t = Date.UTC(y, Number(mDmy[2]) - 1, Number(mDmy[1]));
    return Number.isNaN(t) ? 0 : t;
  }
  const mMy = /^(\d{1,2})[\/.\-](\d{4})$/.exec(s);
  if (mMy) {
    const t = Date.UTC(Number(mMy[2]), Number(mMy[1]), 0);
    return Number.isNaN(t) ? 0 : t;
  }
  const mY = /\b(19\d{2}|20\d{2})\b/.exec(s);
  if (mY) {
    return Date.UTC(Number(mY[1]), 11, 31);
  }
  return 0;
}

function uiExtractDocDateMs(text) {
  const s = String(text || '');
  if (!s) return 0;
  const vn = /ngày\s+(\d{1,2})\s+tháng\s+(\d{1,2})\s+năm\s+(20\d{2})/i.exec(s);
  if (vn) {
    return Date.UTC(Number(vn[3]), Number(vn[2]) - 1, Number(vn[1]));
  }
  const dmy = /\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](20\d{2})\b/.exec(s);
  if (dmy) {
    return Date.UTC(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
  }
  return 0;
}

/**
 * Đánh giá & Tự động ghi thẳng 1 tệp nếu đạt chuẩn:
 *   - Độ tin cậy phân loại >= 90%
 *   - Không trùng lặp nội dung đã nạp
 *   - Khớp 100% nhân sự Đội CHKN / Biển số & số hiệu xe
 *   - Quy tắc gộp thông minh: điền trường trống, ưu tiên ngày mới hơn, DỪNG HỎI nếu xung đột giá trị.
 */
async function tryAutoCommitIntakeItem(item) {
  if (!item) return { autoCommitted: false, status: 'skip', pauseReason: '' };
  if (item.isDuplicate) {
    return {
      autoCommitted: false,
      status: 'duplicate',
      pauseReason: `♻️ Tệp trùng nội dung với "${item.duplicateOf ? item.duplicateOf.fileName : 'tệp trước đó'}" — đã tự bỏ qua`
    };
  }
  if (Number(item.confidence || 0) < 90) {
    return {
      autoCommitted: false,
      status: 'low_confidence',
      pauseReason: `🟡 Độ tin cậy ${item.confidence}% (< 90%) — dừng để bạn xác nhận loại tệp`
    };
  }

  const rawBody = String(item.preOcrText || item.page1OcrText || '').trim();

  // -------------------------------------------------------------------------
  // 1. ĐƠN / GIẤY NGHỈ PHÉP -> Tab 11 (Sổ phép) + Tab 2 (Lịch trực) + Tab 3 (Chấm công)
  // -------------------------------------------------------------------------
  if (item.type === 'leave_slip') {
    if (typeof parseLeaveSlipText !== 'function' || typeof mergeIntoAnnualLedger !== 'function' || typeof annualLedger === 'undefined') {
      return { autoCommitted: false, status: 'unsupported_env', pauseReason: '' };
    }
    let slipText = rawBody;
    if (!slipText && typeof extractTextFromAnySlipFile === 'function') {
      try { slipText = await extractTextFromAnySlipFile(item.file, null); } catch (_) {}
    }
    // Bắt buộc văn bản có mốc ngày rõ ràng (không tự ghi ngày hôm nay mặc định nếu OCR sót ngày)
    if (!/\b\d{1,2}\s*[\/\-\.]\s*\d{1,2}(?:\s*[\/\-\.]\s*\d{2,4})?\b/.test(slipText)) {
      return { autoCommitted: false, status: 'missing_date', pauseReason: '⚠️ Chưa đọc rõ ngày nghỉ trên giấy phép — cần kiểm tra tay' };
    }
    const slips = parseLeaveSlipText(slipText, item.name) || [];
    if (!slips.length) {
      return { autoCommitted: false, status: 'unmatched_staff', pauseReason: '⚠️ Chưa khớp được nhân sự Đội CHKN trên giấy phép' };
    }
    const normBody = uiNorm(slipText);
    for (const s of slips) {
      if (!s.pid || !s.from || !s.to) {
        return { autoCommitted: false, status: 'incomplete', pauseReason: '⚠️ Thiếu mã nhân sự hoặc khoảng ngày nghỉ' };
      }
      const hasExactName = uiNorm(s.name).length >= 5 && normBody.includes(uiNorm(s.name));
      const cleanCode = String(s.mnv || '').replace(/\D+/g, '').replace(/^0+/, '');
      const hasExactMnv = cleanCode.length >= 4 && new RegExp(`\\b0*${cleanCode}\\b`).test(slipText);
      if (!hasExactName && !hasExactMnv) {
        return { autoCommitted: false, status: 'fuzzy_staff', pauseReason: `🟡 Tên nhân sự "${s.name}" khớp mờ — cần duyệt xác nhận` };
      }
      // Kiểm tra xung đột loại phép trên cùng ngày
      const dates = typeof anExpandDates === 'function' ? anExpandDates(s.from, s.to) : [s.from];
      for (const iso of dates) {
        const conflictLv = (annualLedger.leaveEntries || []).find(e =>
          e.date === iso && uiNorm(e.name) === uiNorm(s.name) && e.code && e.code !== s.code
        );
        if (conflictLv) {
          return {
            autoCommitted: false,
            status: 'conflict',
            pauseReason: `⚠️ Xung đột ngày ${iso} của ${s.name}: Sổ đang ghi "${conflictLv.code}" ≠ giấy mới "${s.code}"`
          };
        }
      }
    }

    // Kiểm tra cảnh báo thiếu quân số ca trực trước khi ghi
    const warnings = [];
    if (typeof checkShiftShortageForLeaveSlip === 'function') {
      for (const s of slips) {
        const sh = checkShiftShortageForLeaveSlip(s);
        if (sh && sh.level === 'warn' && sh.text) warnings.push(`${s.name}: ${sh.text}`);
      }
    }

    const beforeAnnualLeaveIds = new Set((annualLedger.leaveEntries || []).map(x => x.id));
    const beforeAnnualOtIds = new Set((annualLedger.otEntries || []).map(x => x.id));
    const beforeStateLeavesJson = (typeof state !== 'undefined' && state && Array.isArray(state.leaves)) ? JSON.stringify(state.leaves) : '[]';
    const beforeSchedDaysJson = (typeof state !== 'undefined' && state && state.schedDays) ? JSON.stringify(state.schedDays) : '{}';
    const beforeDigest = annualLedger.lastCapturedSchedDigest || '';

    const newLeaves = [];
    for (const s of slips) {
      const dates = typeof anExpandDates === 'function' ? anExpandDates(s.from, s.to) : [s.from];
      for (const iso of dates) {
        newLeaves.push({
          date: iso, pid: s.pid, mnv: s.mnv, name: s.name, team: s.team,
          code: s.code, doc: s.doc, source: s.source
        });
      }
    }
    const { addedLv } = mergeIntoAnnualLedger(newLeaves, []);
    let pushedToSched = 0;
    let addedOt = 0;
    if (typeof state !== 'undefined' && state && Array.isArray(state.leaves)) {
      for (const s of slips) {
        const dup = state.leaves.some(x => x.pid === s.pid && x.code === s.code && x.from === s.from && x.to === s.to);
        if (!dup) {
          const nextId = typeof uid === 'function' ? uid() : (Date.now() + Math.floor(Math.random() * 1000));
          state.leaves.push({ id: nextId, pid: s.pid, code: s.code, from: s.from, to: s.to, doc: s.doc || '' });
          pushedToSched++;
        }
      }
      if (pushedToSched > 0) {
        if (typeof generateSchedule === 'function') generateSchedule(true);
        if (typeof saveState === 'function') saveState();
        if (typeof renderAll === 'function') renderAll();
        if (typeof captureCurrentScheduleToAnnualLedger === 'function') {
          const cap = captureCurrentScheduleToAnnualLedger();
          addedOt = (cap && cap.addedOt) || 0;
        }
      }
    }
    if (typeof saveAnnualLedger === 'function') saveAnnualLedger();
    if (typeof renderAnnualTab === 'function') renderAnnualTab();

    const addedAnnualLeaveIds = (annualLedger.leaveEntries || []).filter(x => !beforeAnnualLeaveIds.has(x.id)).map(x => x.id);
    const addedAnnualOtIds = (annualLedger.otEntries || []).filter(x => !beforeAnnualOtIds.has(x.id)).map(x => x.id);
    const summaryTxt = slips.map(s => `${s.name} (${s.code}: ${s.from} → ${s.to})`).join(', ')
      + ` · +${addedLv} ngày phép${addedOt ? `, +${addedOt} lượt TC` : ''}`;

    const logEntry = recordAutoIntakeLog({
      fileName: item.name,
      type: 'leave_slip',
      confidence: item.confidence,
      tabsUpdated: ['Tab 11 (Sổ phép)', 'Tab 2 (Lịch trực)', 'Tab 3 (Chấm công)'],
      summary: summaryTxt,
      warnings,
      fingerprint: item.fingerprint,
      delta: {
        domain: 'leave_slip',
        addedAnnualLeaveIds,
        addedAnnualOtIds,
        beforeStateLeavesJson,
        beforeSchedDaysJson,
        beforeDigest
      }
    });
    return { autoCommitted: true, logEntry, summary: summaryTxt };
  }

  // -------------------------------------------------------------------------
  // 2. PHƯƠNG TIỆN & THIẾT BỊ PCCC -> Tab 10 + Cảnh báo Tab 0
  // -------------------------------------------------------------------------
  if (item.type === 'equipment') {
    if (typeof parseSingleEquipFile !== 'function' || typeof equipItems === 'undefined' || !Array.isArray(equipItems) || typeof saveEquipItems !== 'function') {
      return { autoCommitted: false, status: 'unsupported_env', pauseReason: '' };
    }
    const preParsed = (rawBody || (item.preOcrTables && item.preOcrTables.length))
      ? { text: rawBody, tables: item.preOcrTables || [] }
      : null;
    let parsedRes = null;
    try { parsedRes = await parseSingleEquipFile(item.file, preParsed); } catch (_) {}
    const candidates = Array.isArray(parsedRes) ? parsedRes : ((parsedRes && parsedRes.items) || []);
    if (!candidates.length) {
      return { autoCommitted: false, status: 'empty_parse', pauseReason: '⚠️ Chưa trích xuất được thông tin xe/thiết bị rõ ràng — cần kiểm tra' };
    }

    const isUnstructuredOcr = ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'pdf'].includes(item.ext)
      && !(Array.isArray(item.preOcrTables) && item.preOcrTables.length > 0);
    const docDateMs = uiExtractDocDateMs(rawBody);
    const mergePlans = [];

    for (const cand of candidates) {
      if (cand.plateNo && typeof repairOcrPlateNo === 'function') {
        const rep = repairOcrPlateNo(cand.plateNo);
        if (rep.valid) cand.plateNo = rep.plateNo;
        else return { autoCommitted: false, status: 'suspect_plate', pauseReason: `⚠️ Biển số "${cand.plateNo}" nghi ngờ đọc nhầm — cần kiểm tra` };
      }
      if (typeof sanitizeOcrFieldValue === 'function') {
        for (const df of ['expiry', 'insuranceExpiry']) {
          if (cand[df]) {
            const sv = sanitizeOcrFieldValue(cand[df], df, df);
            if (sv.suspect) {
              return { autoCommitted: false, status: 'suspect_date', pauseReason: `⚠️ Hạn "${cand[df]}" chưa rõ định dạng ngày — cần kiểm tra` };
            }
            cand[df] = sv.value;
          }
        }
      }

      let existing = typeof findMatchingExistingEquip === 'function' ? findMatchingExistingEquip(cand, equipItems) : null;
      if (!existing && typeof fuzzyMatchEquipOcrItem === 'function') {
        const fm = fuzzyMatchEquipOcrItem(cand, equipItems);
        if (fm && fm.isExact) existing = fm.item;
        else if (fm && !fm.isExact) {
          return { autoCommitted: false, status: 'fuzzy_equip', pauseReason: `🟡 Biển số / Tên "${cand.name}" khớp gần đúng với "${fm.item.name}" — cần duyệt` };
        }
      }

      if (!existing && isUnstructuredOcr) {
        return { autoCommitted: false, status: 'new_unverified_equip', pauseReason: `🟡 Phát hiện mục mới "${cand.name}" từ ảnh/PDF — cần xác nhận trước khi thêm mới` };
      }

      if (existing) {
        // Kiểm tra xung đột trường định danh cốt lõi khi cả cũ và mới đều có dữ liệu
        const normCmp = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (existing.plateNo && cand.plateNo && normCmp(existing.plateNo) !== normCmp(cand.plateNo)) {
          return {
            autoCommitted: false,
            status: 'conflict',
            pauseReason: `⚠️ Xung đột Biển số của "${existing.name}": Kho đang có "${existing.plateNo}" ≠ file mới "${cand.plateNo}"`
          };
        }
        if (existing.year && cand.year && normCmp(existing.year) !== normCmp(cand.year)) {
          return {
            autoCommitted: false,
            status: 'conflict',
            pauseReason: `⚠️ Xung đột Năm SX của "${existing.name}": "${existing.year}" ≠ "${cand.year}"`
          };
        }
      }
      mergePlans.push({ cand, existing });
    }

    const addedIds = [];
    const updatedBefore = [];
    let addedCnt = 0, updatedCnt = 0;
    const nowIso = new Date().toISOString();

    for (const { cand, existing } of mergePlans) {
      if (existing) {
        const beforeSnap = JSON.parse(JSON.stringify(existing));
        let changed = false;

        // 1. Điền các trường đang trống
        for (const f of ['plateNo', 'assetCode', 'brandModel', 'capacity', 'year', 'location', 'specsShort', 'note']) {
          const nv = String(cand[f] || '').trim();
          const ov = String(existing[f] || '').trim();
          if (nv && !ov) {
            existing[f] = nv;
            changed = true;
          } else if (nv && ov && nv !== ov && docDateMs > 0 && docDateMs > uiParseAnyDateMs(existing.updatedAt)) {
            existing[f] = nv;
            changed = true;
          }
        }
        // 2. Trường ngày hạn (Đăng kiểm / Kiểm định / Bảo hiểm): giữ mốc ngày MỚI HƠN
        for (const df of ['expiry', 'insuranceExpiry']) {
          const nv = String(cand[df] || '').trim();
          if (!nv) continue;
          const ov = String(existing[df] || '').trim();
          if (!ov || uiParseAnyDateMs(nv) >= uiParseAnyDateMs(ov)) {
            if (ov !== nv) {
              existing[df] = nv;
              changed = true;
            }
          }
        }
        if (Number.isFinite(Number(cand.qty)) && Number(cand.qty) > 0 && Number(cand.qty) !== Number(existing.qty) && !isUnstructuredOcr) {
          existing.qty = Number(cand.qty);
          changed = true;
        }
        if (changed) {
          updatedBefore.push({ id: existing.id, snapshot: beforeSnap });
          existing.sourceFile = item.name;
          existing.updatedAt = nowIso;
          updatedCnt++;
        }
      } else if (typeof normalizeEquipItem === 'function') {
        const newObj = normalizeEquipItem({
          ...cand,
          id: 'eq_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
          sourceFile: item.name,
          updatedAt: nowIso
        });
        if (newObj) {
          equipItems.push(newObj);
          addedIds.push(newObj.id);
          addedCnt++;
        }
      }
    }

    saveEquipItems();
    if (typeof renderEquipTab === 'function') renderEquipTab();
    if (typeof renderDashActionStrip === 'function') renderDashActionStrip();

    const summaryTxt = (addedCnt || updatedCnt)
      ? `Kho PT/TB: +${addedCnt} mới, ${updatedCnt} cập nhật (${mergePlans.slice(0, 3).map(p => (p.existing || p.cand).name).join(', ')})`
      : `Kho PT/TB đã có sẵn dữ liệu mới nhất (${mergePlans.length} mục khớp 100%)`;

    const logEntry = recordAutoIntakeLog({
      fileName: item.name,
      type: 'equipment',
      confidence: item.confidence,
      tabsUpdated: ['Tab 10 (Phương tiện & TB)', 'Tab 0 (Cảnh báo hạn)'],
      summary: summaryTxt,
      fingerprint: item.fingerprint,
      delta: { domain: 'equipment', addedIds, updatedBefore }
    });
    return { autoCommitted: true, logEntry, summary: summaryTxt };
  }

  // -------------------------------------------------------------------------
  // 3. THÔNG TIN / HỒ SƠ CÁ NHÂN A–Z -> Tab 5 (Info Hub)
  // -------------------------------------------------------------------------
  if (item.type === 'personal_info') {
    if (typeof records === 'undefined' || !Array.isArray(records) || !records.length || typeof saveAllToDB !== 'function') {
      return { autoCommitted: false, status: 'unsupported_env', pauseReason: '' };
    }
    let rawEntries = [];
    try {
      if ((rawBody || (item.preOcrTables && item.preOcrTables.length)) && typeof infoHubParseFromOcrResult === 'function') {
        rawEntries = infoHubParseFromOcrResult({ ok: true, text: rawBody, tables: item.preOcrTables || [] }, item.name) || [];
      } else if (typeof infoHubParseSingleFile === 'function') {
        rawEntries = await infoHubParseSingleFile(item.file) || [];
      }
    } catch (_) {}
    if (!rawEntries.length) {
      return { autoCommitted: false, status: 'empty_parse', pauseReason: '⚠️ Chưa bóc tách được trường hồ sơ rõ ràng — cần kiểm tra ở Tab 5' };
    }

    const docDateMs = uiExtractDocDateMs(rawBody);
    const immutableKeys = new Set(['cccd', 'ngaySinh', 'gioiTinh']);
    const eqVal = (a, b, k) => typeof infoHubValEquals === 'function'
      ? infoHubValEquals(a, b, k)
      : String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

    const plansByMnv = new Map();
    for (const entry of rawEntries) {
      const meta = entry.fieldMeta || {};
      const suspectKey = Object.keys(meta).find(k => meta[k] && meta[k].suspect);
      if (suspectKey) {
        return {
          autoCommitted: false,
          status: 'suspect_field',
          pauseReason: `⚠️ Dữ liệu nghi ngờ lỗi định dạng (${meta[suspectKey].reason || suspectKey}) — cần kiểm tra`
        };
      }
      const match = typeof infoHubFindStaffMatch === 'function'
        ? infoHubFindStaffMatch(entry)
        : (typeof fuzzyMatchChknStaff === 'function' ? fuzzyMatchChknStaff(entry, records) : null);
      if (!match || !match.record || match.isFuzzyMatch) {
        return {
          autoCommitted: false,
          status: 'unmatched_or_fuzzy',
          pauseReason: `🟡 Nhân sự "${entry.hoTen || entry.mnv || '?'}" khớp mờ hoặc chưa có trong Đội — cần duyệt ở Tab 5`
        };
      }

      const rec = match.record;
      if (!plansByMnv.has(rec.mnv)) {
        plansByMnv.set(rec.mnv, { rec, stdToWrite: {}, extraToWrite: {} });
      }
      const plan = plansByMnv.get(rec.mnv);

      for (const [k, v] of Object.entries(entry.stdFields || {})) {
        if (k === 'mnv' || k === 'hoTen' || !String(v || '').trim()) continue;
        const nv = String(v).trim();
        const ov = String(rec[k] || '').trim();
        if (!ov) {
          plan.stdToWrite[k] = nv;
        } else if (!eqVal(ov, nv, k)) {
          if (immutableKeys.has(k) || !(docDateMs > 0 && docDateMs >= uiParseAnyDateMs(rec.updatedAt))) {
            return {
              autoCommitted: false,
              status: 'conflict',
              pauseReason: `⚠️ Xung đột "${k}" của ${rec.hoTen}: Hồ sơ "${ov}" ≠ file mới "${nv}" — cần chọn bản chuẩn`
            };
          }
          plan.stdToWrite[k] = nv;
        }
      }

      for (const [k, v] of Object.entries(entry.extraFields || {})) {
        if (!k || !String(v || '').trim()) continue;
        const nv = String(v).trim();
        const ov = String((rec.extraFields && rec.extraFields[k]) || '').trim();
        if (!ov) {
          plan.extraToWrite[k] = nv;
        } else if (!eqVal(ov, nv, k)) {
          if (!(docDateMs > 0 && docDateMs >= uiParseAnyDateMs(rec.updatedAt))) {
            return {
              autoCommitted: false,
              status: 'conflict',
              pauseReason: `⚠️ Xung đột mục "${k}" của ${rec.hoTen}: "${ov}" ≠ "${nv}"`
            };
          }
          plan.extraToWrite[k] = nv;
        }
      }
    }

    const updatedBefore = [];
    let touchedPeople = 0, touchedFields = 0;
    const nowIso = new Date().toISOString();

    for (const { rec, stdToWrite, extraToWrite } of plansByMnv.values()) {
      const sKeys = Object.keys(stdToWrite);
      const eKeys = Object.keys(extraToWrite);
      if (!sKeys.length && !eKeys.length) continue;

      const prevStd = {};
      const prevExtra = {};
      for (const k of sKeys) { prevStd[k] = rec[k] ?? ''; rec[k] = stdToWrite[k]; }
      if (!rec.extraFields || typeof rec.extraFields !== 'object') rec.extraFields = {};
      for (const k of eKeys) { prevExtra[k] = rec.extraFields[k] ?? null; rec.extraFields[k] = extraToWrite[k]; }
      const prevUpdatedAt = rec.updatedAt || '';
      rec.updatedAt = nowIso;

      updatedBefore.push({ mnv: rec.mnv, prevStd, prevExtra, prevUpdatedAt });
      touchedPeople++;
      touchedFields += sKeys.length + eKeys.length;
    }

    if (touchedFields > 0) {
      await saveAllToDB(records);
      if (typeof renderMainTable === 'function') renderMainTable();
      if (typeof renderInfoHubStats === 'function') renderInfoHubStats();
    }

    const summaryTxt = touchedFields > 0
      ? `Hồ sơ A–Z: tự điền/cập nhật ${touchedFields} trường cho ${touchedPeople} nhân sự`
      : `Hồ sơ A–Z đã đầy đủ (${plansByMnv.size} nhân sự khớp 100%, không có trường thiếu)`;

    const logEntry = recordAutoIntakeLog({
      fileName: item.name,
      type: 'personal_info',
      confidence: item.confidence,
      tabsUpdated: ['Tab 5 (Hồ sơ A–Z)'],
      summary: summaryTxt,
      fingerprint: item.fingerprint,
      delta: { domain: 'personal_info', updatedBefore }
    });
    return { autoCommitted: true, logEntry, summary: summaryTxt };
  }

  // -------------------------------------------------------------------------
  // 4. QUYẾT ĐỊNH / KẾT QUẢ ĐÀO TẠO -> Tab 5 + Tab 6 + Tab 8 + Tab 0
  // -------------------------------------------------------------------------
  if (item.type === 'training_decision' && (item.subKind === 'ocr_pdf' || item.subKind === 'ocr_image')) {
    if (
      typeof records === 'undefined' || !Array.isArray(records) || !records.length ||
      typeof subjectCatalog === 'undefined' || !Array.isArray(subjectCatalog) || !subjectCatalog.length ||
      typeof matchSubjectSmart !== 'function' || typeof matchStaffInWindow !== 'function' ||
      typeof cleanForMatch !== 'function' || typeof saveAllToDB !== 'function'
    ) {
      return { autoCommitted: false, status: 'unsupported_env', pauseReason: '' };
    }

    // Nếu PDF nhiều trang mới đọc Trang 1 ở bước Pre-OCR -> đọc nốt toàn văn qua Google Drive OCR trước khi quyết định Auto-Commit
    let fullDocText = item.preOcrText || '';
    if (!fullDocText && item.ext === 'pdf' && uiCanUseGoogleDriveOcr()) {
      try {
        const gRes = await runGoogleDriveOcrForFile(item.file);
        if (gRes && gRes.ok && gRes.text) {
          fullDocText = gRes.text;
          item.preOcrText = gRes.text;
          if (gRes.fileId) item.driveFileId = gRes.fileId;
        }
      } catch (_) {}
    }
    if (!fullDocText) fullDocText = item.page1OcrText || '';
    if (fullDocText.length < 25) {
      return { autoCommitted: false, status: 'empty_ocr', pauseReason: '⚠️ Văn bản QĐ chưa đủ chữ — chuyển sang Tab 6 quét chi tiết' };
    }

    const preCanCu = fullDocText.split(/\bCăn\s+cứ\b/i)[0] || fullDocText.slice(0, 1800);
    const qdRegex = /(?:Số|SỐ|kèm theo Quyết định số)\s*[:.]?\s*(\d{1,6}\s*\/\s*(?:QĐ|QD|GCN|TB)[0-9A-ZĐ\/\-]*)/i;
    const qdMatch = preCanCu.match(qdRegex) || fullDocText.match(qdRegex);
    const cleanQdCode = qdMatch ? qdMatch[1].replace(/\s+/g, '') : '';

    const fullDateRegex = /ngày\s+(\d{1,2})\s+tháng\s+(\d{1,2})\s+năm\s+(20\d{2})/i;
    const slashDateRegex = /\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/;
    const dateMatch = preCanCu.match(fullDateRegex) || preCanCu.match(slashDateRegex) || fullDocText.match(fullDateRegex);
    if (!dateMatch) {
      return { autoCommitted: false, status: 'missing_sign_date', pauseReason: '🟡 Chưa rõ ngày ký Quyết định — mở Tab 6 để bạn kiểm tra năm học' };
    }
    const signDate = `${String(dateMatch[1]).padStart(2, '0')}/${String(dateMatch[2]).padStart(2, '0')}/${dateMatch[3]}`;
    const signYear = String(dateMatch[3]);
    const decisionStr = cleanQdCode ? `${cleanQdCode} ngày ${signDate}` : `Quyết định ngày ${signDate}`;

    let detectedCourseName = '';
    const multiLineVv = preCanCu.match(/(?:V\/v|Về việc)\s+([\s\S]{12,320}?)(?=\n\s*(?:GIÁM ĐỐC|TỔNG GIÁM ĐỐC|CHỦ TỊCH|CĂN CỨ|QUYẾT ĐỊNH)|\n\n|$)/i);
    if (multiLineVv) {
      detectedCourseName = multiLineVv[1].replace(/\s+/g, ' ').trim()
        .replace(/^công nhận kết quả\s+(?:khóa học|lớp học|huấn luyện|đào tạo)?\s*/i, '')
        .replace(/\s+cho cán bộ,\s*nhân viên[\s\S]*$/i, '')
        .trim();
    }
    const matchedSubject = matchSubjectSmart(detectedCourseName, preCanCu);
    if (!matchedSubject) {
      return {
        autoCommitted: false,
        status: 'unknown_subject',
        pauseReason: '🟡 Chuyên đề huấn luyện mới hoặc nhiều môn — chuyển sang Tab 6 để chọn đúng môn'
      };
    }

    const retrainMatch = fullDocText.match(/(?:thời hạn huấn luyện[^\n:]*|đào tạo lại[^\n:]*|hiệu lực đến)\s*:\s*(?:trước\s+)?(?:tháng\s+|ngày\s+)?(\d{1,2}\/\d{1,2}\/20\d{2}|\d{1,2}\/20\d{2}|20\d{2})/i);
    const cycle = Number(matchedSubject.cycle ?? 3);
    const retrainVal = retrainMatch
      ? retrainMatch[1].trim()
      : (cycle === 0 ? 'Không thời hạn' : `${signDate.slice(0, 6)}${Number(signYear) + cycle}`);

    const lines = fullDocText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const codeRegex = /\b(20\d{2}\s*\/\s*[A-Z0-9Đ\-\s]{2,25}\s*\/\s*[A-Z0-9\-]{1,15}(?:\s*\/\s*[A-Z0-9&\-]{2,15}){0,3}|[A-Z0-9\-]{3,15}\/(?:DAD|HAN|VCL|TATLĐ|CHK)[A-Z0-9\/\-]*)\b/i;
    const foundMap = new Map();

    for (const rawWin of lines) {
      const cleanWin = cleanForMatch(rawWin);
      if (cleanWin.length < 5) continue;
      const compactWin = cleanWin.replace(/\s+/g, '');
      const cm = rawWin.match(codeRegex);
      const extractedCode = cm ? cm[1].replace(/\s+/g, '') : '';
      for (const staff of records) {
        const res = matchStaffInWindow(cleanWin, compactWin, rawWin, staff);
        if (res) {
          const prev = foundMap.get(staff.mnv);
          if (!prev || res.tier < prev.tier || (!prev.code && extractedCode)) {
            foundMap.set(staff.mnv, {
              mnv: staff.mnv,
              hoTen: staff.hoTen,
              tier: res.tier,
              code: extractedCode || (prev ? prev.code : ''),
              rawLine: rawWin
            });
          }
        }
      }
    }

    const matchedRows = Array.from(foundMap.values());
    if (!matchedRows.length) {
      return { autoCommitted: false, status: 'no_staff_matched', pauseReason: '⚠️ Chưa tìm thấy nhân sự Đội CHKN nào trong Quyết định' };
    }
    for (const row of matchedRows) {
      if (row.tier > 2) {
        return { autoCommitted: false, status: 'fuzzy_staff', pauseReason: `🟡 Tên "${row.hoTen}" khớp gần đúng — dừng để duyệt tại Tab 6` };
      }
      if (/\b(?:gi[áa]o\s*vi[êe]n|gi[ảa]ng\s*vi[êe]n|c[áa]n\s*b[ộo]\s*coi\s*thi)\b/i.test(row.rawLine)) {
        return { autoCommitted: false, status: 'teacher_role', pauseReason: `🟡 "${row.hoTen}" ghi vai trò Giáo viên/Giảng viên — dừng để kiểm tra` };
      }
    }

    // Kiểm tra quy tắc gộp thông minh theo năm học & căn cứ
    const prevByMnv = [];
    const histEntries = [];
    const recMap = new Map(records.map(r => [r.mnv, r]));

    for (const row of matchedRows) {
      const rec = recMap.get(row.mnv);
      if (!rec) continue;
      if (!Array.isArray(rec.trainings)) rec.trainings = [];
      const tIdx = rec.trainings.findIndex(t => Number(t.stt) === Number(matchedSubject.stt));
      const curT = tIdx >= 0 ? rec.trainings[tIdx] : null;
      const curYearM = curT && curT.namHoc ? String(curT.namHoc).match(/\b(20\d{2})\b/) : null;
      const curYearNum = curYearM ? Number(curYearM[1]) : 0;
      const newYearNum = Number(signYear);
      const newCanCu = [row.code ? `Mã KH: ${row.code}` : '', decisionStr].filter(Boolean).join(' — ');

      if (curYearNum > newYearNum) {
        // Hồ sơ hiện có đã có khóa học năm mới hơn -> giữ nguyên bản mới hơn
        continue;
      }
      if (curYearNum === newYearNum && curT && curT.canCu && !/^\*|^chưa/i.test(curT.canCu.trim())) {
        if (cleanQdCode && !String(curT.canCu).includes(cleanQdCode)) {
          return {
            autoCommitted: false,
            status: 'conflict',
            pauseReason: `⚠️ ${rec.hoTen} đã có KQ năm ${signYear} theo căn cứ khác ("${curT.canCu}") — cần duyệt`
          };
        }
      }
      prevByMnv.push({
        mnv: rec.mnv,
        row,
        newCanCu,
        hadEntry: tIdx >= 0,
        prevTraining: curT ? JSON.parse(JSON.stringify(curT)) : null,
        prevUpdatedAt: rec.updatedAt || ''
      });
    }

    const nowIso = new Date().toISOString();
    for (const p of prevByMnv) {
      const rec = recMap.get(p.mnv);
      const tIdx = rec.trainings.findIndex(t => Number(t.stt) === Number(matchedSubject.stt));
      const nextT = {
        stt: matchedSubject.stt,
        chuyenDe: matchedSubject.name,
        namHoc: signYear,
        daoTaoLai: retrainVal,
        canCu: p.newCanCu
      };
      if (tIdx >= 0) rec.trainings[tIdx] = nextT;
      else rec.trainings.push(nextT);
      rec.updatedAt = nowIso;

      histEntries.push({
        mnv: rec.mnv,
        hoTen: rec.hoTen,
        newYear: signYear,
        newRetrain: retrainVal,
        newCanCu: p.newCanCu,
        prev: p.prevTraining
          ? { namHoc: p.prevTraining.namHoc, daoTaoLai: p.prevTraining.daoTaoLai, canCu: p.prevTraining.canCu }
          : null
      });
    }

    let historyBatchId = '';
    if (histEntries.length && typeof recordTrainingUpdateHistory === 'function') {
      recordTrainingUpdateHistory({
        source: 'Tự động 360°',
        subjectStt: matchedSubject.stt,
        subjectName: matchedSubject.name,
        isNewSubject: false,
        year: signYear,
        retrain: retrainVal,
        decision: decisionStr,
        entries: histEntries
      });
      if (typeof loadTrainingUpdateHistory === 'function') {
        const latest = loadTrainingUpdateHistory()[0];
        if (latest && latest.id) historyBatchId = latest.id;
      }
    }

    if (prevByMnv.length) {
      await saveAllToDB(records);
      if (typeof renderMainTable === 'function') renderMainTable();
      if (typeof renderRadar === 'function') renderRadar();
      if (typeof renderDashActionStrip === 'function') renderDashActionStrip();
    }

    const summaryTxt = `${matchedSubject.name}: cập nhật ${prevByMnv.length}/${matchedRows.length} nhân sự (${decisionStr})`;
    const logEntry = recordAutoIntakeLog({
      fileName: item.name,
      type: 'training_decision',
      confidence: item.confidence,
      tabsUpdated: ['Tab 5 (Hồ sơ ĐT)', 'Tab 6 (Lịch sử ĐT)', 'Tab 8 (Hạn CC)', 'Tab 0 (Cảnh báo)'],
      summary: summaryTxt,
      fingerprint: item.fingerprint,
      delta: {
        domain: 'training_decision',
        subjectStt: matchedSubject.stt,
        historyBatchId,
        prevByMnv: prevByMnv.map(p => ({
          mnv: p.mnv,
          hadEntry: p.hadEntry,
          prevTraining: p.prevTraining,
          prevUpdatedAt: p.prevUpdatedAt
        }))
      }
    });
    return { autoCommitted: true, logEntry, summary: summaryTxt };
  }

  // -------------------------------------------------------------------------
  // 5. ẢNH THẺ 3×4 NHÂN SỰ -> Tab 5
  // -------------------------------------------------------------------------
  if (item.type === 'avatars') {
    if (typeof records === 'undefined' || !Array.isArray(records) || !records.length || typeof saveAllToDB !== 'function') {
      return { autoCommitted: false, status: 'unsupported_env', pauseReason: '' };
    }
    const rawFn = uiNorm(item.name);
    const hits = records.filter(r => {
      const cleanCode = String(r.mnv || '').replace(/\D+/g, '').replace(/^0+/, '');
      const cleanName = uiNorm(r.hoTen);
      return (cleanCode.length >= 4 && rawFn.includes(cleanCode)) || (cleanName.length >= 6 && rawFn.includes(cleanName));
    });
    if (hits.length !== 1) {
      return { autoCommitted: false, status: 'ambiguous_avatar', pauseReason: '🟡 Cần xác nhận gán đúng nhân sự cho ảnh thẻ ở Tab 5' };
    }
    const b64 = await uiFileToBase64(item.file);
    if (!b64) return { autoCommitted: false, status: 'empty_avatar', pauseReason: '' };
    const mime = (item.file && item.file.type) || 'image/jpeg';
    const dataUrl = `data:${mime};base64,${b64}`;
    const rec = hits[0];
    const prevAvatar = rec.avatar || '';
    const prevUpdatedAt = rec.updatedAt || '';
    rec.avatar = dataUrl;
    rec.updatedAt = new Date().toISOString();
    await saveAllToDB(records);
    if (typeof renderMainTable === 'function') renderMainTable();

    const summaryTxt = `Ảnh thẻ 3×4: đã tự gán cho ${rec.hoTen} (${rec.mnv})`;
    const logEntry = recordAutoIntakeLog({
      fileName: item.name,
      type: 'avatars',
      confidence: item.confidence,
      tabsUpdated: ['Tab 5 (Ảnh thẻ 3×4)'],
      summary: summaryTxt,
      fingerprint: item.fingerprint,
      delta: { domain: 'avatars', mnv: rec.mnv, prevAvatar, prevUpdatedAt }
    });
    return { autoCommitted: true, logEntry, summary: summaryTxt };
  }

  return {
    autoCommitted: false,
    status: 'manual_flow',
    pauseReason: '📋 Nhóm tệp hệ thống / biểu mẫu — bấm Xác nhận xử lý để áp dụng'
  };
}

/**
 * Hoàn tác phẫu thuật 1 chạm theo đúng từng file trong Nhật ký Tự động (không làm mất dữ liệu các file nạp sau).
 */
async function undoAutoIntakeLogEntry(logId) {
  const list = loadAutoIntakeLogs();
  const entry = list.find(x => x && x.id === logId);
  if (!entry || entry.undone || !entry.delta) return { ok: false, reason: 'not_found' };

  const d = entry.delta;
  try {
    if (d.domain === 'leave_slip' && typeof annualLedger !== 'undefined') {
      const rmLv = new Set(d.addedAnnualLeaveIds || []);
      const rmOt = new Set(d.addedAnnualOtIds || []);
      annualLedger.leaveEntries = (annualLedger.leaveEntries || []).filter(x => !rmLv.has(x.id));
      annualLedger.otEntries = (annualLedger.otEntries || []).filter(x => !rmOt.has(x.id));
      if (d.beforeDigest !== undefined) annualLedger.lastCapturedSchedDigest = d.beforeDigest;
      if (typeof state !== 'undefined' && state) {
        if (d.beforeStateLeavesJson) state.leaves = JSON.parse(d.beforeStateLeavesJson);
        if (d.beforeSchedDaysJson) state.schedDays = JSON.parse(d.beforeSchedDaysJson);
        if (typeof saveState === 'function') saveState();
        if (typeof renderAll === 'function') renderAll();
      }
      if (typeof saveAnnualLedger === 'function') saveAnnualLedger();
      if (typeof renderAnnualTab === 'function') renderAnnualTab();
    } else if (d.domain === 'equipment' && typeof equipItems !== 'undefined' && Array.isArray(equipItems)) {
      const rmSet = new Set(d.addedIds || []);
      if (rmSet.size) {
        for (let i = equipItems.length - 1; i >= 0; i--) {
          if (rmSet.has(equipItems[i].id)) equipItems.splice(i, 1);
        }
      }
      for (const u of (d.updatedBefore || [])) {
        const idx = equipItems.findIndex(x => x.id === u.id);
        if (idx >= 0 && u.snapshot) equipItems[idx] = u.snapshot;
      }
      if (typeof saveEquipItems === 'function') saveEquipItems();
      if (typeof renderEquipTab === 'function') renderEquipTab();
    } else if (d.domain === 'personal_info' && typeof records !== 'undefined' && Array.isArray(records)) {
      const recMap = new Map(records.map(r => [r.mnv, r]));
      for (const u of (d.updatedBefore || [])) {
        const rec = recMap.get(u.mnv);
        if (!rec) continue;
        for (const [k, v] of Object.entries(u.prevStd || {})) rec[k] = v;
        if (rec.extraFields && typeof rec.extraFields === 'object') {
          for (const [k, v] of Object.entries(u.prevExtra || {})) {
            if (v === null || v === undefined) delete rec.extraFields[k];
            else rec.extraFields[k] = v;
          }
        }
        rec.updatedAt = u.prevUpdatedAt || '';
      }
      if (typeof saveAllToDB === 'function') await saveAllToDB(records);
      if (typeof renderMainTable === 'function') renderMainTable();
      if (typeof renderInfoHubStats === 'function') renderInfoHubStats();
    } else if (d.domain === 'training_decision' && typeof records !== 'undefined' && Array.isArray(records)) {
      const recMap = new Map(records.map(r => [r.mnv, r]));
      for (const p of (d.prevByMnv || [])) {
        const rec = recMap.get(p.mnv);
        if (!rec || !Array.isArray(rec.trainings)) continue;
        const idx = rec.trainings.findIndex(t => Number(t.stt) === Number(d.subjectStt));
        if (p.hadEntry && p.prevTraining) {
          if (idx >= 0) rec.trainings[idx] = p.prevTraining;
          else rec.trainings.push(p.prevTraining);
        } else if (idx >= 0) {
          rec.trainings.splice(idx, 1);
        }
        rec.updatedAt = p.prevUpdatedAt || '';
      }
      if (d.historyBatchId && typeof loadTrainingUpdateHistory === 'function' && typeof saveTrainingUpdateHistory === 'function') {
        const hList = loadTrainingUpdateHistory();
        const b = hList.find(x => x.id === d.historyBatchId);
        if (b && Array.isArray(b.entries)) {
          b.entries.forEach(e => { e.undone = true; });
          saveTrainingUpdateHistory(hList);
          if (typeof renderTrainingUpdateHistory === 'function') renderTrainingUpdateHistory();
        }
      }
      if (typeof saveAllToDB === 'function') await saveAllToDB(records);
      if (typeof renderMainTable === 'function') renderMainTable();
      if (typeof renderRadar === 'function') renderRadar();
    } else if (d.domain === 'avatars' && typeof records !== 'undefined' && Array.isArray(records)) {
      const rec = records.find(r => r.mnv === d.mnv);
      if (rec) {
        rec.avatar = d.prevAvatar || '';
        rec.updatedAt = d.prevUpdatedAt || '';
        if (typeof saveAllToDB === 'function') await saveAllToDB(records);
        if (typeof renderMainTable === 'function') renderMainTable();
      }
    }

    entry.undone = true;
    entry.undoneAt = new Date().toISOString();
    saveAutoIntakeLogs(list);
    if (entry.fingerprint) removeIntakeFingerprint(entry.fingerprint);
    renderAutoIntakeLogUi();
    if (typeof renderDashActionStrip === 'function') renderDashActionStrip();
    if (typeof showToast === 'function') {
      showToast(`↩️ Đã hoàn tác 100% cập nhật từ tệp "${entry.fileName}"!`, 'ok');
    }
    return { ok: true, entry };
  } catch (err) {
    if (typeof showToast === 'function') {
      showToast('⚠️ Lỗi khi hoàn tác: ' + (err.message || err), 'err');
    }
    return { ok: false, error: err.message || String(err) };
  }
}

function clearAutoIntakeLogsUi() {
  const list = loadAutoIntakeLogs();
  if (!list.length) return;
  if (typeof confirm === 'function' && !confirm('Xóa danh sách Nhật ký Tự động hiển thị này? (Dữ liệu đã lưu trong hệ thống vẫn giữ nguyên.)')) return;
  saveAutoIntakeLogs([]);
  renderAutoIntakeLogUi();
  if (typeof renderDashActionStrip === 'function') renderDashActionStrip();
}

function openAutoIntakeLogModal() {
  renderAutoIntakeLogUi();
  const bd = document.getElementById('autoIntakeLogModal');
  if (bd) bd.classList.add('open');
}

function closeAutoIntakeLogModal() {
  const bd = document.getElementById('autoIntakeLogModal');
  if (bd) bd.classList.remove('open');
}

function renderAutoIntakeLogUi() {
  const list = loadAutoIntakeLogs();
  const activeCount = list.filter(x => !x.undone).length;
  if (typeof document !== 'undefined' && typeof document.querySelectorAll === 'function') {
    document.querySelectorAll('.auto-log-count-badge').forEach(el => {
      el.textContent = String(activeCount);
    });
  }

  const buildHtml = (maxItems = 40) => {
    const slice = list.slice(0, maxItems);
    if (!slice.length) {
      return `<div class="small muted" style="padding:12px;text-align:center;border:1px dashed var(--ln);border-radius:10px">Chưa có tệp nào tự động ghi trong nhật ký. Khi bạn nạp/chụp các tệp tin cậy &ge; 90%, hệ thống sẽ tự động điền vào đúng Tab và lưu nút <b>↩️ Hoàn tác 1 chạm</b> tại đây.</div>`;
    }
    return slice.map(e => {
      const dt = new Date(e.timestamp);
      const tStr = Number.isNaN(dt.getTime()) ? '' : dt.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
      const tabsHtml = (e.tabsUpdated || []).map(t => `<span class="pill teal" style="font-size:11px">${esc(t)}</span>`).join(' ');
      const warnHtml = (e.warnings || []).length
        ? `<div class="small" style="margin-top:4px;color:var(--bad);font-weight:600">${e.warnings.map(w => esc(w)).join(' · ')}</div>`
        : '';
      return `
        <div style="border:1px solid var(--ln);border-radius:10px;padding:9px 11px;margin-bottom:7px;background:var(--sf-2);${e.undone ? 'opacity:.6' : ''}">
          <div class="row center between" style="gap:8px;flex-wrap:wrap">
            <div style="min-width:0;flex:1">
              <div class="row center" style="gap:6px;flex-wrap:wrap">
                <b style="word-break:break-word">${esc(e.fileName)}</b>
                <span class="pill valid" style="font-size:10.5px">${Number(e.confidence) || 90}%</span>
                <span class="small muted">🕒 ${esc(tStr)}</span>
              </div>
              <div style="margin-top:4px;display:flex;gap:4px;flex-wrap:wrap">${tabsHtml}</div>
              <div class="small" style="margin-top:4px">${esc(e.summary)}</div>
              ${warnHtml}
            </div>
            <div>
              ${e.undone
                ? '<span class="pill none" style="font-size:11px">Đã hoàn tác</span>'
                : `<button type="button" class="btn sm danger" onclick="undoAutoIntakeLogEntry('${esc(e.id)}')">↩️ Hoàn tác</button>`}
            </div>
          </div>
        </div>
      `;
    }).join('');
  };

  const modalBody = document.getElementById('autoIntakeLogModalBody');
  if (modalBody) modalBody.innerHTML = buildHtml(40);

  const inlineBox = document.getElementById('universalIntakeAutoLogBox');
  if (inlineBox) {
    if (!list.length) {
      inlineBox.hidden = true;
      inlineBox.innerHTML = '';
    } else {
      inlineBox.hidden = false;
      inlineBox.innerHTML = `
        <details class="smart-fold" style="margin-top:4px">
          <summary class="small" style="font-weight:700;cursor:pointer">📜 Nhật ký Tự động gần đây (${activeCount} tệp đã tự ghi — Hoàn tác 1 chạm)</summary>
          <div style="margin-top:8px">${buildHtml(5)}</div>
        </details>
      `;
    }
  }
}

function openUniversalIntakeModal() {
  const bd = document.getElementById('universalIntakeModal');
  if (!bd) return;
  const chk = document.getElementById('chkIntakeAutoCommit');
  if (chk) chk.checked = isIntakeAutoCommitEnabled();
  bd.classList.add('open');
  renderUniversalIntakeQueue();
  renderAutoIntakeLogUi();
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
  renderUniversalIntakeQueue(`🔍 Đang soi nội dung & OCR ${files.length} tệp để tự phân luồng...`);

  const inspected = [];
  for (const f of files) {
    inspected.push(await inspectFileForIntake(f));
  }

  const autoEnabled = isIntakeAutoCommitEnabled();
  const autoDoneLogs = [];
  const remainingForQueue = [];

  for (const item of inspected) {
    if (autoEnabled && !item.isDuplicate) {
      renderUniversalIntakeQueue(`⚡ Đang kiểm tra khớp dữ liệu & tự động ghi "${item.name}"...`);
      const res = await tryAutoCommitIntakeItem(item);
      if (res && res.autoCommitted) {
        await archiveIntakeItemToDrive(item);
        autoDoneLogs.push(`✅ ${item.name} → ${res.summary}`);
        continue;
      }
      if (res && res.pauseReason) {
        item.autoPauseReason = res.pauseReason;
      }
    } else if (item.isDuplicate) {
      item.autoPauseReason = `♻️ Tệp trùng nội dung với "${item.duplicateOf ? item.duplicateOf.fileName : 'tệp trước đó'}" — đã tự bỏ chọn`;
    }
    remainingForQueue.push(item);
  }

  universalIntakeQueue = [...universalIntakeQueue, ...remainingForQueue];
  universalIntakeBusy = false;
  renderAutoIntakeLogUi();

  if (autoDoneLogs.length > 0 && remainingForQueue.filter(x => x.selected).length === 0) {
    renderUniversalIntakeQueue(`⚡ Đã tự động ghi thẳng ${autoDoneLogs.length} tệp (≥90%)! Bạn có thể xem hoặc bấm Hoàn tác 1 chạm ngay bên dưới.`);
    if (typeof showToast === 'function') {
      showToast(`⚡ Tự động nạp xong ${autoDoneLogs.length} tệp (có Hoàn tác 1 chạm):\n${autoDoneLogs.join('\n')}`, 'ok');
    }
  } else if (autoDoneLogs.length > 0) {
    renderUniversalIntakeQueue(`⚡ Đã tự ghi ${autoDoneLogs.length} tệp chuẩn (≥90%). Còn ${remainingForQueue.length} tệp cần bạn kiểm tra nhanh bên dưới:`);
    if (typeof showToast === 'function') {
      showToast(`⚡ Đã tự ghi ${autoDoneLogs.length} tệp chuẩn · Còn ${remainingForQueue.length} tệp dừng chờ duyệt.`, 'ok');
    }
  } else {
    renderUniversalIntakeQueue();
  }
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

    const pauseHtml = it.autoPauseReason
      ? `<div class="small" style="margin-top:5px;padding:4px 8px;border-radius:6px;background:var(--sf);border:1px dashed var(--ln);font-weight:600">${esc(it.autoPauseReason)}</div>`
      : '';
    const confCls = it.isDuplicate ? 'none' : (it.confidence >= 90 ? 'valid' : (it.confidence >= 75 ? 'soon' : ''));
    return `
      <div style="border:1px solid var(--ln);border-radius:10px;padding:10px 12px;margin-bottom:8px;background:var(--sf-2);${it.isDuplicate && !it.selected ? 'opacity:.72' : ''}">
        <div class="row center between" style="gap:8px;flex-wrap:wrap">
          <label class="row center" style="gap:8px;cursor:pointer;flex:1;min-width:180px">
            <input type="checkbox" ${it.selected ? 'checked' : ''} onchange="toggleUniversalIntakeItemSelected('${esc(it.id)}', this.checked)" />
            <div>
              <div style="font-weight:700;word-break:break-word">${esc(it.name)}</div>
              <div class="small muted">${uiFmtSize(it.size)} · ${esc(it.reason)}</div>
            </div>
          </label>
          <div class="row center" style="gap:6px">
            <span class="pill ${confCls}" style="font-size:11px">${it.isDuplicate ? 'Trùng' : `${it.confidence}%`}</span>
            <button type="button" class="btn sm ghost" onclick="removeUniversalIntakeItem('${esc(it.id)}')" title="Bỏ tệp này">✕</button>
          </div>
        </div>
        ${pauseHtml}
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
      if (it.fingerprint) {
        recordIntakeFingerprint({
          fp: it.fingerprint,
          fileName: it.name,
          type: it.type
        });
      }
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
 * Thanh "Việc Cần Làm Ngay" trên Tab 0 (Bảng điều hành) — kèm nút mở nhanh Nhật ký Tự động (Hoàn tác 1 chạm).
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
  const activeAutoLogs = loadAutoIntakeLogs().filter(x => !x.undone).length;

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
        <button type="button" class="btn sm ${activeAutoLogs ? 'teal' : 'ghost'}" onclick="openAutoIntakeLogModal()" title="Xem Nhật ký Tự động & Hoàn tác 1 chạm theo từng file">
          📜 Nhật ký tự động${activeAutoLogs ? ` (${activeAutoLogs})` : ''}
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
