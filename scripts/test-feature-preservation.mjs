#!/usr/bin/env node
/**
 * Giai đoạn 0 — Bộ kiểm thử Khóa Bảo Toàn 100% Tính Năng (Feature Preservation Gate)
 *
 * Bảo đảm KHÔNG chỉnh sửa bất kỳ 1 tính năng/nghiệp vụ nào hiện có trước và trong khi
 * nâng cấp lưu trữ 3 tầng, thiết kế lại giao diện di động, hoặc đóng gói App Windows/Android.
 *
 * Cách dùng:
 *   node scripts/test-feature-preservation.mjs                  # Kiểm tra khớp 100% baseline
 *   node scripts/test-feature-preservation.mjs --update-baseline # Chỉ dùng 1 lần khi tạo baseline gốc
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const ROOT = process.cwd();
const BASELINE_PATH = path.join(ROOT, 'scripts', 'feature-baseline.json');

// 11 tệp nghiệp vụ lõi ĐÓNG BĂNG TUYỆT ĐỐI trong suốt quá trình nâng cấp giao diện & đóng gói
const FROZEN_BUSINESS_FILES = [
  'js/02-zip-openxml.js',
  'js/03-hr-teams.js',
  'js/04-schedule-engine.js',
  'js/05-attendance-engine.js',
  'js/06-export-excel.js',
  'js/07-sched-ui-modals.js',
  'js/08-training-db-ui.js',
  'js/09-ocr-import-export.js',
  'js/09b-smart-import.js',
  'js/09c-hr-export.js',
  'js/09d-cv-canvas.js',
  'js/10-batch-radar-backup.js',
  'js/13-security-crypto.js',
  'js/14-personal-info-hub.js'
];

const REQUIRED_DOM_IDS = [
  'tab-dash', 'tab-hr', 'tab-sched', 'tab-att', 'tab-exp',
  'tab-search', 'tab-ocr', 'tab-batch', 'tab-radar', 'tab-sync',
  'hrTeamBoard', 'tblSched', 'attGridWrap', 'securityCenterCard',
  'driveEmailBackupBox', 'mobileBottomNav', 'quickSearchModal',
  'smartExportModal', 'editModal', 'modalWrap', 'toastWrap'
];

const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const sha256 = txt => crypto.createHash('sha256').update(txt, 'utf8').digest('hex');

function computeFrozenHashes() {
  const map = {};
  for (const rel of FROZEN_BUSINESS_FILES) {
    map[rel] = sha256(read(rel));
  }
  return map;
}

function verifyDomLandmarksAndHandlers() {
  const html = read('index.html');
  for (const id of REQUIRED_DOM_IDS) {
    assert.ok(
      html.includes(`id="${id}"`),
      `Thiếu phần tử DOM cốt lõi #${id} trong index.html`
    );
  }
  const jsRefs = [...html.matchAll(/<script\s+src=["'](\.\/js\/[^"']+)["']><\/script>/gi)].map(m => m[1]);
  const allJs = jsRefs.map(r => read(r.replace(/^\.\//, ''))).join('\n;\n');

  const handlerMatches = [...html.matchAll(/\bon(?:click|change|input|submit)=["']([^"']+)["']/gi)];
  const missingHandlers = [];
  for (const m of handlerMatches) {
    const fnMatches = [...m[1].matchAll(/\b([a-zA-Z_$][\w$]*)\s*\(/g)].map(x => x[1]);
    for (const fn of fnMatches) {
      if (['if', 'for', 'while', 'switch', 'return', 'alert', 'confirm', 'prompt', 'Number', 'String', 'Boolean', 'Date', 'Math', 'parseInt', 'parseFloat', 'encodeURIComponent', 'setTimeout', 'clearTimeout', 'getElementById', 'querySelector', 'querySelectorAll', 'closest', 'click', 'focus', 'blur', 'select', 'preventDefault', 'stopPropagation', 'add', 'remove', 'toggle', 'contains', 'writeText', 'reload', 'print', 'open', 'close'].includes(fn)) {
        continue;
      }
      const rx = new RegExp(`(?:function\\s+${fn}\\b|(?:const|let|var)\\s+${fn}\\s*=|window\\.${fn}\\s*=)`);
      if (!rx.test(allJs)) {
        missingHandlers.push(fn);
      }
    }
  }
  assert.deepEqual(
    [...new Set(missingHandlers)],
    [],
    `Phát hiện handler HTML không có hàm tương ứng: ${missingHandlers.join(', ')}`
  );
  return { requiredDomCount: REQUIRED_DOM_IDS.length, htmlHandlerCount: handlerMatches.length };
}

function runGoldenBusinessSnapshot() {
  const memStorage = new Map();
  const noopEl = {
    value: '',
    textContent: '',
    innerHTML: '',
    checked: false,
    hidden: false,
    style: {},
    dataset: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    setAttribute() {},
    getAttribute() { return ''; },
    appendChild() {},
    addEventListener() {},
    remove() {}
  };

  const sandbox = {
    console,
    Math,
    Date,
    JSON,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    Map,
    Set,
    Promise,
    Error,
    Uint8Array,
    Int32Array,
    Float32Array,
    Intl,
    setTimeout: () => 0,
    clearTimeout: () => {},
    localStorage: {
      getItem: k => (memStorage.has(k) ? memStorage.get(k) : null),
      setItem: (k, v) => memStorage.set(k, String(v)),
      removeItem: k => memStorage.delete(k)
    },
    document: {
      documentElement: noopEl,
      querySelector: () => ({ ...noopEl }),
      querySelectorAll: () => [],
      getElementById: () => ({ ...noopEl }),
      createElement: () => ({ ...noopEl })
    },
    window: null,
    navigator: { userAgent: 'NodeGoldenTest' },
    renderAll: () => {},
    renderHrTab: () => {},
    renderScheduleTab: () => {},
    renderAttendanceTab: () => {},
    renderDashboardTab: () => {},
    syncControlsFromState: () => {},
    syncScheduleStaffToRecords: () => {},
    syncStaffListToHrRecords: () => {}
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);

  for (const rel of ['js/01-core-state.js', 'js/03-hr-teams.js', 'js/04-schedule-engine.js', 'js/05-attendance-engine.js']) {
    vm.runInContext(read(rel), sandbox, { filename: rel });
  }

  const snapshot = vm.runInContext(`(() => {
    loadSampleCHKN();
    state.config.schedStart = '2026-05-01';
    state.config.schedDays = 30;
    state.config.attYear = 2026;
    state.config.attMonth = 5;
    state.config.normHours = calcStandardMonthHours(2026, 5);
    // Thêm 2 kỳ nghỉ phép cố định để kiểm thử thuật toán tăng cường + chấm công
    const p1 = state.staff.find(p => p.active && p.team === 1);
    const p2 = state.staff.find(p => p.active && p.team === 2 && p.group === 'LX');
    state.schedDays = {};
    state.leaves = [];
    if (p1) state.leaves.push({ id: 901, pid: p1.id, code: 'F', from: '2026-05-02', to: '2026-05-04', doc: 'TEST-F' });
    if (p2) state.leaves.push({ id: 902, pid: p2.id, code: 'OM', from: '2026-05-05', to: '2026-05-06', doc: 'TEST-OM' });

    generateSchedule(true);
    const att = computeMonthAttendance();

    const staffSummary = state.staff.map(s => ({
      id: s.id, name: s.name, group: s.group, team: s.team, station: s.station || '', atv: !!s.atv, active: !!s.active
    }));

    const schedSummary = Object.keys(state.schedDays).sort().map(iso => {
      const d = state.schedDays[iso];
      return {
        iso,
        teams: d.teams,
        shifts: (d.shifts || []).map(sh => ({
          idx: sh.idx,
          team: sh.team,
          subs: (sh.subs || []).map(x => ({ aPid: x.aPid, rPid: x.rPid, why: x.why }))
        }))
      };
    });

    const attRows = (att && Array.isArray(att.rows) ? att.rows : []).map(r => ({
      pid: r.p ? r.p.id : null,
      totalH: r.totalH,
      nightH: r.nightH,
      sunH: r.sunH,
      holH: r.holH,
      otH: r.otH,
      leaveCnt: r.leaveCnt
    }));

    return {
      staffCount: staffSummary.length,
      schedDayCount: schedSummary.length,
      attRowCount: attRows.length,
      staffHash: JSON.stringify(staffSummary),
      schedHash: JSON.stringify(schedSummary),
      attHash: JSON.stringify(attRows)
    };
  })()`, sandbox);

  return {
    staffCount: snapshot.staffCount,
    schedDayCount: snapshot.schedDayCount,
    attRowCount: snapshot.attRowCount,
    staffSha256: sha256(snapshot.staffHash),
    schedSha256: sha256(snapshot.schedHash),
    attSha256: sha256(snapshot.attHash)
  };
}

function main() {
  const isUpdate = process.argv.includes('--update-baseline');
  const frozenHashes = computeFrozenHashes();
  const domStats = verifyDomLandmarksAndHandlers();
  const golden = runGoldenBusinessSnapshot();

  assert.ok(golden.staffCount > 0, 'Dữ liệu mẫu nhân sự không được rỗng');
  assert.equal(golden.schedDayCount, 30, 'Lịch trực mẫu phải đủ 30 ngày');
  assert.ok(golden.attRowCount > 0, 'Bảng chấm công mẫu phải có dòng dữ liệu');

  if (isUpdate) {
    const baseline = {
      generatedAt: new Date().toISOString(),
      frozenBusinessFiles: frozenHashes,
      goldenSnapshot: golden
    };
    fs.writeFileSync(BASELINE_PATH, JSON.stringify(baseline, null, 2) + '\n', 'utf8');
    console.log(`✅ Đã tạo baseline bảo toàn tính năng tại scripts/feature-baseline.json`);
    console.log(`   - Khóa ${FROZEN_BUSINESS_FILES.length} tệp nghiệp vụ lõi`);
    console.log(`   - DOM landmarks: ${domStats.requiredDomCount}, HTML handlers: ${domStats.htmlHandlerCount}`);
    console.log(`   - Golden snapshot: ${golden.staffCount} nhân sự, ${golden.schedDayCount} ngày trực, ${golden.attRowCount} dòng chấm công`);
    return;
  }

  assert.ok(fs.existsSync(BASELINE_PATH), 'Chưa có scripts/feature-baseline.json — hãy chạy với --update-baseline trước.');
  const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));

  // 1. Kiểm tra 11 tệp nghiệp vụ lõi KHÔNG BỊ CHỈNH SỬA 1 BYTE NÀO
  const drifted = [];
  for (const [rel, expectedHash] of Object.entries(baseline.frozenBusinessFiles)) {
    if (frozenHashes[rel] !== expectedHash) {
      drifted.push(rel);
    }
  }
  assert.deepEqual(
    drifted,
    [],
    `VI PHẠM KHÓA TÍNH NĂNG: Các tệp nghiệp vụ đóng băng đã bị thay đổi: ${drifted.join(', ')}`
  );

  // 2. Kiểm tra Golden Snapshot nghiệp vụ khớp tuyệt đối 100%
  assert.deepEqual(
    golden,
    baseline.goldenSnapshot,
    'VI PHẠM BẢO TOÀN NGHIỆP VỤ: Kết quả chia lịch / chấm công khác với baseline gốc!'
  );

  console.log(`✅ BẢO TOÀN 100% TÍNH NĂNG ĐẠT!`);
  console.log(`   - ${FROZEN_BUSINESS_FILES.length}/${FROZEN_BUSINESS_FILES.length} tệp nghiệp vụ lõi nguyên vẹn 100% (0 byte thay đổi)`);
  console.log(`   - ${domStats.requiredDomCount} DOM landmarks & ${domStats.htmlHandlerCount} HTML handlers hợp lệ`);
  console.log(`   - Golden snapshot (chia lịch 4 tổ + tăng cường + chấm công Mẫu 1/2/3): KHỚP TUYỆT ĐỐI 100%`);
}

main();
