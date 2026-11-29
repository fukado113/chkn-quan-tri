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
const BRIDGE_VERSION = '2.0';

const SUBFOLDERS = {
  sync: '01_DongBo_HeThong',
  backup: '02_SaoLuu_DinhKy',
  schedExport: '03_Xuat_LichTruc_ChamCong',
  hrExport: '04_Xuat_HoSo_DaoTao',
  inbox: '05_HopThu_QuyetDinh_DaoTao'
};

const CORE_FILENAME = 'CHKN_Core_Latest.json';
const CORE_PREV_FILENAME = 'CHKN_Core_Prev.json';
const MEDIA_FILENAME = 'CHKN_Media_Pack.json';
const TEMPLATE_FILENAME = 'CHKN_Template_Pack.json';
const INBOX_QUEUE_FILENAME = 'CHKN_Inbox_Queue.json';
const AUDIT_LOG_FILENAME = 'CHKN_Audit_Log.json';
const DEVICES_PROP_KEY = 'CHKN_DEVICES_V2';
const RATE_FAIL_CACHE_KEY = 'CHKN_AUTH_FAIL_COUNT';
const RATE_LOCK_CACHE_KEY = 'CHKN_AUTH_LOCKED_UNTIL';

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

function recordAuthFailure() {
  const cache = CacheService.getScriptCache();
  const cur = Number(cache.get(RATE_FAIL_CACHE_KEY) || '0') + 1;
  cache.put(RATE_FAIL_CACHE_KEY, String(cur), 900);
  if (cur >= 5) {
    const lockUntil = Date.now() + 15 * 60 * 1000;
    cache.put(RATE_LOCK_CACHE_KEY, String(lockUntil), 900);
  }
  return cur;
}

function clearAuthFailures() {
  const cache = CacheService.getScriptCache();
  cache.remove(RATE_FAIL_CACHE_KEY);
  cache.remove(RATE_LOCK_CACHE_KEY);
}

function checkRateLimitLocked() {
  const cache = CacheService.getScriptCache();
  const until = Number(cache.get(RATE_LOCK_CACHE_KEY) || '0');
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
  const rl = checkRateLimitLocked();
  if (rl.locked) return { ok: false, code: 'RATE_LIMITED', error: rl.error };

  const token = String(req.deviceToken || '').trim();
  if (token) {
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
      hit.lastSeenAt = new Date().toISOString();
      if (req.deviceLabel) hit.deviceLabel = String(req.deviceLabel).slice(0, 80);
      saveRegisteredDevices(devices);
      clearAuthFailures();
      return { ok: true, authType: 'token', device: hit };
    }
    recordAuthFailure();
    return { ok: false, code: 'INVALID_TOKEN', error: 'Mã thiết bị không hợp lệ hoặc đã bị xóa. Vui lòng đăng nhập lại bằng Mã PIN hoặc mã ghép nối.' };
  }

  if (req.pin && String(req.pin) === String(SECRET_PIN)) {
    clearAuthFailures();
    return { ok: true, authType: 'pin', device: null };
  }

  recordAuthFailure();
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
  return it.hasNext() ? it.next() : null;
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
    return { ok: true, method: 'gdoc', text: DocumentApp.openById(file.getId()).getBody().getText() };
  }
  // File văn bản thuần / CSV
  if (mime.indexOf('text/') === 0) {
    return { ok: true, method: 'text', text: file.getBlob().getDataAsString('UTF-8') };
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
        const docText = DocumentApp.openById(tempDocId).getBody().getText();
        try { DriveApp.getFileById(tempDocId).setTrashed(true); } catch (cleanErr) {}
        if (docText && docText.trim().length > 10) {
          return { ok: true, method: 'drive_ocr_vi', text: docText };
        }
      }
    } catch (ocrErr) {
      if (tempDocId) {
        try { DriveApp.getFileById(tempDocId).setTrashed(true); } catch (cleanErr) {}
      }
      return { ok: false, method: 'fallback_client', error: String(ocrErr), text: '' };
    }
  }

  // Với file Excel hoặc khi chưa bật Drive Advanced Service -> trả cờ fallback để App PWA tự đọc
  return { ok: false, method: 'fallback_client', text: '', name: name };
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
      const auth = authenticateRequest({ pin: p.pin, deviceToken: p.deviceToken });
      if (!auth.ok) return jsonOut(auth);
      return handlePingAction();
    }
    return jsonOut({
      ok: true,
      service: 'CHKN_Drive_Bridge',
      version: BRIDGE_VERSION,
      message: 'Cầu nối Google Drive Đội CHKN v2.0 đang hoạt động (hỗ trợ Mã hóa AES-256 & Quản lý thiết bị).'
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
      const rl = checkRateLimitLocked();
      if (rl.locked) return jsonOut({ ok: false, code: 'RATE_LIMITED', error: rl.error });
      const code = String(req.pairingCode || '').trim().toUpperCase();
      const cache = CacheService.getScriptCache();
      const cacheKey = 'CHKN_PAIR_' + code;
      const saved = code ? cache.get(cacheKey) : null;
      if (!saved) {
        recordAuthFailure();
        return jsonOut({ ok: false, code: 'INVALID_PAIRING_CODE', error: 'Mã ghép nối không đúng hoặc đã hết hạn (chỉ có hiệu lực 5 phút).' });
      }
      cache.remove(cacheKey);
      clearAuthFailures();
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

        // Lưu bản liền trước (CHKN_Core_Prev.json) để luôn có phương án tự lùi phiên bản nếu bản mới gặp sự cố
        if (curRaw && curRaw.length > 20) {
          writeTextFileInPlace(dirs.sync, CORE_PREV_FILENAME, curRaw);
        }

        const payload = req.payload || {};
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
      if (!req.fileId) return jsonOut({ ok: false, error: 'Thiếu fileId bản sao lưu.' });
      const f = DriveApp.getFileById(req.fileId);
      const data = JSON.parse(f.getBlob().getDataAsString('UTF-8'));
      return jsonOut({ ok: true, name: f.getName(), data: data });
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
        bridgeVersion: '1.2',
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
        bridgeVersion: '1.2',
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
        bridgeVersion: '1.2',
        triggerCount: created,
        schedule: cfgObj
      });
    }

    if (action === 'getInboxFileBase64') {
      if (!req.fileId) return jsonOut({ ok: false, error: 'Thiếu fileId.' });
      const f = DriveApp.getFileById(req.fileId);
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
      const queue = scanInboxTrigger();
      const item = (queue.items && queue.items[created.getId()]) || null;
      return jsonOut({ ok: true, id: created.getId(), name: created.getName(), url: created.getUrl(), item: item });
    }

    if (action === 'markInboxDone') {
      if (!req.fileId) return jsonOut({ ok: false, error: 'Thiếu fileId.' });
      try {
        const f = DriveApp.getFileById(req.fileId);
        f.moveTo(dirs.inboxDone);
      } catch (mvErr) {
        // Fallback nếu bản Apps Script cũ
        const f2 = DriveApp.getFileById(req.fileId);
        dirs.inboxDone.addFile(f2);
        dirs.inbox.removeFile(f2);
      }
      const queue = scanInboxTrigger();
      return jsonOut({ ok: true, remaining: Object.keys(queue.items || {}).length });
    }

    return jsonOut({ ok: false, error: 'Lệnh không hợp lệ: ' + action });
  } catch (err) {
    return jsonOut({ ok: false, error: 'Lỗi Apps Script: ' + (err && err.message ? err.message : String(err)) });
  }
}
