#!/usr/bin/env node
/**
 * Kiểm thử tự động Lá chắn Đồng bộ & Sao lưu Tự động Toàn phần (js/21-sync-backup-guard.js):
 *  1. Gộp Tab 10 (Kho Thiết bị PCCC) vào buildCoreSyncPayload / computeCanonicalCoreHash / applyCoreSyncPayload
 *  2. Sửa Tab 10 tự đánh dấu hàng đợi ngoại tuyến (pendingDirty) + chấm đèn trạng thái sống (green/amber/red)
 *  3. Tự động chụp 1 bản Snapshot Drive mỗi ngày (chỉ 1 lần/ngày, không lặp)
 *  4. Tự lưu điểm khôi phục cục bộ trước khi tải đè từ Drive & hoàn tác 1 chạm (rollbackLastDrivePull)
 */
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const store = new Map();
const localStorageMock = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
  clear: () => store.clear()
};

let snapshotCalls = 0;
let notifyCalls = [];
let syncResult = { ok: true, action: 'pushed' };

const ctx = {
  console,
  setTimeout,
  clearTimeout,
  Date,
  Math,
  JSON,
  Object,
  Array,
  String,
  Number,
  Boolean,
  localStorage: localStorageMock,
  navigator: { onLine: true },
  STORAGE_KEY: 'chkn_sched_state_v1',
  state: { staff: [{ id: 's1', name: 'Nguyễn Văn A' }], schedule: { '2026-12-01': {} } },
  records: [{ mnv: '016678', hoTen: 'Lê Ngọc Châu', avatar: 'data:image/jpeg;base64,abc' }],
  driveCfg: { pendingLocalSync: false, conflictDetected: false },
  isDriveBridgeConfigured: () => true,
  isSafeSandboxActive: () => false,
  computeCanonicalCoreHash: d => 'base_' + JSON.stringify(d.staff || []).length,
  buildCoreSyncPayload: () => ({ staff: ctx.state.staff, coreHash: 'base_init' }),
  applyCoreSyncPayload: async data => {
    if (data && data.staff) {
      ctx.state.staff = data.staff;
      localStorageMock.setItem(ctx.STORAGE_KEY, JSON.stringify(ctx.state));
    }
    return true;
  },
  saveEquipItems: () => true,
  loadEquipItems: () => true,
  loadState: () => {
    const raw = localStorageMock.getItem(ctx.STORAGE_KEY);
    if (raw) ctx.state = JSON.parse(raw);
  },
  saveAllToDB: async () => true,
  notifyLocalDataChanged: src => { notifyCalls.push(src); },
  syncWithDriveAuto: async () => syncResult,
  createDriveSnapshotBackup: async () => { snapshotCalls += 1; return true; },
  showToast: () => {}
};
ctx.globalThis = ctx;
ctx.window = ctx;

vm.createContext(ctx);
const code = fs.readFileSync('js/21-sync-backup-guard.js', 'utf8');
vm.runInContext(code, ctx);
ctx.installSyncBackupGuardHooks();

// Seed local state & Tab 10 & Tab 11
localStorageMock.setItem('chkn_sched_state_v1', JSON.stringify(ctx.state));
localStorageMock.setItem('chkn.equipment.sandbox.v1', JSON.stringify({
  version: 1,
  updatedAt: '2026-12-02T10:00:00.000Z',
  items: [{ id: 'eq1', category: 'vehicle', name: 'Rosenbauer Panther 6x6', qty: '2', status: 'Tốt' }]
}));
localStorageMock.setItem('chkn.annual_ledger.v1', JSON.stringify({
  years: { '2026': { leaves: [{ id: 'l1' }], otLog: [{ id: 'o1' }] } }
}));

// Test 1: Tab 10 included in core payload & canonical hash
const payload = ctx.buildCoreSyncPayload();
assert.ok(payload.equipmentVaultSandbox, 'Payload phải chứa equipmentVaultSandbox');
assert.equal(payload.equipmentVaultSandbox.items.length, 1);
const h1 = ctx.computeCanonicalCoreHash(payload);
const h2 = ctx.computeCanonicalCoreHash({ staff: ctx.state.staff });
assert.notEqual(h1, h2, 'Hash phải thay đổi khi có dữ liệu Tab 10 Thiết bị');

// Test 2: saveEquipItems -> notifyLocalDataChanged -> pendingDirty -> amber health dot
ctx.saveEquipItems();
assert.ok(notifyCalls.includes('Kho Thiết bị PCCC'), 'Sửa Tab 10 phải gọi notifyLocalDataChanged');
let health = ctx.getSyncGuardHealthStatus();
assert.equal(health.level, 'amber', 'Khi có thay đổi chưa đẩy phải hiện đèn vàng');

