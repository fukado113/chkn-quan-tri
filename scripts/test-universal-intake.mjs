#!/usr/bin/env node
/**
 * Kiểm thử đơn vị cho Cổng Nạp Mọi File Thông Minh (js/18-universal-intake.js)
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const ROOT = process.cwd();
const code = fs.readFileSync(path.join(ROOT, 'js/18-universal-intake.js'), 'utf8');

const dispatched = [];
const sandbox = {
  console, Math, Date, JSON, Array, Object, String, Number, Boolean, RegExp, Map, Set, Promise, Error,
  setTimeout: fn => fn(),
  Event: class FakeEvent { constructor(t) { this.type = t; } },
  document: {
    getElementById: id => ({
      id,
      classList: { add() {}, remove() {} },
      dispatchEvent: () => dispatched.push(`input:${id}`),
      dataset: {}
    }),
    querySelectorAll: () => []
  },
  addEventListener: () => {},
  esc: s => String(s ?? ''),
  switchTab: tab => dispatched.push(`tab:${tab}`),
  showToast: () => {},
  state: {
    staff: [
      { id: 1, code: '009860', name: 'Nguyễn Thanh Quý', team: 4, active: true },
      { id: 2, code: '009872', name: 'Nguyễn Bội', team: 1, active: true }
    ]
  },
  records: [],
  subjectCatalog: ['PCCC cơ sở', 'An toàn lao động', 'Cứu nạn cứu hộ', 'Lái xe chữa cháy'],
  openImportScheduleModal: opts => dispatched.push(`schedModal:${opts && opts.fromAttendance ? 'att' : 'sched'}`),
  importExternalScheduleToAnnualLedger: async f => dispatched.push(`annualSched:${f.name}`),
  importLeaveSlipToAnnualAndSchedule: async files => dispatched.push(`leaveSlip:${files.length}`),
  handleInfoHubFilesSelected: async files => dispatched.push(`infoHub:${files.length}`),
  handleEquipFilesSelected: async files => dispatched.push(`equip:${files.length}`),
  handleBulkAvatarFilesSelected: async files => dispatched.push(`avatars:${files.length}`),
  smartImportFiles: async files => dispatched.push(`smartImport:${files.length}`),
  importFullRecoveryKitFile: async f => dispatched.push(`recoveryKit:${f.name}`),
  importAnnualLedgerJson: async f => dispatched.push(`annualJson:${f.name}`),
  importUniversalJsonFile: async f => dispatched.push(`universalJson:${f.name}`)
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(code, sandbox, { filename: 'js/18-universal-intake.js' });
const code18b = fs.readFileSync(path.join(ROOT, 'js/18b-auto-commit-undo.js'), 'utf8');
vm.runInContext(code18b, sandbox, { filename: 'js/18b-auto-commit-undo.js' });

const staffList = sandbox.uiGetStaffList();
const subjectTokens = sandbox.uiGetSubjectTokens();

// 1. Lịch trực Word
const c1 = sandbox.classifyIntakeDocument({
  fileName: 'LichTruc_Thang06_2026.docx',
  ext: 'docx',
  textSample: 'LỊCH TRỰC CA THÁNG 6\nNgày | Ca ngày | Ca đêm | Ra ca\n01/06 | Tổ 1 | Tổ 2 | Tổ 3\n02/06 | 03/06 | 04/06 | 05/06 | 06/06',
  staffList,
  subjectTokens
});
assert.equal(c1.type, 'schedule', 'Phải nhận diện đúng Lịch trực Word');
assert.equal(c1.crossLink, true, 'Lịch trực mặc định bật liên kết Sổ Năm');

// 2. Đơn xin nghỉ phép PDF
const c2 = sandbox.classifyIntakeDocument({
  fileName: 'Don_Nghi_Phep_Quy.pdf',
  ext: 'pdf',
  textSample: 'CỘNG HÒA XHCN VIỆT NAM\nĐƠN XIN NGHỈ PHÉP NĂM\nHọ tên: Nguyễn Thanh Quý\nXin nghỉ phép từ ngày 10/05/2026 đến ngày 12/05/2026',
  staffList,
  subjectTokens
});
assert.equal(c2.type, 'leave_slip', 'Phải nhận diện đúng Đơn / Giấy nghỉ phép');

// 3. Quyết định đào tạo PDF
const c3 = sandbox.classifyIntakeDocument({
  fileName: 'QD_245_HuanLuyen_PCCC.pdf',
  ext: 'pdf',
  textSample: 'QUYẾT ĐỊNH Về việc công nhận kết quả huấn luyện định kỳ PCCC cơ sở, An toàn lao động và Cứu nạn cứu hộ. Cấp giấy chứng nhận ngày cấp 15/03/2026.',
  staffList,
  subjectTokens
});
assert.equal(c3.type, 'training_decision', 'Phải nhận diện đúng Quyết định đào tạo');
assert.equal(c3.subKind, 'ocr_pdf');

// 4. Thông tin cá nhân A-Z (Excel)
const c4 = sandbox.classifyIntakeDocument({
  fileName: 'TrichNgang_NhanSu_CHKN.xlsx',
  ext: 'xlsx',
  headerCells: ['STT', 'MNV', 'Họ và tên', 'Ngày sinh', 'CCCD', 'Số điện thoại', 'Trình độ'],
  textSample: 'MNV Họ và tên Ngày sinh CCCD Số điện thoại Trình độ Địa chỉ',
  staffList,
  subjectTokens
});
assert.equal(c4.type, 'personal_info', 'Phải nhận diện đúng Hồ sơ thông tin cá nhân');

// 5. Danh sách Tổ trực (Tab 1)
const c5 = sandbox.classifyIntakeDocument({
  fileName: 'DanhSach_PhanTo_Truc_CHKN.xlsx',
  ext: 'xlsx',
  headerCells: ['STT', 'Họ và tên', 'Tổ trực', 'Chức danh'],
  textSample: 'Danh sách phân tổ trực 4 tổ',
  staffList,
  subjectTokens
});
assert.equal(c5.type, 'team_roster', 'Phải nhận diện đúng Danh sách Tổ trực');

// 6. Ảnh thẻ 3x4 khớp nhân sự Đội CHKN
const c6 = sandbox.classifyIntakeDocument({
  fileName: '009860_NguyenThanhQuy.jpg',
  ext: 'jpg',
  staffList,
  subjectTokens
});
assert.equal(c6.type, 'avatars', 'Phải nhận diện đúng Ảnh thẻ 3×4 nhân sự');

// 7. Thiết bị / Phương tiện PCCC (Tab 10)
const c7 = sandbox.classifyIntakeDocument({
  fileName: 'ThongKe_PhuongTien_QD238.docx',
  ext: 'docx',
  textSample: 'Bảng thống kê phương tiện PCCC theo QĐ 238-CHK: Xe chữa cháy Rosenbauer Panther 6x6, lăng phun, vòi chữa cháy, SCBA, máy bơm.',
  staffList,
  subjectTokens
});
assert.equal(c7.type, 'equipment', 'Phải nhận diện đúng Thiết bị PCCC');

// 8. Tệp sao lưu .chknbackup & Sổ Năm .json
const c8a = sandbox.classifyIntakeDocument({ fileName: 'CHKN_2026.chknbackup', ext: 'chknbackup', staffList, subjectTokens });
assert.equal(c8a.type, 'backup_or_template');
assert.equal(c8a.subKind, 'recovery_kit');

const c8b = sandbox.classifyIntakeDocument({
  fileName: 'CHKN_SoNam_2026.json',
  ext: 'json',
  jsonObj: { schema: 'chkn-annual-ledger-v1', leaveEntries: [], otEntries: [] },
  staffList,
  subjectTokens
});
assert.equal(c8b.type, 'backup_or_template');
assert.equal(c8b.subKind, 'annual_json');

// 9. Điều phối trộn lẫn nhiều file cùng lúc + kiểm tra liên kết chéo Lịch trực -> Tab 11 & Tab 3
vm.runInContext(`
  universalIntakeQueue = [
    { id: 'q1', file: { name: 'LichTruc_T6.docx' }, name: 'LichTruc_T6.docx', ext: 'docx', type: 'schedule', subKind: 'external_schedule', crossLink: true, selected: true },
    { id: 'q2', file: { name: 'DonPhep.pdf' }, name: 'DonPhep.pdf', ext: 'pdf', type: 'leave_slip', subKind: 'leave_slip', crossLink: true, selected: true },
    { id: 'q3', file: { name: 'ThietBi.docx' }, name: 'ThietBi.docx', ext: 'docx', type: 'equipment', subKind: 'docx', crossLink: false, selected: true },
    { id: 'q4', file: { name: '009860.jpg' }, name: '009860.jpg', ext: 'jpg', type: 'avatars', subKind: 'avatar', crossLink: false, selected: true }
  ];
`, sandbox);

const execRes = await sandbox.executeUniversalIntakeQueue();
assert.equal(execRes.ok, true, 'Điều phối hàng chờ nhiều loại tệp phải thành công');
assert.ok(dispatched.includes('annualSched:LichTruc_T6.docx'), 'Lịch trực phải tự liên kết gom vào Sổ Năm (Tab 11)');
assert.ok(dispatched.includes('schedModal:att'), 'Lịch trực phải mở hộp thoại đối chiếu & tự chấm công (Tab 3)');
assert.ok(dispatched.includes('input:mdlExtSchedFiles'), 'Phải tự truyền file vào #mdlExtSchedFiles');
assert.ok(dispatched.includes('leaveSlip:1'), 'Giấy nghỉ phép phải gọi importLeaveSlipToAnnualAndSchedule');
assert.ok(dispatched.includes('equip:1'), 'Thiết bị PCCC phải gọi handleEquipFilesSelected');
assert.ok(dispatched.includes('avatars:1'), 'Ảnh thẻ 3×4 phải gọi handleBulkAvatarFilesSelected');

// 10. Kiểm thử tự động chuyển PDF Quyết định sang Google Drive OCR (uploadToInbox) -> analyzeScannedPages -> tự lưu vào thư mục Drive
let analyzedPages = null;
const bridgeActions = [];
sandbox.btoa = s => Buffer.from(s, 'binary').toString('base64');
sandbox.Uint8Array = Uint8Array;
sandbox.isDriveBridgeConfigured = () => true;
sandbox.updateOcrProgress = () => {};
sandbox.analyzeScannedPages = pages => { analyzedPages = pages; };
sandbox.callDriveBridge = async (action, payload) => {
  bridgeActions.push(action);
  if (action === 'uploadToInbox') {
    assert.equal(payload.fileName, 'QD_3960_CHKNB.pdf');
    return {
      ok: true,
      id: 'drv_123',
      item: {
        id: 'drv_123',
        ocrOk: true,
        method: 'drive_ocr_vi',
        text: 'QUYẾT ĐỊNH 3960/QĐ-CHKNB\n015165 Cao Xuân Đạt\n010221 Lê Chí Công'
      }
    };
  }
  return { ok: true, folderName: '06_KhoTaiLieu_TuPhanLoai/QuyetDinh_DaoTao' };
};

vm.runInContext(`
  universalIntakeQueue = [
    {
      id: 'q10',
      file: {
        name: 'QD_3960_CHKNB.pdf',
        type: 'application/pdf',
        arrayBuffer: async () => new Uint8Array([37, 80, 68, 70]).buffer
      },
      name: 'QD_3960_CHKNB.pdf',
      ext: 'pdf',
      type: 'training_decision',
      subKind: 'ocr_pdf',
      crossLink: true,
      selected: true
    }
  ];
`, sandbox);

const ocrExecRes = await sandbox.executeUniversalIntakeQueue();
assert.equal(ocrExecRes.ok, true);
assert.ok(bridgeActions.includes('uploadToInbox'), 'Phải tự gửi PDF Quyết định lên uploadToInbox để dùng Google Drive OCR');
assert.ok(bridgeActions.includes('archiveClassifiedFile'), 'Phải tự lưu bản gốc vào thư mục QuyetDinh_DaoTao sau khi quét');
assert.ok(Array.isArray(analyzedPages) && analyzedPages.length === 1, 'Phải trả văn bản sạch từ Google OCR thẳng vào analyzeScannedPages');
assert.equal(analyzedPages[0].source, 'google-drive-ocr');
assert.ok(analyzedPages[0].text.includes('Cao Xuân Đạt'), 'Văn bản sạch từ Google OCR phải đi qua nguyên vẹn');

// 11. Kiểm thử Google Drive Pre-OCR 1 lần trên ảnh không có tên rõ ràng (IMG_9999.jpg) -> tự nhận Giấy nghỉ phép + khớp MNV CHKN + tự lưu thư mục Giay_NghiPhep
let archivedCategory = '';
let archivedFileId = '';
sandbox.callDriveBridge = async (action, payload) => {
  if (action === 'uploadToInbox') {
    return {
      ok: true,
      id: 'drv_img_999',
      item: {
        id: 'drv_img_999',
        ocrOk: true,
        method: 'drive_ocr_vi',
        text: 'ĐƠN XIN NGHỈ PHÉP NĂM\nHọ và tên: Nguyễn Thanh Quý (MNV: 009860)\nXin nghỉ phép từ ngày 15/07/2026 đến ngày 17/07/2026.'
      }
    };
  }
  if (action === 'archiveClassifiedFile') {
    archivedCategory = payload.category;
    archivedFileId = payload.fileId;
    return { ok: true, folderName: '06_KhoTaiLieu_TuPhanLoai/Giay_NghiPhep' };
  }
  return { ok: true };
};

const preOcrItem = await sandbox.inspectFileForIntake({
  name: 'IMG_9999.jpg',
  type: 'image/jpeg',
  size: 12345,
  arrayBuffer: async () => new Uint8Array([255, 216, 255]).buffer
});
assert.equal(preOcrItem.usedPreOcr, true, 'Ảnh tài liệu phải tự chạy Google Drive Pre-OCR 1 lần');
assert.equal(preOcrItem.type, 'leave_slip', 'Từ nội dung Pre-OCR phải tự nhận đúng là Giấy nghỉ phép dù tên file là IMG_9999.jpg');
assert.equal(preOcrItem.chknMatches.length, 1, 'Phải tự khớp được nhân sự Đội CHKN Đà Nẵng theo MNV/Tên');
assert.equal(preOcrItem.chknMatches[0].name, 'Nguyễn Thanh Quý');

vm.runInContext('universalIntakeQueue = [preOcrItem];', Object.assign(sandbox, { preOcrItem }));
const arcExec = await sandbox.executeUniversalIntakeQueue();
assert.equal(arcExec.ok, true);
assert.equal(archivedCategory, 'leave_slip', 'Phải tự lưu bản gốc vào thư mục phân loại leave_slip (Giay_NghiPhep)');
assert.equal(archivedFileId, 'drv_img_999', 'Phải di chuyển đúng fileId đã Pre-OCR thay vì tải lên 2 lần');

// 12. Kiểm thử nhánh equipment giữ nguyên bảng preOcrTables + phân loại giấy đăng kiểm có biển số xe
let equipReceivedArgs = null;
sandbox.handleEquipFilesSelected = async (files, preParsedList) => {
  equipReceivedArgs = { files, preParsedList };
};
const regCls = sandbox.classifyIntakeDocument({
  fileName: 'IMG_2026.jpg',
  ext: 'txt',
  textSample: 'GIẤY CHỨNG NHẬN ĐĂNG KIỂM\nBiển kiểm soát: 43A-001.23\nXe chữa cháy Rosenbauer Panther 6x6',
  staffList,
  subjectTokens
});
assert.equal(regCls.type, 'equipment', 'Phải nhận diện giấy đăng kiểm xe chữa cháy vào Tab 10');

vm.runInContext(`
  universalIntakeQueue = [
    {
      id: 'q12',
      file: { name: 'BangThietBi.jpg', type: 'image/jpeg', arrayBuffer: async () => new Uint8Array([1,2,3]).buffer },
      name: 'BangThietBi.jpg',
      ext: 'jpg',
      type: 'equipment',
      subKind: 'txt',
      preOcrText: 'Xe chữa cháy Panther',
      preOcrTables: [[['Tên thiết bị', 'Biển số'], ['Panther 1', '43A-001.23']]],
      crossLink: false,
      selected: true
    }
  ];
`, sandbox);
await sandbox.executeUniversalIntakeQueue();
assert.ok(equipReceivedArgs && Array.isArray(equipReceivedArgs.preParsedList), 'Phải truyền preParsedList sang handleEquipFilesSelected');
assert.equal(equipReceivedArgs.preParsedList[0].tables.length, 1, 'Không được làm mất bảng preOcrTables khi chuyển sang Tab 10');
assert.equal(equipReceivedArgs.files[0].name, 'BangThietBi.jpg', 'Phải truyền nguyên file gốc thay vì file .txt phẳng');

console.log('✅ Tất cả 12/12 kịch bản kiểm thử Cổng Nạp 1 Ô Duy Nhất + Truyền bảng OCR Tab 10 + Pre-OCR đều ĐẠT!');
