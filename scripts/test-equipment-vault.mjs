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
  'Xe chữa cháy Oshkosh 43A-001.23: 1 chiếc, bồn 6000L, SX 2019, hạn đăng kiểm 20/12/2026\nTrụ nước chữa cháy ngoài trời: 24 trụ, áp lực 6 bar',
  'BaoCao.txt'
);
assert.equal(textItems.length, 2);
assert.equal(textItems[0].category, 'vehicle');
assert.equal(textItems[0].plateNo, '43A-001.23');
assert.equal(textItems[0].year, '2019');
assert.equal(textItems[1].category, 'water');
assert.equal(textItems[1].qty, 24);

// 5. Đọc bảng có cột Biển số, Mã TS, Hãng/Model, Dung tích, Hạn bảo hiểm
const vehRows = [
  ['STT', 'Tên phương tiện', 'Biển số', 'Mã TS', 'Hãng/Model', 'Dung tích', 'Năm SX', 'Hạn đăng kiểm', 'Hạn bảo hiểm'],
  ['1', 'Xe chữa cháy Panther', '43A-999.88', 'TS-001', 'Rosenbauer Panther 6x6', '12500L nước', '2021', '30/12/2028', '25/12/2026']
];
const vehParsed = sandbox.parseEquipRowsFromTable(vehRows, 'DangKiem.jpg');
assert.equal(vehParsed.length, 1);
assert.equal(vehParsed[0].plateNo, '43A-999.88');
assert.equal(vehParsed[0].assetCode, 'TS-001');
assert.equal(vehParsed[0].brandModel, 'Rosenbauer Panther 6x6');
assert.equal(vehParsed[0].insuranceExpiry, '25/12/2026');

// 6. Chống trùng ưu tiên Biển số & khớp mờ tên cùng nhóm
const existing = [
  { id: 'e1', name: 'Xe chữa cháy PANTHER 1', category: 'vehicle', plateNo: '43A-999.88', assetCode: '', location: 'Trạm 1' }
];
assert.equal(sandbox.findMatchingExistingEquip({ name: 'Panther mới', category: 'vehicle', plateNo: '43a99988' }, existing)?.id, 'e1');
assert.equal(sandbox.findMatchingExistingEquip({ name: 'Panther 1', category: 'vehicle', plateNo: '' }, existing)?.id, 'e1');
assert.equal(sandbox.findMatchingExistingEquip({ name: 'Panther 2', category: 'vehicle', plateNo: '' }, existing), null);

// 7. Cảnh báo hạn ưu tiên mốc gần nhất giữa Đăng kiểm và Bảo hiểm
const soonIso = new Date(Date.now() + 10 * 86400000);
const soonStr = `${String(soonIso.getDate()).padStart(2, '0')}/${String(soonIso.getMonth() + 1).padStart(2, '0')}/${soonIso.getFullYear()}`;
const alertEv = sandbox.evaluateEquipItemAlert({ category: 'vehicle', expiry: '31/12/2030', insuranceExpiry: soonStr });
assert.equal(alertEv.status, 'soon');
assert.equal(alertEv.kind, 'BH');

// 8. Tương thích 2 chiều định dạng lưu trữ (mảng cũ & object Drive có updatedAt)
memLS.set('chkn.equipment.sandbox.v1', JSON.stringify([{ name: 'Bình CO2 MT5', qty: 10, category: 'extinguisher' }]));
sandbox.loadEquipItems();
assert.equal(vm.runInContext('equipItems.length', sandbox), 1);
sandbox.saveEquipItems();
const savedObj = JSON.parse(memLS.get('chkn.equipment.sandbox.v1'));
assert.ok(savedObj && savedObj.updatedAt && Array.isArray(savedObj.items) && savedObj.items.length === 1);

// 9. parseEquipFromOcrResult bảo toàn cấu trúc bảng từ Google Drive OCR v2.6
const ocrRes = sandbox.parseEquipFromOcrResult({ text: 'Bảng kiểm kê', tables: [vehRows], method: 'drive_ocr_vi' }, 'ScanXe.jpg');
assert.equal(ocrRes.items.length, 1);
assert.equal(ocrRes.items[0].plateNo, '43A-999.88');

console.log('✅ Tất cả 9/9 kịch bản kiểm thử Kho Phương tiện & Thiết bị CHKN (Tab 10) đều ĐẠT!');
