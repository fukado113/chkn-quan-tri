#!/usr/bin/env node
/**
 * Bộ kiểm thử tự động Bảo mật 4 lớp (AES-256-GCM, Khóa App, Recovery Key 24 ký tự,
 * Thu hồi thiết bị từ xa, Mã ghép nối 5 phút) & Khôi phục Toàn phần 4 tầng (.chknbackup + Prev fallback).
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = process.cwd();
const coreJs = fs.readFileSync(path.join(ROOT, 'js/01-core-state.js'), 'utf8');
const syncJs = fs.readFileSync(path.join(ROOT, 'js/11-drive-sync-inbox.js'), 'utf8');
const secJs = fs.readFileSync(path.join(ROOT, 'js/13-security-crypto.js'), 'utf8');
const bridgeGs = fs.readFileSync(path.join(ROOT, 'CHKN_Drive_Bridge.gs'), 'utf8');

// Kiểm tra cú pháp Bridge v2.0
new vm.Script(bridgeGs, { filename: 'CHKN_Drive_Bridge.gs' });

function createBridgeV2MockServer() {
  let coreLatest = null;
  let corePrev = null;
  let mediaFile = null;
  let tplFile = null;
  const devices = [];
  const pairingCodes = new Map();
  let rev = 1;

  const sha256 = s => crypto.createHash('sha256').update(String(s)).digest('hex');
  const extractMeta = obj => (obj && obj.__chknEnc && obj.meta) ? { encrypted: true, ...obj.meta } : (obj || {});

  return {
    get coreLatest() { return coreLatest; },
    set coreLatest(v) { coreLatest = v; },
    get corePrev() { return corePrev; },
    get tplFile() { return tplFile; },
    get devices() { return devices; },
    async handleFetch(_url, reqOpts) {
      const body = JSON.parse(reqOpts.body);
      const res = obj => ({ text: async () => JSON.stringify(obj) });

      if (body.action === 'redeemPairingCode') {
        const code = String(body.pairingCode || '').toUpperCase();
        if (!pairingCodes.has(code)) {
          return res({ ok: false, code: 'INVALID_PAIRING_CODE', error: 'Mã ghép nối sai hoặc hết hạn.' });
        }
        pairingCodes.delete(code);
        const token = 'chkndev_' + crypto.randomBytes(12).toString('hex');
        const entry = {
          id: 'd_' + devices.length,
          deviceId: body.deviceId,
          deviceLabel: body.deviceLabel || 'Máy mới',
          tokenHash: sha256(token),
          lastSeenAt: new Date().toISOString(),
          revoked: false
        };
        devices.push(entry);
        return res({ ok: true, bridgeVersion: '2.0', deviceToken: token, device: entry });
      }

      // Auth check
      if (body.deviceToken) {
        const hit = devices.find(d => d.tokenHash === sha256(body.deviceToken));
        if (!hit) return res({ ok: false, code: 'INVALID_TOKEN', error: 'Token không hợp lệ.' });
        if (hit.revoked) return res({ ok: false, code: 'DEVICE_REVOKED', error: 'Thiết bị đã bị thu hồi.' });
      } else if (body.pin !== 'CHKN2026') {
        return res({ ok: false, code: 'INVALID_PIN', error: 'Sai PIN.' });
      }

      if (body.action === 'registerDevice') {
        const token = 'chkndev_' + crypto.randomBytes(12).toString('hex');
        const entry = {
          id: 'd_' + devices.length,
          deviceId: body.deviceId,
          deviceLabel: body.deviceLabel || 'PC chính',
          tokenHash: sha256(token),
          lastSeenAt: new Date().toISOString(),
          revoked: false
        };
        devices.push(entry);
        return res({ ok: true, bridgeVersion: '2.0', deviceToken: token, device: entry });
      }
      if (body.action === 'createPairingCode') {
        const code = 'K8P4M2';
        pairingCodes.set(code, { ts: Date.now() });
        return res({ ok: true, code, expiresInSec: 300 });
      }
      if (body.action === 'revokeDevice') {
        const hit = devices.find(d => d.deviceId === body.targetDeviceId);
        if (!hit) return res({ ok: false, error: 'Not found' });
        hit.revoked = true;
        return res({ ok: true, revokedDevice: hit.deviceLabel });
      }
      if (body.action === 'getMeta') {
        const cm = extractMeta(coreLatest);
        const mm = extractMeta(mediaFile);
        const tm = extractMeta(tplFile);
        return res({
          ok: true,
          bridgeVersion: '2.0',
          encrypted: !!cm.encrypted,
          coreUpdatedAt: cm.updatedAt || null,
          coreHash: cm.coreHash || null,
          deviceLabel: cm.deviceLabel || '',
          mediaHash: mm.mediaHash || null,
          templateHash: tm.templateHash || null,
          templateName: tm.templateName || '',
          hasPrevCore: !!corePrev,
          pendingInboxCount: 0
        });
      }
      if (body.action === 'pullCore') return res({ ok: true, data: coreLatest ? JSON.parse(JSON.stringify(coreLatest)) : null });
      if (body.action === 'pullCorePrev') return res({ ok: true, data: corePrev ? JSON.parse(JSON.stringify(corePrev)) : null });
      if (body.action === 'pushCore') {
        if (coreLatest) corePrev = JSON.parse(JSON.stringify(coreLatest));
        const saved = JSON.parse(JSON.stringify(body.payload));
        const ts = `2026-11-29T08:00:${String(rev++).padStart(2, '0')}.000Z`;
        if (saved.__chknEnc && saved.meta) saved.meta.updatedAt = ts;
        else saved.updatedAt = ts;
        coreLatest = saved;
        return res({ ok: true, updatedAt: ts });
      }
      if (body.action === 'pullMedia') return res({ ok: true, data: mediaFile ? JSON.parse(JSON.stringify(mediaFile)) : null });
      if (body.action === 'pushMedia') {
        mediaFile = JSON.parse(JSON.stringify(body.payload));
        return res({ ok: true, updatedAt: new Date().toISOString() });
      }
      if (body.action === 'pullTemplate') return res({ ok: true, data: tplFile ? JSON.parse(JSON.stringify(tplFile)) : null });
      if (body.action === 'pushTemplate') {
        tplFile = JSON.parse(JSON.stringify(body.payload));
        return res({ ok: true, updatedAt: new Date().toISOString() });
      }
      return res({ ok: false, error: 'Unknown action: ' + body.action });
    }
  };
}

function createSecureDevice(name, server, opts = {}) {
  const storage = new Map();
  if (opts.initialDriveCfg) storage.set('chkn_drive_bridge_cfg_v1', JSON.stringify(opts.initialDriveCfg));

  const elements = new Map();
  const makeEl = id => {
    const cls = new Set();
    const el = {
      id, value: '', checked: true, hidden: true, disabled: false,
      textContent: '', innerHTML: '', title: '', style: {}, className: '',
      classList: { add: (...a) => a.forEach(x => cls.add(x)), remove: (...a) => a.forEach(x => cls.delete(x)), contains: x => cls.has(x) },
      focus() {}, select() {}, setAttribute() {}, addEventListener() {}
    };
    elements.set(id, el);
    return el;
  };
  [
    'securityLockOverlay', 'secLockSubtitle', 'secLockError', 'inpSecUnlockPass', 'secLockRecoveryWrap',
    'btnSecLockWipe', 'secVaultBadge', 'btnQuickLock', 'secSetupBox', 'secActiveBox',
    'selSecIdleMinutes', 'chkSecEncryptDrive', 'btnTopDriveSync', 'topDriveLabel', 'driveConnBadge',
    'driveStatusBanner', 'driveAutoSyncStatusText', 'driveConflictBanner', 'driveConflictModal',
    'inpRedeemPairBundle', 'secPairingCodeBox', 'secDevicesList', 'secAuditLogList'
  ].forEach(makeEl);

  const sandbox = {
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    Blob, Date, Math, JSON, Map, Set, Array, Object, String, Number, Boolean, RegExp, Error, Promise,
    Uint8Array, ArrayBuffer, TextEncoder, TextDecoder, btoa, atob, encodeURIComponent,
    crypto: crypto.webcrypto,
    localStorage: {
      getItem: k => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: k => storage.delete(k),
      clear: () => storage.clear()
    },
    sessionStorage: { clear() {} },
    navigator: { userAgent: opts.userAgent || 'Mozilla/5.0 Chrome/130.0', onLine: true },
    document: {
      documentElement: { setAttribute() {}, removeAttribute() {} },
      visibilityState: 'visible',
      querySelector: s => (s && s.startsWith('#') ? elements.get(s.slice(1)) || null : null),
      querySelectorAll: () => [],
      getElementById: id => elements.get(id) || null,
      addEventListener() {}
    },
    window: { addEventListener() {}, matchMedia: () => ({ matches: false }) },
    fetch: (url, reqOpts) => server.handleFetch(url, reqOpts),
    alert: () => {},
    confirm: () => true,
    records: opts.initialRecords ? JSON.parse(JSON.stringify(opts.initialRecords)) : [],
    subjectCatalog: [{ stt: 1, name: 'Lý thuyết chữa cháy', cycle: 3 }],
    lastSheetTitle: 'BẢNG TỔNG HỢP CHKN',
    lastScannedPages: [],
    extractCleanMnv: v => String(v || '').trim(),
    loadTrainingUpdateHistory: () => [],
    mergeTrainingUpdateHistory: () => {},
    syncControlsFromState: () => {},
    renderAll: () => {},
    renderDashboardTab: () => {},
    renderStorageTierStats: () => {},
    markSynced: () => {},
    switchTab: () => {},
    showToast: () => {},
    saveAllToDB: async (list, saveOpts = {}) => {
      const fromRemote = !!(saveOpts && saveOpts.silentSync) || sandbox.isApplyingRemoteDriveSync();
      sandbox.records = JSON.parse(JSON.stringify(list));
      if (!fromRemote) sandbox.notifyLocalDataChanged('records');
    },
    tryRegisterTemplateBuffer: async (tplName, buf, _silent, saveOpts = {}) => {
      const fromRemote = !!(saveOpts && saveOpts.silentSync) || sandbox.isApplyingRemoteDriveSync();
      ctx.__api.state.template.name = tplName;
      ctx.__api.state.template.buf = buf;
      if (!fromRemote) sandbox.notifyLocalDataChanged('template');
      return true;
    }
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(coreJs, ctx, { filename: 'js/01-core-state.js' });
  vm.runInContext(syncJs, ctx, { filename: 'js/11-drive-sync-inbox.js' });
  vm.runInContext(secJs, ctx, { filename: 'js/13-security-crypto.js' });

  vm.runInContext(`
    globalThis.__api = {
      get state() { return state; },
      get driveCfg() { return driveCfg; },
      get secCfg() { return secCfg; },
      get activeDekBytes() { return activeDekBytes; },
      get secIdleTimer() { return secIdleTimer; },
      get driveAutoPushTimer() { return driveAutoPushTimer; },
      get driveContinuousPollTimer() { return driveContinuousPollTimer; }
    };
  `, ctx);

  if (opts.initialStaff) ctx.__api.state.staff = JSON.parse(JSON.stringify(opts.initialStaff));
  if (opts.initialTemplate) {
    ctx.__api.state.template.name = opts.initialTemplate.name;
    ctx.__api.state.template.buf = opts.initialTemplate.buf;
  }
  ctx.loadSecurityConfig();
  ctx.loadDriveConfig();
  ctx.setDriveAppDataReady(true);

  return {
    name, ctx, api: ctx.__api, elements, storage,
    cleanup: () => {
      if (ctx.__api.secIdleTimer) clearInterval(ctx.__api.secIdleTimer);
      if (ctx.__api.driveAutoPushTimer) clearTimeout(ctx.__api.driveAutoPushTimer);
      if (ctx.__api.driveContinuousPollTimer) clearInterval(ctx.__api.driveContinuousPollTimer);
    }
  };
}

const URL = 'https://script.google.com/macros/s/AKfycbTestBridgeV2/exec';

async function run() {
  const passed = [];
  const fakeXlsxBuf = new TextEncoder().encode('PK\x03\x04FAKE_UNIT_TEMPLATE_XLSX_BYTES_2026').buffer;

  // TEST 1: AES-256-GCM E2E Encryption + Zero Plaintext Leak + Tamper Rejection + 24-char Recovery Key
  {
    const server = createBridgeV2MockServer();
    const pc = createSecureDevice('PC', server, {
      initialDriveCfg: { url: URL, pin: 'CHKN2026', autoSync: true },
      initialRecords: [{ mnv: '000101', hoTen: 'Nguyễn Văn Bảo Mật', cccd: '001090123456', avatar: 'data:image/png;base64,AAAA' }],
      initialStaff: [{ id: 1, name: 'Nguyễn Văn Bảo Mật', team: 1 }],
      initialTemplate: { name: 'Mau_Cham_Cong_DonVi.xlsx', buf: fakeXlsxBuf }
    });

    const { recoveryKey } = await pc.ctx.setupSecurityVault('MatKhauSieuManh2026', { kdfIter: 100000 });
    assert.equal(recoveryKey.split('-').length, 6, 'Recovery key must be 6 groups of 4 chars (24 chars total)');

    const pushed = await pc.ctx.pushAllToDrive(true, { silent: true });
    assert.equal(pushed, true);

    // Verify zero sensitive plaintext on Drive!
    const rawDriveStr = JSON.stringify(server.coreLatest);
    assert.equal(server.coreLatest.__chknEnc, 'aes-gcm-v1');
    assert.ok(!rawDriveStr.includes('001090123456'), 'CCCD MUST NOT appear in plaintext on Google Drive');
    assert.ok(!rawDriveStr.includes('Nguyễn Văn Bảo Mật'), 'Employee name MUST NOT appear in plaintext on Google Drive');
    assert.ok(server.tplFile && server.tplFile.__chknEnc === 'aes-gcm-v1', 'Unit Excel Template must also be encrypted on Drive');

    // Tamper check
    const tampered = JSON.parse(JSON.stringify(server.coreLatest));
    tampered.sha256 = '0'.repeat(64);
    await assert.rejects(() => pc.ctx.decryptPayloadEnvelope(tampered), err => err.code === 'CHECKSUM_MISMATCH');

    // Lock app -> wrong password rejected -> 24-char Recovery Key restores access & decrypts Drive data!
    pc.ctx.lockAppNow('manual');
    assert.equal(pc.ctx.isAppSecurityLocked(), true);
    await assert.rejects(() => pc.ctx.unlockSecurityVault('SaiMatKhau'), /Sai mật khẩu/);

    await pc.ctx.recoverSecurityVaultWithKey(recoveryKey, 'MatKhauMoi2027');
    assert.equal(pc.ctx.isAppSecurityLocked(), false);
    const decrypted = await pc.ctx.decryptPayloadEnvelope(server.coreLatest);
    assert.equal(decrypted.records[0].cccd, '001090123456');

    pc.cleanup();
    passed.push('Test 1: AES-256-GCM E2E encryption, zero plaintext leak, SHA-256 tamper guard & 24-char Recovery Key');
  }

  // TEST 2: New Blank Phone Pairs via 1-Time 5-Min Code -> Unlocks -> Restores 100% 4 Tiers (Core + Avatar + Unit Template .xlsx)
  {
    const server = createBridgeV2MockServer();
    const pc = createSecureDevice('PC', server, {
      initialDriveCfg: { url: URL, pin: 'CHKN2026', autoSync: true },
      initialRecords: [{ mnv: '000202', hoTen: 'Trần Văn Hùng', cccd: '034092888999', avatar: 'data:image/png;base64,BBBB' }],
      initialStaff: [{ id: 1, name: 'Trần Văn Hùng', team: 2 }],
      initialTemplate: { name: 'Mau_DonVi_T11.xlsx', buf: fakeXlsxBuf }
    });
    await pc.ctx.registerCurrentDeviceToken();
    await pc.ctx.setupSecurityVault('PassCHKN2026!', { kdfIter: 100000 });
    await pc.ctx.pushAllToDrive(true, { silent: true });

    // PC generates 1-time pairing code
    const pairRes = await pc.ctx.callDriveBridge('createPairingCode');
    assert.ok(pairRes.code);

    // Blank Phone redeems pairing bundle
    const phone = createSecureDevice('Phone', server, {
      userAgent: 'Mozilla/5.0 (Linux; Android 14)',
      initialRecords: [],
      initialStaff: []
    });
    phone.elements.get('inpRedeemPairBundle').value = `CHKN-PAIR:${pairRes.code}|${URL}`;
    await phone.ctx.redeemDevicePairingUi();

    // Phone got deviceToken (no raw PIN!) and hit NEED_PASSPHRASE
    assert.ok(phone.api.driveCfg.deviceToken.startsWith('chkndev_'), 'Phone should receive unique deviceToken');
    assert.equal(phone.api.driveCfg.pin, '', 'Phone must NOT store raw SECRET_PIN');
    assert.equal(phone.elements.get('securityLockOverlay').hidden, false, 'Phone must prompt for Master Passphrase to decrypt');

    // User enters Master Passphrase on Phone -> unlocks & pulls all 4 tiers!
    phone.elements.get('inpSecUnlockPass').value = 'PassCHKN2026!';
    await phone.ctx.handleUnlockSubmit();
    // Wait for triggered syncWithDriveAuto
    await phone.ctx.syncWithDriveAuto('startup');

    assert.equal(phone.ctx.records.length, 1);
    assert.equal(phone.ctx.records[0].cccd, '034092888999');
    assert.equal(phone.ctx.records[0].avatar, 'data:image/png;base64,BBBB', 'Tier 2 Avatar must restore');
    assert.equal(phone.api.state.template.name, 'Mau_DonVi_T11.xlsx', 'Tier 3 Unit Excel Template must restore on new device');
    assert.ok(phone.api.state.template.buf.byteLength > 10);

    // TEST 3: Lost Phone Remote Revocation -> Phone immediately blocked & locked!
    await pc.ctx.callDriveBridge('revokeDevice', { targetDeviceId: phone.api.driveCfg.deviceId });
    const revSync = await phone.ctx.syncWithDriveAuto('poll');
    assert.equal(revSync.status, 'revoked', 'Revoked phone must be blocked immediately');
    assert.equal(phone.api.driveCfg.deviceToken, '', 'Revoked token must be cleared');
    assert.equal(phone.ctx.isAppSecurityLocked(), true, 'Revoked phone must auto-lock immediately');

    pc.cleanup();
    phone.cleanup();
    passed.push('Test 2 & 3: 1-time Pairing Code, 4-tier encrypted restore (Core + Avatar + Template .xlsx) & Remote Revocation');
  }

  // TEST 4: Corrupt CHKN_Core_Latest.json auto-falls back to CHKN_Core_Prev.json
  {
    const server = createBridgeV2MockServer();
    const pc = createSecureDevice('PC', server, {
      initialDriveCfg: { url: URL, pin: 'CHKN2026', autoSync: true },
      initialRecords: [{ mnv: '000303', hoTen: 'Lê Văn An' }],
      initialStaff: [{ id: 1, name: 'Lê Văn An', team: 3 }]
    });
    await pc.ctx.setupSecurityVault('PassSafe2026', { kdfIter: 100000 });
    await pc.ctx.pushAllToDrive(false, { silent: true }); // rev 1
    pc.ctx.records[0].hoTen = 'Lê Văn An (Bản 2)';
    await pc.ctx.pushAllToDrive(false, { silent: true }); // rev 2 -> rev 1 saved to CHKN_Core_Prev

    // Corrupt Latest ciphertext on Drive!
    server.coreLatest.ct = 'CORRUPTED_BASE64_BYTES!!!';

    const pulled = await pc.ctx.pullCoreWithPrevFallback();
    assert.equal(pulled.fromPrev, true, 'Must auto-fallback to CHKN_Core_Prev.json when Latest is corrupt');
    assert.equal(pulled.data.records[0].hoTen, 'Lê Văn An');

    pc.cleanup();
    passed.push('Test 4: Corrupt Latest auto-fallback to CHKN_Core_Prev.json');
  }

  // TEST 5: Full .chknbackup Encrypted Disaster Recovery Kit (Offline Restore on Blank Device)
  {
    const server = createBridgeV2MockServer();
    const pc = createSecureDevice('PC', server, {
      initialDriveCfg: { url: URL, pin: 'CHKN2026', autoSync: true },
      initialRecords: [{ mnv: '000404', hoTen: 'Phạm Minh Tuấn', avatar: 'data:image/png;base64,CCCC' }],
      initialStaff: [{ id: 1, name: 'Phạm Minh Tuấn', team: 4 }],
      initialTemplate: { name: 'Mau_Chuan_2026.xlsx', buf: fakeXlsxBuf }
    });
    const { recoveryKey } = await pc.ctx.setupSecurityVault('KitPass2026!', { kdfIter: 100000 });
    const kit = await pc.ctx.exportFullRecoveryKit({ returnPayloadOnly: true });
    assert.equal(kit.payload.__chknEnc, 'aes-gcm-v1', 'Recovery kit must be encrypted when vault is enabled');

    // Completely blank offline device restores using Recovery Key!
    const blankPc = createSecureDevice('BlankPC', server, { initialRecords: [], initialStaff: [] });
    const res = await blankPc.ctx.importFullRecoveryKitObject(kit.payload, { recoveryKey });
    assert.equal(res.ok, true);
    assert.equal(blankPc.ctx.records[0].hoTen, 'Phạm Minh Tuấn');
    assert.equal(blankPc.ctx.records[0].avatar, 'data:image/png;base64,CCCC');
    assert.equal(blankPc.api.state.template.name, 'Mau_Chuan_2026.xlsx');

    pc.cleanup();
    blankPc.cleanup();
    passed.push('Test 5: Full encrypted .chknbackup Disaster Recovery Kit (Core + Avatar + Template .xlsx) via Recovery Key');
  }

  for (const line of passed) console.log('✅', line);
  console.log(`\n🔐 Tất cả ${passed.length}/${passed.length} kịch bản kiểm thử Bảo mật 4 lớp & Khôi phục Toàn phần đều ĐẠT!`);
}

run().catch(err => {
  console.error('❌ Test Bảo mật & Khôi phục thất bại:', err);
  process.exit(1);
});
