/* ==========================================================================
   TRUNG TÂM ĐIỀU HÀNH CHKN: TỔNG QUAN · TÌM NHANH 360° · ĐỒNG BỘ DRIVE
   HỘP THƯ QUYẾT ĐỊNH TỰ ĐỘNG · XUẤT FILE ANDROID · PWA OFFLINE
   ========================================================================== */
const DRIVE_CFG_KEY = 'chkn_drive_bridge_cfg_v1';
const DRIVE_AUTO_PUSH_DEBOUNCE_MS = 3500;
const DRIVE_AUTO_PULL_INTERVAL_MS = 45 * 1000;
const DRIVE_FOCUS_SYNC_MIN_GAP_MS = 10 * 1000;

let driveCfg = {
  url: '',
  pin: '',
  deviceToken: '',
  bridgeVersion: '',
  autoSync: true,
  autoCheckInbox: true,
  autoApplyInbox: false,
  deviceId: '',
  deviceLabel: '',
  lastSyncAt: '',
  lastSyncAtIso: '',
  lastRemoteCoreUpdatedAt: '',
  lastSyncedCoreHash: '',
  lastAutoBackupDate: '',
  pendingLocalSync: false,
  pendingLocalEditedAt: '',
  lastMediaHash: '',
  lastTemplateHash: '',
  strictConflict: false,
  folders: {},
  scanMode: 'interval',
  scanEveryMinutes: 10,
  scanTimes: ['07:30', '12:00', '17:30'],
  scanOnFocus: true,
  lastScanAt: '',
  lastScanTs: 0,
  lastDailySlotKey: '',
  serverTriggerSynced: false
};
let pendingInboxItems = [];
let pendingSmartExport = null;
let deferredPwaPrompt = null;
let driveScanInFlight = false;
let driveAutoScanTimer = null;
let driveAutoScanListenersWired = false;

// Trạng thái máy đồng bộ 2 chiều liên tục (PC <-> Điện thoại)
let driveAppDataReady = false;
let driveApplyingRemoteDepth = 0;
let driveSyncInFlight = false;
let driveResyncRequested = false;
let driveAutoPushTimer = null;
let driveContinuousPollTimer = null;
let driveModalWatchTimer = null;
let driveContinuousListenersWired = false;
let driveLastMetaCheckTs = 0;
let driveLocalEditSeq = 0;
let driveSyncVisualState = 'idle'; // unconfigured | idle | syncing | pending | offline | conflict | error
let driveSyncStatusDetail = '';
let drivePendingConflict = null;
let driveAntiWipeAlert = null;
let driveDeferredRemoteCore = null;

function isApplyingRemoteDriveSync() {
  return driveApplyingRemoteDepth > 0;
}

function setDriveAppDataReady(ready) {
  driveAppDataReady = !!ready;
}

function persistDriveCfg() {
  try { localStorage.setItem(DRIVE_CFG_KEY, JSON.stringify(driveCfg)); } catch (_) {}
}

function detectDriveDeviceLabel() {
  const ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
  const isAndroid = /Android/i.test(ua);
  const isIOS = /iPhone|iPad|iPod/i.test(ua);
  const isMobile = isAndroid || isIOS || /Mobile/i.test(ua);
  let browser = '';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua)) browser = 'Safari';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  if (isAndroid) return browser ? `Điện thoại Android (${browser})` : 'Điện thoại Android';
  if (isIOS) return 'iPhone / iPad';
  if (isMobile) return 'Điện thoại';
  return browser ? `Máy tính PC (${browser})` : 'Máy tính PC';
}

function ensureDriveDeviceIdentity() {
  let changed = false;
  if (!driveCfg.deviceId) {
    driveCfg.deviceId = 'dev_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
    changed = true;
  }
  if (!driveCfg.deviceLabel) {
    driveCfg.deviceLabel = detectDriveDeviceLabel();
    changed = true;
  }
  if (changed) persistDriveCfg();
}

function fmtSyncClockNow() {
  try {
    return new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  } catch (_) {
    const d = new Date();
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }
}

function stampDriveLastSyncAt() {
  driveCfg.lastSyncAt = fmtSyncClockNow();
  driveCfg.lastSyncAtIso = new Date().toISOString();
}

function fmtSyncDateTime(iso) {
  if (!iso) return 'Chưa rõ';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
  } catch (_) {
    return String(iso);
  }
}

function loadDriveConfig() {
  try {
    const raw = JSON.parse(localStorage.getItem(DRIVE_CFG_KEY) || 'null');
    if (raw && typeof raw === 'object') driveCfg = { ...driveCfg, ...raw };
  } catch (_) {}
  if (driveCfg.autoSync === undefined) driveCfg.autoSync = true;
  ensureDriveDeviceIdentity();

  const u = document.getElementById('inpDriveBridgeUrl');
  const p = document.getElementById('inpDriveBridgePin');
  const c0 = document.getElementById('chkDriveAutoSync');
  const c1 = document.getElementById('chkDriveAutoCheckInbox');
  const c2 = document.getElementById('chkDriveAutoApplyInbox');
  if (u) u.value = driveCfg.url || '';
  if (p) p.value = driveCfg.pin || '';
  if (c0) c0.checked = driveCfg.autoSync !== false;
  if (c1) c1.checked = driveCfg.autoCheckInbox !== false;
  if (c2) c2.checked = !!driveCfg.autoApplyInbox;

  const sm = document.getElementById('selDriveScanMode');
  const smin = document.getElementById('selDriveScanMinutes');
  const t1 = document.getElementById('inpDriveScanTime1');
  const t2 = document.getElementById('inpDriveScanTime2');
  const t3 = document.getElementById('inpDriveScanTime3');
  const cof = document.getElementById('chkDriveScanOnFocus');
  const times = Array.isArray(driveCfg.scanTimes) ? driveCfg.scanTimes : ['07:30', '12:00', '17:30'];
  if (sm) sm.value = driveCfg.scanMode || 'interval';
  if (smin) smin.value = String(driveCfg.scanEveryMinutes || 10);
  if (t1) t1.value = times[0] || '';
  if (t2) t2.value = times[1] || '';
  if (t3) t3.value = times[2] || '';
  if (cof) cof.checked = driveCfg.scanOnFocus !== false;

  if (!isDriveBridgeConfigured()) {
    driveSyncVisualState = 'unconfigured';
  } else if (driveCfg.pendingLocalSync) {
    driveSyncVisualState = (typeof navigator !== 'undefined' && navigator.onLine === false) ? 'offline' : 'pending';
  } else {
    driveSyncVisualState = 'idle';
  }

  updateDriveBadgesUi();
  if (typeof updateDriveScanScheduleUi === 'function') updateDriveScanScheduleUi();
}

function saveDriveConfigLocal() {
  const u = document.getElementById('inpDriveBridgeUrl');
  const p = document.getElementById('inpDriveBridgePin');
  const c0 = document.getElementById('chkDriveAutoSync');
  const c1 = document.getElementById('chkDriveAutoCheckInbox');
  const c2 = document.getElementById('chkDriveAutoApplyInbox');
  if (u) driveCfg.url = u.value.trim();
  if (p) driveCfg.pin = p.value.trim();
  if (c0) driveCfg.autoSync = c0.checked;
  if (c1) driveCfg.autoCheckInbox = c1.checked;
  if (c2) driveCfg.autoApplyInbox = c2.checked;

  const sm = document.getElementById('selDriveScanMode');
  const smin = document.getElementById('selDriveScanMinutes');
  const t1 = document.getElementById('inpDriveScanTime1');
  const t2 = document.getElementById('inpDriveScanTime2');
  const t3 = document.getElementById('inpDriveScanTime3');
  const cof = document.getElementById('chkDriveScanOnFocus');
  if (sm) driveCfg.scanMode = sm.value || 'off';
  if (smin) driveCfg.scanEveryMinutes = Number(smin.value) || 10;
  if (t1 || t2 || t3) {
    driveCfg.scanTimes = [t1?.value || '', t2?.value || '', t3?.value || ''];
  }
  if (cof) driveCfg.scanOnFocus = cof.checked;

  persistDriveCfg();
  updateDriveBadgesUi();
  if (typeof updateDriveScanScheduleUi === 'function') updateDriveScanScheduleUi();
}

function toggleDriveAutoSyncSetting() {
  saveDriveConfigLocal();
  if (!isDriveBridgeConfigured()) return;
  if (driveCfg.autoSync !== false) {
    startDriveContinuousSync();
    if (typeof showToast === 'function') showToast('✅ Đã BẬT tự động đồng bộ 2 chiều liên tục với Google Drive.');
    syncWithDriveAuto('toggle-on');
  } else {
    if (driveAutoPushTimer) { clearTimeout(driveAutoPushTimer); driveAutoPushTimer = null; }
    setDriveSyncVisualState(driveCfg.pendingLocalSync ? 'pending' : 'idle', 'Tự đồng bộ đang tắt (chỉ đồng bộ khi bấm nút)');
    if (typeof showToast === 'function') showToast('Đã tắt tự đồng bộ liên tục (vẫn có thể bấm nút Đồng bộ thủ công).', 'warn');
  }
}

