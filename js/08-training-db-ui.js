const LIB_SOURCES = {
  XLSX: [
    'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js',
    'https://cdn.jsdelivr.net/npm/xlsx@0.20.3/dist/xlsx.full.min.js'
  ],
  JSZip: [
    'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',
    'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js'
  ],
  pdfjsLib: [
    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
    'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js'
  ],
  Tesseract: [
    'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js',
    'https://unpkg.com/tesseract.js@5.1.1/dist/tesseract.min.js'
  ]
};

const inFlightLibs = new Map();

function loadScriptTag(entry, timeoutMs = 12000) {
  const src = typeof entry === 'string' ? entry : (entry && entry.url);
  const integrity = typeof entry === 'object' && entry ? entry.integrity : '';
  return new Promise((resolve, reject) => {
    let settled = false;
    const s = document.createElement('script');
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      s.onload = null;
      s.onerror = null;
      s.remove();
      reject(new Error('Timeout: ' + src));
    }, timeoutMs);
    const done = (ok, err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (ok) resolve(src);
      else { s.remove(); reject(err); }
    };
    s.src = src;
    s.async = true;
    s.crossOrigin = 'anonymous';
    s.referrerPolicy = 'no-referrer';
    if (integrity) s.integrity = integrity;
    s.dataset.dynamicLib = '1';
    s.onload = () => done(true);
    s.onerror = () => done(false, new Error('Failed: ' + src));
    document.head.appendChild(s);
  });
}

function handleMissingLibAlert(libLabel) {
  let inIframe = false;
  try { inIframe = window.self !== window.top; } catch (_) { inIframe = true; }
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (offline && /tesseract/i.test(String(libLabel || ''))) {
    alert(`Không thể tải thư viện OCR ${libLabel} khi thiết bị đang ngoại tuyến (offline). Hãy kết nối mạng Internet ít nhất 1 lần để nạp bộ nhận diện chữ rồi thử lại.`);
    return;
  }
  if (inIframe) {
    if (confirm(`Khung Xem trước trực tuyến đang chặn tải thư viện ${libLabel} từ Internet.\n\nBấm OK để tải ngay tệp "quan-ly-ho-so-chkn-ocr-viet.html" về máy tính của bạn, sau đó mở file vừa tải bằng Chrome hoặc Edge để quét PDF Tiếng Việt đầy đủ 100%!`)) {
      downloadSelfHtml();
    }
  } else {
    alert(`Chưa tải được thư viện ${libLabel}. Hãy kiểm tra kết nối mạng Internet rồi thử lại.`);
  }
}

async function ensureLib(globalName) {
  if (window[globalName]) return window[globalName];
  if (inFlightLibs.has(globalName)) return inFlightLibs.get(globalName);
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (offline && globalName === 'Tesseract') {
    if (typeof showToast === 'function') {
      showToast('⚠️ Đang ngoại tuyến (offline) — cần kết nối mạng Internet để tải bộ OCR Tesseract lần đầu.', 'warn');
    }
    return null;
  }
  const loadPromise = (async () => {
    const entries = LIB_SOURCES[globalName] || [];
    for (const entry of entries) {
      const url = typeof entry === 'string' ? entry : entry.url;
      try {
        await loadScriptTag(entry, 12000);
        if (globalName === 'pdfjsLib' && window.pdfjsLib) {
          if (url.includes('jsdelivr.net')) {
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
          } else {
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
          }
        }
        if (window[globalName]) return window[globalName];
      } catch (_) {}
    }
    if (globalName === 'Tesseract' && !window[globalName] && typeof showToast === 'function') {
      showToast('⚠️ Chưa tải được bộ OCR Tesseract — vui lòng kiểm tra kết nối mạng Internet.', 'warn');
    }
    return window[globalName] || null;
  })();
  inFlightLibs.set(globalName, loadPromise);
  try {
    return await loadPromise;
  } finally {
    inFlightLibs.delete(globalName);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  // Nạp bất đồng bộ XLSX 0.20.3 ở nền (không chặn mở trang); giữ JSZip/pdfjsLib/Tesseract tải theo nhu cầu
  if (!window.XLSX) ensureLib('XLSX');
});

const BASE_COLUMNS = [
  { key: 'stt', label: 'STT', header: 'STT' },
  { key: 'mnv', label: 'MNV', header: 'MNV' },
  { key: 'hoTen', label: 'Họ và tên', header: 'Họ và tên' },
  { key: 'ngaySinh', label: 'Ngày sinh', header: 'Ngày sinh' },
  { key: 'noiO', label: 'Nơi ở hiện tại', header: 'Nơi ở hiện tại' },
  { key: 'queQuan', label: 'Quê quán', header: 'Quê quán' },
  { key: 'chucVu', label: 'Chức vụ', header: 'Chức vụ' },
  { key: 'donVi', label: 'Đơn vị công tác', header: 'Đơn vị công tác' },
  { key: 'cccd', label: 'Số CCCD', header: 'Số CCCD' },
  { key: 'ngayCap', label: 'Ngày cấp CCCD', header: 'Ngày cấp CCCD' },
  { key: 'sdt', label: 'Số điện thoại', header: 'Số điện thoại' },
  { key: 'email', label: 'Email', header: 'Email' }
];

const EXTRA_COLUMNS = [
  { key: 'sectionGroup', label: 'Phân tầng / Nhóm chính (theo file)' },
  { key: 'sectionSub', label: 'Nhóm phụ / Trạm (Tầng 2)' },
  { key: 'toTruc', label: 'Tổ trực / Kíp' },
  { key: 'noiSinh', label: 'Nơi sinh (theo hồ sơ ĐT)' },
  { key: 'trinhDoChuyenMon', label: 'Trình độ chuyên môn' },
  { key: 'giayPhepKTVHTB', label: 'Giấy phép, năng định KTVHTB' },
  { key: 'ngoaiNguTinHoc', label: 'Trình độ ngoại ngữ / Tin học' }
];

const HR_RANK_LABELS = {
  1: '1. Ban Chỉ huy Đội',
  2: '2. Tổ trưởng / Kíp trưởng',
  3: '3. Nhân viên Lái xe chữa cháy',
  4: '4. Nhân viên Khẩn nguy cứu hỏa',
  5: '5. Khối Hành chính / Bộ phận khác'
};

function classifyHrRoleTier(title, sectionHint = '') {
  const s = norm(`${title || ''} ${sectionHint || ''}`);
  if (/(doi truong|doi pho|pho doi|pdt|ban chi huy|lanh dao|truong phong|pho phong)/.test(s)) return 1;
  if (/(to truong|kip truong|ca truong|to pho)/.test(s)) return 2;
  if (/(lai xe|tai xe|van hanh xe)/.test(s)) return 3;
  if (/(hanh chinh|van thu|ke toan|tong hop)/.test(s)) return 5;
  return 4;
}

function extractTeamLabel(text) {
  const s = String(text || '').trim();
  if (!s) return '';
  const m = s.match(/(?:tổ(?:\s*(?:trực|cứu\s*hỏa(?:\s*khẩn\s*nguy)?|khẩn\s*nguy(?:\s*cứu\s*hỏa)?|chkn))?|kíp(?:\s*trực)?|ca(?:\s*trực)?)\s*(?:số\s*)?([1-4])\b/i);
  if (m) return `Tổ ${m[1]}`;
  if (/^\s*t\s*([1-4])\s*$/i.test(s)) return `Tổ ${s.match(/([1-4])/)[1]}`;
  if (/^\s*([1-4])\s*$/.test(s)) return `Tổ ${s.trim()}`;
  if (/(hành\s*chính|\bhc\b)/i.test(s)) return 'Hành chính';
  return '';
}

function extractStationLabel(text) {
  const s = String(text || '').trim();
  const m = s.match(/trạm\s*(?:số\s*)?([1-9])\b/i);
  return m ? `Trạm ${m[1]}` : '';
}

const DEFAULT_SUBJECTS = [
  { stt: 1, name: 'Lý thuyết chữa cháy sân bay (ĐK 3 năm)', cycle: 3 },
  { stt: 2, name: 'Thực hành chữa cháy sân bay (ĐK 3 năm)', cycle: 3 },
  { stt: 3, name: 'Kiến thức chung Hàng không dân dụng (ĐK 3 năm)', cycle: 3 },
  { stt: 4, name: 'An toàn vệ sinh lao động (ĐK 2 năm)', cycle: 2 },
  { stt: 5, name: 'Hàng hóa nguy hiểm - HNH (ĐK 2 năm)', cycle: 2 },
  { stt: 6, name: 'An toàn hàng không & An toàn sân đỗ (ĐK 3 năm)', cycle: 3 },
  { stt: 7, name: 'An ninh hàng không - AN KVHC (ĐK 3 năm)', cycle: 3 },
  { stt: 8, name: 'Điều khiển xe Ô tô thông thường (ĐK 3 năm)', cycle: 3 },
  { stt: 9, name: 'Điều khiển xe Chữa cháy (ĐK 3 năm)', cycle: 3 },
  { stt: 10, name: 'Hệ thống quản lý an toàn - SMS (ĐK 3 năm)', cycle: 3 },
  { stt: 11, name: 'Cứu hộ tàu bay - RESQTEC (ĐK 1 năm)', cycle: 1 },
  { stt: 12, name: 'Nghiệp vụ kiểm tra PCCC cơ sở - ĐH PCCC (5 năm)', cycle: 5 }
];

