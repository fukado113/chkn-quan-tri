/* ==========================================================================
   19. CHẾ ĐỘ CHẠY THỬ AN TOÀN (SAFE SANDBOX MODE — TÁCH RIÊNG 100%)
       - Trước khi chạy thử: tự chụp bản sao toàn bộ dữ liệu thật (localStorage
         + IndexedDB hồ sơ đào tạo & ảnh thẻ) lưu vào kho riêng chkn_safe_sandbox_db.
       - Trong lúc chạy thử: KHÓA CỨNG mọi lệnh ghi lên Google Drive / điện thoại
         (pushCore, pushMedia, pushTemplate, archiveClassifiedFile, createBackup...),
         nhưng VẪN CHO PHÉP gọi Google Drive OCR (uploadToInbox) để test đọc PDF!
       - Bấm "↩️ Hủy hết & Quay về dữ liệu thật": khôi phục 100% về nguyên trạng
         trước lúc chạy thử.
       - 0 byte thay đổi trên 11 tệp nghiệp vụ lõi & js/11-drive-sync-inbox.js.
   ========================================================================== */
'use strict';

const SAFE_SANDBOX_FLAG_KEY = 'chkn.safe_sandbox_active_v1';
const SAFE_SANDBOX_DB_NAME = 'chkn_safe_sandbox_db';
const SAFE_SANDBOX_STORE = 'snapshots';
const SAFE_SANDBOX_SNAP_ID = 'active_real_backup';

const SAFE_SANDBOX_LS_KEYS = [
  'chkn.unified.v1',
  'chkn.annual_ledger.v1',
  'chkn.equipment.sandbox.v1',
  'chkn_drive_bridge_cfg_v1',
  'chkn_training_history_v1',
  'chkn.intake_fingerprints.v1',
  'chkn.auto_intake_log.v1',
  'chkn.roster_lock.v1',
  'chkn.export_hide_expired.v1'
];

function getSafeSandboxLsKeys() {
  const keys = new Set(SAFE_SANDBOX_LS_KEYS);
  if (typeof getRegisteredLocalStorageKeys === 'function') {
    for (const k of getRegisteredLocalStorageKeys()) keys.add(k);
  }
  return Array.from(keys);
}

const SAFE_SANDBOX_BLOCKED_DRIVE_ACTIONS = new Set([
  'pushCore',
  'pushMedia',
  'pushTemplate',
  'createBackup',
  'archiveClassifiedFile',
  'markInboxDone',
  'sendEmailBackupNow',
  'setEmailBackupConfig',
  'setScanTrigger',
  'revokeDevice'
]);

let safeSandboxMemSnapshot = null; // Fallback cho môi trường test không có IndexedDB

function isSafeSandboxActive() {
  try {
    return !!localStorage.getItem(SAFE_SANDBOX_FLAG_KEY);
  } catch (_) {
    return false;
  }
}

