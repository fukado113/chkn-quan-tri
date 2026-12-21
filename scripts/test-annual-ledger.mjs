#!/usr/bin/env node
/**
 * Kiểm thử đơn vị cho Tab 11 — Sổ Tổng kết Phép năm & Trực tăng cường (js/17-annual-leave-ot.js)
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const ROOT = process.cwd();
const code = fs.readFileSync(path.join(ROOT, 'js/17-annual-leave-ot.js'), 'utf8');

const memLS = new Map();
const sandbox = {
  console, Math, Date, JSON, Array, Object, String, Number, Boolean, RegExp, Map, Set, Promise, Error,
  localStorage: {
    getItem: k => (memLS.has(k) ? memLS.get(k) : null),
    setItem: (k, v) => memLS.set(k, String(v)),
    removeItem: k => memLS.delete(k)
  },
  document: { getElementById: () => null, querySelectorAll: () => [] },
  addEventListener: () => {},
  esc: s => String(s ?? ''),
  state: {
    staff: [
      { id: 1, code: '009860', name: 'Nguyễn Thanh Quý', team: 4, active: true },
      { id: 2, code: '009872', name: 'Nguyễn Bội', team: 1, active: true }
    ],
    leaves: [
      { id: 10, pid: 1, code: 'F', from: '2026-05-02', to: '2026-05-04', doc: 'CV-01' },
      { id: 11, pid: 2, code: 'OM', from: '2026-05-05', to: '2026-05-05', doc: '' }
    ],
    schedDays: {
      '2026-05-02': {
        iso: '2026-05-02',
        shifts: [
          { idx: 0, name: 'Ngày', subs: [{ aPid: 1, rPid: 2, why: 'Thay F' }] }
        ]
      }
    }
  }
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(code, sandbox, { filename: 'js/17-annual-leave-ot.js' });

// 1. Chốt dữ liệu từ Lịch hiện tại vào Sổ Năm
const res1 = sandbox.captureCurrentScheduleToAnnualLedger();
assert.equal(res1.addedLv, 4, 'Phải ghi đủ 4 ngày nghỉ (3 ngày F + 1 ngày OM)');
assert.equal(res1.addedOt, 1, 'Phải ghi đủ 1 lượt trực tăng cường');

// 2. Bấm chốt lần 2 phải chống ghi trùng tuyệt đối (0 mục mới)
const res2 = sandbox.captureCurrentScheduleToAnnualLedger();
assert.equal(res2.addedLv, 0, 'Chốt lặp lại không được ghi trùng ngày phép');
assert.equal(res2.addedOt, 0, 'Chốt lặp lại không được ghi trùng lượt tăng cường');

// 3. Gom ngày liên tiếp & tính quỹ phép còn lại chính xác
const summary = sandbox.buildAnnualSummaryData(2026);
const p1 = summary.rows.find(r => r.name === 'Nguyễn Thanh Quý');
const p2 = summary.rows.find(r => r.name === 'Nguyễn Bội');
assert.equal(p1.fUsed, 3);
assert.equal(p1.fRemain, 9);
assert.equal(p1.fRangesText, '02/05–04/05 (3n)');
assert.equal(p2.otTotal, 1);
assert.equal(p2.otDay, 1);
assert.equal(p2.otNight, 0);

// 4. Đọc giấy nghỉ phép -> Tự nhận diện đúng Tổ 4, khoảng ngày 10/05–12/05/2026 & tự gắn vào state.leaves + chia lịch
let genCalled = 0;
sandbox.generateSchedule = () => { genCalled++; };
sandbox.uid = () => 999;
const slips = sandbox.parseLeaveSlipText(
  'ĐƠN XIN NGHỈ PHÉP NĂM\nHọ và tên: Nguyễn Thanh Quý (MNV: 009860)\nXin nghỉ phép từ ngày 10/05/2026 đến ngày 12/05/2026.\nSố: 125/GP-CHKN',
  'DonPhep_Quy.pdf'
);
assert.equal(slips.length, 1, 'Phải nhận diện đúng 1 nhân sự Đội CHKN trong đơn phép');
assert.equal(slips[0].team, 4, 'Phải tự biết Nguyễn Thanh Quý thuộc Tổ 4');
assert.equal(slips[0].code, 'F');
assert.equal(slips[0].from, '2026-05-10');
assert.equal(slips[0].to, '2026-05-12');

vm.runInContext(`annualPendingSlips = ${JSON.stringify(slips)}; commitAnnualSlips(true);`, sandbox);
assert.equal(genCalled, 1, 'Phải tự động gọi generateSchedule(true) khi bấm Lưu + Chia lịch');
assert.ok(sandbox.state.leaves.some(l => l.pid === 1 && l.from === '2026-05-10' && l.to === '2026-05-12'), 'Phải tự gắn đợt phép vào state.leaves');

const summaryAfter = sandbox.buildAnnualSummaryData(2026);
const p1After = summaryAfter.rows.find(r => r.name === 'Nguyễn Thanh Quý');
assert.equal(p1After.fUsed, 6, 'Tổng phép F phải tăng từ 3 lên 6 ngày');
assert.equal(p1After.fRemain, 6);

// 5. Đọc file Word lịch trực (parseExternalScheduleDoc trả về mảng [{ iso, ngay, dem, khac }])
sandbox.parseExternalScheduleDoc = async () => ([
  {
    iso: '2026-06-01',
    ngay: 'Nguyễn Bội (TC)\nNguyễn Thanh Quý',
    dem: '',
    khac: 'Nghỉ phép: Nguyễn Thanh Quý'
  }
]);
sandbox.parseLeaveNoteEntries = () => ([{ name: 'Nguyễn Thanh Quý', code: 'F', doc: '' }]);
sandbox.parseShiftCellEntries = () => ({ present: [{ name: 'Nguyễn Bội' }, { name: 'Nguyễn Thanh Quý' }], absent: [] });
await sandbox.importExternalScheduleToAnnualLedger({ name: 'LichTruc_T6_2026.docx' });
const summaryWord = sandbox.buildAnnualSummaryData(2026);
assert.equal(summaryWord.rows.find(r => r.name === 'Nguyễn Thanh Quý').fUsed, 7, 'Phải đọc thêm được ngày phép 01/06 từ file Word');
assert.equal(summaryWord.rows.find(r => r.name === 'Nguyễn Bội').otTotal, 2, 'Phải đọc thêm được lượt TC 01/06 từ file Word');

// 6. Ghi nhận trực tiếp lịch tăng cường xuyên suốt + lọc tháng + xem xuyên suốt mọi năm
const addedManual = sandbox.addManualAnnualOtEntry({
  date: '2025-12-20',
  shift: 'Đêm',
  rName: 'Nguyễn Thanh Quý',
  aName: 'Nguyễn Bội',
  why: 'Tăng cường Tết Dương lịch'
});
assert.ok(addedManual, 'Phải ghi được lượt trực tăng cường thủ công');
assert.equal(addedManual.rTeam, 4, 'Phải tự nhận diện Tổ 4 của Nguyễn Thanh Quý');
const allYearsSummary = sandbox.buildAnnualSummaryData('all', 'all');
assert.equal(allYearsSummary.ots.length, 3, 'Chế độ Xuyên suốt mọi năm phải gom đủ 3 lượt TC (2025 + 2026)');
const juneOnly = sandbox.buildAnnualSummaryData(2026, '06');
assert.equal(juneOnly.ots.length, 1, 'Lọc Tháng 6/2026 phải chỉ còn đúng 1 lượt TC');

// 7. Kiểm thử Hook Đồng bộ Google Drive tách riêng (nhấn Lưu -> đẩy Drive -> thiết bị khác tự tải về)
let syncedTrigger = '';
let lastPushedPayload = null;
sandbox.__chknAnnualDriveHooked = false;
sandbox.driveCfg = { pendingLocalSync: false, pendingLocalEditedAt: '' };
sandbox.persistDriveCfg = () => {};
sandbox.isDriveBridgeConfigured = () => true;
sandbox.fmtSyncClockNow = () => '20:55';
sandbox.computeCanonicalCoreHash = data => 'basehash_' + (data.records ? data.records.length : 0);
sandbox.buildCoreSyncPayload = () => ({ type: 'chkn_core_sync_v1', records: [{ mnv: '009860' }], coreHash: 'basehash_1' });
sandbox.applyCoreSyncPayload = async () => {};
sandbox.syncWithDriveAuto = async trigger => {
  syncedTrigger = trigger;
  lastPushedPayload = sandbox.buildCoreSyncPayload();
  return { ok: true, action: 'pushed' };
};

sandbox.installAnnualLedgerDriveSyncHook();
const syncRes = await sandbox.saveAndSyncAnnualLedgerToDrive();
assert.equal(syncRes.ok, true, 'Nhấn Lưu & Đồng bộ Drive phải thành công');
assert.equal(syncedTrigger, 'manual', 'Phải kích hoạt syncWithDriveAuto("manual") ngay khi nhấn Lưu');
assert.ok(lastPushedPayload && lastPushedPayload.annualLedgerSandbox, 'Gói đẩy lên Drive phải mang theo annualLedgerSandbox');
assert.equal(lastPushedPayload.annualLedgerSandbox.otEntries.length, 3, 'Gói đẩy lên Drive phải chứa đủ 3 lượt tăng cường');
assert.notEqual(lastPushedPayload.coreHash, 'basehash_1', 'coreHash phải thay đổi khi có dữ liệu Sổ Năm để thiết bị khác tự nhận biết');

// Giả lập Thiết bị B (điện thoại đang đăng nhập) tự động tải về qua applyCoreSyncPayload
const memLS2 = new Map();
const phoneBox = {
  console, Math, Date, JSON, Array, Object, String, Number, Boolean, RegExp, Map, Set, Promise, Error,
  localStorage: {
    getItem: k => (memLS2.has(k) ? memLS2.get(k) : null),
    setItem: (k, v) => memLS2.set(k, String(v)),
    removeItem: k => memLS2.delete(k)
  },
  document: { getElementById: () => null, querySelectorAll: () => [] },
  addEventListener: () => {},
  esc: s => String(s ?? ''),
  state: { staff: sandbox.state.staff, leaves: [], schedDays: {} },
  computeCanonicalCoreHash: () => 'basehash_1',
  buildCoreSyncPayload: () => ({ type: 'chkn_core_sync_v1', records: [{ mnv: '009860' }], coreHash: 'basehash_1' }),
  applyCoreSyncPayload: async () => {}
};
phoneBox.window = phoneBox;
phoneBox.globalThis = phoneBox;
vm.createContext(phoneBox);
vm.runInContext(code, phoneBox, { filename: 'js/17-annual-leave-ot.js' });

await phoneBox.applyCoreSyncPayload(lastPushedPayload);
const phoneSummary = phoneBox.buildAnnualSummaryData('all', 'all');
assert.equal(phoneSummary.ots.length, 3, 'Thiết bị thứ 2 phải tự động nhận đủ 3 lượt tăng cường từ Drive');
assert.equal(phoneSummary.leaves.length, 8, 'Thiết bị thứ 2 phải tự động nhận đủ 8 ngày nghỉ từ Drive');

// Kiểm tra an toàn: Gói Drive cũ không có annualLedgerSandbox không được phép xóa trắng Sổ cục bộ
await phoneBox.applyCoreSyncPayload({ type: 'chkn_core_sync_v1', records: [{ mnv: '009860' }] });
assert.equal(phoneBox.buildAnnualSummaryData('all', 'all').ots.length, 3, 'Gói Drive cũ không có Sổ Năm không được xóa dữ liệu Sổ đang có');

// 8. Đối soát lịch trực thay đổi giữa tuần (Thứ 2 chia lịch -> Thứ 6 sửa đổi do ốm OM & đổi người tăng cường)
sandbox.state.leaves = [
  { id: 20, pid: 1, code: 'F', from: '2026-07-06', to: '2026-07-06', doc: '' }
];
sandbox.state.schedDays = {
  '2026-07-06': {
    iso: '2026-07-06',
    shifts: [{ idx: 0, name: 'Ngày', subs: [{ aPid: 1, rPid: 2, why: 'Thay F (Thứ 2)' }] }]
  }
};
const monRes = sandbox.captureCurrentScheduleToAnnualLedger();
assert.equal(monRes.addedOt, 1, 'Thứ 2 phải ghi 1 lượt TC của Nguyễn Bội');

// Đến Thứ 6 sửa lại lịch ngày 06/07: Nguyễn Bội bị ốm OM, hủy lượt TC cũ của Nguyễn Bội, đổi sang Nguyễn Thanh Quý trực TC!
sandbox.state.leaves = [
  { id: 21, pid: 2, code: 'OM', from: '2026-07-06', to: '2026-07-06', doc: '' }
];
sandbox.state.schedDays = {
  '2026-07-06': {
    iso: '2026-07-06',
    shifts: [{ idx: 0, name: 'Ngày', subs: [{ aPid: 2, rPid: 1, why: 'Thay OM (Thứ 6 sửa)' }] }]
  }
};
assert.equal(sandbox.hasActiveScheduleChangedSinceAnnualCapture(), true, 'Phải phát hiện lịch trực vừa thay đổi để hiện nút nhắc đối soát');
const friRes = sandbox.captureCurrentScheduleToAnnualLedger();
assert.equal(friRes.removedOt, 1, 'Phải gỡ bỏ lượt TC cũ bị hủy của Nguyễn Bội (không cộng trùng)');
assert.equal(friRes.addedOt, 1, 'Phải ghi đúng lượt TC mới của Nguyễn Thanh Quý');
assert.equal(friRes.removedLv, 1, 'Phải gỡ ngày phép F đã hủy ngày 06/07');
assert.equal(friRes.addedLv, 1, 'Phải ghi ngày ốm OM mới ngày 06/07');

const julyOts = sandbox.buildAnnualSummaryData(2026, '07').ots;
assert.equal(julyOts.length, 1, 'Ngày 06/07 chỉ được còn đúng 1 lượt TC thực tế (không cộng dồn cả Thứ 2 lẫn Thứ 6)');
assert.equal(julyOts[0].rName, 'Nguyễn Thanh Quý');
assert.equal(sandbox.buildAnnualSummaryData('all', 'all').ots.length, 4, 'Các tháng trước (2025, T5, T6) vẫn phải giữ nguyên 100%');

// 9. Kiểm thử Mẫu M02b thực tế: có chữ ký "CÁN BỘ QUẢN LÝ TRỰC TIẾP: Nguyễn Bội" + ngày nghỉ ngắt dòng "Từ 08/11/2026\nđến 12/11/2026"
sandbox.state.staff.push({ id: 3, code: '016678', name: 'Lê Ngọc Châu', team: 2, active: true });
const m02bText = `
GIẤY ĐỀ NGHỊ NGHỈ HẰNG NĂM
Năm: 2026 (N)
Họ và tên: LÊ NGỌC CHÂU
Mã nhân viên: 016678
Bộ phận công tác: Đội Cứu Hỏa Khẩn Nguy - TTĐH Sân Bay Đà Nẵng
Ngày vào biên chế, công tác, ký HĐLĐ: 01/12/2018
Đề nghị được nghỉ phép:
- Số ngày nghỉ: 04 ngày
- Thời gian: Từ 08/11/2026
đến 12/11/2026
- Địa điểm: Hồ Chí Minh
CÁN BỘ QUẢN LÝ TRỰC TIẾP
Nguyễn Bội
Ngày 05 tháng 11 năm 2026
Người đề nghị
Lê Ngọc Châu
`;
const m02bSlips = sandbox.parseLeaveSlipText(m02bText, 'M02b_LeNgocChau.jpg');
assert.equal(m02bSlips.length, 1, 'CHỈ được lấy đúng 1 người xin nghỉ (Lê Ngọc Châu), KHÔNG được lấy người ký duyệt (Nguyễn Bội)');
assert.equal(m02bSlips[0].name, 'Lê Ngọc Châu');
assert.equal(m02bSlips[0].team, 2);
assert.equal(m02bSlips[0].from, '2026-11-08', 'Ngày bắt đầu phải là 08/11/2026');
assert.equal(m02bSlips[0].to, '2026-11-12', 'Ngày kết thúc phải là 12/11/2026 (không được hụt về 08/11)');

// 10. Kiểm thử cảnh báo thiếu quân số ngay khi duyệt Giấy nghỉ phép & dùng OCR 4 lớp js/23
sandbox.state.schedDays = {
  '2026-11-08': {
    iso: '2026-11-08',
    shifts: [{ idx: 0, name: 'Ngày', team: 1, minH: 9 }] // Tổ 2 = index 1
  }
};
const shWarn = sandbox.checkShiftShortageForLeaveSlip(m02bSlips[0]);
assert.equal(shWarn.level, 'warn', 'Phải cảnh báo thiếu quân số khi quân số còn lại < minH');
assert.ok(shWarn.text.includes('08/11'), 'Cảnh báo phải nêu rõ ngày trùng ca trực');

let hardenedCalled = false;
sandbox.runHardenedOcrForFile = async () => {
  hardenedCalled = true;
  return { ok: true, text: 'Họ và tên: Lê Ngọc Châu\nTừ 10/11/2026 đến 11/11/2026' };
};
const slipTxt = await sandbox.extractTextFromAnySlipFile({ name: 'don_phep.jpg', type: 'image/jpeg' });
assert.equal(hardenedCalled, true, 'Ảnh giấy phép phải ưu tiên đi qua runHardenedOcrForFile (Google Drive OCR + lọc dấu đỏ)');
assert.ok(slipTxt.includes('Lê Ngọc Châu'));

console.log('✅ Tất cả 10/10 kịch bản kiểm thử Sổ Năm + Mẫu M02b + Cảnh báo quân số + OCR 4 lớp (Tab 11) đều ĐẠT!');