function isDriveBridgeConfigured() {
  return !!(driveCfg.url && /^https?:\/\//i.test(driveCfg.url) && (driveCfg.deviceToken || driveCfg.pin));
}

function setDriveSyncVisualState(nextState, detail = '') {
  driveSyncVisualState = nextState;
  driveSyncStatusDetail = detail || '';
  updateDriveBadgesUi();
}

function updateDriveBadgesUi() {
  const ready = isDriveBridgeConfigured();
  const autoOn = driveCfg.autoSync !== false;
  const topBtn = document.getElementById('btnTopDriveSync');
  const topLbl = document.getElementById('topDriveLabel');
  const connBdg = document.getElementById('driveConnBadge');
  const dkpi = document.getElementById('dkpiDrive');
  const dkpiSub = document.getElementById('dkpiDriveSub');
  const autoStatusEl = document.getElementById('driveAutoSyncStatusText');
  const conflictBanner = document.getElementById('driveConflictBanner');
  const antiWipeBanner = document.getElementById('driveAntiWipeBanner');

  let stateKey = ready ? driveSyncVisualState : 'unconfigured';
  if (ready && driveAntiWipeAlert) stateKey = 'anti-wipe';
  else if (ready && drivePendingConflict) stateKey = 'conflict';
  if (ready && stateKey === 'unconfigured') stateKey = driveCfg.pendingLocalSync ? 'pending' : 'idle';

  if (topBtn) {
    topBtn.classList.remove('sync-busy', 'sync-pending', 'sync-conflict', 'sync-offline');
    if (stateKey === 'syncing') topBtn.classList.add('sync-busy');
    else if (stateKey === 'pending') topBtn.classList.add('sync-pending');
    else if (stateKey === 'offline' || stateKey === 'error') topBtn.classList.add('sync-offline');
    else if (stateKey === 'conflict' || stateKey === 'anti-wipe') topBtn.classList.add('sync-conflict');
  }

  let topText = 'Drive';
  let topTitle = 'Cấu hình đồng bộ Google Drive ở Tab 9';
  let connText = 'Drive: Chưa cấu hình';
  let connCls = 'badge';
  let kpiText = 'Chưa nối';
  let kpiSubText = 'Bấm để cấu hình cầu nối Drive';

  if (ready) {
    const syncTime = driveCfg.lastSyncAt ? ` (${driveCfg.lastSyncAt})` : '';
    if (stateKey === 'anti-wipe') {
      topText = 'Chặn xóa!';
      topTitle = 'Lá chắn chống xóa trắng đã tạm dừng đồng bộ do Google Drive có dấu hiệu bị xóa/trống — bấm để xử lý';
      connText = 'Drive: 🛡️ Đã chặn xóa trắng';
      connCls = 'badge err';
      kpiText = 'Cảnh báo Drive';
      kpiSubText = 'Lá chắn chống xóa trắng đang bảo vệ dữ liệu trên máy — bấm để xem';
    } else if (stateKey === 'syncing') {
      topText = 'Đang đồng bộ…';
      topTitle = driveSyncStatusDetail || 'Đang đồng bộ dữ liệu 2 chiều với Google Drive...';
      connText = 'Drive: Đang đồng bộ…';
      connCls = 'badge warn';
      kpiText = 'Đang đồng bộ…';
      kpiSubText = driveSyncStatusDetail || 'Đang trao đổi dữ liệu với Google Drive';
    } else if (stateKey === 'conflict') {
      topText = 'Xung đột!';
      topTitle = 'Cả 2 thiết bị cùng có thay đổi — bấm để chọn bản dữ liệu chuẩn';
      connText = 'Drive: Cần xử lý xung đột';
      connCls = 'badge err';
      kpiText = 'Cần xử lý';
      kpiSubText = 'PC & điện thoại cùng có thay đổi — bấm để chọn bản chuẩn';
    } else if (stateKey === 'offline') {
      topText = driveCfg.pendingLocalSync ? 'Chờ mạng' : 'Ngoại tuyến';
      topTitle = 'Đang mất mạng — thay đổi đã được lưu trên máy và sẽ tự đẩy khi có mạng lại';
      connText = driveCfg.pendingLocalSync ? 'Drive: Chờ mạng để đẩy' : 'Drive: Ngoại tuyến';
      connCls = 'badge warn';
      kpiText = 'Chờ có mạng';
      kpiSubText = 'Có thay đổi trên máy — tự đẩy ngay khi có mạng';
    } else if (stateKey === 'pending') {
      topText = autoOn ? 'Chờ đồng bộ…' : 'Chưa đẩy';
      topTitle = autoOn
        ? 'Vừa có thay đổi cục bộ — sẽ tự đẩy lên Drive sau vài giây (bấm để đồng bộ ngay)'
        : 'Có thay đổi chưa đẩy lên Drive — bấm để đồng bộ ngay';
      connText = autoOn ? 'Drive: Sắp tự đẩy…' : 'Drive: Có thay đổi chưa đẩy';
      connCls = 'badge warn';
      kpiText = 'Sắp tự đẩy';
      kpiSubText = driveSyncStatusDetail || 'Đang gom thay đổi để đẩy lên Google Drive';
    } else if (stateKey === 'error') {
      topText = 'Thử lại Drive';
      topTitle = driveSyncStatusDetail || 'Chưa kết nối được Google Drive — bấm để thử lại';
      connText = 'Drive: Lỗi tạm thời';
      connCls = 'badge warn';
      kpiText = 'Chờ thử lại';
      kpiSubText = driveSyncStatusDetail || 'Sẽ tự thử lại khi có mạng ổn định';
    } else {
      topText = autoOn ? (driveCfg.lastSyncAt ? `Đồng bộ ${driveCfg.lastSyncAt}` : 'Tự đồng bộ') : 'Đồng bộ';
      topTitle = autoOn
        ? `Tự đồng bộ 2 chiều đang BẬT${syncTime} — bấm để kiểm tra & đồng bộ ngay`
        : `Đồng bộ Google Drive${syncTime} — bấm để đồng bộ ngay`;
      connText = autoOn
        ? (driveCfg.lastSyncAt ? `Drive: Tự đồng bộ (${driveCfg.lastSyncAt})` : 'Drive: Tự đồng bộ BẬT')
        : (driveCfg.lastSyncAt ? `Drive: Đã nối (${driveCfg.lastSyncAt})` : 'Drive: Sẵn sàng');
      connCls = 'badge ok';
      kpiText = autoOn ? 'Tự đồng bộ BẬT' : 'Đã kết nối';
      kpiSubText = driveCfg.lastSyncAt
        ? `Cập nhật lúc ${driveCfg.lastSyncAt} · ${driveCfg.deviceLabel || 'Thiết bị này'}`
        : 'Tự đẩy khi sửa & tự tải khi mở App';
    }
  }

  if (topLbl) topLbl.textContent = topText;
  if (topBtn) topBtn.title = topTitle;
  if (connBdg) { connBdg.textContent = connText; connBdg.className = connCls; }
  if (dkpi) dkpi.textContent = kpiText;
  if (dkpiSub) dkpiSub.textContent = kpiSubText;

  if (autoStatusEl) {
    if (!ready) {
      autoStatusEl.textContent = 'Chưa kết nối Drive — sau khi Lưu & Kiểm tra kết nối, chế độ tự đồng bộ 2 chiều sẽ hoạt động ngay.';
    } else {
      const modeDesc = autoOn ? 'Đang BẬT (tự đẩy sau 3.5 giây · tự kiểm tra khi mở App / chuyển tab / mỗi 45 giây)' : 'Đang TẮT (chỉ đồng bộ thủ công)';
      const devDesc = driveCfg.deviceLabel ? ` · Thiết bị: ${driveCfg.deviceLabel}` : '';
      const detailDesc = driveSyncStatusDetail ? ` · ${driveSyncStatusDetail}` : (driveCfg.lastSyncAt ? ` · Đồng bộ gần nhất: ${driveCfg.lastSyncAt}` : '');
      autoStatusEl.textContent = `${modeDesc}${devDesc}${detailDesc}`;
    }
  }

  if (conflictBanner) {
    conflictBanner.hidden = !drivePendingConflict;
  }
  if (antiWipeBanner) {
    antiWipeBanner.hidden = !driveAntiWipeAlert;
  }
}

function quickHashStr(str) {
  if (typeof chknQuickHash === 'function') return chknQuickHash(str);
  let h = 2166136261;
  const s = String(str ?? '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function fmtBytesKB(n) {
  if (!n) return '0 KB';
  if (n >= 1048576) return (n / 1048576).toFixed(2) + ' MB';
  return Math.max(1, Math.round(n / 1024)) + ' KB';
}

function normalizeDriveBridgeUrl(raw) {
  let u = String(raw || '').trim();
  // Loại bỏ đoạn /u/0/, /u/1/ do Chrome đa tài khoản Google chèn vào link Apps Script
  u = u.replace(/^(https:\/\/script\.google\.com\/macros)\/u\/\d+(\/s\/)/i, '$1$2');
  return u;
}

function validateDriveBridgeUrl(raw) {
  const u = normalizeDriveBridgeUrl(raw);
  if (!u) return { ok: false, reason: 'Chưa nhập đường link Google Apps Script Web App URL.' };
  if (/drive\.google\.com|docs\.google\.com/i.test(u)) {
    return {
      ok: false,
      reason: 'Bạn đang dán <b>link thư mục/tệp Google Drive</b> (<code>drive.google.com</code>). Ô này bắt buộc dán <b>link Web App của Google Apps Script</b> (có dạng <code>https://script.google.com/macros/s/.../exec</code>) lấy sau khi bấm <b>Triển khai (Deploy)</b> file <code>CHKN_Drive_Bridge.gs</code> tại <a href="https://script.google.com" target="_blank" rel="noopener">script.google.com</a>!'
    };
  }
  if (/script\.google\.com/i.test(u) && (/\/edit\b/i.test(u) || /\/home\/projects\//i.test(u))) {
    return {
      ok: false,
      reason: 'Đây là <b>link trình soạn thảo Apps Script</b>, không phải link Web App. Hãy bấm <b>Triển khai (Deploy) → Tùy chọn triển khai mới → Ứng dụng web</b> rồi copy link kết thúc bằng <code>/exec</code>!'
    };
  }
  if (/script\.google\.com/i.test(u) && /\/dev(\?|$)/i.test(u)) {
    return {
      ok: false,
      reason: 'Đây là link bản thử nghiệm (<code>/dev</code>) bị Google chặn CORS. Hãy copy link bản triển khai chính thức kết thúc bằng <code>/exec</code>!'
    };
  }
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec/i.test(u) && !/^https?:\/\//i.test(u)) {
    return { ok: false, reason: 'Đường link không hợp lệ (phải có dạng <code>https://script.google.com/macros/s/.../exec</code>).' };
  }
  return { ok: true, url: u };
}

async function callDriveBridge(action, body = {}, fetchOpts = {}) {
  if (!isDriveBridgeConfigured()) {
    throw new Error('Chưa cấu hình Google Apps Script URL & Mã PIN/Mã ghép nối ở Tab 9.');
  }
  const chk = validateDriveBridgeUrl(driveCfg.url);
  if (!chk.ok) throw new Error(chk.reason.replace(/<[^>]+>/g, ''));

  const targetUrl = chk.url;
  const authFields = driveCfg.deviceToken
    ? { deviceToken: driveCfg.deviceToken, deviceId: driveCfg.deviceId || '', deviceLabel: driveCfg.deviceLabel || '' }
    : { pin: driveCfg.pin, deviceId: driveCfg.deviceId || '', deviceLabel: driveCfg.deviceLabel || '' };
  const payloadStr = JSON.stringify({ action, ...authFields, ...body });
  const reqOpts = {
    method: 'POST',
    mode: 'cors',
    credentials: 'omit',
    redirect: 'follow',
    body: payloadStr
  };
  if (fetchOpts && fetchOpts.keepalive && payloadStr.length < 58000) {
    reqOpts.keepalive = true;
  }

  let resp;
  // Dùng credentials:'omit' để tránh xung đột đa tài khoản Google trên Chrome,
  // và không gửi header tùy biến để không phát sinh CORS preflight OPTIONS!
  resp = await fetch(targetUrl, reqOpts);

  const text = await resp.text();
  let data;
  try { data = JSON.parse(text); } catch (_) {
    throw new Error('Apps Script trả về trang HTML thay vì JSON — hãy kiểm tra mục "Người có quyền truy cập" (Who has access) khi Deploy đã chọn "Bất kỳ ai" (Anyone) chưa.');
  }
  if (!data || !data.ok) {
    if (data && data.code === 'DEVICE_REVOKED') {
      driveCfg.deviceToken = '';
      driveCfg.autoSync = false;
      persistDriveCfg();
      setDriveSyncVisualState('error', 'Thiết bị đã bị thu hồi quyền truy cập từ xa');
      setDriveBanner('🚫 <b>Thiết bị này đã bị thu hồi quyền truy cập Google Drive từ xa.</b> Vui lòng liên hệ quản trị viên hoặc ghép nối lại.', 'err');
      if (typeof lockAppNow === 'function' && typeof isSecurityVaultEnabled === 'function' && isSecurityVaultEnabled()) {
        lockAppNow('revoked');
      }
    }
    const err = new Error((data && data.error) || 'Lỗi không xác định từ Google Drive Bridge.');
    if (data && data.code) err.code = data.code;
    err.data = data || null;
    throw err;
  }
  return data;
}

async function wrapPayloadForDrive(plainObj, meta = {}) {
  if (typeof encryptPayloadEnvelope === 'function') {
    return encryptPayloadEnvelope(plainObj, meta);
  }
  return plainObj;
}

async function unwrapPayloadFromDrive(rawObj) {
  if (typeof decryptPayloadEnvelope === 'function') {
    return decryptPayloadEnvelope(rawObj);
  }
  return rawObj;
}

async function pullCoreWithPrevFallback() {
  const coreRes = await callDriveBridge('pullCore');
  if (!coreRes || !coreRes.data) return { data: null, fromPrev: false, rawEnvelope: null };
  try {
    const plain = await unwrapPayloadFromDrive(coreRes.data);
    return { data: plain, fromPrev: false, rawEnvelope: coreRes.data };
  } catch (err) {
    // Nếu chỉ cần nhập mật khẩu thì giữ nguyên lỗi NEED_PASSPHRASE để mở màn hình khóa
    if (err && err.code === 'NEED_PASSPHRASE') throw err;
    // Nếu tệp Latest bị hỏng / sai checksum -> tự động thử bản dự phòng liền trước CHKN_Core_Prev.json
    try {
      const prevRes = await callDriveBridge('pullCorePrev');
      if (prevRes && prevRes.data) {
        const prevPlain = await unwrapPayloadFromDrive(prevRes.data);
        if (typeof showToast === 'function') {
          showToast('⚠️ Bản mới nhất trên Drive có dấu hiệu lỗi — đã tự động khôi phục từ bản dự phòng liền trước!', 'warn');
        }
        return { data: prevPlain, fromPrev: true, rawEnvelope: prevRes.data };
      }
    } catch (_) {}
    throw err;
  }
}

async function pushTemplateToDriveIfChanged() {
  if (typeof buildTemplateSyncPayload !== 'function') return '';
  if (!state.template || !state.template.buf || !state.template.name) return '';
  const tplPayload = await buildTemplateSyncPayload();
  if (!tplPayload.templateHash || tplPayload.templateHash === driveCfg.lastTemplateHash) return '';
  try {
    const wire = await wrapPayloadForDrive(tplPayload, {
      templateHash: tplPayload.templateHash,
      templateName: tplPayload.templateName
    });
    await callDriveBridge('pushTemplate', { payload: wire });
    driveCfg.lastTemplateHash = tplPayload.templateHash;
    return ` + biểu mẫu ${tplPayload.templateName}`;
  } catch (err) {
    // Tương thích ngược với Bridge v1.1–v1.3 chưa có lệnh pushTemplate
    if (String(err && err.message || '').includes('Lệnh không hợp lệ')) return '';
    throw err;
  }
}

async function pullTemplateFromDriveIfNeeded(remoteTemplateHash) {
  if (!remoteTemplateHash || remoteTemplateHash === driveCfg.lastTemplateHash) return '';
  if (typeof applyTemplateSyncPayload !== 'function') return '';
  try {
    const tRes = await callDriveBridge('pullTemplate');
    if (tRes && tRes.data) {
      const plain = await unwrapPayloadFromDrive(tRes.data);
      const ok = await applyTemplateSyncPayload(plain);
      if (ok) return ` + biểu mẫu ${plain.templateName || 'đơn vị'}`;
    }
  } catch (err) {
    if (err && err.code === 'NEED_PASSPHRASE') throw err;
  }
  return '';
}

/* --- PHÂN LOẠI LƯU TRỮ 3 TẦNG (CORE NHẸ vs MEDIA PACK vs SAO LƯU) --- */
function computeCanonicalCoreHash(data) {
  if (!data || typeof data !== 'object') return '';
  const lightRecords = Array.isArray(data.records)
    ? data.records.map(r => {
        const copy = { ...r };
        delete copy.avatar;
        return copy;
      })
    : [];
  const s = (data.schedSuite && typeof data.schedSuite === 'object') ? data.schedSuite : {};
  const canonical = {
    lastSheetTitle: data.lastSheetTitle || '',
    subjectCatalog: Array.isArray(data.subjectCatalog) ? data.subjectCatalog : [],
    records: lightRecords,
    trainingUpdateHistory: Array.isArray(data.trainingUpdateHistory) ? data.trainingUpdateHistory : [],
    schedSuite: {
      nextUid: s.nextUid || 1,
      staff: Array.isArray(s.staff) ? s.staff : [],
      leaves: Array.isArray(s.leaves) ? s.leaves : [],
      config: s.config || {},
      schedDays: s.schedDays || {},
      cellOverrides: s.cellOverrides || {},
      noteText: s.noteText || '',
      noteEdited: !!s.noteEdited
    }
  };
  let hash = quickHashStr(JSON.stringify(canonical));
  if (typeof getRegisteredSyncDomains === 'function') {
    for (const dom of getRegisteredSyncDomains()) {
      const domData = data[dom.payloadKey];
      if (domData && typeof domData === 'object' && typeof dom.canonicalStr === 'function') {
        const canon = dom.canonicalStr(domData);
        if (canon) hash = quickHashStr(hash + '|' + (dom.hashTag || dom.payloadKey) + '|' + canon);
      }
    }
  }
  return hash;
}

function buildCoreSyncPayload() {
  ensureDriveDeviceIdentity();
  const lightRecords = records.map(r => {
    const copy = { ...r };
    delete copy.avatar;
    return copy;
  });
  const schedSuite = {
    nextUid: state.nextUid,
    staff: state.staff,
    leaves: state.leaves,
    config: state.config,
    schedDays: state.schedDays,
    cellOverrides: state.cellOverrides,
    noteText: state.noteText,
    noteEdited: state.noteEdited
  };
  const payload = {
    type: 'chkn_core_sync_v1',
    version: 4,
    updatedAt: new Date().toISOString(),
    deviceId: driveCfg.deviceId || '',
    deviceLabel: driveCfg.deviceLabel || '',
    lastSheetTitle,
    subjectCatalog,
    records: lightRecords,
    trainingUpdateHistory: typeof loadTrainingUpdateHistory === 'function' ? loadTrainingUpdateHistory() : [],
    schedSuite
  };
  if (typeof getRegisteredSyncDomains === 'function') {
    for (const dom of getRegisteredSyncDomains()) {
      if (typeof dom.exportSnapshot === 'function') {
        const snap = dom.exportSnapshot();
        if (snap) payload[dom.payloadKey] = snap;
      }
    }
  }
  payload.coreHash = computeCanonicalCoreHash(payload);
  return payload;
}

function buildMediaSyncPayload() {
  const avatars = {};
  for (const r of records) {
    if (r.mnv && r.avatar && r.avatar.startsWith('data:image/')) {
      avatars[r.mnv] = r.avatar;
    }
  }
  const rawStr = JSON.stringify({ avatars });
  return {
    type: 'chkn_media_pack_v1',
    updatedAt: new Date().toISOString(),
    mediaHash: quickHashStr(rawStr),
    avatarCount: Object.keys(avatars).length,
    avatars
  };
}

async function applyCoreSyncPayload(data) {
  if (!data || typeof data !== 'object') return;
  driveApplyingRemoteDepth++;
  try {
    if (Array.isArray(data.subjectCatalog) && data.subjectCatalog.length) {
      subjectCatalog = data.subjectCatalog;
    }
    if (data.lastSheetTitle) lastSheetTitle = data.lastSheetTitle;

    // Giữ lại ảnh thẻ 3x4 cục bộ đang có khi kéo Core nhẹ từ Drive
    const localAvatars = new Map(records.filter(r => r.avatar).map(r => [r.mnv, r.avatar]));
    if (Array.isArray(data.records)) {
      const mergedList = data.records.map(r => ({
        ...r,
        avatar: r.avatar || localAvatars.get(extractCleanMnv(r.mnv)) || ''
      }));
      await saveAllToDB(mergedList, { silentSync: true });
    }
    if (data.schedSuite && typeof data.schedSuite === 'object') {
      const s = data.schedSuite;
      state.nextUid = s.nextUid || state.nextUid;
      state.staff = Array.isArray(s.staff) ? s.staff : [];
      state.leaves = Array.isArray(s.leaves) ? s.leaves : [];
      if (s.config) state.config = Object.assign(state.config, s.config);
      state.schedDays = s.schedDays || {};
      state.cellOverrides = s.cellOverrides || {};
      state.noteText = s.noteText || '';
      state.noteEdited = !!s.noteEdited;
      saveState({ silentSync: true, immediate: true });
      if (typeof syncControlsFromState === 'function') syncControlsFromState();
      if (typeof renderAll === 'function') renderAll();
    }
    if (Array.isArray(data.trainingUpdateHistory) && typeof mergeTrainingUpdateHistory === 'function') {
      mergeTrainingUpdateHistory(data.trainingUpdateHistory, { silentSync: true });
    }
    if (typeof getRegisteredSyncDomains === 'function') {
      for (const dom of getRegisteredSyncDomains()) {
        const domData = data[dom.payloadKey];
        if (domData && typeof domData === 'object' && typeof dom.applySnapshot === 'function') {
          await dom.applySnapshot(domData);
        }
      }
    }
    if (typeof renderStorageTierStats === 'function') renderStorageTierStats();
    if (typeof renderDashboardTab === 'function') renderDashboardTab();
  } finally {
    driveApplyingRemoteDepth = Math.max(0, driveApplyingRemoteDepth - 1);
  }
}

async function applyMediaSyncPayload(mediaData) {
  if (!mediaData || !mediaData.avatars) return 0;
  let applied = 0;
  driveApplyingRemoteDepth++;
  try {
    const updatedList = records.map(r => {
      const av = mediaData.avatars[r.mnv];
      if (av && av !== r.avatar) { applied++; return { ...r, avatar: av }; }
      return r;
    });
    if (applied > 0) await saveAllToDB(updatedList, { silentSync: true });
    if (mediaData.mediaHash) {
      driveCfg.lastMediaHash = mediaData.mediaHash;
      persistDriveCfg();
    }
  } finally {
    driveApplyingRemoteDepth = Math.max(0, driveApplyingRemoteDepth - 1);
  }
  return applied;
}

function renderStorageTierStats() {
  const box = document.getElementById('storageTierStats');
  if (!box) return;
  const coreBytes = new Blob([JSON.stringify(buildCoreSyncPayload())]).size;
  const mediaObj = buildMediaSyncPayload();
  const mediaBytes = new Blob([JSON.stringify(mediaObj)]).size;
  const ocrBytes = lastScannedPages.length ? new Blob([JSON.stringify(lastScannedPages)]).size : 0;
  box.innerHTML = [
    `<span class="pill teal">⚡ Dữ liệu hồ sơ &amp; lịch: <b>${fmtBytesKB(coreBytes)}</b> (${records.length} hồ sơ · ${state.staff.length} đội trực · ${Object.keys(state.schedDays || {}).length} ngày lịch)</span>`,
    `<span class="pill">🖼️ Kho ảnh thẻ 3×4: <b>${fmtBytesKB(mediaBytes)}</b> (${mediaObj.avatarCount} ảnh thẻ)</span>`,
    `<span class="pill none">📄 Dữ liệu đọc PDF tạm: <b>${fmtBytesKB(ocrBytes)}</b> (${lastScannedPages.length} trang)</span>`
  ].join('');
}

function setDriveBanner(msg, type = '') {
  const el = document.getElementById('driveStatusBanner');
  if (!el) return;
  el.className = 'drive-status-banner' + (type ? ' ' + type : '');
  el.innerHTML = msg;
}

async function saveAndTestDriveConfig() {
  const uEl = document.getElementById('inpDriveBridgeUrl');
  if (uEl) uEl.value = normalizeDriveBridgeUrl(uEl.value);
  saveDriveConfigLocal();

  const chk = validateDriveBridgeUrl(driveCfg.url);
  if (!chk.ok) {
    setDriveBanner(`⚠️ <b>Đường link chưa đúng định dạng:</b> ${chk.reason}`, 'warn');
    return;
  }
  if (!driveCfg.pin) {
    setDriveBanner('⚠️ Vui lòng nhập <b>Mã PIN bí mật</b> (khớp với <code>SECRET_PIN</code> trong file <code>CHKN_Drive_Bridge.gs</code>).', 'warn');
    return;
  }

  setDriveBanner('⏳ Đang kết nối Google Drive &amp; kiểm tra 5 thư mục chuẩn...', '');
  try {
    const res = await callDriveBridge('ping');
    driveCfg.folders = res.folders || {};
    stampDriveLastSyncAt();
    persistDriveCfg();
    updateDriveBadgesUi();
    const ocrNote = res.driveOcrEnabled
      ? '<span class="pill valid">Google Drive OCR tiếng Việt: ĐÃ BẬT</span>'
      : '<span class="pill soon">Drive OCR chưa bật (sẽ dùng OCR tích hợp của App)</span>';
    setDriveBanner(
      `✅ <b>Kết nối thành công!</b> Thư mục gốc: <a href="${esc(res.rootFolder?.url || '#')}" target="_blank" rel="noopener"><b>📁 ${esc(res.rootFolder?.name || 'CHKN_QuanTri_DuLieu')}</b></a> · ` +
      `<a href="${esc(res.folders?.inbox || '#')}" target="_blank" rel="noopener">📥 Mở Hộp thư QĐ</a> · ${ocrNote}` +
      (res.pendingInboxCount ? ` · <b style="color:var(--err)">Có ${res.pendingInboxCount} file QĐ đang chờ duyệt!</b>` : ''),
      'ok'
    );
    showToast('Đã kết nối thành công với Google Drive!');
    if (res.bridgeVersion) {
      driveCfg.bridgeVersion = res.bridgeVersion;
      persistDriveCfg();
    }
    if (typeof registerCurrentDeviceToken === 'function' && !driveCfg.deviceToken) {
      await registerCurrentDeviceToken();
    }
    refreshDriveBackupList();
    if (typeof refreshEmailBackupConfigUi === 'function') refreshEmailBackupConfigUi();
    if (typeof refreshPairedDevicesUi === 'function') refreshPairedDevicesUi();
    if (typeof refreshSecurityAuditLogUi === 'function') refreshSecurityAuditLogUi();
    startDriveContinuousSync();
    await syncWithDriveAuto('startup', { showFeedback: true });
    if (res.pendingInboxCount > 0) checkDriveInbox(false);
  } catch (err) {
    const rawMsg = String(err && err.message ? err.message : err);
    if (/failed to fetch|networkerror|load failed/i.test(rawMsg)) {
      const testUrl = chk.url;
      setDriveBanner(
        `❌ <b>Không kết nối được Apps Script (Failed to fetch)</b> — Thường do 1 trong 3 nguyên nhân sau:<br>` +
        `1️⃣ Khi Deploy Apps Script, mục <b>"Người có quyền truy cập" (Who has access)</b> chưa chọn <b>"Bất kỳ ai" (Anyone)</b> (nếu để <i>Chỉ mình tôi</i> Google sẽ chặn CORS).<br>` +
        `2️⃣ Link chưa phải link <code>.../exec</code> chính thức hoặc chưa cấp quyền Google Drive sau khi Deploy.<br>` +
        `3️⃣ Trình duyệt chặn kết nối từ tệp cục bộ hoặc mất mạng.<br>` +
        `<div style="margin-top:6px"><a class="btn sm teal" href="${esc(testUrl)}" target="_blank" rel="noopener">🔍 Bấm mở thử link Web App trong tab mới ↗</a> <span class="small muted">(Nếu tab mới hiện <code>{"ok":true,...}</code> là Bridge đã sống; nếu bắt đăng nhập Google nghĩa là Deploy chưa chọn <b>Anyone</b>!)</span></div>`,
        'err'
      );
    } else {
      setDriveBanner(`❌ <b>Không kết nối được Drive:</b> ${esc(rawMsg)}`, 'err');
    }
  }
}

async function wrapCorePayloadForDrive(core) {
  return wrapPayloadForDrive(core, {
    updatedAt: core.updatedAt,
    deviceLabel: core.deviceLabel,
    coreHash: core.coreHash,
    recCount: Array.isArray(core.records) ? core.records.length : 0,
    staffCount: (core.schedSuite && Array.isArray(core.schedSuite.staff)) ? core.schedSuite.staff.length : 0
  });
}

async function pushCorePayloadWrapped(core, pushOpts = {}, fetchOpts = {}) {
  const coreWire = await wrapCorePayloadForDrive(core);
  const body = {
    payload: coreWire,
    alsoBackup: !!pushOpts.alsoBackup,
    force: pushOpts.force !== false
  };
  if (pushOpts.expectedUpdatedAt) {
    body.expectedUpdatedAt = pushOpts.expectedUpdatedAt;
  }
  const pushRes = await callDriveBridge('pushCore', body, fetchOpts);
  // Cập nhật ngay mốc Core sau khi pushCore thành công (trước khi pushMedia/pushTemplate)
  driveCfg.lastRemoteCoreUpdatedAt = (pushRes && pushRes.updatedAt) || core.updatedAt;
  driveCfg.lastSyncedCoreHash = core.coreHash;
  persistDriveCfg();
  return pushRes;
}

async function pushAllToDrive(alsoBackup = true, opts = {}) {
  const silent = !!(opts && opts.silent);
  const mutexHeld = !!(opts && opts.__mutexHeld);
  if (!isDriveBridgeConfigured()) {
    if (!silent) { switchTab('sync'); alert('Hãy cấu hình Web App URL & Mã PIN Google Drive ở Tab 9 trước.'); }
    return false;
  }
  if (typeof isAppSecurityLocked === 'function' && isAppSecurityLocked()) {
    if (!silent && typeof showSecurityLockOverlay === 'function') showSecurityLockOverlay('unlock');
    return false;
  }
  if (!mutexHeld) {
    if (driveSyncInFlight) {
      driveResyncRequested = true;
      if (!silent && typeof showToast === 'function') showToast('⏳ Đang có tác vụ đồng bộ khác chạy, hệ thống sẽ thử lại ngay sau đó.', 'warn');
      return false;
    }
    driveSyncInFlight = true;
  }
  if (typeof flushSaveStateNow === 'function') flushSaveStateNow();
  try {
    // Chống ghi đè: máy đang TRỐNG mà Drive đã có dữ liệu → không cho đẩy dữ liệu rỗng lên
    if (isLocalDataEmpty()) {
      const meta = await callDriveBridge('getMeta');
      if (meta.coreUpdatedAt) {
        if (!silent && confirm('⚠️ Máy này CHƯA có dữ liệu nhân sự, trong khi Google Drive đã có dữ liệu.\n\nBấm OK để TẢI dữ liệu từ Drive về máy này (khuyến nghị).\nBấm Hủy để dừng (không ghi đè Drive).')) {
          return await pullAllFromDrive({ __mutexHeld: true });
        }
        setDriveBanner('⛔ Đã dừng: không đẩy dữ liệu rỗng lên Drive để tránh mất dữ liệu.', 'warn');
        return false;
      }
    }
    const pushSeq = driveLocalEditSeq;
    setDriveSyncVisualState('syncing', 'Đang đẩy dữ liệu lên Google Drive...');
    setDriveBanner('⏳ Đang kiểm tra phiên bản & đồng bộ Tầng 1 (Core) lên Google Drive...', '');
    const core = buildCoreSyncPayload();
    const res = await pushCorePayloadWrapped(core, { alsoBackup: !!alsoBackup, force: true });
    if (alsoBackup) {
      driveCfg.lastAutoBackupDate = new Date().toISOString().slice(0, 10);
      persistDriveCfg();
    }

    let extraMsg = '';
    const media = buildMediaSyncPayload();
    if (media.avatarCount > 0 && media.mediaHash !== driveCfg.lastMediaHash) {
      const mediaWire = await wrapPayloadForDrive(media, { mediaHash: media.mediaHash });
      await callDriveBridge('pushMedia', { payload: mediaWire });
      driveCfg.lastMediaHash = media.mediaHash;
      extraMsg += ` + cập nhật ${media.avatarCount} ảnh thẻ 3×4`;
    }
    const tplMsg = await pushTemplateToDriveIfChanged();
    if (tplMsg) extraMsg += tplMsg;

    stampDriveLastSyncAt();
    if (driveLocalEditSeq === pushSeq) {
      driveCfg.pendingLocalSync = false;
      driveCfg.pendingLocalEditedAt = '';
    }
    drivePendingConflict = null;
    driveAntiWipeAlert = null;
    driveDeferredRemoteCore = null;
    persistDriveCfg();
    const encBadge = (typeof isSecurityDriveEncryptionActive === 'function' && isSecurityDriveEncryptionActive()) ? ' · 🔐 AES-256' : '';
    setDriveSyncVisualState(driveCfg.pendingLocalSync ? 'pending' : 'idle', `Đã đồng bộ lúc ${driveCfg.lastSyncAt}${encBadge}`);
    if (typeof markSynced === 'function') markSynced(`Đã đồng bộ Drive (${driveCfg.lastSyncAt})`);
    setDriveBanner(`✅ <b>Đẩy dữ liệu lên Drive thành công</b> lúc ${driveCfg.lastSyncAt}${extraMsg}${encBadge}${res.backupName ? ` · Đã lưu thêm bản dự phòng <code>${esc(res.backupName)}</code>` : ''}.`, 'ok');
    if (!silent && typeof showToast === 'function') showToast(`Đã đồng bộ lên Google Drive${extraMsg}!`);
    if (typeof renderDashboardTab === 'function') renderDashboardTab();
    return true;
  } catch (err) {
    setDriveSyncVisualState('error', err.message || String(err));
    setDriveBanner(`❌ Lỗi đẩy dữ liệu lên Drive: ${esc(err.message || err)}`, 'err');
    if (!silent) alert('Lỗi đồng bộ lên Drive: ' + (err.message || err));
    return false;
  } finally {
    if (!mutexHeld) driveSyncInFlight = false;
  }
}

async function pullAllFromDrive(opts = {}) {
  const silent = !!(opts && opts.silent);
  const bypassAntiWipe = !!(opts && opts.bypassAntiWipe);
  const mutexHeld = !!(opts && opts.__mutexHeld);
  if (!isDriveBridgeConfigured()) {
    if (!silent) { switchTab('sync'); alert('Hãy cấu hình Web App URL & Mã PIN Google Drive ở Tab 9 trước.'); }
    return false;
  }
  if (!mutexHeld) {
    if (driveSyncInFlight) {
      driveResyncRequested = true;
      return false;
    }
    driveSyncInFlight = true;
  }
  try {
    setDriveSyncVisualState('syncing', 'Đang tải dữ liệu mới nhất từ Google Drive...');
    setDriveBanner('⏳ Đang tải dữ liệu mới nhất từ Google Drive...', '');
    const pulled = await pullCoreWithPrevFallback();
    if (!pulled.data) {
      if (!isLocalDataEmpty() && driveCfg.lastRemoteCoreUpdatedAt) {
        triggerAntiWipeAlert({
          kind: 'drive-missing',
          localRecs: Array.isArray(records) ? records.length : 0,
          localStaff: (state && Array.isArray(state.staff)) ? state.staff.length : 0
        });
        return false;
      }
      setDriveSyncVisualState('idle', 'Chưa có dữ liệu trên Drive');
      setDriveBanner('⚠️ Chưa có file <code>CHKN_Core_Latest.json</code> trên Drive. Hãy bấm <b>Đẩy dữ liệu lên Drive</b> từ máy chính trước.', 'warn');
      return false;
    }
    if (!bypassAntiWipe) {
      const wipeRisk = detectDangerousRemoteWipe(pulled.data);
      if (wipeRisk) {
        triggerAntiWipeAlert({
          ...wipeRisk,
          remoteData: pulled.data,
          remoteWireData: pulled.rawEnvelope || null,
          remoteUpdatedAt: pulled.data.updatedAt || ''
        });
        return false;
      }
    }
    await applyCoreSyncPayload(pulled.data);

    let extraNote = '';
    const meta = await callDriveBridge('getMeta');
    if (meta.mediaHash && meta.mediaHash !== driveCfg.lastMediaHash) {
      const mRes = await callDriveBridge('pullMedia');
      if (mRes && mRes.data) {
        const plainMedia = await unwrapPayloadFromDrive(mRes.data);
        const cnt = await applyMediaSyncPayload(plainMedia);
        if (cnt) extraNote += ` + ${cnt} ảnh thẻ 3×4`;
      }
    }
    const tplNote = await pullTemplateFromDriveIfNeeded(meta.templateHash);
    if (tplNote) extraNote += tplNote;

    stampDriveLastSyncAt();
    driveCfg.lastRemoteCoreUpdatedAt = pulled.data.updatedAt || meta.coreUpdatedAt || driveCfg.lastRemoteCoreUpdatedAt;
    driveCfg.lastSyncedCoreHash = computeCanonicalCoreHash(pulled.data);
    driveCfg.pendingLocalSync = false;
    driveCfg.pendingLocalEditedAt = '';
    drivePendingConflict = null;
    driveAntiWipeAlert = null;
    driveDeferredRemoteCore = null;
    persistDriveCfg();
    setDriveSyncVisualState('idle', `Đã cập nhật từ Drive lúc ${driveCfg.lastSyncAt}`);
    if (typeof markSynced === 'function') markSynced(`Đã kéo từ Drive (${driveCfg.lastSyncAt})`);
    setDriveBanner(`✅ <b>Đã tải dữ liệu mới nhất từ Drive</b> (${records.length} hồ sơ, ${state.staff.length} nhân sự trực${extraNote}).`, 'ok');
    if (!silent && typeof showToast === 'function') showToast(`Đã đồng bộ về máy (${records.length} hồ sơ${extraNote})!`);
    if (typeof renderDashboardTab === 'function') renderDashboardTab();
    return true;
  } catch (err) {
    if (err && err.code === 'NEED_PASSPHRASE') {
      setDriveSyncVisualState('pending', 'Cần nhập Mật khẩu bảo mật để giải mã dữ liệu Drive');
      return false;
    }
    setDriveSyncVisualState('error', err.message || String(err));
    setDriveBanner(`❌ Lỗi tải dữ liệu từ Drive: ${esc(err.message || err)}`, 'err');
    if (!silent) alert('Lỗi tải từ Drive: ' + (err.message || err));
    return false;
  } finally {
    if (!mutexHeld) driveSyncInFlight = false;
  }
}

function quickDriveSyncAction() {
  if (!isDriveBridgeConfigured()) {
    switchTab('sync');
    showToast('Hãy dán Web App URL & Mã PIN để kích hoạt đồng bộ Google Drive', 'warn');
    return;
  }
  if (driveAntiWipeAlert) {
    switchTab('sync');
    const b = document.getElementById('driveAntiWipeBanner');
    if (b) b.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  if (drivePendingConflict) {
    openDriveConflictModal();
    return;
  }
  syncWithDriveAuto('manual', { showFeedback: true });
}

function countRegisteredDomainItems(sourceData = null) {
  let total = 0;
  if (typeof getRegisteredSyncDomains !== 'function') return 0;
  for (const dom of getRegisteredSyncDomains()) {
    try {
      const snap = sourceData
        ? sourceData[dom.payloadKey]
        : (typeof dom.exportSnapshot === 'function' ? dom.exportSnapshot() : null);
      if (!snap || typeof snap !== 'object') continue;
      if (Array.isArray(snap.items)) total += snap.items.length;
      if (Array.isArray(snap.leaveEntries)) total += snap.leaveEntries.length;
      if (Array.isArray(snap.otEntries)) total += snap.otEntries.length;
      if (snap.years && typeof snap.years === 'object') {
        for (const y of Object.values(snap.years)) {
          if (!y || typeof y !== 'object') continue;
          if (Array.isArray(y.leaves)) total += y.leaves.length;
          if (Array.isArray(y.otLog)) total += y.otLog.length;
        }
      }
    } catch (_) {}
  }
  return total;
}

function isLocalDataEmpty() {
  const hasRecs = Array.isArray(records) && records.length > 0;
  const hasStaff = !!(typeof state !== 'undefined' && state && Array.isArray(state.staff) && state.staff.length > 0);
  if (hasRecs || hasStaff) return false;
  return countRegisteredDomainItems(null) === 0;
}

async function createDriveSnapshotBackup() {
  if (!isDriveBridgeConfigured()) { alert('Hãy kết nối Google Drive ở trên trước.'); return false; }
  try {
    const core = buildCoreSyncPayload();
    const wire = await wrapCorePayloadForDrive(core);
    const res = await callDriveBridge('createBackup', { payload: wire });
    showToast(`Đã tạo bản sao lưu ${res.name} trên Drive!`);
    refreshDriveBackupList();
    return true;
  } catch (err) {
    alert('Lỗi tạo bản sao lưu: ' + (err.message || err));
    return false;
  }
}

async function refreshDriveBackupList() {
  const box = document.getElementById('driveBackupsList');
  if (!box || !isDriveBridgeConfigured()) return;
  box.innerHTML = '⏳ Đang tải danh sách bản sao lưu từ <code>02_SaoLuu_DinhKy/</code>...';
  try {
    const res = await callDriveBridge('listBackups');
    const list = res.backups || [];
    if (!list.length) {
      box.innerHTML = 'Chưa có bản sao lưu nào trong <code>02_SaoLuu_DinhKy/</code>. Bấm <b>"📸 Tạo bản sao lưu ngay"</b> để lưu bản đầu tiên.';
      return;
    }
    box.innerHTML = `<div style="display:flex;flex-direction:column;gap:6px">${list.slice(0, 12).map(b => `
      <div class="row center between" style="padding:7px 10px;border:1px solid var(--ln);border-radius:8px;background:var(--sf-2)">
        <div>
          <b>${esc(b.name)}</b> <span class="muted">(${fmtBytesKB(b.size)} · ${new Date(b.updatedAt).toLocaleString('vi-VN')})</span>
        </div>
        <div class="row center" style="gap:6px">
          <a class="btn sm ghost" href="${esc(b.url)}" target="_blank" rel="noopener">Mở Drive</a>
          <button type="button" class="btn sm teal" data-bid="${esc(b.id)}" data-bname="${esc(b.name)}" onclick="restoreDriveBackupById(this.dataset.bid, this.dataset.bname)">↩️ Khôi phục</button>
        </div>
      </div>
    `).join('')}</div>`;
  } catch (err) {
    box.innerHTML = `<span style="color:var(--err)">Lỗi tải danh sách sao lưu: ${esc(err.message || err)}</span>`;
  }
}

async function restoreDriveBackupById(fileId, name) {
  if (!confirm(`Khôi phục toàn bộ dữ liệu từ bản sao lưu "${name}" trên Google Drive?\n(Dữ liệu hiện tại trên máy sẽ được thay thế bằng bản sao lưu này.)`)) return;
  try {
    const res = await callDriveBridge('restoreBackup', { fileId });
    if (res.data) {
      const plain = await unwrapPayloadFromDrive(res.data);
      await applyCoreSyncPayload(plain);
      showToast(`Đã khôi phục thành công từ ${name}!`);
      renderDashboardTab();
    }
  } catch (err) {
    if (err && err.code === 'NEED_PASSPHRASE') return;
    alert('Lỗi khôi phục bản sao lưu: ' + (err.message || err));
  }
}

function copyDriveBridgeHint() {
  alert(
    'HƯỚNG DẪN CÀI CẦU NỐI GOOGLE DRIVE (CHỈ 3 PHÚT):\n\n' +
    '1. Mở file CHKN_Drive_Bridge.gs trên Google Drive (hoặc GitHub) -> Copy toàn bộ mã.\n' +
    '2. Truy cập https://script.google.com -> bấm "Dự án mới" -> dán mã -> đổi SECRET_PIN thành mã riêng của bạn.\n' +
    '3. (Để đọc PDF scan/Ảnh siêu chuẩn) Cột trái mục Dịch vụ (Services) -> bấm "+" -> chọn "Drive API" -> Thêm.\n' +
    '4. Bấm "Triển khai" (Deploy) -> "Ứng dụng web" -> Thực thi: Tôi | Truy cập: Bất kỳ ai -> Copy link dán vào ô Web App URL ở Tab 9!\n' +
    '5. (Tùy chọn tự quét ngầm Hộp thư QĐ) Vào "Trình kích hoạt" (Triggers) -> thêm hàm scanInboxTrigger chạy mỗi 5–10 phút.'
  );
}

/* ==========================================================================
   HỘP THƯ QUYẾT ĐỊNH ĐÀO TẠO TỰ ĐỘNG (05_HopThu_QuyetDinh_DaoTao)
   Tự phát hiện biến động · Đọc văn bản · Đối chiếu nhân sự · Tự tạo môn mới
   ========================================================================== */
function extractNewSubjectNameFromText(fullText, fileName = '') {
  const clean = String(fullText || '').replace(/\r/g, '\n');
  const patterns = [
    /(?:về việc|v\/v)\s*(?:công nhận kết quả|cấp chứng chỉ|hoàn thành)[^.\n]{4,110}/i,
    /(?:khóa\s*(?:đào tạo|huấn luyện|bồi dưỡng)|chuyên đề|lớp\s*(?:đào tạo|huấn luyện))\s*[:\-–]?\s*([^\n.;(]{5,95})/i,
    /(?:môn học|nội dung huấn luyện)\s*[:\-–]?\s*([^\n.;(]{5,95})/i
  ];
  for (const rx of patterns) {
    const m = clean.match(rx);
    if (m) {
      let cand = (m[1] || m[0]).replace(/^(về việc|v\/v)\s*/i, '').replace(/^(công nhận kết quả|cấp chứng chỉ|hoàn thành)\s*/i, '').replace(/\s+/g, ' ').trim();
      if (cand.length >= 6 && cand.length <= 95) return cand.charAt(0).toUpperCase() + cand.slice(1);
    }
  }
  const baseName = String(fileName || '').replace(/\.[^.]+$/, '').replace(/[_\-]+/g, ' ').trim();
  return baseName || 'Chuyên đề đào tạo mới';
}

function analyzeInboxDecisionItem(rawItem) {
  const text = String(rawItem.text || '');
  const normTxt = norm(text);

  // 1. Trích Số Quyết định & Ngày ký (dùng chung bộ phân tích chuẩn từ js/09 nếu đã nạp)
  let decisionNo = '';
  let signDate = '';
  let year = String(new Date().getFullYear());
  if (typeof parseTrainingDecisionHeader === 'function') {
    const hdr = parseTrainingDecisionHeader(text, { allowBodyDateFallback: true });
    decisionNo = hdr.cleanQdCode || '';
    signDate = hdr.signDate || '';
    year = hdr.signYear || year;
  }
  if (!decisionNo) {
    const qdMatch = text.match(/(\d{1,5}\s*\/\s*QĐ[\w\-–Đđ]+)/i) || text.match(/Số\s*[:.]?\s*([\w\/\-–Đđ]{4,30})/i);
    decisionNo = qdMatch ? qdMatch[1].replace(/\s+/g, '') : '';
  }
  if (!signDate) {
    const dateVi = text.match(/ngày\s*(\d{1,2})\s*tháng\s*(\d{1,2})\s*năm\s*(20\d{2})/i);
    const dateSlash = text.match(/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/);
    if (dateVi) {
      signDate = `${pad2(+dateVi[1])}/${pad2(+dateVi[2])}/${dateVi[3]}`;
      year = dateVi[3];
    } else if (dateSlash) {
      signDate = `${pad2(+dateSlash[1])}/${pad2(+dateSlash[2])}/${dateSlash[3]}`;
      year = dateSlash[3];
    } else {
      const yAny = text.match(/\b(202[2-9]|203\d)\b/);
      if (yAny) year = yAny[1];
    }
  }

  // 2. Nhận diện Chuyên đề / Môn học (đã có trong subjectCatalog hay MÔN HỌC MỚI?)
  let matchedSubject = null;
  const kwRules = [
    [1, /ly thuyet chua chay/],
    [2, /thuc hanh chua chay/],
    [3, /kien thuc chung hang khong|ktchkdd/],
    [4, /an toan ve sinh lao dong|atvsld/],
    [5, /hang hoa nguy hiem|\bhnh\b|hnh7r/],
    [6, /an toan hang khong|an toan san do|\bathk\b/],
    [7, /an ninh hang khong|an kvhc|an-kvhc/],
    [8, /dieu khien xe o to|qlc2/],
    [9, /dieu khien xe chua chay|qlc6/],
    [10, /quan ly an toan|\bsms\b/],
    [11, /resqtec|cuu ho tau bay/],
    [12, /kiem tra pccc|dh pccc|t06-tt1/]
  ];
  for (const [sttId, rx] of kwRules) {
    if (rx.test(normTxt)) {
      matchedSubject = subjectCatalog.find(s => s.stt === sttId) || null;
      if (matchedSubject) break;
    }
  }
  if (!matchedSubject) {
    for (const s of subjectCatalog) {
      const core = norm(s.name).replace(/\([^)]*\)/g, '').trim();
      if (core.length >= 8 && normTxt.includes(core)) { matchedSubject = s; break; }
    }
  }

  const cycMatch = text.match(/(?:định kỳ|đk|hiệu lực|chu kỳ)\s*[:.]?\s*(\d)\s*năm/i);
  const detectedCycle = matchedSubject ? (matchedSubject.cycle || 3) : (cycMatch ? Number(cycMatch[1]) : 3);
  const isNewSubject = !matchedSubject;
  const proposedSubjectName = matchedSubject ? matchedSubject.name : extractNewSubjectNameFromText(text, rawItem.name);

  let retrain = '';
  const yrNum = Number(year);
  if (signDate && /^\d{2}\/\d{2}\/\d{4}$/.test(signDate)) {
    retrain = `${signDate.slice(0, 6)}${yrNum + detectedCycle}`;
  } else if (yrNum >= 2000) {
    retrain = String(yrNum + detectedCycle);
  }

  // 3. Đối chiếu danh sách nhân sự đang quản lý (records)
  const lines = text.split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const matches = [];
  const seenMnv = new Set();
  for (const r of records) {
    const cleanM = extractCleanMnv(r.mnv);
    const nName = norm(r.hoTen);
    if (!nName || nName.length < 4) continue;
    let hitLine = '';
    let confidence = '';
    for (const ln of lines) {
      const nLn = norm(ln);
      if (cleanM && !/^AUTO/i.test(cleanM) && nLn.includes(cleanM.replace(/^0+/, '')) && nLn.includes(nName.split(' ').pop())) {
        hitLine = ln; confidence = '100% (MNV + Tên)'; break;
      }
      if (nLn.includes(nName)) {
        hitLine = ln; confidence = '100% (Khớp họ tên)'; break;
      }
    }
    if (!hitLine) continue;
    if (seenMnv.has(r.mnv)) continue;
    seenMnv.add(r.mnv);

    const codeMatch = hitLine.match(/(\b20\d{2}\/[A-Z0-9\-Đđ\/]{5,40}\b)/i) || hitLine.match(/(?:Mã\s*[:.]?\s*)([A-Z0-9\-Đđ\/]{4,35})/i);
    const curTr = matchedSubject ? (r.trainings || []).find(t => t.stt === matchedSubject.stt) : null;
    const prevYr = curTr ? Number((String(curTr.namHoc || '').match(/\b(20\d{2})\b/) || [])[1] || 0) : 0;
    const isDowngrade = prevYr > 0 && yrNum > 0 && prevYr > yrNum;

    matches.push({
      mnv: r.mnv,
      hoTen: r.hoTen,
      chucVu: r.chucVu || '',
      confidence,
      courseCode: codeMatch ? codeMatch[1].trim() : '',
      prevYear: curTr?.namHoc || 'Chưa học',
      prevRetrain: curTr?.daoTaoLai || '',
      isDowngrade,
      checked: !isDowngrade,
      rawLine: hitLine.slice(0, 140)
    });
  }

  return {
    ...rawItem,
    decisionNo,
    signDate,
    year,
    retrain,
    detectedCycle,
    isNewSubject,
    matchedSubjectStt: matchedSubject ? matchedSubject.stt : null,
    proposedSubjectName,
    matches
  };
}

function updateInboxBadges() {
  const cnt = pendingInboxItems.length;
  const bdg = document.getElementById('bdgInbox');
  if (bdg) { bdg.textContent = String(cnt); bdg.hidden = cnt === 0; }
  const dashBox = document.getElementById('dashInboxAlert');
  if (dashBox) {
    if (cnt > 0) {
      const totalMatched = pendingInboxItems.reduce((s, it) => s + (it.matches ? it.matches.length : 0), 0);
      dashBox.innerHTML = `
        <div class="row center between">
          <div>
            <b>🔔 Phát hiện ${cnt} file Quyết định đào tạo mới trong Hộp thư Google Drive!</b>
            — Tự động đối chiếu khớp <b>${totalMatched} lượt nhân sự</b> đang quản lý.
          </div>
          <button type="button" class="btn sm teal" onclick="openInboxModal()">📥 Xem &amp; Xác nhận ngay</button>
        </div>
      `;
      dashBox.classList.add('show');
    } else {
      dashBox.classList.remove('show');
    }
  }
}

function fmtShortTimeNow() {
  const d = new Date();
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())} (${pad2(d.getDate())}/${pad2(d.getMonth() + 1)})`;
}

async function checkDriveInbox(showFeedback = false, opts = {}) {
  const forceRescan = !!(opts && opts.forceRescan);
  if (!isDriveBridgeConfigured()) {
    if (showFeedback) {
      const st = document.getElementById('inboxModalStatus');
      if (st) st.innerHTML = '⚠️ Chưa kết nối Google Drive Bridge. Hãy vào <b>Tab 9 (Drive &amp; Sao lưu)</b> để dán Web App URL &amp; Mã PIN.';
      if (typeof showToast === 'function') showToast('Chưa cấu hình Google Drive Bridge ở Tab 9.', 'warn');
    }
    return { ok: false, count: 0 };
  }
  if (driveScanInFlight) return { ok: false, busy: true, count: pendingInboxItems.length };
  driveScanInFlight = true;

  const st = document.getElementById('inboxModalStatus');
  if (st) st.textContent = forceRescan
    ? '♻️ Đang quét & chạy lại Google OCR toàn bộ thư mục 05_HopThu_QuyetDinh_DaoTao...'
    : '⏳ Đang quét thư mục 05_HopThu_QuyetDinh_DaoTao trên Google Drive...';
  try {
    const res = await callDriveBridge('checkInbox', forceRescan ? { forceRescan: true } : {});
    const rawItems = res.items || [];
    pendingInboxItems = rawItems.map(analyzeInboxDecisionItem);
    driveCfg.lastScanAt = fmtShortTimeNow();
    driveCfg.lastScanTs = Date.now();
    if (res.inboxUrl) {
      driveCfg.folders = { ...(driveCfg.folders || {}), inbox: res.inboxUrl };
    }
    persistDriveCfg();

    updateInboxBadges();
    updateDriveScanScheduleUi();
    renderInboxModalBody(res.inboxUrl || driveCfg.folders?.inbox || '');

    // Tùy chọn tự động ghi khi khớp 100% (nếu người dùng chủ động bật)
    if (driveCfg.autoApplyInbox && pendingInboxItems.length) {
      for (let i = pendingInboxItems.length - 1; i >= 0; i--) {
        const it = pendingInboxItems[i];
        const solidMatches = it.matches.filter(m => m.checked && m.confidence.startsWith('100%'));
        if (it.ocrOk && !it.isNewSubject && it.decisionNo && solidMatches.length > 0) {
          await commitInboxDecisionObject(it, { silent: true });
          pendingInboxItems.splice(i, 1);
        }
      }
      updateInboxBadges();
      renderInboxModalBody(res.inboxUrl || driveCfg.folders?.inbox || '');
    }

    if (showFeedback && typeof showToast === 'function') {
      showToast(
        pendingInboxItems.length
          ? `🔔 Phát hiện ${pendingInboxItems.length} file mới trong thư mục Drive!`
          : `✅ Đã quét xong lúc ${driveCfg.lastScanAt} — hiện chưa có file mới trên Drive.`
      );
    }
    return { ok: true, count: pendingInboxItems.length };
  } catch (err) {
    if (st) st.innerHTML = `<span style="color:var(--err)">❌ Không quét được Hộp thư Drive: ${esc(err.message || err)}</span>`;
    if (showFeedback && typeof showToast === 'function') {
      showToast(`❌ Lỗi quét Drive: ${err.message || err}`, 'warn');
    }
    return { ok: false, error: err, count: pendingInboxItems.length };
  } finally {
    driveScanInFlight = false;
  }
}

function toggleAllInboxMatches(idx, checked) {
  document.querySelectorAll(`.ibx-chk-${idx}`).forEach(chk => { chk.checked = !!checked; });
  updateInboxSelectedCount(idx);
}

function updateInboxSelectedCount(idx) {
  const all = Array.from(document.querySelectorAll(`.ibx-chk-${idx}`));
  const sel = all.filter(c => c.checked).length;
  const lbl = document.getElementById(`ibxSelCount_${idx}`);
  if (lbl) lbl.textContent = `Đã tích chọn ${sel} / ${all.length} nhân sự khớp tên`;
  const master = document.getElementById(`ibxChkAll_${idx}`);
  if (master) {
    master.checked = all.length > 0 && sel === all.length;
    master.indeterminate = sel > 0 && sel < all.length;
  }
}

function renderInboxModalBody(inboxUrl = '') {
  if (typeof renderTrainingUpdateHistory === 'function') renderTrainingUpdateHistory();
  const st = document.getElementById('inboxModalStatus');
  const box = document.getElementById('inboxItemsContainer');
  if (!box) return;
  if (st) {
    const linkHtml = inboxUrl ? ` · <a href="${esc(inboxUrl)}" target="_blank" rel="noopener">Mở thư mục 05_HopThu_QuyetDinh_DaoTao trên Drive ↗</a>` : '';
    st.innerHTML = `Tìm thấy <b>${pendingInboxItems.length}</b> tệp chưa xử lý${linkHtml}`;
  }
  if (!pendingInboxItems.length) {
    box.innerHTML = `<div class="drive-status-banner"><b>Hộp thư trống.</b> Khi có file Quyết định công nhận kết quả đào tạo mới (PDF, ảnh chụp, Word, Excel), hãy tải vào thư mục <code>05_HopThu_QuyetDinh_DaoTao</code> trên Google Drive hoặc bấm nút <b>"Thả file QĐ"</b> ở góc trên.</div>`;
    return;
  }

  box.innerHTML = pendingInboxItems.map((it, idx) => {
    const subOptions = [
      `<option value="new"${it.isNewSubject ? ' selected' : ''}>+ TẠO CHUYÊN ĐỀ / CỘT MỚI (#${subjectCatalog.length + 1})</option>`,
      ...subjectCatalog.map(s => `<option value="${s.stt}"${it.matchedSubjectStt === s.stt ? ' selected' : ''}>${s.stt}. ${esc(s.name)}</option>`)
    ].join('');

    const initCheckedCount = it.matches.filter(m => m.checked).length;
    const allInitChecked = it.matches.length > 0 && initCheckedCount === it.matches.length;

    const matchesHtml = it.matches.length
      ? `<div class="table-wrap inbox-matches-wrap"><table class="inbox-matches-tbl" style="min-width:580px"><thead><tr><th class="ibx-col-chk" style="width:42px;text-align:center"><label class="ibx-chk-all-lbl"><input type="checkbox" id="ibxChkAll_${idx}" ${allInitChecked ? 'checked' : ''} title="Chọn / Bỏ chọn tất cả" onchange="toggleAllInboxMatches(${idx}, this.checked)" style="width:16px;height:16px;accent-color:var(--teal)" /><span class="ibx-chk-all-txt">Chọn tất cả (${it.matches.length})</span></label></th><th>MNV</th><th>Họ và tên</th><th>Hiện tại</th><th>Mã khóa học</th><th>Độ khớp</th></tr></thead><tbody>${it.matches.map((m, mi) => `
          <tr class="ibx-match-row">
            <td class="ibx-td-chk" style="text-align:center"><input type="checkbox" class="ibx-chk-${idx}" data-mi="${mi}" ${m.checked ? 'checked' : ''} onchange="updateInboxSelectedCount(${idx})" style="width:16px;height:16px;accent-color:var(--teal)" /></td>
            <td class="mono ibx-td-mnv" data-label="MNV">${esc(m.mnv)}</td>
            <td class="ibx-td-name" data-label="Nhân sự"><b>${esc(m.hoTen)}</b><div class="small muted">${esc(m.chucVu)}</div></td>
            <td class="small ibx-td-prev" data-label="Hiện tại">${esc(m.prevYear)}${m.isDowngrade ? ' <span class="pill expired">Mới hơn QĐ này</span>' : ''}</td>
            <td class="ibx-td-code" data-label="Mã khóa học"><input type="text" class="ibx-code-${idx} inbox-code-inp" data-mi="${mi}" value="${esc(m.courseCode)}" placeholder="Mã khóa (nếu có)" /></td>
            <td class="small ibx-td-conf" data-label="Độ khớp"><span class="pill valid">${esc(m.confidence)}</span></td>
          </tr>
        `).join('')}</tbody></table></div>`
      : `<div class="drive-status-banner warn">${it.needsClientParse ? 'File này chưa được Google OCR đọc (hãy bật Drive API Service trong Apps Script hoặc nạp ở Tab 6 OCR).' : 'Đã đọc nội dung file nhưng chưa khớp tên nhân sự nào đang quản lý trong Tab 5.'}</div>`;

    return `<div class="inbox-item-card" id="inboxCard_${idx}">
      <div class="row center between inbox-card-hd" style="flex-wrap:wrap;gap:8px">
        <div class="inbox-card-title" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0">
          <b class="inbox-file-name" style="display:inline-flex;align-items:center;gap:6px"><svg class="ico ico-sm" aria-hidden="true"><use href="#i-file"/></svg><span>${esc(it.name)}</span></b>
          <div class="inbox-card-badges">
            ${it.isNewSubject ? '<span class="inbox-new-badge">Phát hiện MÔN HỌC MỚI</span>' : '<span class="pill valid">Khớp môn đã có</span>'}
            <span class="pill teal">Khớp ${it.matches.length}/${records.length} nhân sự</span>
          </div>
        </div>
        <div class="row center inbox-card-acts" style="gap:6px">
          ${it.url ? `<a class="btn sm ghost" href="${esc(it.url)}" target="_blank" rel="noopener">Xem gốc ↗</a>` : ''}
          <button type="button" class="btn sm ghost" onclick="dismissInboxDecision(${idx})" title="Chuyển sang Da_Xu_Ly mà không sửa hồ sơ">Bỏ qua</button>
        </div>
      </div>

      <div class="grid-2" style="gap:10px 12px">
        <div class="field">
          <label>Ghi vào Chuyên đề / Môn học</label>
          <select id="ibxSubMode_${idx}" onchange="document.getElementById('ibxNewWrap_${idx}').hidden = this.value !== 'new'">${subOptions}</select>
        </div>
        <div class="field">
          <label>Số Quyết định &amp; Ngày ký</label>
          <input type="text" id="ibxDec_${idx}" value="${esc(it.decisionNo ? `${it.decisionNo}${it.signDate ? ' ngày ' + it.signDate : ''}` : it.name)}" />
        </div>
        <div class="field" id="ibxNewWrap_${idx}" ${it.isNewSubject ? '' : 'hidden'}>
          <label>Tên môn học mới (sẽ tự tạo cột mới cho toàn Đội)</label>
          <input type="text" id="ibxNewName_${idx}" value="${esc(it.proposedSubjectName)}" />
        </div>
        <div class="field">
          <label>Năm học · Hạn đào tạo lại · Chu kỳ (năm)</label>
          <div class="row inbox-date-grid" style="gap:6px;flex-wrap:nowrap">
            <input type="text" id="ibxYear_${idx}" value="${esc(it.year)}" placeholder="Năm học" style="width:88px" />
            <input type="text" id="ibxRetrain_${idx}" value="${esc(it.retrain)}" placeholder="Hạn ĐT lại" style="flex:1;min-width:0" />
            <input type="number" id="ibxCycle_${idx}" value="${it.detectedCycle || 3}" min="1" max="10" style="width:68px" title="Chu kỳ năm" />
          </div>
        </div>
      </div>

      <div class="row center between inbox-default-other" style="flex-wrap:wrap;gap:8px">
        <label class="small muted inbox-default-other-lbl" style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap">
          <span>Người <b>không có tên</b> trong QĐ (nếu là môn mới) gắn trạng thái:</span>
          <select id="ibxDefaultOther_${idx}" style="width:auto;min-height:32px;padding:4px 8px">
            <option value="Chưa đào tạo">Chưa đào tạo (môn bắt buộc toàn đội)</option>
            <option value="Không đào tạo">Không đào tạo / Miễn (môn chuyên biệt)</option>
          </select>
        </label>
      </div>

      ${matchesHtml}

      <div class="ocr-confirm-footer inbox-confirm-row">
        <div class="ocr-confirm-info">
          <strong id="ibxSelCount_${idx}">Đã tích chọn ${initCheckedCount} / ${it.matches.length} nhân sự khớp tên</strong>
          <span class="small muted">Kiểm tra danh sách hoặc nhập mã khóa học trước khi xác nhận.</span>
        </div>
        <button type="button" class="btn teal ocr-confirm-btn" onclick="confirmInboxDecision(${idx})"><svg class="ico ico-sm" aria-hidden="true"><use href="#i-check"/></svg>Xác nhận ghi vào Hồ sơ &amp; Đồng bộ Drive</button>
      </div>
    </div>`;
  }).join('');
}