let subjectCatalog = [...DEFAULT_SUBJECTS];
let records = [];
let editingMnv = null;
let tempAvatarDataUrl = '';
let lastFilteredRecords = [];
let lastSheetTitle = 'BẢNG TỔNG HỢP THÔNG TIN CÁN BỘ, NHÂN VIÊN ĐỘI CỨU HỎA KHẨN NGUY';
let currentOcrMatches = [];
let lastScannedPages = [];
let hrViewMode = 'grouped';
let hrGroupBy = 'auto';
const hrCollapsedGroups = new Set();
const hrSelectedMnvs = new Set();
let lastDeletedHrBackup = null;

const DB_NAME = 'CHKN_Personnel_DB';
const STORE_STAFF = 'staff';
const STORE_META = 'meta';

function openDB() {
  return new Promise((resolve, reject) => {
    try {
      const req = indexedDB.open(DB_NAME, 2);
      req.onupgradeneeded = e => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_STAFF)) db.createObjectStore(STORE_STAFF, { keyPath: 'mnv' });
        if (!db.objectStoreNames.contains(STORE_META)) db.createObjectStore(STORE_META, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    } catch (err) {
      reject(err);
    }
  });
}

function extractCleanMnv(val) {
  const s = String(val || '').trim();
  const m = s.match(/\b(\d{4,6})\b/);
  if (m) return m[1].padStart(6, '0');
  return /^\d+$/.test(s) && s.length < 6 ? s.padStart(6, '0') : s;
}

function deduplicateRecords(rawList) {
  const uniqueSubs = [];
  const seenStt = new Set();
  for (const s of subjectCatalog) {
    if (!seenStt.has(s.stt)) {
      seenStt.add(s.stt);
      uniqueSubs.push(s);
    }
  }
  subjectCatalog = uniqueSubs.sort((a, b) => a.stt - b.stt);

  const mergedMap = new Map();
  let hadDuplicates = false;

  for (const raw of rawList) {
    const cleanId = extractCleanMnv(raw.mnv);
    if (!cleanId) continue;
    if (String(raw.mnv).trim() !== cleanId) hadDuplicates = true;

    const item = ensureRecordShape({ ...raw, mnv: cleanId });
    if (!mergedMap.has(cleanId)) {
      mergedMap.set(cleanId, item);
      continue;
    }

    hadDuplicates = true;
    const prev = mergedMap.get(cleanId);

    const isPrevAllCaps = prev.hoTen && prev.hoTen === prev.hoTen.toUpperCase();
    const isCurrAllCaps = item.hoTen && item.hoTen === item.hoTen.toUpperCase();
    if (isPrevAllCaps && !isCurrAllCaps && item.hoTen) prev.hoTen = item.hoTen;

    if (Number(item.stt) < Number(prev.stt || 999) && Number(item.stt) > 0) prev.stt = item.stt;

    const scalarKeys = [
      'ngaySinh', 'noiO', 'queQuan', 'chucVu', 'donVi',
      'cccd', 'ngayCap', 'sdt', 'email', 'noiSinh',
      'trinhDoChuyenMon', 'giayPhepKTVHTB', 'ngoaiNguTinHoc', 'avatar',
      'sectionGroup', 'sectionSub', 'toTruc', 'sourceFile'
    ];
    for (const k of scalarKeys) {
      const v1 = String(prev[k] || '').trim();
      const v2 = String(item[k] || '').trim();
      if (!v1 && v2) prev[k] = v2;
      else if (k === 'cccd' && v2.length === 12 && v1.length !== 12) prev[k] = v2;
    }
    if (item.extraFields && typeof item.extraFields === 'object') {
      prev.extraFields = { ...(prev.extraFields || {}), ...item.extraFields };
    }
    if (item.hierarchyOrder != null && prev.hierarchyOrder == null) prev.hierarchyOrder = item.hierarchyOrder;

    prev.trainings = subjectCatalog.map(sub => {
      const t1 = (prev.trainings || []).find(x => x.stt === sub.stt) || { stt: sub.stt, chuyenDe: sub.name, namHoc: '*Chưa đào tạo*', daoTaoLai: '*Chưa đào tạo*', canCu: '*Chưa đào tạo*' };
      const t2 = (item.trainings || []).find(x => x.stt === sub.stt) || { stt: sub.stt, chuyenDe: sub.name, namHoc: '*Chưa đào tạo*', daoTaoLai: '*Chưa đào tạo*', canCu: '*Chưa đào tạo*' };
      const u1 = norm(t1.namHoc).includes('chua dao tao') || !t1.namHoc;
      const u2 = norm(t2.namHoc).includes('chua dao tao') || !t2.namHoc;
      if (u1 && !u2) return t2;
      if (!u1 && u2) return t1;
      if (!u1 && !u2) {
        const extractYr = v => { const m = String(v || '').match(/\b(19|20)\d{2}\b/); return m ? Number(m[0]) : (Number(v) || 0); };
        const y1 = extractYr(t1.namHoc), y2 = extractYr(t2.namHoc);
        return (y2 > y1) || (y2 === y1 && String(t2.canCu || '').length >= String(t1.canCu || '').length) ? t2 : t1;
      }
      return t1;
    });
  }

  return {
    list: Array.from(mergedMap.values()).sort((a, b) => {
      const hoA = a.hierarchyOrder != null ? Number(a.hierarchyOrder) : 999999;
      const hoB = b.hierarchyOrder != null ? Number(b.hierarchyOrder) : 999999;
      if (hoA !== hoB) return hoA - hoB;
      return Number(a.stt || 999) - Number(b.stt || 999);
    }),
    hadDuplicates
  };
}

async function loadFromDB() {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const closeDb = () => { try { db.close(); } catch (_) {} };
      const tx = db.transaction([STORE_STAFF, STORE_META], 'readonly');
      const metaReq = tx.objectStore(STORE_META).get('subjectCatalog');
      const titleReq = tx.objectStore(STORE_META).get('lastSheetTitle');
      const ocrReq = tx.objectStore(STORE_META).get('lastOcrSession');
      const staffReq = tx.objectStore(STORE_STAFF).getAll();
      tx.oncomplete = async () => {
        closeDb();
        if (metaReq.result && Array.isArray(metaReq.result.items) && metaReq.result.items.length >= 1) {
          subjectCatalog = metaReq.result.items;
        } else {
          subjectCatalog = [...DEFAULT_SUBJECTS];
        }
        if (titleReq.result && titleReq.result.value) {
          lastSheetTitle = titleReq.result.value;
        }
        const { list, hadDuplicates } = deduplicateRecords(staffReq.result || []);
        records = list;
        if (hadDuplicates) {
          await saveAllToDB(records, { silentSync: true });
          markSynced(`Đã tự gộp hồ sơ trùng còn ${records.length} CBCNV chuẩn`);
        } else {
          refreshAllViews();
          if (records.length > 0) markSynced(`Đang lưu offline (${records.length} hồ sơ)`);
        }
        if (ocrReq.result && ocrReq.result.session && Array.isArray(ocrReq.result.session.pagesData) && ocrReq.result.session.pagesData.length) {
          restoreOcrSession(ocrReq.result.session, true);
        }
        resolve();
      };
      tx.onerror = () => { closeDb(); reject(tx.error); };
      tx.onabort = () => { closeDb(); reject(tx.error || new Error('IDB transaction aborted')); };
    });
  } catch (err) {
    refreshAllViews();
  }
}

async function saveAllToDB(list, opts = {}) {
  const fromRemote = !!(opts && opts.silentSync) || (typeof isApplyingRemoteDriveSync === 'function' && isApplyingRemoteDriveSync());
  const { list: cleanList } = deduplicateRecords(list);
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const closeDb = () => { try { db.close(); } catch (_) {} };
    const tx = db.transaction([STORE_STAFF, STORE_META], 'readwrite');
    const metaStore = tx.objectStore(STORE_META);
    metaStore.put({ id: 'subjectCatalog', items: subjectCatalog });
    metaStore.put({ id: 'lastSheetTitle', value: lastSheetTitle });
    const store = tx.objectStore(STORE_STAFF);
    const keepKeys = new Set(cleanList.map(item => item.mnv));
    if (typeof store.getAllKeys === 'function') {
      const keysReq = store.getAllKeys();
      keysReq.onsuccess = () => {
        const existing = Array.isArray(keysReq.result) ? keysReq.result : [];
        for (const k of existing) {
          if (!keepKeys.has(k)) store.delete(k);
        }
        cleanList.forEach(item => store.put(item));
      };
    } else {
      store.clear();
      cleanList.forEach(item => store.put(item));
    }
    tx.oncomplete = () => {
      closeDb();
      records = cleanList;
      refreshAllViews();
      if (!fromRemote && typeof notifyLocalDataChanged === 'function') {
        notifyLocalDataChanged('records');
      }
      resolve();
    };
    tx.onerror = () => { closeDb(); reject(tx.error); };
    tx.onabort = () => { closeDb(); reject(tx.error || new Error('IDB transaction aborted')); };
  });
}

