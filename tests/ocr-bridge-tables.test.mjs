import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const gsCode = fs.readFileSync(new URL('../CHKN_Drive_Bridge.gs', import.meta.url), 'utf8');

function makeCell(txt) {
  return { getText: () => txt };
}
function makeRow(cells) {
  return {
    getNumCells: () => cells.length,
    getCell: i => makeCell(cells[i])
  };
}
function makeTable(matrix) {
  return {
    getType: () => 'TABLE',
    asTable: () => ({
      getNumRows: () => matrix.length,
      getRow: r => makeRow(matrix[r])
    })
  };
}

const sampleMatrix = [
  ['Stt', 'Mã NV', 'Họ và tên', '', 'Trong ngành hàng không'],
  ['', '', '', 'Chức vụ', 'Ngày'],
  ['44', '009860', 'Nguyễn Thanh Quý', 'Đội trưởng', '20/2/1985']
];

const mockBody = {
  getNumChildren: () => 1,
  getChild: () => makeTable(sampleMatrix),
  getText: () => 'FLATTENED_BODY_TEXT'
};

const sandbox = {
  DocumentApp: {
    ElementType: {
      PAGE_BREAK: 'PAGE_BREAK',
      INLINE_IMAGE: 'INLINE_IMAGE',
      PARAGRAPH: 'PARAGRAPH',
      TABLE: 'TABLE'
    },
    openById: () => ({ getBody: () => mockBody })
  }
};

vm.createContext(sandbox);
vm.runInContext(gsCode, sandbox);

const bridgeVer = vm.runInContext('BRIDGE_VERSION', sandbox);
assert.equal(bridgeVer, '2.6', `Expected BRIDGE_VERSION 2.6, got ${bridgeVer}`);

assert.equal(typeof sandbox.extractDocTables, 'function', 'extractDocTables must be defined');
const tables = JSON.parse(JSON.stringify(sandbox.extractDocTables('mock-doc')));
assert.equal(tables.length, 1, 'Expected 1 extracted table');
assert.deepEqual(tables[0][0], ['Stt', 'Mã NV', 'Họ và tên', '', 'Trong ngành hàng không'], 'Must preserve empty cell at column 3');
assert.deepEqual(tables[0][1], ['', '', '', 'Chức vụ', 'Ngày'], 'Must preserve leading empty cells on sub-header row');
assert.deepEqual(tables[0][2], ['44', '009860', 'Nguyễn Thanh Quý', 'Đội trưởng', '20/2/1985']);

const textOut = sandbox.extractDocTextWithPageMarkers('mock-doc');
assert.ok(textOut.includes('Nguyễn Thanh Quý'), '1-page document must preserve table text rather than dropping to raw getText');

console.log('ALL BRIDGE TABLE TESTS PASSED');