// Test 3: Successful sync clears pendingDirty -> green health dot + daily snapshot (1x/day)
await ctx.syncWithDriveAuto('manual');
health = ctx.getSyncGuardHealthStatus();
assert.equal(health.level, 'green', 'Sau khi đồng bộ xong phải chuyển đèn xanh');
const snap1 = await ctx.maybeRunDailyDriveSnapshot();
assert.equal(snap1, true, 'Lần đầu trong ngày phải chụp Snapshot Drive');
assert.equal(snapshotCalls, 1);
const snap2 = await ctx.maybeRunDailyDriveSnapshot();
assert.equal(snap2, false, 'Lần thứ 2 cùng ngày không được chụp trùng Snapshot Drive');
assert.equal(snapshotCalls, 1);

// Test 4: Pre-pull rollback captures local state before Drive overwrite & restores 1-tap
const remotePayload = {
  staff: [{ id: 's99', name: 'Bản từ Drive khác' }],
  equipmentVaultSandbox: {
    version: 1,
    updatedAt: '2099-01-01T00:00:00.000Z',
    items: [
      { id: 'eq1', category: 'vehicle', name: 'Panther Mới', qty: '3', status: 'Tốt' },
      { id: 'eq2', category: 'pump', name: 'Bơm dự phòng', qty: '1', status: 'Tốt' }
    ]
  }
};
await ctx.applyCoreSyncPayload(remotePayload);
assert.equal(ctx.state.staff[0].name, 'Bản từ Drive khác');
const eqAfterPull = JSON.parse(localStorageMock.getItem('chkn.equipment.sandbox.v1'));
assert.equal(eqAfterPull.items.length, 2, 'Tải từ Drive phải cập nhật cả Tab 10 Thiết bị');

const rbInfo = ctx.getPrePullRollbackInfo();
assert.ok(rbInfo && rbInfo.counts.equipCount === 1, 'Phải có điểm khôi phục cục bộ trước khi tải đè');

const restored = await ctx.rollbackLastDrivePull();
assert.equal(restored, true);
assert.equal(ctx.state.staff[0].name, 'Nguyễn Văn A', 'Hoàn tác phải khôi phục đúng danh sách nhân sự cũ');
const eqAfterRollback = JSON.parse(localStorageMock.getItem('chkn.equipment.sandbox.v1'));
assert.equal(eqAfterRollback.items.length, 1, 'Hoàn tác phải khôi phục đúng danh sách thiết bị cũ');

// Test 5: 6-group live counts
const counts = ctx.collectSixGroupCounts();
assert.equal(counts.staffCount, 1);
assert.equal(counts.schedDays, 1);
assert.equal(counts.avatarCount, 1);
assert.equal(counts.equipCount, 1);
assert.equal(counts.annualCount, 2);

// Test 6: Quiet Sync suppresses routine background Drive toasts but allows warnings/errors & manual clicks
let toastLog = [];
ctx.showToast = (m, t) => toastLog.push({ m, t: t || 'info' });
ctx.__chknSyncBackupGuardHooked = false;
let lockedReasons = [];
ctx.lockAppNow = reason => lockedReasons.push(reason);
ctx.secCfg = { trustThisDevice: true };
ctx.installSyncBackupGuardHooks();

ctx.showToast('☁️ Đã tự cập nhật dữ liệu mới nhất từ Drive (37 hồ sơ)');
ctx.showToast('✅ Dữ liệu đã đồng bộ mới nhất với Google Drive!');
assert.equal(toastLog.length, 0, 'Đồng bộ ngầm thành công phải im lặng hoàn toàn');
ctx.showToast('⚠️ Chưa đồng bộ được Drive: Mất mạng', 'warn');
assert.equal(toastLog.length, 1, 'Cảnh báo/lỗi vẫn phải hiện bình thường');

// Test 7: Trusted Device Forever blocks idle auto-lock but allows manual lock
ctx.lockAppNow('idle');
assert.equal(lockedReasons.length, 0, 'Thiết bị tin cậy vĩnh viễn không được tự khóa khi nghỉ (idle)');
ctx.lockAppNow('manual');
assert.deepEqual(lockedReasons, ['manual'], 'Bấm 🔒 Khóa tay vẫn phải khóa ngay lập tức');

// Test 8: initSecurityBootGuard auto-unlocks trusted device WITHOUT calling original lock screen
let origBootCalled = false;
let autoUnlockCalled = false;
localStorageMock.setItem('chkn_sec_trusted_device_v1', JSON.stringify({ v: 1, secretB64: 'x', wrappedDek: 'y' }));
ctx.loadSecurityConfig = () => {};
ctx.isSecurityVaultEnabled = () => true;
ctx.tryAutoUnlockTrustedDevice = async () => { autoUnlockCalled = true; return true; };
ctx.initSecurityBootGuard = async () => { origBootCalled = true; };
ctx.__chknSyncBackupGuardHooked = false;
ctx.installSyncBackupGuardHooks();
await ctx.initSecurityBootGuard();
assert.equal(autoUnlockCalled, true, 'Phải tự mở khóa thiết bị tin cậy ngay khi tải trang');
assert.equal(origBootCalled, false, 'Không được hiện màn hình đăng nhập/vân tay trên thiết bị tin cậy');

console.log('✅ Tất cả 8/8 kịch bản kiểm thử Lá chắn Đồng bộ, Đồng bộ Im lặng & Thiết bị Tin cậy Vĩnh viễn (js/21) đều ĐẠT!');