function normalizeExcelDateStr(rawVal, headerHint = '') {
  const s = String(rawVal ?? '').trim();
  if (!s) return '';
  // ISO YYYY-MM-DD -> DD/MM/YYYY
  const isoM = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (isoM) {
    return `${String(isoM[3]).padStart(2, '0')}/${String(isoM[2]).padStart(2, '0')}/${isoM[1]}`;
  }
  // Kiểm tra Excel serial date (10000..70000 ~ năm 1927..2091), kể cả dạng có .0 như 45655.0
  const isDateHeader = !headerHint || /(ngay|sinh|cap|het\s*han|hieu\s*luc|tuyen|vao\s*dang|vao\s*doan|date|dob|thoi\s*han|ky\b)/i.test(
    String(headerHint).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd')
  );
  if (isDateHeader && /^\d{5}(?:\.\d+)?$/.test(s)) {
    const num = Number(s);
    if (num >= 10000 && num <= 70000) {
      const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(num) * 86400000);
      if (!isNaN(dt.getTime())) {
        const dd = String(dt.getUTCDate()).padStart(2, '0');
        const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
        const yy = dt.getUTCFullYear();
        return `${dd}/${mm}/${yy}`;
      }
    }
  }
  return s;
}

function ensureRecordShape(r) {
  const copy = { ...r };
  copy.mnv = extractCleanMnv(copy.mnv);
  copy.cccd = normalizeCccd(copy.cccd);
  if (copy.ngaySinh) copy.ngaySinh = normalizeExcelDateStr(copy.ngaySinh, 'ngaySinh');
  if (copy.ngayCap) copy.ngayCap = normalizeExcelDateStr(copy.ngayCap, 'ngayCap');
  copy.sectionGroup = String(copy.sectionGroup || '').trim();
  copy.sectionSub = String(copy.sectionSub || '').trim();
  copy.toTruc = String(copy.toTruc || '').trim() || extractTeamLabel(copy.sectionGroup) || extractTeamLabel(copy.sectionSub) || '';
  copy.roleTier = Number(copy.roleTier) || classifyHrRoleTier(copy.chucVu, `${copy.sectionGroup} ${copy.sectionSub}`);
  copy.extraFields = (copy.extraFields && typeof copy.extraFields === 'object' && !Array.isArray(copy.extraFields)) ? { ...copy.extraFields } : {};
  for (const [ek, ev] of Object.entries(copy.extraFields)) {
    if (ev !== undefined && ev !== null && ev !== '') {
      copy.extraFields[ek] = normalizeExcelDateStr(ev, ek);
    }
  }
  const existing = Array.isArray(copy.trainings) ? copy.trainings : [];
  copy.trainings = subjectCatalog.map(s => {
    const found = existing.find(x => Number(x.stt) === s.stt);
    return found
      ? { ...found, stt: s.stt, chuyenDe: s.name }
      : { stt: s.stt, chuyenDe: s.name, namHoc: '*Chưa đào tạo*', daoTaoLai: '*Chưa đào tạo*', canCu: '*Chưa đào tạo*' };
  });
  return copy;
}

function norm(str) {
  return String(str || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

function cleanForMatch(str) {
  return String(str || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  const dp = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = i - 1;
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = temp;
    }
  }
  return dp[n];
}

function normalizeCccd(val) {
  const digits = String(val || '').replace(/\s+/g, '');
  if (/^\d{11}$/.test(digits)) return '0' + digits;
  return String(val || '').trim();
}

function cleanDirtyDateStr(str) {
  return String(str || '').replace(/\s+00:00:00/g, '').trim();
}

function evaluateExpiry(rawDateStr) {
  const s = cleanDirtyDateStr(rawDateStr);
  const n = norm(s);
  if (!s || n.includes('khong dao tao') || n.includes('khong can') || n.includes('khong thoi han')) {
    return { status: 'na', label: 'Không áp dụng', date: null };
  }
  if (n.includes('chua dao tao') || n.includes('chua huan luyen') || n.includes('chua hoc')) {
    return { status: 'untrained', label: 'Chưa đào tạo', date: null };
  }

  const now = new Date();
  let targetDate = null;
  const dmy = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (dmy) {
    targetDate = new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
  } else {
    const ymd = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (ymd) targetDate = new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
    else {
      const my = s.match(/(\d{1,2})\/(\d{4})/);
      if (my) targetDate = new Date(Number(my[2]), Number(my[1]) - 1, 1);
      else {
        const yOnly = s.match(/\b(20\d{2})\b/);
        if (yOnly) {
          const yr = Number(yOnly[1]);
          if (yr < now.getFullYear()) return { status: 'expired', label: `Quá hạn (${yr})`, date: new Date(yr, 11, 31) };
          if (yr === now.getFullYear()) return { status: 'soon', label: `Đến hạn năm ${yr}`, date: new Date(yr, 11, 31) };
          return { status: 'valid', label: `Còn hạn (${yr})`, date: new Date(yr, 11, 31) };
        }
      }
    }
  }

  if (!targetDate || isNaN(targetDate.getTime())) return { status: 'na', label: s, date: null };
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const targetStart = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate());
  const diffDays = Math.ceil((targetStart - todayStart) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return { status: 'expired', label: `Quá hạn (${Math.abs(diffDays)} ngày)`, date: targetDate };
  if (diffDays <= 120) return { status: 'soon', label: `Sắp hết hạn (${diffDays} ngày)`, date: targetDate };
  return { status: 'valid', label: 'Còn hạn', date: targetDate };
}

function evaluateTrainingItem(t) {
  if (!t) return { status: 'untrained', trained: false, label: 'Chưa học', date: null };
  const nNam = norm(t.namHoc || '');
  const nDt = norm(t.daoTaoLai || '');
  const nCc = norm(t.canCu || '');

  if (nNam.includes('khong dao tao') || nDt.includes('khong dao tao') ||
      nNam.includes('khong can') || nDt.includes('khong can') ||
      nNam.includes('mien') || nDt.includes('mien')) {
    return { status: 'na', trained: false, label: 'Không yêu cầu', date: null };
  }
  if (nNam.includes('chua dao tao') || nNam.includes('chua huan luyen') || nNam.includes('chua hoc') ||
      nDt.includes('chua dao tao') || nDt.includes('chua huan luyen') || nDt.includes('chua hoc')) {
    return { status: 'untrained', trained: false, label: 'Chưa học', date: null };
  }
  const hasTrainedEvidence = /\b20\d{2}\b/.test(nNam) || /\b(da hoc|dat|hoan thanh|co chung chi|icao)\b/.test(nNam) ||
    (/\b20\d{2}\b/.test(nDt)) || (nCc && !nCc.includes('chua ') && !nCc.includes('khong '));

  const ev = evaluateExpiry(t.daoTaoLai);
  if (ev.status === 'expired' || ev.status === 'soon' || ev.status === 'valid') {
    return { ...ev, trained: true };
  }
  if (hasTrainedEvidence) {
    return { status: 'valid', trained: true, label: t.namHoc ? `Đã học (${t.namHoc})` : 'Đã học', date: null };
  }
  return { status: 'untrained', trained: false, label: 'Chưa học', date: null };
}

function summarizeTrainingStats(r) {
  let trained = 0, valid = 0, expired = 0, soon = 0, untrained = 0, na = 0;
  (r.trainings || []).forEach(t => {
    const ev = evaluateTrainingItem(t);
    if (ev.trained) trained++;
    if (ev.status === 'valid') valid++;
    else if (ev.status === 'expired') expired++;
    else if (ev.status === 'soon') soon++;
    else if (ev.status === 'untrained') untrained++;
    else na++;
  });
  const required = valid + soon + expired + untrained;
  return { trained, valid, expired, soon, untrained, na, required };
}

function shortSubjectLabel(name, stt) {
  const n = norm(name || '');
  if (n.includes('ly thuyet chua chay')) return 'Lý thuyết CC';
  if (n.includes('thuc hanh chua chay')) return 'Thực hành CC';
  if (n.includes('kien thuc chung') || n.includes('ktchkdd')) return 'KTCHKDD';
  if (n.includes('an toan ve sinh') || n.includes('atvsld')) return 'ATVSLĐ';
  if (n.includes('hang hoa nguy hiem') || n.includes('hnh')) return 'HNH';
  if (n.includes('an toan hang khong') || n.includes('san do') || n.includes('athk')) return 'ATHK/Sân đỗ';
  if (n.includes('an ninh hang khong') || n.includes('kvhc')) return 'ANHK';
  if (n.includes('xe o to')) return 'Xe Ô tô';
  if (n.includes('xe chua chay')) return 'Xe Chữa cháy';
  if (n.includes('quan ly an toan') || n.includes('sms')) return 'SMS';
  if (n.includes('resqtec') || n.includes('cuu ho tau bay')) return 'RESQTEC';
  if (n.includes('kiem tra pccc') || n.includes('dh pccc')) return 'PCCC cơ sở';
  const cleaned = String(name || `Môn ${stt}`).replace(/\([^)]*\)/g, '').trim();
  return cleaned.length > 18 ? cleaned.slice(0, 17) + '…' : cleaned;
}

