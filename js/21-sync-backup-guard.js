/* ==========================================================================
   21. LÁ CHẮN ĐỒNG BỘ & SAO LƯU TỰ ĐỘNG TOÀN PHẦN (TÁCH RIÊNG — v3.2.0)
       - Không sửa 1 byte nào của 11 tệp nghiệp vụ lõi hay js/11-drive-sync-inbox.js.
       - 4 năng lực chính:
         1) Gộp 100% dữ liệu (gồm cả Tab 10 Kho Thiết bị PCCC) vào luồng đồng bộ
            Google Drive + gói khôi phục .chknbackup.
         2) Chấm đèn trạng thái sống (🟢/🟡/🔴) trên nút Drive Top Bar + Thẻ Giám sát
            Nhanh 6 nhóm dữ liệu (mở 1 chạm, hỗ trợ Back Android).
         3) Hàng đợi thử lại bền vững khi mất mạng (backoff 15s→30s→60s→120s).
         4) Tự động chụp 1 bản Snapshot Drive mỗi ngày + Tự lưu điểm khôi phục
            cục bộ trước khi tải đè từ Drive (hoàn tác 1 chạm).
   ========================================================================== */
'use strict';

const SYNC_GUARD_META_KEY = 'chkn.sync_guard.v1';
const SYNC_GUARD_ROLLBACK_KEY = 'chkn.pre_pull_rollback.v1';
const SYNC_GUARD_EQUIP_KEY = 'chkn.equipment.sandbox.v1';
const SYNC_GUARD_ANNUAL_KEY = 'chkn.annual_ledger.v1';

let syncGuardState = {
  pendingDirty: false,
  pendingReason: '',
  pendingSince: '',
  retryCount: 0,
  lastSuccessAt: '',
  lastError: '',
  lastDailySnapshotDate: '',
  quietSync: true,
  neverRelockTrustedDevice: true
};
let syncGuardRetryTimer = null;
let syncGuardDailyRunning = false;
let syncGuardInRollback = false;
let syncGuardManualTriggerDepth = 0;

function sgTodayIso() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function sgClockNow() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function sgQuickHash(str) {
  if (typeof chknQuickHash === 'function') return chknQuickHash(str);
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function loadSyncGuardMeta() {
  try {
    const raw = localStorage.getItem(SYNC_GUARD_META_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        syncGuardState = Object.assign({}, syncGuardState, parsed);
      }
    }
  } catch (_) {}
  return syncGuardState;
}

function saveSyncGuardMeta() {
  try {
    localStorage.setItem(SYNC_GUARD_META_KEY, JSON.stringify(syncGuardState));
  } catch (_) {}
}

