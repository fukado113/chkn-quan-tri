#!/usr/bin/env node
/**
 * Bộ kiểm thử tự động máy trạng thái Tự đồng bộ 2 chiều Google Drive (PC ↔ Điện thoại).
 * Chạy trực tiếp trên mã nguồn thật: js/01-core-state.js, js/11-drive-sync-inbox.js, CHKN_Drive_Bridge.gs.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = process.cwd();
const coreJs = fs.readFileSync(path.join(ROOT, 'js/01-core-state.js'), 'utf8');
const syncJs = fs.readFileSync(path.join(ROOT, 'js/11-drive-sync-inbox.js'), 'utf8');
const bridgeGs = fs.readFileSync(path.join(ROOT, 'CHKN_Drive_Bridge.gs'), 'utf8');

// Kiểm tra cú pháp CHKN_Drive_Bridge.gs
new vm.Script(bridgeGs, { filename: 'CHKN_Drive_Bridge.gs' });

function createMockDriveServer(opts = {}) {
  let coreFile = opts.initialCore ? JSON.parse(JSON.stringify(opts.initialCore)) : null;
  let mediaFile = opts.initialMedia ? JSON.parse(JSON.stringify(opts.initialMedia)) : null;
  const backups = [];
  const calls = [];
  let revCounter = 1;
  let forceNextPushConflict = false;
  let onPushCoreHook = null;

  return {
    get coreFile() { return coreFile; },
    set coreFile(v) { coreFile = v ? JSON.parse(JSON.stringify(v)) : null; },
    get backups() { return backups; },
    get calls() { return calls; },
    setForceNextPushConflict(v) { forceNextPushConflict = v; },
    setOnPushCoreHook(fn) { onPushCoreHook = fn; },
    async handleFetch(url, reqOpts) {
      const body = JSON.parse(reqOpts.body);
      calls.push({ action: body.action, alsoBackup: body.alsoBackup, expectedUpdatedAt: body.expectedUpdatedAt, force: body.force });
      const respond = obj => ({ text: async () => JSON.stringify(obj) });

      if (body.action === 'getMeta') {
        return respond({
          ok: true,
          bridgeVersion: '1.3',
          coreUpdatedAt: coreFile ? coreFile.updatedAt : null,
          coreHash: coreFile ? coreFile.coreHash : null,
          deviceLabel: coreFile ? (coreFile.deviceLabel || '') : '',
          mediaHash: mediaFile ? mediaFile.mediaHash : null,
          pendingInboxCount: 0
        });
      }
      if (body.action === 'pullCore') {
        return respond({ ok: true, data: coreFile ? JSON.parse(JSON.stringify(coreFile)) : null });
      }
      if (body.action === 'pushCore') {
        if (onPushCoreHook) {
          const hook = onPushCoreHook;
          onPushCoreHook = null;
          await hook(body);
        }
        if (forceNextPushConflict) {
          forceNextPushConflict = false;
          return respond({
            ok: false,
            code: 'CONFLICT',
            error: 'Google Drive đã có bản cập nhật mới hơn từ thiết bị khác.',
            remoteUpdatedAt: coreFile ? coreFile.updatedAt : '2026-11-28T12:00:00.000Z',
            remoteDeviceLabel: (coreFile && coreFile.deviceLabel) || 'PC (Chrome)'
          });
        }
        if (body.expectedUpdatedAt && !body.force && coreFile && coreFile.updatedAt !== body.expectedUpdatedAt) {
          return respond({
            ok: false,
            code: 'CONFLICT',
            error: 'Google Drive đã có bản cập nhật mới hơn từ thiết bị khác.',
            remoteUpdatedAt: coreFile.updatedAt,
            remoteDeviceLabel: coreFile.deviceLabel || ''
          });
        }
        const saved = JSON.parse(JSON.stringify(body.payload));
        saved.updatedAt = `2026-11-28T10:00:${String(revCounter++).padStart(2, '0')}.000Z`;
        coreFile = saved;
        let backupName = '';
        if (body.alsoBackup) {
          backupName = `Backup_CHKN_2026-11-28_${backups.length + 1}.json`;
          backups.push({ name: backupName, data: JSON.parse(JSON.stringify(saved)) });
        }
        return respond({ ok: true, updatedAt: saved.updatedAt, backupName });
      }
      if (body.action === 'createBackup') {
        const name = `Backup_CHKN_conflict_${backups.length + 1}.json`;
        backups.push({ name, data: JSON.parse(JSON.stringify(body.payload || coreFile)) });
        return respond({ ok: true, name });
      }
      if (body.action === 'pullMedia') {
        return respond({ ok: true, data: mediaFile ? JSON.parse(JSON.stringify(mediaFile)) : null });
      }
      if (body.action === 'pushMedia') {
        mediaFile = JSON.parse(JSON.stringify(body.payload));
        return respond({ ok: true, updatedAt: new Date().toISOString(), mediaHash: mediaFile.mediaHash });
      }
      return respond({ ok: false, error: 'Unknown action: ' + body.action });
    }
  };
}

function createDeviceSandbox(name, server, opts = {}) {
  const storage = new Map();
  if (opts.initialDriveCfg) {
    storage.set('chkn_drive_bridge_cfg_v1', JSON.stringify(opts.initialDriveCfg));
  }
  const elements = new Map();
  const makeEl = id => {
    const cls = new Set();
    const el = {
      id,
      value: '',
      checked: false,
      hidden: id === 'modalWrap' || id === 'driveConflictBanner',
      disabled: false,
      textContent: '',
      innerHTML: '',
      title: '',
      style: {},
      className: '',
      classList: {
        add: (...a) => a.forEach(x => cls.add(x)),
        remove: (...a) => a.forEach(x => cls.delete(x)),
        contains: x => cls.has(x)
      },
      setAttribute() {},
      addEventListener() {}
    };
    elements.set(id, el);
    return el;
  };

  [
    'inpDriveBridgeUrl', 'inpDriveBridgePin', 'chkDriveAutoSync', 'chkDriveAutoCheckInbox',
    'chkDriveAutoApplyInbox', 'btnTopDriveSync', 'topDriveLabel', 'driveConnBadge',
    'dkpiDrive', 'dkpiDriveSub', 'driveAutoSyncStatusText', 'driveConflictBanner',
    'driveStatusBanner', 'driveConflictModal', 'driveConflictDesc', 'driveConflictRemoteInfo',
    'driveConflictLocalInfo', 'btnConflictPull', 'btnConflictPush',
    'editModal', 'modalWrap', 'staffEditModal', 'staffSwapModal'
  ].forEach(makeEl);

  const toasts = [];
  let online = opts.online !== false;
  let visibilityState = 'visible';

  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Blob,
    Date,
    Math,
    JSON,
    Map,
    Set,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    Promise,
    encodeURIComponent,
    localStorage: {
      getItem: k => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: k => storage.delete(k)
    },
    navigator: {
      userAgent: opts.userAgent || 'Mozilla/5.0 Chrome/130.0',
      get onLine() { return online; }
    },
    document: {
      documentElement: { setAttribute() {}, removeAttribute() {} },
      get visibilityState() { return visibilityState; },
      querySelector: s => (s && s.startsWith('#') ? elements.get(s.slice(1)) || null : null),
      querySelectorAll: () => [],
      getElementById: id => elements.get(id) || null,
      addEventListener() {}
    },
    window: {
      addEventListener() {},
      matchMedia: () => ({ matches: false })
    },
    fetch: (url, reqOpts) => server.handleFetch(url, reqOpts),
    alert: () => {},
    confirm: () => true,
    // Shared globals from other modules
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
    markSynced: () => {},
    switchTab: () => {},
    showToast: (msg, type = 'ok') => toasts.push({ msg, type }),
    saveAllToDB: async (list, saveOpts = {}) => {
      const fromRemote = !!(saveOpts && saveOpts.silentSync) || sandbox.isApplyingRemoteDriveSync();
      sandbox.records = JSON.parse(JSON.stringify(list));
      if (!fromRemote) sandbox.notifyLocalDataChanged('records');
    }
  };
  sandbox.window.indexedDB = null;

  const ctx = vm.createContext(sandbox);
  vm.runInContext(coreJs, ctx, { filename: 'js/01-core-state.js' });
  vm.runInContext(syncJs, ctx, { filename: 'js/11-drive-sync-inbox.js' });

  // Override showToast after 01-core-state defines it so we capture calls
  ctx.showToast = (msg, type = 'ok') => toasts.push({ msg, type });

  // Expose lexical bindings (const/let) from VM declarative env to test harness
  vm.runInContext(`
    globalThis.__testApi = {
      get state() { return state; },
      get driveCfg() { return driveCfg; },
      get drivePendingConflict() { return drivePendingConflict; },
      get driveSyncVisualState() { return driveSyncVisualState; },
      get driveAutoPushTimer() { return driveAutoPushTimer; },
      get driveContinuousPollTimer() { return driveContinuousPollTimer; },
      get driveModalWatchTimer() { return driveModalWatchTimer; },
      get driveAutoScanTimer() { return driveAutoScanTimer; }
    };
  `, ctx);

  if (opts.initialStaff) {
    ctx.__testApi.state.staff = JSON.parse(JSON.stringify(opts.initialStaff));
  }
  ctx.loadDriveConfig();
  ctx.setDriveAppDataReady(true);

  const api = ctx.__testApi;
  return {
    name,
    ctx,
    api,
    storage,
    elements,
    toasts,
    setOnline: v => { online = v; },
    setVisibility: v => { visibilityState = v; },
    cleanup: () => {
      if (api.driveAutoPushTimer) clearTimeout(api.driveAutoPushTimer);
      if (api.driveContinuousPollTimer) clearInterval(api.driveContinuousPollTimer);
      if (api.driveModalWatchTimer) clearInterval(api.driveModalWatchTimer);
      if (api.driveAutoScanTimer) clearInterval(api.driveAutoScanTimer);
    }
  };
}

const BRIDGE_CFG = {
  url: 'https://script.google.com/macros/s/AKfycbTestBridgeId/exec',
  pin: 'CHKN2026',
  autoSync: true
};

async function runTests() {
  const passed = [];

  // TEST 1: Empty Phone opens app -> auto-pulls PC's data from Drive without pushing empty
  {
    const server = createMockDriveServer();
    const pc = createDeviceSandbox('PC', server, {
      initialDriveCfg: { ...BRIDGE_CFG, deviceLabel: 'Máy tính PC (Chrome)' },
      initialRecords: [{ mnv: '000101', hoTen: 'Nguyễn Văn A' }],
      initialStaff: [{ id: 1, name: 'Nguyễn Văn A', team: 1 }]
    });
    const phone = createDeviceSandbox('Phone', server, {
      initialDriveCfg: { ...BRIDGE_CFG, deviceLabel: 'Điện thoại Android' },
      initialRecords: [],
      initialStaff: []
    });

    const pcRes = await pc.ctx.syncWithDriveAuto('startup');
    assert.equal(pcRes.action, 'pushed', 'PC should push initial data to empty Drive');
    assert.equal(server.backups.length, 1, 'First push of the day should create 1 daily backup');

    const phoneRes = await phone.ctx.syncWithDriveAuto('startup');
    assert.equal(phoneRes.action, 'pulled', 'Empty phone should auto-pull from Drive on startup');
    assert.equal(phone.ctx.records.length, 1);
    assert.equal(phone.ctx.records[0].hoTen, 'Nguyễn Văn A');
    assert.equal(phone.api.state.staff.length, 1);
    assert.equal(phone.api.driveCfg.pendingLocalSync, false, 'Pulling must NOT set pendingLocalSync (no echo loop)');

    pc.cleanup();
    phone.cleanup();
    passed.push('Test 1: Empty phone auto-pulls on startup + no echo loop');
  }

  // TEST 2: PC edits -> auto-push marks synced, Phone resumes -> auto-pulls & no bounce-back push
  {
    const server = createMockDriveServer();
    const pc = createDeviceSandbox('PC', server, {
      initialDriveCfg: { ...BRIDGE_CFG, deviceLabel: 'Máy tính PC (Chrome)' },
      initialRecords: [{ mnv: '000101', hoTen: 'Nguyễn Văn A' }],
      initialStaff: [{ id: 1, name: 'Nguyễn Văn A', team: 1 }]
    });
    const phone = createDeviceSandbox('Phone', server, {
      initialDriveCfg: { ...BRIDGE_CFG, deviceLabel: 'Điện thoại Android' },
      initialRecords: [],
      initialStaff: []
    });

    await pc.ctx.syncWithDriveAuto('startup');
    await phone.ctx.syncWithDriveAuto('startup');

    // PC modifies note and calls saveState()
    pc.api.state.noteText = 'Ca trực đã cập nhật từ PC';
    pc.ctx.saveState({ immediate: true });
    assert.equal(pc.api.driveCfg.pendingLocalSync, true, 'Local saveState must mark pendingLocalSync');

    const push2 = await pc.ctx.syncWithDriveAuto('local-change');
    assert.equal(push2.action, 'pushed');
    assert.equal(pc.api.driveCfg.pendingLocalSync, false);
    assert.equal(server.backups.length, 1, 'Second push same day must NOT spam duplicate backups');

    const callsBeforePull = server.calls.length;
    const phonePull = await phone.ctx.syncWithDriveAuto('resume');
    assert.equal(phonePull.action, 'pulled', 'Phone should auto-pull PC edit on resume');
    assert.equal(phone.api.state.noteText, 'Ca trực đã cập nhật từ PC');
    assert.equal(phone.api.driveCfg.pendingLocalSync, false, 'Phone must stay clean after applying remote state');

    // Wait 200ms to confirm no delayed saveState timer causes an echo loop
    await new Promise(r => setTimeout(r, 200));
    assert.equal(phone.api.driveCfg.pendingLocalSync, false, 'Delayed timer must not set pendingLocalSync');
    const callsAfterPull = server.calls.slice(callsBeforePull).map(c => c.action);
    assert.ok(!callsAfterPull.includes('pushCore'), 'Phone pull must never echo pushCore');

    pc.cleanup();
    phone.cleanup();
    passed.push('Test 2: PC edit auto-pushes, Phone auto-pulls on resume, zero echo loop');
  }

  // TEST 3: Concurrent edit during in-flight push is NOT lost (localEditSeq guard)
  {
    const server = createMockDriveServer();
    const pc = createDeviceSandbox('PC', server, {
      initialDriveCfg: { ...BRIDGE_CFG, deviceLabel: 'Máy tính PC' },
      initialRecords: [{ mnv: '000101', hoTen: 'Ban đầu' }],
      initialStaff: [{ id: 1, name: 'Ban đầu', team: 1 }]
    });
    await pc.ctx.syncWithDriveAuto('startup');

    pc.api.state.noteText = 'Sửa lần 1';
    pc.ctx.saveState({ immediate: true });

    // While push #1 is in flight, user makes edit #2!
    server.setOnPushCoreHook(async () => {
      pc.api.state.noteText = 'Sửa lần 2 trong lúc đang đẩy';
      pc.ctx.saveState({ immediate: true });
    });

    const res1 = await pc.ctx.syncWithDriveAuto('local-change');
    assert.equal(res1.action, 'pushed');
    assert.equal(pc.api.driveCfg.pendingLocalSync, true, 'Edit made during in-flight push MUST remain pending!');
    assert.equal(server.coreFile.schedSuite.noteText, 'Sửa lần 1');

    // Follow-up push sends edit #2
    const res2 = await pc.ctx.syncWithDriveAuto('follow-up');
    assert.equal(res2.action, 'pushed');
    assert.equal(server.coreFile.schedSuite.noteText, 'Sửa lần 2 trong lúc đang đẩy');
    assert.equal(pc.api.driveCfg.pendingLocalSync, false);

    pc.cleanup();
    passed.push('Test 3: Edit made mid-push is preserved and synced on follow-up');
  }

  // TEST 4: First-time upgrade migration (lastRemoteCoreUpdatedAt === '')
  {
    const server = createMockDriveServer();
    const pc = createDeviceSandbox('PC', server, {
      initialDriveCfg: { ...BRIDGE_CFG, deviceLabel: 'PC' },
      initialRecords: [{ mnv: '000101', hoTen: 'Nguyễn Văn A' }],
      initialStaff: [{ id: 1, name: 'Nguyễn Văn A', team: 1 }]
    });
    await pc.ctx.syncWithDriveAuto('startup');

    // 4a: Phone upgraded from old version with IDENTICAL local data (no lastRemoteCoreUpdatedAt)
    const phoneSame = createDeviceSandbox('PhoneSame', server, {
      initialDriveCfg: { ...BRIDGE_CFG, lastRemoteCoreUpdatedAt: '' },
      initialRecords: [{ mnv: '000101', hoTen: 'Nguyễn Văn A' }],
      initialStaff: [{ id: 1, name: 'Nguyễn Văn A', team: 1 }]
    });
    const rSame = await phoneSame.ctx.syncWithDriveAuto('startup');
    assert.equal(rSame.action, 'aligned', 'Identical data on first upgrade should align silently');
    assert.equal(phoneSame.api.driveCfg.lastRemoteCoreUpdatedAt, server.coreFile.updatedAt);
    assert.equal(phoneSame.api.drivePendingConflict, null);

    // 4b: Phone upgraded from old version with DIFFERENT local data -> conflict modal, no silent overwrite
    const phoneDiff = createDeviceSandbox('PhoneDiff', server, {
      initialDriveCfg: { ...BRIDGE_CFG, lastRemoteCoreUpdatedAt: '' },
      initialRecords: [{ mnv: '000101', hoTen: 'Bản khác trên điện thoại' }],
      initialStaff: [{ id: 1, name: 'Bản khác trên điện thoại', team: 1 }]
    });
    const rDiff = await phoneDiff.ctx.syncWithDriveAuto('startup');
    assert.equal(rDiff.status, 'conflict', 'Different data on first upgrade MUST ask user instead of overwriting');
    assert.equal(phoneDiff.ctx.records[0].hoTen, 'Bản khác trên điện thoại', 'Local data preserved until user chooses');
    assert.ok(phoneDiff.elements.get('driveConflictModal').classList.contains('open'), 'Conflict modal must open');

    pc.cleanup();
    phoneSame.cleanup();
    phoneDiff.cleanup();
    passed.push('Test 4: First-upgrade migration (identical -> silent align, differing -> conflict modal)');
  }

  // TEST 5: Offline edit on phone + PC edit -> Conflict -> Resolve (Pull & Push with backup)
  {
    const server = createMockDriveServer();
    const pc = createDeviceSandbox('PC', server, {
      initialDriveCfg: { ...BRIDGE_CFG, deviceLabel: 'PC (Chrome)' },
      initialRecords: [{ mnv: '000101', hoTen: 'Nguyễn Văn A' }],
      initialStaff: [{ id: 1, name: 'Nguyễn Văn A', team: 1 }]
    });
    const phone = createDeviceSandbox('Phone', server, {
      initialDriveCfg: { ...BRIDGE_CFG, deviceLabel: 'Điện thoại Android' },
      initialRecords: [],
      initialStaff: []
    });

    await pc.ctx.syncWithDriveAuto('startup');
    await phone.ctx.syncWithDriveAuto('startup');

    // Phone goes offline & edits
    phone.setOnline(false);
    phone.api.state.noteText = 'Ghi chú sửa lúc mất mạng trên điện thoại';
    phone.ctx.saveState({ immediate: true });
    assert.equal(phone.api.driveCfg.pendingLocalSync, true);
    assert.equal(phone.api.driveSyncVisualState, 'offline');
    // Verify persisted in localStorage across reload
    const savedCfg = JSON.parse(phone.storage.get('chkn_drive_bridge_cfg_v1'));
    assert.equal(savedCfg.pendingLocalSync, true);

    // PC edits and pushes while phone is offline
    pc.api.state.noteText = 'Ghi chú sửa trên PC';
    pc.ctx.saveState({ immediate: true });
    await pc.ctx.syncWithDriveAuto('local-change');

    // Phone comes back online -> detects conflict!
    phone.setOnline(true);
    const conflictRes = await phone.ctx.syncWithDriveAuto('online');
    assert.equal(conflictRes.status, 'conflict');
    assert.ok(phone.api.drivePendingConflict, 'Conflict object must be populated');
    assert.equal(phone.api.driveSyncVisualState, 'conflict');

    // Resolve by pushing phone's version (must auto-backup PC's version first!)
    const backupsBefore = server.backups.length;
    const pushResolve = await phone.ctx.resolveDriveConflict('push');
    assert.equal(pushResolve, true);
    assert.ok(server.backups.length > backupsBefore, 'Resolving conflict via Push must backup overwritten remote copy');
    assert.equal(server.coreFile.schedSuite.noteText, 'Ghi chú sửa lúc mất mạng trên điện thoại');
    assert.equal(phone.api.drivePendingConflict, null);
    assert.equal(phone.api.driveCfg.pendingLocalSync, false);

    // Now test resolving another conflict via 'pull'
    pc.api.state.noteText = 'Bản PC mới chưa đẩy';
    pc.ctx.saveState({ immediate: true });
    const pcConflict = await pc.ctx.syncWithDriveAuto('local-change');
    assert.equal(pcConflict.status, 'conflict');
    const pullResolve = await pc.ctx.resolveDriveConflict('pull');
    assert.equal(pullResolve, true);
    assert.equal(pc.api.state.noteText, 'Ghi chú sửa lúc mất mạng trên điện thoại');
    assert.equal(pc.api.drivePendingConflict, null);

    pc.cleanup();
    phone.cleanup();
    passed.push('Test 5: Offline edit persistence, 2-way conflict detection, pull & push+backup resolution');
  }

  // TEST 6: Deferred pull while edit modal is open -> applies immediately after closing modal
  {
    const server = createMockDriveServer();
    const pc = createDeviceSandbox('PC', server, {
      initialDriveCfg: { ...BRIDGE_CFG, deviceLabel: 'PC' },
      initialRecords: [{ mnv: '000101', hoTen: 'Tên cũ' }],
      initialStaff: [{ id: 1, name: 'Tên cũ', team: 1 }]
    });
    const phone = createDeviceSandbox('Phone', server, {
      initialDriveCfg: { ...BRIDGE_CFG, deviceLabel: 'Phone' },
      initialRecords: [],
      initialStaff: []
    });

    await pc.ctx.syncWithDriveAuto('startup');
    await phone.ctx.syncWithDriveAuto('startup');

    // Phone updates name and pushes
    await phone.ctx.saveAllToDB([{ mnv: '000101', hoTen: 'Tên mới từ điện thoại' }]);
    await phone.ctx.syncWithDriveAuto('local-change');

    // PC currently has #editModal open!
    pc.elements.get('editModal').style.display = 'flex';
    const pollRes = await pc.ctx.syncWithDriveAuto('poll');
    assert.equal(pollRes.action, 'deferred-pull', 'Background poll must defer applying while edit modal is open');
    assert.equal(pc.ctx.records[0].hoTen, 'Tên cũ', 'Must not clobber open edit modal');

    // User closes edit modal without saving -> deferred pull applies cleanly!
    pc.elements.get('editModal').style.display = 'none';
    const applied = await pc.ctx.flushDeferredRemoteCoreIfReady();
    assert.equal(applied, true);
    assert.equal(pc.ctx.records[0].hoTen, 'Tên mới từ điện thoại');

    pc.cleanup();
    phone.cleanup();
    passed.push('Test 6: Background pull defers during open edit modal and applies on close');
  }

  // TEST 7: Server-side Bridge v1.3 CONFLICT response triggers conflict modal cleanly
  {
    const server = createMockDriveServer();
    const pc = createDeviceSandbox('PC', server, {
      initialDriveCfg: { ...BRIDGE_CFG, deviceLabel: 'PC' },
      initialRecords: [{ mnv: '000101', hoTen: 'Ban đầu' }],
      initialStaff: [{ id: 1, name: 'Ban đầu', team: 1 }]
    });
    await pc.ctx.syncWithDriveAuto('startup');

    pc.api.state.noteText = 'Đẩy đụng độ đúng mili-giây';
    pc.ctx.saveState({ immediate: true });
    server.setForceNextPushConflict(true);

    const res = await pc.ctx.syncWithDriveAuto('local-change');
    assert.equal(res.status, 'conflict', 'Server-side CONFLICT must enter conflict state');
    assert.ok(pc.api.drivePendingConflict, 'Conflict modal state must be set');
    assert.ok(pc.elements.get('driveConflictModal').classList.contains('open'));

    pc.cleanup();
    passed.push('Test 7: Server-side Bridge v1.3 CONFLICT handled gracefully');
  }

  for (const line of passed) console.log('✅', line);
  console.log(`\n🎉 Tất cả ${passed.length}/${passed.length} kịch bản kiểm thử đồng bộ 2 chiều đều ĐẠT!`);
}

runTests().catch(err => {
  console.error('❌ Test thất bại:', err);
  process.exit(1);
});