function matchSubjectCatalogEntry(subName, fallbackStt = 0) {
  const cleanName = String(subName || '').replace(/\s+/g, ' ').trim();
  const nName = norm(cleanName).replace(/\([^)]*\)/g, '').trim();
  if (nName) {
    // 1. Khớp chính xác hoặc bao hàm tên cốt lõi
    const hit = subjectCatalog.find(s => {
      const sn = norm(s.name).replace(/\([^)]*\)/g, '').trim();
      return sn === nName || (sn.length >= 6 && (nName.includes(sn) || sn.includes(nName)));
    });
    if (hit) return hit;
    // 2. Khớp theo từ khóa đặc thù
    const kwMap = [
      [1, /ly thuyet chua chay/],
      [2, /thuc hanh chua chay/],
      [3, /kien thuc chung|ktchkdd/],
      [4, /an toan ve sinh|atvsld/],
      [5, /hang hoa nguy hiem|\bhnh\b/],
      [6, /an toan hang khong|an toan san do|\bathk\b/],
      [7, /an ninh hang khong|an kvhc/],
      [8, /xe o to/],
      [9, /xe chua chay/],
      [10, /quan ly an toan|\bsms\b/],
      [11, /resqtec|cuu ho tau bay/],
      [12, /kiem tra pccc|dh pccc/]
    ];
    for (const [sttId, rx] of kwMap) {
      if (rx.test(nName)) {
        const byKw = subjectCatalog.find(s => s.stt === sttId);
        if (byKw) return byKw;
      }
    }
  }
  if (fallbackStt >= 1) {
    const byStt = subjectCatalog.find(s => s.stt === fallbackStt);
    if (byStt && (!cleanName || norm(byStt.name).includes(nName.slice(0, 8)))) return byStt;
  }
  // Chuyên đề mới hoàn toàn -> tự động bổ sung vào subjectCatalog
  const nextStt = fallbackStt >= 1 && !subjectCatalog.some(s => s.stt === fallbackStt)
    ? fallbackStt
    : (subjectCatalog.reduce((m, s) => Math.max(m, s.stt), 0) + 1);
  const cycMatch = cleanName.match(/(\d+)\s*năm/i);
  const created = { stt: nextStt, name: cleanName || `Chuyên đề ${nextStt}`, cycle: cycMatch ? Number(cycMatch[1]) : 3 };
  subjectCatalog.push(created);
  subjectCatalog.sort((a, b) => a.stt - b.stt);
  return created;
}

function populateHrSubjectFilter() {
  const sel = document.getElementById('selHrSubjectFilter');
  if (!sel) return;
  const curVal = sel.value || 'all';
  const opts = [`<option value="all">Tất cả chuyên đề (${subjectCatalog.length} môn)</option>`];
  for (const s of subjectCatalog) {
    let trCnt = 0, unCnt = 0, expCnt = 0;
    records.forEach(r => {
      const t = (r.trainings || []).find(x => x.stt === s.stt);
      const ev = evaluateTrainingItem(t);
      if (ev.trained) trCnt++;
      if (ev.status === 'untrained') unCnt++;
      if (ev.status === 'expired') expCnt++;
    });
    const statTxt = records.length
      ? ` — Đã học: ${trCnt}${expCnt ? ` | Hết hạn: ${expCnt}` : ''}${unCnt ? ` | Chưa học: ${unCnt}` : ''}`
      : '';
    opts.push(`<option value="${s.stt}">${s.stt}. ${esc(shortSubjectLabel(s.name, s.stt))}${esc(statTxt)}</option>`);
  }
  sel.innerHTML = opts.join('');
  if (Array.from(sel.options || []).some(o => o.value === curVal)) sel.value = curVal;
  else sel.value = 'all';
}

function filterHrBySubject(stt, status = 'all') {
  const selS = document.getElementById('selHrSubjectFilter');
  const selT = document.getElementById('selHrTrainStatus');
  if (selS) selS.value = String(stt);
  if (selT) selT.value = status;
  renderMainTable();
}

function resetHrTrainFilter() {
  const selS = document.getElementById('selHrSubjectFilter');
  const selT = document.getElementById('selHrTrainStatus');
  if (selS) selS.value = 'all';
  if (selT) selT.value = 'all';
  renderMainTable();
}

// switchTab được hợp nhất vào bộ điều hướng chung của ứng dụng

function markDirty(msg) {
  const badge = document.getElementById('syncBadge');
  if (badge) { badge.textContent = msg; badge.className = 'badge warn'; }
  const saveBtn = document.getElementById('btnHeaderSaveJson');
  if (saveBtn) {
    saveBtn.classList.add('dirty');
    saveBtn.innerHTML = '<svg class="ico" aria-hidden="true"><use href="#i-download"/></svg>Xuất sao lưu JSON ●';
  }
}

function markSynced(msg) {
  const badge = document.getElementById('syncBadge');
  if (badge) { badge.textContent = msg; badge.className = 'badge ok'; }
  const saveBtn = document.getElementById('btnHeaderSaveJson');
  if (saveBtn) {
    saveBtn.classList.remove('dirty');
    saveBtn.innerHTML = '<svg class="ico" aria-hidden="true"><use href="#i-download"/></svg>Xuất sao lưu JSON (Ctrl+S)';
  }
}

function refreshAllViews() {
  document.getElementById('countBadge').textContent = `${records.length} hồ sơ`;
  document.getElementById('subjectBadge').textContent = `${subjectCatalog.length} chuyên đề`;
  document.getElementById('thTrainingCol').textContent = `Tình trạng & ${subjectCatalog.length} môn ĐT`;
  const rdg = document.getElementById('bdgRadar');
  if (rdg) {
    let expCnt = 0, soonCnt = 0;
    records.forEach(r => { const st = summarizeTrainingStats(r); expCnt += st.expired; soonCnt += st.soon; });
    rdg.textContent = expCnt ? `${expCnt} quá hạn` : (soonCnt ? `${soonCnt} sắp hạn` : 'Ổn');
  }
  populateHrSubjectFilter();
  initBatchSubjects();
  renderMainTable();
  renderBatchTable();
  populateManualAddSelect();
  if (typeof renderDashboardTab === 'function') renderDashboardTab();
  if (typeof renderStorageTierStats === 'function') renderStorageTierStats();
  if (typeof renderTrainingUpdateHistory === 'function') renderTrainingUpdateHistory();
}

function setHrTableView(mode) {
  hrViewMode = (mode === 'flat' || mode === 'cards') ? mode : 'grouped';
  const bG = document.getElementById('btnHrViewGrouped');
  const bF = document.getElementById('btnHrViewFlat');
  const bC = document.getElementById('btnHrViewCards');
  if (bG) bG.setAttribute('aria-pressed', String(hrViewMode === 'grouped'));
  if (bF) bF.setAttribute('aria-pressed', String(hrViewMode === 'flat'));
  if (bC) bC.setAttribute('aria-pressed', String(hrViewMode === 'cards'));
  const sel = document.getElementById('selHrGroupBy');
  const bEx = document.getElementById('btnHrExpandAll');
  const bCo = document.getElementById('btnHrCollapseAll');
  if (sel) sel.hidden = hrViewMode !== 'grouped';
  if (bEx) bEx.hidden = hrViewMode !== 'grouped';
  if (bCo) bCo.hidden = hrViewMode !== 'grouped';
  renderMainTable();
}

function filterHrByStatus(statusKey) {
  const subSel = document.getElementById('selHrSubjectFilter');
  const stSel = document.getElementById('selHrTrainStatus');
  if (subSel) subSel.value = 'all';
  if (stSel) stSel.value = statusKey || 'all';
  renderMainTable();
}

function openHrCardCvByMnv(mnv) {
  const hit = records.find(r => r.mnv === mnv);
  if (hit && typeof openCvCanvasPreviewModal === 'function') {
    openCvCanvasPreviewModal([hit], hit.hoTen || '');
  }
}

function onHrGroupByChange() {
  const sel = document.getElementById('selHrGroupBy');
  hrGroupBy = sel ? sel.value : 'auto';
  hrCollapsedGroups.clear();
  renderMainTable();
}

function toggleHrGroup(groupKey) {
  if (hrCollapsedGroups.has(groupKey)) hrCollapsedGroups.delete(groupKey);
  else hrCollapsedGroups.add(groupKey);
  renderMainTable();
}

