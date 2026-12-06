/* ==========================================================================
   TRUNG TÂM ĐIỀU HÀNH CHKN: TỔNG QUAN · TÌM NHANH 360° · ĐỒNG BỘ DRIVE
   HỘP THƯ QUYẾT ĐỊNH TỰ ĐỘNG · XUẤT FILE ANDROID · PWA OFFLINE
   ========================================================================== */
const DRIVE_CFG_KEY = 'chkn_drive_bridge_cfg_v1';
let driveCfg = {
  url: '',
  pin: '',
  autoCheckInbox: true,
  autoApplyInbox: false,
  lastSyncAt: '',
  lastMediaHash: '',
  folders: {},
  scanMode: 'interval',
  scanEveryMinutes: 10,
  scanTimes: ['07:30', '12:00', '17:30'],
  scanOnFocus: true,
  lastScanAt: '',
  lastScanTs: 0,
  lastDailySlotKey: '',
  serverTriggerSynced: false,
  autoSync: true,
  syncBaseRemoteAt: null,
  syncedHash: '',
  syncedSchedHash: '',
  lastBackupDay: ''
};
let pendingInboxItems = [];
let pendingSmartExport = null;
let deferredPwaPrompt = null;
let driveScanInFlight = false;
let driveAutoScanTimer = null;
let driveAutoScanListenersWired = false;

function loadDriveConfig() {
  try {
    const raw = JSON.parse(localStorage.getItem(DRIVE_CFG_KEY) || 'null');
    if (raw && typeof raw === 'object') driveCfg = { ...driveCfg, ...raw };
  } catch (_) {}
  const u = document.getElementById('inpDriveBridgeUrl');
  const p = document.getElementById('inpDriveBridgePin');
  const c1 = document.getElementById('chkDriveAutoCheckInbox');
  const c2 = document.getElementById('chkDriveAutoApplyInbox');
  if (u) u.value = driveCfg.url || '';
  if (p) p.value = driveCfg.pin || '';
  if (c1) c1.checked = driveCfg.autoCheckInbox !== false;
  if (c2) c2.checked = !!driveCfg.autoApplyInbox;
  const cAuto = document.getElementById('chkDriveAutoSync');
  if (cAuto) cAuto.checked = driveCfg.autoSync !== false;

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

  updateDriveBadgesUi();
  if (typeof updateDriveScanScheduleUi === 'function') updateDriveScanScheduleUi();
}

function saveDriveConfigLocal() {
  const u = document.getElementById('inpDriveBridgeUrl');
  const p = document.getElementById('inpDriveBridgePin');
  const c1 = document.getElementById('chkDriveAutoCheckInbox');
  const c2 = document.getElementById('chkDriveAutoApplyInbox');
  if (u) driveCfg.url = u.value.trim();
  if (p) driveCfg.pin = p.value.trim();
  if (c1) driveCfg.autoCheckInbox = c1.checked;
  if (c2) driveCfg.autoApplyInbox = c2.checked;
  const cAuto = document.getElementById('chkDriveAutoSync');
  if (cAuto) driveCfg.autoSync = cAuto.checked;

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

  try { localStorage.setItem(DRIVE_CFG_KEY, JSON.stringify(driveCfg)); } catch (_) {}
  updateDriveBadgesUi();
  if (typeof updateDriveScanScheduleUi === 'function') updateDriveScanScheduleUi();
}

