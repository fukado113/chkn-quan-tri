import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const code23 = fs.readFileSync(new URL('../js/23-ocr-hardening.js', import.meta.url), 'utf8');

function normVN(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const sampleRecords = [
  { mnv: '009860', hoTen: 'Nguyễn Thanh Quý', cccd: '049068018818' },
  { mnv: '009871', hoTen: 'Trần Hữu Vịnh', cccd: '' },
  { mnv: '009857', hoTen: 'Trang Trọng Nghĩa', cccd: '' },
  { mnv: '011620', hoTen: 'Trang Trọng Quốc', cccd: '' }
];

const sandbox = {
  records: sampleRecords,
  infoHubNorm: normVN,
  normalizeCccd: s => String(s || '').replace(/\D+/g, '')
};
vm.createContext(sandbox);
vm.runInContext(code23, sandbox);

// 1. removeRedStampOnCanvas: B&W image (0% red) -> applied=false, black text untouched
{
  const data = new Uint8ClampedArray(100 * 4);
  for (let i = 0; i < 100; i++) {
    const v = i < 10 ? 20 : 255;
    data[i * 4] = v; data[i * 4 + 1] = v; data[i * 4 + 2] = v; data[i * 4 + 3] = 255;
  }
  const mockCanvas = {
    width: 10, height: 10,
    getContext: () => ({
      getImageData: () => ({ data, width: 10, height: 10 }),
      putImageData: () => { throw new Error('Should not call putImageData on B&W fast-path'); }
    })
  };
  const r = sandbox.removeRedStampOnCanvas(mockCanvas);
  assert.equal(r.applied, false);
  assert.equal(data[0], 20, 'Black pixel must stay untouched');
}

// 2. removeRedStampOnCanvas: image with 5% red stamp -> applied=true, red -> white, black -> untouched
{
  const data = new Uint8ClampedArray(100 * 4);
  for (let i = 0; i < 100; i++) {
    if (i < 5) { data[i * 4] = 210; data[i * 4 + 1] = 35; data[i * 4 + 2] = 35; data[i * 4 + 3] = 255; }
    else if (i < 15) { data[i * 4] = 20; data[i * 4 + 1] = 20; data[i * 4 + 2] = 20; data[i * 4 + 3] = 255; }
    else { data[i * 4] = 255; data[i * 4 + 1] = 255; data[i * 4 + 2] = 255; data[i * 4 + 3] = 255; }
  }
  let wrote = false;
  const mockCanvas = {
    width: 10, height: 10,
    getContext: () => ({
      getImageData: () => ({ data, width: 10, height: 10 }),
      putImageData: () => { wrote = true; }
    })
  };
  const r = sandbox.removeRedStampOnCanvas(mockCanvas);
  assert.equal(r.applied, true);
  assert.equal(wrote, true);
  assert.equal(data[0], 255, 'Red pixel should become white');
  assert.equal(data[5 * 4], 20, 'Black text pixel must stay untouched');
}

// 3. fuzzyMatchChknStaff: glued MNV, 1-char typo, ambiguous pair
{
  const m1 = sandbox.fuzzyMatchChknStaff({ mnv: '481009871', hoTen: '' });
  assert.ok(m1 && m1.record.mnv === '009871' && m1.isFuzzyMatch === false, 'Glued MNV must match 009871 exactly');

  const m2 = sandbox.fuzzyMatchChknStaff({ mnv: '', hoTen: 'Nguyen Thanh Quv' });
  assert.ok(m2 && m2.record.mnv === '009860' && m2.isFuzzyMatch === true, '1-char typo must fuzzy match Nguyễn Thanh Quý');

  // Ambiguous name equidistant from two similar staff (Trang Trong Nghia vs Trang Trong Quoc)
  const ambigRecords = [
    { mnv: '001', hoTen: 'Nguyễn Văn An', cccd: '' },
    { mnv: '002', hoTen: 'Nguyễn Văn Ân', cccd: '' }
  ];
  const m3 = sandbox.fuzzyMatchChknStaff({ mnv: '', hoTen: 'Nguyen Van Am' }, ambigRecords);
  assert.equal(m3, null, 'Ambiguous equidistant fuzzy match must return null');
}

// 4. sanitizeOcrFieldValue: date repair, invalid date suspect, short phone suspect
{
  const d1 = sandbox.sanitizeOcrFieldValue('2O/l2/l985', '', 'Ngày vào ngành hàng không');
  assert.equal(d1.value, '20/12/1985');
  assert.equal(d1.suspect, false);

  const d2 = sandbox.sanitizeOcrFieldValue('32/13/1999', 'ngaySinh', 'Ngày sinh');
  assert.equal(d2.suspect, true, 'Invalid date 32/13/1999 must be flagged suspect');

  const p1 = sandbox.sanitizeOcrFieldValue('09054844', 'sdt', 'Số điện thoại');
  assert.equal(p1.suspect, true, '8-digit phone must be flagged suspect');

  const p2 = sandbox.sanitizeOcrFieldValue('O905 484 456', 'sdt', 'Số điện thoại');
  assert.equal(p2.value, '0905484456');
  assert.equal(p2.suspect, false);
}

// 5. mergeMultiPageTables: table 2 without header inherits table 1 header when col count matches
{
  const t1 = [
    ['STT', 'Mã NV', 'Họ và tên', 'Ngày vào ngành'],
    ['1', '009860', 'Nguyễn Thanh Quý', '20/2/1985']
  ];
  const t2 = [
    ['2', '009871', 'Trần Hữu Vịnh', '1/1/1990']
  ];
  const merged = JSON.parse(JSON.stringify(sandbox.mergeMultiPageTables([t1, t2])));
  assert.equal(merged.length, 1, 'Continuation table should merge into table 1');
  assert.equal(merged[0].length, 3, 'Merged table should have header + 2 data rows');
  assert.equal(merged[0][2][2], 'Trần Hữu Vịnh');
}

console.log('ALL OCR HARDENING CORE TESTS PASSED');