function toggleAllHrGroups(collapse) {
  hrCollapsedGroups.clear();
  if (collapse) {
    records.forEach(r => hrCollapsedGroups.add(resolveRecordGroup(r, hrGroupBy)));
  }
  renderMainTable();
}

function resolveRecordGroup(r, mode) {
  if (mode === 'team') {
    if (r.toTruc) return r.toTruc;
    const fromSec = extractTeamLabel(r.sectionGroup) || extractTeamLabel(r.sectionSub);
    if (fromSec) return fromSec;
    return r.roleTier === 1 ? 'Ban Chỉ huy Đội' : 'Chưa phân Tổ';
  }
  if (mode === 'rank') {
    return HR_RANK_LABELS[r.roleTier || classifyHrRoleTier(r.chucVu)] || HR_RANK_LABELS[4];
  }
  if (mode === 'donVi') {
    return String(r.donVi || 'Đội CHKN').trim();
  }
  // mode === 'auto': ưu tiên đúng phân tầng bóc tách từ file nạp lên; nếu file không chia tầng sẵn:
  // dùng Tổ trực khi >= 40% nhân sự có Tổ, ngược lại tự phân tầng sạch theo Cấp bậc (1. Ban Chỉ huy -> 2. Tổ trưởng -> 3. Lái xe -> 4. NV CHKN)
  if (r.sectionGroup) return r.sectionGroup;
  const teamRatio = records.length ? records.filter(x => x.toTruc).length / records.length : 0;
  if (teamRatio >= 0.4 && r.toTruc) return r.toTruc;
  return HR_RANK_LABELS[r.roleTier || classifyHrRoleTier(r.chucVu)] || HR_RANK_LABELS[4];
}

function getFilteredHrRecords() {
  const q = norm(document.getElementById('inpSearchHrTable')?.value || '');
  const subFilter = document.getElementById('selHrSubjectFilter')?.value || 'all';
  const stFilter = document.getElementById('selHrTrainStatus')?.value || 'all';
  const btnReset = document.getElementById('btnHrResetTrainFilter');
  if (btnReset) btnReset.hidden = (subFilter === 'all' && stFilter === 'all');

  return records.filter(r => {
    if (subFilter !== 'all') {
      const sttNum = Number(subFilter);
      const t = (r.trainings || []).find(x => x.stt === sttNum);
      const ev = evaluateTrainingItem(t);
      if (stFilter === 'trained' && !ev.trained) return false;
      else if (stFilter !== 'all' && stFilter !== 'trained' && ev.status !== stFilter) return false;
    } else if (stFilter !== 'all') {
      const list = r.trainings || [];
      const matchesStatus = list.some(t => {
        const ev = evaluateTrainingItem(t);
        return stFilter === 'trained' ? ev.trained : ev.status === stFilter;
      });
      if (!matchesStatus) return false;
    }

    if (!q) return true;
    const extraTxt = Object.entries(r.extraFields || {}).map(([k, v]) => `${k} ${v}`).join(' ');
    const trainTxt = (r.trainings || [])
      .filter(t => evaluateTrainingItem(t).trained)
      .map(t => `${t.chuyenDe} ${shortSubjectLabel(t.chuyenDe, t.stt)} ${t.namHoc} ${t.daoTaoLai} ${t.canCu}`)
      .join(' ');
    return norm(`${r.stt} ${r.mnv} ${r.hoTen} ${r.chucVu} ${r.donVi} ${r.sectionGroup} ${r.sectionSub} ${r.toTruc} ${r.cccd} ${r.sdt} ${r.trinhDoChuyenMon} ${r.giayPhepKTVHTB} ${extraTxt} ${trainTxt}`).includes(q);
  });
}

function pruneHrSelection() {
  const valid = new Set(records.map(r => r.mnv));
  for (const id of Array.from(hrSelectedMnvs)) {
    if (!valid.has(id)) hrSelectedMnvs.delete(id);
  }
}

function toggleHrDrawer(which) {
  const map = {
    import: { panel: 'hrDrawerImport', btn: 'btnHrToggleImport' },
    export: { panel: 'hrDrawerExport', btn: 'btnHrToggleExport' },
    filter: { panel: 'hrTrainBar', btn: 'btnHrToggleFilter' }
  };
  const target = map[which];
  if (!target) return;
  const el = document.getElementById(target.panel);
  if (!el) return;
  const willOpen = el.hidden;
  Object.entries(map).forEach(([k, info]) => {
    const p = document.getElementById(info.panel);
    const b = document.getElementById(info.btn);
    const open = (k === which) ? willOpen : false;
    if (p) p.hidden = !open;
    if (b) b.setAttribute('aria-expanded', String(open));
  });
}

function updateHrBulkBar(filteredList = null) {
  pruneHrSelection();
  const visible = filteredList || getFilteredHrRecords();
  const selCount = hrSelectedMnvs.size;
  const totalCount = records.length;

  const bar = document.getElementById('hrBulkBar');
  const info = document.getElementById('hrBulkInfo');
  const btnDel = document.getElementById('btnHrDeleteSelected');
  const btnKeep = document.getElementById('btnHrKeepSelected');
  const btnClearSel = document.getElementById('btnHrClearSel');
  const btnUndo = document.getElementById('btnHrUndoDelete');
  const btnClearAll = document.getElementById('btnHrClearAll');
  const chkAll = document.getElementById('chkHrSelectAll');

  const hasUndo = Boolean(typeof lastDeletedHrBackup !== 'undefined' && lastDeletedHrBackup);
  if (bar) {
    bar.classList.toggle('has-sel', selCount > 0);
    bar.hidden = selCount === 0 && !hasUndo;
  }
  if (info) {
    if (!totalCount) {
      info.innerHTML = 'Chưa có nhân sự nào trong bảng Hồ sơ.';
    } else if (selCount > 0) {
      const rem = totalCount - selCount;
      info.innerHTML = `<b style="color:var(--err)">Đã chọn ${selCount} / ${totalCount} nhân sự</b> <span class="muted">(nếu giữ lại sẽ loại bỏ ${rem} người còn lại)</span>`;
    } else {
      const visNote = visible.length !== totalCount ? ` (đang lọc ${visible.length})` : '';
      info.innerHTML = `Tổng <b>${totalCount}</b> nhân sự${visNote}`;
    }
  }
  const btnExpCv = document.getElementById('btnHrExportCvSel');
  const btnExpXlsx = document.getElementById('btnHrExportXlsxSel');
  const btnExpDocx = document.getElementById('btnHrExportDocxSel');
  if (btnExpCv) {
    btnExpCv.disabled = selCount === 0;
    btnExpCv.innerHTML = `<svg class="ico ico-sm" aria-hidden="true"><use href="#i-image"/></svg> Show CV (${selCount})`;
  }
  if (btnExpXlsx) {
    btnExpXlsx.disabled = selCount === 0;
    btnExpXlsx.innerHTML = `<svg class="ico ico-sm" aria-hidden="true"><use href="#i-chart"/></svg> Xuất Excel (${selCount})`;
  }
  if (btnExpDocx) {
    btnExpDocx.disabled = selCount === 0;
    btnExpDocx.innerHTML = `<svg class="ico ico-sm" aria-hidden="true"><use href="#i-file"/></svg> Word CV (${selCount})`;
  }
  if (btnDel) {
    btnDel.disabled = selCount === 0;
    btnDel.innerHTML = `<svg class="ico ico-sm" aria-hidden="true"><use href="#i-trash"/></svg> Xóa đã chọn (${selCount})`;
  }
  if (btnKeep) btnKeep.disabled = selCount === 0 || selCount === totalCount;
  if (btnClearSel) btnClearSel.disabled = selCount === 0;
  if (btnClearAll) btnClearAll.disabled = totalCount === 0;
  if (btnUndo) {
    btnUndo.hidden = !lastDeletedHrBackup;
    if (lastDeletedHrBackup) {
      btnUndo.innerHTML = `<svg class="ico ico-sm" aria-hidden="true"><use href="#i-refresh"/></svg> Hoàn tác (${esc(lastDeletedHrBackup.label)})`;
    }
  }
  if (chkAll) {
    const visSelCount = visible.filter(r => hrSelectedMnvs.has(r.mnv)).length;
    chkAll.disabled = visible.length === 0;
    chkAll.checked = visible.length > 0 && visSelCount === visible.length;
    chkAll.indeterminate = visSelCount > 0 && visSelCount < visible.length;
  }
}

function toggleHrRowSelect(mnv, checked) {
  if (!mnv) return;
  if (checked) hrSelectedMnvs.add(mnv);
  else hrSelectedMnvs.delete(mnv);
  renderMainTable();
}

function toggleSelectAllHrVisible(checked) {
  const visible = getFilteredHrRecords();
  for (const r of visible) {
    if (checked) hrSelectedMnvs.add(r.mnv);
    else hrSelectedMnvs.delete(r.mnv);
  }
  renderMainTable();
}