async function commitInboxDecisionObject(item, opts = {}) {
  const {
    subMode = item.isNewSubject ? 'new' : String(item.matchedSubjectStt),
    newSubName = item.proposedSubjectName,
    cycle = item.detectedCycle || 3,
    decisionStr = item.decisionNo ? `${item.decisionNo}${item.signDate ? ' ngày ' + item.signDate : ''}` : item.name,
    year = item.year,
    retrain = item.retrain,
    defaultOther = 'Chưa đào tạo',
    selectedMatches = item.matches.filter(m => m.checked),
    silent = false
  } = opts;

  if (!selectedMatches.length) {
    if (!silent) alert('Chưa có nhân sự nào được tích chọn để cập nhật.');
    return false;
  }

  // Lưu snapshot để Hoàn tác nếu cần
  lastDeletedHrBackup = {
    recordsSnapshot: records.map(r => JSON.parse(JSON.stringify(r))),
    label: `cập nhật từ QĐ ${item.decisionNo || item.name}`
  };

  let targetSub;
  let createdNew = false;
  if (subMode === 'new') {
    let finalName = String(newSubName || 'Chuyên đề mới').trim();
    if (cycle > 0 && !/\(\s*ĐK/i.test(finalName) && !/\d+\s*năm/i.test(finalName)) {
      finalName = `${finalName} (ĐK ${cycle} năm)`;
    }
    const nextStt = subjectCatalog.reduce((m, s) => Math.max(m, s.stt), 0) + 1;
    targetSub = { stt: nextStt, name: finalName, cycle: Number(cycle) || 3 };
    subjectCatalog.push(targetSub);
    createdNew = true;
  } else {
    targetSub = subjectCatalog.find(s => s.stt === Number(subMode));
  }
  if (!targetSub) return false;

  const selMap = new Map(selectedMatches.map(m => [m.mnv, m]));
  const historyEntries = [];
  const updatedRecords = records.map(r => {
    const shaped = ensureRecordShape(r);
    const trIdx = shaped.trainings.findIndex(t => t.stt === targetSub.stt);
    const hit = selMap.get(r.mnv);
    if (hit && trIdx >= 0) {
      const oldT = shaped.trainings[trIdx];
      const canCuFull = hit.courseCode ? `${decisionStr} (Mã: ${hit.courseCode})` : decisionStr;
      historyEntries.push({
        mnv: shaped.mnv,
        hoTen: shaped.hoTen,
        newYear: year,
        newRetrain: retrain,
        newCanCu: canCuFull,
        prev: { namHoc: oldT.namHoc || '', daoTaoLai: oldT.daoTaoLai || '', canCu: oldT.canCu || '' },
        undone: false
      });
      shaped.trainings[trIdx] = {
        stt: targetSub.stt,
        chuyenDe: targetSub.name,
        namHoc: year,
        daoTaoLai: retrain,
        canCu: canCuFull
      };
      shaped.updatedAt = new Date().toISOString();
    } else if (createdNew && trIdx >= 0) {
      shaped.trainings[trIdx] = {
        stt: targetSub.stt,
        chuyenDe: targetSub.name,
        namHoc: defaultOther,
        daoTaoLai: defaultOther,
        canCu: defaultOther
      };
    }
    return shaped;
  });

  await saveAllToDB(updatedRecords);
  if (typeof recordTrainingUpdateHistory === 'function') {
    recordTrainingUpdateHistory({
      source: 'Hộp thư Drive',
      subjectStt: targetSub.stt,
      subjectName: targetSub.name,
      isNewSubject: createdNew,
      year,
      retrain,
      decision: decisionStr,
      entries: historyEntries
    });
  }

  // Đánh dấu xong trên Drive (chuyển file sang Da_Xu_Ly) + tự đồng bộ Core (đã bọc E2EE) lên Drive
  if (isDriveBridgeConfigured() && item.id) {
    try { await callDriveBridge('markInboxDone', { fileId: item.id }); } catch (_) {}
    try {
      if (driveCfg.autoSync !== false && !drivePendingConflict && !driveAntiWipeAlert) {
        await syncWithDriveAuto('local-change');
      } else if (!drivePendingConflict && !driveAntiWipeAlert && !driveSyncInFlight) {
        driveSyncInFlight = true;
        try {
          const pushSeq = driveLocalEditSeq;
          const core = buildCoreSyncPayload();
          const useStrict = driveCfg.strictConflict === true && !!driveCfg.lastRemoteCoreUpdatedAt;
          await pushCorePayloadWrapped(core, {
            alsoBackup: false,
            force: !useStrict,
            expectedUpdatedAt: useStrict ? driveCfg.lastRemoteCoreUpdatedAt : ''
          });
          stampDriveLastSyncAt();
          if (driveLocalEditSeq === pushSeq) {
            driveCfg.pendingLocalSync = false;
            driveCfg.pendingLocalEditedAt = '';
          }
          persistDriveCfg();
          setDriveSyncVisualState(driveCfg.pendingLocalSync ? 'pending' : 'idle', `Đã đồng bộ lúc ${driveCfg.lastSyncAt}`);
        } finally {
          driveSyncInFlight = false;
        }
      } else {
        driveResyncRequested = true;
      }
    } catch (err) {
      if (err && err.code === 'CONFLICT') {
        let remoteData = null;
        let remoteWireData = null;
        try {
          const pulled = await pullCoreWithPrevFallback();
          remoteData = pulled && pulled.data ? pulled.data : null;
          remoteWireData = pulled && pulled.rawEnvelope ? pulled.rawEnvelope : null;
        } catch (_) {}
        enterDriveConflictState({
          reason: 'both-changed',
          remoteUpdatedAt: (err.data && err.data.remoteUpdatedAt) || (remoteData && remoteData.updatedAt) || '',
          remoteDeviceLabel: (err.data && err.data.remoteDeviceLabel) || (remoteData && remoteData.deviceLabel) || 'Thiết bị khác',
          remoteData,
          remoteWireData
        });
      }
    }
  }

  const msg = createdNew
    ? `Đã tạo chuyên đề mới #${targetSub.stt} "${targetSub.name}" & cập nhật cho ${selectedMatches.length} nhân sự!`
    : `Đã cập nhật môn "${shortSubjectLabel(targetSub.name, targetSub.stt)}" cho ${selectedMatches.length} nhân sự!`;
  markSynced(msg);
  if (typeof showToast === 'function') showToast(msg);
  return true;
}

async function confirmInboxDecision(idx) {
  const item = pendingInboxItems[idx];
  if (!item) return;
  const subMode = document.getElementById(`ibxSubMode_${idx}`)?.value || 'new';
  const newSubName = document.getElementById(`ibxNewName_${idx}`)?.value.trim() || item.proposedSubjectName;
  const decisionStr = document.getElementById(`ibxDec_${idx}`)?.value.trim() || '';
  const year = document.getElementById(`ibxYear_${idx}`)?.value.trim() || item.year;
  const retrain = document.getElementById(`ibxRetrain_${idx}`)?.value.trim() || item.retrain;
  const cycle = Number(document.getElementById(`ibxCycle_${idx}`)?.value || item.detectedCycle || 3);
  const defaultOther = document.getElementById(`ibxDefaultOther_${idx}`)?.value || 'Chưa đào tạo';

  const selectedMatches = [];
  document.querySelectorAll(`.ibx-chk-${idx}`).forEach(chk => {
    if (!chk.checked) return;
    const mi = Number(chk.dataset.mi);
    const codeEl = document.querySelector(`.ibx-code-${idx}[data-mi="${mi}"]`);
    if (item.matches[mi]) {
      selectedMatches.push({
        ...item.matches[mi],
        courseCode: codeEl ? codeEl.value.trim() : item.matches[mi].courseCode
      });
    }
  });

  const ok = await commitInboxDecisionObject(item, {
    subMode, newSubName, cycle, decisionStr, year, retrain, defaultOther, selectedMatches
  });
  if (ok) {
    pendingInboxItems.splice(idx, 1);
    updateInboxBadges();
    renderInboxModalBody(driveCfg.folders?.inbox || '');
    renderDashboardTab();
  }
}

async function dismissInboxDecision(idx) {
  const item = pendingInboxItems[idx];
  if (!item) return;
  if (!confirm(`Chuyển file "${item.name}" sang thư mục Da_Xu_Ly mà không cập nhật hồ sơ?`)) return;
  if (isDriveBridgeConfigured() && item.id) {
    try { await callDriveBridge('markInboxDone', { fileId: item.id }); } catch (_) {}
  }
  pendingInboxItems.splice(idx, 1);
  updateInboxBadges();
  renderInboxModalBody(driveCfg.folders?.inbox || '');
}

function openInboxModal() {
  document.getElementById('inboxModal')?.classList.add('open');
  renderInboxModalBody(driveCfg.folders?.inbox || '');
  if (isDriveBridgeConfigured()) checkDriveInbox(false);
}

function closeInboxModal() {
  document.getElementById('inboxModal')?.classList.remove('open');
}

document.getElementById('inpInboxDirectUpload')?.addEventListener('change', async function(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  if (!isDriveBridgeConfigured()) {
    alert('Hãy cấu hình Google Drive Bridge ở Tab 9 trước (hoặc quét trực tiếp tại Tab 6 OCR).');
    return;
  }
  const st = document.getElementById('inboxModalStatus');
  if (st) st.textContent = `⏳ Đang tải "${file.name}" vào 05_HopThu_QuyetDinh_DaoTao & chạy Google OCR...`;
  try {
    const b64 = await blobToBase64(file);
    await callDriveBridge('uploadToInbox', { fileName: file.name, mimeType: file.type || 'application/octet-stream', base64: b64 });
    await checkDriveInbox(true);
  } catch (err) {
    alert('Lỗi tải file lên Hộp thư Drive: ' + (err.message || err));
  }
});

/* ==========================================================================
   QUÉT NGAY THƯ MỤC DRIVE & BỘ LẬP LỊCH TỰ ĐỘNG QUÉT THEO GIỜ / CHU KỲ
   ========================================================================== */
function updateDriveScanScheduleUi() {
  const modeSel = document.getElementById('selDriveScanMode');
  const mode = modeSel ? modeSel.value : (driveCfg.scanMode || 'interval');
  const wrapInt = document.getElementById('wrapDriveScanInterval');
  const wrapTimes = document.getElementById('wrapDriveScanTimes');
  if (wrapInt) wrapInt.style.display = (mode === 'interval' || mode === 'both') ? '' : 'none';
  if (wrapTimes) wrapTimes.style.display = (mode === 'daily' || mode === 'both') ? 'flex' : 'none';

  const infoEl = document.getElementById('driveScanStatusInfo');
  if (!infoEl) return;

  const activeTimes = (Array.isArray(driveCfg.scanTimes) ? driveCfg.scanTimes : []).filter(t => /^\d{2}:\d{2}$/.test(t));
  let schedDesc = 'Chỉ quét thủ công';
  if (driveCfg.scanMode === 'interval') {
    schedDesc = `Tự quét mỗi ${driveCfg.scanEveryMinutes || 10} phút`;
  } else if (driveCfg.scanMode === 'daily') {
    schedDesc = activeTimes.length ? `Quét hằng ngày lúc ${activeTimes.join(', ')}` : 'Chưa chọn giờ quét';
  } else if (driveCfg.scanMode === 'both') {
    schedDesc = `Mỗi ${driveCfg.scanEveryMinutes || 10} phút${activeTimes.length ? ' & lúc ' + activeTimes.join(', ') : ''}`;
  }
  const lastTxt = driveCfg.lastScanAt ? `Lần quét gần nhất: ${driveCfg.lastScanAt}` : 'Chưa quét trong phiên này';
  const srvTxt = driveCfg.serverTriggerSynced ? ' · Trigger ngầm Drive: Đã bật' : '';
  infoEl.textContent = `${schedDesc} · ${lastTxt}${srvTxt}`;
}

async function scanDriveInboxNow(opts = {}) {
  const { openModalOnFound = true, forceRescan = false } = opts || {};
  saveDriveConfigLocal();
  if (!isDriveBridgeConfigured()) {
    if (typeof showToast === 'function') showToast('Hãy cấu hình Web App URL & Mã PIN ở Tab 9 trước khi quét Drive.', 'warn');
    if (typeof switchTab === 'function') switchTab('sync');
    return;
  }

  const btn = document.getElementById('btnScanDriveNow');
  const oldLabel = btn ? btn.textContent : '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = forceRescan ? '♻️ Đang OCR lại...' : '⏳ Đang quét Drive...';
  }
  try {
    const res = await checkDriveInbox(true, { forceRescan });
    if (res && res.ok && res.count > 0 && openModalOnFound) {
      document.getElementById('inboxModal')?.classList.add('open');
      renderInboxModalBody(driveCfg.folders?.inbox || '');
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = oldLabel || '🔍 Quét Drive ngay';
    }
  }
}

