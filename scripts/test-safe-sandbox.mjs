#!/usr/bin/env node
/**
 * Kiểm thử đơn vị cho Chế độ Chạy thử An toàn (js/19-safe-sandbox.js)
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const ROOT = process.cwd();
const code = fs.readFileSync(path.join(ROOT, 'js/19-safe-sandbox.js'), 'utf8');

const memLS = new Map([
  ['chkn.unified.v1', JSON.stringify({ staff: [{ id: 1, name: 'Nguyễn Thanh Quý' }], leaves: [] })],
  ['chkn.annual_ledger.v1', JSON.stringify({ leaveEntries: [{ date: '2026-05-02' }], otEntries: [] })]
]);

const driveCalls = [];
const sandbox = {
  console, Math, Date, JSON, Array, Object, String, Number, Boolean, RegExp, Map, Set, Promise, Error,
  localStorage: {
    getItem: k => (memLS.has(k) ? memLS.get(k) : null),
    setItem: (k, v) => memLS.set(k, String(v)),
    removeItem: k => memLS.delete(k)
  },
  document: { getElementById: () => null },
  addEventListener: () => {},
  showToast: () => {},
  records: [{ mnv: '009860', name: 'Nguyễn Thanh Quý', subjects: { PCCC: { date: '2025-01-01' } } }],
  saveAllToDB: async list => { sandbox.records = list; },
  callDriveBridge: async (action) => { driveCalls.push(action); return { ok: true, action }; },
  syncWithDriveAuto: async () => { driveCalls.push('syncWithDriveAuto'); return { ok: true }; },
  pushAllToDrive: async () => { driveCalls.push('pushAllToDrive'); return { ok: true }; },
  saveAndSyncAnnualLedgerToDrive: async () => { driveCalls.push('saveAndSyncAnnualLedgerToDrive'); return { ok: true }; },
  saveAnnualLedger: () => {}
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(code, sandbox, { filename: 'js/19-safe-sandbox.js' });

// 1. Bật Chế độ Chạy thử An toàn
const enterRes = await sandbox.enterSafeSandboxMode();
assert.equal(enterRes.ok, true);
assert.equal(sandbox.isSafeSandboxActive(), true);

// 2. Trong Chế độ Chạy thử: PHẢI CHẶN mọi lệnh ghi lên Drive nhưng VẪN CHO PHÉP Google Drive OCR (uploadToInbox)
const pushBlocked = await sandbox.callDriveBridge('pushCore', {});
assert.equal(pushBlocked.ok, false);
assert.equal(pushBlocked.blockedBySandbox, true, 'Phải chặn pushCore trong Chế độ Chạy thử');

const arcBlocked = await sandbox.callDriveBridge('archiveClassifiedFile', {});
assert.equal(arcBlocked.blockedBySandbox, true, 'Phải chặn archiveClassifiedFile trong Chế độ Chạy thử');

const syncBlocked = await sandbox.syncWithDriveAuto('manual');
assert.equal(syncBlocked.status, 'sandbox-blocked', 'Phải chặn syncWithDriveAuto trong Chế độ Chạy thử');

const ocrAllowed = await sandbox.callDriveBridge('uploadToInbox', { fileName: 'test.pdf' });
assert.equal(ocrAllowed.ok, true, 'Vẫn phải cho phép test Google Drive OCR thông qua ocrImageTemp an toàn');
assert.deepEqual(driveCalls, ['ocrImageTemp'], 'Trong Safe Sandbox uploadToInbox phải điều hướng sang ocrImageTemp để không ghi rác vào Hộp thư thật');

// 3. Giả lập người dùng test làm loạn dữ liệu cục bộ
sandbox.localStorage.setItem('chkn.unified.v1', JSON.stringify({ staff: [], leaves: [{ id: 999 }] }));
sandbox.localStorage.setItem('chkn.annual_ledger.v1', JSON.stringify({ leaveEntries: [], otEntries: [{ id: 'junk' }] }));
sandbox.records = [{ mnv: '999999', name: 'Người test rác' }];

// 4. Bấm "Hủy hết & Quay về dữ liệu thật" -> Phục hồi 100% nguyên trạng ban đầu
const exitRes = await sandbox.exitSafeSandboxAndRestore(true);
assert.equal(exitRes.ok, true);
assert.equal(sandbox.isSafeSandboxActive(), false);

const restoredState = JSON.parse(sandbox.localStorage.getItem('chkn.unified.v1'));
assert.equal(restoredState.staff.length, 1);
assert.equal(restoredState.staff[0].name, 'Nguyễn Thanh Quý', 'Dữ liệu lịch trực thật phải khôi phục 100%');
assert.equal(sandbox.records.length, 1);
assert.equal(sandbox.records[0].mnv, '009860', 'Dữ liệu hồ sơ đào tạo thật phải khôi phục 100%');

// 5. Sau khi thoát Chạy thử, đẩy Drive hoạt động bình thường trở lại
const pushAfter = await sandbox.callDriveBridge('pushCore', {});
assert.equal(pushAfter.ok, true, 'Sau khi thoát Chạy thử phải cho phép đồng bộ Drive bình thường');

console.log('✅ Tất cả 5/5 kịch bản kiểm thử Chế độ Chạy thử An toàn (Safe Sandbox) đều ĐẠT!');
