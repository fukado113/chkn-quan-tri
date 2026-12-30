/* ==========================================================================
   15. KÉT LƯU TRỮ AN TOÀN 3 TẦNG (CHỐNG MẤT DỮ LIỆU)
       - Tầng 1: Bản sao IndexedDB bền vững (chkn_safety_vault_db) + Persistent Storage
                 + Tự phục hồi nếu localStorage bị xóa/đầy 5MB
       - Tầng 2: Tự động ghi file sao lưu xoay vòng 30 ngày ra thư mục thật trên Windows
                 (File System Access API trên Chrome/Edge hoặc window.CHKN_NATIVE trên App .exe/.apk)
       - Tầng 3: Liên kết trạng thái với đồng bộ Google Drive hiện có
       * Không thay đổi định dạng dữ liệu cũ · Không chạm 11 tệp nghiệp vụ lõi.
   ========================================================================== */
'use strict';

const SAFETY_VAULT_DB = 'chkn_safety_vault_db';
const SAFETY_VAULT_VER = 1;
const SAFETY_STORE_MIRROR = 'state_mirror';
const SAFETY_STORE_HANDLES = 'fs_handles';
const SAFETY_STORE_DAILY = 'daily_snapshots';
const SAFETY_VAULT_MAX_DAYS = 30;
const SAFETY_FOLDER_DEBOUNCE_MS = 2500;

const safetyVaultState = {
  dbReady: false,
  persisted: null,
  quotaUsedMB: 0,
  quotaTotalMB: 0,
  lastIdbMirrorAt: '',
  lastQuotaError: false,
  folderHandle: null,
  folderName: '',
  folderPermission: 'none', // none | prompt | granted | native
  lastFolderBackupAt: '',
  lastFolderError: '',
  nativeMode: false,
  folderDebounceTimer: null
};

function svNowLabel() {
  try {
    return new Date().toLocaleString('vi-VN', {
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      day: '2-digit', month: '2-digit', year: 'numeric'
    });
  } catch (_) {
    return new Date().toISOString();
  }
}

function svDateKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function openSafetyVaultDb() {
  return new Promise(resolve => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    try {
      const req = indexedDB.open(SAFETY_VAULT_DB, SAFETY_VAULT_VER);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(SAFETY_STORE_MIRROR)) db.createObjectStore(SAFETY_STORE_MIRROR);
        if (!db.objectStoreNames.contains(SAFETY_STORE_HANDLES)) db.createObjectStore(SAFETY_STORE_HANDLES);
        if (!db.objectStoreNames.contains(SAFETY_STORE_DAILY)) db.createObjectStore(SAFETY_STORE_DAILY);
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => { try { db.close(); } catch (_) {} };
        safetyVaultState.dbReady = true;
        resolve(db);
      };
      req.onerror = () => resolve(null);
    } catch (_) {
      resolve(null);
    }
  });
}

function svIdbGet(db, storeName, key) {
  return new Promise(resolve => {
    if (!db) return resolve(null);
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    } catch (_) {
      resolve(null);
    }
  });
}

function svIdbPut(db, storeName, key, val) {
  return new Promise(resolve => {
    if (!db) return resolve(false);
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(val, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch (_) {
      resolve(false);
    }
  });
}

function svIdbKeys(db, storeName) {
  return new Promise(resolve => {
    if (!db) return resolve([]);
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAllKeys();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    } catch (_) {
      resolve([]);
    }
  });
}

function svIdbDelete(db, storeName, key) {
  return new Promise(resolve => {
    if (!db) return resolve(false);
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch (_) {
      resolve(false);
    }
  });
}

function collectRegisteredDomainsSnap() {
  const domains = {};
  const list = typeof getRegisteredSyncDomains === 'function' ? getRegisteredSyncDomains() : [];
  for (const spec of list) {
    if (!spec || !spec.payloadKey) continue;
    try {
      if (typeof spec.exportSnapshot === 'function') {
        const snap = spec.exportSnapshot();
        if (snap != null) { domains[spec.payloadKey] = snap; continue; }
      }
      if (spec.lsKey) {
        const raw = localStorage.getItem(spec.lsKey);
        if (raw) domains[spec.payloadKey] = JSON.parse(raw);
      }
    } catch (_) {}
  }
  return domains;
}

function buildSafetyBackupBundle(statePayload = null) {
  const coreState = statePayload || (() => {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch (_) { return null; }
  })();
  const hrRecords = (typeof records !== 'undefined' && Array.isArray(records)) ? records : [];
  const hrSubjectsRaw = (typeof subjectCatalog !== 'undefined' && Array.isArray(subjectCatalog))
    ? subjectCatalog
    : ((typeof subjects !== 'undefined' && Array.isArray(subjects)) ? subjects : []);
  const hrSubjects = hrSubjectsRaw.map(s => (s && typeof s === 'object' ? { ...s } : s));
  const domains = collectRegisteredDomainsSnap();
  let equipSnap = domains.equipmentVaultSandbox || null;
  let annualSnap = domains.annualLedgerSandbox || null;
  if (!equipSnap) {
    try {
      const rawEq = localStorage.getItem('chkn.equipment.sandbox.v1');
      if (rawEq) equipSnap = JSON.parse(rawEq);
    } catch (_) {}
  }
  if (!annualSnap) {
    try {
      const rawAn = localStorage.getItem('chkn.annual_ledger.v1');
      if (rawAn) annualSnap = JSON.parse(rawAn);
    } catch (_) {}
  }
  return {
    schema: 'chkn-safety-vault-v1',
    savedAt: new Date().toISOString(),
    appVersion: (typeof APP_VERSION !== 'undefined' ? APP_VERSION : ''),
    state: coreState,
    training: {
      recordsCount: hrRecords.length,
      records: hrRecords,
      subjectCatalog: hrSubjects,
      subjects: hrSubjects
    },
    equipmentVault: equipSnap,
    annualLedger: annualSnap,
    domains
  };
}