async function saveDriveScanSchedule() {
  saveDriveConfigLocal();
  startDriveAutoScanScheduler();

  const mode = driveCfg.scanMode || 'off';
  const everyMinutes = Number(driveCfg.scanEveryMinutes) || 10;
  const activeTimes = (driveCfg.scanTimes || []).filter(t => /^\d{2}:\d{2}$/.test(t));
  const hours = [...new Set(activeTimes.map(t => Number(t.split(':')[0])).filter(h => !isNaN(h) && h >= 0 && h <= 23))];

  if ((mode === 'daily' || mode === 'both') && !activeTimes.length) {
    if (typeof showToast === 'function') showToast('Hãy chọn ít nhất 1 khung giờ quét (VD: 07:30, 17:30).', 'warn');
    return;
  }

  const btn = document.getElementById('btnSaveDriveScanSchedule');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Đang lưu...'; }

  let serverSynced = false;
  let serverNote = '';
  if (isDriveBridgeConfigured()) {
    try {
      const r = await callDriveBridge('setScanTrigger', { mode, everyMinutes, hours });
      if (r && r.ok) {
        serverSynced = mode !== 'off' && (r.triggerCount || 0) > 0;
        serverNote = mode === 'off'
          ? 'Đã tắt lịch quét tự động trên cả App và Google Drive.'
          : `Đã đồng bộ cả Trigger chạy ngầm trên Google Drive (${r.triggerCount} lịch).`;
      }
    } catch (err) {
      const msg = String(err && err.message || '');
      if (msg.includes('Lệnh không hợp lệ')) {
        serverNote = 'Đã bật lịch quét tự động ngay trong App! (Muốn tự quét ngầm cả khi tắt App, hãy cập nhật CHKN_Drive_Bridge.gs bản v1.2.)';
      } else {
        serverNote = 'Đã lưu lịch quét trong App (chưa đồng bộ được Trigger server: ' + msg + ').';
      }
    }
  } else {
    serverNote = 'Đã lưu lịch quét trong App. Hãy kết nối Google Drive ở trên để kích hoạt quét tự động.';
  }

  driveCfg.serverTriggerSynced = serverSynced;
  persistDriveCfg();
  updateDriveScanScheduleUi();

  if (btn) { btn.disabled = false; btn.textContent = '💾 Lưu lịch quét'; }
  if (typeof showToast === 'function') showToast(`✅ ${serverNote}`);
}

