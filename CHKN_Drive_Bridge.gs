/**
 * ============================================================================
 * CHKN_Drive_Bridge.gs (v1.3) — Cầu nối Google Drive, OCR Tiếng Việt Chuẩn
 * & Tự Động Đồng Bộ Liên Tục PC ↔ Điện Thoại
 * Dành cho Hệ thống Quản trị Đội Cứu Hỏa Khẩn Nguy (CHKN)
 * ----------------------------------------------------------------------------
 * HƯỚNG DẪN CÀI ĐẶT CHUẨN CHỈ CHO MỤC OCR (3 PHÚT):
 * 1. Mở https://script.google.com -> bấm "Dự án mới" (New project),
 *    đặt tên: CHKN_Drive_Bridge
 * 2. Xóa toàn bộ mã mặc định trong tệp Code.gs và DÁN TOÀN BỘ mã này vào.
 * 3. Đổi SECRET_PIN ở dòng bên dưới thành mã PIN riêng của bạn (VD: 'CHKN2026').
 * 4. [BẮT BUỘC ĐỂ BẬT GOOGLE OCR TIẾNG VIỆT ĐỌC PDF SCAN / ẢNH / WORD / EXCEL]:
 *    - Ở thanh công cụ bên trái, mục "Dịch vụ" (Services) -> bấm dấu "+"
 *    - Tìm và chọn "Drive API" (giữ nguyên định danh "Drive", bản v3 hoặc v2 đều chạy tốt)
 *    - Bấm "Thêm" (Add).
 * 5. Bấm nút "Triển khai" (Deploy) ở góc trên phải -> "Tùy chọn triển khai mới" (New deployment):
 *    - Chọn loại (biểu tượng bánh răng): "Ứng dụng web" (Web app)
 *    - Thực thi dưới dạng (Execute as): "Tôi" (Me)
 *    - Người có quyền truy cập (Who has access): "Bất kỳ ai" (Anyone)
 *      [An toàn tuyệt đối vì mọi yêu cầu đều khóa bằng SECRET_PIN]
 *    -> Bấm "Triển khai" (Deploy), cấp quyền truy cập Google Drive (nếu hiện cảnh báo
 *       "Google hasn't verified this app" -> bấm Advanced / Nâng cao -> Go to CHKN_Drive_Bridge (unsafe) -> Allow).
 *    -> Copy đường link Web App (kết thúc bằng /exec) dán vào Tab 9 của App CHKN!
 *
 * LƯU Ý KHI CẬP NHẬT LẠI CODE MỚI TRÊN APPS SCRIPT ĐÃ CÓ SẴN:
 * - Dán code mới -> bấm Lưu (Ctrl+S) -> bấm "Triển khai" (Deploy) ->
 *   "Quản lý các tùy chọn triển khai" (Manage deployments) -> bấm biểu tượng Bút chì ✏️ ->
 *   mục Phiên bản (Version) chọn "Phiên bản mới" (New version) -> bấm "Triển khai" (Deploy)
 *   để giữ nguyên đường link /exec cũ mà áp dụng ngay code mới!
 * ============================================================================
 */

const SECRET_PIN = 'CHKN2026'; // <-- ĐỔI MÃ PIN BÍ MẬT CỦA RIÊNG BẠN TẠI ĐÂY
const BRIDGE_VERSION = '1.3';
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