// ---------- 1. MÓC ĐỒNG BỘ TAB 10 (KHO THIẾT BỊ PCCC) VÀO LÕI DRIVE ----------
function buildEquipVaultSyncSnapshot() {
  try {
    const raw = localStorage.getItem(SYNC_GUARD_EQUIP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (Array.isArray(parsed)) {
      return { version: 1, updatedAt: '', items: parsed };
    }
    return {
      version: parsed.version || 1,
      updatedAt: parsed.updatedAt || '',
      items: Array.isArray(parsed.items) ? parsed.items : []
    };
  } catch (_) {
    return null;
  }
}

function computeEquipVaultCanonicalStr(snap) {
  if (!snap || typeof snap !== 'object') return '';
  const items = Array.isArray(snap.items) ? snap.items : [];
  if (!items.length) return '';
  try {
    return JSON.stringify(items.map(it => [
      it.id || '', it.category || '', it.name || '', it.plateNo || '', it.assetCode || '',
      it.brandModel || '', it.capacity || '', it.year || '', it.qty || '', it.unit || '',
      it.location || '', it.expiry || '', it.insuranceExpiry || '',
      it.statusText || it.status || '', it.specsShort || it.spec || '', it.note || ''
    ]));
  } catch (_) {
    return '';
  }
}

function applyEquipVaultSyncSnapshot(remoteSnap) {
  if (!remoteSnap || typeof remoteSnap !== 'object' || !Array.isArray(remoteSnap.items)) return false;
  try {
    const localSnap = buildEquipVaultSyncSnapshot();
    const localCount = localSnap && Array.isArray(localSnap.items) ? localSnap.items.length : 0;
    const remoteCount = remoteSnap.items.length;
    if (!remoteCount && localCount > 0) return false;

    // So sánh updatedAt nếu cả 2 đều có dữ liệu
    if (localCount > 0 && localSnap.updatedAt && remoteSnap.updatedAt && localSnap.updatedAt > remoteSnap.updatedAt) {
      return false;
    }

    const toStore = {
      version: remoteSnap.version || 1,
      updatedAt: remoteSnap.updatedAt || new Date().toISOString(),
      items: remoteSnap.items
    };
    localStorage.setItem(SYNC_GUARD_EQUIP_KEY, JSON.stringify(toStore));
    if (typeof loadEquipItems === 'function') {
      try { loadEquipItems(); } catch (_) {}
    }
    if (typeof renderEquipTab === 'function') {
      try { renderEquipTab(); } catch (_) {}
    }
    if (typeof renderDashActionStrip === 'function') {
      try { renderDashActionStrip(); } catch (_) {}
    }
    return true;
  } catch (_) {
    return false;
  }
}

// ---------- 2. ĐIỂM KHÔI PHỤC CỤC BỘ TRƯỚC KHI TẢI ĐÈ TỪ DRIVE ----------
function collectSixGroupCounts() {
  let staffCount = 0;
  let schedDays = 0;
  let avatarCount = 0;
  let hasTemplate = false;
  let equipCount = 0;
  let annualCount = 0;

  try {
    if (typeof records !== 'undefined' && Array.isArray(records)) {
      staffCount = records.length;
      avatarCount = records.filter(r => r && (r.avatar || r.avatarId || r.photo)).length;
    }
  } catch (_) {}

  try {
    const stKey = typeof STORAGE_KEY === 'string' ? STORAGE_KEY : 'chkn.unified.v1';
    const st = typeof state !== 'undefined' && state ? state : JSON.parse(localStorage.getItem(stKey) || '{}');
    if (st && st.schedDays && typeof st.schedDays === 'object') {
      schedDays = Object.keys(st.schedDays).length;
    } else if (st && st.schedule && typeof st.schedule === 'object') {
      schedDays = Object.keys(st.schedule).length;
    }
    if (!staffCount && st && Array.isArray(st.staff)) {
      staffCount = st.staff.length;
    }
    if (st && (st.unitTemplateName || st.hasUnitTemplate)) {
      hasTemplate = true;
    }
  } catch (_) {}

  try {
    if (typeof templateFileName === 'string' && templateFileName) hasTemplate = true;
    if (typeof savedTemplateMeta !== 'undefined' && savedTemplateMeta && savedTemplateMeta.name) hasTemplate = true;
  } catch (_) {}

  try {
    const eq = buildEquipVaultSyncSnapshot();
    equipCount = eq && Array.isArray(eq.items) ? eq.items.length : 0;
  } catch (_) {}

  try {
    const rawAn = localStorage.getItem(SYNC_GUARD_ANNUAL_KEY);
    if (rawAn) {
      const an = JSON.parse(rawAn);
      if (an && (Array.isArray(an.leaveEntries) || Array.isArray(an.otEntries))) {
        annualCount += (Array.isArray(an.leaveEntries) ? an.leaveEntries.length : 0);
        annualCount += (Array.isArray(an.otEntries) ? an.otEntries.length : 0);
      } else {
        const yrs = an && an.years && typeof an.years === 'object' ? Object.values(an.years) : [];
        yrs.forEach(y => {
          if (!y) return;
          if (Array.isArray(y.leaves)) annualCount += y.leaves.length;
          if (Array.isArray(y.otLog)) annualCount += y.otLog.length;
        });
      }
    }
  } catch (_) {}

  return { staffCount, schedDays, avatarCount, hasTemplate, equipCount, annualCount };
}

function sgEsc(s) {
  if (typeof esc === 'function') return esc(s);
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

let syncGuardMemRollbackPayload = null;

async function capturePrePullLocalRollback(reason = 'drive-pull') {
  if (syncGuardInRollback) return null;
  try {
    const stKey = typeof STORAGE_KEY === 'string' ? STORAGE_KEY : 'chkn.unified.v1';
    const rawState = localStorage.getItem(stKey) || '';
    const rawAnnual = localStorage.getItem(SYNC_GUARD_ANNUAL_KEY) || '';
    const rawEquip = localStorage.getItem(SYNC_GUARD_EQUIP_KEY) || '';
    const rawTrainingHistory = localStorage.getItem('chkn_training_history_v1') || '';
    const subjectCatalogSnap = (typeof subjectCatalog !== 'undefined' && Array.isArray(subjectCatalog))
      ? JSON.parse(JSON.stringify(subjectCatalog))
      : null;
    const counts = collectSixGroupCounts();
    // Không lưu rollback rỗng nếu máy hiện tại chưa có dữ liệu gì
    if (counts.staffCount === 0 && counts.schedDays === 0 && counts.equipCount === 0 && counts.annualCount === 0) {
      return null;
    }
    // Bỏ ảnh base64 khỏi bản ghi rollback để tiết kiệm 90% dung lượng (ảnh thẻ cục bộ sẽ được giữ lại khi hoàn tác)
    const lightRecordsJson = (typeof records !== 'undefined' && Array.isArray(records) && records.length)
      ? JSON.stringify(records.map(r => {
          if (!r || typeof r !== 'object') return r;
          const c = Object.assign({}, r);
          delete c.avatar;
          return c;
        }))
      : '';
    const heavyPayload = {
      stateKey: stKey,
      rawState,
      rawAnnual,
      rawEquip,
      rawTrainingHistory,
      subjectCatalog: subjectCatalogSnap,
      recordsJson: lightRecordsJson
    };
    syncGuardMemRollbackPayload = heavyPayload;

    const metaSnap = {
      savedAt: new Date().toISOString(),
      clock: sgClockNow(),
      reason,
      counts,
      stateKey: stKey,
      storage: typeof putUndoBlob === 'function' ? 'idb' : 'inline'
    };
    if (typeof putUndoBlob === 'function') {
      // Ghi metadata nhẹ trước để caller đồng bộ cũ đọc thấy ngay, sau đó await ghi payload nặng vào IDB
      try { localStorage.setItem(SYNC_GUARD_ROLLBACK_KEY, JSON.stringify(metaSnap)); } catch (_) {}
      let idbOk = false;
      try {
        idbOk = (await putUndoBlob('pre_pull_rollback', heavyPayload)) !== false;
      } catch (_) {
        idbOk = false;
      }
      if (!idbOk) {
        metaSnap.storage = 'mem';
        try { localStorage.setItem(SYNC_GUARD_ROLLBACK_KEY, JSON.stringify(metaSnap)); } catch (_) {}
      }
      return Object.assign({}, metaSnap, heavyPayload);
    }
    const inlineSnap = Object.assign({}, metaSnap, heavyPayload);
    try {
      localStorage.setItem(SYNC_GUARD_ROLLBACK_KEY, JSON.stringify(inlineSnap));
    } catch (_) {
      // Nếu localStorage gần đầy 5MB thì chỉ lưu metadata (payload giữ trong RAM phiên hiện tại)
      metaSnap.storage = 'mem';
      try { localStorage.setItem(SYNC_GUARD_ROLLBACK_KEY, JSON.stringify(metaSnap)); } catch (__) {}
    }
    return inlineSnap;
  } catch (_) {
    return null;
  }
}

function getPrePullRollbackInfo() {
  try {
    const raw = localStorage.getItem(SYNC_GUARD_ROLLBACK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.savedAt ? parsed : null;
  } catch (_) {
    return null;
  }
}

async function rollbackLastDrivePull() {
  const meta = getPrePullRollbackInfo();
  if (!meta) {
    if (typeof showToast === 'function') showToast('ℹ️ Chưa có điểm khôi phục cục bộ nào.', 'info');
    return false;
  }
  let payload = null;
  if (meta.storage === 'idb' && typeof getUndoBlob === 'function') {
    try { payload = await getUndoBlob('pre_pull_rollback'); } catch (_) {}
  }
  if (!payload && (meta.rawState || meta.rawAnnual || meta.rawEquip || meta.rawTrainingHistory || meta.subjectCatalog || meta.recordsJson)) {
    payload = meta;
  }
  if (!payload) payload = syncGuardMemRollbackPayload;
  if (!payload) {
    if (typeof showToast === 'function') showToast('⚠️ Không tìm thấy nội dung điểm khôi phục cục bộ.', 'warn');
    return false;
  }
  const snap = Object.assign({}, meta, payload);
  syncGuardInRollback = true;
  try {
    if (snap.rawState && snap.stateKey) {
      localStorage.setItem(snap.stateKey, snap.rawState);
      if (typeof loadState === 'function') {
        try { loadState(); } catch (_) {}
      }
    }
    if (snap.rawAnnual) {
      localStorage.setItem(SYNC_GUARD_ANNUAL_KEY, snap.rawAnnual);
      if (typeof loadAnnualLedger === 'function') {
        try { loadAnnualLedger(); } catch (_) {}
      }
    }
    if (snap.rawEquip) {
      localStorage.setItem(SYNC_GUARD_EQUIP_KEY, snap.rawEquip);
      if (typeof loadEquipItems === 'function') {
        try { loadEquipItems(); } catch (_) {}
      }
    }
    if (snap.rawTrainingHistory) {
      try { localStorage.setItem('chkn_training_history_v1', snap.rawTrainingHistory); } catch (_) {}
    }
    if (Array.isArray(snap.subjectCatalog) && typeof subjectCatalog !== 'undefined') {
      try { subjectCatalog = JSON.parse(JSON.stringify(snap.subjectCatalog)); } catch (_) {}
    }
    if (snap.recordsJson && typeof records !== 'undefined') {
      try {
        const parsedRecs = JSON.parse(snap.recordsJson);
        if (Array.isArray(parsedRecs)) {
          const localAvatars = new Map(records.filter(r => r && r.mnv && r.avatar).map(r => [r.mnv, r.avatar]));
          records.length = 0;
          parsedRecs.forEach(r => {
            if (r && r.mnv && !r.avatar && localAvatars.has(r.mnv)) {
              r.avatar = localAvatars.get(r.mnv);
            }
            records.push(r);
          });
          if (typeof saveAllToDB === 'function') await saveAllToDB(records, { silentSync: true });
        }
      } catch (_) {}
    }

    if (typeof renderDashboardTab === 'function') try { renderDashboardTab(); } catch (_) {}
    if (typeof renderHrTab === 'function') try { renderHrTab(); } catch (_) {}
    if (typeof renderScheduleTab === 'function') try { renderScheduleTab(); } catch (_) {}
    if (typeof renderMainTable === 'function') try { renderMainTable(); } catch (_) {}
    if (typeof renderEquipTab === 'function') try { renderEquipTab(); } catch (_) {}
    if (typeof renderAnnualTab === 'function') try { renderAnnualTab(); } catch (_) {}

    if (typeof showToast === 'function') {
      showToast(`↩ Đã hoàn tác về trạng thái cục bộ trước khi tải Drive (lúc ${snap.clock})!`, 'ok');
    }
    renderSyncHealthModalContent();
    updateSyncGuardTopDot();
    return true;
  } catch (err) {
    if (typeof showToast === 'function') showToast('⚠️ Không thể hoàn tác: ' + (err.message || err), 'err');
    return false;
  } finally {
    syncGuardInRollback = false;
  }
}

// ---------- 3. HÀNG ĐỢI THỬ LẠI NGOẠI TUYẾN & SNAPSHOT DRIVE HẰNG NGÀY ----------
function scheduleSyncGuardRetry() {
  if (syncGuardRetryTimer) {
    clearTimeout(syncGuardRetryTimer);
    syncGuardRetryTimer = null;
  }
  if (!syncGuardState.pendingDirty) return;
  if (typeof isSafeSandboxActive === 'function' && isSafeSandboxActive()) return;
  if (typeof isDriveBridgeConfigured === 'function' && !isDriveBridgeConfigured()) return;

  const delays = [15000, 30000, 60000, 120000];
  const delay = delays[Math.min(syncGuardState.retryCount, delays.length - 1)];
  syncGuardRetryTimer = setTimeout(async () => {
    syncGuardRetryTimer = null;
    if (!syncGuardState.pendingDirty) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      updateSyncGuardTopDot();
      return;
    }
    syncGuardState.retryCount = Math.min((syncGuardState.retryCount || 0) + 1, 10);
    saveSyncGuardMeta();
    if (typeof syncWithDriveAuto === 'function') {
      try {
        await syncWithDriveAuto('guard-retry', { showFeedback: false });
      } catch (_) {}
    }
  }, delay);
}

async function maybeRunDailyDriveSnapshot() {
  if (syncGuardDailyRunning) return false;
  if (typeof isSafeSandboxActive === 'function' && isSafeSandboxActive()) return false;
  if (typeof isDriveBridgeConfigured === 'function' && !isDriveBridgeConfigured()) return false;
  if (typeof createDriveSnapshotBackup !== 'function') return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;

  const today = sgTodayIso();
  if (syncGuardState.lastDailySnapshotDate === today) return false;
  if (typeof driveCfg !== 'undefined' && driveCfg && driveCfg.lastAutoBackupDate === today) {
    syncGuardState.lastDailySnapshotDate = today;
    saveSyncGuardMeta();
    return false;
  }

  syncGuardDailyRunning = true;
  try {
    const snapRes = await createDriveSnapshotBackup();
    if (snapRes === false) return false;
    syncGuardState.lastDailySnapshotDate = today;
    saveSyncGuardMeta();
    if (typeof driveCfg !== 'undefined' && driveCfg) {
      driveCfg.lastAutoBackupDate = today;
      if (typeof persistDriveCfg === 'function') persistDriveCfg();
    }
    renderSyncHealthModalContent();
    return true;
  } catch (_) {
    return false;
  } finally {
    syncGuardDailyRunning = false;
  }
}

// ---------- 4. CHẤM ĐÈN TRẠNG THÁI SỐNG & THẺ GIÁM SÁT NHANH TOP BAR ----------
function getSyncGuardHealthStatus() {
  const configured = typeof isDriveBridgeConfigured === 'function' && isDriveBridgeConfigured();
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  const sandbox = typeof isSafeSandboxActive === 'function' && isSafeSandboxActive();
  const conflict = typeof driveCfg !== 'undefined' && driveCfg && !!driveCfg.conflictDetected;
  const pending = !!syncGuardState.pendingDirty || (typeof driveCfg !== 'undefined' && driveCfg && !!driveCfg.pendingLocalSync);

  if (sandbox) return { level: 'amber', color: '#f59e0b', label: 'Chạy thử (Khóa Drive)', detail: 'Đang ở Chế độ Chạy thử An toàn — Drive thật được bảo vệ.' };
  if (!configured) return { level: 'gray', color: '#94a3b8', label: 'Chưa nối Drive', detail: 'Chưa cấu hình Google Drive (vào Tab 9 để kết nối).' };
  if (conflict) return { level: 'red', color: '#ef4444', label: 'Cần chọn bản chuẩn', detail: 'Cả PC và điện thoại đều có thay đổi chưa đồng bộ.' };
  if (syncGuardState.lastError) return { level: 'red', color: '#ef4444', label: 'Lỗi đồng bộ', detail: syncGuardState.lastError };
  if (offline && pending) return { level: 'amber', color: '#f59e0b', label: 'Ngoại tuyến · Chờ đẩy', detail: 'Mất mạng — thay đổi đã lưu an toàn trên máy, sẽ tự đẩy ngay khi có mạng.' };
  if (offline) return { level: 'amber', color: '#f59e0b', label: 'Ngoại tuyến', detail: 'Đang dùng chế độ Offline — dữ liệu vẫn lưu an toàn trong máy.' };
  if (pending) return { level: 'amber', color: '#f59e0b', label: 'Có thay đổi chưa đẩy', detail: 'Hệ thống đang xếp hàng tự đồng bộ lên Google Drive...' };
  return {
    level: 'green',
    color: '#22c55e',
    label: syncGuardState.lastSuccessAt ? `Đã đồng bộ (${syncGuardState.lastSuccessAt})` : 'Đã kết nối Drive',
    detail: syncGuardState.lastSuccessAt
      ? `Dữ liệu trên máy khớp với Google Drive (lần cuối lúc ${syncGuardState.lastSuccessAt}).`
      : 'Sẵn sàng đồng bộ tự động 2 chiều giữa PC và điện thoại.'
  };
}

function updateSyncGuardTopDot() {
  if (typeof document === 'undefined') return;
  const btn = document.getElementById('btnTopDriveSync');
  if (!btn) return;
  let dot = document.getElementById('topDriveHealthDot');
  if (!dot) {
    dot = document.createElement('span');
    dot.id = 'topDriveHealthDot';
    dot.setAttribute('aria-hidden', 'true');
    dot.style.cssText = 'display:inline-block;width:8px;height:8px;border-radius:999px;margin-left:2px;flex-shrink:0;box-shadow:0 0 0 2px rgba(255,255,255,.35);transition:background 180ms ease';
    btn.appendChild(dot);
  }
  const st = getSyncGuardHealthStatus();
  dot.style.background = st.color;
  btn.title = `Trạng thái Drive: ${st.label} — Bấm để xem bảng giám sát 6 nhóm dữ liệu & đồng bộ nhanh`;
}

function openSyncHealthModal() {
  const bd = document.getElementById('syncHealthModal');
  if (!bd) {
    if (typeof switchTab === 'function') switchTab('sync');
    return;
  }
  renderSyncHealthModalContent();
  bd.classList.add('open');
}

function closeSyncHealthModal() {
  const bd = document.getElementById('syncHealthModal');
  if (bd) bd.classList.remove('open');
}

function renderSyncHealthModalContent() {
  if (typeof document === 'undefined') return;
  const body = document.getElementById('syncHealthBody');
  if (!body) return;
  const st = getSyncGuardHealthStatus();
  const c = collectSixGroupCounts();
  const rb = getPrePullRollbackInfo();
  const today = sgTodayIso();
  const snapDoneToday = syncGuardState.lastDailySnapshotDate === today;

  const pillBg = st.level === 'green' ? 'var(--ok-soft)' : st.level === 'red' ? 'var(--bad-soft)' : st.level === 'amber' ? 'var(--warn-soft)' : 'var(--sf-2)';
  const pillFg = st.level === 'green' ? 'var(--ok)' : st.level === 'red' ? 'var(--bad)' : st.level === 'amber' ? 'var(--warn)' : 'var(--tx-2)';

  body.innerHTML = `
    <div style="display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border-radius:10px;background:${pillBg};color:${pillFg};border:1px solid var(--ln)">
      <span style="display:inline-block;width:10px;height:10px;border-radius:999px;background:${st.color};margin-top:4px;flex-shrink:0"></span>
      <div style="min-width:0;flex:1">
        <div style="font-weight:700;font-size:13.5px">${sgEsc(st.label)}</div>
        <div class="small" style="opacity:.92;margin-top:2px;line-height:1.4">${sgEsc(st.detail)}</div>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:8px">
      <div style="padding:8px 10px;border-radius:10px;background:var(--sf-2);border:1px solid var(--ln)">
        <div class="small muted">👤 Hồ sơ nhân sự</div>
        <div style="font-weight:800;font-size:16px;color:var(--teal)">${c.staffCount} người</div>
      </div>
      <div style="padding:8px 10px;border-radius:10px;background:var(--sf-2);border:1px solid var(--ln)">
        <div class="small muted">📅 Lịch trực &amp; Công</div>
        <div style="font-weight:800;font-size:16px;color:var(--teal)">${c.schedDays} ngày</div>
      </div>
      <div style="padding:8px 10px;border-radius:10px;background:var(--sf-2);border:1px solid var(--ln)">
        <div class="small muted">🖼️ Ảnh thẻ 3×4</div>
        <div style="font-weight:800;font-size:16px;color:var(--teal)">${c.avatarCount} ảnh</div>
      </div>
      <div style="padding:8px 10px;border-radius:10px;background:var(--sf-2);border:1px solid var(--ln)">
        <div class="small muted">📊 Mẫu Excel đơn vị</div>
        <div style="font-weight:800;font-size:15px;color:${c.hasTemplate ? 'var(--ok)' : 'var(--mu)'}">${c.hasTemplate ? 'Đã lưu' : 'Chưa nạp'}</div>
      </div>
      <div style="padding:8px 10px;border-radius:10px;background:var(--sf-2);border:1px solid var(--ln)">
        <div class="small muted">🚒 Thiết bị PCCC</div>
        <div style="font-weight:800;font-size:16px;color:var(--teal)">${c.equipCount} mục</div>
      </div>
      <div style="padding:8px 10px;border-radius:10px;background:var(--sf-2);border:1px solid var(--ln)">
        <div class="small muted">🏖️ Sổ Phép &amp; TC</div>
        <div style="font-weight:800;font-size:16px;color:var(--teal)">${c.annualCount} mục</div>
      </div>
    </div>

    <div style="padding:10px 12px;border-radius:10px;background:var(--sf-2);border:1px solid var(--ln);display:flex;flex-direction:column;gap:5px" class="small">
      <div><b>🛡️ 3 lớp bảo vệ ngầm đang bật:</b></div>
      <div>• Hàng đợi ngoại tuyến: <b>${syncGuardState.pendingDirty ? `Đang chờ đẩy (${syncGuardState.retryCount} lần thử)` : 'Sạch (không tồn đọng)'}</b></div>
      <div>• Snapshot Drive hằng ngày: <b>${snapDoneToday ? `Đã chụp hôm nay (${today})` : 'Tự chụp ở lần đồng bộ tiếp theo'}</b></div>
      <div>• Điểm khôi phục trước khi tải đè: <b>${rb ? `Đã lưu lúc ${rb.clock} (${rb.counts.staffCount} hồ sơ, ${rb.counts.equipCount} thiết bị)` : 'Tự lưu khi tải từ Drive'}</b></div>
      ${rb ? `<div style="margin-top:4px"><button type="button" class="btn sm" onclick="rollbackLastDrivePull()">↩ Hoàn tác lần tải Drive vừa rồi</button></div>` : ''}
    </div>

    <div style="padding:10px 12px;border-radius:10px;background:var(--sf-2);border:1px solid var(--ln);display:flex;flex-direction:column;gap:7px" class="small">
      <div><b>⚙️ Tùy chọn êm ái cho máy quen thuộc:</b></div>
      <label style="display:flex;align-items:flex-start;gap:8px;cursor:pointer;line-height:1.4">
        <input type="checkbox" ${syncGuardState.quietSync !== false ? 'checked' : ''} onchange="toggleSyncGuardQuietMode(this.checked)" style="width:auto;margin-top:2px;accent-color:var(--teal)" />
        <span><b>Đồng bộ ngầm im lặng</b> — không bật thông báo làm phiền (chỉ đổi chấm đèn 🟢 và chỉ báo khi có lỗi/xung đột).</span>
      </label>
      <label style="display:flex;align-items:flex-start;gap:8px;cursor:pointer;line-height:1.4">
        <input type="checkbox" ${syncGuardState.neverRelockTrustedDevice !== false ? 'checked' : ''} onchange="toggleSyncGuardTrustedForever(this.checked)" style="width:auto;margin-top:2px;accent-color:var(--teal)" />
        <span><b>Thiết bị tin cậy vĩnh viễn</b> — không bao giờ bắt đăng nhập lại trên PC/điện thoại này (chỉ khóa khi tự bấm 🔒 Khóa hoặc đổi sang máy lạ).</span>
      </label>
    </div>
  `;
}

function toggleSyncGuardQuietMode(enabled) {
  syncGuardState.quietSync = !!enabled;
  saveSyncGuardMeta();
  renderSyncHealthModalContent();
}

function toggleSyncGuardTrustedForever(enabled) {
  syncGuardState.neverRelockTrustedDevice = !!enabled;
  saveSyncGuardMeta();
  try {
    if (enabled && typeof secCfg !== 'undefined' && secCfg) {
      secCfg.trustThisDevice = true;
      if (typeof persistSecurityConfig === 'function') persistSecurityConfig();
      if (typeof toggleTrustedDeviceSettingUi === 'function' && !localStorage.getItem('chkn_sec_trusted_device_v1')) {
        toggleTrustedDeviceSettingUi(true);
      }
    }
  } catch (_) {}
  renderSyncHealthModalContent();
}

function isRoutineBackgroundSyncToast(msg, type) {
  if (type === 'err' || type === 'warn') return false;
  const s = String(msg || '');
  return /đã\s*(tự\s*)?(đồng bộ|cập nhật|tải bản mới|tải dữ liệu).*drive|khớp với google drive|đã đồng bộ về máy|đã tạo bản sao lưu.*trên drive/i.test(s);
}

async function runSyncGuardNow() {
  const configured = typeof isDriveBridgeConfigured === 'function' && isDriveBridgeConfigured();
  if (!configured) {
    closeSyncHealthModal();
    if (typeof switchTab === 'function') switchTab('sync');
    if (typeof switchSyncSubTab === 'function') switchSyncSubTab('settings');
    if (typeof showToast === 'function') showToast('⚙️ Vui lòng dán Web App URL & Mã PIN Google Drive ở Tab 9 trước.', 'warn');
    return { ok: false, status: 'unconfigured' };
  }
  const btn = document.getElementById('btnSyncHealthRunNow');
  if (btn) btn.disabled = true;
  syncGuardManualTriggerDepth++;
  try {
    const res = typeof syncWithDriveAuto === 'function'
      ? await syncWithDriveAuto('manual', { showFeedback: true })
      : { ok: false };
    renderSyncHealthModalContent();
    updateSyncGuardTopDot();
    return res;
  } finally {
    syncGuardManualTriggerDepth = Math.max(0, syncGuardManualTriggerDepth - 1);
    if (btn) btn.disabled = false;
  }
}

async function runSyncGuardFullBackup() {
  const btn = document.getElementById('btnSyncHealthFullBackup');
  if (btn) btn.disabled = true;
  syncGuardManualTriggerDepth++;
  try {
    if (typeof runUnifiedBackupNow === 'function') {
      await runUnifiedBackupNow();
      syncGuardState.lastDailySnapshotDate = sgTodayIso();
      syncGuardState.lastSuccessAt = sgClockNow();
      syncGuardState.pendingDirty = false;
      syncGuardState.lastError = '';
      saveSyncGuardMeta();
    }
    renderSyncHealthModalContent();
    updateSyncGuardTopDot();
  } finally {
    syncGuardManualTriggerDepth = Math.max(0, syncGuardManualTriggerDepth - 1);
    if (btn) btn.disabled = false;
  }
}

// ---------- 5. CÀI ĐẶT MÓC KHÔNG XÂM LẤN VÀO HỆ THỐNG ĐỒNG BỘ HIỆN CÓ ----------
function installSyncBackupGuardHooks() {
  const g = typeof globalThis !== 'undefined' ? globalThis : window;
  if (!g || g.__chknSyncBackupGuardHooked) return;
  loadSyncGuardMeta();

  // 5a. Gắn Kho Thiết bị PCCC (Tab 10) vào luồng đồng bộ qua Sổ đăng ký Miền dữ liệu chuẩn (js/01 + js/11)
  const useRegistry = typeof g.registerSyncDomain === 'function';
  if (useRegistry) {
    g.registerSyncDomain({
      payloadKey: 'equipmentVaultSandbox',
      hashTag: 'equip',
      lsKey: SYNC_GUARD_EQUIP_KEY,
      exportSnapshot: buildEquipVaultSyncSnapshot,
      canonicalStr: computeEquipVaultCanonicalStr,
      applySnapshot: applyEquipVaultSyncSnapshot
    });
  } else {
    if (typeof g.computeCanonicalCoreHash === 'function') {
      const origHash = g.computeCanonicalCoreHash;
      g.computeCanonicalCoreHash = function wrappedSgComputeCanonicalCoreHash(data) {
        const base = origHash(data);
        if (data && data.equipmentVaultSandbox && typeof data.equipmentVaultSandbox === 'object') {
          const canon = computeEquipVaultCanonicalStr(data.equipmentVaultSandbox);
          if (canon) return sgQuickHash(base + '|equip|' + canon);
        }
        return base;
      };
    }

    if (typeof g.buildCoreSyncPayload === 'function') {
      const origBuild = g.buildCoreSyncPayload;
      g.buildCoreSyncPayload = function wrappedSgBuildCoreSyncPayload() {
        const payload = origBuild();
        const eqSnap = buildEquipVaultSyncSnapshot();
        if (payload && eqSnap) {
          payload.equipmentVaultSandbox = eqSnap;
          if (typeof g.computeCanonicalCoreHash === 'function') {
            payload.coreHash = g.computeCanonicalCoreHash(payload);
          }
        }
        return payload;
      };
    }
  }

  // 5b. Tự chụp điểm khôi phục cục bộ trước khi applyCoreSyncPayload ghi đè từ Drive
  if (typeof g.applyCoreSyncPayload === 'function') {
    const origApply = g.applyCoreSyncPayload;
    g.applyCoreSyncPayload = async function wrappedSgApplyCoreSyncPayload(data) {
      await capturePrePullLocalRollback('drive-apply');
      const res = await origApply(data);
      if (!useRegistry && data && data.equipmentVaultSandbox && typeof data.equipmentVaultSandbox === 'object') {
        applyEquipVaultSyncSnapshot(data.equipmentVaultSandbox);
      }
      updateSyncGuardTopDot();
      return res;
    };
  }

  // 5c. Bọc saveEquipItems để sửa Tab 10 tự đánh dấu cần đồng bộ Drive
  if (typeof g.saveEquipItems === 'function') {
    const origSaveEquip = g.saveEquipItems;
    g.saveEquipItems = function wrappedSgSaveEquipItems() {
      const res = origSaveEquip.apply(this, arguments);
      // saveEquipItems() đã ghi sẵn { version: 1, updatedAt, items } — không parse/ghi đúp localStorage
      if (typeof g.notifyLocalDataChanged === 'function') {
        g.notifyLocalDataChanged('Kho Thiết bị PCCC');
      }
      return res;
    };
  }

  // 5d. Bọc notifyLocalDataChanged để ghi nhận hàng đợi ngoại tuyến bền vững
  if (typeof g.notifyLocalDataChanged === 'function') {
    const origNotify = g.notifyLocalDataChanged;
    g.notifyLocalDataChanged = function wrappedSgNotifyLocalDataChanged(source) {
      syncGuardState.pendingDirty = true;
      syncGuardState.pendingReason = String(source || 'local');
      if (!syncGuardState.pendingSince) syncGuardState.pendingSince = new Date().toISOString();
      syncGuardState.retryCount = 0;
      saveSyncGuardMeta();
      updateSyncGuardTopDot();
      scheduleSyncGuardRetry();
      return origNotify.apply(this, arguments);
    };
  }

  // 5e. Bọc syncWithDriveAuto để cập nhật chấm đèn sống + thử lại khi lỗi + chụp Snapshot hằng ngày
  if (typeof g.syncWithDriveAuto === 'function') {
    const origSync = g.syncWithDriveAuto;
    g.syncWithDriveAuto = async function wrappedSgSyncWithDriveAuto(trigger, opts) {
      const res = await origSync.apply(this, arguments);
      if (res && res.ok) {
        syncGuardState.pendingDirty = false;
        syncGuardState.pendingReason = '';
        syncGuardState.pendingSince = '';
        syncGuardState.retryCount = 0;
        syncGuardState.lastSuccessAt = sgClockNow();
        syncGuardState.lastError = '';
        saveSyncGuardMeta();
        updateSyncGuardTopDot();
        if (syncGuardRetryTimer) {
          clearTimeout(syncGuardRetryTimer);
          syncGuardRetryTimer = null;
        }
        // Tự chụp 1 bản Snapshot Drive mỗi ngày (chạy ngầm, không chặn UI)
        if (trigger !== 'leave') {
          setTimeout(() => { maybeRunDailyDriveSnapshot(); }, 1200);
        }
      } else if (res && res.status && res.status !== 'unconfigured' && res.status !== 'busy') {
        if (res.status === 'error' || res.status === 'offline') {
          syncGuardState.lastError = res.status === 'offline' ? '' : (res.error || 'Chưa kết nối được Google Drive');
          saveSyncGuardMeta();
          scheduleSyncGuardRetry();
        }
        updateSyncGuardTopDot();
      }
      return res;
    };
  }

  // 5f. Nút Drive trên Top Bar mở Thẻ Giám sát Nhanh thay vì chỉ đồng bộ âm thầm
  g.quickDriveSyncAction = function wrappedSgQuickDriveSyncAction() {
    openSyncHealthModal();
  };

  // 5g. Đồng bộ ngầm im lặng (Quiet Sync): chặn thông báo đồng bộ vặt, chỉ hiện khi bấm tay hoặc có lỗi/cảnh báo
  if (typeof g.showToast === 'function') {
    const origShowToast = g.showToast;
    g.showToast = function wrappedSgShowToast(msg, type) {
      if (syncGuardState.quietSync !== false && syncGuardManualTriggerDepth === 0 && isRoutineBackgroundSyncToast(msg, type)) {
        return;
      }
      return origShowToast.apply(this, arguments);
    };
  }

  // 5h. Thiết bị Tin cậy Vĩnh viễn (Trusted Device Forever):
  //     - Bỏ khóa tự động theo thời gian nghỉ ('idle') trên PC/điện thoại quen thuộc (khi chưa bật Vân tay)
  //     - Tôn trọng lựa chọn tắt trustThisDevice và ưu tiên màn hình Vân tay nếu đã đăng ký
  //     - Chỉ khóa khi chính tay bấm 🔒 Khóa ('manual'), đổi sang máy lạ, hoặc thu hồi thiết bị từ xa
  if (typeof g.lockAppNow === 'function') {
    const origLockAppNow = g.lockAppNow;
    g.lockAppNow = function wrappedSgLockAppNow(reason) {
      if (reason === 'idle' && syncGuardState.neverRelockTrustedDevice !== false) {
        const curSec = typeof secCfg !== 'undefined' ? secCfg : g.secCfg;
        const bioActive = !!(curSec && curSec.biometricEnabled && typeof g.hasBiometricEnrollment === 'function' && g.hasBiometricEnrollment());
        const trusted = !curSec || curSec.trustThisDevice !== false;
        if (trusted && !bioActive) return;
      }
      return origLockAppNow.apply(this, arguments);
    };
  }

  if (typeof g.initSecurityBootGuard === 'function') {
    const origBootGuard = g.initSecurityBootGuard;
    g.initSecurityBootGuard = async function wrappedSgInitSecurityBootGuard() {
      if (syncGuardState.neverRelockTrustedDevice !== false && typeof g.tryAutoUnlockTrustedDevice === 'function') {
        try {
          if (typeof g.loadSecurityConfig === 'function') g.loadSecurityConfig();
          if (typeof g.isSecurityVaultEnabled === 'function' && g.isSecurityVaultEnabled()) {
            const curSec = typeof secCfg !== 'undefined' ? secCfg : g.secCfg;
            const bioActive = !!(curSec && curSec.biometricEnabled && typeof g.hasBiometricEnrollment === 'function' && g.hasBiometricEnrollment());
            const trustAllowed = !curSec || curSec.trustThisDevice !== false;
            if (bioActive || !trustAllowed) {
              return origBootGuard.apply(this, arguments);
            }
            const unlocked = await g.tryAutoUnlockTrustedDevice();
            if (unlocked) {
              const curDrive = typeof driveCfg !== 'undefined' ? driveCfg : g.driveCfg;
              if (typeof g.syncWithDriveAuto === 'function' && typeof g.isDriveBridgeConfigured === 'function' && g.isDriveBridgeConfigured() && curDrive && curDrive.autoSync !== false) {
                g.syncWithDriveAuto('startup');
              }
              return true;
            }
          }
        } catch (_) {}
      }
      return origBootGuard.apply(this, arguments);
    };
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('online', () => {
      updateSyncGuardTopDot();
      if (syncGuardState.pendingDirty) scheduleSyncGuardRetry();
    });
    window.addEventListener('offline', () => {
      updateSyncGuardTopDot();
    });
    setTimeout(() => {
      updateSyncGuardTopDot();
      if (syncGuardState.pendingDirty) scheduleSyncGuardRetry();
    }, 600);
  }

  g.__chknSyncBackupGuardHooked = true;
}

// Chạy đồng bộ NGAY LẬP TỨC khi nạp script (trước khi js/12-dashboard-pwa.js gọi initSecurityBootGuard!)
if (typeof document !== 'undefined') {
  installSyncBackupGuardHooks();
}
