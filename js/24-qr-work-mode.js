/* ==========================================================================
   24. CLOUDFLARE PAGES — ĐĂNG NHẬP QR MÃ HÓA ĐẦU-CUỐI & CHẾ ĐỘ MÁY ĐƠN VỊ
       - Thuần bổ sung, KHÔNG chỉnh sửa bất kỳ tính năng hiện có nào của ứng dụng
       - Giao thức E2EE AES-256-GCM: khóa K chỉ nằm trong mã QR & RAM của PC
       - Trạm trung chuyển Cloudflare Pages Function (/api/qr-login + KV 90s burn-after-read)
       - Chế độ Máy đơn vị: tự động xóa trắng 100% dữ liệu cục bộ khi thoát hoặc quên tắt tab
   ========================================================================== */
'use strict';

const WORK_MODE_SESSION_KEY = 'chkn_work_mode';
const WORK_MODE_DIRTY_KEY = 'chkn_work_dirty_marker';
const WORK_MODE_DEK_SESSION_KEY = 'chkn_work_dek_b64';
const WORK_MODE_DEVICE_ID_KEY = 'chkn_work_temp_device_id';
const WORK_MODE_IDLE_MS = 30 * 60 * 1000; // 30 phút không thao tác -> tự đồng bộ & xóa sạch

let qrLoginPollTimer = null;
let qrLoginCountdownTimer = null;
let qrPendingRawKey = null;
let qrCameraStream = null;
let qrScanRafId = null;
let workModeIdleTimer = null;

/* --------------------------------------------------------------------------
   1. TIỆN ÍCH BASE64URL & MÃ HÓA ĐẦU-CUỐI AES-256-GCM (WEB CRYPTO)
   -------------------------------------------------------------------------- */
function qrBytesToB64Url(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function qrB64UrlToBytes(str) {
  const norm = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = norm.length % 4 ? '='.repeat(4 - (norm.length % 4)) : '';
  const bin = atob(norm + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function buildQrLoginToken(origin, sessionId, rawKeyBytes) {
  return `CHKNQR1|${String(origin || '').replace(/\/+$/, '')}|${sessionId}|${qrBytesToB64Url(rawKeyBytes)}`;
}

function parseQrLoginToken(rawStr) {
  const s = String(rawStr || '').trim();
  if (!s.startsWith('CHKNQR1|')) return null;
  const parts = s.split('|');
  if (parts.length !== 4) return null;
  const [, origin, sessionId, keyB64] = parts;
  if (!/^https?:\/\/[^/\s]+$/i.test(origin)) return null;
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(sessionId)) return null;
  try {
    const keyBytes = qrB64UrlToBytes(keyB64);
    if (keyBytes.length !== 32) return null;
    return { origin, sessionId, keyBytes };
  } catch (_) {
    return null;
  }
}

async function qrEncryptPayload(payloadObj, rawKeyBytes) {
  const subtle = (typeof crypto !== 'undefined' && crypto.subtle) ? crypto.subtle : null;
  if (!subtle) throw new Error('Trình duyệt không hỗ trợ Web Crypto (cần HTTPS).');
  const key = await subtle.importKey('raw', rawKeyBytes, { name: 'AES-GCM' }, false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plainBytes = new TextEncoder().encode(JSON.stringify(payloadObj));
  const cipherBuf = await subtle.encrypt({ name: 'AES-GCM', iv }, key, plainBytes);
  return {
    iv: qrBytesToB64Url(iv),
    ciphertext: qrBytesToB64Url(new Uint8Array(cipherBuf))
  };
}

async function qrDecryptPayload(ivB64, cipherB64, rawKeyBytes) {
  const subtle = (typeof crypto !== 'undefined' && crypto.subtle) ? crypto.subtle : null;
  if (!subtle) throw new Error('Trình duyệt không hỗ trợ Web Crypto.');
  const key = await subtle.importKey('raw', rawKeyBytes, { name: 'AES-GCM' }, false, ['decrypt']);
  const iv = qrB64UrlToBytes(ivB64);
  const cipher = qrB64UrlToBytes(cipherB64);
  const plainBuf = await subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher);
  return JSON.parse(new TextDecoder().decode(plainBuf));
}

/* --------------------------------------------------------------------------
   2. TRẠNG THÁI CHẾ ĐỘ MÁY ĐƠN VỊ & LÁ CHẮN BẢO VỆ MÁY CÁ NHÂN
   -------------------------------------------------------------------------- */
function isWorkModeActive() {
  try {
    return sessionStorage.getItem(WORK_MODE_SESSION_KEY) === '1';
  } catch (_) {
    return false;
  }
}

function qrGetActiveDriveCfg() {
  try {
    if (typeof driveCfg !== 'undefined' && driveCfg && driveCfg.url && String(driveCfg.url).trim()) {
      return driveCfg;
    }
    const key = (typeof DRIVE_CFG_KEY !== 'undefined' && DRIVE_CFG_KEY) ? DRIVE_CFG_KEY : 'chkn_drive_bridge_cfg_v1';
    const raw = localStorage.getItem(key) || localStorage.getItem('chkn_drive_bridge_cfg_v1') || localStorage.getItem('chkn_drive_cfg_v1');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && parsed.url) return parsed;
    }
  } catch (_) {}
  return null;
}