function openDriveScanSettingsFromInbox() {
  closeInboxModal();
  if (typeof switchTab === 'function') switchTab('sync');
  setTimeout(() => {
    const box = document.getElementById('driveScanScheduleBox');
    if (box) box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, 80);
}

function runAutoScanTick(fromFocus = false) {
  if (!isDriveBridgeConfigured() || driveScanInFlight) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const now = Date.now();
  const mode = driveCfg.scanMode || 'off';

  if (fromFocus && driveCfg.scanOnFocus !== false) {
    if (now - (driveCfg.lastScanTs || 0) >= 2 * 60 * 1000) {
      checkDriveInbox(false);
    }
    return;
  }

  if (mode === 'off') return;

  // 1. Quét theo khung giờ cố định trong ngày (HH:MM)
  if (mode === 'daily' || mode === 'both') {
    const d = new Date();
    const hhmm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    const slotKey = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${hhmm}`;
    const times = (driveCfg.scanTimes || []).filter(t => /^\d{2}:\d{2}$/.test(t));
    if (times.includes(hhmm) && driveCfg.lastDailySlotKey !== slotKey) {
      driveCfg.lastDailySlotKey = slotKey;
      persistDriveCfg();
      checkDriveInbox(false);
      return;
    }
  }

  // 2. Quét định kỳ theo số phút
  if (mode === 'interval' || mode === 'both') {
    const intervalMs = Math.max(5, Number(driveCfg.scanEveryMinutes) || 10) * 60 * 1000;
    if (now - (driveCfg.lastScanTs || 0) >= intervalMs) {
      checkDriveInbox(false);
    }
  }
}

function startDriveAutoScanScheduler() {
  if (driveAutoScanTimer) {
    clearInterval(driveAutoScanTimer);
    driveAutoScanTimer = null;
  }
  updateDriveScanScheduleUi();
  // Kiểm tra lịch quét mỗi 30 giây (siêu nhẹ, không tốn pin/mạng nếu chưa đến giờ)
  driveAutoScanTimer = setInterval(() => runAutoScanTick(false), 30 * 1000);

  if (!driveAutoScanListenersWired) {
    driveAutoScanListenersWired = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') runAutoScanTick(true);
    });
    window.addEventListener('online', () => runAutoScanTick(true));
  }
}

/* ==========================================================================
   TỰ ĐỘNG ĐỒNG BỘ 2 CHIỀU LIÊN TỤC GOOGLE DRIVE (PC ↔ ĐIỆN THOẠI)
   - Tự đẩy ngầm sau 3.5 giây khi có thay đổi cục bộ (lịch, công, hồ sơ, ảnh)
   - Tự kéo dữ liệu mới nhất khi mở App, chuyển tab/quay lại App, có mạng lại
   - Bảo vệ xung đột 2 chiều: không ghi đè âm thầm khi cả 2 máy cùng sửa
   ========================================================================== */
function hasOpenEditModal() {
  if (typeof document === 'undefined') return false;
  const editModal = document.getElementById('editModal');
  if (editModal && (editModal.classList.contains('open') || (editModal.style && editModal.style.display === 'flex'))) {
    return true;
  }
  const modalWrap = document.getElementById('modalWrap');
  if (modalWrap && !modalWrap.hidden) return true;
  const staffEdit = document.getElementById('staffEditModal');
  if (staffEdit && staffEdit.classList.contains('open')) return true;
  const staffSwap = document.getElementById('staffSwapModal');
  if (staffSwap && staffSwap.classList.contains('open')) return true;
  return false;
}

async function flushDeferredRemoteCoreIfReady() {
  if (!driveDeferredRemoteCore) return false;
  if (hasOpenEditModal()) return false;
  if (driveSyncInFlight) return false;
  if (driveCfg.pendingLocalSync) {
    // Người dùng vừa lưu thay đổi trong modal -> chuyển sang đồng bộ chuẩn để kiểm tra xung đột
    driveDeferredRemoteCore = null;
    if (driveModalWatchTimer) { clearInterval(driveModalWatchTimer); driveModalWatchTimer = null; }
    return false;
  }
  const pending = driveDeferredRemoteCore;
  driveDeferredRemoteCore = null;
  if (driveModalWatchTimer) { clearInterval(driveModalWatchTimer); driveModalWatchTimer = null; }

  driveSyncInFlight = true;
  try {
    await applyCoreSyncPayload(pending.data);
    let mediaNote = '';
    if (pending.remoteMediaHash && pending.remoteMediaHash !== driveCfg.lastMediaHash) {
      try {
        const mRes = await callDriveBridge('pullMedia');
        if (mRes && mRes.data) {
          const plainMedia = await unwrapPayloadFromDrive(mRes.data);
          const cnt = await applyMediaSyncPayload(plainMedia);
          if (cnt) mediaNote = ` + ${cnt} ảnh thẻ 3×4`;
        }
      } catch (_) {}
    }
    try {
      const tplNote = await pullTemplateFromDriveIfNeeded(pending.remoteTemplateHash);
      if (tplNote) mediaNote += tplNote;
    } catch (_) {}
    stampDriveLastSyncAt();
    driveCfg.lastRemoteCoreUpdatedAt = pending.remoteUpdatedAt || driveCfg.lastRemoteCoreUpdatedAt;
    driveCfg.lastSyncedCoreHash = computeCanonicalCoreHash(pending.data);
    driveCfg.pendingLocalSync = false;
    driveCfg.pendingLocalEditedAt = '';
    persistDriveCfg();
    setDriveSyncVisualState('idle', `Đã tự cập nhật từ Drive lúc ${driveCfg.lastSyncAt}`);
    if (typeof markSynced === 'function') markSynced(`Đã tự cập nhật từ Drive (${driveCfg.lastSyncAt})`);
    if (typeof showToast === 'function') {
      showToast(`☁️ Đã tự cập nhật dữ liệu mới nhất từ Drive (${records.length} hồ sơ${mediaNote})`);
    }
    return true;
  } finally {
    driveSyncInFlight = false;
  }
}

function scheduleDeferredRemoteApplyCheck() {
  if (driveModalWatchTimer) return;
  driveModalWatchTimer = setInterval(() => {
    if (!driveDeferredRemoteCore) {
      clearInterval(driveModalWatchTimer);
      driveModalWatchTimer = null;
      return;
    }
    if (!hasOpenEditModal()) {
      flushDeferredRemoteCoreIfReady();
    }
  }, 1500);
}

function notifyLocalDataChanged(source = 'local') {
  if (!driveAppDataReady || isApplyingRemoteDriveSync()) return;
  driveLocalEditSeq++;
  if (!isDriveBridgeConfigured()) return;

  driveCfg.pendingLocalSync = true;
  driveCfg.pendingLocalEditedAt = new Date().toISOString();
  persistDriveCfg();

  if (drivePendingConflict) {
    setDriveSyncVisualState('conflict', 'Cần chọn bản dữ liệu chuẩn trước khi tiếp tục tự đồng bộ');
    return;
  }
  if (driveCfg.autoSync === false) {
    setDriveSyncVisualState('pending', 'Có thay đổi chưa đẩy (Tự đồng bộ đang tắt)');
    return;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setDriveSyncVisualState('offline', 'Đang mất mạng — thay đổi sẽ tự đẩy ngay khi có mạng');
    return;
  }

  setDriveSyncVisualState('pending', 'Vừa thay đổi — đang chờ 3.5 giây để tự đẩy lên Drive…');
  if (driveAutoPushTimer) clearTimeout(driveAutoPushTimer);
  driveAutoPushTimer = setTimeout(() => {
    driveAutoPushTimer = null;
    syncWithDriveAuto('local-change');
  }, DRIVE_AUTO_PUSH_DEBOUNCE_MS);
}

function enterDriveConflictState(info) {
  const remoteData = (info && info.remoteData) || null;
  const remoteRecCount = remoteData && Array.isArray(remoteData.records) ? remoteData.records.length : null;
  const remoteStaffCount = remoteData && remoteData.schedSuite && Array.isArray(remoteData.schedSuite.staff)
    ? remoteData.schedSuite.staff.length : null;
  const remoteDaysCount = remoteData && remoteData.schedSuite && remoteData.schedSuite.schedDays
    ? Object.keys(remoteData.schedSuite.schedDays).length : null;

  drivePendingConflict = {
    reason: (info && info.reason) || 'both-changed',
    remoteUpdatedAt: (info && info.remoteUpdatedAt) || (remoteData && remoteData.updatedAt) || '',
    remoteDeviceLabel: (info && info.remoteDeviceLabel) || (remoteData && remoteData.deviceLabel) || 'Thiết bị khác',
    remoteMediaHash: (info && info.remoteMediaHash) || '',
    remoteTemplateHash: (info && info.remoteTemplateHash) || '',
    remoteData,
    remoteWireData: (info && info.remoteWireData) || null,
    remoteRecCount,
    remoteStaffCount,
    remoteDaysCount,
    localEditedAt: driveCfg.pendingLocalEditedAt || new Date().toISOString(),
    localRecCount: Array.isArray(records) ? records.length : 0,
    localStaffCount: (state && Array.isArray(state.staff)) ? state.staff.length : 0,
    localDaysCount: (state && state.schedDays) ? Object.keys(state.schedDays).length : 0
  };
  if (driveAutoPushTimer) { clearTimeout(driveAutoPushTimer); driveAutoPushTimer = null; }
  setDriveSyncVisualState('conflict', 'Phát hiện thay đổi ở cả 2 thiết bị — cần chọn bản chuẩn');
  setDriveBanner(
    `⚠️ <b>Phát hiện xung đột dữ liệu giữa máy này và Google Drive</b> — Tự đẩy tạm dừng để bảo vệ dữ liệu. ` +
    `<button type="button" class="btn sm teal" onclick="openDriveConflictModal()">⚖️ Chọn bản dữ liệu chuẩn ngay</button>`,
    'warn'
  );
  openDriveConflictModal();
}

function renderDriveConflictModal() {
  const c = drivePendingConflict;
  const descEl = document.getElementById('driveConflictDesc');
  const remoteBox = document.getElementById('driveConflictRemoteInfo');
  const localBox = document.getElementById('driveConflictLocalInfo');
  if (!c) return;

  if (descEl) {
    descEl.innerHTML = c.reason === 'first-sync'
      ? 'Lần đầu kết nối <b>Tự đồng bộ 2 chiều</b>: dữ liệu đang có trên <b>máy này</b> và dữ liệu trên <b>Google Drive</b> đang khác nhau. Hãy chọn bản chuẩn để thống nhất cả PC và điện thoại:'
      : '<b>Cả thiết bị này và Google Drive đều có thay đổi mới</b> (thường do một máy vừa sửa lúc mất mạng). Hệ thống đã tạm dừng tự đẩy để tránh mất công nhập liệu — hãy chọn bản muốn giữ:';
  }
  if (remoteBox) {
    const counts = c.remoteRecCount != null
      ? `${c.remoteRecCount} hồ sơ ĐT · ${c.remoteStaffCount ?? 0} nhân sự trực · ${c.remoteDaysCount ?? 0} ngày lịch`
      : 'Dữ liệu mới nhất trên Google Drive';
    remoteBox.innerHTML =
      `<div><b>Nguồn:</b> ${esc(c.remoteDeviceLabel || 'Thiết bị khác')}</div>` +
      `<div><b>Cập nhật lúc:</b> ${esc(fmtSyncDateTime(c.remoteUpdatedAt))}</div>` +
      `<div class="small muted" style="margin-top:4px">${esc(counts)}</div>`;
  }
  if (localBox) {
    const counts = `${c.localRecCount} hồ sơ ĐT · ${c.localStaffCount} nhân sự trực · ${c.localDaysCount} ngày lịch`;
    localBox.innerHTML =
      `<div><b>Thiết bị:</b> ${esc(driveCfg.deviceLabel || 'Máy này')}</div>` +
      `<div><b>Sửa gần nhất:</b> ${esc(fmtSyncDateTime(c.localEditedAt))}</div>` +
      `<div class="small muted" style="margin-top:4px">${esc(counts)}</div>`;
  }
}

function openDriveConflictModal() {
  if (!drivePendingConflict) return;
  renderDriveConflictModal();
  const bd = document.getElementById('driveConflictModal');
  if (bd) bd.classList.add('open');
}

function closeDriveConflictModal() {
  const bd = document.getElementById('driveConflictModal');
  if (bd) bd.classList.remove('open');
}

async function resolveDriveConflict(choice) {
  if (!drivePendingConflict) {
    closeDriveConflictModal();
    return false;
  }
  if (driveSyncInFlight) {
    if (typeof showToast === 'function') showToast('⏳ Đang xử lý đồng bộ, vui lòng bấm lại sau giây lát.', 'warn');
    return false;
  }
  const c = drivePendingConflict;
  const btnPull = document.getElementById('btnConflictPull');
  const btnPush = document.getElementById('btnConflictPush');
  if (btnPull) btnPull.disabled = true;
  if (btnPush) btnPush.disabled = true;
  driveSyncInFlight = true;

  try {
    if (choice === 'pull') {
      closeDriveConflictModal();
      if (c.remoteData) {
        setDriveSyncVisualState('syncing', 'Đang áp dụng bản mới nhất từ Google Drive...');
        await applyCoreSyncPayload(c.remoteData);
        let mediaNote = '';
        let targetMediaHash = c.remoteMediaHash || '';
        let targetTemplateHash = c.remoteTemplateHash || '';
        if (!targetMediaHash || !targetTemplateHash) {
          try {
            const meta = await callDriveBridge('getMeta');
            if (!targetMediaHash) targetMediaHash = meta.mediaHash || '';
            if (!targetTemplateHash) targetTemplateHash = meta.templateHash || '';
          } catch (_) {}
        }
        if (targetMediaHash && targetMediaHash !== driveCfg.lastMediaHash) {
          try {
            const mRes = await callDriveBridge('pullMedia');
            if (mRes && mRes.data) {
              const plainMedia = await unwrapPayloadFromDrive(mRes.data);
              const cnt = await applyMediaSyncPayload(plainMedia);
              if (cnt) mediaNote = ` + ${cnt} ảnh thẻ 3×4`;
            }
          } catch (_) {}
        }
        try {
          const tplNote = await pullTemplateFromDriveIfNeeded(targetTemplateHash);
          if (tplNote) mediaNote += tplNote;
        } catch (_) {}
        stampDriveLastSyncAt();
        driveCfg.lastRemoteCoreUpdatedAt = c.remoteUpdatedAt || c.remoteData.updatedAt || driveCfg.lastRemoteCoreUpdatedAt;
        driveCfg.lastSyncedCoreHash = computeCanonicalCoreHash(c.remoteData);
        driveCfg.pendingLocalSync = false;
        driveCfg.pendingLocalEditedAt = '';
        drivePendingConflict = null;
        driveDeferredRemoteCore = null;
        persistDriveCfg();
        setDriveSyncVisualState('idle', `Đã đồng bộ từ Drive lúc ${driveCfg.lastSyncAt}`);
        setDriveBanner(`✅ <b>Đã chọn bản từ Google Drive</b> (${records.length} hồ sơ, ${state.staff.length} nhân sự trực${mediaNote}). Tự đồng bộ 2 chiều đã hoạt động trở lại.`, 'ok');
        if (typeof markSynced === 'function') markSynced(`Đã kéo bản chuẩn từ Drive (${driveCfg.lastSyncAt})`);
        if (typeof showToast === 'function') showToast(`✅ Đã tải bản mới từ Drive (${records.length} hồ sơ${mediaNote})!`);
        return true;
      }
      return await pullAllFromDrive({ __mutexHeld: true });
    }

    if (choice === 'push') {
      closeDriveConflictModal();
      // Lưu thêm 1 bản sao lưu dự phòng trên Drive (giữ nguyên envelope mã hóa gốc hoặc bọc E2EE) trước khi ghi đè
      if (c.remoteWireData || c.remoteData) {
        try {
          const backupWire = (c.remoteWireData && c.remoteWireData.__chknEnc)
            ? c.remoteWireData
            : await wrapCorePayloadForDrive(c.remoteData || c.remoteWireData);
          await callDriveBridge('createBackup', { payload: backupWire });
        } catch (_) {}
      }
      return await pushAllToDrive(true, { __mutexHeld: true });
    }
    return false;
  } finally {
    driveSyncInFlight = false;
    if (btnPull) btnPull.disabled = false;
    if (btnPush) btnPush.disabled = false;
  }
}

async function syncWithDriveAuto(trigger = 'auto', opts = {}) {
  const showFeedback = !!(opts && opts.showFeedback);
  const keepalive = !!(opts && opts.keepalive);
  const forceManual = trigger === 'manual';

  if (!isDriveBridgeConfigured()) {
    setDriveSyncVisualState('unconfigured');
    return { ok: false, status: 'unconfigured' };
  }
  if (typeof isAppSecurityLocked === 'function' && isAppSecurityLocked()) {
    return { ok: false, status: 'locked' };
  }
  if (!forceManual && driveCfg.autoSync === false) {
    return { ok: false, status: 'disabled' };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setDriveSyncVisualState(driveCfg.pendingLocalSync ? 'offline' : 'idle', 'Đang ngoại tuyến');
    if (showFeedback && typeof showToast === 'function') {
      showToast('Đang ngoại tuyến — thay đổi sẽ tự đồng bộ ngay khi có mạng lại.', 'warn');
    }
    return { ok: false, status: 'offline' };
  }
  if (driveAntiWipeAlert) {
    setDriveSyncVisualState('anti-wipe', 'Lá chắn chống xóa trắng đang tạm dừng tự đồng bộ');
    if (forceManual) {
      switchTab('sync');
      const b = document.getElementById('driveAntiWipeBanner');
      if (b) b.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    return { ok: false, status: 'anti-wipe' };
  }
  if (drivePendingConflict) {
    setDriveSyncVisualState('conflict', 'Cần chọn bản dữ liệu chuẩn');
    if (forceManual) openDriveConflictModal();
    return { ok: false, status: 'conflict' };
  }
  if (driveSyncInFlight) {
    driveResyncRequested = true;
    return { ok: false, status: 'busy' };
  }

  if (typeof flushSaveStateNow === 'function') flushSaveStateNow();
  if (driveAutoPushTimer && (trigger === 'local-change' || trigger === 'manual' || trigger === 'online' || trigger === 'leave')) {
    clearTimeout(driveAutoPushTimer);
    driveAutoPushTimer = null;
  }

  driveSyncInFlight = true;
  setDriveSyncVisualState('syncing', trigger === 'local-change' ? 'Đang tự đẩy thay đổi lên Google Drive...' : 'Đang kiểm tra dữ liệu mới trên Google Drive...');

  try {
    const meta = await callDriveBridge('getMeta');
    driveLastMetaCheckTs = Date.now();
    const remoteUpdatedAt = meta.coreUpdatedAt || '';
    const remoteMediaHash = meta.mediaHash || '';
    const remoteTemplateHash = meta.templateHash || '';
    const remoteDeviceLabel = meta.deviceLabel || '';

    // 0. Lá chắn chống xóa trắng: Trước đó đã từng đồng bộ với Drive, nay file Core trên Drive bỗng biến mất!
    if (!remoteUpdatedAt && driveCfg.lastRemoteCoreUpdatedAt && !isLocalDataEmpty()) {
      triggerAntiWipeAlert({
        kind: 'drive-missing',
        localRecs: Array.isArray(records) ? records.length : 0,
        localStaff: (state && Array.isArray(state.staff)) ? state.staff.length : 0
      });
      return { ok: false, status: 'anti-wipe' };
    }

    // 1. Máy đang TRỐNG hoàn toàn -> luôn tự kéo đủ Core + Media + Biểu mẫu đơn vị từ Drive về
    if (isLocalDataEmpty()) {
      if (remoteUpdatedAt) {
        const pulled = await pullCoreWithPrevFallback();
        if (pulled.data) {
          await applyCoreSyncPayload(pulled.data);
          let extraNote = '';
          if (remoteMediaHash && remoteMediaHash !== driveCfg.lastMediaHash) {
            const mRes = await callDriveBridge('pullMedia');
            if (mRes && mRes.data) {
              const plainMedia = await unwrapPayloadFromDrive(mRes.data);
              const cnt = await applyMediaSyncPayload(plainMedia);
              if (cnt) extraNote += ` + ${cnt} ảnh thẻ 3×4`;
            }
          }
          const tplNote = await pullTemplateFromDriveIfNeeded(remoteTemplateHash);
          if (tplNote) extraNote += tplNote;

          stampDriveLastSyncAt();
          driveCfg.lastRemoteCoreUpdatedAt = pulled.data.updatedAt || remoteUpdatedAt;
          driveCfg.lastSyncedCoreHash = computeCanonicalCoreHash(pulled.data);
          driveCfg.pendingLocalSync = false;
          driveCfg.pendingLocalEditedAt = '';
          persistDriveCfg();
          setDriveSyncVisualState('idle', `Đã tự tải từ Drive lúc ${driveCfg.lastSyncAt}`);
          setDriveBanner(`✅ <b>Đã tự động tải dữ liệu mới nhất từ Drive</b> (${records.length} hồ sơ, ${state.staff.length} nhân sự trực${extraNote}).`, 'ok');
          if (typeof markSynced === 'function') markSynced(`Đã tự tải từ Drive (${driveCfg.lastSyncAt})`);
          if (typeof showToast === 'function') showToast(`☁️ Đã tự tải dữ liệu từ Drive (${records.length} hồ sơ${extraNote})`);
          return { ok: true, action: 'pulled' };
        }
      }
      setDriveSyncVisualState('idle', 'Chưa có dữ liệu trên Drive');
      return { ok: true, action: 'noop' };
    }

    // 2. Lần đồng bộ đầu tiên (chưa có mốc lastRemoteCoreUpdatedAt)
    if (!driveCfg.lastRemoteCoreUpdatedAt && remoteUpdatedAt) {
      const pulled = await pullCoreWithPrevFallback();
      if (pulled.data) {
        const localCore = buildCoreSyncPayload();
        const remoteHash = computeCanonicalCoreHash(pulled.data);
        if (remoteHash === localCore.coreHash) {
          driveCfg.lastRemoteCoreUpdatedAt = pulled.data.updatedAt || remoteUpdatedAt;
          driveCfg.lastSyncedCoreHash = localCore.coreHash;
          driveCfg.pendingLocalSync = false;
          driveCfg.pendingLocalEditedAt = '';
          stampDriveLastSyncAt();
          if (remoteMediaHash && remoteMediaHash !== driveCfg.lastMediaHash) {
            try {
              const mRes = await callDriveBridge('pullMedia');
              if (mRes && mRes.data) await applyMediaSyncPayload(await unwrapPayloadFromDrive(mRes.data));
            } catch (_) {}
          }
          await pullTemplateFromDriveIfNeeded(remoteTemplateHash);
          persistDriveCfg();
          setDriveSyncVisualState('idle', `Đã khớp với Drive lúc ${driveCfg.lastSyncAt}`);
          if (showFeedback && typeof showToast === 'function') showToast('✅ Dữ liệu đã khớp với Google Drive!');
          return { ok: true, action: 'aligned' };
        }
        // Chế độ 1 người dùng: nếu máy chưa sửa gì thì tự tải bản mới nhất từ Drive (vẫn qua lá chắn Anti-Wipe),
        // nếu máy vừa sửa thì bỏ qua bước kéo để tự đẩy bản mới nhất lên Drive ở bước 4.
        if (!driveCfg.pendingLocalSync) {
          const wipeRisk = detectDangerousRemoteWipe(pulled.data);
          if (wipeRisk) {
            triggerAntiWipeAlert({
              ...wipeRisk,
              remoteData: pulled.data,
              remoteWireData: pulled.rawEnvelope || null,
              remoteUpdatedAt: pulled.data.updatedAt || remoteUpdatedAt,
              remoteMediaHash,
              remoteTemplateHash
            });
            return { ok: false, status: 'anti-wipe' };
          }
          await applyCoreSyncPayload(pulled.data);
          if (remoteMediaHash && remoteMediaHash !== driveCfg.lastMediaHash) {
            try {
              const mRes = await callDriveBridge('pullMedia');
              if (mRes && mRes.data) await applyMediaSyncPayload(await unwrapPayloadFromDrive(mRes.data));
            } catch (_) {}
          }
          await pullTemplateFromDriveIfNeeded(remoteTemplateHash);
          stampDriveLastSyncAt();
          driveCfg.lastRemoteCoreUpdatedAt = pulled.data.updatedAt || remoteUpdatedAt;
          driveCfg.lastSyncedCoreHash = remoteHash;
          driveCfg.pendingLocalSync = false;
          driveCfg.pendingLocalEditedAt = '';
          persistDriveCfg();
          setDriveSyncVisualState('idle', `Đã tự cập nhật từ Drive lúc ${driveCfg.lastSyncAt}`);
          setDriveBanner(`✅ <b>Đã tự động cập nhật dữ liệu mới nhất từ Drive</b> lúc ${driveCfg.lastSyncAt} (${records.length} hồ sơ, ${state.staff.length} nhân sự trực).`, 'ok');
          if (showFeedback && typeof showToast === 'function') showToast(`☁️ Đã cập nhật dữ liệu mới từ Drive (${records.length} hồ sơ)`);
          return { ok: true, action: 'pulled' };
        }
      }
    }

    // 3. Google Drive có phiên bản mới khác với mốc máy này lần cuối đồng bộ (chỉ kéo khi máy này không có thay đổi mới chờ đẩy)
    const remoteChanged = !!(remoteUpdatedAt && remoteUpdatedAt !== driveCfg.lastRemoteCoreUpdatedAt);
    if (remoteChanged && !driveCfg.pendingLocalSync) {
      const pulled = await pullCoreWithPrevFallback();
      if (pulled.data) {
        const localCore = buildCoreSyncPayload();
        const remoteHash = computeCanonicalCoreHash(pulled.data);

        // Nếu thực chất nội dung y hệt -> chỉ cập nhật lại mốc phiên bản mà không cần ghi đè
        if (remoteHash === localCore.coreHash) {
          driveCfg.lastRemoteCoreUpdatedAt = pulled.data.updatedAt || remoteUpdatedAt;
          driveCfg.lastSyncedCoreHash = localCore.coreHash;
          driveCfg.pendingLocalSync = false;
          driveCfg.pendingLocalEditedAt = '';
          stampDriveLastSyncAt();
          await pullTemplateFromDriveIfNeeded(remoteTemplateHash);
          persistDriveCfg();
          setDriveSyncVisualState('idle', `Đã đồng bộ lúc ${driveCfg.lastSyncAt}`);
          if (showFeedback && typeof showToast === 'function') showToast('✅ Dữ liệu đã đồng bộ mới nhất với Google Drive!');
          return { ok: true, action: 'aligned' };
        }

        // Lá chắn chống xóa trắng: chặn tự kéo nếu bản trên Drive bị rỗng hoặc tụt giảm bất thường >= 50%
        const wipeRisk = detectDangerousRemoteWipe(pulled.data);
        if (wipeRisk) {
          triggerAntiWipeAlert({
            ...wipeRisk,
            remoteData: pulled.data,
            remoteWireData: pulled.rawEnvelope || null,
            remoteUpdatedAt: pulled.data.updatedAt || remoteUpdatedAt,
            remoteMediaHash,
            remoteTemplateHash
          });
          return { ok: false, status: 'anti-wipe' };
        }

        // Máy này không có thay đổi chưa đẩy -> tự kéo về ngay (hoãn nhẹ nếu đang gõ trong modal)
        if (hasOpenEditModal() && trigger !== 'startup' && trigger !== 'manual') {
          driveDeferredRemoteCore = {
            data: pulled.data,
            remoteUpdatedAt: pulled.data.updatedAt || remoteUpdatedAt,
            remoteMediaHash,
            remoteTemplateHash
          };
          scheduleDeferredRemoteApplyCheck();
          setDriveSyncVisualState('idle', 'Có bản mới từ Drive (sẽ tự cập nhật ngay khi đóng khung chỉnh sửa)');
          return { ok: true, action: 'deferred-pull' };
        }

        await applyCoreSyncPayload(pulled.data);
        let extraNote = '';
        if (remoteMediaHash && remoteMediaHash !== driveCfg.lastMediaHash) {
          try {
            const mRes = await callDriveBridge('pullMedia');
            if (mRes && mRes.data) {
              const cnt = await applyMediaSyncPayload(await unwrapPayloadFromDrive(mRes.data));
              if (cnt) extraNote += ` + ${cnt} ảnh thẻ 3×4`;
            }
          } catch (_) {}
        }
        const tplNote = await pullTemplateFromDriveIfNeeded(remoteTemplateHash);
        if (tplNote) extraNote += tplNote;

        stampDriveLastSyncAt();
        driveCfg.lastRemoteCoreUpdatedAt = pulled.data.updatedAt || remoteUpdatedAt;
        driveCfg.lastSyncedCoreHash = remoteHash;
        driveCfg.pendingLocalSync = false;
        driveCfg.pendingLocalEditedAt = '';
        persistDriveCfg();
        setDriveSyncVisualState('idle', `Đã tự cập nhật từ Drive lúc ${driveCfg.lastSyncAt}`);
        setDriveBanner(`✅ <b>Đã tự động cập nhật dữ liệu mới nhất từ Drive</b> lúc ${driveCfg.lastSyncAt} (${records.length} hồ sơ, ${state.staff.length} nhân sự trực${extraNote}).`, 'ok');
        if (typeof markSynced === 'function') markSynced(`Đã tự cập nhật từ Drive (${driveCfg.lastSyncAt})`);
        if (typeof showToast === 'function') {
          showToast(`☁️ Đã tự cập nhật dữ liệu mới từ Drive (${records.length} hồ sơ${extraNote})`);
        }
        return { ok: true, action: 'pulled' };
      }
    }

    // 4. Nếu máy có thay đổi cục bộ (hoặc Drive chưa có file), đẩy lên Drive:
    //    - Mặc định chế độ 1 người dùng (force: true): nếu bản remote cũng đã thay đổi (2 máy cùng sửa offline),
    //      tự động sao lưu bản remote hiện tại (đã bọc E2EE) + bật alsoBackup để đảm bảo 0% mất dữ liệu!
    //    - Nếu bật driveCfg.strictConflict === true: gửi expectedUpdatedAt + force: false để mở modal chọn xung đột thủ công.
    if (driveCfg.pendingLocalSync || !remoteUpdatedAt) {
      const pushSeq = driveLocalEditSeq;
      const core = buildCoreSyncPayload();
      const media = buildMediaSyncPayload();
      const mediaNeedsPush = media.avatarCount > 0 && media.mediaHash !== driveCfg.lastMediaHash;
      const tplPayload = (typeof buildTemplateSyncPayload === 'function' && state.template && state.template.buf)
        ? await buildTemplateSyncPayload() : null;
      const tplNeedsPush = !!(tplPayload && tplPayload.templateHash && tplPayload.templateHash !== driveCfg.lastTemplateHash);
      const coreUnchanged = !!(remoteUpdatedAt && driveCfg.lastSyncedCoreHash && core.coreHash === driveCfg.lastSyncedCoreHash);

      if (coreUnchanged && !mediaNeedsPush && !tplNeedsPush) {
        if (driveLocalEditSeq === pushSeq) {
          driveCfg.pendingLocalSync = false;
          driveCfg.pendingLocalEditedAt = '';
        }
        stampDriveLastSyncAt();
        persistDriveCfg();
        setDriveSyncVisualState('idle', `Đã đồng bộ lúc ${driveCfg.lastSyncAt}`);
        if (showFeedback && typeof showToast === 'function') showToast('✅ Dữ liệu đã đồng bộ mới nhất với Google Drive!');
        return { ok: true, action: 'up-to-date' };
      }

      const todayKey = new Date().toISOString().slice(0, 10);
      const shouldDailyBackup = driveCfg.lastAutoBackupDate !== todayKey;
      const useStrictConflict = driveCfg.strictConflict === true && !!remoteUpdatedAt;
      const needOverwriteBackup = !useStrictConflict && remoteChanged && !!driveCfg.pendingLocalSync;
      let pushRes = null;
      if (!coreUnchanged || !remoteUpdatedAt) {
        if (needOverwriteBackup) {
          try {
            const curRemoteRes = await callDriveBridge('pullCore');
            if (curRemoteRes && curRemoteRes.data) {
              const backupWire = curRemoteRes.data.__chknEnc
                ? curRemoteRes.data
                : await wrapCorePayloadForDrive(curRemoteRes.data);
              await callDriveBridge('createBackup', { payload: backupWire });
            }
          } catch (_) {}
        }
        pushRes = await pushCorePayloadWrapped(
          core,
          {
            alsoBackup: shouldDailyBackup || needOverwriteBackup,
            force: !useStrictConflict,
            expectedUpdatedAt: useStrictConflict ? (driveCfg.lastRemoteCoreUpdatedAt || '') : ''
          },
          { keepalive }
        );
        if (shouldDailyBackup) {
          driveCfg.lastAutoBackupDate = todayKey;
          persistDriveCfg();
        }
      }

      let extraMsg = '';
      if (mediaNeedsPush) {
        const mediaWire = await wrapPayloadForDrive(media, { mediaHash: media.mediaHash });
        await callDriveBridge('pushMedia', { payload: mediaWire });
        driveCfg.lastMediaHash = media.mediaHash;
        extraMsg += ` + ${media.avatarCount} ảnh 3×4`;
      }
      if (tplNeedsPush) {
        extraMsg += await pushTemplateToDriveIfChanged();
      }

      stampDriveLastSyncAt();
      if (driveLocalEditSeq === pushSeq) {
        driveCfg.pendingLocalSync = false;
        driveCfg.pendingLocalEditedAt = '';
      } else {
        driveResyncRequested = true;
      }
      persistDriveCfg();

      setDriveSyncVisualState(
        driveCfg.pendingLocalSync ? 'pending' : 'idle',
        `Đã tự đồng bộ lên Drive lúc ${driveCfg.lastSyncAt}${extraMsg}`
      );
      setDriveBanner(
        `✅ <b>Đã tự đồng bộ lên Google Drive</b> lúc ${driveCfg.lastSyncAt}${extraMsg}` +
        (pushRes && pushRes.backupName ? ` · Sao lưu ngày <code>${esc(pushRes.backupName)}</code>` : '') + '.',
        'ok'
      );
      if (typeof markSynced === 'function') markSynced(`Đã tự đồng bộ Drive (${driveCfg.lastSyncAt})`);
      if (showFeedback && typeof showToast === 'function') {
        showToast(`☁️ Đã đồng bộ lên Google Drive${extraMsg}!`);
      }
      return { ok: true, action: 'pushed' };
    }

    // 5. Core đã khớp, kiểm tra riêng Media (ảnh thẻ 3×4) & Biểu mẫu đơn vị (.xlsx)
    let sideNote = '';
    if (remoteMediaHash && remoteMediaHash !== driveCfg.lastMediaHash) {
      const mRes = await callDriveBridge('pullMedia');
      if (mRes && mRes.data) {
        const cnt = await applyMediaSyncPayload(await unwrapPayloadFromDrive(mRes.data));
        if (cnt > 0) sideNote += `${cnt} ảnh thẻ 3×4`;
      }
    }
    const tplSide = await pullTemplateFromDriveIfNeeded(remoteTemplateHash);
    if (tplSide) sideNote += (sideNote ? tplSide : tplSide.replace(/^\s*\+\s*/, ''));
    if (sideNote) {
      stampDriveLastSyncAt();
      persistDriveCfg();
      setDriveSyncVisualState('idle', `Đã cập nhật ${sideNote} từ Drive lúc ${driveCfg.lastSyncAt}`);
      if (typeof showToast === 'function') showToast(`☁️ Đã tự cập nhật ${sideNote} từ Drive`);
      return { ok: true, action: 'pulled-assets' };
    }

    // 6. Hoàn toàn mới nhất
    if (!driveCfg.lastSyncAt) { stampDriveLastSyncAt(); persistDriveCfg(); }
    setDriveSyncVisualState('idle', `Đã đồng bộ mới nhất (${driveCfg.lastSyncAt})`);
    if (showFeedback && typeof showToast === 'function') {
      showToast('✅ Dữ liệu đã đồng bộ mới nhất với Google Drive!');
    }
    return { ok: true, action: 'up-to-date' };
  } catch (err) {
    if (err && err.code === 'NEED_PASSPHRASE') {
      setDriveSyncVisualState('pending', 'Cần nhập Mật khẩu bảo mật để giải mã dữ liệu Drive');
      return { ok: false, status: 'need-passphrase' };
    }
    if (err && err.code === 'DEVICE_REVOKED') {
      return { ok: false, status: 'revoked', error: err };
    }
    if (err && err.code === 'CONFLICT') {
      // Bridge v1.3/v2.0 phát hiện 2 máy đẩy đúng cùng thời điểm -> tải bản mới nhất để người dùng chọn
      let remoteData = null;
      let remoteWireData = null;
      try {
        const pulled = await pullCoreWithPrevFallback();
        remoteData = pulled && pulled.data ? pulled.data : null;
        remoteWireData = pulled && pulled.rawEnvelope ? pulled.rawEnvelope : null;
      } catch (_) {}
      enterDriveConflictState({
        reason: 'both-changed',
        remoteUpdatedAt: (err.data && err.data.remoteUpdatedAt) || (remoteData && remoteData.updatedAt) || '',
        remoteDeviceLabel: (err.data && err.data.remoteDeviceLabel) || (remoteData && remoteData.deviceLabel) || 'Thiết bị khác',
        remoteData,
        remoteWireData
      });
      return { ok: false, status: 'conflict' };
    }

    const msg = (err && err.message) ? err.message : String(err);
    const isOfflineErr = (typeof navigator !== 'undefined' && navigator.onLine === false) || /failed to fetch|networkerror|load failed/i.test(msg);
    setDriveSyncVisualState(
      isOfflineErr ? 'offline' : 'error',
      isOfflineErr ? 'Mất kết nối tạm thời — sẽ tự thử lại khi có mạng' : msg
    );
    if (showFeedback && typeof showToast === 'function') {
      showToast(`⚠️ Chưa đồng bộ được Drive: ${msg}`, 'warn');
    }
    return { ok: false, status: 'error', error: err };
  } finally {
    driveSyncInFlight = false;
    if (driveResyncRequested && !drivePendingConflict) {
      driveResyncRequested = false;
      if (driveAutoPushTimer) clearTimeout(driveAutoPushTimer);
      driveAutoPushTimer = setTimeout(() => {
        driveAutoPushTimer = null;
        syncWithDriveAuto('follow-up');
      }, 1200);
    }
  }
}

function flushPendingDriveSyncOnLeave() {
  if (typeof flushSaveStateNow === 'function') flushSaveStateNow();
  if (!isDriveBridgeConfigured() || driveCfg.autoSync === false) return;
  if (!driveCfg.pendingLocalSync || drivePendingConflict || driveSyncInFlight) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  syncWithDriveAuto('leave', { keepalive: true });
}

function startDriveContinuousSync() {
  if (driveContinuousPollTimer) {
    clearInterval(driveContinuousPollTimer);
    driveContinuousPollTimer = null;
  }
  updateDriveBadgesUi();

  // Định kỳ kiểm tra nhẹ mỗi 45 giây khi tab đang mở (chỉ gọi getMeta siêu nhẹ)
  driveContinuousPollTimer = setInterval(() => {
    if (!isDriveBridgeConfigured() || driveCfg.autoSync === false) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (driveDeferredRemoteCore && !hasOpenEditModal()) {
      flushDeferredRemoteCoreIfReady();
      return;
    }
    syncWithDriveAuto('poll');
  }, DRIVE_AUTO_PULL_INTERVAL_MS);

  if (!driveContinuousListenersWired && typeof document !== 'undefined' && typeof window !== 'undefined') {
    driveContinuousListenersWired = true;

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        if (driveDeferredRemoteCore && !hasOpenEditModal()) {
          flushDeferredRemoteCoreIfReady();
          return;
        }
        if (isDriveBridgeConfigured() && driveCfg.autoSync !== false) {
          const gap = Date.now() - driveLastMetaCheckTs;
          if (driveCfg.pendingLocalSync || gap >= DRIVE_FOCUS_SYNC_MIN_GAP_MS) {
            syncWithDriveAuto('resume');
          }
        }
      } else {
        flushPendingDriveSyncOnLeave();
      }
    });

    window.addEventListener('focus', () => {
      if (!isDriveBridgeConfigured() || driveCfg.autoSync === false) return;
      const gap = Date.now() - driveLastMetaCheckTs;
      if (driveCfg.pendingLocalSync || gap >= DRIVE_FOCUS_SYNC_MIN_GAP_MS) {
        syncWithDriveAuto('focus');
      }
    });

    window.addEventListener('pagehide', () => {
      flushPendingDriveSyncOnLeave();
    });

    window.addEventListener('online', () => {
      if (!isDriveBridgeConfigured() || driveCfg.autoSync === false) return;
      syncWithDriveAuto('online');
    });

    window.addEventListener('offline', () => {
      if (!isDriveBridgeConfigured()) return;
      setDriveSyncVisualState(driveCfg.pendingLocalSync ? 'offline' : 'idle', 'Đang ngoại tuyến');
    });
  }
  if (isDriveBridgeConfigured() && !emailBackupLoadedOnce) {
    emailBackupLoadedOnce = true;
    setTimeout(() => { refreshEmailBackupConfigUi(); }, 1800);
  }
}

/* ==========================================================================
   LÁ CHẮN CHỐNG XÓA TRẮNG KHI GOOGLE DRIVE GẶP SỰ CỐ (ANTI-WIPE GUARD)
   ========================================================================== */
function detectDangerousRemoteWipe(remoteData) {
  if (!remoteData || typeof remoteData !== 'object') return null;
  const localRecs = Array.isArray(records) ? records.length : 0;
  const localStaff = (state && Array.isArray(state.staff)) ? state.staff.length : 0;
  const localDomainItems = countRegisteredDomainItems(null);
  if (localRecs === 0 && localStaff === 0 && localDomainItems === 0) return null;

  const remoteRecs = Array.isArray(remoteData.records) ? remoteData.records.length : 0;
  const remoteStaff = (remoteData.schedSuite && Array.isArray(remoteData.schedSuite.staff))
    ? remoteData.schedSuite.staff.length : 0;
  const remoteDomainItems = countRegisteredDomainItems(remoteData);

  if (remoteRecs === 0 && remoteStaff === 0 && remoteDomainItems === 0) {
    return { kind: 'remote-empty', localRecs, localStaff, localDomainItems, remoteRecs, remoteStaff, remoteDomainItems };
  }
  const recDrop = localRecs >= 5 && remoteRecs <= Math.floor(localRecs * 0.5);
  const staffDrop = localStaff >= 5 && remoteStaff <= Math.floor(localStaff * 0.5);
  const domDrop = localDomainItems >= 5 && remoteDomainItems <= Math.floor(localDomainItems * 0.5);
  if (recDrop || staffDrop || domDrop) {
    return { kind: 'remote-drop', localRecs, localStaff, localDomainItems, remoteRecs, remoteStaff, remoteDomainItems };
  }
  return null;
}

function triggerAntiWipeAlert(info) {
  driveAntiWipeAlert = info || { kind: 'drive-missing' };
  if (driveAutoPushTimer) { clearTimeout(driveAutoPushTimer); driveAutoPushTimer = null; }
  setDriveSyncVisualState('anti-wipe', 'Lá chắn chống xóa trắng đã tạm dừng tự đồng bộ để bảo vệ dữ liệu');

  const txtEl = document.getElementById('driveAntiWipeText');
  const btnAllowPull = document.getElementById('btnAntiWipeAllowPull');
  const lRec = driveAntiWipeAlert.localRecs ?? (Array.isArray(records) ? records.length : 0);
  const lStaff = driveAntiWipeAlert.localStaff ?? ((state && Array.isArray(state.staff)) ? state.staff.length : 0);
  const rRec = driveAntiWipeAlert.remoteRecs ?? 0;
  const rStaff = driveAntiWipeAlert.remoteStaff ?? 0;

  let msgHtml = '';
  if (driveAntiWipeAlert.kind === 'drive-missing') {
    msgHtml =
      `🚨 <b>Lá chắn chống xóa trắng: Phát hiện tệp dữ liệu trên Google Drive đã bị xóa hoặc biến mất!</b><br>` +
      `Dữ liệu trên máy này vẫn còn <b>nguyên vẹn (${lRec} hồ sơ đào tạo · ${lStaff} nhân sự trực)</b>. ` +
      `Hệ thống đã tạm dừng tự đồng bộ để bảo vệ máy bạn — bấm nút bên dưới để phục hồi lại Google Drive ngay (hoặc tải bản <code>.chknbackup</code> về máy).`;
    if (btnAllowPull) btnAllowPull.hidden = true;
  } else if (driveAntiWipeAlert.kind === 'remote-empty') {
    msgHtml =
      `🚨 <b>Lá chắn chống xóa trắng: Bản dữ liệu trên Google Drive đang bị TRỐNG (0 hồ sơ · 0 nhân sự)!</b><br>` +
      `Hệ thống đã <b>chặn không kéo bản rỗng về đè lên máy bạn</b> (máy đang có <b>${lRec} hồ sơ · ${lStaff} nhân sự</b>). ` +
      `Hãy bấm <b>"Phục hồi lại Google Drive từ máy này"</b> để đẩy lại dữ liệu chuẩn lên Drive.`;
    if (btnAllowPull) btnAllowPull.hidden = true;
  } else {
    msgHtml =
      `⚠️ <b>Lá chắn chống xóa trắng: Dữ liệu trên Google Drive bị tụt giảm bất thường!</b><br>` +
      `Trên Drive chỉ còn <b>${rRec} hồ sơ · ${rStaff} nhân sự</b>, trong khi máy này đang có <b>${lRec} hồ sơ · ${lStaff} nhân sự</b>. ` +
      `Hệ thống đã tạm dừng tự đồng bộ để tránh mất dữ liệu — hãy chọn giữ bản trên máy để phục hồi Drive, hoặc chỉ tải bản Drive nếu bạn thực sự chủ động xóa.`;
    if (btnAllowPull) btnAllowPull.hidden = false;
  }

  if (txtEl) txtEl.innerHTML = msgHtml;
  setDriveBanner(msgHtml, 'err');
  updateDriveBadgesUi();
  if (typeof showToast === 'function') {
    showToast('🛡️ Lá chắn chống xóa trắng đã tạm dừng đồng bộ để bảo vệ dữ liệu trên máy bạn! Mở Tab 9 để xử lý.', 'warn');
  }
}

async function recoverDriveFromLocalAfterAntiWipe() {
  if (!confirm(
    '♻️ Phục hồi lại Google Drive từ toàn bộ dữ liệu đang có trên máy này?\n\n' +
    `• Hồ sơ đào tạo: ${records.length}\n` +
    `• Nhân sự trực ca: ${state.staff.length}\n\n` +
    'Hệ thống sẽ đẩy lại đủ cả Core + Ảnh thẻ 3×4 + Biểu mẫu đơn vị lên Drive và tạo ngay 1 bản sao lưu dự phòng.'
  )) return;

  driveAntiWipeAlert = null;
  driveCfg.lastRemoteCoreUpdatedAt = '';
  driveCfg.lastSyncedCoreHash = '';
  driveCfg.lastMediaHash = '';
  driveCfg.lastTemplateHash = '';
  persistDriveCfg();
  updateDriveBadgesUi();
  const ok = await pushAllToDrive(true);
  if (ok) {
    refreshDriveBackupList();
  }
}

async function forcePullRemoteDespiteAntiWipe() {
  const a = driveAntiWipeAlert;
  if (!a) return;
  if (!confirm(
    `⚠️ XÁC NHẬN TẢI BẢN TỪ GOOGLE DRIVE?\n\n` +
    `Bản trên Drive chỉ có ${a.remoteRecs ?? 0} hồ sơ / ${a.remoteStaff ?? 0} nhân sự ` +
    `(ít hơn nhiều so với máy hiện tại: ${a.localRecs ?? records.length} hồ sơ / ${a.localStaff ?? state.staff.length} nhân sự).\n\n` +
    'Chỉ bấm OK nếu bạn CHẮC CHẮN mình đã chủ động xóa bớt nhân sự ở thiết bị khác.'
  )) return;
  driveAntiWipeAlert = null;
  updateDriveBadgesUi();
  await pullAllFromDrive({ bypassAntiWipe: true });
}

/* ==========================================================================
   TỰ ĐỘNG GỬI BẢN SAO LƯU QUA EMAIL DỰ PHÒNG (TAB 9 -> BRIDGE v2.1)
   ========================================================================== */
let emailBackupLoadedOnce = false;

function updateEmailBackupFormUi() {
  const freqEl = document.getElementById('selEmailBackupFreq');
  const wdWrap = document.getElementById('wrapEmailBackupWeekday');
  if (freqEl && wdWrap) {
    wdWrap.style.display = freqEl.value === 'weekly' ? '' : 'none';
  }
}

function renderEmailBackupStatusUi(res) {
  const bdg = document.getElementById('emailBackupBadge');
  const stEl = document.getElementById('emailBackupStatusText');
  const cfg = (res && res.config) || {};
  const enabled = !!cfg.enabled;
  const triggerCount = Number(res && res.triggerCount || 0);
  const quota = typeof (res && res.remainingQuota) === 'number' ? res.remainingQuota : -1;

  const chkEn = document.getElementById('chkEmailBackupEnabled');
  const inpRec = document.getElementById('inpEmailBackupRecipients');
  const selFreq = document.getElementById('selEmailBackupFreq');
  const selWd = document.getElementById('selEmailBackupWeekday');
  const selHr = document.getElementById('selEmailBackupHour');
  const chkMed = document.getElementById('chkEmailBackupIncludeMedia');

  if (chkEn) chkEn.checked = enabled;
  if (inpRec && cfg.recipients !== undefined) inpRec.value = cfg.recipients || '';
  if (selFreq && cfg.frequency) selFreq.value = cfg.frequency;
  if (selWd && cfg.weekday) selWd.value = String(cfg.weekday);
  if (selHr && cfg.hour !== undefined) selHr.value = String(cfg.hour);
  if (chkMed) chkMed.checked = cfg.includeMedia !== false;
  updateEmailBackupFormUi();

  if (bdg) {
    if (enabled && triggerCount > 0) {
      bdg.textContent = 'Email: Đang bật tự động';
      bdg.className = 'badge ok';
    } else if (enabled) {
      bdg.textContent = 'Email: Chờ kích hoạt';
      bdg.className = 'badge warn';
    } else {
      bdg.textContent = 'Email: Đang tắt';
      bdg.className = 'badge';
    }
  }
  if (stEl) {
    const freqMap = { daily: 'hàng ngày', weekly: 'hàng tuần', monthly: 'hàng tháng (mùng 1)' };
    const wdMap = { 1: 'Thứ 2', 2: 'Thứ 3', 3: 'Thứ 4', 4: 'Thứ 5', 5: 'Thứ 6', 6: 'Thứ 7', 7: 'Chủ Nhật' };
    const parts = [];
    if (enabled) {
      const when = cfg.frequency === 'weekly'
        ? `${wdMap[cfg.weekday] || 'Chủ Nhật'} lúc ${pad2(cfg.hour ?? 20)}:00`
        : `${freqMap[cfg.frequency] || 'định kỳ'} lúc ${pad2(cfg.hour ?? 20)}:00`;
      parts.push(`✅ Tự động gửi <b>${when}</b> tới <code>${esc(cfg.recipients || '')}</code>`);
    } else {
      parts.push('⏸️ Tự động gửi Email đang tắt.');
    }
    if (cfg.lastSentAt) {
      parts.push(`Lần gửi gần nhất: <b>${esc(fmtSyncDateTime(cfg.lastSentAt))}</b>${cfg.lastSizeKB ? ` (${cfg.lastSizeKB} KB)` : ''}`);
    } else if (cfg.lastStatus) {
      parts.push(esc(cfg.lastStatus));
    }
    if (quota >= 0) parts.push(`Hạn mức Gmail hôm nay còn: <b>${quota}</b> email`);
    stEl.innerHTML = parts.join(' · ');
  }
}

async function refreshEmailBackupConfigUi() {
  const stEl = document.getElementById('emailBackupStatusText');
  updateEmailBackupFormUi();
  if (!isDriveBridgeConfigured()) {
    if (stEl) stEl.textContent = 'Kết nối Google Drive Bridge v2.1 để cài lịch tự động gửi sao lưu qua Email.';
    return;
  }
  try {
    const res = await callDriveBridge('getEmailBackupConfig');
    renderEmailBackupStatusUi(res);
  } catch (err) {
    const msg = String(err && err.message || err);
    if (stEl) {
      stEl.innerHTML = msg.includes('Lệnh không hợp lệ')
        ? '⚠️ Cầu nối <code>CHKN_Drive_Bridge.gs</code> trên Google Apps Script đang ở bản cũ — hãy dán mã <b>v2.1</b> mới nhất, Triển khai lại và cấp quyền gửi Email để dùng tính năng này.'
        : `<span style="color:var(--err)">Không tải được cấu hình Email: ${esc(msg)}</span>`;
    }
  }
}

async function saveEmailBackupConfigUi() {
  if (!isDriveBridgeConfigured()) return alert('Hãy kết nối Google Drive ở trên trước.');
  const enabled = !!document.getElementById('chkEmailBackupEnabled')?.checked;
  const recipients = (document.getElementById('inpEmailBackupRecipients')?.value || '').trim();
  const frequency = document.getElementById('selEmailBackupFreq')?.value || 'weekly';
  const weekday = Number(document.getElementById('selEmailBackupWeekday')?.value || 7);
  const hour = Number(document.getElementById('selEmailBackupHour')?.value || 20);
  const includeMedia = !!document.getElementById('chkEmailBackupIncludeMedia')?.checked;

  if (enabled && !recipients) {
    return alert('Vui lòng nhập ít nhất 1 địa chỉ Email nhận sao lưu (VD: gmailphu@gmail.com).');
  }
  const btn = document.getElementById('btnSaveEmailBackup');
  if (btn) btn.disabled = true;
  try {
    const res = await callDriveBridge('setEmailBackupConfig', {
      enabled, recipients, frequency, weekday, hour, includeMedia
    });
    renderEmailBackupStatusUi(res);
    if (typeof showToast === 'function') {
      showToast(enabled ? '✅ Đã bật lịch tự động gửi sao lưu qua Email!' : 'Đã tắt lịch gửi sao lưu qua Email.');
    }
  } catch (err) {
    const msg = String(err && err.message || err);
    if (msg.includes('Lệnh không hợp lệ')) {
      alert('Cầu nối CHKN_Drive_Bridge.gs trên Google Apps Script đang ở bản cũ.\nHãy copy mã CHKN_Drive_Bridge.gs (v2.1) mới nhất, dán vào script.google.com rồi Triển khai (Deploy) lại!');
    } else if (/permission|quyền|MailApp/i.test(msg)) {
      alert('Google Apps Script chưa được cấp quyền gửi Email.\nHãy mở script.google.com → chọn hàm emailBackupTrigger → bấm Run (Chạy) 1 lần để cấp quyền gửi Email, rồi lưu lại!');
    } else {
      alert('Lỗi lưu lịch gửi Email: ' + msg);
    }
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function sendEmailBackupNowUi() {
  if (!isDriveBridgeConfigured()) {
    alert('Hãy kết nối Google Drive ở trên trước.');
    return false;
  }
  const recipients = (document.getElementById('inpEmailBackupRecipients')?.value || '').trim();
  const includeMedia = !!document.getElementById('chkEmailBackupIncludeMedia')?.checked;
  if (!recipients) {
    alert('Vui lòng nhập địa chỉ Email nhận sao lưu trước khi bấm gửi.');
    return false;
  }
  const btn = document.getElementById('btnSendEmailBackupNow');
  const stEl = document.getElementById('emailBackupStatusText');
  if (btn) btn.disabled = true;
  if (stEl) stEl.textContent = '⏳ Đang đóng gói bản sao lưu và gửi qua Email...';
  try {
    const res = await callDriveBridge('sendEmailBackupNow', { recipients, includeMedia });
    if (typeof showToast === 'function') {
      showToast(`📨 Đã gửi bản sao lưu ${res.fileName} (${res.sizeKB} KB) tới ${(res.recipients || []).join(', ')}!`);
    }
    await refreshEmailBackupConfigUi();
    return true;
  } catch (err) {
    const msg = String(err && err.message || err);
    if (stEl) stEl.innerHTML = `<span style="color:var(--err)">❌ ${esc(msg)}</span>`;
    if (msg.includes('Lệnh không hợp lệ')) {
      alert('Cầu nối CHKN_Drive_Bridge.gs trên Google Apps Script đang ở bản cũ (chưa có v2.1). Hãy cập nhật mã Bridge và Triển khai lại!');
    } else if (/permission|quyền|MailApp/i.test(msg)) {
      alert('Google Apps Script chưa được cấp quyền gửi Email.\nHãy mở script.google.com → bấm Run hàm emailBackupTrigger 1 lần để bấm "Cho phép" quyền gửi Email!');
    } else {
      alert('Lỗi gửi email sao lưu: ' + msg);
    }
    return false;
  } finally {
    if (btn) btn.disabled = false;
  }
}



