#!/usr/bin/env node
/**
 * Kiểm thử tự động Lọc Môn Còn Hạn (Tab 8) & Ẩn Môn Hết Hạn khi Xuất Excel (js/22-training-valid-filter.js):
 *  1. Lọc 'valid' (🟢 Còn hạn) trả về đúng các môn còn hạn & KTVHTB còn hạn, loại bỏ hết hạn/chưa ĐT/Miễn
 *  2. Lọc 'all_status' trả về đủ Còn hạn + Sắp hạn + Quá hạn + Chưa ĐT (loại Miễn)
 *  3. Lọc theo Tổ hoạt động đúng
 *  4. Xuất Excel (exportFullXlsx) khi bật "Ẩn môn hết hạn" chỉ lọc trên bản sao, KHÔNG sửa dữ liệu gốc records
 *  5. Sao lưu hệ thống (isBackup = true) luôn giữ nguyên 100% kể cả khi đang bật "Ẩn môn hết hạn"
 */
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const store = new Map();
const localStorageMock = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k)
};

let lastExportedArgs = null;

const ctx = {
  console,
  localStorage: localStorageMock,
  records: [
    {
      mnv: '016678',
      hoTen: 'Lê Ngọc Châu',
      toTruc: 'Tổ 1',
      giayPhepKTVHTB: 'Số 123 | Hết hạn: 12/2028',
      trainings: [
        { stt: 1, chuyenDe: 'PCCC cơ bản', namHoc: '2025', daoTaoLai: '2028', canCu: 'QĐ 01' },
        { stt: 2, chuyenDe: 'An toàn bay', namHoc: '2020', daoTaoLai: '2022', canCu: 'QĐ 02' },
        { stt: 3, chuyenDe: 'Sơ cấp cứu', namHoc: '2025', daoTaoLai: '01/2027', canCu: 'QĐ 03' },
        { stt: 4, chuyenDe: 'Lái xe đặc chủng', namHoc: '', daoTaoLai: '', canCu: '' },
        { stt: 5, chuyenDe: 'Miễn học', namHoc: '', daoTaoLai: 'Không cần', canCu: '' }
      ]
    },
    {
      mnv: '016699',
      hoTen: 'Trần Văn B',
      toTruc: 'Tổ 2',
      giayPhepKTVHTB: 'Số 456 | Hết hạn: 01/2023',
      trainings: [
        { stt: 1, chuyenDe: 'PCCC cơ bản', namHoc: '2025', daoTaoLai: '2029', canCu: 'QĐ 05' },
        { stt: 2, chuyenDe: 'An toàn bay', namHoc: '2019', daoTaoLai: '2021', canCu: 'QĐ 06' }
      ]
    }
  ],
  evaluateExpiry: str => {
    const s = String(str || '').trim();
    if (!s) return { status: 'untrained', label: 'Chưa ĐT' };
    if (/không cần/i.test(s)) return { status: 'na', label: 'Miễn' };
    if (/2028|2029/.test(s)) return { status: 'valid', label: 'Còn hạn' };
    if (/2027/.test(s)) return { status: 'soon', label: 'Sắp hết hạn' };
    return { status: 'expired', label: 'Quá hạn' };
  },
  getRadarAllAlertRows: (mode) => [{ mode, fromOrig: true }],
  exportFullXlsx: async (isBackup, customList, scopeLabel) => {
    lastExportedArgs = { isBackup, customList, scopeLabel };
    return true;
  }
};
ctx.globalThis = ctx;
ctx.window = ctx;

vm.createContext(ctx);
const code = fs.readFileSync('js/22-training-valid-filter.js', 'utf8');
vm.runInContext(code, ctx);
ctx.installTrainingValidFilterHooks();

// Test 1: 'valid' returns only valid trainings & valid KTVHTB across team
const validAll = ctx.getRadarAllAlertRows('valid', 'all');
assert.equal(validAll.length, 3, 'Phải có đúng 3 lượt Còn hạn (KTVHTB Tổ 1 + PCCC Tổ 1 + PCCC Tổ 2)');
assert.ok(validAll.every(x => x.ev.status === 'valid'));

// Test 2: Filter valid by team Tổ 1 + specific subject sub_1
const validTeam1 = ctx.getRadarAllAlertRows('valid', '1');
assert.equal(validTeam1.length, 2);
const validSub1 = validAll.filter(x => x.subjectKey === 'sub_1');
assert.equal(validSub1.length, 2, 'Môn PCCC cơ bản phải có đúng 2 người còn hạn');

// Test 3: 'all_status' includes valid + soon + expired + untrained, excludes 'na'
const allSt = ctx.getRadarAllAlertRows('all_status', '1');
assert.equal(allSt.length, 5, 'Tổ 1 có 1 KTVHTB + 4 môn (loại 1 môn Miễn)');
assert.ok(allSt.every(x => x.ev.status !== 'na'));

// Test 4: Legacy mode delegates to original function
const legacy = ctx.getRadarAllAlertRows('expired', 'all');
assert.equal(legacy[0].fromOrig, true);

// Test 5: Export Excel with Hide Expired ON filters expired without mutating records
ctx.setHideExpiredExcelEnabled(true);
await ctx.exportFullXlsx(false, null, 'ToanDoi');
assert.equal(lastExportedArgs.scopeLabel, 'ToanDoi_AnMonHetHan');
assert.equal(lastExportedArgs.customList[0].trainings.length, 4, 'Người 1 phải ẩn 1 môn hết hạn (còn 4/5 môn)');
assert.equal(lastExportedArgs.customList[1].trainings.length, 1, 'Người 2 phải ẩn 1 môn hết hạn (còn 1/2 môn)');
assert.equal(ctx.records[0].trainings.length, 5, 'Dữ liệu gốc records KHÔNG được bị thay đổi');

// Test 6: Backup export (isBackup = true) MUST NOT strip expired trainings
lastExportedArgs = null;
await ctx.exportFullXlsx(true, null, 'Backup');
assert.equal(lastExportedArgs.isBackup, true);
assert.equal(lastExportedArgs.customList, null, 'Sao lưu hệ thống phải giữ nguyên 100% dữ liệu');

console.log('✅ Tất cả 6/6 kịch bản kiểm thử Lọc Môn Còn Hạn (Tab 8) & Ẩn Môn Hết Hạn khi Xuất Excel (js/22) đều ĐẠT!');