async function pruneOldDailySnapshotsInIdb(db) {
  const keys = (await svIdbKeys(db, SAFETY_STORE_DAILY))
    .map(k => String(k))
    .filter(k => /^\d{4}-\d{2}-\d{2}$/.test(k))
    .sort();
  while (keys.length > SAFETY_VAULT_MAX_DAYS) {
    const oldest = keys.shift();
    if (oldest) await svIdbDelete(db, SAFETY_STORE_DAILY, oldest);
  }
}

async function mirrorStateToSafetyVault(payload, meta = {}) {
  if (!payload || typeof payload !== 'object') return;
  if (typeof isSafeSandboxActive === 'function' && isSafeSandboxActive()) return;
  if (meta && meta.quotaError) {
    safetyVaultState.lastQuotaError = true;
  }
  const db = await openSafetyVaultDb();
  if (db) {
    try {
      const nowIso = new Date().toISOString();
      const domains = collectRegisteredDomainsSnap();
      let equipmentVault = domains.equipmentVaultSandbox || null;
      let annualLedger = domains.annualLedgerSandbox || null;
      if (!equipmentVault) {
        try {
          const rawEq = localStorage.getItem('chkn.equipment.sandbox.v1');
          if (rawEq) equipmentVault = JSON.parse(rawEq);
        } catch (_) {}
      }
      if (!annualLedger) {
        try {
          const rawAn = localStorage.getItem('chkn.annual_ledger.v1');
          if (rawAn) annualLedger = JSON.parse(rawAn);
        } catch (_) {}
      }
      const entry = { savedAt: nowIso, payload, equipmentVault, annualLedger, domains };
      const ok = await svIdbPut(db, SAFETY_STORE_MIRROR, 'latest_state', entry);
      if (ok) {
        safetyVaultState.lastIdbMirrorAt = svNowLabel();
        await svIdbPut(db, SAFETY_STORE_DAILY, svDateKey(), entry);
        await pruneOldDailySnapshotsInIdb(db);
      }
    } finally {
      try { db.close(); } catch (_) {}
    }
  }
  if (meta && meta.quotaError && typeof showToast === 'function') {
    showToast('⚠️ Bộ nhớ localStorage (5MB) đã đầy — dữ liệu đã được lưu an toàn vào Két IndexedDB!', 'warn');
  }
  scheduleFolderBackupWrite();
  renderStorageVaultStatusUi();
}

function scheduleFolderBackupWrite() {
  const hasNative = !!(typeof window !== 'undefined' && window.CHKN_NATIVE && typeof window.CHKN_NATIVE.writeBackup === 'function');
  const hasHandle = !!(safetyVaultState.folderHandle && safetyVaultState.folderPermission === 'granted');
  if (!hasNative && !hasHandle) return;
  clearTimeout(safetyVaultState.folderDebounceTimer);
  safetyVaultState.folderDebounceTimer = setTimeout(() => {
    syncWindowsFolderBackupNow(false).catch(() => {});
  }, SAFETY_FOLDER_DEBOUNCE_MS);
}

async function verifyFolderHandlePermission(handle, askUser = false) {
  if (!handle || typeof handle.queryPermission !== 'function') return 'none';
  try {
    const opts = { mode: 'readwrite' };
    let perm = await handle.queryPermission(opts);
    if (perm === 'granted') return 'granted';
    if (askUser && typeof handle.requestPermission === 'function') {
      perm = await handle.requestPermission(opts);
      return perm;
    }
    return perm || 'prompt';
  } catch (_) {
    return 'none';
  }
}

async function writeTextToDirFile(dirHandle, fileName, text) {
  const fh = await dirHandle.getFileHandle(fileName, { create: true });
  const writable = await fh.createWritable();
  await writable.write(text);
  await writable.close();
}

async function pruneOldDailyBackupFilesInFolder(dirHandle) {
  if (!dirHandle || typeof dirHandle.entries !== 'function') return;
  const dailyFiles = [];
  try {
    for await (const [name, handle] of dirHandle.entries()) {
      if (handle && handle.kind === 'file' && /^CHKN_Backup_\d{4}-\d{2}-\d{2}\.json$/.test(name)) {
        dailyFiles.push(name);
      }
    }
    dailyFiles.sort();
    while (dailyFiles.length > SAFETY_VAULT_MAX_DAYS) {
      const oldest = dailyFiles.shift();
      if (oldest && typeof dirHandle.removeEntry === 'function') {
        await dirHandle.removeEntry(oldest).catch(() => {});
      }
    }
  } catch (_) {}
}

