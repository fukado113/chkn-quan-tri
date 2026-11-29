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

const SUBFOLDERS = {
  sync: '01_DongBo_HeThong',
  backup: '02_SaoLuu_DinhKy',
  schedExport: '03_Xuat_LichTruc_ChamCong',
  hrExport: '04_Xuat_HoSo_DaoTao',
  inbox: '05_HopThu_QuyetDinh_DaoTao'
};

const CORE_FILENAME = 'CHKN_Core_Latest.json';
const MEDIA_FILENAME = 'CHKN_Media_Pack.json';
const INBOX_QUEUE_FILENAME = 'CHKN_Inbox_Queue.json';

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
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
      if (!p.pin || String(p.pin) !== String(SECRET_PIN)) {
        return jsonOut({ ok: false, error: 'Sai Mã PIN bảo mật. Vui lòng kiểm tra lại SECRET_PIN trong CHKN_Drive_Bridge.gs.' });
      }
      return handlePingAction();
    }
    return jsonOut({
      ok: true,
      service: 'CHKN_Drive_Bridge',
      version: '1.3',
      message: 'Cầu nối Google Drive Đội CHKN đang hoạt động. Vui lòng kết nối từ ứng dụng CHKN bằng Mã PIN.'
    });
  } catch (err) {
    return jsonOut({ ok: false, error: 'Lỗi Apps Script: ' + (err && err.message ? err.message : String(err)) });
  }
}

function doPost(e) {
  try {
    const rawBody = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const req = JSON.parse(rawBody);

    if (!req.pin || String(req.pin) !== String(SECRET_PIN)) {
      return jsonOut({ ok: false, error: 'Sai Mã PIN bảo mật. Vui lòng kiểm tra lại cấu hình trong Tab 9.' });
    }

    const action = String(req.action || 'ping');
    const dirs = ensureStructure();

    if (action === 'ping') {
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

    if (action === 'getMeta') {
      const coreObj = readJsonFile(dirs.sync, CORE_FILENAME, null);
      const mediaObj = readJsonFile(dirs.sync, MEDIA_FILENAME, null);
      const inboxQueue = readJsonFile(dirs.sync, INBOX_QUEUE_FILENAME, { items: {} });
      return jsonOut({
        ok: true,
        bridgeVersion: '1.3',
        coreUpdatedAt: coreObj ? (coreObj.updatedAt || null) : null,
        coreHash: coreObj ? (coreObj.coreHash || null) : null,
        deviceLabel: coreObj ? (coreObj.deviceLabel || '') : '',
        mediaHash: mediaObj ? (mediaObj.mediaHash || null) : null,
        pendingInboxCount: Object.keys(inboxQueue.items || {}).length
      });
    }

    if (action === 'pullCore') {
      const coreObj = readJsonFile(dirs.sync, CORE_FILENAME, null);
      return jsonOut({ ok: true, bridgeVersion: '1.3', data: coreObj });
    }

    if (action === 'pushCore') {
      const lock = LockService.getScriptLock();
      const gotLock = lock.tryLock(10000);
      if (!gotLock) {
        return jsonOut({ ok: false, code: 'LOCK_BUSY', error: 'Drive đang xử lý đồng bộ từ thiết bị khác, vui lòng thử lại sau vài giây.' });
      }
      try {
        const expectedUpdatedAt = String(req.expectedUpdatedAt || '');
        const forcePush = req.force === true;
        if (expectedUpdatedAt && !forcePush) {
          const curCore = readJsonFile(dirs.sync, CORE_FILENAME, null);
          const curUpdatedAt = curCore ? String(curCore.updatedAt || '') : '';
          if (curUpdatedAt && curUpdatedAt !== expectedUpdatedAt) {
            return jsonOut({
              ok: false,
              code: 'CONFLICT',
              error: 'Google Drive đã có bản cập nhật mới hơn từ thiết bị khác.',
              remoteUpdatedAt: curUpdatedAt,
              remoteDeviceLabel: (curCore && curCore.deviceLabel) || ''
            });
          }
        }

        const payload = req.payload || {};
        payload.updatedAt = new Date().toISOString();
        const file = writeTextFileInPlace(dirs.sync, CORE_FILENAME, JSON.stringify(payload, null, 2));

        let backupName = '';
        if (req.alsoBackup) {
          const dayStamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd');
          backupName = 'Backup_CHKN_' + dayStamp + '.json';
          writeTextFileInPlace(dirs.backup, backupName, JSON.stringify(payload, null, 2));
        }
        return jsonOut({
          ok: true,
          bridgeVersion: '1.3',
          updatedAt: payload.updatedAt,
          fileUrl: file.getUrl(),
          backupName: backupName
        });
      } finally {
        try { lock.releaseLock(); } catch (_) {}
      }
    }

    if (action === 'pullMedia') {
      const mediaObj = readJsonFile(dirs.sync, MEDIA_FILENAME, null);
      return jsonOut({ ok: true, data: mediaObj });
    }

    if (action === 'pushMedia') {
      const lock = LockService.getScriptLock();
      const gotLock = lock.tryLock(10000);
      if (!gotLock) {
        return jsonOut({ ok: false, code: 'LOCK_BUSY', error: 'Drive đang xử lý đồng bộ ảnh thẻ từ thiết bị khác.' });
      }
      try {
        const payload = req.payload || {};
        payload.updatedAt = new Date().toISOString();
        const file = writeTextFileInPlace(dirs.sync, MEDIA_FILENAME, JSON.stringify(payload));
        return jsonOut({ ok: true, updatedAt: payload.updatedAt, mediaHash: payload.mediaHash || '', fileUrl: file.getUrl() });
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