function toggleHrGroupSelect(groupKey, checked) {
  const visible = getFilteredHrRecords();
  for (const r of visible) {
    if (resolveRecordGroup(r, hrGroupBy) === groupKey) {
      if (checked) hrSelectedMnvs.add(r.mnv);
      else hrSelectedMnvs.delete(r.mnv);
    }
  }
  renderMainTable();
}

function clearHrSelection() {
  hrSelectedMnvs.clear();
  renderMainTable();
}

async function applyHrRecordRemoval(mnvSetToRemove, summaryLabel) {
  if (!mnvSetToRemove.size) return;
  lastDeletedHrBackup = {
    recordsSnapshot: records.map(r => JSON.parse(JSON.stringify(r))),
    label: summaryLabel
  };
  const remaining = records.filter(r => !mnvSetToRemove.has(r.mnv));
  mnvSetToRemove.forEach(id => hrSelectedMnvs.delete(id));
  await saveAllToDB(remaining);
  markDirty(`Đã xóa ${mnvSetToRemove.size} nhân sự (${remaining.length} còn lại)`);
  if (typeof showToast === 'function') {
    showToast(`Đã xóa ${mnvSetToRemove.size} nhân sự (còn ${remaining.length} hồ sơ). Có thể bấm "↩️ Hoàn tác" nếu cần.`);
  }
}

async function deleteHrRecord(mnv) {
  const rec = records.find(r => r.mnv === mnv);
  if (!rec) return;
  if (!confirm(`Xóa nhân sự "${rec.hoTen || rec.mnv}" (${rec.mnv}) khỏi bảng Hồ sơ?\n(Bạn vẫn có thể bấm nút "Hoàn tác xóa" nếu xóa nhầm.)`)) return;
  await applyHrRecordRemoval(new Set([mnv]), `xóa 1 người`);
}

async function deleteHrGroup(groupKey) {
  const targets = records.filter(r => resolveRecordGroup(r, hrGroupBy) === groupKey);
  if (!targets.length) return;
  if (!confirm(`Xóa toàn bộ ${targets.length} nhân sự thuộc tầng/nhóm "${groupKey}"?\n(Bạn có thể bấm "Hoàn tác xóa" để khôi phục nếu cần.)`)) return;
  await applyHrRecordRemoval(new Set(targets.map(r => r.mnv)), `xóa tầng ${targets.length} người`);
}

async function deleteSelectedHrRecords() {
  pruneHrSelection();
  if (!hrSelectedMnvs.size) return;
  const cnt = hrSelectedMnvs.size;
  if (!confirm(`Xóa ${cnt} nhân sự đã tích chọn khỏi bảng Hồ sơ (còn lại ${records.length - cnt} nhân sự)?`)) return;
  await applyHrRecordRemoval(new Set(hrSelectedMnvs), `xóa ${cnt} người`);
}

async function keepOnlySelectedHrRecords() {
  pruneHrSelection();
  if (!hrSelectedMnvs.size) return;
  const toRemove = records.filter(r => !hrSelectedMnvs.has(r.mnv));
  if (!toRemove.length) return;
  if (!confirm(`Chỉ giữ lại ${hrSelectedMnvs.size} nhân sự đã tích chọn và XÓA ${toRemove.length} nhân sự còn lại?`)) return;
  await applyHrRecordRemoval(new Set(toRemove.map(r => r.mnv)), `giữ ${hrSelectedMnvs.size} / xóa ${toRemove.length}`);
  hrSelectedMnvs.clear();
  renderMainTable();
}

async function clearAllHrRecords() {
  if (!records.length) return;
  if (!confirm(`Xóa toàn bộ ${records.length} nhân sự khỏi bảng Hồ sơ này?\n(Dữ liệu bên Lịch trực Tab 1 không bị ảnh hưởng, và bạn có thể bấm "Hoàn tác xóa" ngay sau đó.)`)) return;
  await applyHrRecordRemoval(new Set(records.map(r => r.mnv)), `xóa hết ${records.length} người`);
}

async function undoLastHrDelete() {
  if (!lastDeletedHrBackup || !Array.isArray(lastDeletedHrBackup.recordsSnapshot)) return;
  const restored = lastDeletedHrBackup.recordsSnapshot;
  lastDeletedHrBackup = null;
  hrSelectedMnvs.clear();
  await saveAllToDB(restored);
  markDirty(`Đã khôi phục lại ${restored.length} hồ sơ`);
  if (typeof showToast === 'function') showToast(`Đã hoàn tác và khôi phục lại đủ ${restored.length} hồ sơ!`);
}

async function deleteEditingModalRecord() {
  if (!editingMnv) return;
  const targetMnv = editingMnv;
  const rec = records.find(r => r.mnv === targetMnv);
  if (!rec) return;
  if (!confirm(`Xóa vĩnh viễn hồ sơ của "${rec.hoTen || rec.mnv}" (${rec.mnv})?`)) return;
  closeEditModal();
  await applyHrRecordRemoval(new Set([targetMnv]), `xóa 1 người`);
}

function renderHrStaffRow(r) {
  const st = summarizeTrainingStats(r);
  const subFilter = document.getElementById('selHrSubjectFilter')?.value || 'all';
  const showChips = document.getElementById('chkHrShowSubjectChips')?.checked !== false;

  const badges = [];
  if (st.required > 0) {
    badges.push(`<span class="pill ${st.trained === st.required && !st.expired ? 'valid' : 'teal'}" title="Đã đào tạo ${st.trained} trên ${st.required} môn bắt buộc${st.na ? ` (${st.na} môn miễn)` : ''}">Đã học ${st.trained}/${st.required}</span>`);
  }
  if (st.expired) badges.push(`<span class="pill expired">${st.expired} quá hạn</span>`);
  if (st.soon) badges.push(`<span class="pill soon">${st.soon} sắp hạn</span>`);
  if (st.untrained) badges.push(`<span class="pill none">${st.untrained} chưa học</span>`);
  if (!st.required && !st.na) badges.push('<span class="pill none">Chưa có dữ liệu ĐT</span>');

  let trainingDetailHtml = '';
  if (subFilter !== 'all') {
    const sttNum = Number(subFilter);
    const t = (r.trainings || []).find(x => x.stt === sttNum);
    const ev = evaluateTrainingItem(t);
    const subMeta = subjectCatalog.find(s => s.stt === sttNum);
    const sLabel = shortSubjectLabel(t?.chuyenDe || subMeta?.name || `Môn ${sttNum}`, sttNum);
    const icon = ev.status === 'valid' ? '✓' : (ev.status === 'soon' ? '!' : (ev.status === 'expired' ? '✕' : (ev.status === 'na' ? '—' : '○')));
    const yrInfo = t?.namHoc ? `Học: <b>${esc(t.namHoc)}</b>` : '';
    const dtInfo = t?.daoTaoLai ? ` · Hạn: <b>${esc(t.daoTaoLai)}</b>` : '';
    const ccInfo = t?.canCu && !norm(t.canCu).startsWith('chua ') && !norm(t.canCu).startsWith('khong ')
      ? `<div class="muted" style="font-size:10.5px;margin-top:2px">${esc(t.canCu)}</div>` : '';
    trainingDetailHtml = `<div class="tr-focus-box ${ev.status}">
      <div><b>${icon} ${esc(sLabel)}</b>: ${esc(ev.label)}</div>
      ${ev.trained ? `<div>${yrInfo}${dtInfo}</div>` : ''}
      ${ccInfo}
    </div>`;
  } else if (showChips && Array.isArray(r.trainings) && r.trainings.length) {
    const chips = r.trainings
      .map(t => {
        const ev = evaluateTrainingItem(t);
        if (ev.status === 'na') return '';
        const lbl = shortSubjectLabel(t.chuyenDe, t.stt);
        const icon = ev.status === 'valid' ? '✓' : (ev.status === 'soon' ? '!' : (ev.status === 'expired' ? '✕' : '○'));
        const tip = [
          `${t.stt}. ${t.chuyenDe}`,
          `Trạng thái: ${ev.label}`,
          t.namHoc ? `Năm học: ${t.namHoc}` : '',
          t.daoTaoLai ? `Đào tạo lại: ${t.daoTaoLai}` : '',
          t.canCu ? `Căn cứ: ${t.canCu}` : ''
        ].filter(Boolean).join('\n');
        return `<span class="tr-chip ${ev.status}" title="${esc(tip)}" onclick="filterHrBySubject(${t.stt})">${icon} ${esc(lbl)}${ev.trained && /\b20\d{2}\b/.test(t.namHoc || '') ? ` '${String(t.namHoc).match(/20(\d{2})/)[1]}` : ''}</span>`;
      })
      .filter(Boolean);
    if (chips.length) trainingDetailHtml = `<div class="tr-chips">${chips.join('')}</div>`;
  }

  const subTags = [];
  if (r.toTruc && hrGroupBy !== 'team' && r.toTruc !== r.sectionGroup) subTags.push(`<span class="sub-group-tag">${esc(r.toTruc)}</span>`);
  if (r.sectionSub) subTags.push(`<span class="sub-group-tag">${esc(r.sectionSub)}</span>`);

  const extraEntries = Object.entries(r.extraFields || {}).filter(([, v]) => String(v || '').trim());
  const extraHtml = extraEntries.length
    ? `<div class="extra-tags">${extraEntries.slice(0, 3).map(([k, v]) => `<span class="extra-tag" title="${esc(k)}: ${esc(v)}"><b>${esc(k)}:</b> ${esc(String(v).slice(0, 26))}${String(v).length > 26 ? '…' : ''}</span>`).join('')}${extraEntries.length > 3 ? `<span class="extra-tag">+${extraEntries.length - 3} mục</span>` : ''}</div>`
    : '';

  const avatarThumb = r.avatar && /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(String(r.avatar).trim())
    ? `<img class="hr-mini-avatar" src="${esc(r.avatar)}" alt="" loading="lazy" />`
    : '';

  const isSel = hrSelectedMnvs.has(r.mnv);
  return `<tr class="${isSel ? 'hr-row-selected' : ''}">
    <td class="hr-chk-col"><input type="checkbox" class="hr-row-chk" data-mnv="${esc(r.mnv)}" ${isSel ? 'checked' : ''} onchange="toggleHrRowSelect(this.dataset.mnv, this.checked)" aria-label="Chọn ${esc(r.hoTen || r.mnv)}" /></td>
    <td class="mono hr-col-stt">${esc(r.stt || '')}</td>
    <td class="mono">${esc(r.mnv || '')}</td>
    <td>
      <div class="hr-person-cell">
        ${avatarThumb}
        <div>
          <strong>${esc(r.hoTen || '')}</strong>
          ${r.ngaySinh ? `<br><span class="small muted">${esc(r.ngaySinh)}${r.noiSinh ? ` · ${esc(r.noiSinh)}` : ''}</span>` : ''}
          ${extraHtml}
        </div>
      </div>
    </td>
    <td>${esc(r.chucVu || '')}${subTags.length ? `<div style="margin-top:3px">${subTags.join('')}</div>` : ''}</td>
    <td style="font-size:0.78rem;">${esc(r.trinhDoChuyenMon || '') || '<span class="muted">Chưa nạp ĐT</span>'}${r.giayPhepKTVHTB ? `<br><span class="small muted">${esc(r.giayPhepKTVHTB)}</span>` : ''}</td>
    <td><div>${badges.join(' ')}</div>${trainingDetailHtml}</td>
    <td class="mono">${esc(r.cccd || '')}</td>
    <td class="mono">${r.sdt ? `<a class="qs-call-btn" href="tel:${esc(r.sdt.replace(/\s+/g,''))}" title="Gọi trực tiếp từ điện thoại"><svg class="ico ico-sm" aria-hidden="true"><use href="#i-phone"/></svg> ${esc(r.sdt)}</a>` : ''}</td>
    <td>
      <div class="hr-row-actions">
        <button type="button" class="btn sm" data-mnv="${esc(r.mnv)}" onclick="openEditModal(this.dataset.mnv)"><svg class="ico ico-sm" aria-hidden="true"><use href="#i-edit"/></svg> Sửa</button>
        <button type="button" class="btn sm danger" data-mnv="${esc(r.mnv)}" title="Xóa nhân sự này" aria-label="Xóa nhân sự" onclick="deleteHrRecord(this.dataset.mnv)"><svg class="ico ico-sm" aria-hidden="true"><use href="#i-trash"/></svg></button>
      </div>
    </td>
  </tr>`;
}