function qrApplyDriveCfg(patch) {
  try {
    if (typeof driveCfg !== 'undefined' && driveCfg && typeof driveCfg === 'object') {
      Object.assign(driveCfg, patch);
      if (typeof saveDriveConfig === 'function') saveDriveConfig();
      if (typeof loadDriveConfig === 'function') loadDriveConfig();
      return;
    }
    const key = (typeof DRIVE_CFG_KEY !== 'undefined' && DRIVE_CFG_KEY) ? DRIVE_CFG_KEY : 'chkn_drive_bridge_cfg_v1';
    const cur = qrGetActiveDriveCfg() || {};
    localStorage.setItem(key, JSON.stringify({ ...cur, ...patch }));
  } catch (_) {}
}

function hasExistingPersonalData() {
  try {
    if (isWorkModeActive()) return false;
    if (localStorage.getItem(WORK_MODE_DIRTY_KEY) === '1') return false;
    const cfg = qrGetActiveDriveCfg();
    if (cfg && cfg.url && String(cfg.url).trim().length > 10) return true;
    if (typeof records !== 'undefined' && Array.isArray(records) && records.length > 0) return true;
  } catch (_) {}
  return false;
}

async function wipeWorkModeLocalTracesOnly() {
  try { localStorage.clear(); } catch (_) {}
  try { sessionStorage.clear(); } catch (_) {}
  try {
    if (typeof indexedDB !== 'undefined') {
      if (typeof indexedDB.databases === 'function') {
        const dbs = await indexedDB.databases();
        for (const db of (dbs || [])) {
          if (db && db.name) {
            try { indexedDB.deleteDatabase(db.name); } catch (_) {}
          }
        }
      } else {
        ['chkn_hr_db', 'chkn_training_db', 'chkn_vault_db', 'chkn_app_db'].forEach(name => {
          try { indexedDB.deleteDatabase(name); } catch (_) {}
        });
      }
    }
  } catch (_) {}
  try {
    if (typeof caches !== 'undefined' && typeof caches.keys === 'function') {
      const ks = await caches.keys();
      await Promise.all(ks.map(k => caches.delete(k).catch(() => {})));
    }
  } catch (_) {}
}

async function checkAndCleanStaleWorkSessionOnBoot() {
  try {
    const dirty = localStorage.getItem(WORK_MODE_DIRTY_KEY) === '1';
    const active = sessionStorage.getItem(WORK_MODE_SESSION_KEY) === '1';
    if (dirty && !active) {
      // Người dùng đã đóng tab máy đơn vị mà quên bấm Thoát -> tự xóa trắng ngay lập tức!
      await wipeWorkModeLocalTracesOnly();
      return true;
    }
  } catch (_) {}
  return false;
}

function restoreWorkModeVaultDekIfAny() {
  if (!isWorkModeActive()) return;
  try {
    const dekB64 = sessionStorage.getItem(WORK_MODE_DEK_SESSION_KEY);
    if (dekB64 && typeof activeDekBytes !== 'undefined') {
      activeDekBytes = qrB64UrlToBytes(dekB64);
      if (typeof secCfg !== 'undefined' && secCfg) {
        secCfg.trustThisDevice = false;
      }
    }
  } catch (_) {}
}

/* --------------------------------------------------------------------------
   3. HIỂN THỊ THANH CHẾ ĐỘ MÁY ĐƠN VỊ & QUY TRÌNH ĐỒNG BỘ + THOÁT SẠCH
   -------------------------------------------------------------------------- */
