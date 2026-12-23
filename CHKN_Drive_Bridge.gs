/**
 * ============================================================================
 * CHKN_Drive_Bridge.gs — Cầu nối Google Drive & Hộp thư Quyết định Tự động
 * Dành cho Hệ thống Quản trị Đội Cứu Hỏa Khẩn Nguy (CHKN)
 * ----------------------------------------------------------------------------
 * HƯỚNG DẪN CÀI ĐẶT NHANH (3 PHÚT):
 * 1. Mở https://script.google.com -> bấm "Dự án mới" (New project), đặt tên: CHKN_Drive_Bridge
 * 2. Xóa toàn bộ mã mặc định và dán toàn bộ nội dung file này vào.
 * 3. Đổi SECRET_PIN bên dưới thành mã PIN riêng của bạn (VD: 'CHKN2026').
 * 4. (Khuyên bật để đọc PDF scan/Ảnh siêu chuẩn) Ở cột trái mục "Dịch vụ" (Services) -> bấm "+":
 *    chọn "Drive API" -> bấm "Thêm" (Add).
 * 5. Bấm "Triển khai" (Deploy) -> "Tùy chọn triển khai mới" (New deployment):
 *    - Loại: "Ứng dụng web" (Web app)
 *    - Thực thi dưới dạng: "Tôi" (Me)
 *    - Người có quyền truy cập: "Bất kỳ ai" (Anyone) [đã khóa chặt bằng SECRET_PIN]
 *    -> Bấm "Triển khai", cấp quyền Drive và copy đường link Web App dán vào Tab 9 trong App CHKN!
 * 6. (Tùy chọn tự quét ngầm) Cột trái -> "Trình kích hoạt" (Triggers) -> "Thêm trình kích hoạt":
 *    - Hàm: scanInboxTrigger | Nguồn: Theo thời gian | Mỗi 5 hoặc 10 phút -> Lưu.
 * ============================================================================
 */

const SECRET_PIN = 'CHKN2026'; // <-- ĐỔI MÃ PIN BÍ MẬT CỦA RIÊNG BẠN TẠI ĐÂY
const ROOT_FOLDER_NAME = 'CHKN_QuanTri_DuLieu';
const BRIDGE_VERSION = '2.7';

const SUBFOLDERS = {
  sync: '01_DongBo_HeThong',
  backup: '02_SaoLuu_DinhKy',
  schedExport: '03_Xuat_LichTruc_ChamCong',
  hrExport: '04_Xuat_HoSo_DaoTao',
  inbox: '05_HopThu_QuyetDinh_DaoTao',
  archiveRoot: '06_KhoTaiLieu_TuPhanLoai'
};

const ARCHIVE_SUBFOLDERS = {
  training_decision: 'QuyetDinh_DaoTao',
  leave_slip: 'Giay_NghiPhep',
  schedule: 'Lich_Truc',
  personal_info: 'ThongTin_CaNhan',
  equipment: 'ThietBi_PCCC',
  other: 'TaiLieu_Khac'
};

const CORE_FILENAME = 'CHKN_Core_Latest.json';
const CORE_PREV_FILENAME = 'CHKN_Core_Prev.json';
const MEDIA_FILENAME = 'CHKN_Media_Pack.json';
const TEMPLATE_FILENAME = 'CHKN_Template_Pack.json';
const INBOX_QUEUE_FILENAME = 'CHKN_Inbox_Queue.json';
const AUDIT_LOG_FILENAME = 'CHKN_Audit_Log.json';
const DEVICES_PROP_KEY = 'CHKN_DEVICES_V2';
const EMAIL_BACKUP_PROP_KEY = 'CHKN_EMAIL_BACKUP_CFG';
const RATE_FAIL_CACHE_KEY = 'CHKN_AUTH_FAIL_COUNT';
const RATE_LOCK_CACHE_KEY = 'CHKN_AUTH_LOCKED_UNTIL';
const DEVICE_LAST_SEEN_MIN_GAP_MS = 5 * 60 * 1000;

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function sha256Hex(str) {
  const raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(str || ''), Utilities.Charset.UTF_8);
  return raw.map(function(b) {
    const v = b < 0 ? b + 256 : b;
    return (v < 16 ? '0' : '') + v.toString(16);
  }).join('');
}

function extractEnvelopeMeta(obj) {
  if (!obj || typeof obj !== 'object') return {};
  if (obj.__chknEnc && obj.meta && typeof obj.meta === 'object') {
    return Object.assign({ encrypted: true }, obj.meta);
  }
  return obj;
}

function extractCoreCounts(obj) {
  if (!obj || typeof obj !== 'object') return { known: false, recCount: 0, staffCount: 0 };
  if (obj.__chknEnc && obj.meta && typeof obj.meta === 'object') {
    if (typeof obj.meta.recCount === 'number' || typeof obj.meta.staffCount === 'number') {
      return {
        known: true,
        recCount: Number(obj.meta.recCount || 0),
        staffCount: Number(obj.meta.staffCount || 0)
      };
    }
    return { known: false, recCount: 0, staffCount: 0 };
  }
  const hasRecs = Array.isArray(obj.records);
  const hasStaff = !!(obj.schedSuite && Array.isArray(obj.schedSuite.staff));
  if (!hasRecs && !hasStaff) return { known: false, recCount: 0, staffCount: 0 };
  return {
    known: true,
    recCount: hasRecs ? obj.records.length : 0,
    staffCount: hasStaff ? obj.schedSuite.staff.length : 0
  };
}