function renderHrCardItem(rawRec) {
  const r = ensureRecordShape(rawRec);
  const st = summarizeTrainingStats(r);
  const meta = typeof enrichRecordWithStaffMeta === 'function' ? enrichRecordWithStaffMeta(r) : { toTruc: r.toTruc || '', station: r.sectionSub || '', atv: '', teamNum: 0 };
  const tCls = meta.teamNum >= 1 && meta.teamNum <= 5 ? `t${meta.teamNum}` : 't0';
  const reqTotal = Math.max(1, st.valid + st.soon + st.expired + st.untrained);
  const passCount = st.valid + st.soon;
  const pct = Math.round((passCount / reqTotal) * 100);
  const progCls = st.expired > 0 ? 'has-exp' : (st.soon > 0 ? 'has-soon' : '');
  const checked = hrSelectedMnvs.has(r.mnv);
  const prettyName = typeof formatTitleCaseName === 'function' ? formatTitleCaseName(r.hoTen || '') : (r.hoTen || '');
  const parts = String(prettyName || 'NV').trim().split(/\s+/);
  const mono = ((parts[0]?.[0] || '') + (parts[parts.length - 1]?.[0] || '')).toUpperCase() || 'NV';
  const avatarHtml = (r.avatar && /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(String(r.avatar).trim()))
    ? `<img class="hr-pcard-av" src="${esc(r.avatar)}" alt="${esc(prettyName)}" />`
    : `<div class="hr-pcard-av av-badge ${tCls}">${esc(mono)}</div>`;

  const metaRows = [];
  if (r.ngaySinh || r.noiSinh) {
    metaRows.push(`<div class="hr-pcard-mi"><span class="hr-pcard-ml">Ngày sinh:</span> <b>${esc(r.ngaySinh || '—')}${r.noiSinh ? ` · ${esc(r.noiSinh)}` : ''}</b></div>`);
  }
  if (r.cccd) {
    metaRows.push(`<div class="hr-pcard-mi"><span class="hr-pcard-ml">CCCD:</span> <b class="mono">${esc(r.cccd)}</b></div>`);
  }
  if (r.sdt) {
    metaRows.push(`<div class="hr-pcard-mi"><span class="hr-pcard-ml">SĐT:</span> <a class="hr-pcard-tel" href="tel:${esc(r.sdt.replace(/\s+/g, ''))}">📞 ${esc(r.sdt)}</a></div>`);
  }
  if (r.trinhDoChuyenMon || r.giayPhepKTVHTB) {
    metaRows.push(`<div class="hr-pcard-mi"><span class="hr-pcard-ml">Trình độ:</span> <b>${esc([r.trinhDoChuyenMon, r.giayPhepKTVHTB].filter(Boolean).join(' · '))}</b></div>`);
  }

  const extraEntries = Object.entries(r.extraFields || {}).filter(([, v]) => String(v || '').trim());
  const extraHtml = extraEntries.length
    ? `<div class="hr-pcard-extras">
        ${extraEntries.slice(0, 4).map(([k, v]) => `<span class="extra-tag"><b>${esc(k)}:</b> ${esc(String(v).slice(0, 32))}${String(v).length > 32 ? '…' : ''}</span>`).join('')}
        ${extraEntries.length > 4 ? `<button type="button" class="extra-tag hr-pcard-more-btn" data-mnv="${esc(r.mnv)}" onclick="openHrQuickProfileModal(this.dataset.mnv)">+${extraEntries.length - 4} mục A–Z</button>` : ''}
      </div>`
    : '';

  return `<article class="hr-pcard${checked ? ' selected' : ''}">
    <div class="hr-pcard-top">
      <input type="checkbox" class="hr-pcard-chk" data-mnv="${esc(r.mnv)}" ${checked ? 'checked' : ''} onchange="toggleHrRowSelect(this.dataset.mnv, this.checked)" aria-label="Chọn ${esc(prettyName)}" />
      ${avatarHtml}
      <div class="hr-pcard-info">
        <div class="hr-pcard-name" style="cursor:pointer" data-mnv="${esc(r.mnv)}" onclick="openHrQuickProfileModal(this.dataset.mnv)" title="Bấm để xem đầy đủ Hồ sơ A–Z">${esc(prettyName || r.mnv || '')}</div>
        <div class="hr-pcard-role">${esc(r.chucVu || 'Nhân viên CHKN')}</div>
        <div class="hr-pcard-tags">
          <span class="pill" style="font-family:var(--mono)">${esc(extractCleanMnv(r.mnv) || '—')}</span>
          ${meta.toTruc ? `<span class="team-chip ${tCls}">${esc(meta.toTruc)}</span>` : ''}
          ${meta.station ? `<span class="pill">${esc(meta.station)}</span>` : ''}
          ${meta.atv ? `<span class="pill ac">ATVSV</span>` : ''}
        </div>
      </div>
    </div>
    ${metaRows.length ? `<div class="hr-pcard-meta">${metaRows.join('')}</div>` : ''}
    ${extraHtml}
    <div class="hr-pcard-prog">
      <div class="hr-pcard-prog-h">
        <span>Tiến độ đào tạo định kỳ</span>
        <b>${pct}% (${passCount}/${reqTotal})</b>
      </div>
      <div class="hr-pcard-prog-bar"><div class="hr-pcard-prog-fill ${progCls}" style="width:${pct}%"></div></div>
    </div>
    <div class="hr-pcard-stats">
      <span class="pill ok">✓ ${st.valid} đạt</span>
      ${st.soon ? `<span class="pill soon">! ${st.soon} sắp hạn</span>` : ''}
      ${st.expired ? `<span class="pill expired">✕ ${st.expired} quá hạn</span>` : ''}
      ${st.untrained ? `<span class="pill">○ ${st.untrained} chưa ĐT</span>` : ''}
    </div>
    <div class="hr-pcard-foot">
      <button type="button" class="btn sm primary" data-mnv="${esc(r.mnv)}" onclick="openHrQuickProfileModal(this.dataset.mnv)">Chi tiết A–Z</button>
      <button type="button" class="btn sm teal" data-mnv="${esc(r.mnv)}" onclick="openHrCardCvByMnv(this.dataset.mnv)">Ảnh CV 3×4</button>
      <button type="button" class="btn sm" data-mnv="${esc(r.mnv)}" onclick="openEditModal(this.dataset.mnv)">Sửa</button>
      <button type="button" class="btn sm danger" data-mnv="${esc(r.mnv)}" title="Xóa nhân sự này" aria-label="Xóa nhân sự" onclick="deleteHrRecord(this.dataset.mnv)"><svg class="ico ico-sm" aria-hidden="true"><use href="#i-trash"/></svg></button>
    </div>
  </article>`;
}