function renderWorkModeBar() {
  const existing = document.getElementById('chknWorkModeBar');
  if (!isWorkModeActive()) {
    if (existing) existing.remove();
    return;
  }
  if (existing) return;

  const bar = document.createElement('div');
  bar.id = 'chknWorkModeBar';
  bar.style.cssText = 'position:sticky;top:0;z-index:9998;background:linear-gradient(90deg,#0f4c5c,#b45309);color:#fff;padding:7px 14px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:13px;box-shadow:0 2px 8px rgba(0,0,0,.18)';
  bar.innerHTML = `
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
      <span>🏢 <b>Chế độ Máy đơn vị (Phiên tạm)</b></span>
      <span style="opacity:.9;font-size:12px">Dữ liệu chỉ dùng tạm trên trình duyệt này và sẽ xóa sạch 100% khi thoát.</span>
    </div>
    <div style="display:flex;align-items:center;gap:8px">
      <button type="button" id="btnWorkSyncExit" onclick="exitWorkModeAndWipe()" style="cursor:pointer;background:#fff;color:#b45309;border:none;border-radius:7px;padding:5px 12px;font-weight:700;font-size:12.5px">💾 Đồng bộ &amp; Thoát sạch</button>
    </div>
  `;
  document.body.prepend(bar);
  installWorkModeSafetyGuards();
}

function resetWorkModeIdleTimer() {
  if (workModeIdleTimer) clearTimeout(workModeIdleTimer);
  if (!isWorkModeActive()) return;
  workModeIdleTimer = setTimeout(() => {
    if (!isWorkModeActive()) return;
    if (typeof showToast === 'function') {
      showToast('⏱️ Phiên Máy đơn vị đã nhàn rỗi 30 phút — đang tự đồng bộ & xóa sạch dữ liệu...', 'warn');
    }
    exitWorkModeAndWipe({ skipConfirm: true });
  }, WORK_MODE_IDLE_MS);
}

function installWorkModeSafetyGuards() {
  if (window.__chknWorkGuardsInstalled) return;
  window.__chknWorkGuardsInstalled = true;

  window.addEventListener('beforeunload', e => {
    if (!isWorkModeActive()) return;
    e.preventDefault();
    e.returnValue = 'Bạn đang ở Chế độ Máy đơn vị. Hãy bấm "Đồng bộ & Thoát sạch" để lưu lên Drive và xóa dữ liệu trên máy này.';
  });

  ['click', 'keydown', 'touchstart'].forEach(evt => {
    window.addEventListener(evt, resetWorkModeIdleTimer, { passive: true });
  });
  resetWorkModeIdleTimer();
}

async function exitWorkModeAndWipe(opts = {}) {
  const btn = document.getElementById('btnWorkSyncExit');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Đang đẩy Drive & xóa sạch...'; }

  // 1. Đẩy dữ liệu mới nhất lên Google Drive trước khi xóa
  let syncOk = true;
  try {
    if (typeof pushAllToDrive === 'function') {
      await pushAllToDrive({ silent: true });
    } else if (typeof syncWithDriveAuto === 'function') {
      await syncWithDriveAuto({ silent: true, force: true });
    }
  } catch (err) {
    syncOk = false;
    if (!opts.skipConfirm) {
      const force = confirm(
        '⚠️ Chưa đẩy được dữ liệu mới nhất lên Google Drive (có thể đang mất mạng).\n\n' +
        'Bấm OK để VẪN THOÁT & XÓA SẠCH máy đơn vị, hoặc Hủy để thử đồng bộ lại.'
      );
      if (!force) {
        if (btn) { btn.disabled = false; btn.textContent = '💾 Đồng bộ & Thoát sạch'; }
        return;
      }
    }
  }

  // 2. Tự thu hồi deviceToken tạm trên Bridge (nếu được cấp qua pairingCode)
  try {
    const tempDevId = sessionStorage.getItem(WORK_MODE_DEVICE_ID_KEY);
    if (tempDevId && typeof callDriveBridge === 'function') {
      await callDriveBridge('revokeDevice', { targetDeviceId: tempDevId }).catch(() => {});
    }
  } catch (_) {}

  // 3. Xóa sạch 100% dữ liệu cục bộ (localStorage, sessionStorage, IndexedDB, Cache)
  try { sessionStorage.removeItem(WORK_MODE_SESSION_KEY); } catch (_) {}
  if (typeof wipeLocalDeviceSafely === 'function') {
    try { await wipeLocalDeviceSafely({ silent: true, noReload: true }); } catch (_) {}
  }
  await wipeWorkModeLocalTracesOnly();

  // 4. Chuyển về màn hình QR sạch sẽ
  const targetUrl = `${location.origin}${location.pathname}?work=1`;
  location.replace(targetUrl);
}

