#!/usr/bin/env node
/**
 * Kiểm thử đơn vị cho Tab 6 mở rộng — Duyệt nhiều môn theo từng nhân sự & Soi trang gốc (js/20-ocr-multi-subject.js)
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const ROOT = process.cwd();
const code = fs.readFileSync(path.join(ROOT, 'js/20-ocr-multi-subject.js'), 'utf8');

const historyBatches = [];
let savedDb = null;
const domVals = {
  omNewSubName: 'Cứu hộ tàu bay nâng cao',
  omNewSubCycle: '1',
  ocrYear: '11/2026',
  ocrRetrain: '11/2027',
  ocrDecision: '3960/QĐ-CHKNB'
};

const sandbox = {
  console, Math, Date, JSON, Array, Object, String, Number, Boolean, RegExp, Map, Set, Promise, Error,
  esc: s => String(s ?? ''),
  extractCleanMnv: m => String(m || '').trim(),
  ensureRecordShape: r => ({ ...r, trainings: Array.isArray(r.trainings) ? r.trainings.slice() : [] }),
  document: {
    getElementById: id => (id in domVals ? { value: domVals[id] } : null),
    querySelectorAll: sel => {
      if (sel === '.ocr-row-chk') {
        return [
          { checked: true, dataset: { idx: '0' } },
          { checked: true, dataset: { idx: '1' } }
        ];
      }
      return [];
    },
    querySelector: () => null
  },
  addEventListener: () => {},
  showToast: () => {},
  subjectCatalog: [
    { stt: 1, name: 'PCCC cơ sở (ĐK 1 năm)', cycle: 1 },
    { stt: 2, name: 'Lái xe chữa cháy (ĐK 2 năm)', cycle: 2 }
  ],
  records: [
    { mnv: '009860', hoTen: 'Nguyễn Thanh Quý', trainings: [] },
    { mnv: '015165', hoTen: 'Cao Xuân Đạt', trainings: [] }
  ],
  currentOcrMatches: [
    { page: 8, mnv: '009860', hoTen: 'Nguyễn Thanh Quý', code: '2026/CHTB/01', checked: true },
    { page: 8, mnv: '015165', hoTen: 'Cao Xuân Đạt', code: '2026/CHTB/02', checked: true }
  ],
  lastScannedPages: [
    {
      page: 8,
      text: 'BẢNG ĐIỂM\nTên khóa học: Bồi dưỡng nghiệp vụ vận hành, khai thác bộ thiết bị cứu hộ tàu bay năm 2026\n36 012798 Đặng Ngọc\n37 015165 Cao Xuân Đạt 28/02/1996 Cảng hàng không quốc tế Đà Nẵng 95.2 Giỏi'
    }
  ],
  saveAllToDB: async list => { savedDb = list; },
  recordTrainingUpdateHistory: batch => historyBatches.push(batch),
  renderOcrMatchesTable: () => {},
  commitOcrResultsToDb: async () => ({ orig: true })
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(code, sandbox, { filename: 'js/20-ocr-multi-subject.js' });

// 1. Thêm nhanh 1 môn mới ngay trong bảng duyệt
const newSub = sandbox.quickAddOcrMultiSubject();
assert.ok(newSub, 'Phải thêm nhanh được môn mới');
assert.equal(newSub.stt, 3);
assert.equal(newSub.name, 'Cứu hộ tàu bay nâng cao (ĐK 1 năm)');

// 2. Bật thêm môn 1 và môn 2 cho Quyết định này -> Gắn 3 môn cho Quý, 1 môn cho Đạt
sandbox.toggleOcrDecisionSubject(1);
sandbox.toggleOcrDecisionSubject(2);
// Quý (009860): 3 môn (1, 2, 3)
sandbox.toggleOcrRowSubject('009860', 2);
sandbox.toggleOcrRowSubject('009860', 3);
// Đạt (015165): chỉ giữ 1 môn (3) -> bỏ môn 1 nếu đã tự gợi ý, bật môn 3
if (sandbox.getOcrRowSelectedSubjects('015165').includes(1)) sandbox.toggleOcrRowSubject('015165', 1);
if (!sandbox.getOcrRowSelectedSubjects('015165').includes(3)) sandbox.toggleOcrRowSubject('015165', 3);

assert.equal(sandbox.getOcrRowSelectedSubjects('009860').length, 3, 'Nguyễn Thanh Quý phải được gắn đủ 3 môn');
assert.deepEqual(sandbox.getOcrRowSelectedSubjects('015165'), [3], 'Cao Xuân Đạt chỉ được gắn đúng 1 môn (stt 3)');

// 3. Lưu kết quả -> kiểm tra từng người nhận đúng số môn riêng biệt + ghi lịch sử hoàn tác theo từng môn
const res = await sandbox.commitOcrResultsToDb();
assert.equal(res.ok, true);
assert.equal(res.totalPairsSaved, 4, 'Tổng phải lưu đúng 3 + 1 = 4 lượt môn');
assert.equal(savedDb.find(r => r.mnv === '009860').trainings.length, 3);
assert.equal(savedDb.find(r => r.mnv === '015165').trainings.length, 1);
assert.equal(historyBatches.length, 3, 'Phải ghi đủ 3 đợt lịch sử cập nhật tương ứng 3 môn khác nhau');

// 4. Kiểm tra trích đoạn chữ OCR tô vàng & tiêu đề khóa học phía trên cho Cao Xuân Đạt
const ctx = sandbox.extractOcrContextForMatch(sandbox.currentOcrMatches[1]);
assert.ok(ctx.detectedHeading.includes('cứu hộ tàu bay'), 'Phải tự trích được dòng tiêu đề khóa học phía trên');
assert.ok(ctx.snippetLines.some(l => l.isHit && l.text.includes('Cao Xuân Đạt')), 'Phải tô sáng vàng đúng dòng có Cao Xuân Đạt');

console.log('✅ Tất cả 4/4 kịch bản kiểm thử Duyệt nhiều môn theo từng nhân sự & Soi trang gốc PDF (Tab 6) đều ĐẠT!');
