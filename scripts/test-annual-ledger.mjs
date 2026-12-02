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

console.log('✅ Tất cả 5/5 kịch bản kiểm thử Sổ Năm + Đọc Lịch Word + Up Giấy Phép Tự Chia Lịch (Tab 11) đều ĐẠT!');