let hrLastWasMobile = typeof window !== 'undefined' ? window.innerWidth <= 768 : false;
if (typeof window !== 'undefined') {
  let hrResizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(hrResizeTimer);
    hrResizeTimer = setTimeout(() => {
      const nowMob = window.innerWidth <= 768;
      if (nowMob !== hrLastWasMobile) {
        hrLastWasMobile = nowMob;
        if (typeof renderMainTable === 'function') renderMainTable();
      }
    }, 180);
  });
}

function renderMainTable() {
  if (typeof renderInfoHubStats === 'function') renderInfoHubStats();
  const tbody = document.getElementById('tableBody');
  const tblWrap = document.getElementById('hrTrainingTableWrap');
  const cardsGrid = document.getElementById('hrCardsGrid');
  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;
  const useCards = hrViewMode === 'cards' || isMobile;
  if (tblWrap) tblWrap.hidden = useCards;
  if (cardsGrid) cardsGrid.hidden = !useCards;

  pruneHrSelection();
  if (!records.length) {
    const emptyBlock = `<div class="empty-state" style="grid-column:1/-1;border:0;background:transparent;padding:28px 16px">
      <div class="empty-state-ico"><svg class="ico ico-lg" aria-hidden="true"><use href="#i-folder"/></svg></div>
      <div class="empty-state-title">Chưa có hồ sơ nhân sự &amp; đào tạo</div>
      <div class="empty-state-desc">Nạp danh sách Word / Excel (.docx, .xlsx) để hệ thống tự động quét 12 chuyên đề và phân tầng nhân sự.</div>
      <div class="empty-state-act">
        <button type="button" class="btn teal sm" onclick="document.getElementById('smartRosterInput')?.click()">Nạp danh sách Word / Excel</button>
        <button type="button" class="btn sm" onclick="openEditModal()">+ Thêm nhân sự mới</button>
      </div>
    </div>`;
    if (tbody) tbody.innerHTML = `<tr><td colspan="10">${emptyBlock}</td></tr>`;
    if (cardsGrid) cardsGrid.innerHTML = emptyBlock;
    updateHrBulkBar([]);
    return;
  }

  const q = norm(document.getElementById('inpSearchHrTable')?.value || '');
  const filtered = getFilteredHrRecords();
  updateHrBulkBar(filtered);

  if (!filtered.length) {
    const noMatchBlock = `<div class="empty-state" style="grid-column:1/-1;border:0;background:transparent;padding:24px 16px">
      <div class="empty-state-ico"><svg class="ico ico-lg" aria-hidden="true"><use href="#i-search"/></svg></div>
      <div class="empty-state-title">Không tìm thấy nhân sự phù hợp</div>
      <div class="empty-state-desc">Thử xóa từ khóa tìm kiếm hoặc đặt lại bộ lọc chuyên đề / trạng thái hạn định.</div>
    </div>`;
    if (tbody) tbody.innerHTML = `<tr><td colspan="10">${noMatchBlock}</td></tr>`;
    if (cardsGrid) cardsGrid.innerHTML = noMatchBlock;
    return;
  }

  // Chế độ phẳng dạng thẻ (PC chọn Thẻ hồ sơ, hoặc Mobile chọn Bảng phẳng / Thẻ hồ sơ)
  if (useCards && hrViewMode !== 'grouped') {
    if (cardsGrid) cardsGrid.innerHTML = filtered.map(renderHrCardItem).join('');
    return;
  }

  if (!useCards && hrViewMode === 'flat') {
    tbody.innerHTML = filtered.map(renderHrStaffRow).join('');
    return;
  }

  // Chế độ phân tầng: giữ nguyên thứ tự xuất hiện các tầng theo file đã nạp (hoặc thứ tự bậc chức vụ)
  const groupsMap = new Map();
  for (const r of filtered) {
    const gKey = resolveRecordGroup(r, hrGroupBy);
    if (!groupsMap.has(gKey)) groupsMap.set(gKey, []);
    groupsMap.get(gKey).push(r);
  }
  let entries = Array.from(groupsMap.entries());
  const allNumberedRank = entries.every(([k]) => /^[1-5]\.\s/.test(k));
  if (hrGroupBy === 'rank' || hrGroupBy === 'team' || allNumberedRank) {
    entries.sort((a, b) => a[0].localeCompare(b[0], 'vi', { numeric: true }));
  }

  const htmlParts = [];
  for (const [gKey, list] of entries) {
    const collapsed = !q && hrCollapsedGroups.has(gKey);
    const grpSelCount = list.filter(r => hrSelectedMnvs.has(r.mnv)).length;
    const allGrpSel = list.length > 0 && grpSelCount === list.length;
    let gExp = 0, gSoon = 0;
    list.forEach(r => { const st = summarizeTrainingStats(r); if (st.expired) gExp++; else if (st.soon) gSoon++; });
    const statPills = [
      `<span class="pill teal">${list.length} nhân sự</span>`,
      grpSelCount ? `<span class="pill expired">Đã chọn ${grpSelCount}</span>` : '',
      gExp ? `<span class="pill expired">${gExp} quá hạn</span>` : '',
      gSoon ? `<span class="pill soon">${gSoon} sắp hạn</span>` : ''
    ].filter(Boolean).join(' ');

    if (useCards) {
      htmlParts.push(`<div class="hr-cards-grp-hdr ${collapsed ? 'collapsed' : ''}" data-gkey="${esc(gKey)}" onclick="toggleHrGroup(this.dataset.gkey)">
        <div class="group-hdr-inner">
          <span class="group-hdr-left">
            <input type="checkbox" class="hr-grp-chk" data-gkey="${esc(gKey)}" ${allGrpSel ? 'checked' : ''} title="Chọn / Bỏ chọn tất cả nhân sự trong tầng này" onclick="event.stopPropagation()" onchange="toggleHrGroupSelect(this.dataset.gkey, this.checked)" />
            <span class="group-chev">▾</span>
            <span>${esc(gKey)}</span>
          </span>
          <span class="row center" style="gap:5px;flex-wrap:wrap">
            ${statPills}
          </span>
        </div>
      </div>`);
      if (!collapsed) {
        for (const r of list) htmlParts.push(renderHrCardItem(r));
      }
      continue;
    }

    htmlParts.push(`<tr class="group-hdr-row ${collapsed ? 'collapsed' : ''}" data-gkey="${esc(gKey)}" onclick="toggleHrGroup(this.dataset.gkey)">
      <td colspan="10">
        <div class="group-hdr-inner">
          <span class="group-hdr-left">
            <input type="checkbox" class="hr-grp-chk" data-gkey="${esc(gKey)}" ${allGrpSel ? 'checked' : ''} title="Chọn / Bỏ chọn tất cả nhân sự trong tầng này" onclick="event.stopPropagation()" onchange="toggleHrGroupSelect(this.dataset.gkey, this.checked)" />
            <span class="group-chev">▾</span>
            <span>${esc(gKey)}</span>
          </span>
          <span class="row center" style="gap:6px">
            ${statPills}
            <button type="button" class="btn-grp-del" data-gkey="${esc(gKey)}" title="Xóa toàn bộ nhân sự trong tầng này" onclick="event.stopPropagation();deleteHrGroup(this.dataset.gkey)"><svg class="ico ico-sm" aria-hidden="true"><use href="#i-trash"/></svg> Xóa tầng</button>
          </span>
        </div>
      </td>
    </tr>`);

    if (!collapsed) {
      for (const r of list) htmlParts.push(renderHrStaffRow(r));
    }
  }
  if (useCards) {
    if (cardsGrid) cardsGrid.innerHTML = htmlParts.join('');
  } else {
    tbody.innerHTML = htmlParts.join('');
  }
}