/* --------------------------------------------------------------------------
   4. PHÍA PC ĐƠN VỊ: HIỆN MÃ QR & CHỜ ĐIỆN THOẠI QUÉT (E2EE)
   -------------------------------------------------------------------------- */
function stopQrLoginPolling() {
  if (qrLoginPollTimer) { clearInterval(qrLoginPollTimer); qrLoginPollTimer = null; }
  if (qrLoginCountdownTimer) { clearInterval(qrLoginCountdownTimer); qrLoginCountdownTimer = null; }
  qrPendingRawKey = null;
}

async function qrEnsureQrCodeLib() {
  if (typeof window.qrcode === 'function') return true;
  const urls = [
    'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js',
    'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js',
    'https://unpkg.com/qrcode-generator@1.4.4/qrcode.js'
  ];
  for (const src of urls) {
    const ok = await new Promise(resolve => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => resolve(typeof window.qrcode === 'function');
      s.onerror = () => resolve(false);
      document.head.appendChild(s);
    });
    if (ok) return true;
  }
  return false;
}

function qrRenderToCanvas(canvas, text, size = 220) {
  if (!canvas || typeof window.qrcode !== 'function') return false;
  const qr = window.qrcode(0, 'M');
  qr.addData(String(text || ''));
  qr.make();
  const count = qr.getModuleCount();
  const quiet = 2;
  const total = count + quiet * 2;
  const cell = Math.floor(size / total) || 4;
  const actualSize = cell * total;
  canvas.width = actualSize;
  canvas.height = actualSize;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, actualSize, actualSize);
  ctx.fillStyle = '#0F172A';
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (qr.isDark(r, c)) {
        ctx.fillRect((c + quiet) * cell, (r + quiet) * cell, cell, cell);
      }
    }
  }
  return true;
}

async function openWorkQrLoginModal() {
  if (hasExistingPersonalData()) {
    alert(
      '🛡️ Máy này đang lưu sẵn dữ liệu cá nhân của bạn!\n\n' +
      'Hệ thống tự động chặn Chế độ Máy đơn vị trên trình duyệt này để tránh việc xóa nhầm dữ liệu cá nhân khi thoát.\n' +
      'Hãy mở địa chỉ Cloudflare trên máy tính đơn vị (hoặc cửa sổ Ẩn danh) để dùng tính năng quét QR.'
    );
    return;
  }

  stopQrLoginPolling();
  const rawId = crypto.getRandomValues(new Uint8Array(18));
  const sessionId = qrBytesToB64Url(rawId);
  qrPendingRawKey = crypto.getRandomValues(new Uint8Array(32));
  const qrPayload = buildQrLoginToken(location.origin, sessionId, qrPendingRawKey);

  if (typeof openModal !== 'function') return;
  openModal(
    '🏢 Đăng nhập nhanh Máy đơn vị bằng QR từ điện thoại',
    `<div style="text-align:center;display:flex;flex-direction:column;align-items:center;gap:10px">
       <div class="small muted">Mở app <b>Quản trị Đội CHKN</b> trên điện thoại → Menu <b>⋮</b> → <b>📱 Quét QR mở trên Máy đơn vị</b></div>
       <div style="padding:12px;background:#fff;border:2px solid var(--teal);border-radius:12px;display:inline-flex;align-items:center;justify-content:center;min-width:220px;min-height:220px">
         <canvas id="chknQrLoginCanvas" width="220" height="220"></canvas>
       </div>
       <div id="chknQrLoginStatus" class="small" style="font-weight:600;color:var(--teal)">⏳ Đang chờ điện thoại quét mã QR... (<span id="chknQrCountdown">90</span>s)</div>
       <div style="width:100%;max-width:440px;display:flex;gap:6px;align-items:center">
         <input type="text" id="inpQrFallbackToken" readonly value="${esc(qrPayload)}" style="flex:1;font-size:11px;font-family:monospace;opacity:.82" />
         <button type="button" class="btn sm" onclick="copyQrFallbackToken()">📋 Copy mã</button>
       </div>
       <div class="small muted" style="max-width:460px">🔒 Mã hóa đầu-cuối AES-256-GCM · Không gõ mật khẩu lên máy lạ · Tự xóa sạch 100% khi bấm <b>Đồng bộ &amp; Thoát sạch</b>.</div>
     </div>`,
    `<button type="button" class="btn" onclick="stopQrLoginPolling();closeModal()">Đóng</button>
     <button type="button" class="btn primary" onclick="openWorkQrLoginModal()">🔄 Tạo mã QR mới</button>`
  );

  // Vẽ mã QR lên canvas
  const cvs = document.getElementById('chknQrLoginCanvas');
  const libOk = await qrEnsureQrCodeLib();
  if (cvs && libOk && qrRenderToCanvas(cvs, qrPayload, 240)) {
    // Vẽ QR thành công
  } else if (cvs) {
    const ctx = cvs.getContext('2d');
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 220, 220);
    ctx.fillStyle = '#0f4c5c';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Không tải được thư viện QR', 110, 100);
    ctx.fillText('Hãy bấm "Copy mã" bên dưới', 110, 122);
  }

  let remain = 90;
  qrLoginCountdownTimer = setInterval(() => {
    remain--;
    const cd = document.getElementById('chknQrCountdown');
    if (cd) cd.textContent = String(Math.max(0, remain));
    if (remain <= 0) {
      stopQrLoginPolling();
      const st = document.getElementById('chknQrLoginStatus');
      if (st) st.innerHTML = '⌛ Mã QR đã hết hạn (90s). Bấm <b>Tạo mã QR mới</b> để quét lại.';
    }
  }, 1000);

  qrLoginPollTimer = setInterval(async () => {
    try {
      const resp = await fetch(`/api/qr-login?id=${encodeURIComponent(sessionId)}`, { cache: 'no-store' });
      if (resp.status === 404) {
        stopQrLoginPolling();
        const st = document.getElementById('chknQrLoginStatus');
        if (st) st.innerHTML = 'ℹ️ Tính năng quét QR đăng nhập hoạt động trên địa chỉ <b>Cloudflare Pages</b> của bạn (xem <code>CLOUDFLARE_DEPLOY.md</code>).';
        return;
      }
      const data = await resp.json();
      if (!resp.ok) {
        stopQrLoginPolling();
        const st = document.getElementById('chknQrLoginStatus');
        if (st) st.innerHTML = `⚠️ ${esc(data.error || 'Chưa cấu hình KV CHKN_QR_KV trên Cloudflare Pages.')}`;
        return;
      }
      if (data && data.status === 'ready' && data.iv && data.ciphertext && qrPendingRawKey) {
        const keyCopy = qrPendingRawKey;
        stopQrLoginPolling();
        const st = document.getElementById('chknQrLoginStatus');
        if (st) st.innerHTML = '🔓 Đã nhận cấu hình từ điện thoại — đang giải mã &amp; đồng bộ Google Drive...';
        await completePcWorkLoginFromEncrypted(data.iv, data.ciphertext, keyCopy);
      }
    } catch (_) {}
  }, 2000);
}