function isDriveAdvancedEnabled() {
  return (typeof Drive !== 'undefined' && !!(Drive.Files && Drive.Files.copy));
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

function cleanupTempDriveFile(fileId) {
  if (!fileId) return;
  try {
    if (typeof Drive !== 'undefined' && Drive.Files) {
      if (typeof Drive.Files.remove === 'function') {
        Drive.Files.remove(fileId);
        return;
      }
      if (typeof Drive.Files.del === 'function') {
        Drive.Files.del(fileId);
        return;
      }
    }
  } catch (_) {}
  try {
    DriveApp.getFileById(fileId).setTrashed(true);
  } catch (_) {}
}

/**
 * Trích xuất văn bản từ Google Docs nhưng GIỮ NGUYÊN CẤU TRÚC HÀNG BẢNG:
 * Ghép các ô trên cùng 1 hàng bằng " | " trên 1 dòng duy nhất để App CHKN
 * khớp chính xác 100% (MNV + Họ và tên + Chức vụ + Mã khóa học riêng) trên cùng dòng!
 */
function extractStructuredDocText(doc) {
  const lines = [];

  function walkContainer(container) {
    if (!container || typeof container.getNumChildren !== 'function') return;
    const n = container.getNumChildren();
    for (let i = 0; i < n; i++) {
      const child = container.getChild(i);
      const type = child.getType();
      if (type === DocumentApp.ElementType.TABLE) {
        const tbl = child.asTable();
        const rCount = tbl.getNumRows();
        for (let r = 0; r < rCount; r++) {
          const row = tbl.getRow(r);
          const cCount = row.getNumCells();
          const cells = [];
          for (let c = 0; c < cCount; c++) {
            const cellTxt = String(row.getCell(c).getText() || '')
              .replace(/\r?\n+/g, ' ')
              .replace(/\s+/g, ' ')
              .trim();
            if (cellTxt) cells.push(cellTxt);
          }
          if (cells.length) lines.push(cells.join(' | '));
        }
      } else if (
        type === DocumentApp.ElementType.PARAGRAPH ||
        type === DocumentApp.ElementType.LIST_ITEM
      ) {
        const pTxt = String(child.asText().getText() || '').trim();
        if (pTxt) lines.push(pTxt);
      } else if (typeof child.getNumChildren === 'function') {
        walkContainer(child);
      }
    }
  }

  try {
    const header = doc.getHeader();
    if (header) walkContainer(header);
  } catch (_) {}
  walkContainer(doc.getBody());
  try {
    const footer = doc.getFooter();
    if (footer) walkContainer(footer);
  } catch (_) {}

  const joined = lines.join('\n').trim();
  return joined || String(doc.getBody().getText() || '').trim();
}

/**
 * Trích xuất văn bản từ Google Sheets (ghép từng hàng bằng " | ")
 */
function extractStructuredSpreadsheetText(ss) {
  const lines = [];
  const sheets = ss.getSheets();
  for (let s = 0; s < sheets.length; s++) {
    const sh = sheets[s];
    lines.push('=== SHEET: ' + sh.getName() + ' ===');
    const vals = sh.getDataRange().getDisplayValues();
    for (let r = 0; r < vals.length; r++) {
      const rowCells = [];
      for (let c = 0; c < vals[r].length; c++) {
        const v = String(vals[r][c] || '').replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim();
        if (v) rowCells.push(v);
      }
      if (rowCells.length) lines.push(rowCells.join(' | '));
    }
  }
  return lines.join('\n').trim();
}

/**
 * Copy & chuyển đổi định dạng bằng Drive API (tương thích cả Drive API v3 và v2)
 */
function convertWithDriveApi(fileId, targetMimeType, useOcrVi) {
  const tmpName = '__CHKN_OCR_TMP_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
  try {
    // Thử cú pháp Drive API v3 trước (mặc định trên Apps Script mới)
    const argsV3 = { supportsAllDrives: true };
    if (useOcrVi) argsV3.ocrLanguage = 'vi';
    const copiedV3 = Drive.Files.copy(
      { name: tmpName, mimeType: targetMimeType },
      fileId,
      argsV3
    );
    if (copiedV3 && copiedV3.id) return copiedV3.id;
  } catch (v3Err) {
    // Fallback sang cú pháp Drive API v2
    const argsV2 = { convert: true, supportsAllDrives: true };
    if (useOcrVi) {
      argsV2.ocr = true;
      argsV2.ocrLanguage = 'vi';
    }
    const copiedV2 = Drive.Files.copy(
      { title: tmpName, mimeType: targetMimeType },
      fileId,
      argsV2
    );
    if (copiedV2 && copiedV2.id) return copiedV2.id;
  }
  return null;
}

/**
 * Đọc văn bản tiếng Việt chuẩn chỉ từ:
 * - PDF scan / PDF điện tử
 * - Ảnh chụp (JPG, PNG, WEBP, BMP, GIF, TIFF)
 * - Word (.docx, .doc) & Google Docs
 * - Excel (.xlsx, .xls) & Google Sheets
 * - Văn bản thuần (.txt, .csv)
 */
function extractTextWithDriveOcr(file) {
  const mime = String(file.getMimeType() || '').toLowerCase();
  const name = String(file.getName() || '');
  const lowerName = name.toLowerCase();

  // 1. Google Docs có sẵn
  if (mime === 'application/vnd.google-apps.document') {
    const doc = DocumentApp.openById(file.getId());
    return { ok: true, method: 'gdoc', text: extractStructuredDocText(doc) };
  }

  // 2. Google Sheets có sẵn
  if (mime === 'application/vnd.google-apps.spreadsheet') {
    const ss = SpreadsheetApp.openById(file.getId());
    return { ok: true, method: 'gsheet', text: extractStructuredSpreadsheetText(ss) };
  }

  // 3. File văn bản thuần / CSV
  if (mime.indexOf('text/') === 0 || /\.csv$/i.test(lowerName)) {
    return { ok: true, method: 'text', text: file.getBlob().getDataAsString('UTF-8') };
  }

  // 4. File Excel (.xlsx / .xls) -> chuyển tạm sang Google Sheets để đọc toàn bộ các dòng/cột
  const isExcel =
    mime.indexOf('spreadsheetml') >= 0 ||
    mime === 'application/vnd.ms-excel' ||
    /\.(xlsx|xls)$/i.test(lowerName);

  if (isExcel && isDriveAdvancedEnabled()) {
    let tempSheetId = null;
    try {
      tempSheetId = convertWithDriveApi(file.getId(), 'application/vnd.google-apps.spreadsheet', false);
      if (tempSheetId) {
        const ssText = extractStructuredSpreadsheetText(SpreadsheetApp.openById(tempSheetId));
        cleanupTempDriveFile(tempSheetId);
        if (ssText && ssText.trim().length > 5) {
          return { ok: true, method: 'drive_sheet_vi', text: ssText };
        }
      }
    } catch (xlErr) {
      cleanupTempDriveFile(tempSheetId);
      return { ok: false, method: 'fallback_client', error: String(xlErr), text: '' };
    }
  }

  // 5. PDF scan / Ảnh chụp / Word (.docx, .doc) -> Google Drive OCR Tiếng Việt ('vi')
  const canOcrDoc =
    mime === 'application/pdf' ||
    mime.indexOf('image/') === 0 ||
    mime.indexOf('wordprocessingml') >= 0 ||
    mime === 'application/msword' ||
    /\.(pdf|png|jpe?g|webp|bmp|gif|tiff?|docx?)$/i.test(lowerName);

  if (canOcrDoc && isDriveAdvancedEnabled()) {
    let tempDocId = null;
    try {
      const isWord = mime.indexOf('wordprocessingml') >= 0 || mime === 'application/msword' || /\.docx?$/i.test(lowerName);
      tempDocId = convertWithDriveApi(file.getId(), 'application/vnd.google-apps.document', !isWord);
      if (tempDocId) {
        const docText = extractStructuredDocText(DocumentApp.openById(tempDocId));
        cleanupTempDriveFile(tempDocId);
        if (docText && docText.trim().length > 10) {
          return { ok: true, method: isWord ? 'drive_docx_vi' : 'drive_ocr_vi', text: docText };
        }
      }
    } catch (ocrErr) {
      cleanupTempDriveFile(tempDocId);
      return { ok: false, method: 'fallback_client', error: String(ocrErr), text: '' };
    }
  }

  // Khi chưa bật Drive API Service -> trả cờ fallback để App PWA tự quét bằng OCR 300 DPI tích hợp
  return { ok: false, method: 'fallback_client', text: '', name: name };
}

/**
 * Quét thư mục 05_HopThu_QuyetDinh_DaoTao và cập nhật CHKN_Inbox_Queue.json.
 * Có thể gắn làm Time-driven Trigger (mỗi 5–10 phút hoặc theo giờ) để chạy ngầm tự động!
 */
function scanInboxTrigger(forceRescan) {
  const lock = LockService.getScriptLock();
  const gotLock = lock.tryLock(25000);
  try {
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
      if (!isForce && existing && existing.lastUpdated === lastUpd && existing.ocrOk && existing.status !== 'error') {
        continue;
      }
      // Nếu trước đó chưa bật Drive API (needsClientParse) mà nay đã bật Drive API -> tự OCR lại luôn!
      if (!isForce && existing && existing.lastUpdated === lastUpd && !existing.ocrOk && !isDriveAdvancedEnabled()) {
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
        ocrError: ocrRes.error || '',
        needsClientParse: !ocrRes.ok,
        status: 'pending'
      };
      changed = true;
    }

    // Loại bỏ các file đã chuyển sang Da_Xu_Ly hoặc bị xóa khỏi hộp thư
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
  } finally {
    if (gotLock) lock.releaseLock();
  }
}

