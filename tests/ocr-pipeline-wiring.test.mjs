import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const code23 = fs.readFileSync(new URL('../js/23-ocr-hardening.js', import.meta.url), 'utf8');
const code14 = fs.readFileSync(new URL('../js/14-personal-info-hub.js', import.meta.url), 'utf8');

const sandbox = {
  records: [
    { mnv: '009860', hoTen: 'Nguyễn Thanh Quý', cccd: '', extraFields: {} },
    { mnv: '009871', hoTen: 'Trần Hữu Vịnh', cccd: '', extraFields: {} }
  ],
  esc: s => String(s ?? ''),
  normalizeCccd: s => String(s || '').replace(/\D+/g, '')
};
vm.createContext(sandbox);
vm.runInContext(code23 + '\n' + code14, sandbox);

assert.equal(typeof sandbox.infoHubParseFromOcrResult, 'function', 'infoHubParseFromOcrResult must exist');

// 1. Prefer tables over flattened text
const ocrWithTables = {
  ok: true,
  tables: [[
    ['Stt', 'Mã NV', 'Họ và tên', '', 'Trong ngành hàng không'],
    ['', '', '', 'Chức vụ', 'Ngày'],
    ['44', '009860', 'Nguyễn Thanh Quý', 'Đội trưởng', '2O/2/l985']
  ]],
  text: '44| 009860 Nguyễn Thanh Quý | 48| 009871 Trần Hữu Vịnh'
};
const parsed1 = JSON.parse(JSON.stringify(sandbox.infoHubParseFromOcrResult(ocrWithTables, 'anh.png')));
assert.equal(parsed1.length, 1);
assert.equal(parsed1[0].extraFields['Trong ngành hàng không - Ngày'], '20/02/1985', 'Should extract date from tables and sanitize O/l');

// 2. Fallback to plainText when Bridge v2.5 returns tables: []
const ocrNoTables = {
  ok: true,
  tables: [],
  text: 'Trong ngành hàng không\n44| 009860 Nguyễn Thanh Quý | 48| 009871 Trần Hữu Vịnh\n20/2/1985\n1/1/1990'
};
const parsed2 = JSON.parse(JSON.stringify(sandbox.infoHubParseFromOcrResult(ocrNoTables, 'anh.png')));
assert.equal(parsed2.length, 2);
assert.equal(parsed2[0].extraFields['Ngày vào ngành hàng không'], '20/02/1985');

// 3. infoHubFindStaffMatch falls back to fuzzyMatchChknStaff
const fm = sandbox.infoHubFindStaffMatch({ mnv: '', cccd: '', hoTen: 'Nguyen Thanh Quv' });
assert.ok(fm && fm.record.mnv === '009860' && fm.isFuzzyMatch === true, 'infoHubFindStaffMatch must use fuzzyMatchChknStaff');

console.log('ALL OCR PIPELINE WIRING TESTS PASSED');