function copyQrFallbackToken() {
  const inp = document.getElementById('inpQrFallbackToken');
  if (!inp) return;
  try {
    navigator.clipboard.writeText(inp.value);
    if (typeof showToast === 'function') showToast('📋 Đã copy mã phiên dự phòng!');
  } catch (_) {
    inp.select();
    document.execCommand('copy');
  }
}

async function completePcWorkLoginFromEncrypted(ivB64, cipherB64, rawKeyBytes) {
  try {
    const payload = await qrDecryptPayload(ivB64, cipherB64, rawKeyBytes);
    if (!payload || !payload.url) throw new Error('Gói cấu hình Drive không hợp lệ.');

    // Bật Chế độ Máy đơn vị & đánh dấu dirty để tự dọn nếu đóng tab đột ngột
    sessionStorage.setItem(WORK_MODE_SESSION_KEY, '1');
    localStorage.setItem(WORK_MODE_DIRTY_KEY, '1');

    // Khôi phục khóa Vault tạm trong sessionStorage (tuyệt đối không lưu localStorage)
    if (payload.activeDekB64) {
      sessionStorage.setItem(WORK_MODE_DEK_SESSION_KEY, payload.activeDekB64);
      restoreWorkModeVaultDekIfAny();
    }

    // Nạp cấu hình Drive: ưu tiên đổi pairingCode lấy token thiết bị tạm riêng cho PC
    const patch = { url: payload.url, autoSync: true };
    if (payload.pairingCode && typeof callDriveBridge === 'function') {
      qrApplyDriveCfg({ ...patch, pin: '', deviceToken: '' });
      const redeem = await callDriveBridge('redeemPairingCode', {
        code: payload.pairingCode,
        deviceLabel: 'Máy đơn vị (Phiên tạm)'
      }).catch(() => null);
      if (redeem && redeem.ok && redeem.deviceToken) {
        patch.deviceId = redeem.deviceId || '';
        patch.deviceToken = redeem.deviceToken;
        patch.pin = '';
        if (redeem.deviceId) sessionStorage.setItem(WORK_MODE_DEVICE_ID_KEY, redeem.deviceId);
      } else if (payload.pinFallback) {
        patch.pin = payload.pinFallback;
      }
    } else if (payload.pinFallback) {
      patch.pin = payload.pinFallback;
    }

    qrApplyDriveCfg(patch);
    if (typeof closeModal === 'function') closeModal();
    renderWorkModeBar();

    // Kéo toàn bộ dữ liệu mới nhất từ Google Drive
    if (typeof pullAllFromDrive === 'function') {
      await pullAllFromDrive({ silent: false, force: true });
    } else if (typeof syncWithDriveAuto === 'function') {
      await syncWithDriveAuto({ silent: false, force: true });
    }

    if (typeof showToast === 'function') {
      showToast('✅ Đã đăng nhập Chế độ Máy đơn vị thành công! Nhớ bấm "Đồng bộ & Thoát sạch" khi xong việc.');
    }
  } catch (err) {
    const st = document.getElementById('chknQrLoginStatus');
    if (st) st.innerHTML = `❌ Lỗi giải mã hoặc kết nối Drive: ${esc(err && err.message ? err.message : String(err))}`;
  }
}