function isDriveBridgeConfigured() {
  return !!(driveCfg.url && /^https?:\/\//i.test(driveCfg.url) && driveCfg.pin);
}

function updateDriveBadgesUi() {
  const ready = isDriveBridgeConfigured();
  const topLbl = document.getElementById('topDriveLabel');
  const connBdg = document.getElementById('driveConnBadge');
  const dkpi = document.getElementById('dkpiDrive');
  const dkpiSub = document.getElementById('dkpiDriveSub');
  if (topLbl) topLbl.textContent = typeof driveAutoSyncLabel === 'function' ? driveAutoSyncLabel() : (ready ? 'Đồng bộ' : 'Drive');
  if (connBdg) {
    connBdg.textContent = ready ? (driveCfg.lastSyncAt ? `Drive: Đã nối (${driveCfg.lastSyncAt})` : 'Drive: Sẵn sàng') : 'Drive: Chưa cấu hình';
    connBdg.className = ready ? 'badge ok' : 'badge';
  }
  if (dkpi) dkpi.textContent = ready ? 'Đã kết nối' : 'Chưa nối';
  if (dkpiSub) dkpiSub.textContent = ready ? (driveCfg.lastSyncAt ? `Đồng bộ lúc ${driveCfg.lastSyncAt}` : 'Bấm để đẩy/kéo dữ liệu Drive') : 'Bấm để cấu hình cầu nối Drive';
}

function quickHashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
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

async function callDriveBridge(action, body = {}) {
  if (!isDriveBridgeConfigured()) {
    throw new Error('Chưa cấu hình Google Apps Script URL & Mã PIN ở Tab 9.');
  }
  const chk = validateDriveBridgeUrl(driveCfg.url);
  if (!chk.ok) throw new Error(chk.reason.replace(/<[^>]+>/g, ''));

  const targetUrl = chk.url;
  const payloadStr = JSON.stringify({ action, pin: driveCfg.pin, ...body });

  let resp;
  try {
    // Dùng credentials:'omit' để tránh xung đột đa tài khoản Google trên Chrome,
    // và không gửi header tùy biến để không phát sinh CORS preflight OPTIONS!
    resp = await fetch(targetUrl, {
      method: 'POST',
      mode: 'cors',
      credentials: 'omit',
      redirect: 'follow',
      body: payloadStr
    });
  } catch (netErr) {
    // Nếu là lỗi mạng/CORS với lệnh ping, thử fallback GET đơn giản để chẩn đoán chính xác
    if (action === 'ping') {
      try {
        const gResp = await fetch(`${targetUrl}?action=ping&pin=${encodeURIComponent(driveCfg.pin)}`, {
          method: 'GET',
          mode: 'cors',
          credentials: 'omit',
          redirect: 'follow'
        });
        const gText = await gResp.text();
        const gData = JSON.parse(gText);
        if (gData && gData.ok) return gData;
      } catch (_) {}
    }
    throw netErr;
  }

  const text = await resp.text();
  let data;
  try { data = JSON.parse(text); } catch (_) {
    throw new Error('Apps Script trả về trang HTML thay vì JSON — hãy kiểm tra mục "Người có quyền truy cập" (Who has access) khi Deploy đã chọn "Bất kỳ ai" (Anyone) chưa.');
  }
  if (!data || !data.ok) throw new Error((data && data.error) || 'Lỗi không xác định từ Google Drive Bridge.');
  return data;
}

/* --- PHÂN LOẠI LƯU TRỮ 3 TẦNG (CORE NHẸ vs MEDIA PACK vs SAO LƯU) --- */
function buildCoreSyncPayload() {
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
  return {
    type: 'chkn_core_sync_v1',
    version: 4,
    updatedAt: new Date().toISOString(),
    lastSheetTitle,
    subjectCatalog,
    records: lightRecords,
    trainingUpdateHistory: typeof loadTrainingUpdateHistory === 'function' ? loadTrainingUpdateHistory() : [],
    schedSuite
  };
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
    await saveAllToDB(mergedList);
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
    saveState();
    syncControlsFromState();
    renderAll();
  }
  if (Array.isArray(data.trainingUpdateHistory) && typeof mergeTrainingUpdateHistory === 'function') {
    mergeTrainingUpdateHistory(data.trainingUpdateHistory);
  }
}