async function pickWindowsBackupFolder() {
  if (typeof window !== 'undefined' && window.CHKN_NATIVE && typeof window.CHKN_NATIVE.pickBackupFolder === 'function') {
    try {
      const res = await window.CHKN_NATIVE.pickBackupFolder();
      if (res && res.folderName) {
        safetyVaultState.nativeMode = true;
        safetyVaultState.folderName = res.folderName;
        safetyVaultState.folderPermission = 'native';
        await syncWindowsFolderBackupNow(true);
      }
    } catch (err) {
      if (typeof showToast === 'function') showToast('Không thể chọn thư mục: ' + (err.message || err), 'err');
    }
    renderStorageVaultStatusUi();
    return;
  }

  if (typeof window === 'undefined' || typeof window.showDirectoryPicker !== 'function') {
    if (typeof showToast === 'function') {
      showToast('Trình duyệt này không hỗ trợ ghi trực tiếp thư mục (hỗ trợ Chrome/Edge trên Windows hoặc App Windows .exe). Dữ liệu vẫn đang được bảo vệ bằng IndexedDB + Google Drive.', 'warn');
    }
    return;
  }

  try {
    const dirHandle = await window.showDirectoryPicker({ id: 'chkn-backup-folder', mode: 'readwrite' });
    safetyVaultState.folderHandle = dirHandle;
    safetyVaultState.folderName = dirHandle.name || 'Thư mục Windows';
    safetyVaultState.folderPermission = 'granted';
    safetyVaultState.lastFolderError = '';
    const db = await openSafetyVaultDb();
    if (db) {
      try {
        await svIdbPut(db, SAFETY_STORE_HANDLES, 'win_backup_dir', dirHandle);
      } finally {
        try { db.close(); } catch (_) {}
      }
    }
    await syncWindowsFolderBackupNow(true);
  } catch (err) {
    if (err && err.name !== 'AbortError') {
      safetyVaultState.lastFolderError = err.message || String(err);
      if (typeof showToast === 'function') showToast('Lỗi chọn thư mục sao lưu: ' + safetyVaultState.lastFolderError, 'err');
    }
  }
  renderStorageVaultStatusUi();
}

async function syncWindowsFolderBackupNow(manual = false) {
  const bundle = buildSafetyBackupBundle();
  const jsonText = JSON.stringify(bundle, null, 2);
  const dailyName = `CHKN_Backup_${svDateKey()}.json`;

  // 1. Ưu tiên cầu nối Native (App Windows Tauri .exe / App Android Capacitor .apk)
  if (typeof window !== 'undefined' && window.CHKN_NATIVE && typeof window.CHKN_NATIVE.writeBackup === 'function') {
    try {
      const res = await window.CHKN_NATIVE.writeBackup({
        latestFileName: 'CHKN_AutoBackup_Latest.json',
        dailyFileName: dailyName,
        content: jsonText,
        maxDays: SAFETY_VAULT_MAX_DAYS
      });
      safetyVaultState.nativeMode = true;
      safetyVaultState.folderPermission = 'native';
      if (res && res.folderName) safetyVaultState.folderName = res.folderName;
      safetyVaultState.lastFolderBackupAt = svNowLabel();
      safetyVaultState.lastFolderError = '';
      if (manual && typeof showToast === 'function') {
        showToast(`✅ Đã ghi sao lưu an toàn vào bộ nhớ máy (${dailyName})`);
      }
      renderStorageVaultStatusUi();
      return true;
    } catch (err) {
      safetyVaultState.lastFolderError = err.message || String(err);
      if (manual && typeof showToast === 'function') showToast('Lỗi ghi sao lưu máy: ' + safetyVaultState.lastFolderError, 'err');
      renderStorageVaultStatusUi();
      return false;
    }
  }

  // 2. Chế độ Chrome/Edge Windows (File System Access API)
  if (!safetyVaultState.folderHandle) {
    if (manual) await pickWindowsBackupFolder();
    return false;
  }

  const perm = await verifyFolderHandlePermission(safetyVaultState.folderHandle, manual);
  safetyVaultState.folderPermission = perm;
  if (perm !== 'granted') {
    if (manual && typeof showToast === 'function') {
      showToast('Hãy bấm "Cho phép" khi trình duyệt hỏi quyền ghi vào thư mục sao lưu.', 'warn');
    }
    renderStorageVaultStatusUi();
    return false;
  }

  try {
    await writeTextToDirFile(safetyVaultState.folderHandle, 'CHKN_AutoBackup_Latest.json', jsonText);
    await writeTextToDirFile(safetyVaultState.folderHandle, dailyName, jsonText);
    await pruneOldDailyBackupFilesInFolder(safetyVaultState.folderHandle);
    safetyVaultState.lastFolderBackupAt = svNowLabel();
    safetyVaultState.lastFolderError = '';
    if (manual && typeof showToast === 'function') {
      showToast(`✅ Đã ghi file sao lưu vào thư mục "${safetyVaultState.folderName}" (${dailyName})`);
    }
    renderStorageVaultStatusUi();
    return true;
  } catch (err) {
    safetyVaultState.lastFolderError = err.message || String(err);
    if (manual && typeof showToast === 'function') {
      showToast('Lỗi ghi file vào thư mục Windows: ' + safetyVaultState.lastFolderError, 'err');
    }
    renderStorageVaultStatusUi();
    return false;
  }
}