/* --------------------------------------------------------------------------
   5. PHÍA ĐIỆN THOẠI: QUÉT MÃ QR & ĐẨY CẤU HÌNH SANG PC ĐƠN VỊ
   -------------------------------------------------------------------------- */
function stopPhoneQrScanner() {
  if (qrScanRafId) { cancelAnimationFrame(qrScanRafId); qrScanRafId = null; }
  if (qrCameraStream) {
    qrCameraStream.getTracks().forEach(t => { try { t.stop(); } catch (_) {} });
    qrCameraStream = null;
  }
}

async function qrEnsureJsQrLib() {
  if (typeof window.jsQR === 'function') return true;
  return new Promise(resolve => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.min.js';
    s.onload = () => resolve(typeof window.jsQR === 'function');
    s.onerror = () => resolve(false);
    document.head.appendChild(s);
  });
}

async function openPhoneQrScannerModal() {
  const activeCfg = qrGetActiveDriveCfg();
  if (!activeCfg || !activeCfg.url) {
    alert('⚠️ Thiết bị này chưa kết nối Google Drive (Tab 9). Hãy mở tính năng này trên điện thoại đã đồng bộ Google Drive.');
    return;
  }

  stopPhoneQrScanner();
  openModal(
    '📱 Quét QR mở phiên trên Máy đơn vị',
    `<div style="display:flex;flex-direction:column;gap:10px">
       <div class="small muted">Đưa camera vào mã QR đang hiển thị trên màn hình máy tính đơn vị:</div>
       <div style="position:relative;background:#0f172a;border-radius:10px;overflow:hidden;min-height:220px;display:flex;align-items:center;justify-content:center">
         <video id="chknQrScanVideo" playsinline muted style="width:100%;max-height:280px;object-fit:cover"></video>
         <div id="chknQrScanOverlay" class="small" style="position:absolute;bottom:8px;left:8px;right:8px;background:rgba(15,23,42,.75);color:#fff;padding:6px 10px;border-radius:8px;text-align:center">📷 Đang bật camera quét mã QR...</div>
       </div>
       <div class="row center between" style="gap:8px;flex-wrap:wrap">
         <label class="btn sm" style="cursor:pointer">
           🖼️ Chọn / chụp ảnh QR
           <input type="file" id="inpQrImageFile" accept="image/*" capture="environment" hidden onchange="handleQrImageFileUpload(this.files)" />
         </label>
         <span class="small muted">Hoặc dán mã phiên dự phòng:</span>
       </div>
       <div class="row center" style="gap:6px">
         <input type="text" id="inpManualQrToken" placeholder="Dán chuỗi CHKNQR1|... tại đây" style="flex:1;font-size:12px" />
         <button type="button" class="btn sm primary" onclick="handleScannedQrString(document.getElementById('inpManualQrToken')?.value || '')">Xác nhận</button>
       </div>
     </div>`,
    `<button type="button" class="btn" onclick="stopPhoneQrScanner();closeModal()">Đóng</button>`
  );

  // Bắt đầu camera quét QR
  const video = document.getElementById('chknQrScanVideo');
  const overlay = document.getElementById('chknQrScanOverlay');
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    if (overlay) overlay.textContent = '⚠️ Trình duyệt không cho mở camera trực tiếp — hãy bấm "Chọn / chụp ảnh QR" bên dưới.';
    return;
  }

  try {
    qrCameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    video.srcObject = qrCameraStream;
    await video.play();
    if (overlay) overlay.textContent = '🎯 Đưa khung hình vào mã QR trên màn hình máy tính...';

    const hasNativeDetector = typeof window.BarcodeDetector === 'function';
    let detector = null;
    if (hasNativeDetector) {
      try { detector = new window.BarcodeDetector({ formats: ['qr_code'] }); } catch (_) { detector = null; }
    }
    if (!detector) await qrEnsureJsQrLib();

    const scanCanvas = document.createElement('canvas');
    const scanCtx = scanCanvas.getContext('2d', { willReadFrequently: true });

    const tick = async () => {
      if (!qrCameraStream) return;
      if (video.readyState >= 2 && video.videoWidth > 0) {
        try {
          if (detector) {
            const codes = await detector.detect(video);
            if (codes && codes.length && codes[0].rawValue) {
              if (handleScannedQrString(codes[0].rawValue)) return;
            }
          } else if (typeof window.jsQR === 'function') {
            scanCanvas.width = video.videoWidth;
            scanCanvas.height = video.videoHeight;
            scanCtx.drawImage(video, 0, 0);
            const imgData = scanCtx.getImageData(0, 0, scanCanvas.width, scanCanvas.height);
            const code = window.jsQR(imgData.data, imgData.width, imgData.height);
            if (code && code.data) {
              if (handleScannedQrString(code.data)) return;
            }
          }
        } catch (_) {}
      }
      qrScanRafId = requestAnimationFrame(tick);
    };
    qrScanRafId = requestAnimationFrame(tick);
  } catch (err) {
    if (overlay) overlay.textContent = '⚠️ Không mở được camera — hãy bấm "Chọn / chụp ảnh QR" hoặc dán chuỗi mã bên dưới.';
  }
}