function getSafeSandboxMeta() {
  try {
    const raw = localStorage.getItem(SAFE_SANDBOX_FLAG_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

function openSafeSandboxDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    const req = indexedDB.open(SAFE_SANDBOX_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SAFE_SANDBOX_STORE)) {
        db.createObjectStore(SAFE_SANDBOX_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveSafeSandboxSnapshot(snap) {
  safeSandboxMemSnapshot = snap;
  try {
    const db = await openSafeSandboxDb();
    if (!db) return true;
    await new Promise((resolve, reject) => {
      const tx = db.transaction(SAFE_SANDBOX_STORE, 'readwrite');
      tx.objectStore(SAFE_SANDBOX_STORE).put({ id: SAFE_SANDBOX_SNAP_ID, ...snap });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch (_) {
    return true;
  }
}

async function loadSafeSandboxSnapshot() {
  try {
    const db = await openSafeSandboxDb();
    if (db) {
      const res = await new Promise((resolve, reject) => {
        const tx = db.transaction(SAFE_SANDBOX_STORE, 'readonly');
        const req = tx.objectStore(SAFE_SANDBOX_STORE).get(SAFE_SANDBOX_SNAP_ID);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
      db.close();
      if (res) return res;
    }
  } catch (_) {}
  return safeSandboxMemSnapshot;
}

async function clearSafeSandboxSnapshot() {
  safeSandboxMemSnapshot = null;
  try {
    const db = await openSafeSandboxDb();
    if (!db) return;
    await new Promise((resolve, reject) => {
      const tx = db.transaction(SAFE_SANDBOX_STORE, 'readwrite');
      tx.objectStore(SAFE_SANDBOX_STORE).delete(SAFE_SANDBOX_SNAP_ID);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (_) {}
}

function updateSafeSandboxUi() {
  const active = isSafeSandboxActive();
  const meta = getSafeSandboxMeta();
  const banner = document.getElementById('safeSandboxBanner');
  if (banner) banner.hidden = !active;
  const tmEl = document.getElementById('safeSandboxTime');
  if (tmEl && meta && meta.startedAtLabel) {
    tmEl.textContent = `(Chụp dữ liệu gốc lúc ${meta.startedAtLabel})`;
  }
  const menuBtn = document.getElementById('btnMenuSafeSandbox');
  if (menuBtn) {
    menuBtn.textContent = active ? '↩️ Thoát Chạy thử & Về dữ liệu thật' : '🧪 Bật Chế độ Chạy thử An toàn';
  }
  const intakeBtn = document.getElementById('btnIntakeSafeSandbox');
  if (intakeBtn) {
    intakeBtn.textContent = active ? '🧪 Đang chạy thử an toàn (Đã khóa Drive)' : '🧪 Bật Chạy thử An toàn';
    intakeBtn.classList.toggle('warn', active);
  }
}

/**
 * Bật Chế độ Chạy thử An toàn:
 * 1. Lưu toàn bộ dữ liệu thật hiện có vào chkn_safe_sandbox_db.
 * 2. Khóa cứng chiều đẩy lên Google Drive (chỉ cho phép gọi Google Drive OCR đọc file).
 */
async function enterSafeSandboxMode() {
  if (isSafeSandboxActive()) {
    updateSafeSandboxUi();
    if (typeof showToast === 'function') showToast('🧪 Ứng dụng đang ở Chế độ Chạy thử An toàn rồi!', 'ok');
    return { ok: true, alreadyActive: true };
  }

  if (typeof flushSaveStateNow === 'function') flushSaveStateNow();

  const lsDump = {};
  for (const k of getSafeSandboxLsKeys()) {
    try {
      const v = localStorage.getItem(k);
      lsDump[k] = v === null ? null : v;
    } catch (_) {
      lsDump[k] = null;
    }
  }

  const dbRecords = (typeof records !== 'undefined' && Array.isArray(records))
    ? JSON.parse(JSON.stringify(records))
    : [];

  const now = new Date();
  const startedAtLabel = now.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) +
    ' ' + now.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });

  await saveSafeSandboxSnapshot({
    createdAt: now.toISOString(),
    startedAtLabel,
    lsDump,
    dbRecords
  });

  try {
    localStorage.setItem(SAFE_SANDBOX_FLAG_KEY, JSON.stringify({
      active: true,
      createdAt: now.toISOString(),
      startedAtLabel
    }));
  } catch (_) {}

  installSafeSandboxDriveGuard();
  updateSafeSandboxUi();
  if (typeof showToast === 'function') {
    showToast('🧪 ĐÃ BẬT CHẾ ĐỘ CHẠY THỬ AN TOÀN! Đã chụp bảo vệ dữ liệu thật & khóa đẩy lên Drive. Anh cứ test thoải mái!', 'ok');
  }
  return { ok: true, startedAtLabel };
}

/**
 * Thoát Chế độ Chạy thử & Khôi phục 100% dữ liệu thật trước lúc test.
 */
async function exitSafeSandboxAndRestore(skipConfirm = false) {
  if (!isSafeSandboxActive()) {
    updateSafeSandboxUi();
    return { ok: false, notActive: true };
  }
  if (!skipConfirm && typeof confirm === 'function') {
    const ok = confirm('Hủy toàn bộ thay đổi thử nghiệm vừa rồi và quay về 100% dữ liệu thật trước lúc chạy thử?');
    if (!ok) return { ok: false, cancelled: true };
  }

  const snap = await loadSafeSandboxSnapshot();
  if (!snap || !snap.lsDump) {
    try { localStorage.removeItem(SAFE_SANDBOX_FLAG_KEY); } catch (_) {}
    updateSafeSandboxUi();
    if (typeof showToast === 'function') showToast('⚠️ Không tìm thấy điểm chụp tạm, đã tắt Chế độ Chạy thử.', 'warn');
    return { ok: false, missingSnapshot: true };
  }

  // 1. Khôi phục toàn bộ localStorage keys về đúng nguyên trạng ban đầu
  const restoreKeys = new Set([...getSafeSandboxLsKeys(), ...Object.keys(snap.lsDump || {})]);
  for (const k of restoreKeys) {
    try {
      const v = snap.lsDump[k];
      if (v === null || v === undefined) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    } catch (_) {}
  }

  // 2. Tắt cờ Chạy thử & dọn snapshot tạm
  try { localStorage.removeItem(SAFE_SANDBOX_FLAG_KEY); } catch (_) {}
  await clearSafeSandboxSnapshot();

  // 3. Khôi phục IndexedDB hồ sơ đào tạo & ảnh thẻ
  if (typeof saveAllToDB === 'function' && Array.isArray(snap.dbRecords)) {
    try {
      await saveAllToDB(snap.dbRecords, { silentSync: true });
    } catch (_) {}
  } else if (typeof records !== 'undefined' && Array.isArray(snap.dbRecords)) {
    records.splice(0, records.length, ...snap.dbRecords);
  }

  // 4. Nạp lại bộ nhớ RAM & giao diện cho tất cả phân hệ
  if (typeof loadState === 'function') loadState();
  if (typeof loadDriveConfig === 'function') loadDriveConfig();
  if (typeof loadAnnualLedger === 'function') loadAnnualLedger();
  if (typeof loadEquipItems === 'function') loadEquipItems();
  else if (typeof loadEquipVault === 'function') loadEquipVault();
  if (typeof syncControlsFromState === 'function') syncControlsFromState();
  if (typeof renderAll === 'function') renderAll();
  if (typeof renderAnnualTab === 'function') renderAnnualTab();
  if (typeof renderEquipTab === 'function') renderEquipTab();
  if (typeof renderAutoIntakeLogUi === 'function') renderAutoIntakeLogUi();
  if (typeof renderDashActionStrip === 'function') renderDashActionStrip();

  updateSafeSandboxUi();
  if (typeof showToast === 'function') {
    showToast('✅ Đã xóa sạch dữ liệu chạy thử và khôi phục 100% dữ liệu thật ban đầu!', 'ok');
  }
  return { ok: true, restoredRecords: (snap.dbRecords || []).length };
}

async function toggleSafeSandboxMode() {
  if (isSafeSandboxActive()) return exitSafeSandboxAndRestore(false);
  return enterSafeSandboxMode();
}

/**
 * Cài lá chắn khóa cứng mọi thao tác GHI lên Google Drive trong lúc đang Chạy thử.
 * Vẫn cho phép uploadToInbox (Google Drive OCR) để anh test đọc PDF siêu chuẩn!
 */
function installSafeSandboxDriveGuard() {
  const g = typeof globalThis !== 'undefined' ? globalThis : window;
  if (!g || g.__chknSafeSandboxGuarded) return;

  if (typeof g.callDriveBridge === 'function') {
    const origCall = g.callDriveBridge;
    g.callDriveBridge = async function guardedCallDriveBridge(action, payload, opts) {
      if (isSafeSandboxActive() && SAFE_SANDBOX_BLOCKED_DRIVE_ACTIONS.has(String(action || ''))) {
        return {
          ok: false,
          blockedBySandbox: true,
          error: 'Đang ở Chế độ Chạy thử An toàn — đã chặn ghi lên Google Drive thật.'
        };
      }
      return origCall(action, payload, opts);
    };
  }

  if (typeof g.syncWithDriveAuto === 'function') {
    const origSync = g.syncWithDriveAuto;
    g.syncWithDriveAuto = async function guardedSyncWithDriveAuto(trigger, opts) {
      if (isSafeSandboxActive()) {
        return { ok: false, status: 'sandbox-blocked' };
      }
      return origSync(trigger, opts);
    };
  }

  if (typeof g.pushAllToDrive === 'function') {
    const origPush = g.pushAllToDrive;
    g.pushAllToDrive = async function guardedPushAllToDrive(alsoBackup, opts) {
      if (isSafeSandboxActive()) {
        if (typeof showToast === 'function') {
          showToast('🧪 Đang ở Chế độ Chạy thử An toàn — ĐÃ KHÓA không cho đẩy dữ liệu lên Google Drive thật!', 'warn');
        }
        return { ok: false, status: 'sandbox-blocked' };
      }
      return origPush(alsoBackup, opts);
    };
  }

  if (typeof g.saveAndSyncAnnualLedgerToDrive === 'function') {
    const origAnnualSave = g.saveAndSyncAnnualLedgerToDrive;
    g.saveAndSyncAnnualLedgerToDrive = async function guardedAnnualSave() {
      if (isSafeSandboxActive()) {
        if (typeof saveAnnualLedger === 'function') saveAnnualLedger();
        if (typeof showToast === 'function') {
          showToast('🧪 Đang ở Chế độ Chạy thử — chỉ lưu nháp trên máy, ĐÃ KHÓA không đẩy lên Drive thật!', 'warn');
        }
        return { ok: true, sandboxOnly: true };
      }
      return origAnnualSave();
    };
  }

  g.__chknSafeSandboxGuarded = true;
}

installSafeSandboxDriveGuard();

if (typeof window !== 'undefined') {
  window.addEventListener('DOMContentLoaded', () => {
    installSafeSandboxDriveGuard();
    updateSafeSandboxUi();
  });
}