async function applyMediaSyncPayload(mediaData) {
  if (!mediaData || !mediaData.avatars) return 0;
  let applied = 0;
  const updatedList = records.map(r => {
    const av = mediaData.avatars[r.mnv];
    if (av && av !== r.avatar) { applied++; return { ...r, avatar: av }; }
    return r;
  });
  if (applied > 0) await saveAllToDB(updatedList);
  if (mediaData.mediaHash) {
    driveCfg.lastMediaHash = mediaData.mediaHash;
    try { localStorage.setItem(DRIVE_CFG_KEY, JSON.stringify(driveCfg)); } catch (_) {}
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
    `<span class="pill teal">⚡ Tầng 1 Core: <b>${fmtBytesKB(coreBytes)}</b> (${records.length} hồ sơ · ${state.staff.length} đội trực · ${Object.keys(state.schedDays || {}).length} ngày lịch)</span>`,
    `<span class="pill">🖼️ Tầng 2 Media: <b>${fmtBytesKB(mediaBytes)}</b> (${mediaObj.avatarCount} ảnh thẻ 3×4)</span>`,
    `<span class="pill none">📷 OCR tạm cục bộ: <b>${fmtBytesKB(ocrBytes)}</b> (${lastScannedPages.length} trang)</span>`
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
    driveCfg.lastSyncAt = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
    try { localStorage.setItem(DRIVE_CFG_KEY, JSON.stringify(driveCfg)); } catch (_) {}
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
    refreshDriveBackupList();
    // Tự đồng bộ liên tục: kết nối xong là tự kéo/gộp/đẩy dữ liệu ngay, không cần bấm thủ công
    if (isDriveAutoSyncOn()) {
      await startDriveAutoSync();
    } else if (isLocalDataEmpty() && res.coreUpdatedAt) {
      // Máy mới / điện thoại chưa có dữ liệu → TỰ ĐỘNG kéo dữ liệu từ Drive về ngay
      await pullAllFromDrive();
    } else if (res.coreUpdatedAt) {
      setDriveBanner(document.getElementById('driveStatusBanner').innerHTML +
        `<div style="margin-top:6px">☁️ Drive đang có dữ liệu (cập nhật ${esc(new Date(res.coreUpdatedAt).toLocaleString('vi-VN'))}). ` +
        `<button class="btn sm teal" onclick="pullAllFromDrive()">⬇️ Tải dữ liệu từ Drive về máy này</button></div>`, 'ok');
    }
    if (res.pendingInboxCount > 0) checkDriveInbox(false);
  } catch (err) {
    const rawMsg = String(err && err.message ? err.message : err);
    if (/failed to fetch|networkerror|load failed/i.test(rawMsg)) {
      const testUrl = `${chk.url}?action=ping&pin=${encodeURIComponent(driveCfg.pin)}`;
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

async function pushAllToDrive(alsoBackup = true) {
  if (!isDriveBridgeConfigured()) { switchTab('sync'); return alert('Hãy cấu hình Web App URL & Mã PIN Google Drive ở Tab 9 trước.'); }
  try {
    // Chống ghi đè: máy đang TRỐNG mà Drive đã có dữ liệu → không cho đẩy dữ liệu rỗng lên
    if (isLocalDataEmpty()) {
      const meta = await callDriveBridge('getMeta');
      if (meta.coreUpdatedAt) {
        if (confirm('⚠️ Máy này CHƯA có dữ liệu nhân sự, trong khi Google Drive đã có dữ liệu.\n\nBấm OK để TẢI dữ liệu từ Drive về máy này (khuyến nghị).\nBấm Hủy để dừng (không ghi đè Drive).')) {
          return pullAllFromDrive();
        }
        setDriveBanner('⛔ Đã dừng: không đẩy dữ liệu rỗng lên Drive để tránh mất dữ liệu.', 'warn');
        return;
      }
    }
    setDriveBanner('⏳ Đang kiểm tra phiên bản & đồng bộ Tầng 1 (Core) lên Google Drive...', '');
    const core = buildCoreSyncPayload();
    const res = await callDriveBridge('pushCore', { payload: core, alsoBackup: !!alsoBackup });

    let mediaMsg = '';
    const media = buildMediaSyncPayload();
    if (media.avatarCount > 0 && media.mediaHash !== driveCfg.lastMediaHash) {
      await callDriveBridge('pushMedia', { payload: media });
      driveCfg.lastMediaHash = media.mediaHash;
      mediaMsg = ` + cập nhật ${media.avatarCount} ảnh thẻ 3×4`;
    }
    driveCfg.lastSyncAt = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
    markDriveSyncBaseline(res.updatedAt || core.updatedAt);
    try { localStorage.setItem(DRIVE_CFG_KEY, JSON.stringify(driveCfg)); } catch (_) {}
    updateDriveBadgesUi();
    markSynced(`Đã đồng bộ Drive (${driveCfg.lastSyncAt})`);
    setDriveBanner(`✅ <b>Đẩy dữ liệu lên Drive thành công</b> lúc ${driveCfg.lastSyncAt}${mediaMsg}${res.backupName ? ` · Đã lưu thêm bản dự phòng <code>${esc(res.backupName)}</code>` : ''}.`, 'ok');
    showToast(`Đã đồng bộ lên Google Drive${mediaMsg}!`);
    renderDashboardTab();
  } catch (err) {
    setDriveBanner(`❌ Lỗi đẩy dữ liệu lên Drive: ${esc(err.message || err)}`, 'err');
    alert('Lỗi đồng bộ lên Drive: ' + (err.message || err));
  }
}

async function pullAllFromDrive() {
  if (!isDriveBridgeConfigured()) { switchTab('sync'); return alert('Hãy cấu hình Web App URL & Mã PIN Google Drive ở Tab 9 trước.'); }
  try {
    setDriveBanner('⏳ Đang tải dữ liệu mới nhất từ Google Drive...', '');
    const coreRes = await callDriveBridge('pullCore');
    if (!coreRes.data) {
      setDriveBanner('⚠️ Chưa có file <code>CHKN_Core_Latest.json</code> trên Drive. Hãy bấm <b>Đẩy dữ liệu lên Drive</b> từ máy chính trước.', 'warn');
      return;
    }
    await applyRemoteCorePayload(coreRes.data);

    let mediaNote = '';
    const meta = await callDriveBridge('getMeta');
    if (meta.mediaHash && meta.mediaHash !== driveCfg.lastMediaHash) {
      const mRes = await callDriveBridge('pullMedia');
      if (mRes.data) {
        const cnt = await applyMediaSyncPayload(mRes.data);
        if (cnt) mediaNote = ` + ${cnt} ảnh thẻ 3×4`;
      }
    }
    driveCfg.lastSyncAt = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
    markDriveSyncBaseline(coreRes.data.updatedAt || meta.coreUpdatedAt || null);
    try { localStorage.setItem(DRIVE_CFG_KEY, JSON.stringify(driveCfg)); } catch (_) {}
    updateDriveBadgesUi();
    markSynced(`Đã kéo từ Drive (${driveCfg.lastSyncAt})`);
    setDriveBanner(`✅ <b>Đã tải dữ liệu mới nhất từ Drive</b> (${records.length} hồ sơ, ${state.staff.length} nhân sự trực${mediaNote}).`, 'ok');
    showToast(`Đã đồng bộ về máy (${records.length} hồ sơ${mediaNote})!`);
    renderDashboardTab();
  } catch (err) {
    setDriveBanner(`❌ Lỗi tải dữ liệu từ Drive: ${esc(err.message || err)}`, 'err');
    alert('Lỗi tải từ Drive: ' + (err.message || err));
  }
}

function quickDriveSyncAction() {
  if (!isDriveBridgeConfigured()) {
    switchTab('sync');
    showToast('Hãy dán Web App URL & Mã PIN để kích hoạt đồng bộ Google Drive', 'warn');
    return;
  }
  if (isDriveAutoSyncOn()) return runDriveSmartSync('manual');
  if (isLocalDataEmpty()) return pullAllFromDrive();
  pushAllToDrive(true);
}

function isLocalDataEmpty() {
  return (!Array.isArray(records) || records.length === 0) && (!state.staff || state.staff.length === 0);
}

async function createDriveSnapshotBackup() {
  if (!isDriveBridgeConfigured()) return alert('Hãy kết nối Google Drive ở trên trước.');
  try {
    const res = await callDriveBridge('createBackup', { payload: buildCoreSyncPayload() });
    showToast(`Đã tạo bản sao lưu ${res.name} trên Drive!`);
    refreshDriveBackupList();
  } catch (err) {
    alert('Lỗi tạo bản sao lưu: ' + (err.message || err));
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
      await applyCoreSyncPayload(res.data);
      showToast(`Đã khôi phục thành công từ ${name}!`);
      renderDashboardTab();
    }
  } catch (err) {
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

  // 1. Trích Số Quyết định & Ngày ký
  const qdMatch = text.match(/(\d{1,5}\s*\/\s*QĐ[\w\-–Đđ]+)/i) || text.match(/Số\s*[:.]?\s*([\w\/\-–Đđ]{4,30})/i);
  const decisionNo = qdMatch ? qdMatch[1].replace(/\s+/g, '') : '';
  const dateVi = text.match(/ngày\s*(\d{1,2})\s*tháng\s*(\d{1,2})\s*năm\s*(20\d{2})/i);
  const dateSlash = text.match(/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/);
  let signDate = '';
  let year = String(new Date().getFullYear());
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
    try { localStorage.setItem(DRIVE_CFG_KEY, JSON.stringify(driveCfg)); } catch (_) {}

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
    box.innerHTML = `<div class="drive-status-banner">✅ <b>Hộp thư trống.</b> Khi có file Quyết định công nhận kết quả đào tạo mới (PDF, ảnh chụp, Word, Excel), hãy tải vào thư mục <code>05_HopThu_QuyetDinh_DaoTao</code> trên Google Drive hoặc bấm nút <b>"⬆️ Thả file QĐ"</b> ở góc trên.</div>`;
    return;
  }

  box.innerHTML = pendingInboxItems.map((it, idx) => {
    const subOptions = [
      `<option value="new"${it.isNewSubject ? ' selected' : ''}>🆕 TẠO CHUYÊN ĐỀ / CỘT MỚI (#${subjectCatalog.length + 1})</option>`,
      ...subjectCatalog.map(s => `<option value="${s.stt}"${it.matchedSubjectStt === s.stt ? ' selected' : ''}>${s.stt}. ${esc(s.name)}</option>`)
    ].join('');

    const matchesHtml = it.matches.length
      ? `<div class="table-wrap" style="max-height:220px"><table style="min-width:560px"><thead><tr><th style="width:32px">Chọn</th><th>MNV</th><th>Họ và tên</th><th>Hiện tại</th><th>Mã khóa học</th><th>Độ khớp</th></tr></thead><tbody>${it.matches.map((m, mi) => `
          <tr>
            <td style="text-align:center"><input type="checkbox" class="ibx-chk-${idx}" data-mi="${mi}" ${m.checked ? 'checked' : ''} style="width:15px;height:15px" /></td>
            <td class="mono">${esc(m.mnv)}</td>
            <td><b>${esc(m.hoTen)}</b><div class="small muted">${esc(m.chucVu)}</div></td>
            <td class="small">${esc(m.prevYear)}${m.isDowngrade ? ' <span class="pill expired">Mới hơn QĐ này</span>' : ''}</td>
            <td><input type="text" class="ibx-code-${idx}" data-mi="${mi}" value="${esc(m.courseCode)}" placeholder="Mã khóa (nếu có)" style="width:100%;padding:4px 6px" /></td>
            <td class="small"><span class="pill valid">${esc(m.confidence)}</span></td>
          </tr>
        `).join('')}</tbody></table></div>`
      : `<div class="drive-status-banner warn">${it.needsClientParse ? '⚠️ File này chưa được Google OCR đọc (hãy bật Drive API Service trong Apps Script hoặc nạp ở Tab 6 OCR).' : '⚠️ Đã đọc nội dung file nhưng chưa khớp tên nhân sự nào đang quản lý trong Tab 5.'}</div>`;

    return `<div class="inbox-item-card" id="inboxCard_${idx}">
      <div class="row center between" style="flex-wrap:wrap;gap:6px">
        <div>
          <b>📄 ${esc(it.name)}</b>
          ${it.isNewSubject ? ' <span class="inbox-new-badge">🆕 Phát hiện MÔN HỌC MỚI</span>' : ' <span class="pill valid">Khớp môn đã có</span>'}
          <span class="pill teal">Khớp ${it.matches.length}/${records.length} nhân sự</span>
        </div>
        <div class="row center" style="gap:6px">
          ${it.url ? `<a class="btn sm ghost" href="${esc(it.url)}" target="_blank" rel="noopener">Xem gốc ↗</a>` : ''}
          <button type="button" class="btn sm ghost" onclick="dismissInboxDecision(${idx})" title="Chuyển sang Da_Xu_Ly mà không sửa hồ sơ">Bỏ qua</button>
        </div>
      </div>

      <div class="grid-2" style="gap:8px">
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
          <div class="row" style="gap:6px">
            <input type="text" id="ibxYear_${idx}" value="${esc(it.year)}" placeholder="Năm học" style="width:90px" />
            <input type="text" id="ibxRetrain_${idx}" value="${esc(it.retrain)}" placeholder="Hạn ĐT lại" style="flex:1" />
            <input type="number" id="ibxCycle_${idx}" value="${it.detectedCycle || 3}" min="1" max="10" style="width:68px" title="Chu kỳ năm" />
          </div>
        </div>
      </div>

      <div class="row center between" style="flex-wrap:wrap;gap:8px">
        <label class="small muted">Người <b>không có tên</b> trong QĐ (nếu là môn mới) gắn trạng thái:
          <select id="ibxDefaultOther_${idx}" style="margin-left:6px;width:auto;padding:3px 6px">
            <option value="Chưa đào tạo">Chưa đào tạo (môn bắt buộc toàn đội)</option>
            <option value="Không đào tạo">Không đào tạo / Miễn (môn chuyên biệt)</option>
          </select>
        </label>
      </div>

      ${matchesHtml}

      <div class="row center inbox-confirm-row" style="justify-content:flex-end;gap:8px;margin-top:8px">
        <button type="button" class="btn teal" onclick="confirmInboxDecision(${idx})">✅ Xác nhận ghi vào Hồ sơ &amp; Đồng bộ Drive</button>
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

  // Đánh dấu xong trên Drive (chuyển file sang Da_Xu_Ly) + tự đồng bộ Core lên Drive
  if (isDriveBridgeConfigured() && item.id) {
    try { await callDriveBridge('markInboxDone', { fileId: item.id }); } catch (_) {}
    try { await callDriveBridge('pushCore', { payload: buildCoreSyncPayload(), alsoBackup: false }); } catch (_) {}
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
  try { localStorage.setItem(DRIVE_CFG_KEY, JSON.stringify(driveCfg)); } catch (_) {}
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
      try { localStorage.setItem(DRIVE_CFG_KEY, JSON.stringify(driveCfg)); } catch (_) {}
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
   TỰ ĐỘNG ĐỒNG BỘ LIÊN TỤC PC ↔ ĐIỆN THOẠI QUA GOOGLE DRIVE
   - Mỗi khi lưu thay đổi (Hồ sơ ĐT, Lịch trực/Chấm công, Lịch sử ĐT) → tự đẩy lên Drive sau vài giây.
   - Khi mở App / quay lại App / có mạng trở lại / định kỳ → tự kiểm tra & kéo bản mới từ thiết bị khác.
   - Nếu cả 2 thiết bị cùng sửa: gộp thông minh theo từng hồ sơ (_mtime), không ghi đè mất dữ liệu.
   ========================================================================== */
const DRIVE_AUTO_PUSH_DELAY_MS = 4000;
const DRIVE_AUTO_PULL_INTERVAL_MS = 60 * 1000;
const DRIVE_FOCUS_PULL_THROTTLE_MS = 15 * 1000;
let driveApplyingRemote = false;
let driveSyncInFlight = false;
let driveSyncQueued = false;
let driveAutoPushTimer = null;
let driveAutoPullTimer = null;
let driveAutoSyncWired = false;
let driveAutoSyncReady = false;
let driveLastPullCheckTs = 0;
let driveAutoSyncStatus = { state: 'idle', note: '' };

function isDriveAutoSyncOn() {
  return isDriveBridgeConfigured() && driveCfg.autoSync !== false;
}

function syncRecKey(r) {
  const m = typeof extractCleanMnv === 'function' ? extractCleanMnv(r && r.mnv) : String((r && r.mnv) || '').trim();
  return m || String((r && r.hoTen) || '').trim().toLowerCase();
}

function syncRecordSig(r) {
  if (!r) return '';
  const copy = { ...r };
  delete copy.avatar;
  delete copy._mtime;
  return JSON.stringify(copy);
}

function stampRecordMtimes(oldList, newList) {
  if (driveApplyingRemote || !Array.isArray(newList)) return;
  const now = Date.now();
  const oldMap = new Map((oldList || []).map(r => [syncRecKey(r), r]));
  for (const r of newList) {
    if (!r || typeof r !== 'object') continue;
    const o = oldMap.get(syncRecKey(r));
    if (!o) { if (!r._mtime) r._mtime = now; continue; }
    if (syncRecordSig(o) !== syncRecordSig(r)) r._mtime = now;
    else if (!r._mtime && o._mtime) r._mtime = o._mtime;
  }
}

function buildSchedSyncSnapshot() {
  return {
    staff: state.staff, leaves: state.leaves, config: state.config, schedDays: state.schedDays,
    cellOverrides: state.cellOverrides, noteText: state.noteText, noteEdited: state.noteEdited
  };
}

function computeSchedSyncHash() {
  try { return quickHashStr(JSON.stringify(buildSchedSyncSnapshot())); } catch (_) { return ''; }
}

function computeLocalSyncHash() {
  try {
    const light = (records || []).map(r => { const c = { ...r }; delete c.avatar; return c; });
    const hist = typeof loadTrainingUpdateHistory === 'function' ? loadTrainingUpdateHistory() : [];
    return quickHashStr(JSON.stringify({ lastSheetTitle, subjectCatalog, records: light, hist })) + '.' + computeSchedSyncHash();
  } catch (_) { return ''; }
}

function persistDriveCfg() {
  try { localStorage.setItem(DRIVE_CFG_KEY, JSON.stringify(driveCfg)); } catch (_) {}
}

function markDriveSyncBaseline(remoteUpdatedAt) {
  driveCfg.syncBaseRemoteAt = remoteUpdatedAt || driveCfg.syncBaseRemoteAt || null;
  driveCfg.syncedHash = computeLocalSyncHash();
  driveCfg.syncedSchedHash = computeSchedSyncHash();
  driveCfg.lastAutoSyncTs = Date.now();
  driveCfg.lastSyncAt = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  persistDriveCfg();
}

async function applyRemoteCorePayload(payload) {
  driveApplyingRemote = true;
  try {
    await applyCoreSyncPayload(payload);
  } finally {
    driveApplyingRemote = false;
  }
}

function isLocalDirtyVsDrive() {
  if (!driveCfg.syncedHash) return !isLocalDataEmpty();
  return computeLocalSyncHash() !== driveCfg.syncedHash;
}

/* Gộp dữ liệu khi cả 2 thiết bị cùng sửa kể từ lần đồng bộ trước */
function mergeCoreSyncPayloads(local, remote, baseIso) {
  const baseTs = baseIso ? (Date.parse(baseIso) || 0) : 0;
  const lMap = new Map((local.records || []).map(r => [syncRecKey(r), r]));
  const rMap = new Map((remote.records || []).map(r => [syncRecKey(r), r]));
  const keys = new Set([...lMap.keys(), ...rMap.keys()]);
  const mergedRecords = [];
  for (const k of keys) {
    const l = lMap.get(k);
    const r = rMap.get(k);
    if (l && r) {
      if (syncRecordSig(l) === syncRecordSig(r)) mergedRecords.push(l);
      else mergedRecords.push((r._mtime || 0) > (l._mtime || 0) ? r : l);
    } else if (r) {
      // Chỉ có trên Drive: thêm mới từ thiết bị khác (giữ) hoặc máy này đã xóa sau lần đồng bộ trước (bỏ)
      if (!baseTs || (r._mtime || 0) > baseTs) mergedRecords.push(r);
    } else if (l) {
      // Chỉ có trên máy này: mới thêm trên máy này (giữ) hoặc thiết bị khác đã xóa (bỏ)
      if (!baseTs || (l._mtime || 0) > baseTs) mergedRecords.push(l);
    }
  }
  // Giữ thứ tự gốc của máy này, hồ sơ mới từ Drive nối phía sau
  const order = new Map((local.records || []).map((r, i) => [syncRecKey(r), i]));
  mergedRecords.sort((a, b) => (order.has(syncRecKey(a)) ? order.get(syncRecKey(a)) : 1e6) - (order.has(syncRecKey(b)) ? order.get(syncRecKey(b)) : 1e6));

  // Danh mục môn học: hợp nhất theo STT (ưu tiên tên trên máy này)
  const subMap = new Map();
  (remote.subjectCatalog || []).forEach(s => subMap.set(s.stt, s));
  (local.subjectCatalog || []).forEach(s => subMap.set(s.stt, s));
  const mergedSubjects = Array.from(subMap.values()).sort((a, b) => (a.stt || 0) - (b.stt || 0));

  // Lịch trực & chấm công: máy này có sửa kể từ lần đồng bộ trước thì giữ bản máy này, ngược lại lấy bản Drive
  const localSchedChanged = !driveCfg.syncedSchedHash || computeSchedSyncHash() !== driveCfg.syncedSchedHash;
  const schedSuite = localSchedChanged ? local.schedSuite : (remote.schedSuite || local.schedSuite);

  return {
    ...remote,
    lastSheetTitle: local.lastSheetTitle || remote.lastSheetTitle,
    subjectCatalog: mergedSubjects.length ? mergedSubjects : (local.subjectCatalog || remote.subjectCatalog),
    records: mergedRecords,
    schedSuite,
    trainingUpdateHistory: remote.trainingUpdateHistory || []
  };
}

function setDriveAutoSyncStatus(st, note = '') {
  driveAutoSyncStatus = { state: st, note };
  renderDriveAutoSyncStatus();
}

function driveAutoSyncLabel() {
  if (!isDriveBridgeConfigured()) return 'Drive';
  if (driveCfg.autoSync === false) return 'Đồng bộ';
  switch (driveAutoSyncStatus.state) {
    case 'syncing': return 'Đang đồng bộ…';
    case 'pending': return 'Chờ đồng bộ ●';
    case 'offline': return 'Ngoại tuyến';
    case 'error': return 'Lỗi đồng bộ';
    case 'synced': return 'Đã đồng bộ ✓';
    default: return 'Tự đồng bộ';
  }
}

function renderDriveAutoSyncStatus() {
  const topLbl = document.getElementById('topDriveLabel');
  if (topLbl) topLbl.textContent = driveAutoSyncLabel();
  const topBtn = document.getElementById('btnTopDriveSync');
  if (topBtn) {
    topBtn.dataset.sync = driveAutoSyncStatus.state;
    topBtn.title = isDriveAutoSyncOn()
      ? `Tự động đồng bộ liên tục với Google Drive${driveCfg.lastSyncAt ? ' · lần gần nhất ' + driveCfg.lastSyncAt : ''}${driveAutoSyncStatus.note ? ' · ' + driveAutoSyncStatus.note : ''} — bấm để đồng bộ ngay`
      : 'Đồng bộ dữ liệu 2 chiều với Google Drive (hoặc mở cấu hình Drive)';
  }
  const box = document.getElementById('driveAutoSyncStatus');
  if (box) {
    if (!isDriveBridgeConfigured()) {
      box.textContent = 'Chưa kết nối Google Drive — hãy dán Web App URL & Mã PIN rồi bấm Lưu & Kiểm tra.';
    } else if (driveCfg.autoSync === false) {
      box.textContent = 'Đang TẮT tự đồng bộ — dùng nút Đẩy / Tải thủ công.';
    } else {
      const map = {
        syncing: '⏳ Đang đồng bộ với Google Drive...',
        pending: '● Có thay đổi mới — sẽ tự đẩy lên Drive sau vài giây.',
        offline: '📴 Đang ngoại tuyến — thay đổi được giữ trên máy và tự đẩy lên khi có mạng.',
        error: '⚠️ Lỗi đồng bộ — App sẽ tự thử lại.',
        synced: '✅ Đã đồng bộ với Google Drive',
        idle: '🔄 Tự đồng bộ liên tục đang BẬT'
      };
      box.textContent = `${map[driveAutoSyncStatus.state] || map.idle}${driveCfg.lastSyncAt ? ` · Lần gần nhất: ${driveCfg.lastSyncAt}` : ''}${driveAutoSyncStatus.note ? ` · ${driveAutoSyncStatus.note}` : ''}`;
    }
  }
}

function notifyDriveLocalChange(kind = '') {
  if (driveApplyingRemote || !isDriveAutoSyncOn()) return;
  if (!isLocalDirtyVsDrive()) {
    if (driveAutoSyncStatus.state === 'pending') setDriveAutoSyncStatus('synced');
    return;
  }
  driveCfg.localDirty = true;
  if (driveAutoSyncStatus.state !== 'syncing') setDriveAutoSyncStatus(navigator.onLine === false ? 'offline' : 'pending');
  if (!driveAutoSyncReady) return; // chờ lần đồng bộ khởi động hoàn tất rồi mới đẩy
  clearTimeout(driveAutoPushTimer);
  driveAutoPushTimer = setTimeout(() => runDriveSmartSync('change'), DRIVE_AUTO_PUSH_DELAY_MS);
}

async function runDriveSmartSync(reason = 'auto') {
  if (!isDriveBridgeConfigured()) return { ok: false };
  const manual = reason === 'manual' || reason === 'connect';
  if (!manual && driveCfg.autoSync === false) return { ok: false };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setDriveAutoSyncStatus('offline');
    return { ok: false };
  }
  if (driveSyncInFlight) { driveSyncQueued = true; return { ok: false, queued: true }; }
  // Thay đổi cục bộ đã được đẩy ở lượt trước → không cần gọi mạng
  if (reason === 'change' && !isLocalDirtyVsDrive()) { setDriveAutoSyncStatus('synced'); return { ok: true }; }

  driveSyncInFlight = true;
  clearTimeout(driveAutoPushTimer);
  setDriveAutoSyncStatus('syncing');
  let pulled = false, merged = false, pushed = false;
  try {
    const meta = await callDriveBridge('getMeta');
    driveLastPullCheckTs = Date.now();
    const remoteAt = meta.coreUpdatedAt || null;
    const base = driveCfg.syncBaseRemoteAt || null;
    const localDirty = isLocalDirtyVsDrive();
    const remoteChanged = !!remoteAt && remoteAt !== base;

    if (remoteChanged) {
      const coreRes = await callDriveBridge('pullCore');
      const remote = coreRes && coreRes.data;
      if (remote) {
        if (!localDirty || isLocalDataEmpty()) {
          await applyRemoteCorePayload(remote);
          markDriveSyncBaseline(remote.updatedAt || remoteAt);
          pulled = true;
        } else {
          const mergedPayload = mergeCoreSyncPayloads(buildCoreSyncPayload(), remote, base);
          await applyRemoteCorePayload(mergedPayload);
          driveCfg.syncBaseRemoteAt = remote.updatedAt || remoteAt;
          persistDriveCfg();
          merged = true;
        }
      }
      // Ảnh thẻ 3×4 mới từ thiết bị khác
      if (meta.mediaHash && meta.mediaHash !== driveCfg.lastMediaHash) {
        try {
          const mRes = await callDriveBridge('pullMedia');
          if (mRes && mRes.data) {
            driveApplyingRemote = true;
            try { await applyMediaSyncPayload(mRes.data); } finally { driveApplyingRemote = false; }
          }
        } catch (_) {}
      }
    }

    if (isLocalDirtyVsDrive() && !isLocalDataEmpty()) {
      let core = buildCoreSyncPayload();
      const today = new Date().toISOString().slice(0, 10);
      const alsoBackup = driveCfg.lastBackupDay !== today;
      let res = await callDriveBridge('pushCore', {
        payload: core,
        baseUpdatedAt: driveCfg.syncBaseRemoteAt || null,
        alsoBackup
      });
      if (res && res.conflict && res.remoteData) {
        const mergedPayload = mergeCoreSyncPayloads(core, res.remoteData, driveCfg.syncBaseRemoteAt || base);
        await applyRemoteCorePayload(mergedPayload);
        driveCfg.syncBaseRemoteAt = res.updatedAt || res.remoteData.updatedAt || null;
        persistDriveCfg();
        merged = true;
        core = buildCoreSyncPayload();
        res = await callDriveBridge('pushCore', {
          payload: core,
          baseUpdatedAt: driveCfg.syncBaseRemoteAt || null,
          alsoBackup
        });
      }
      if (alsoBackup) driveCfg.lastBackupDay = today;
      markDriveSyncBaseline((res && res.updatedAt) || core.updatedAt);
      pushed = true;
      const media = buildMediaSyncPayload();
      if (media.avatarCount > 0 && media.mediaHash !== driveCfg.lastMediaHash) {
        try {
          await callDriveBridge('pushMedia', { payload: media });
          driveCfg.lastMediaHash = media.mediaHash;
          persistDriveCfg();
        } catch (_) {}
      }
    } else if (!pulled && !merged && remoteAt && !driveCfg.syncBaseRemoteAt) {
      markDriveSyncBaseline(remoteAt);
    }

    driveCfg.localDirty = false;
    persistDriveCfg();
    const note = merged ? 'đã gộp thay đổi từ thiết bị khác' : (pulled ? 'đã nhận dữ liệu mới từ thiết bị khác' : (pushed ? 'đã đẩy thay đổi lên Drive' : ''));
    setDriveAutoSyncStatus('synced', note);
    updateDriveBadgesUi();
    if (pulled || merged) {
      markSynced(`Đã đồng bộ Drive (${driveCfg.lastSyncAt})`);
      if (typeof showToast === 'function') showToast(merged ? '🔄 Đã gộp dữ liệu mới từ thiết bị khác & đẩy lại lên Drive' : '⬇️ Đã tự cập nhật dữ liệu mới từ thiết bị khác');
      if (typeof renderDashboardTab === 'function') renderDashboardTab();
    } else if (pushed) {
      markSynced(`Đã tự đồng bộ Drive (${driveCfg.lastSyncAt})`);
    }
    if (manual && typeof showToast === 'function' && !pulled && !merged) {
      showToast(pushed ? '☁️ Đã đồng bộ lên Google Drive' : '✅ Dữ liệu đã khớp với Google Drive');
    }
    return { ok: true, pulled, merged, pushed };
  } catch (err) {
    const msg = String((err && err.message) || err);
    setDriveAutoSyncStatus(/failed to fetch|networkerror|load failed/i.test(msg) ? 'offline' : 'error', msg.slice(0, 90));
    if (manual && typeof showToast === 'function') showToast('Lỗi đồng bộ Drive: ' + msg, 'warn');
    return { ok: false, error: msg };
  } finally {
    driveSyncInFlight = false;
    if (driveSyncQueued) {
      driveSyncQueued = false;
      setTimeout(() => runDriveSmartSync('queued'), 500);
    }
  }
}

function maybePullFromDrive(force = false) {
  if (!isDriveAutoSyncOn()) return;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  if (!force && Date.now() - driveLastPullCheckTs < DRIVE_FOCUS_PULL_THROTTLE_MS) return;
  runDriveSmartSync('pull');
}

function onDriveAutoSyncToggle(el) {
  driveCfg.autoSync = !!(el && el.checked);
  persistDriveCfg();
  if (driveCfg.autoSync) {
    startDriveAutoSync();
    if (typeof showToast === 'function') showToast('🔄 Đã BẬT tự đồng bộ liên tục PC ↔ điện thoại');
  } else {
    clearInterval(driveAutoPullTimer);
    driveAutoPullTimer = null;
    clearTimeout(driveAutoPushTimer);
    setDriveAutoSyncStatus('idle');
    if (typeof showToast === 'function') showToast('Đã tắt tự đồng bộ — dùng nút Đẩy/Tải thủ công', 'warn');
  }
}

async function startDriveAutoSync() {
  renderDriveAutoSyncStatus();
  if (!isDriveAutoSyncOn()) return;

  if (!driveAutoSyncWired) {
    driveAutoSyncWired = true;
    document.addEventListener('visibilitychange', () => {
      if (!isDriveAutoSyncOn()) return;
      if (document.visibilityState === 'visible') {
        maybePullFromDrive();
      } else if (isLocalDirtyVsDrive()) {
        // Rời App / tắt màn hình → đẩy ngay thay đổi còn chờ
        runDriveSmartSync('hide');
      }
    });
    window.addEventListener('focus', () => maybePullFromDrive());
    window.addEventListener('online', () => {
      if (!isDriveAutoSyncOn()) return;
      runDriveSmartSync('online');
    });
    window.addEventListener('offline', () => {
      if (isDriveAutoSyncOn()) setDriveAutoSyncStatus('offline');
    });
    window.addEventListener('pagehide', () => {
      if (isDriveAutoSyncOn() && isLocalDirtyVsDrive()) runDriveSmartSync('hide');
    });
  }

  clearInterval(driveAutoPullTimer);
  driveAutoPullTimer = setInterval(() => maybePullFromDrive(true), DRIVE_AUTO_PULL_INTERVAL_MS);

  // Đồng bộ ngay khi mở App / bắt đầu làm việc
  await runDriveSmartSync('startup');
  driveAutoSyncReady = true;
  if (isLocalDirtyVsDrive()) notifyDriveLocalChange('startup');
}