function assignStateDirectlyFromPayload(raw) {
  if (!raw || typeof raw !== 'object' || typeof state === 'undefined' || !state) return;
  if (Array.isArray(raw.staff)) state.staff = raw.staff;
  if (Array.isArray(raw.leaves)) state.leaves = raw.leaves;
  if (raw.config && typeof raw.config === 'object') Object.assign(state.config, raw.config);
  if (raw.schedDays && typeof raw.schedDays === 'object') state.schedDays = raw.schedDays;
  if (raw.cellOverrides && typeof raw.cellOverrides === 'object') state.cellOverrides = raw.cellOverrides;
  if (typeof raw.nextUid === 'number' && raw.nextUid > 0) state.nextUid = raw.nextUid;
  state.noteEdited = !!raw.noteEdited;
  state.noteText = raw.noteText || '';
  state.noteMonthKey = raw.noteMonthKey || '';
}

async function applySafetyBackupBundle(bundle) {
  if (!bundle || typeof bundle !== 'object' || !bundle.state) {
    throw new Error('Tệp sao lưu không hợp lệ hoặc thiếu dữ liệu lõi.');
  }
  let quotaFailed = false;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(bundle.state));
  } catch (_) {
    quotaFailed = true;
    assignStateDirectlyFromPayload(bundle.state);
    if (typeof showToast === 'function') {
      showToast('⚠️ Bộ nhớ localStorage (5MB) đầy — đã nạp thẳng dữ liệu khôi phục vào bộ nhớ phiên & Két IDB!', 'warn');
    }
  }
  if (!quotaFailed && typeof loadState === 'function') loadState();
  if (bundle.training && Array.isArray(bundle.training.records) && typeof records !== 'undefined') {
    const incomingSubjects = Array.isArray(bundle.training.subjectCatalog) && bundle.training.subjectCatalog.length
      ? bundle.training.subjectCatalog
      : (Array.isArray(bundle.training.subjects) ? bundle.training.subjects : null);
    if (incomingSubjects && incomingSubjects.length) {
      if (typeof subjectCatalog !== 'undefined' && Array.isArray(subjectCatalog)) {
        subjectCatalog.length = 0;
        incomingSubjects.forEach(s => subjectCatalog.push(s));
      } else if (typeof subjects !== 'undefined' && Array.isArray(subjects)) {
        subjects.length = 0;
        incomingSubjects.forEach(s => subjects.push(s));
      }
    }
    records.length = 0;
    bundle.training.records.forEach(r => records.push(r));
    if (typeof saveAllToDB === 'function') await saveAllToDB(records, { silentSync: true });
  }

  const appliedDomainKeys = new Set();
  const domainSpecs = typeof getRegisteredSyncDomains === 'function' ? getRegisteredSyncDomains() : [];
  if (bundle.domains && typeof bundle.domains === 'object') {
    for (const spec of domainSpecs) {
      if (!spec || !spec.payloadKey || !(spec.payloadKey in bundle.domains)) continue;
      const val = bundle.domains[spec.payloadKey];
      if (!val || typeof val !== 'object') continue;
      try {
        if (typeof spec.applySnapshot === 'function') {
          await spec.applySnapshot(val, { silentSync: true });
        } else if (spec.lsKey) {
          localStorage.setItem(spec.lsKey, JSON.stringify(val));
        }
        appliedDomainKeys.add(spec.payloadKey);
      } catch (_) {}
    }
  }
  if (!appliedDomainKeys.has('equipmentVaultSandbox') && bundle.equipmentVault && typeof bundle.equipmentVault === 'object') {
    try {
      localStorage.setItem('chkn.equipment.sandbox.v1', JSON.stringify(bundle.equipmentVault));
      if (typeof loadEquipItems === 'function') loadEquipItems();
      if (typeof renderEquipTab === 'function') renderEquipTab();
    } catch (_) {}
  }
  if (!appliedDomainKeys.has('annualLedgerSandbox') && bundle.annualLedger && typeof bundle.annualLedger === 'object') {
    try {
      localStorage.setItem('chkn.annual_ledger.v1', JSON.stringify(bundle.annualLedger));
      if (typeof loadAnnualLedger === 'function') loadAnnualLedger();
      if (typeof renderAnnualTab === 'function') renderAnnualTab();
    } catch (_) {}
  }
  await mirrorStateToSafetyVault(bundle.state, { quotaError: quotaFailed });
  if (typeof renderAll === 'function') renderAll();
  if (typeof renderDashboardTab === 'function') renderDashboardTab();
}