function getCanonicalCoreUpdatedAt(dirs) {
  const coreObj = readJsonFile(dirs.sync, CORE_FILENAME, null);
  if (coreObj && coreObj.updatedAt) return coreObj.updatedAt;
  const coreFile = findFileInFolder(dirs.sync, CORE_FILENAME);
  return coreFile ? coreFile.getLastUpdated().toISOString() : null;
}

function handlePingAction() {
  const dirs = ensureStructure();
  const mediaFile = findFileInFolder(dirs.sync, MEDIA_FILENAME);
  const inboxQueue = scanInboxTrigger(false);
  const pendingCount = Object.keys(inboxQueue.items || {}).length;
  return jsonOut({
    ok: true,
    bridgeVersion: BRIDGE_VERSION,
    rootFolder: { id: dirs.root.getId(), name: dirs.root.getName(), url: dirs.root.getUrl() },
    folders: {
      sync: dirs.sync.getUrl(),
      backup: dirs.backup.getUrl(),
      schedExport: dirs.schedExport.getUrl(),
      hrExport: dirs.hrExport.getUrl(),
      inbox: dirs.inbox.getUrl()
    },
    coreUpdatedAt: getCanonicalCoreUpdatedAt(dirs),
    mediaUpdatedAt: mediaFile ? mediaFile.getLastUpdated().toISOString() : null,
    pendingInboxCount: pendingCount,
    driveOcrEnabled: isDriveAdvancedEnabled()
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
      version: BRIDGE_VERSION,
      driveOcrEnabled: isDriveAdvancedEnabled(),
      message: 'Cầu nối Google Drive & OCR Đội CHKN đang hoạt động. Vui lòng kết nối từ ứng dụng CHKN bằng Mã PIN.'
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
      return handlePingAction();
    }

    if (action === 'getMeta') {
      const coreObj = readJsonFile(dirs.sync, CORE_FILENAME, null);
      const mediaObj = readJsonFile(dirs.sync, MEDIA_FILENAME, null);
      const inboxQueue = readJsonFile(dirs.sync, INBOX_QUEUE_FILENAME, { items: {} });
      return jsonOut({
        ok: true,
        bridgeVersion: BRIDGE_VERSION,
        driveOcrEnabled: isDriveAdvancedEnabled(),
        coreUpdatedAt: coreObj ? (coreObj.updatedAt || null) : null,
        mediaHash: mediaObj ? (mediaObj.mediaHash || null) : null,
        pendingInboxCount: Object.keys(inboxQueue.items || {}).length
      });
    }

    if (action === 'pullCore') {
      const coreObj = readJsonFile(dirs.sync, CORE_FILENAME, null);
      return jsonOut({ ok: true, data: coreObj });
    }

    if (action === 'pushCore') {
      const lock = LockService.getScriptLock();
      lock.waitLock(20000);
      try {
        // Nếu thiết bị gửi kèm mốc baseUpdatedAt mà trên Drive đã có bản mới hơn từ máy khác -> báo conflict để App tự gộp an toàn
        if (req.baseUpdatedAt) {
          const currentCore = readJsonFile(dirs.sync, CORE_FILENAME, null);
          if (currentCore && currentCore.updatedAt && currentCore.updatedAt !== req.baseUpdatedAt) {
            return jsonOut({
              ok: true,
              conflict: true,
              updatedAt: currentCore.updatedAt,
              remoteData: currentCore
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
          updatedAt: payload.updatedAt,
          fileUrl: file.getUrl(),
          backupName: backupName
        });
      } finally {
        lock.releaseLock();
      }
    }

    if (action === 'pullMedia') {
      const mediaObj = readJsonFile(dirs.sync, MEDIA_FILENAME, null);
      return jsonOut({ ok: true, data: mediaObj });
    }

    if (action === 'pushMedia') {
      const lock = LockService.getScriptLock();
      lock.waitLock(20000);
      try {
        const payload = req.payload || {};
        payload.updatedAt = new Date().toISOString();
        const file = writeTextFileInPlace(dirs.sync, MEDIA_FILENAME, JSON.stringify(payload));
        return jsonOut({ ok: true, updatedAt: payload.updatedAt, mediaHash: payload.mediaHash || '', fileUrl: file.getUrl() });
      } finally {
        lock.releaseLock();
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
        driveOcrEnabled: isDriveAdvancedEnabled(),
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
      const queue = scanInboxTrigger(false);
      const item = (queue.items && queue.items[created.getId()]) || null;
      return jsonOut({ ok: true, id: created.getId(), name: created.getName(), url: created.getUrl(), item: item });
    }

    if (action === 'markInboxDone') {
      if (!req.fileId) return jsonOut({ ok: false, error: 'Thiếu fileId.' });
      try {
        const f = DriveApp.getFileById(req.fileId);
        f.moveTo(dirs.inboxDone);
      } catch (mvErr) {
        const f2 = DriveApp.getFileById(req.fileId);
        dirs.inboxDone.addFile(f2);
        dirs.inbox.removeFile(f2);
      }
      const queue = scanInboxTrigger(false);
      return jsonOut({ ok: true, remaining: Object.keys(queue.items || {}).length });
    }

    return jsonOut({ ok: false, error: 'Lệnh không hợp lệ: ' + action });
  } catch (err) {
    return jsonOut({ ok: false, error: 'Lỗi Apps Script: ' + (err && err.message ? err.message : String(err)) });
  }
}