async function handleQrImageFileUpload(fileList) {
  const file = fileList && fileList[0];
  if (!file) return;
  const overlay = document.getElementById('chknQrScanOverlay');
  if (overlay) overlay.textContent = '⏳ Đang đọc mã QR từ ảnh...';

  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    const cvs = document.createElement('canvas');
    cvs.width = img.naturalWidth || img.width;
    cvs.height = img.naturalHeight || img.height;
    const ctx = cvs.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);

    let raw = '';
    if (typeof window.BarcodeDetector === 'function') {
      try {
        const det = new window.BarcodeDetector({ formats: ['qr_code'] });
        const codes = await det.detect(cvs);
        if (codes && codes.length) raw = codes[0].rawValue || '';
      } catch (_) {}
    }
    if (!raw && await qrEnsureJsQrLib() && typeof window.jsQR === 'function') {
      const imgData = ctx.getImageData(0, 0, cvs.width, cvs.height);
      const code = window.jsQR(imgData.data, imgData.width, imgData.height);
      if (code && code.data) raw = code.data;
    }
    if (!raw || !handleScannedQrString(raw)) {
      alert('⚠️ Không tìm thấy mã QR đăng nhập CHKN hợp lệ trong ảnh vừa chọn.');
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}

function handleScannedQrString(rawStr) {
  const parsed = parseQrLoginToken(rawStr);
  if (!parsed) return false;
  stopPhoneQrScanner();

  const hasUnlockedVault = (typeof activeDekBytes !== 'undefined' && activeDekBytes && activeDekBytes.length === 32);
  openModal(
    '✅ Xác nhận mở phiên Máy đơn vị',
    `<div style="display:flex;flex-direction:column;gap:10px">
       <div class="msg ok small">Đã nhận diện mã QR hợp lệ từ <b>${esc(parsed.origin)}</b>.</div>
       <label class="chk small">
         <input type="checkbox" id="chkQrSyncBeforePush" checked />
         <span><b>Đồng bộ bản mới nhất từ điện thoại lên Drive</b> trước khi mở máy tính</span>
       </label>
       ${hasUnlockedVault ? `
       <label class="chk small">
         <input type="checkbox" id="chkQrShareVaultDek" checked />
         <span><b>Mở khóa sẵn kho bảo mật</b> cho phiên tạm này (chỉ lưu trong RAM/tab máy tính, tự mất khi đóng)</span>
       </label>` : ''}
       <div id="chknQrPushStatus" class="small muted"></div>
     </div>`,
    `<button type="button" class="btn" onclick="closeModal()">Hủy</button>
     <button type="button" class="btn primary" id="btnConfirmQrPush">✅ Cho phép đăng nhập PC</button>`
  );

  document.getElementById('btnConfirmQrPush')?.addEventListener('click', async () => {
    const btn = document.getElementById('btnConfirmQrPush');
    const stEl = document.getElementById('chknQrPushStatus');
    const syncBefore = document.getElementById('chkQrSyncBeforePush')?.checked !== false;
    const shareDek = document.getElementById('chkQrShareVaultDek')?.checked !== false;
    if (btn) btn.disabled = true;

    try {
      if (syncBefore && typeof pushAllToDrive === 'function') {
        if (stEl) stEl.textContent = '⏳ Đang đồng bộ bản mới nhất lên Google Drive...';
        await pushAllToDrive({ silent: true }).catch(() => {});
      }

      const activeCfg = qrGetActiveDriveCfg();
      if (!activeCfg || !activeCfg.url) throw new Error('Không tìm thấy cấu hình Google Drive.');
      let pairingCode = '';
      if (typeof callDriveBridge === 'function') {
        if (stEl) stEl.textContent = '🔐 Đang tạo mã phiên tạm riêng cho máy đơn vị...';
        const pairRes = await callDriveBridge('createPairingCode', { deviceLabel: 'Máy đơn vị (Phiên tạm)' }).catch(() => null);
        if (pairRes && pairRes.ok && pairRes.code) {
          pairingCode = pairRes.code;
        }
      }

      const payload = {
        v: 1,
        url: activeCfg.url,
        pairingCode,
        pinFallback: pairingCode ? '' : (activeCfg.pin || ''),
        activeDekB64: (shareDek && hasUnlockedVault) ? qrBytesToB64Url(activeDekBytes) : '',
        ts: Date.now()
      };

      if (stEl) stEl.textContent = '🔒 Đang mã hóa đầu-cuối & gửi sang máy đơn vị...';
      const encrypted = await qrEncryptPayload(payload, parsed.keyBytes);
      const endpoint = `${parsed.origin}/api/qr-login`;
      const bodyStr = JSON.stringify({ id: parsed.sessionId, iv: encrypted.iv, ciphertext: encrypted.ciphertext });
      let pushedOk = false;
      try {
        const resp = await fetch(endpoint, {
          method: 'POST',
          mode: 'cors',
          credentials: 'omit',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: bodyStr
        });
        const resJson = await resp.json().catch(() => ({}));
        if (!resp.ok || !resJson.ok) {
          throw new Error(resJson.error || `HTTP ${resp.status}`);
        }
        pushedOk = true;
      } catch (fetchErr) {
        // Fallback no-cors nếu trình duyệt/WebView chặn đọc phản hồi CORS dù vẫn gửi được POST
        if (/failed to fetch|load failed|networkerror/i.test(String(fetchErr && fetchErr.message || fetchErr))) {
          try {
            await fetch(endpoint, {
              method: 'POST',
              mode: 'no-cors',
              credentials: 'omit',
              headers: { 'Content-Type': 'text/plain;charset=utf-8' },
              body: bodyStr
            });
            pushedOk = true;
          } catch (_) {
            throw new Error(`Không kết nối được tới ${parsed.origin} (có thể mạng 4G/Wi-Fi điện thoại đang chặn tên miền workers.dev).`);
          }
        } else {
          throw fetchErr;
        }
      }

      if (pushedOk) {
        if (typeof closeModal === 'function') closeModal();
        if (typeof showToast === 'function') {
          showToast('✅ Đã đẩy cấu hình sang Máy đơn vị! Màn hình máy tính sẽ tự mở trong 2 giây.');
        }
      }
    } catch (err) {
      if (btn) btn.disabled = false;
      if (stEl) stEl.textContent = `❌ Lỗi: ${err && err.message ? err.message : String(err)}`;
    }
  });

  return true;
}

/* --------------------------------------------------------------------------
   6. TỰ ĐỘNG KHỞI TẠO AN TOÀN KHI MỞ TRANG (CHỈ KÍCH HOẠT KHI CÓ ?work=1 / WORK MODE)
   -------------------------------------------------------------------------- */
(function initQrWorkModeBootstrap() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const run = async () => {
    const cleaned = await checkAndCleanStaleWorkSessionOnBoot();
    if (cleaned) {
      location.replace(`${location.origin}${location.pathname}?work=1`);
      return;
    }
    if (isWorkModeActive()) {
      restoreWorkModeVaultDekIfAny();
      renderWorkModeBar();
      return;
    }
    const params = new URLSearchParams(location.search || '');
    if (params.get('work') === '1') {
      setTimeout(() => {
        if (!isWorkModeActive()) openWorkQrLoginModal();
      }, 350);
    }
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', run);
  } else {
    run();
  }
})();