async function restoreFromWindowsBackupFolder() {
  if (typeof window !== 'undefined' && window.CHKN_NATIVE && typeof window.CHKN_NATIVE.readLatestBackup === 'function') {
    try {
      const txt = await window.CHKN_NATIVE.readLatestBackup();
      if (!txt) {
        if (typeof showToast === 'function') showToast('Chưa có file sao lưu trong thư mục máy.', 'warn');
        return;
      }
      if (!confirm('Khôi phục toàn bộ dữ liệu từ bản sao lưu mới nhất trên máy? Dữ liệu hiện tại trên màn hình sẽ được thay bằng bản sao lưu này.')) return;
      await applySafetyBackupBundle(JSON.parse(txt));
      if (typeof showToast === 'function') showToast('✅ Đã khôi phục dữ liệu thành công từ ổ đĩa!');
    } catch (err) {
      if (typeof showToast === 'function') showToast('Lỗi khôi phục: ' + (err.message || err), 'err');
    }
    return;
  }

  if (!safetyVaultState.folderHandle) {
    if (typeof showToast === 'function') showToast('Hãy bấm "Chọn thư mục sao lưu Windows" trước.', 'warn');
    return;
  }
  const perm = await verifyFolderHandlePermission(safetyVaultState.folderHandle, true);
  safetyVaultState.folderPermission = perm;
  if (perm !== 'granted') return;

  try {
    const fh = await safetyVaultState.folderHandle.getFileHandle('CHKN_AutoBackup_Latest.json');
    const file = await fh.getFile();
    const txt = await file.text();
    const parsed = JSON.parse(txt);
    if (!confirm(`Khôi phục dữ liệu từ "${safetyVaultState.folderName}/CHKN_AutoBackup_Latest.json" (lưu lúc ${parsed.savedAt || 'không rõ'})?`)) return;
    await applySafetyBackupBundle(parsed);
    if (typeof showToast === 'function') showToast('✅ Đã khôi phục toàn bộ dữ liệu từ thư mục ổ đĩa Windows!');
  } catch (err) {
    if (typeof showToast === 'function') showToast('Không đọc được bản sao lưu trong thư mục: ' + (err.message || err), 'err');
  }
  renderStorageVaultStatusUi();
}

async function restoreStateFromVaultIfMissing() {
  let hasLocal = false;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw && raw.length > 10) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && (Array.isArray(parsed.staff) || parsed.schedDays)) {
        hasLocal = true;
      }
    }
  } catch (_) {}
  if (hasLocal) return false;

  const db = await openSafetyVaultDb();
  if (!db) return false;
  let mirrored = null;
  try {
    mirrored = await svIdbGet(db, SAFETY_STORE_MIRROR, 'latest_state');
  } finally {
    try { db.close(); } catch (_) {}
  }
  if (mirrored && mirrored.payload && typeof mirrored.payload === 'object') {
    let quotaFailed = false;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(mirrored.payload));
    } catch (_) {
      quotaFailed = true;
      assignStateDirectlyFromPayload(mirrored.payload);
    }
    if (!quotaFailed && typeof loadState === 'function') loadState();
    try {
      if (mirrored.equipmentVault && !localStorage.getItem('chkn.equipment.sandbox.v1')) {
        localStorage.setItem('chkn.equipment.sandbox.v1', JSON.stringify(mirrored.equipmentVault));
      }
      if (mirrored.annualLedger && !localStorage.getItem('chkn.annual_ledger.v1')) {
        localStorage.setItem('chkn.annual_ledger.v1', JSON.stringify(mirrored.annualLedger));
      }
      if (mirrored.domains && typeof mirrored.domains === 'object' && typeof getRegisteredSyncDomains === 'function') {
        for (const dom of getRegisteredSyncDomains()) {
          if (dom && dom.lsKey && mirrored.domains[dom.payloadKey] && !localStorage.getItem(dom.lsKey)) {
            localStorage.setItem(dom.lsKey, JSON.stringify(mirrored.domains[dom.payloadKey]));
          }
        }
      }
    } catch (_) {}
    if (typeof renderAll === 'function') renderAll();
    if (typeof showToast === 'function') {
      showToast('🛡️ Đã tự động phục hồi dữ liệu từ Két IndexedDB bền vững!', 'ok');
    }
    return true;
  }
  return false;
}

