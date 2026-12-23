import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = process.cwd();
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const storage = new Map();
const localStorageMock = {
  getItem: k => (storage.has(k) ? storage.get(k) : null),
  setItem: (k, v) => storage.set(k, String(v)),
  removeItem: k => storage.delete(k),
  clear: () => storage.clear()
};

const sandbox = {
  console, Math, Date, JSON, Array, Object, String, Number, Boolean, RegExp, Map, Set, Promise, Error,
  Uint8Array, Uint16Array, Uint32Array, Uint8ClampedArray, Int32Array, Float32Array,
  localStorage: localStorageMock,
  navigator: { onLine: true },
  setTimeout: fn => fn(),
  confirm: () => true,
  alert: () => {},
  btoa: s => Buffer.from(s, 'binary').toString('base64'),
  document: {
    getElementById: id => ({
      id,
      hidden: false,
      innerHTML: '',
      textContent: '',
      checked: true,
      value: '',
      style: {},
      dataset: {},
      classList: { add() {}, remove() {} },
      dispatchEvent: () => {}
    }),
    querySelectorAll: () => [],
    querySelector: () => null
  },
  addEventListener: () => {},
  esc: s => String(s ?? ''),
  uid: (() => { let n = 100; return () => ++n; })(),
  showToast: () => {},
  switchTab: () => {},
  saveState: () => {},
  renderAll: () => {},
  generateSchedule: () => {},
  saveAllToDB: async recs => { sandbox.records = recs; },
  renderMainTable: () => {},
  renderRadar: () => {},
  state: {
    config: { minH: 9, schedStart: '2026-07-01', schedDays: 31 },
    staff: [
      { id: 1, code: '009860', name: 'Nguyễn Thanh Quý', role: 'Lái xe', team: 4, active: true },
      { id: 2, code: '009871', name: 'Trần Hữu Vịnh', role: 'Nhân viên', team: 1, active: true }
    ],
    leaves: [],
    schedDays: {}
  },
  records: [
    {
      mnv: '009860',
      hoTen: 'Nguyễn Thanh Quý',
      cccd: '049068018818',
      sdt: '',
      diaChi: '',
      updatedAt: '2026-01-10T00:00:00.000Z',
      extraFields: {},
      trainings: [
        { stt: 1, chuyenDe: 'Huấn luyện PCCC cơ sở (ĐK 1 năm)', namHoc: '*Chưa đào tạo*', daoTaoLai: '*Chưa đào tạo*', canCu: '*Chưa đào tạo*' }
      ]
    },
    {
      mnv: '009871',
      hoTen: 'Trần Hữu Vịnh',
      cccd: '',
      sdt: '',
      diaChi: '',
      updatedAt: '2026-01-10T00:00:00.000Z',
      extraFields: {},
      trainings: []
    }
  ],
  subjectCatalog: [
    { stt: 1, name: 'Huấn luyện PCCC cơ sở (ĐK 1 năm)', cycle: 1 }
  ]
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

// Load real modules together to verify true end-to-end integration
vm.runInContext(read('js/23-ocr-hardening.js'), sandbox, { filename: 'js/23-ocr-hardening.js' });
vm.runInContext(read('js/14-personal-info-hub.js'), sandbox, { filename: 'js/14-personal-info-hub.js' });
vm.runInContext(read('js/16-equipment-vault.js'), sandbox, { filename: 'js/16-equipment-vault.js' });
vm.runInContext(read('js/17-annual-leave-ot.js'), sandbox, { filename: 'js/17-annual-leave-ot.js' });
vm.runInContext(read('js/18-universal-intake.js'), sandbox, { filename: 'js/18-universal-intake.js' });
vm.runInContext(read('js/18b-auto-commit-undo.js'), sandbox, { filename: 'js/18b-auto-commit-undo.js' });

// Seed Tab 10 equipment vault with Panther 1 & Panther 2
vm.runInContext(`
  equipItems = [
    normalizeEquipItem({
      id: 'eq_p1',
      name: 'Xe chữa cháy PANTHER 1',
      category: 'vehicle',
      qty: 1,
      unit: 'chiếc',
      plateNo: '',
      expiry: '01/06/2026',
      insuranceExpiry: '',
      updatedAt: '2026-01-01T00:00:00.000Z'
    }),
    normalizeEquipItem({
      id: 'eq_p2',
      name: 'Xe chữa cháy PANTHER 2',
      category: 'vehicle',
      qty: 1,
      unit: 'chiếc',
      plateNo: '43A-002.45',
      expiry: '15/09/2026',
      updatedAt: '2026-01-01T00:00:00.000Z'
    })
  ];
  saveEquipItems();
`, sandbox);

// 1. Random Zalo/Camera filenames classify by real OCR content (NOT pushed blindly to Tab 6)
{
  const staffList = sandbox.uiGetStaffList();
  const subjectTokens = sandbox.uiGetSubjectTokens();

  const zaloLeave = sandbox.classifyIntakeDocument({
    fileName: 'z58392019283.jpg',
    ext: 'jpg',
    textSample: 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM\nĐƠN XIN NGHỈ PHÉP NĂM\nHọ và tên: Nguyễn Thanh Quý (MNV: 009860)\nĐề nghị được nghỉ phép từ ngày 10/08/2026 đến ngày 12/08/2026.',
    staffList,
    subjectTokens
  });
  assert.equal(zaloLeave.type, 'leave_slip', 'Zalo image with leave slip OCR text must classify as leave_slip');
  assert.ok(zaloLeave.confidence >= 90, `Expected confidence >= 90, got ${zaloLeave.confidence}`);

  const camEquip = sandbox.classifyIntakeDocument({
    fileName: 'IMG_20261221_081522.jpg',
    ext: 'jpg',
    textSample: 'GIẤY CHỨNG NHẬN KIỂM ĐỊNH\nPhương tiện: Xe chữa cháy PANTHER 1\nBiển kiểm soát: 43A-OOl.23\nCó hiệu lực đến: 20/12/2027',
    staffList,
    subjectTokens
  });
  assert.equal(camEquip.type, 'equipment', 'Camera image with registration & OCR-typo plate must classify as equipment');
  assert.ok(camEquip.confidence >= 90, `Expected confidence >= 90, got ${camEquip.confidence}`);
}

// 2. Auto-Commit >= 90% on Equipment (File A): fills empty plateNo (repaired), upgrades newer expiry, keeps newer date against older cert, pauses on plate conflict
let fileALogId = '';
{
  const itemA = {
    id: 'ui_eq_a',
    file: { name: 'IMG_8801.jpg' },
    name: 'IMG_8801.jpg',
    size: 45000,
    ext: 'jpg',
    type: 'equipment',
    subKind: 'jpg',
    confidence: 96,
    preOcrText: 'Xe chữa cháy PANTHER 1 - Biển số: 43A-OOl.23 - Hạn đăng kiểm: 20/12/2027',
    preOcrTables: [[
      ['Tên phương tiện', 'Biển số', 'Số lượng', 'Hạn đăng kiểm'],
      ['Xe chữa cháy PANTHER 1', '43A-OOl.23', '1', '20/12/2027']
    ]],
    fingerprint: 'fp_equip_panther1_2027',
    isDuplicate: false,
    selected: true
  };

  const resA = await sandbox.tryAutoCommitIntakeItem(itemA);
  assert.equal(resA.autoCommitted, true, 'High-confidence equipment update must auto-commit');
  fileALogId = resA.logEntry.id;

  const p1 = vm.runInContext(`equipItems.find(x => x.id === 'eq_p1')`, sandbox);
  assert.equal(p1.plateNo, '43A-001.23', 'Empty plateNo must be auto-filled with repaired OCR plate 43A-001.23');
  assert.equal(p1.expiry, '20/12/2027', 'Newer expiry (20/12/2027 > 01/06/2026) must replace old expiry');

  // Upload an OLDER inspection cert (01/05/2025) -> Smart Merge must KEEP 20/12/2027!
  const itemOlder = {
    ...itemA,
    id: 'ui_eq_old',
    name: 'IMG_OLD.jpg',
    fingerprint: 'fp_equip_panther1_2025',
    preOcrTables: [[
      ['Tên phương tiện', 'Biển số', 'Số lượng', 'Hạn đăng kiểm'],
      ['Xe chữa cháy PANTHER 1', '43A-001.23', '1', '01/05/2025']
    ]]
  };
  await sandbox.tryAutoCommitIntakeItem(itemOlder);
  const p1AfterOld = vm.runInContext(`equipItems.find(x => x.id === 'eq_p1')`, sandbox);
  assert.equal(p1AfterOld.expiry, '20/12/2027', 'Older expiry date must NOT overwrite newer existing expiry');

  // Upload a CONFLICTING plate number for Panther 2 (43A-999.99 != 43A-002.45) -> MUST pause with status=conflict!
  const itemConflict = {
    ...itemA,
    id: 'ui_eq_conflict',
    name: 'IMG_CONFLICT.jpg',
    fingerprint: 'fp_equip_conflict',
    preOcrTables: [[
      ['Tên phương tiện', 'Biển số', 'Số lượng', 'Hạn đăng kiểm'],
      ['Xe chữa cháy PANTHER 2', '43A-999.99', '1', '20/12/2028']
    ]]
  };
  const conflictRes = await sandbox.tryAutoCommitIntakeItem(itemConflict);
  assert.equal(conflictRes.autoCommitted, false, 'Conflicting license plate must NOT auto-commit');
  assert.equal(conflictRes.status, 'conflict');
}

// 3. Auto-Commit >= 90% on Leave Slip (File B) + Conflict detection when different leave code exists on same day
let fileBLogId = '';
{
  const itemB = {
    id: 'ui_lv_b',
    file: { name: 'z99112233.jpg' },
    name: 'z99112233.jpg',
    size: 38000,
    ext: 'jpg',
    type: 'leave_slip',
    subKind: 'slip_image',
    confidence: 97,
    preOcrText: 'ĐƠN XIN NGHỈ PHÉP NĂM\nHọ và tên: Nguyễn Thanh Quý\nMã nhân viên: 009860\nĐề nghị được nghỉ phép từ ngày 10/08/2026 đến ngày 12/08/2026.',
    fingerprint: 'fp_leave_quy_aug2026',
    isDuplicate: false,
    selected: true
  };

  const resB = await sandbox.tryAutoCommitIntakeItem(itemB);
  assert.equal(resB.autoCommitted, true, 'Clean leave slip >= 90% must auto-commit');
  fileBLogId = resB.logEntry.id;

  const lvCount = vm.runInContext(`annualLedger.leaveEntries.filter(x => x.name === 'Nguyễn Thanh Quý').length`, sandbox);
  const schedLvCount = vm.runInContext(`state.leaves.length`, sandbox);
  assert.equal(lvCount, 3, '3 leave days (10/08..12/08) must be written to Tab 11 Annual Ledger');
  assert.equal(schedLvCount, 1, 'Leave range must also be linked to Tab 2 state.leaves');

  // Duplicate check: uploading the exact same content under a different filename is caught by findDuplicateIntakeFingerprint
  const dupHit = sandbox.findDuplicateIntakeFingerprint('fp_leave_quy_aug2026');
  assert.ok(dupHit && dupHit.fileName === 'z99112233.jpg', 'Content fingerprint must be recorded against duplicate re-uploads');

  // Conflict check: uploading a sick leave (OM) slip on overlapping date 11/08/2026 for Quý -> MUST pause!
  const itemLvConflict = {
    ...itemB,
    id: 'ui_lv_conflict',
    name: 'GiayOm_Quy.jpg',
    fingerprint: 'fp_leave_quy_om_conflict',
    preOcrText: 'GIẤY NGHỈ ỐM ĐIỀU TRỊ BỆNH VIỆN\nHọ và tên: Nguyễn Thanh Quý (MNV: 009860)\nTừ ngày 11/08/2026 đến ngày 13/08/2026.'
  };
  const lvConflictRes = await sandbox.tryAutoCommitIntakeItem(itemLvConflict);
  assert.equal(lvConflictRes.autoCommitted, false, 'Conflicting leave type (OM vs F) on same date must pause for review');
  assert.equal(lvConflictRes.status, 'conflict');
}

// 4. Auto-Commit >= 90% on Personal Info (Tab 5): fills empty phone/address, pauses on conflicting CCCD
{
  const itemInfoOk = {
    id: 'ui_info_ok',
    file: { name: 'TrichNgang.jpg' },
    name: 'TrichNgang.jpg',
    size: 29000,
    ext: 'jpg',
    type: 'personal_info',
    subKind: 'jpg',
    confidence: 95,
    preOcrTables: [[
      ['MNV', 'Họ và tên', 'Số điện thoại', 'Địa chỉ'],
      ['009860', 'Nguyễn Thanh Quý', '0905123456', 'Hải Châu, Đà Nẵng']
    ]],
    fingerprint: 'fp_info_quy_ok',
    isDuplicate: false,
    selected: true
  };
  const infoRes = await sandbox.tryAutoCommitIntakeItem(itemInfoOk);
  assert.equal(infoRes.autoCommitted, true, 'Empty fields on exact-matched staff must auto-fill');
  assert.equal(sandbox.records[0].sdt, '0905123456');
  assert.equal(sandbox.records[0].noiO, 'Hải Châu, Đà Nẵng');

  // Conflicting CCCD on same staff -> MUST pause!
  const itemInfoConflict = {
    ...itemInfoOk,
    id: 'ui_info_conflict',
    fingerprint: 'fp_info_quy_cccd_conflict',
    preOcrTables: [[
      ['MNV', 'Họ và tên', 'CCCD'],
      ['009860', 'Nguyễn Thanh Quý', '049099999999']
    ]]
  };
  const cccdConflict = await sandbox.tryAutoCommitIntakeItem(itemInfoConflict);
  assert.equal(cccdConflict.autoCommitted, false, 'Different CCCD must never overwrite silently');
  assert.equal(cccdConflict.status, 'conflict');
  assert.equal(sandbox.records[0].cccd, '049068018818', 'Original CCCD must stay untouched');
}

// 5. Surgical 1-Click Per-File Undo: Undo File A (Panther 1) WITHOUT disturbing File B (Quý's leave slip) or Info Hub!
{
  const undoRes = await sandbox.undoAutoIntakeLogEntry(fileALogId);
  assert.equal(undoRes.ok, true, 'Per-file 1-click undo must succeed');

  const p1Restored = vm.runInContext(`equipItems.find(x => x.id === 'eq_p1')`, sandbox);
  assert.equal(p1Restored.plateNo, '', 'Panther 1 plateNo must revert to pre-File-A empty state');
  assert.equal(p1Restored.expiry, '01/06/2026', 'Panther 1 expiry must revert to 01/06/2026');
  assert.equal(sandbox.findDuplicateIntakeFingerprint('fp_equip_panther1_2027'), null, 'Undone file fingerprint must be cleared so user can re-upload');

  // File B (Leave slip) and Personal Info must remain 100% intact!
  const lvStillThere = vm.runInContext(`annualLedger.leaveEntries.filter(x => x.name === 'Nguyễn Thanh Quý').length`, sandbox);
  assert.equal(lvStillThere, 3, 'Undoing File A must NOT wipe File B leave entries');
  assert.equal(sandbox.records[0].sdt, '0905123456', 'Undoing File A must NOT wipe Personal Info updates');

  // Now undo File B as well
  const undoB = await sandbox.undoAutoIntakeLogEntry(fileBLogId);
  assert.equal(undoB.ok, true);
  const lvAfterUndoB = vm.runInContext(`annualLedger.leaveEntries.filter(x => x.name === 'Nguyễn Thanh Quý').length`, sandbox);
  const schedLvAfterUndoB = vm.runInContext(`state.leaves.length`, sandbox);
  assert.equal(lvAfterUndoB, 0, 'Undoing File B must remove its 3 leave days from Annual Ledger');
  assert.equal(schedLvAfterUndoB, 0, 'Undoing File B must restore state.leaves');
}

console.log('✅ ALL AUTO-COMMIT >=90%, SMART MERGE, CONFLICT PAUSE & SURGICAL 1-CLICK UNDO TESTS PASSED!');