function loadRegisteredDevices() {
  try {
    const raw = PropertiesService.getScriptProperties().getProperty(DEVICES_PROP_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch (_) {
    return [];
  }
}

function saveRegisteredDevices(list) {
  PropertiesService.getScriptProperties().setProperty(DEVICES_PROP_KEY, JSON.stringify((list || []).slice(0, 40)));
}

function recordAuthFailure(bucket) {
  const scope = bucket === 'token' ? '_TOKEN' : '_PIN';
  const cache = CacheService.getScriptCache();
  const failKey = RATE_FAIL_CACHE_KEY + scope;
  const lockKey = RATE_LOCK_CACHE_KEY + scope;
  const cur = Number(cache.get(failKey) || '0') + 1;
  cache.put(failKey, String(cur), 900);
  if (cur >= 5) {
    const lockUntil = Date.now() + 15 * 60 * 1000;
    cache.put(lockKey, String(lockUntil), 900);
  }
  return cur;
}

function clearAuthFailures(bucket) {
  const scope = bucket === 'token' ? '_TOKEN' : '_PIN';
  const cache = CacheService.getScriptCache();
  cache.remove(RATE_FAIL_CACHE_KEY + scope);
  cache.remove(RATE_LOCK_CACHE_KEY + scope);
}

function checkRateLimitLocked(bucket) {
  const scope = bucket === 'token' ? '_TOKEN' : '_PIN';
  const cache = CacheService.getScriptCache();
  const until = Number(cache.get(RATE_LOCK_CACHE_KEY + scope) || '0');
  if (until && Date.now() < until) {
    const waitMin = Math.max(1, Math.ceil((until - Date.now()) / 60000));
    return {
      locked: true,
      error: 'Nhập sai mã bảo mật quá 5 lần. Cầu nối tạm khóa ' + waitMin + ' phút để chống dò mật khẩu.'
    };
  }
  return { locked: false };
}

function authenticateRequest(req) {
  const token = String(req.deviceToken || '').trim();
  if (token) {
    const rlToken = checkRateLimitLocked('token');
    if (rlToken.locked) return { ok: false, code: 'RATE_LIMITED', error: rlToken.error };

    const h = sha256Hex(token);
    const devices = loadRegisteredDevices();
    const hit = devices.find(function(d) { return d.tokenHash === h; });
    if (hit) {
      if (hit.revoked) {
        return {
          ok: false,
          code: 'DEVICE_REVOKED',
          error: 'Thiết bị "' + (hit.deviceLabel || hit.deviceId) + '" đã bị thu hồi quyền truy cập từ xa.'
        };
      }
      const nowMs = Date.now();
      const prevSeenMs = hit.lastSeenAt ? new Date(hit.lastSeenAt).getTime() : 0;
      const nextLabel = req.deviceLabel ? String(req.deviceLabel).slice(0, 80) : hit.deviceLabel;
      const needUpdate = !prevSeenMs || (nowMs - prevSeenMs) >= DEVICE_LAST_SEEN_MIN_GAP_MS || nextLabel !== hit.deviceLabel;
      if (needUpdate) {
        const lock = LockService.getScriptLock();
        if (lock.tryLock(2000)) {
          try {
            const freshList = loadRegisteredDevices();
            const freshHit = freshList.find(function(d) { return d.tokenHash === h; });
            if (freshHit) {
              if (freshHit.revoked) {
                return {
                  ok: false,
                  code: 'DEVICE_REVOKED',
                  error: 'Thiết bị "' + (freshHit.deviceLabel || freshHit.deviceId) + '" đã bị thu hồi quyền truy cập từ xa.'
                };
              }
              freshHit.lastSeenAt = new Date(nowMs).toISOString();
              if (nextLabel) freshHit.deviceLabel = nextLabel;
              saveRegisteredDevices(freshList);
            }
          } finally {
            try { lock.releaseLock(); } catch (_) {}
          }
        }
      }
      clearAuthFailures('token');
      return { ok: true, authType: 'token', device: hit };
    }
    recordAuthFailure('token');
    return { ok: false, code: 'INVALID_TOKEN', error: 'Mã thiết bị không hợp lệ hoặc đã bị xóa. Vui lòng đăng nhập lại bằng Mã PIN hoặc mã ghép nối.' };
  }

  const rlPin = checkRateLimitLocked('pin');
  if (rlPin.locked) return { ok: false, code: 'RATE_LIMITED', error: rlPin.error };

  if (req.pin && String(req.pin) === String(SECRET_PIN)) {
    clearAuthFailures('pin');
    return { ok: true, authType: 'pin', device: null };
  }

  recordAuthFailure('pin');
  return { ok: false, code: 'INVALID_PIN', error: 'Sai Mã PIN bảo mật. Vui lòng kiểm tra lại cấu hình trong Tab 9.' };
}

function issueDeviceToken(deviceId, deviceLabel) {
  const rawToken = 'chkndev_' + Utilities.getUuid().replace(/-/g, '') + '_' + sha256Hex(String(Date.now()) + Math.random()).slice(0, 16);
  const devices = loadRegisteredDevices();
  const cleanId = String(deviceId || ('dev_' + Date.now().toString(36))).slice(0, 64);
  const cleanLabel = String(deviceLabel || 'Thiết bị CHKN').slice(0, 80);
  const nowIso = new Date().toISOString();
  const entry = {
    id: 'd_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
    deviceId: cleanId,
    deviceLabel: cleanLabel,
    tokenHash: sha256Hex(rawToken),
    createdAt: nowIso,
    lastSeenAt: nowIso,
    revoked: false
  };
  // Nếu cùng deviceId đăng ký lại thì thay thế bản cũ chưa bị thu hồi
  const filtered = devices.filter(function(d) { return d.deviceId !== cleanId; });
  filtered.unshift(entry);
  saveRegisteredDevices(filtered);
  return {
    deviceToken: rawToken,
    device: { id: entry.id, deviceId: entry.deviceId, deviceLabel: entry.deviceLabel, createdAt: entry.createdAt, lastSeenAt: entry.lastSeenAt, revoked: false }
  };
}

function appendAuditLog(dirs, action, detail, deviceLabel, deviceId) {
  try {
    const logObj = readJsonFile(dirs.sync, AUDIT_LOG_FILENAME, { items: [] });
    const items = Array.isArray(logObj.items) ? logObj.items : [];
    items.unshift({
      ts: new Date().toISOString(),
      action: String(action || ''),
      detail: String(detail || '').slice(0, 180),
      deviceLabel: String(deviceLabel || 'Không rõ').slice(0, 80),
      deviceId: String(deviceId || '').slice(0, 64)
    });
    writeTextFileInPlace(dirs.sync, AUDIT_LOG_FILENAME, JSON.stringify({ updatedAt: new Date().toISOString(), items: items.slice(0, 200) }));
  } catch (_) {}
}

function pruneOldBackups(backupFolder) {
  try {
    const daily = [];
    const monthly = [];
    const it = backupFolder.getFiles();
    while (it.hasNext()) {
      const f = it.next();
      if (f.isTrashed()) continue;
      const nm = f.getName();
      if (/^Backup_CHKN_Monthly_\d{4}-\d{2}\.json$/i.test(nm)) {
        monthly.push({ f: f, ts: f.getLastUpdated().getTime() });
      } else if (/^Backup_CHKN_\d{4}-\d{2}-\d{2}\.json$/i.test(nm)) {
        daily.push({ f: f, ts: f.getLastUpdated().getTime() });
      }
    }
    daily.sort(function(a, b) { return b.ts - a.ts; });
    monthly.sort(function(a, b) { return b.ts - a.ts; });
    daily.slice(30).forEach(function(x) { try { x.f.setTrashed(true); } catch (_) {} });
    monthly.slice(12).forEach(function(x) { try { x.f.setTrashed(true); } catch (_) {} });
  } catch (_) {}
}

function getOrCreateFolder(parent, name) {
  const it = parent.getFoldersByName(name);
  if (it.hasNext()) return it.next();
  return parent.createFolder(name);
}

function ensureStructure() {
  const root = getOrCreateFolder(DriveApp.getRootFolder(), ROOT_FOLDER_NAME);
  const dirs = {
    root: root,
    sync: getOrCreateFolder(root, SUBFOLDERS.sync),
    backup: getOrCreateFolder(root, SUBFOLDERS.backup),
    schedExport: getOrCreateFolder(root, SUBFOLDERS.schedExport),
    hrExport: getOrCreateFolder(root, SUBFOLDERS.hrExport),
    inbox: getOrCreateFolder(root, SUBFOLDERS.inbox)
  };
  dirs.inboxDone = getOrCreateFolder(dirs.inbox, 'Da_Xu_Ly');
  return dirs;
}

function findFileInFolder(folder, name) {
  const it = folder.getFilesByName(name);
  while (it.hasNext()) {
    const f = it.next();
    if (!f.isTrashed || !f.isTrashed()) return f;
  }
  return null;
}

function isFileInsideFolderTree(file, allowedFolderIds) {
  if (!file || !Array.isArray(allowedFolderIds) || !allowedFolderIds.length) return false;
  try {
    if (typeof file.isTrashed === 'function' && file.isTrashed()) return false;
    const allowedSet = {};
    for (let i = 0; i < allowedFolderIds.length; i++) {
      if (allowedFolderIds[i]) allowedSet[String(allowedFolderIds[i])] = true;
    }
    const queue = [];
    const visited = {};
    if (typeof file.getParents === 'function') {
      const it = file.getParents();
      while (it.hasNext()) queue.push({ folder: it.next(), depth: 0 });
    }
    while (queue.length) {
      const cur = queue.shift();
      const f = cur.folder;
      if (!f || typeof f.getId !== 'function') continue;
      const fid = String(f.getId());
      if (allowedSet[fid]) return true;
      if (visited[fid] || cur.depth >= 6) continue;
      visited[fid] = true;
      if (typeof f.getParents === 'function') {
        const pit = f.getParents();
        while (pit.hasNext()) queue.push({ folder: pit.next(), depth: cur.depth + 1 });
      }
    }
  } catch (_) {
    return false;
  }
  return false;
}

function getAuthorizedFileById(fileId, allowedFolders) {
  const cleanId = String(fileId || '').trim();
  if (!cleanId) return { ok: false, code: 'MISSING_FILE_ID', error: 'Thiếu fileId.' };
  let f = null;
  try {
    f = DriveApp.getFileById(cleanId);
  } catch (_) {
    return { ok: false, code: 'NOT_FOUND', error: 'Không tìm thấy tệp trên Google Drive.' };
  }
  const allowedIds = (allowedFolders || [])
    .filter(function(dir) { return dir && typeof dir.getId === 'function'; })
    .map(function(dir) { return dir.getId(); });
  if (!isFileInsideFolderTree(f, allowedIds)) {
    return {
      ok: false,
      code: 'FORBIDDEN_FILE',
      error: 'Từ chối truy cập: tệp không nằm trong thư mục quản trị CHKN được cấp phép.'
    };
  }
  return { ok: true, file: f };
}

function writeTextFileInPlace(folder, name, content, mimeType) {
  const mt = mimeType || 'application/json';
  const existing = findFileInFolder(folder, name);
  if (existing) {
    existing.setContent(content);
    return existing;
  }
  return folder.createFile(name, content, mt);
}

function readJsonFile(folder, name, fallback) {
  const f = findFileInFolder(folder, name);
  if (!f) return fallback;
  try {
    return JSON.parse(f.getBlob().getDataAsString('UTF-8'));
  } catch (e) {
    return fallback;
  }
}

/**
 * Đọc văn bản tiếng Việt từ file PDF / Ảnh / Word / Google Doc bằng Google Drive OCR (nếu bật Drive API)
 */
function extractTextWithDriveOcr(file) {
  const mime = String(file.getMimeType() || '').toLowerCase();
  const name = file.getName();

  // File Google Docs sẵn có
  if (mime === 'application/vnd.google-apps.document') {
    const docId = file.getId();
    return {
      ok: true,
      method: 'gdoc',
      text: extractDocTextWithPageMarkers(docId),
      tables: extractDocTables(docId)
    };
  }
  // File văn bản thuần / CSV
  if (mime.indexOf('text/') === 0) {
    return { ok: true, method: 'text', text: file.getBlob().getDataAsString('UTF-8'), tables: [] };
  }

  // Dùng Google Drive Advanced Service (hỗ trợ cả Drive API v3 và v2) để OCR tiếng Việt cực chuẩn
  const canOcr =
    mime === 'application/pdf' ||
    mime.indexOf('image/') === 0 ||
    mime.indexOf('wordprocessingml') >= 0 ||
    mime === 'application/msword';

  if (canOcr && typeof Drive !== 'undefined' && Drive.Files && Drive.Files.copy) {
    let tempDocId = null;
    try {
      // Thử Drive API v3 trước
      try {
        const copiedV3 = Drive.Files.copy(
          { name: '__CHKN_OCR_TMP_' + Date.now(), mimeType: 'application/vnd.google-apps.document' },
          file.getId(),
          { ocrLanguage: 'vi' }
        );
        tempDocId = copiedV3 && copiedV3.id;
      } catch (v3Err) {
        // Fallback Drive API v2
        const copiedV2 = Drive.Files.copy(
          { title: '__CHKN_OCR_TMP_' + Date.now(), mimeType: 'application/vnd.google-apps.document' },
          file.getId(),
          { ocr: true, ocrLanguage: 'vi', convert: true }
        );
        tempDocId = copiedV2 && copiedV2.id;
      }

      if (tempDocId) {
        const docText = extractDocTextWithPageMarkers(tempDocId);
        const docTables = extractDocTables(tempDocId);
        try { DriveApp.getFileById(tempDocId).setTrashed(true); } catch (cleanErr) {}
        if ((docText && docText.trim().length > 10) || (docTables && docTables.length > 0)) {
          return { ok: true, method: 'drive_ocr_vi', text: docText, tables: docTables };
        }
      }
    } catch (ocrErr) {
      if (tempDocId) {
        try { DriveApp.getFileById(tempDocId).setTrashed(true); } catch (cleanErr) {}
      }
      return { ok: false, method: 'fallback_client', error: String(ocrErr), text: '', tables: [] };
    }
  }

  // Với file Excel hoặc khi chưa bật Drive Advanced Service -> trả cờ fallback để App PWA tự đọc
  return { ok: false, method: 'fallback_client', text: '', tables: [], name: name };
}

/**
 * Trích xuất toàn bộ bảng 2 chiều (giữ nguyên cả ô trống "" để bảo toàn chỉ số cột) từ Google Doc OCR.
 */
function extractDocTables(docId) {
  const doc = DocumentApp.openById(docId);
  const body = doc.getBody();
  const n = body.getNumChildren();
  const tables = [];

  for (let i = 0; i < n; i++) {
    const child = body.getChild(i);
    if (child.getType() !== DocumentApp.ElementType.TABLE) continue;
    const tbl = child.asTable();
    const numRows = tbl.getNumRows();
    const matrix = [];
    let maxCols = 0;
    for (let r = 0; r < numRows; r++) {
      const row = tbl.getRow(r);
      const numCells = row.getNumCells();
      if (numCells > maxCols) maxCols = numCells;
      const cells = [];
      for (let c = 0; c < numCells; c++) {
        cells.push(String(row.getCell(c).getText() || '').replace(/\s+/g, ' ').trim());
      }
      if (cells.some(function(v) { return v.length > 0; })) {
        matrix.push(cells);
      }
    }
    if (matrix.length >= 2 && maxCols >= 2) {
      tables.push(matrix);
    }
  }
  return tables;
}

/**
 * Đọc Google Doc sinh ra từ Drive OCR có giữ nguyên 1-1 ranh giới từng trang PDF gốc.
 * Google Drive OCR chèn 1 ảnh trang (INLINE_IMAGE lớn) ở đầu mỗi trang PDF scan
 * (hoặc PAGE_BREAK với PDF có chữ) -> tách đúng chuẩn từng trang 1..N không bao giờ lệch!
 */
function extractDocTextWithPageMarkers(docId) {
  const doc = DocumentApp.openById(docId);
  const body = doc.getBody();
  const n = body.getNumChildren();
  const pages = [];
  let curLines = [];
  let seenFirstPageAnchor = false;

  function flushPageIfAny() {
    if (curLines.length) {
      pages.push(curLines.join('\n'));
      curLines = [];
    }
  }

  function isFullPageImage(el) {
    try {
      const img = el.asInlineImage();
      const w = img.getWidth();
      const h = img.getHeight();
      return (w >= 200 || h >= 200);
    } catch (_) {
      return true;
    }
  }

  for (let i = 0; i < n; i++) {
    const child = body.getChild(i);
    const type = child.getType();
    if (type === DocumentApp.ElementType.PAGE_BREAK) {
      flushPageIfAny();
      continue;
    }
    if (type === DocumentApp.ElementType.INLINE_IMAGE) {
      if (isFullPageImage(child)) {
        if (seenFirstPageAnchor) flushPageIfAny();
        seenFirstPageAnchor = true;
      }
      continue;
    }
    if (type === DocumentApp.ElementType.PARAGRAPH) {
      const p = child.asParagraph();
      let pText = '';
      let broke = false;
      for (let j = 0; j < p.getNumChildren(); j++) {
        const sub = p.getChild(j);
        const st = sub.getType();
        if (st === DocumentApp.ElementType.PAGE_BREAK) {
          if (pText.trim()) curLines.push(pText.trim());
          pText = '';
          flushPageIfAny();
          broke = true;
        } else if (st === DocumentApp.ElementType.INLINE_IMAGE && isFullPageImage(sub)) {
          if (pText.trim()) curLines.push(pText.trim());
          pText = '';
          if (seenFirstPageAnchor) flushPageIfAny();
          seenFirstPageAnchor = true;
          broke = true;
        } else if (sub.getText) {
          pText += sub.getText();
        }
      }
      if (pText.trim()) curLines.push(pText.trim());
      else if (!broke && p.getText && p.getText().trim()) curLines.push(p.getText().trim());
    } else if (type === DocumentApp.ElementType.TABLE) {
      const tbl = child.asTable();
      for (let r = 0; r < tbl.getNumRows(); r++) {
        const row = tbl.getRow(r);
        const cells = [];
        let hasAny = false;
        for (let c = 0; c < row.getNumCells(); c++) {
          const cellTxt = String(row.getCell(c).getText() || '').replace(/\s+/g, ' ').trim();
          if (cellTxt) hasAny = true;
          cells.push(cellTxt);
        }
        if (hasAny) curLines.push(cells.join(' | '));
      }
    } else if (child.getText) {
      const t = child.getText().trim();
      if (t) curLines.push(t);
    }
  }
  flushPageIfAny();

  if (pages.length >= 2) {
    return pages.map(function(p, idx) {
      return '===CHKN_PAGE_' + (idx + 1) + '===\n' + p;
    }).join('\n\f\n');
  }
  if (pages.length === 1) {
    return pages[0];
  }
  return body.getText();
}

/**
 * Quét thư mục 05_HopThu_QuyetDinh_DaoTao và cập nhật CHKN_Inbox_Queue.json.
 * Có thể gắn làm Time-driven Trigger (mỗi 5–10 phút) để chạy ngầm tự động!
 */
function scanInboxTrigger(forceRescan) {
  const isForce = forceRescan === true;
  const dirs = ensureStructure();
  const queue = readJsonFile(dirs.sync, INBOX_QUEUE_FILENAME, { updatedAt: '', items: {} });
  if (!queue.items || typeof queue.items !== 'object') queue.items = {};

  const activeIds = {};
  const it = dirs.inbox.getFiles();
  let changed = false;

  while (it.hasNext()) {
    const f = it.next();
    if (f.isTrashed()) continue;
    const fid = f.getId();
    const lastUpd = f.getLastUpdated().toISOString();
    activeIds[fid] = true;

    const existing = queue.items[fid];
    if (!isForce && existing && existing.lastUpdated === lastUpd && existing.status !== 'error') {
      continue;
    }

    const ocrRes = extractTextWithDriveOcr(f);
    queue.items[fid] = {
      id: fid,
      name: f.getName(),
      mimeType: f.getMimeType(),
      size: f.getSize(),
      url: f.getUrl(),
      lastUpdated: lastUpd,
      scannedAt: new Date().toISOString(),
      method: ocrRes.method,
      ocrOk: !!ocrRes.ok,
      text: ocrRes.ok ? ocrRes.text : '',
      needsClientParse: !ocrRes.ok,
      status: 'pending'
    };
    changed = true;
  }

  // Loại bỏ các file đã bị người dùng di chuyển/xóa khỏi hộp thư
  Object.keys(queue.items).forEach(function(fid) {
    if (!activeIds[fid]) {
      delete queue.items[fid];
      changed = true;
    }
  });

  if (changed || !findFileInFolder(dirs.sync, INBOX_QUEUE_FILENAME)) {
    queue.updatedAt = new Date().toISOString();
    writeTextFileInPlace(dirs.sync, INBOX_QUEUE_FILENAME, JSON.stringify(queue, null, 2));
  }

  return queue;
}

function handlePingAction() {
  const dirs = ensureStructure();
  const coreFile = findFileInFolder(dirs.sync, CORE_FILENAME);
  const mediaFile = findFileInFolder(dirs.sync, MEDIA_FILENAME);
  const inboxQueue = scanInboxTrigger();
  const pendingCount = Object.keys(inboxQueue.items || {}).length;
  return jsonOut({
    ok: true,
    rootFolder: { id: dirs.root.getId(), name: dirs.root.getName(), url: dirs.root.getUrl() },
    folders: {
      sync: dirs.sync.getUrl(),
      backup: dirs.backup.getUrl(),
      schedExport: dirs.schedExport.getUrl(),
      hrExport: dirs.hrExport.getUrl(),
      inbox: dirs.inbox.getUrl()
    },
    coreUpdatedAt: coreFile ? coreFile.getLastUpdated().toISOString() : null,
    mediaUpdatedAt: mediaFile ? mediaFile.getLastUpdated().toISOString() : null,
    pendingInboxCount: pendingCount,
    driveOcrEnabled: (typeof Drive !== 'undefined' && !!(Drive.Files && Drive.Files.copy))
  });
}

function doGet(e) {
  try {
    const p = (e && e.parameter) ? e.parameter : {};
    if (p.action === 'ping') {
      if (p.pin && !p.deviceToken) {
        return jsonOut({
          ok: false,
          code: 'PIN_IN_QUERY_DISALLOWED',
          error: 'Vì lý do bảo mật, không truyền Mã PIN qua đường dẫn URL GET. Hãy dùng ứng dụng CHKN (POST) hoặc mở link gốc không kèm ?pin=.'
        });
      }
      if (p.deviceToken) {
        const auth = authenticateRequest({ deviceToken: p.deviceToken });
        if (!auth.ok) return jsonOut(auth);
        return handlePingAction();
      }
    }
    return jsonOut({
      ok: true,
      service: 'CHKN_Drive_Bridge',
      version: BRIDGE_VERSION,
      message: 'Cầu nối Google Drive Đội CHKN v' + BRIDGE_VERSION + ' đang hoạt động (hỗ trợ Mã hóa AES-256 & Quản lý thiết bị).'
    });
  } catch (err) {
    return jsonOut({ ok: false, error: 'Lỗi Apps Script: ' + (err && err.message ? err.message : String(err)) });
  }
}

function doPost(e) {
  try {
    const rawBody = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const req = JSON.parse(rawBody);
    const action = String(req.action || 'ping');
    const dirs = ensureStructure();

    // Đổi mã ghép nối 1 lần (hết hạn 5 phút) lấy deviceToken riêng cho thiết bị mới (không cần gửi PIN)
    if (action === 'redeemPairingCode') {
      const rl = checkRateLimitLocked('pin');
      if (rl.locked) return jsonOut({ ok: false, code: 'RATE_LIMITED', error: rl.error });
      const code = String(req.pairingCode || '').trim().toUpperCase();
      const cache = CacheService.getScriptCache();
      const cacheKey = 'CHKN_PAIR_' + code;
      const saved = code ? cache.get(cacheKey) : null;
      if (!saved) {
        recordAuthFailure('pin');
        return jsonOut({ ok: false, code: 'INVALID_PAIRING_CODE', error: 'Mã ghép nối không đúng hoặc đã hết hạn (chỉ có hiệu lực 5 phút).' });
      }
      cache.remove(cacheKey);
      clearAuthFailures('pin');
      const issued = issueDeviceToken(req.deviceId, req.deviceLabel);
      appendAuditLog(dirs, 'pair_device', 'Ghép nối thiết bị mới qua mã 1 lần', issued.device.deviceLabel, issued.device.deviceId);
      return jsonOut({
        ok: true,
        bridgeVersion: BRIDGE_VERSION,
        deviceToken: issued.deviceToken,
        device: issued.device
      });
    }

    const auth = authenticateRequest(req);
    if (!auth.ok) return jsonOut(auth);
    const actorLabel = (auth.device && auth.device.deviceLabel) || req.deviceLabel || 'Thiết bị CHKN';
    const actorId = (auth.device && auth.device.deviceId) || req.deviceId || '';

    if (action === 'ping') {
      const coreFile = findFileInFolder(dirs.sync, CORE_FILENAME);
      const mediaFile = findFileInFolder(dirs.sync, MEDIA_FILENAME);
      const tplFile = findFileInFolder(dirs.sync, TEMPLATE_FILENAME);
      const inboxQueue = scanInboxTrigger();
      const pendingCount = Object.keys(inboxQueue.items || {}).length;
      return jsonOut({
        ok: true,
        bridgeVersion: BRIDGE_VERSION,
        authType: auth.authType,
        rootFolder: { id: dirs.root.getId(), name: dirs.root.getName(), url: dirs.root.getUrl() },
        folders: {
          sync: dirs.sync.getUrl(),
          backup: dirs.backup.getUrl(),
          schedExport: dirs.schedExport.getUrl(),
          hrExport: dirs.hrExport.getUrl(),
          inbox: dirs.inbox.getUrl()
        },
        coreUpdatedAt: coreFile ? coreFile.getLastUpdated().toISOString() : null,
        mediaUpdatedAt: mediaFile ? mediaFile.getLastUpdated().toISOString() : null,
        templateUpdatedAt: tplFile ? tplFile.getLastUpdated().toISOString() : null,
        pendingInboxCount: pendingCount,
        driveOcrEnabled: (typeof Drive !== 'undefined' && !!(Drive.Files && Drive.Files.copy))
      });
    }

    if (action === 'registerDevice') {
      const issued = issueDeviceToken(req.deviceId, req.deviceLabel);
      appendAuditLog(dirs, 'register_device', 'Cấp mã thiết bị bảo mật mới', issued.device.deviceLabel, issued.device.deviceId);
      return jsonOut({
        ok: true,
        bridgeVersion: BRIDGE_VERSION,
        deviceToken: issued.deviceToken,
        device: issued.device
      });
    }

    if (action === 'listDevices') {
      const devices = loadRegisteredDevices().map(function(d) {
        return {
          id: d.id,
          deviceId: d.deviceId,
          deviceLabel: d.deviceLabel,
          createdAt: d.createdAt,
          lastSeenAt: d.lastSeenAt,
          revoked: !!d.revoked
        };
      });
      return jsonOut({ ok: true, bridgeVersion: BRIDGE_VERSION, devices: devices });
    }

    if (action === 'revokeDevice') {
      const targetId = String(req.targetDeviceId || req.targetId || '').trim();
      if (!targetId) return jsonOut({ ok: false, error: 'Thiếu mã thiết bị cần thu hồi.' });
      const devices = loadRegisteredDevices();
      let found = null;
      devices.forEach(function(d) {
        if (d.deviceId === targetId || d.id === targetId) {
          d.revoked = true;
          d.revokedAt = new Date().toISOString();
          found = d;
        }
      });
      if (!found) return jsonOut({ ok: false, error: 'Không tìm thấy thiết bị trong danh sách.' });
      saveRegisteredDevices(devices);
      appendAuditLog(dirs, 'revoke_device', 'Thu hồi quyền truy cập của: ' + (found.deviceLabel || found.deviceId), actorLabel, actorId);
      return jsonOut({ ok: true, bridgeVersion: BRIDGE_VERSION, revokedDevice: found.deviceLabel || found.deviceId });
    }

    if (action === 'createPairingCode') {
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let code = '';
      for (let i = 0; i < 6; i++) code += chars.charAt(Math.floor(Math.random() * chars.length));
      CacheService.getScriptCache().put('CHKN_PAIR_' + code, JSON.stringify({ createdBy: actorLabel, ts: Date.now() }), 300);
      appendAuditLog(dirs, 'create_pairing', 'Tạo mã ghép nối thiết bị mới (hiệu lực 5 phút)', actorLabel, actorId);
      return jsonOut({ ok: true, bridgeVersion: BRIDGE_VERSION, code: code, expiresInSec: 300 });
    }

    if (action === 'getAuditLog') {
      const logObj = readJsonFile(dirs.sync, AUDIT_LOG_FILENAME, { items: [] });
      return jsonOut({ ok: true, bridgeVersion: BRIDGE_VERSION, items: (logObj.items || []).slice(0, 100) });
    }

    if (action === 'getMeta') {
      const coreObj = readJsonFile(dirs.sync, CORE_FILENAME, null);
      const mediaObj = readJsonFile(dirs.sync, MEDIA_FILENAME, null);
      const tplObj = readJsonFile(dirs.sync, TEMPLATE_FILENAME, null);
      const inboxQueue = readJsonFile(dirs.sync, INBOX_QUEUE_FILENAME, { items: {} });
      const coreMeta = extractEnvelopeMeta(coreObj);
      const mediaMeta = extractEnvelopeMeta(mediaObj);
      const tplMeta = extractEnvelopeMeta(tplObj);
      return jsonOut({
        ok: true,
        bridgeVersion: BRIDGE_VERSION,
        encrypted: !!coreMeta.encrypted,
        coreUpdatedAt: coreMeta.updatedAt || null,
        coreHash: coreMeta.coreHash || null,
        deviceLabel: coreMeta.deviceLabel || '',
        mediaHash: mediaMeta.mediaHash || null,
        templateHash: tplMeta.templateHash || null,
        templateName: tplMeta.templateName || '',
        hasPrevCore: !!findFileInFolder(dirs.sync, CORE_PREV_FILENAME),
        pendingInboxCount: Object.keys(inboxQueue.items || {}).length
      });
    }

    if (action === 'pullCore') {
      const coreObj = readJsonFile(dirs.sync, CORE_FILENAME, null);
      return jsonOut({ ok: true, bridgeVersion: BRIDGE_VERSION, data: coreObj });
    }

    if (action === 'pullCorePrev') {
      const prevObj = readJsonFile(dirs.sync, CORE_PREV_FILENAME, null);
      return jsonOut({ ok: true, bridgeVersion: BRIDGE_VERSION, data: prevObj });
    }

    if (action === 'pushCore') {
      const lock = LockService.getScriptLock();
      const gotLock = lock.tryLock(10000);
      if (!gotLock) {
        return jsonOut({ ok: false, code: 'LOCK_BUSY', error: 'Drive đang xử lý đồng bộ từ thiết bị khác, vui lòng thử lại sau vài giây.' });
      }
      try {
        const curFile = findFileInFolder(dirs.sync, CORE_FILENAME);
        const curRaw = curFile ? curFile.getBlob().getDataAsString('UTF-8') : '';
        let curCore = null;
        try { curCore = curRaw ? JSON.parse(curRaw) : null; } catch (_) {}
        const curMeta = extractEnvelopeMeta(curCore);

        const expectedUpdatedAt = String(req.expectedUpdatedAt || '');
        const forcePush = req.force === true;
        if (expectedUpdatedAt && !forcePush) {
          const curUpdatedAt = String(curMeta.updatedAt || '');
          if (curUpdatedAt && curUpdatedAt !== expectedUpdatedAt) {
            return jsonOut({
              ok: false,
              code: 'CONFLICT',
              error: 'Google Drive đã có bản cập nhật mới hơn từ thiết bị khác.',
              remoteUpdatedAt: curUpdatedAt,
              remoteDeviceLabel: curMeta.deviceLabel || ''
            });
          }
        }

        const payload = req.payload || {};
        // Lá chắn chống xóa trắng phía Server: Drive đang có dữ liệu nhưng gói gửi lên bị rỗng -> chặn ngay
        const curCounts = extractCoreCounts(curCore);
        const newCounts = extractCoreCounts(payload);
        if (curCounts.known && (curCounts.recCount > 0 || curCounts.staffCount > 0) &&
            newCounts.known && newCounts.recCount === 0 && newCounts.staffCount === 0 &&
            req.allowEmptyOverwrite !== true) {
          appendAuditLog(dirs, 'anti_wipe_block', 'Đã chặn ghi đè rỗng lên dữ liệu Drive (' + curCounts.recCount + ' hồ sơ, ' + curCounts.staffCount + ' nhân sự)', actorLabel, actorId);
          return jsonOut({
            ok: false,
            code: 'EMPTY_OVERWRITE_BLOCKED',
            error: 'Lá chắn chống xóa trắng: Google Drive đang có dữ liệu (' + curCounts.recCount + ' hồ sơ, ' + curCounts.staffCount + ' nhân sự) nhưng gói gửi lên bị rỗng. Đã chặn ghi đè để bảo vệ dữ liệu!'
          });
        }

        // Lưu bản liền trước (CHKN_Core_Prev.json) để luôn có phương án tự lùi phiên bản nếu bản mới gặp sự cố
        if (curRaw && curRaw.length > 20) {
          writeTextFileInPlace(dirs.sync, CORE_PREV_FILENAME, curRaw);
        }

        const nowIso = new Date().toISOString();
        if (payload.__chknEnc && payload.meta && typeof payload.meta === 'object') {
          payload.meta.updatedAt = nowIso;
        } else {
          payload.updatedAt = nowIso;
        }
        const serialized = JSON.stringify(payload, null, 2);
        const file = writeTextFileInPlace(dirs.sync, CORE_FILENAME, serialized);

        let backupName = '';
        if (req.alsoBackup) {
          const tz = Session.getScriptTimeZone() || 'Asia/Ho_Chi_Minh';
          const dayStamp = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
          const monthStamp = Utilities.formatDate(new Date(), tz, 'yyyy-MM');
          backupName = 'Backup_CHKN_' + dayStamp + '.json';
          writeTextFileInPlace(dirs.backup, backupName, serialized);
          const monthlyName = 'Backup_CHKN_Monthly_' + monthStamp + '.json';
          if (!findFileInFolder(dirs.backup, monthlyName)) {
            writeTextFileInPlace(dirs.backup, monthlyName, serialized);
          }
          pruneOldBackups(dirs.backup);
        }
        return jsonOut({
          ok: true,
          bridgeVersion: BRIDGE_VERSION,
          updatedAt: nowIso,
          fileUrl: file.getUrl(),
          backupName: backupName
        });
      } finally {
        try { lock.releaseLock(); } catch (_) {}
      }
    }

    if (action === 'pullMedia') {
      const mediaObj = readJsonFile(dirs.sync, MEDIA_FILENAME, null);
      return jsonOut({ ok: true, bridgeVersion: BRIDGE_VERSION, data: mediaObj });
    }

    if (action === 'pushMedia') {
      const lock = LockService.getScriptLock();
      const gotLock = lock.tryLock(10000);
      if (!gotLock) {
        return jsonOut({ ok: false, code: 'LOCK_BUSY', error: 'Drive đang xử lý đồng bộ ảnh thẻ từ thiết bị khác.' });
      }
      try {
        const payload = req.payload || {};
        const nowIso = new Date().toISOString();
        if (payload.__chknEnc && payload.meta && typeof payload.meta === 'object') {
          payload.meta.updatedAt = nowIso;
        } else {
          payload.updatedAt = nowIso;
        }
        const file = writeTextFileInPlace(dirs.sync, MEDIA_FILENAME, JSON.stringify(payload));
        const meta = extractEnvelopeMeta(payload);
        return jsonOut({ ok: true, bridgeVersion: BRIDGE_VERSION, updatedAt: nowIso, mediaHash: meta.mediaHash || '', fileUrl: file.getUrl() });
      } finally {
        try { lock.releaseLock(); } catch (_) {}
      }
    }

    if (action === 'pullTemplate') {
      const tplObj = readJsonFile(dirs.sync, TEMPLATE_FILENAME, null);
      return jsonOut({ ok: true, bridgeVersion: BRIDGE_VERSION, data: tplObj });
    }

    if (action === 'pushTemplate') {
      const lock = LockService.getScriptLock();
      const gotLock = lock.tryLock(10000);
      if (!gotLock) {
        return jsonOut({ ok: false, code: 'LOCK_BUSY', error: 'Drive đang xử lý đồng bộ biểu mẫu đơn vị từ thiết bị khác.' });
      }
      try {
        const payload = req.payload || {};
        const nowIso = new Date().toISOString();
        if (payload.__chknEnc && payload.meta && typeof payload.meta === 'object') {
          payload.meta.updatedAt = nowIso;
        } else {
          payload.updatedAt = nowIso;
        }
        const file = writeTextFileInPlace(dirs.sync, TEMPLATE_FILENAME, JSON.stringify(payload));
        const meta = extractEnvelopeMeta(payload);
        appendAuditLog(dirs, 'push_template', 'Đồng bộ biểu mẫu đơn vị: ' + (meta.templateName || 'Trống'), actorLabel, actorId);
        return jsonOut({ ok: true, bridgeVersion: BRIDGE_VERSION, updatedAt: nowIso, templateHash: meta.templateHash || '', fileUrl: file.getUrl() });
      } finally {
        try { lock.releaseLock(); } catch (_) {}
      }
    }

    if (action === 'listBackups') {
      const list = [];
      const it = dirs.backup.getFiles();
      while (it.hasNext()) {
        const f = it.next();
        if (f.isTrashed()) continue;
        list.push({
          id: f.getId(),
          name: f.getName(),
          size: f.getSize(),
          updatedAt: f.getLastUpdated().toISOString(),
          url: f.getUrl()
        });
      }
      list.sort(function(a, b) { return b.updatedAt.localeCompare(a.updatedAt); });
      return jsonOut({ ok: true, backups: list.slice(0, 30) });
    }

    if (action === 'createBackup') {
      const payload = req.payload || readJsonFile(dirs.sync, CORE_FILENAME, null);
      if (!payload) return jsonOut({ ok: false, error: 'Chưa có dữ liệu để tạo bản sao lưu.' });
      const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd_HHmm');
      const name = 'Backup_CHKN_' + stamp + '.json';
      const f = dirs.backup.createFile(name, JSON.stringify(payload, null, 2), 'application/json');
      return jsonOut({ ok: true, id: f.getId(), name: name, url: f.getUrl(), updatedAt: f.getLastUpdated().toISOString() });
    }

    if (action === 'restoreBackup') {
      const authFile = getAuthorizedFileById(req.fileId, [dirs.backup, dirs.sync]);
      if (!authFile.ok) return jsonOut(authFile);
      const f = authFile.file;
      const data = JSON.parse(f.getBlob().getDataAsString('UTF-8'));
      return jsonOut({ ok: true, bridgeVersion: BRIDGE_VERSION, name: f.getName(), data: data });
    }

    if (action === 'uploadExport') {
      const targetKey = req.folderKey === 'hrExport' ? 'hrExport' : 'schedExport';
      const folder = dirs[targetKey];
      const fileName = String(req.fileName || ('Export_CHKN_' + Date.now() + '.xlsx'));
      const mimeType = String(req.mimeType || 'application/octet-stream');
      const bytes = Utilities.base64Decode(String(req.base64 || ''));
      const blob = Utilities.newBlob(bytes, mimeType, fileName);

      // Nếu trùng tên trong cùng thư mục xuất, tạo bản cập nhật mới hoặc ghi đè gọn gàng
      const existing = findFileInFolder(folder, fileName);
      if (existing) existing.setTrashed(true);
      const created = folder.createFile(blob);
      return jsonOut({
        ok: true,
        id: created.getId(),
        name: created.getName(),
        url: created.getUrl(),
        folderUrl: folder.getUrl()
      });
    }

    if (action === 'checkInbox') {
      const queue = scanInboxTrigger(req.forceRescan === true);
      const items = Object.keys(queue.items || {}).map(function(k) { return queue.items[k]; });
      items.sort(function(a, b) { return String(b.lastUpdated).localeCompare(String(a.lastUpdated)); });
      return jsonOut({
        ok: true,
        bridgeVersion: BRIDGE_VERSION,
        inboxUrl: dirs.inbox.getUrl(),
        driveOcrEnabled: (typeof Drive !== 'undefined' && !!(Drive.Files && Drive.Files.copy)),
        scannedAt: new Date().toISOString(),
        items: items
      });
    }

    if (action === 'getScanTrigger') {
      const props = PropertiesService.getScriptProperties();
      const saved = props.getProperty('CHKN_SCAN_SCHEDULE');
      let triggerCount = 0;
      try {
        triggerCount = ScriptApp.getProjectTriggers().filter(function(t) {
          return t.getHandlerFunction() === 'scanInboxTrigger';
        }).length;
      } catch (_) {}
      return jsonOut({
        ok: true,
        bridgeVersion: BRIDGE_VERSION,
        triggerCount: triggerCount,
        schedule: saved ? JSON.parse(saved) : null
      });
    }

    if (action === 'setScanTrigger') {
      const mode = String(req.mode || 'off');
      const everyMinutes = Number(req.everyMinutes) || 10;
      const hours = Array.isArray(req.hours) ? req.hours.map(Number).filter(function(h) { return !isNaN(h) && h >= 0 && h <= 23; }) : [];

      // Xóa toàn bộ trigger cũ của scanInboxTrigger
      const existing = ScriptApp.getProjectTriggers();
      existing.forEach(function(t) {
        if (t.getHandlerFunction() === 'scanInboxTrigger') {
          ScriptApp.deleteTrigger(t);
        }
      });

      let created = 0;
      if (mode === 'interval' || mode === 'both') {
        if (everyMinutes >= 60) {
          ScriptApp.newTrigger('scanInboxTrigger').timeBased().everyHours(1).create();
        } else {
          const allowed = [5, 10, 15, 30];
          const mins = allowed.indexOf(everyMinutes) >= 0 ? everyMinutes : 10;
          ScriptApp.newTrigger('scanInboxTrigger').timeBased().everyMinutes(mins).create();
        }
        created++;
      }
      if ((mode === 'daily' || mode === 'both') && hours.length) {
        const uniqHours = [];
        hours.forEach(function(h) { if (uniqHours.indexOf(h) < 0) uniqHours.push(h); });
        uniqHours.slice(0, 4).forEach(function(h) {
          ScriptApp.newTrigger('scanInboxTrigger').timeBased().everyDays(1).atHour(h).create();
          created++;
        });
      }

      const cfgObj = { mode: mode, everyMinutes: everyMinutes, hours: hours, updatedAt: new Date().toISOString() };
      PropertiesService.getScriptProperties().setProperty('CHKN_SCAN_SCHEDULE', JSON.stringify(cfgObj));
      return jsonOut({
        ok: true,
        bridgeVersion: BRIDGE_VERSION,
        triggerCount: created,
        schedule: cfgObj
      });
    }

    if (action === 'getInboxFileBase64') {
      const authFile = getAuthorizedFileById(req.fileId, [dirs.inbox, dirs.inboxDone]);
      if (!authFile.ok) return jsonOut(authFile);
      const f = authFile.file;
      const b64 = Utilities.base64Encode(f.getBlob().getBytes());
      return jsonOut({
        ok: true,
        id: f.getId(),
        name: f.getName(),
        mimeType: f.getMimeType(),
        base64: b64
      });
    }

    if (action === 'uploadToInbox') {
      const fileName = String(req.fileName || ('QuyetDinh_' + Date.now() + '.pdf'));
      const mimeType = String(req.mimeType || 'application/pdf');
      const bytes = Utilities.base64Decode(String(req.base64 || ''));
      const blob = Utilities.newBlob(bytes, mimeType, fileName);
      const created = dirs.inbox.createFile(blob);
      // OCR 1 lần duy nhất cho tệp vừa tạo (tránh gọi Google Drive OCR 2 lần cho cùng ảnh/PDF)
      let ocrRes = { ok: false, text: '', tables: [], method: 'fallback_client' };
      try {
        ocrRes = extractTextWithDriveOcr(created);
      } catch (_) {}
      const fid = created.getId();
      const item = {
        id: fid,
        name: created.getName(),
        mimeType: created.getMimeType(),
        size: created.getSize(),
        url: created.getUrl(),
        lastUpdated: created.getLastUpdated().toISOString(),
        scannedAt: new Date().toISOString(),
        method: (ocrRes && ocrRes.method) || '',
        ocrOk: !!(ocrRes && ocrRes.ok),
        text: (ocrRes && ocrRes.ok) ? (ocrRes.text || '') : '',
        needsClientParse: !(ocrRes && ocrRes.ok),
        status: 'pending'
      };
      try {
        const queue = readJsonFile(dirs.sync, INBOX_QUEUE_FILENAME, { updatedAt: '', items: {} });
        if (!queue.items || typeof queue.items !== 'object') queue.items = {};
        queue.items[fid] = item;
        queue.updatedAt = new Date().toISOString();
        writeTextFileInPlace(dirs.sync, INBOX_QUEUE_FILENAME, JSON.stringify(queue, null, 2));
      } catch (_) {}
      const tables = (req.includeTables !== false && ocrRes && Array.isArray(ocrRes.tables)) ? ocrRes.tables : [];
      return jsonOut({
        ok: true,
        bridgeVersion: BRIDGE_VERSION,
        id: fid,
        name: created.getName(),
        url: created.getUrl(),
        item: item,
        tables: tables
      });
    }

    // OCR nhanh 1 ảnh trang chụp từ PDF rồi xóa ngay file tạm (không làm rác Hộp thư Drive)
    if (action === 'ocrImageTemp') {
      const fileName = String(req.fileName || ('__CHKN_PAGE_' + Date.now() + '.jpg'));
      const mimeType = String(req.mimeType || 'image/jpeg');
      const bytes = Utilities.base64Decode(String(req.base64 || ''));
      const blob = Utilities.newBlob(bytes, mimeType, fileName);
      const tempFile = dirs.inbox.createFile(blob);
      let ocrRes = { ok: false, text: '', tables: [], method: 'fallback_client' };
      try {
        ocrRes = extractTextWithDriveOcr(tempFile);
      } finally {
        try { tempFile.setTrashed(true); } catch (_) {}
      }
      return jsonOut({
        ok: !!(ocrRes && ocrRes.ok),
        bridgeVersion: BRIDGE_VERSION,
        method: (ocrRes && ocrRes.method) || '',
        text: (ocrRes && ocrRes.text) || '',
        tables: (ocrRes && Array.isArray(ocrRes.tables)) ? ocrRes.tables : [],
        error: (ocrRes && ocrRes.error) || ''
      });
    }

    if (action === 'markInboxDone') {
      const authFile = getAuthorizedFileById(req.fileId, [dirs.inbox]);
      if (!authFile.ok) return jsonOut(authFile);
      const f = authFile.file;
      try {
        f.moveTo(dirs.inboxDone);
      } catch (mvErr) {
        // Fallback nếu bản Apps Script cũ
        dirs.inboxDone.addFile(f);
        dirs.inbox.removeFile(f);
      }
      const queue = scanInboxTrigger();
      return jsonOut({ ok: true, remaining: Object.keys(queue.items || {}).length });
    }

    if (action === 'getEmailBackupConfig') {
      const cfg = loadEmailBackupConfig();
      let triggerCount = 0;
      try {
        triggerCount = ScriptApp.getProjectTriggers().filter(function(t) {
          return t.getHandlerFunction() === 'emailBackupTrigger';
        }).length;
      } catch (_) {}
      let remainingQuota = -1;
      try { remainingQuota = MailApp.getRemainingDailyQuota(); } catch (_) {}
      return jsonOut({
        ok: true,
        bridgeVersion: BRIDGE_VERSION,
        config: cfg,
        triggerCount: triggerCount,
        remainingQuota: remainingQuota
      });
    }

    if (action === 'setEmailBackupConfig') {
      const enabled = req.enabled === true;
      const recipientsList = parseEmailRecipients(req.recipients);
      if (enabled && !recipientsList.length) {
        return jsonOut({ ok: false, error: 'Vui lòng nhập ít nhất 1 địa chỉ Email hợp lệ để bật tự động gửi sao lưu.' });
      }
      const allowedFreq = ['daily', 'weekly', 'monthly'];
      const frequency = allowedFreq.indexOf(String(req.frequency || 'weekly')) >= 0 ? String(req.frequency) : 'weekly';
      const weekday = Math.min(7, Math.max(1, Number(req.weekday) || 7));
      const hour = Math.min(23, Math.max(0, Number(req.hour) || 20));
      const includeMedia = req.includeMedia !== false;

      const prev = loadEmailBackupConfig();
      const nextCfg = {
        enabled: enabled,
        recipients: recipientsList.join(', '),
        frequency: frequency,
        weekday: weekday,
        hour: hour,
        includeMedia: includeMedia,
        lastSentAt: prev.lastSentAt || '',
        lastStatus: prev.lastStatus || '',
        lastSizeKB: prev.lastSizeKB || 0,
        updatedAt: new Date().toISOString()
      };
      saveEmailBackupConfig(nextCfg);
      const triggerCount = syncEmailBackupTrigger(nextCfg);
      appendAuditLog(
        dirs,
        'email_backup_cfg',
        (enabled ? ('Bật gửi sao lưu Email (' + frequency + ') tới ' + nextCfg.recipients) : 'Tắt gửi sao lưu Email tự động'),
        actorLabel,
        actorId
      );
      let remainingQuota = -1;
      try { remainingQuota = MailApp.getRemainingDailyQuota(); } catch (_) {}
      return jsonOut({
        ok: true,
        bridgeVersion: BRIDGE_VERSION,
        config: nextCfg,
        triggerCount: triggerCount,
        remainingQuota: remainingQuota
      });
    }

    if (action === 'sendEmailBackupNow') {
      const res = sendEmailBackupCore(dirs, 'manual', req.recipients, req.includeMedia, actorLabel, actorId);
      return jsonOut(res);
    }

    if (action === 'archiveClassifiedFile') {
      const catKey = ARCHIVE_SUBFOLDERS[String(req.category || '')] ? String(req.category) : 'other';
      const archiveRoot = getOrCreateFolder(dirs.root, SUBFOLDERS.archiveRoot);
      const targetFolderName = ARCHIVE_SUBFOLDERS[catKey];
      const targetFolder = getOrCreateFolder(archiveRoot, targetFolderName);
      let finalFile = null;

      if (req.fileId) {
        const authFile = getAuthorizedFileById(String(req.fileId), [dirs.root]);
        if (!authFile.ok) return jsonOut(authFile);
        const existingFile = authFile.file;
        try {
          existingFile.moveTo(targetFolder);
        } catch (mvErr) {
          targetFolder.addFile(existingFile);
          try { dirs.inbox.removeFile(existingFile); } catch (_) {}
        }
        finalFile = existingFile;
        // Làm sạch khỏi hàng chờ Inbox để không báo lại là file mới
        try { scanInboxTrigger(false); } catch (_) {}
      } else if (req.base64) {
        const fileName = String(req.fileName || ('TaiLieu_' + Date.now()));
        const mimeType = String(req.mimeType || 'application/octet-stream');
        const bytes = Utilities.base64Decode(String(req.base64));
        const blob = Utilities.newBlob(bytes, mimeType, fileName);
        finalFile = targetFolder.createFile(blob);
      } else {
        return jsonOut({ ok: false, error: 'Thiếu fileId hoặc base64 để phân loại lưu trữ.' });
      }

      appendAuditLog(
        dirs,
        'archive_file',
        'Lưu "' + finalFile.getName() + '" vào ' + SUBFOLDERS.archiveRoot + '/' + targetFolderName,
        actorLabel,
        actorId
      );
      return jsonOut({
        ok: true,
        bridgeVersion: BRIDGE_VERSION,
        category: catKey,
        folderName: SUBFOLDERS.archiveRoot + '/' + targetFolderName,
        folderUrl: targetFolder.getUrl(),
        fileId: finalFile.getId(),
        fileName: finalFile.getName(),
        fileUrl: finalFile.getUrl()
      });
    }

    return jsonOut({ ok: false, error: 'Lệnh không hợp lệ: ' + action });
  } catch (err) {
    return jsonOut({ ok: false, error: 'Lỗi Apps Script: ' + (err && err.message ? err.message : String(err)) });
  }
}

/* ==========================================================================
   TỰ ĐỘNG GỬI BẢN SAO LƯU QUA EMAIL DỰ PHÒNG (CHỐNG MẤT TÀI KHOẢN DRIVE)
   ========================================================================== */
function parseEmailRecipients(raw) {
  const parts = String(raw || '').split(/[,;\s\n]+/).map(function(s) { return s.trim(); }).filter(Boolean);
  const valid = [];
  const rx = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  for (let i = 0; i < parts.length; i++) {
    const em = parts[i];
    if (rx.test(em) && valid.indexOf(em.toLowerCase()) < 0) {
      valid.push(em.toLowerCase());
    }
    if (valid.length >= 3) break;
  }
  return valid;
}

function loadEmailBackupConfig() {
  const def = {
    enabled: false,
    recipients: '',
    frequency: 'weekly',
    weekday: 7, // Chủ nhật
    hour: 20,
    includeMedia: true,
    lastSentAt: '',
    lastStatus: '',
    lastSizeKB: 0,
    updatedAt: ''
  };
  try {
    const raw = PropertiesService.getScriptProperties().getProperty(EMAIL_BACKUP_PROP_KEY);
    if (!raw) return def;
    return Object.assign(def, JSON.parse(raw));
  } catch (_) {
    return def;
  }
}

function saveEmailBackupConfig(cfg) {
  PropertiesService.getScriptProperties().setProperty(EMAIL_BACKUP_PROP_KEY, JSON.stringify(cfg));
}

function syncEmailBackupTrigger(cfg) {
  const existing = ScriptApp.getProjectTriggers();
  existing.forEach(function(t) {
    if (t.getHandlerFunction() === 'emailBackupTrigger') {
      ScriptApp.deleteTrigger(t);
    }
  });
  if (!cfg || !cfg.enabled) return 0;

  const hour = Math.min(23, Math.max(0, Number(cfg.hour) || 20));
  if (cfg.frequency === 'daily') {
    ScriptApp.newTrigger('emailBackupTrigger').timeBased().everyDays(1).atHour(hour).create();
    return 1;
  }
  if (cfg.frequency === 'monthly') {
    ScriptApp.newTrigger('emailBackupTrigger').timeBased().onMonthDay(1).atHour(hour).create();
    return 1;
  }
  const weekDays = [
    ScriptApp.WeekDay.MONDAY,
    ScriptApp.WeekDay.TUESDAY,
    ScriptApp.WeekDay.WEDNESDAY,
    ScriptApp.WeekDay.THURSDAY,
    ScriptApp.WeekDay.FRIDAY,
    ScriptApp.WeekDay.SATURDAY,
    ScriptApp.WeekDay.SUNDAY
  ];
  const wdIdx = Math.min(7, Math.max(1, Number(cfg.weekday) || 7)) - 1;
  ScriptApp.newTrigger('emailBackupTrigger').timeBased().onWeekDay(weekDays[wdIdx]).atHour(hour).create();
  return 1;
}

function sendEmailBackupCore(dirs, reason, overrideRecipients, overrideIncludeMedia, actorLabel, actorId) {
  const cfg = loadEmailBackupConfig();
  const recipients = parseEmailRecipients(overrideRecipients || cfg.recipients);
  if (!recipients.length) {
    return { ok: false, error: 'Chưa cấu hình địa chỉ Email nhận sao lưu hợp lệ.' };
  }

  let coreObj = readJsonFile(dirs.sync, CORE_FILENAME, null);
  let coreSource = CORE_FILENAME;
  if (!coreObj) {
    coreObj = readJsonFile(dirs.sync, CORE_PREV_FILENAME, null);
    coreSource = CORE_PREV_FILENAME;
  }
  if (!coreObj) {
    return { ok: false, error: 'Chưa có dữ liệu trên Google Drive để gửi sao lưu (hãy bấm Đẩy dữ liệu lên Drive trước).' };
  }

  const wantMedia = (overrideIncludeMedia !== undefined && overrideIncludeMedia !== null)
    ? (overrideIncludeMedia === true)
    : (cfg.includeMedia !== false);
  const mediaObj = wantMedia ? readJsonFile(dirs.sync, MEDIA_FILENAME, null) : null;
  const tplObj = readJsonFile(dirs.sync, TEMPLATE_FILENAME, null);

  const tz = Session.getScriptTimeZone() || 'Asia/Ho_Chi_Minh';
  const now = new Date();
  const dayStamp = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  const vnTime = Utilities.formatDate(now, tz, 'HH:mm dd/MM/yyyy');

  const MAX_EMAIL_BYTES = 16 * 1024 * 1024; // 16 MB an toàn dưới giới hạn 25 MB của Gmail
  let bundle = {
    type: 'chkn_email_bundle_v1',
    bridgeVersion: BRIDGE_VERSION,
    createdAt: now.toISOString(),
    source: coreSource,
    encrypted: !!(coreObj && coreObj.__chknEnc),
    core: coreObj,
    media: mediaObj,
    template: tplObj
  };
  let serialized = JSON.stringify(bundle);
  let mediaSkippedReason = '';
  const fileName = 'CHKN_SaoLuu_' + dayStamp + '.chknbackup';
  let blob = Utilities.newBlob(serialized, 'application/json', fileName);
  if (blob.getBytes().length > MAX_EMAIL_BYTES && mediaObj) {
    bundle.media = null;
    serialized = JSON.stringify(bundle);
    blob = Utilities.newBlob(serialized, 'application/json', fileName);
    mediaSkippedReason = 'Ảnh thẻ 3×4 vượt quá giới hạn 16 MB nên bản email này chỉ đính kèm Dữ liệu lõi + Biểu mẫu Excel.';
  }

  const sizeKB = Math.max(1, Math.round(blob.getBytes().length / 1024));
  const counts = extractCoreCounts(coreObj);
  const countLine = counts.known
    ? (counts.recCount + ' hồ sơ đào tạo · ' + counts.staffCount + ' nhân sự trực')
    : 'Dữ liệu đã mã hóa đầu-cuối AES-256-GCM';
  const encLine = (coreObj && coreObj.__chknEnc)
    ? '🔐 ĐÃ MÃ HÓA ĐẦU-CUỐI AES-256-GCM (cần Mật khẩu bảo mật hoặc Recovery Key 24 ký tự để mở)'
    : '📄 Dữ liệu JSON chuẩn (chưa bật mã hóa AES-256)';

  const subject = '[CHKN Quản Trị] Bản sao lưu dữ liệu ' + dayStamp + (reason === 'manual' ? ' (Gửi thủ công)' : ' (Tự động)');
  const plainBody =
    'HỆ THỐNG QUẢN TRỊ ĐỘI CHKN — BẢN SAO LƯU DỮ LIỆU ĐỊNH KỲ\n' +
    '------------------------------------------------------------\n' +
    '• Thời điểm tạo: ' + vnTime + '\n' +
    '• Nội dung: ' + countLine + '\n' +
    '• Kèm Ảnh thẻ 3×4: ' + (bundle.media ? 'Có' : ('Không' + (mediaSkippedReason ? ' (' + mediaSkippedReason + ')' : ''))) + '\n' +
    '• Kèm Biểu mẫu Excel: ' + (bundle.template ? 'Có' : 'Không') + '\n' +
    '• Bảo mật: ' + encLine + '\n' +
    '• Dung lượng tệp đính kèm: ' + sizeKB + ' KB (' + fileName + ')\n\n' +
    'CÁCH KHÔI PHỤC NẾU DRIVE GẶP SỰ CỐ:\n' +
    '1. Tải tệp đính kèm "' + fileName + '" về máy tính hoặc điện thoại.\n' +
    '2. Mở ứng dụng Quản trị Đội CHKN -> vào Tab 9 (Drive & Sao lưu).\n' +
    '3. Bấm "Khôi phục từ Gói Toàn phần (.chknbackup)" và chọn tệp vừa tải về.\n' +
    '   (Toàn bộ hồ sơ, lịch trực, chấm công, ảnh thẻ và biểu mẫu sẽ phục hồi 100%).\n';

  const htmlBody =
    '<div style="font-family:Arial,sans-serif;max-width:600px;line-height:1.55;color:#1e293b">' +
    '<h2 style="color:#0f766e;margin:0 0 8px">🛡️ Bản sao lưu Hệ thống Quản trị Đội CHKN</h2>' +
    '<p style="margin:0 0 12px;color:#475569">Bản sao lưu dự phòng độc lập ngoài Google Drive được tạo lúc <b>' + vnTime + '</b>.</p>' +
    '<table style="width:100%;border-collapse:collapse;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px">' +
    '<tr><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0"><b>Nội dung</b></td><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0">' + countLine + '</td></tr>' +
    '<tr><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0"><b>Ảnh thẻ 3×4</b></td><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0">' + (bundle.media ? '✅ Có kèm theo' : ('— Không kèm' + (mediaSkippedReason ? ' (' + mediaSkippedReason + ')' : ''))) + '</td></tr>' +
    '<tr><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0"><b>Biểu mẫu Excel</b></td><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0">' + (bundle.template ? '✅ Có kèm theo' : '— Không có') + '</td></tr>' +
    '<tr><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0"><b>Bảo mật</b></td><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0">' + encLine + '</td></tr>' +
    '<tr><td style="padding:8px 12px"><b>Tệp đính kèm</b></td><td style="padding:8px 12px"><code>' + fileName + '</code> (' + sizeKB + ' KB)</td></tr>' +
    '</table>' +
    '<div style="margin-top:14px;padding:10px 12px;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:8px">' +
    '<b>♻️ Cách khôi phục nhanh 1 chạm:</b><br>' +
    '1. Tải tệp <code>' + fileName + '</code> về máy.<br>' +
    '2. Mở App Quản trị CHKN → <b>Tab 9 (Drive &amp; Sao lưu)</b> → bấm <b>Khôi phục từ Gói Toàn phần (.chknbackup)</b> và chọn tệp vừa tải.' +
    '</div></div>';

  MailApp.sendEmail({
    to: recipients.join(','),
    subject: subject,
    body: plainBody,
    htmlBody: htmlBody,
    attachments: [blob]
  });

  cfg.lastSentAt = now.toISOString();
  cfg.lastStatus = 'Đã gửi thành công tới ' + recipients.join(', ') + ' (' + sizeKB + ' KB)';
  cfg.lastSizeKB = sizeKB;
  saveEmailBackupConfig(cfg);
  appendAuditLog(
    dirs,
    'email_backup_sent',
    'Gửi sao lưu Email (' + reason + ') tới ' + recipients.join(', ') + ' · ' + sizeKB + ' KB',
    actorLabel || 'Apps Script Trigger',
    actorId || 'trigger'
  );

  let remainingQuota = -1;
  try { remainingQuota = MailApp.getRemainingDailyQuota(); } catch (_) {}
  return {
    ok: true,
    bridgeVersion: BRIDGE_VERSION,
    sentAt: cfg.lastSentAt,
    recipients: recipients,
    fileName: fileName,
    sizeKB: sizeKB,
    includedMedia: !!bundle.media,
    mediaSkippedReason: mediaSkippedReason,
    remainingQuota: remainingQuota
  };
}

function emailBackupTrigger() {
  const cfg = loadEmailBackupConfig();
  if (!cfg.enabled || !parseEmailRecipients(cfg.recipients).length) return;
  const dirs = ensureStructure();
  try {
    sendEmailBackupCore(dirs, 'scheduled', null, null, 'Lịch tự động', 'trigger');
  } catch (err) {
    cfg.lastStatus = 'Lỗi gửi tự động: ' + (err && err.message ? err.message : String(err));
    saveEmailBackupConfig(cfg);
    appendAuditLog(dirs, 'email_backup_err', cfg.lastStatus, 'Lịch tự động', 'trigger');
  }
}