function renderStorageVaultStatusUi() {
  const elT1 = document.getElementById('svTier1Text');
  const elT2 = document.getElementById('svTier2Text');
  const elT3 = document.getElementById('svTier3Text');
  const elBadge = document.getElementById('svOverallBadge');
  if (!elT1 && !elT2 && !elT3 && !elBadge) return;

  if (elT1) {
    const persTxt = safetyVaultState.persisted === true
      ? 'Đã khóa bền vững (Persistent)'
      : (safetyVaultState.persisted === false ? 'Chế độ chuẩn' : 'Đang kiểm tra');
    const qTxt = safetyVaultState.quotaTotalMB > 0
      ? ` · Dùng ${safetyVaultState.quotaUsedMB.toFixed(1)}/${Math.round(safetyVaultState.quotaTotalMB)} MB`
      : '';
    const lastTxt = safetyVaultState.lastIdbMirrorAt ? ` · Lưu lúc ${safetyVaultState.lastIdbMirrorAt}` : '';
    elT1.textContent = `${persTxt}${qTxt}${lastTxt}`;
  }

  if (elT2) {
    if (safetyVaultState.nativeMode) {
      elT2.textContent = `App máy (${safetyVaultState.folderName || 'Bộ nhớ cục bộ'})${safetyVaultState.lastFolderBackupAt ? ' · Ghi lúc ' + safetyVaultState.lastFolderBackupAt : ''}`;
    } else if (safetyVaultState.folderHandle) {
      const permLbl = safetyVaultState.folderPermission === 'granted'
        ? 'Đang tự động ghi 30 ngày'
        : 'Bấm "Ghi ngay" để cấp quyền lại cho phiên này';
      elT2.textContent = `Thư mục "${safetyVaultState.folderName}" · ${permLbl}${safetyVaultState.lastFolderBackupAt ? ' · ' + safetyVaultState.lastFolderBackupAt : ''}`;
    } else if (typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function') {
      elT2.textContent = 'Chưa chọn thư mục ổ đĩa Windows (bấm nút bên dưới để bật tự sao lưu 30 ngày)';
    } else {
      elT2.textContent = 'Khả dụng trên Chrome/Edge Windows hoặc App Windows/Android riêng';
    }
  }

  if (elT3) {
    const driveOk = typeof isDriveBridgeConfigured === 'function' && isDriveBridgeConfigured();
    const lastDrive = (typeof driveCfg !== 'undefined' && driveCfg && driveCfg.lastSyncAt) ? driveCfg.lastSyncAt : '';
    elT3.textContent = driveOk
      ? `Đã kết nối Google Drive${lastDrive ? ' · Đồng bộ gần nhất: ' + lastDrive : ''}`
      : 'Chưa cấu hình cầu nối Google Drive ở khung bên dưới';
  }

  if (elBadge) {
    const tierCount = (safetyVaultState.dbReady ? 1 : 0)
      + ((safetyVaultState.folderPermission === 'granted' || safetyVaultState.folderPermission === 'native') ? 1 : 0)
      + ((typeof isDriveBridgeConfigured === 'function' && isDriveBridgeConfigured()) ? 1 : 0);
    elBadge.textContent = `Đang bảo vệ ${tierCount}/3 tầng`;
    elBadge.className = tierCount >= 2 ? 'badge ok' : 'badge warn';
  }
}

async function initStorageVault() {
  if (typeof window !== 'undefined' && window.CHKN_NATIVE && typeof window.CHKN_NATIVE.getBackupInfo === 'function') {
    try {
      const info = await window.CHKN_NATIVE.getBackupInfo();
      if (info) {
        safetyVaultState.nativeMode = true;
        safetyVaultState.folderName = info.folderName || 'Thư mục App';
        safetyVaultState.folderPermission = 'native';
      }
    } catch (_) {}
  }

  if (typeof navigator !== 'undefined' && navigator.storage) {
    try {
      if (typeof navigator.storage.persisted === 'function') {
        let isPersisted = await navigator.storage.persisted();
        if (!isPersisted && typeof navigator.storage.persist === 'function') {
          isPersisted = await navigator.storage.persist();
        }
        safetyVaultState.persisted = !!isPersisted;
      }
      if (typeof navigator.storage.estimate === 'function') {
        const est = await navigator.storage.estimate();
        if (est && est.quota) {
          safetyVaultState.quotaUsedMB = (est.usage || 0) / (1024 * 1024);
          safetyVaultState.quotaTotalMB = est.quota / (1024 * 1024);
        }
      }
    } catch (_) {}
  }

  const db = await openSafetyVaultDb();
  if (db) {
    try {
      await restoreStateFromVaultIfMissing();
      const savedHandle = await svIdbGet(db, SAFETY_STORE_HANDLES, 'win_backup_dir');
      if (savedHandle) {
        safetyVaultState.folderHandle = savedHandle;
        safetyVaultState.folderName = savedHandle.name || 'Thư mục Windows';
        safetyVaultState.folderPermission = await verifyFolderHandlePermission(savedHandle, false);
      }
      const existingMirror = await svIdbGet(db, SAFETY_STORE_MIRROR, 'latest_state');
      if (existingMirror && existingMirror.savedAt) {
        safetyVaultState.lastIdbMirrorAt = svNowLabel();
      } else {
        try {
          const curRaw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
          if (curRaw && typeof curRaw === 'object') {
            await svIdbPut(db, SAFETY_STORE_MIRROR, 'latest_state', {
              savedAt: new Date().toISOString(),
              payload: curRaw
            });
            safetyVaultState.lastIdbMirrorAt = svNowLabel();
          }
        } catch (_) {}
      }
    } finally {
      try { db.close(); } catch (_) {}
    }
  }

  renderStorageVaultStatusUi();
}

function switchSyncSubTab(key = 'backup') {
  const valid = ['backup', 'security', 'settings'];
  const target = valid.includes(key) ? key : 'backup';
  valid.forEach(k => {
    const pane = document.getElementById(`syncSubPane-${k}`);
    const btn = document.getElementById(`syncSubTabBtn-${k}`);
    const active = k === target;
    if (pane) pane.hidden = !active;
    if (btn) {
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    }
  });
  try { sessionStorage.setItem('chkn_sync_subtab', target); } catch (_) {}
}

