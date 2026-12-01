#!/usr/bin/env node
/**
 * Kiểm thử đơn vị cho Phân hệ thử nghiệm Tab 10 — Kho Thiết bị CHKN (js/16-equipment-vault.js)
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const ROOT = process.cwd();
const code = fs.readFileSync(path.join(ROOT, 'js/16-equipment-vault.js'), 'utf8');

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
  esc: s => String(s ?? '')
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(code, sandbox, { filename: 'js/16-equipment-vault.js' });

// 1. Phân loại 4 nhóm chuẩn CHKN
assert.equal(sandbox.classifyEquipCategory('Xe chữa cháy Rosenbauer Panther 6x6'), 'vehicle');
assert.equal(sandbox.classifyEquipCategory('Bể nước dự trữ PCCC 500 m3'), 'water');
assert.equal(sandbox.classifyEquipCategory('Bình chữa cháy CO2 MT5 & SCBA'), 'extinguisher');
assert.equal(sandbox.classifyEquipCategory('Bộ quần áo chống cháy & Kìm cắt thủy lực'), 'gear');

// 2. Tính dung tích m3
assert.equal(sandbox.parseEquipVolumeM3('Tổng dung tích 1500 m³'), 1500);
assert.equal(sandbox.parseEquipVolumeM3('Bồn nước 12000 lít'), 12);

// 3. Parse bảng biểu & rút gọn thông số
const rows = [
  ['STT', 'Tên thiết bị', 'Số lượng', 'Vị trí', 'Thông số kỹ thuật', 'Hạn kiểm định'],
  ['1', 'Xe chữa cháy Panther 6x6', '2', 'Trạm 1', 'Bồn nước 12500L, Bọt 1500L', '15/06/2027'],
  ['2', 'Bể nước chữa cháy sân đỗ', '3', 'Khu vực Cảng', '500 m3/bể', ''],
  ['3', 'Bình bột chữa cháy MFZL8', '40', 'Kho Trạm 2', 'Bột ABC 8kg', '10/01/2026']
];
const parsed = sandbox.parseEquipRowsFromTable(rows, 'ThietBi_CHKN.xlsx');
assert.equal(parsed.length, 3);
assert.equal(parsed[0].category, 'vehicle');
assert.equal(parsed[0].qty, 2);
assert.equal(parsed[1].category, 'water');
assert.equal(parsed[2].category, 'extinguisher');
assert.equal(parsed[2].qty, 40);

// 4. Parse văn bản thuần
const textItems = sandbox.parseEquipLinesFromText(
  'Xe chữa cháy Oshkosh: 1 chiếc, bồn 6000L, hạn đăng kiểm 20/12/2026\nTrụ nước chữa cháy ngoài trời: 24 trụ, áp lực 6 bar',
  'BaoCao.txt'
);
assert.equal(textItems.length, 2);
assert.equal(textItems[0].category, 'vehicle');
assert.equal(textItems[1].category, 'water');
assert.equal(textItems[1].qty, 24);

console.log('✅ Tất cả 4/4 kịch bản kiểm thử Kho Thiết bị CHKN (Tab 10) đều ĐẠT!');
