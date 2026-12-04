import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const code23 = fs.readFileSync(new URL('../js/23-ocr-hardening.js', import.meta.url), 'utf8');
const code14 = fs.readFileSync(new URL('../js/14-personal-info-hub.js', import.meta.url), 'utf8');

const revokedUrls = [];
let createdUrlCount = 0;

const previewBox = { hidden: true, innerHTML: '' };
const sandbox = {
  records: [
    { mnv: '009860', hoTen: 'Nguyễn Thanh Quý', cccd: '', extraFields: {} },
    { mnv: '009871', hoTen: 'Trần Hữu Vịnh', cccd: '', extraFields: {} }
  ],
  esc: s => String(s ?? ''),
  isRosterLocked: () => true,
  normalizeCccd: s => String(s || '').replace(/\D+/g, ''),
  document: {
    getElementById: id => (id === 'infoHubPreviewBox' ? previewBox : null),
    querySelector: () => null
  },
  URL: {
    createObjectURL: () => `blob:mock-${++createdUrlCount}`,
    revokeObjectURL: u => revokedUrls.push(u)
  }
};
vm.createContext(sandbox);
vm.runInContext(code23 + '\n' + code14, sandbox);

assert.equal(typeof sandbox.applyInfoHubInlineFieldEdit, 'function', 'applyInfoHubInlineFieldEdit must exist');

// 1. Test suspect field unchecked by default & fuzzy row unchecked by default
const fakeFile = { name: 'bang_ngay.png', type: 'image/png' };
const preParsed = [{
  text: '',
  tables: [[
    ['STT', 'Mã NV', 'Họ và tên', 'Ngày vào ngành hàng không'],
    ['1', '009860', 'Nguyễn Thanh Quý', '32/13/1999'],
    ['2', '', 'Tran Huu Vin', '01/01/1990']
  ]]
}];

await sandbox.handleInfoHubFilesSelected([fakeFile], preParsed);

const items = vm.runInContext('infoHubPendingItems', sandbox);
assert.equal(items.length, 2, 'Expected 2 matched items');

const p0 = items.find(x => x.matchedRecord.mnv === '009860');
const p1 = items.find(x => x.matchedRecord.mnv === '009871');
assert.ok(p0, 'Nguyễn Thanh Quý must match');
assert.ok(p1, 'Trần Hữu Vịnh must fuzzy match');

// Review Focus #4: suspect field excluded from selectedFields; fuzzy row unchecked by default
assert.equal(p0.selectedFields.has('extra:Ngày vào ngành hàng không'), false, 'Suspect date must be unchecked by default');
assert.equal(p1.isFuzzyMatch, true, 'Trần Hữu Vịnh must be flagged isFuzzyMatch');
assert.equal(p1.checked, false, 'Fuzzy-matched row must be unchecked by default');

// 2. Inline edit fixes suspect date -> clears suspect, adds to selectedFields, checks row
const fields = vm.runInContext('infoHubDetectedFields', sandbox);
const fIdx = fields.findIndex(f => f.id === 'extra:Ngày vào ngành hàng không');
assert.ok(fIdx >= 0, 'Detected field must include Ngày vào ngành hàng không');
const p0Idx = items.indexOf(p0);

sandbox.applyInfoHubInlineFieldEdit(p0Idx, fIdx, '20/02/1985');
assert.equal(p0.extraFields['Ngày vào ngành hàng không'], '20/02/1985');
assert.equal(Boolean(p0.fieldMeta['extra:Ngày vào ngành hàng không']?.suspect), false, 'Valid edited date must clear suspect');
assert.equal(p0.selectedFields.has('extra:Ngày vào ngành hàng không'), true, 'Valid edited date must auto-select field');
assert.equal(p0.checked, true, 'Row must auto-check when edited field becomes valid');

// 3. Review Focus #5: clearInfoHubPreview revokes all Object URLs
assert.ok(createdUrlCount >= 1, 'Image file should create an Object URL for source preview');
sandbox.clearInfoHubPreview();
assert.equal(revokedUrls.length, createdUrlCount, 'clearInfoHubPreview must revoke every created Object URL');

console.log('ALL OCR PREVIEW REVIEW TESTS PASSED');