async function runUnifiedBackupNow() {
  const btn = document.getElementById('btnUnifiedBackupNow');
  const statusEl = document.getElementById('unifiedBackupStatusLine');
  if (btn) btn.disabled = true;
  if (statusEl) {
    statusEl.hidden = false;
    statusEl.textContent = '⏳ Đang sao lưu toàn phần (IndexedDB · Google Drive · Email · Ổ đĩa)...';
  }

  const parts = [];
  try {
    // 1. Luôn bảo đảm Tầng 1 (IndexedDB) mới nhất
    try {
      const curState = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (curState) {
        await mirrorStateToSafetyVault(curState);
        parts.push('IndexedDB ✓');
      }
    } catch (_) {}

    // 2. Google Drive (Đẩy + Tạo snapshot theo ngày)
    const driveReady = typeof isDriveBridgeConfigured === 'function' && isDriveBridgeConfigured();
    if (driveReady) {
      try {
        const okDrive = typeof pushAllToDrive === 'function' ? await pushAllToDrive(true) : false;
        if (okDrive && typeof createDriveSnapshotBackup === 'function') await createDriveSnapshotBackup();
        parts.push(okDrive ? 'Drive ✓' : 'Drive ✕');
      } catch (_) {
        parts.push('Drive ✕');
      }
    } else {
      parts.push('Drive (chưa nối)');
    }

    // 3. Email dự phòng (nếu đã bật checkbox & có người nhận)
    const emailOn = !!(document.getElementById('chkEmailBackupEnabled')?.checked);
    const emailTo = String(document.getElementById('inpEmailBackupRecipients')?.value || '').trim();
    if (driveReady && emailOn && emailTo && typeof sendEmailBackupNowUi === 'function') {
      try {
        const okEmail = await sendEmailBackupNowUi();
        parts.push(okEmail === false ? 'Email ✕' : 'Email ✓');
      } catch (_) {
        parts.push('Email ✕');
      }
    }

    // 4. Thư mục ổ cứng Windows / Bộ nhớ App Native (nếu đã kích hoạt)
    const hasFolder = safetyVaultState.nativeMode || (safetyVaultState.folderHandle && safetyVaultState.folderPermission === 'granted');
    if (hasFolder) {
      const okDisk = await syncWindowsFolderBackupNow(false);
      parts.push(okDisk ? 'Ổ đĩa ✓' : 'Ổ đĩa ✕');
    }

    const summary = `✅ Sao lưu hoàn tất (${svNowLabel()}): ${parts.join(' · ')}`;
    if (statusEl) statusEl.textContent = summary;
    if (typeof showToast === 'function') showToast(summary, 'ok');
  } finally {
    if (btn) btn.disabled = false;
    renderStorageVaultStatusUi();
  }
}

const ROSTER_LOCK_KEY = 'chkn.roster_lock.v1';

function isRosterLocked() {
  const hasRecs = (typeof records !== 'undefined' && Array.isArray(records) && records.length > 0);
  if (!hasRecs) return false;
  try {
    const v = localStorage.getItem(ROSTER_LOCK_KEY);
    return v !== '0'; // Mặc định BẬT khóa khi đã có danh sách Đội CHKN
  } catch (_) {
    return true;
  }
}

function syncRosterLockButtonUi() {
  const btn = document.getElementById('btnHrRosterLock');
  if (!btn) return;
  const count = (typeof records !== 'undefined' && Array.isArray(records)) ? records.length : 0;
  const locked = isRosterLocked();
  if (!count) {
    btn.textContent = '🔓 Chưa có DS Đội';
    btn.className = 'btn sm ghost';
    btn.title = 'Nạp danh sách gốc Đội CHKN trước, sau đó hệ thống sẽ tự khóa để chống lọt người ngoài Đội';
    return;
  }
  if (locked) {
    btn.textContent = `🔒 Khóa DS Đội (${count})`;
    btn.className = 'btn sm teal';
    btn.title = 'ĐANG KHÓA: Mọi file Excel/Word/Thông tin A–Z/OCR chỉ cập nhật đúng MNV & Họ tên trong danh sách Đội CHKN này, tự động bỏ qua người ngoài Đội. Bấm để tạm mở khóa.';
  } else {
    btn.textContent = `🔓 Đang mở DS (${count})`;
    btn.className = 'btn sm warn';
    btn.title = 'ĐANG MỞ KHÓA: Cho phép thêm người mới khi nạp file Excel/Word. Bấm để khóa lại danh sách cố định Đội CHKN.';
  }
}

function toggleRosterLockUi() {
  const count = (typeof records !== 'undefined' && Array.isArray(records)) ? records.length : 0;
  if (!count) {
    if (typeof showToast === 'function') showToast('Chưa có danh sách nhân sự Đội CHKN để khóa — hãy nạp danh sách gốc trước.', 'warn');
    return;
  }
  const nextLocked = !isRosterLocked();
  try { localStorage.setItem(ROSTER_LOCK_KEY, nextLocked ? '1' : '0'); } catch (_) {}
  syncRosterLockButtonUi();
  if (typeof showToast === 'function') {
    showToast(
      nextLocked
        ? `🔒 Đã KHÓA danh sách cố định ${count} nhân sự Đội CHKN — mọi file nạp/OCR sẽ chỉ lấy đúng người trong Đội!`
        : '🔓 Đã tạm MỞ KHÓA danh sách — hiện cho phép thêm nhân sự mới khi nạp file.',
      nextLocked ? 'ok' : 'warn'
    );
  }
}

async function pruneNonChknRecordsUi() {
  if (typeof records === 'undefined' || !Array.isArray(records) || !records.length) {
    if (typeof showToast === 'function') showToast('Danh sách hồ sơ đang trống.', 'warn');
    return;
  }
  const normNameExact = s => (typeof normVN === 'function' ? normVN(s) : String(s || '').toLowerCase().trim());
  const normSearch = s => (typeof norm === 'function' ? norm(s) : (typeof strip === 'function' ? strip(s) : String(s || '').toLowerCase().trim()));
  const cleanMnv = s => (typeof extractCleanMnv === 'function' ? extractCleanMnv(s) : String(s || '').trim().toUpperCase());

  const staffList = (typeof state !== 'undefined' && state && Array.isArray(state.staff))
    ? state.staff.filter(p => p && p.active !== false)
    : [];

  let kept = [];
  let removed = [];
  let criteriaLabel = '';

  if (staffList.length > 0) {
    const validMnvs = new Set();
    const validNames = new Set();
    const validNamesNoCode = new Set();
    for (const p of staffList) {
      const m = cleanMnv(p.code);
      const n = normNameExact(p.name);
      if (m) validMnvs.add(m);
      if (n) {
        validNames.add(n);
        if (!m) validNamesNoCode.add(n);
      }
    }
    criteriaLabel = `danh sách ${staffList.length} quân số Đội CHKN ở Tab 1`;
    for (const r of records) {
      const m = cleanMnv(r.mnv);
      const n = normNameExact(r.hoTen);
      const match = m
        ? (validMnvs.has(m) || (n && validNamesNoCode.has(n)))
        : !!(n && validNames.has(n));
      if (match) kept.push(r);
      else removed.push(r);
    }
  } else {
    const kwRx = /(chkn|cuu\s*hoa|khan\s*nguy|chua\s*chay|pccc|to\s*[1-4]\b|tram\s*[1-2]\b)/i;
    criteriaLabel = 'từ khóa Đội CHKN / Cứu hỏa / Khẩn nguy';
    for (const r of records) {
      const hay = normSearch(`${r.donVi || ''} ${r.chucVu || ''} ${r.sectionGroup || ''} ${r.sectionSub || ''} ${r.toTruc || ''}`);
      if (kwRx.test(hay)) kept.push(r);
      else removed.push(r);
    }
  }

  if (!removed.length) {
    if (typeof showToast === 'function') showToast(`✅ Toàn bộ ${records.length} hồ sơ đều thuộc Đội CHKN — không có người ngoài Đội!`, 'ok');
    return;
  }
  if (!kept.length) {
    alert(`Không tìm thấy nhân sự nào khớp ${criteriaLabel}. Đã hủy để tránh xóa nhầm toàn bộ danh sách!`);
    return;
  }

  const previewNames = removed.slice(0, 12).map(r => `• ${r.hoTen || r.mnv}${r.donVi ? ' (' + r.donVi + ')' : ''}`).join('\n');
  const moreTxt = removed.length > 12 ? `\n... và ${removed.length - 12} người khác.` : '';
  const ok = confirm(
    `🧹 LỌC DỌN NGƯỜI NGOÀI ĐỘI CHKN (đối chiếu theo ${criteriaLabel}):\n\n` +
    `✅ GIỮ LẠI: ${kept.length} nhân sự Đội CHKN\n` +
    `🗑️ XÓA BỎ: ${removed.length} người ngoài Đội:\n${previewNames}${moreTxt}\n\n` +
    `Xác nhận xóa ${removed.length} người ngoài Đội và tự động BẬT KHÓA danh sách cố định?`
  );
  if (!ok) return;

  if (typeof saveAllToDB === 'function') await saveAllToDB(kept);
  try { localStorage.setItem(ROSTER_LOCK_KEY, '1'); } catch (_) {}
  syncRosterLockButtonUi();
  if (typeof renderMainTable === 'function') renderMainTable();
  if (typeof renderInfoHubStats === 'function') renderInfoHubStats();
  if (typeof renderDashboardTab === 'function') renderDashboardTab();
  if (typeof showToast === 'function') {
    showToast(`✅ Đã lọc giữ lại đúng ${kept.length} nhân sự Đội CHKN (xóa ${removed.length} người ngoài Đội) & bật Khóa cố định!`, 'ok');
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('DOMContentLoaded', () => {
    try {
      const saved = sessionStorage.getItem('chkn_sync_subtab');
      if (saved) switchSyncSubTab(saved);
    } catch (_) {}
    setTimeout(() => {
      initStorageVault().catch(() => {});
      syncRosterLockButtonUi();
    }, 300);
  });
}
