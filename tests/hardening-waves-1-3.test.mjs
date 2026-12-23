#!/usr/bin/env node
/**
 * Bộ kiểm thử hồi quy cho 3 đợt nâng cấp chất lượng & kiến trúc (v3.7.0):
 *  - Đợt 1: emailBackupTrigger, folder-boundary fileId GAS, wipeLocalDeviceSafely IDB,
 *           subjectCatalog trong Két 3 tầng, Safe Sandbox keys/loadEquipItems,
 *           Hoàn tác phẫu thuật leave_slip không ghi đè file nạp sau, boundary MNV ảnh thẻ, XSS Sync Guard.
 *  - Đợt 2: Tách rate-limit PIN vs Token, chặn ?pin= trên GET, single-pass OCR uploadToInbox,
 *           đẩy Rollback & Undo Delta nặng sang IndexedDB (chkn_undo_rollback_db).
 *  - Đợt 3: Data Domain Registry (Tab 10 + Tab 11 không monkey-patch chồng lớp),
 *           tái sử dụng helper chuẩn & module tách (09/09b/09c/09d, 18/18b).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';

const ROOT = process.cwd();
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function createMockIndexedDB() {
  const dbs = new Map();
  const deleted = [];
  return {
    deleted,
    open(name) {
      const req = { result: null, onupgradeneeded: null, onsuccess: null, onerror: null };
      queueMicrotask(() => {
        let stores = dbs.get(name);
        const isNew = !stores;
        if (isNew) {
          stores = new Map();
          dbs.set(name, stores);
        }
        const db = {
          objectStoreNames: { contains: s => stores.has(s) },
          createObjectStore: s => { if (!stores.has(s)) stores.set(s, new Map()); },
          close() {},
          transaction(storeName) {
            const st = stores.get(storeName) || new Map();
            const tx = { oncomplete: null, onerror: null };
            return {
              set oncomplete(fn) { tx.oncomplete = fn; },
              set onerror(fn) { tx.onerror = fn; },
              objectStore() {
                return {
                  put(val, key) {
                    st.set(key, val);
                    queueMicrotask(() => { if (tx.oncomplete) tx.oncomplete(); });
                    return {};
                  },
                  get(key) {
                    const r = { result: st.get(key), onsuccess: null, onerror: null };
                    queueMicrotask(() => { if (r.onsuccess) r.onsuccess(); });
                    return r;
                  },
                  getAllKeys() {
                    const r = { result: Array.from(st.keys()), onsuccess: null, onerror: null };
                    queueMicrotask(() => { if (r.onsuccess) r.onsuccess(); });
                    return r;
                  },
                  delete(key) {
                    st.delete(key);
                    queueMicrotask(() => { if (tx.oncomplete) tx.oncomplete(); });
                    return {};
                  }
                };
              }
            };
          }
        };
        req.result = db;
        if (isNew && req.onupgradeneeded) req.onupgradeneeded();
        if (req.onsuccess) req.onsuccess();
      });
      return req;
    },
    deleteDatabase(name) {
      deleted.push(name);
      dbs.delete(name);
      return {};
    }
  };
}

// ============================================================================
// 1. KIỂM THỬ CHKN_Drive_Bridge.gs (v2.7)
// ============================================================================
function createMockGasEnv() {
  const props = new Map();
  const cache = new Map();
  const emails = [];
  let ocrCalls = 0;

  const makeIter = arr => {
    let i = 0;
    return {
      hasNext: () => i < arr.length,
      next: () => arr[i++]
    };
  };

  const allFiles = new Map();
  const makeFolder = (id, name, parent = null) => {
    const subFolders = [];
    const files = [];
    const folder = {
      getId: () => id,
      getName: () => name,
      getUrl: () => `https://drive.google.com/drive/folders/${id}`,
      getParents: () => makeIter(parent ? [parent] : []),
      getFoldersByName: n => makeIter(subFolders.filter(f => f.getName() === n)),
      createFolder: n => {
        const sub = makeFolder(`${id}_${n}`, n, folder);
        subFolders.push(sub);
        return sub;
      },
      getFiles: () => makeIter(files.slice()),
      getFilesByName: n => makeIter(files.filter(f => f.getName() === n)),
      createFile: (a, b, c) => {
        const isBlob = typeof a === 'object' && a !== null && typeof a.getName === 'function';
        const fname = isBlob ? a.getName() : a;
        let content = isBlob ? a.getDataAsString() : String(b || '');
        const mime = isBlob ? a.getContentType() : (c || 'application/json');
        let trashed = false;
        let curParent = folder;
        const fid = `f_${allFiles.size + 1}`;
        const fobj = {
          getId: () => fid,
          getName: () => fname,
          getMimeType: () => mime,
          getSize: () => Buffer.byteLength(content, 'utf8'),
          getUrl: () => `https://drive.google.com/file/d/${fid}`,
          getLastUpdated: () => new Date(),
          isTrashed: () => trashed,
          setTrashed: v => { trashed = !!v; },
          setContent: txt => { content = String(txt); },
          getBlob: () => ({
            getDataAsString: () => content,
            getBytes: () => Array.from(Buffer.from(content, 'utf8'))
          }),
          getParents: () => makeIter(curParent ? [curParent] : []),
          moveTo: dest => { curParent = dest; }
        };
        files.push(fobj);
        allFiles.set(fid, fobj);
        return fobj;
      },
      addFile: () => {},
      removeFile: () => {}
    };
    return folder;
  };

  const driveRoot = makeFolder('DRIVE_ROOT', 'MyDrive', null);
  const foreignFolder = driveRoot.createFolder('Private_Tax_Docs');
  const foreignFile = foreignFolder.createFile('secret.json', '{"secret":1}', 'application/json');

  const sandbox = {
    console, Date, Math, JSON, Object, Array, String, Number, Boolean, RegExp, Error,
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: s => ({
        text: s,
        setMimeType() { return this; },
        getContent() { return s; }
      })
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: k => (props.has(k) ? props.get(k) : null),
        setProperty: (k, v) => props.set(k, String(v))
      })
    },
    CacheService: {
      getScriptCache: () => ({
        get: k => (cache.has(k) ? cache.get(k) : null),
        put: (k, v) => cache.set(k, String(v)),
        remove: k => cache.delete(k)
      })
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => true,
        releaseLock: () => {}
      })
    },
    Session: { getScriptTimeZone: () => 'Asia/Ho_Chi_Minh' },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      computeDigest: (_alg, str) => Array.from(crypto.createHash('sha256').update(String(str), 'utf8').digest()),
      getUuid: () => crypto.randomUUID(),
      formatDate: () => '2026-12-22',
      base64Decode: b64 => Array.from(Buffer.from(String(b64), 'base64')),
      base64Encode: bytes => Buffer.from(bytes).toString('base64'),
      newBlob: (data, mime, name) => {
        const buf = Array.isArray(data) ? Buffer.from(data) : Buffer.from(String(data || ''), 'utf8');
        return {
          getName: () => name || 'blob',
          getContentType: () => mime || 'application/octet-stream',
          getDataAsString: () => buf.toString('utf8'),
          getBytes: () => Array.from(buf)
        };
      }
    },
    MailApp: {
      sendEmail: opts => emails.push(opts),
      getRemainingDailyQuota: () => 99
    },
    DriveApp: {
      getRootFolder: () => driveRoot,
      getFileById: id => {
        if (!allFiles.has(id)) throw new Error('Not found');
        return allFiles.get(id);
      }
    },
    Drive: {
      Files: {
        copy: () => {
          ocrCalls++;
          return { id: 'temp_doc_1' };
        },
        remove: () => {}
      }
    },
    DocumentApp: {
      ElementType: { PAGE_BREAK: 'PAGE_BREAK', INLINE_IMAGE: 'INLINE_IMAGE', PARAGRAPH: 'PARAGRAPH', TABLE: 'TABLE' },
      openById: () => ({
        getBody: () => ({
          getNumChildren: () => 1,
          getChild: () => ({
            getType: () => 'TABLE',
            asTable: () => {
              const rows = [
                ['Biển số', 'Phương tiện'],
                ['43A-001.23', 'Xe Panther 1']
              ];
              return {
                getNumRows: () => rows.length,
                getRow: r => ({
                  getNumCells: () => rows[r].length,
                  getCell: c => ({ getText: () => rows[r][c] })
                })
              };
            }
          }),
          getText: () => '43A-001.23 Xe Panther 1'
        })
      })
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(read('CHKN_Drive_Bridge.gs'), sandbox, { filename: 'CHKN_Drive_Bridge.gs' });
  return { sandbox, foreignFile, emails, getOcrCalls: () => ocrCalls, resetOcrCalls: () => { ocrCalls = 0; } };
}

{
  const { sandbox, foreignFile, emails, getOcrCalls, resetOcrCalls } = createMockGasEnv();
  const post = body => JSON.parse(sandbox.doPost({ postData: { contents: JSON.stringify(body) } }).getContent());

  // 1a. Register device token, then brute-force PIN 6 times -> PIN locked, valid deviceToken still works!
  const reg = post({ action: 'registerDevice', pin: 'CHKN2026', deviceId: 'dev_pc', deviceLabel: 'PC' });
  assert.equal(reg.ok, true);
  for (let i = 0; i < 6; i++) {
    post({ action: 'ping', pin: 'WRONG_PIN' });
  }
  const pinLocked = post({ action: 'ping', pin: 'CHKN2026' });
  assert.equal(pinLocked.code, 'RATE_LIMITED', 'PIN bucket phải bị khóa tạm sau 5 lần sai');
  const tokenStillWorks = post({ action: 'ping', deviceToken: reg.deviceToken, deviceLabel: 'PC' });
  assert.equal(tokenStillWorks.ok, true, 'Device token hợp lệ KHÔNG được bị DoS khi kẻ lạ dò PIN');

  // 1b. doGet must reject ?action=ping&pin=...
  const getPin = JSON.parse(sandbox.doGet({ parameter: { action: 'ping', pin: 'CHKN2026' } }).getContent());
  assert.equal(getPin.ok, false);
  assert.equal(getPin.code, 'PIN_IN_QUERY_DISALLOWED', 'doGet phải chặn truyền PIN trên URL');

  // 1c. Folder-boundary enforcement: foreign file outside CHKN_QuanTri_DuLieu MUST be blocked
  for (const act of ['restoreBackup', 'getInboxFileBase64', 'markInboxDone', 'archiveClassifiedFile']) {
    const blocked = post({ action: act, deviceToken: reg.deviceToken, fileId: foreignFile.getId(), category: 'other' });
    assert.equal(blocked.ok, false, `${act} phải từ chối fileId ngoài thư mục CHKN`);
    assert.equal(blocked.code, 'FORBIDDEN_FILE', `${act} phải trả mã FORBIDDEN_FILE`);
  }

  // 1d. uploadToInbox must run OCR strictly ONCE and return both item & tables
  resetOcrCalls();
  const up = post({
    action: 'uploadToInbox',
    deviceToken: reg.deviceToken,
    fileName: 'xe.jpg',
    mimeType: 'image/jpeg',
    base64: Buffer.from('fakejpg').toString('base64')
  });
  assert.equal(up.ok, true);
  assert.equal(getOcrCalls(), 1, 'uploadToInbox chỉ được gọi Drive OCR đúng 1 lần');
  assert.equal(up.tables.length, 1, 'uploadToInbox vẫn phải trả bảng OCR');
  assert.ok(up.item && up.item.text.includes('43A-001.23'));

  // 1e. Authorized inbox file can be fetched via getInboxFileBase64
  const inboxRead = post({ action: 'getInboxFileBase64', deviceToken: reg.deviceToken, fileId: up.id });
  assert.equal(inboxRead.ok, true, 'File nằm trong thư mục Inbox CHKN phải đọc được bình thường');

  // 1f. emailBackupTrigger must succeed using ensureStructure() (no ReferenceError!)
  post({ action: 'pushCore', deviceToken: reg.deviceToken, payload: { records: [{ mnv: '009860' }], schedSuite: { staff: [] } } });
  post({ action: 'setEmailBackupConfig', deviceToken: reg.deviceToken, enabled: true, recipients: 'ops@example.com' });
  sandbox.emailBackupTrigger();
  assert.equal(emails.length, 1, 'emailBackupTrigger phải chạy thành công và gửi 1 email sao lưu');
  console.log('✅ [1/6] CHKN_Drive_Bridge v2.7 (Trigger, Folder Boundary, Rate-Limit, Single-Pass OCR, No GET PIN) ĐẠT!');
}

// ============================================================================
// 2. KIỂM THỬ wipeLocalDeviceSafely + Két 3 tầng subjectCatalog + Safe Sandbox
// ============================================================================
{
  const mockIdb = createMockIndexedDB();
  const ls = new Map();
  const sandbox = {
    console, Math, Date, JSON, Array, Object, String, Number, Boolean, RegExp, Map, Set, Promise, Error,
    setTimeout: () => {}, clearTimeout: () => {},
    indexedDB: mockIdb,
    localStorage: {
      getItem: k => (ls.has(k) ? ls.get(k) : null),
      setItem: (k, v) => ls.set(k, String(v)),
      removeItem: k => ls.delete(k),
      clear: () => ls.clear()
    },
    sessionStorage: { clear: () => {}, removeItem: () => {}, getItem: () => null, setItem: () => {} },
    document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], documentElement: { setAttribute() {}, removeAttribute() {} } },
    addEventListener: () => {},
    confirm: () => true,
    records: [{ mnv: '009860', hoTen: 'Nguyễn Thanh Quý' }],
    subjectCatalog: [{ stt: 1, name: 'Môn Đặc Biệt', cycle: 2 }],
    saveAllToDB: async list => { sandbox.records = list; },
    showToast: () => {},
    renderAll: () => {},
    renderDashboardTab: () => {},
    loadEquipItems: () => { sandbox._equipReloaded = true; },
    loadAnnualLedger: () => {}
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('js/01-core-state.js'), sandbox, { filename: 'js/01-core-state.js' });
  vm.runInContext(read('js/13-security-crypto.js'), sandbox, { filename: 'js/13-security-crypto.js' });
  vm.runInContext(read('js/15-storage-vault.js'), sandbox, { filename: 'js/15-storage-vault.js' });
  vm.runInContext(read('js/19-safe-sandbox.js'), sandbox, { filename: 'js/19-safe-sandbox.js' });

  // 2a. Két 3 tầng bảo toàn subjectCatalog + equipmentVault
  ls.set('chkn.equipment.sandbox.v1', JSON.stringify({ version: 1, items: [{ id: 'eq1', name: 'Panther 1' }] }));
  const bundle = sandbox.buildSafetyBackupBundle({ staff: [{ id: 1, name: 'A' }] });
  assert.equal(bundle.training.subjectCatalog.length, 1);
  assert.equal(bundle.training.subjectCatalog[0].name, 'Môn Đặc Biệt');
  assert.equal(bundle.equipmentVault.items.length, 1);

  sandbox.subjectCatalog.length = 0;
  ls.set('chkn.equipment.sandbox.v1', JSON.stringify({ version: 1, items: [] }));
  await sandbox.applySafetyBackupBundle(bundle);
  assert.equal(sandbox.subjectCatalog.length, 1, 'applySafetyBackupBundle phải khôi phục subjectCatalog');
  assert.equal(JSON.parse(ls.get('chkn.equipment.sandbox.v1')).items.length, 1, 'Phải khôi phục cả Tab 10');

  // 2b. Safe Sandbox bảo vệ chkn_training_history_v1, fingerprints, auto_intake_log & gọi loadEquipItems
  ls.set('chkn_training_history_v1', JSON.stringify([{ id: 'h1' }]));
  ls.set('chkn.intake_fingerprints.v1', JSON.stringify({ fp1: { fileName: 'real.pdf' } }));
  ls.set('chkn.auto_intake_log.v1', JSON.stringify([{ id: 'real_log' }]));
  sandbox._equipReloaded = false;
  await sandbox.enterSafeSandboxMode();
  ls.set('chkn_training_history_v1', '[]');
  ls.set('chkn.intake_fingerprints.v1', JSON.stringify({ fp_test: { fileName: 'junk.pdf' } }));
  ls.set('chkn.auto_intake_log.v1', '[]');
  await sandbox.exitSafeSandboxAndRestore(true);
  assert.equal(JSON.parse(ls.get('chkn_training_history_v1'))[0].id, 'h1');
  assert.ok(JSON.parse(ls.get('chkn.intake_fingerprints.v1')).fp1);
  assert.equal(JSON.parse(ls.get('chkn.auto_intake_log.v1'))[0].id, 'real_log');
  assert.equal(sandbox._equipReloaded, true, 'Thoát Safe Sandbox phải gọi loadEquipItems()');

  // 2c. wipeLocalDeviceSafely xóa đủ 5 IndexedDB
  await sandbox.wipeLocalDeviceSafely({ skipConfirm: true });
  for (const dbName of ['CHKN_Personnel_DB', 'chkn_files_db', 'chkn_safety_vault_db', 'chkn_safe_sandbox_db', 'chkn_undo_rollback_db']) {
    assert.ok(mockIdb.deleted.includes(dbName), `wipeLocalDeviceSafely phải xóa ${dbName}`);
  }
  console.log('✅ [2/6] Safety Vault (subjectCatalog), Safe Sandbox (keys + loadEquipItems) & Wipe 5 IDB ĐẠT!');
}

// ============================================================================
// 3. KIỂM THỬ HOÀN TÁC PHẪU THUẬT LEAVE_SLIP & BOUNDARY MNV ẢNH THẺ & IDB DELTA
// ============================================================================
{
  const mockIdb = createMockIndexedDB();
  const ls = new Map();
  let regenCount = 0;
  const sandbox = {
    console, Math, Date, JSON, Array, Object, String, Number, Boolean, RegExp, Map, Set, Promise, Error,
    Uint8Array, Uint16Array, Uint32Array, Uint8ClampedArray, Int32Array, Float32Array,
    indexedDB: mockIdb,
    localStorage: {
      getItem: k => (ls.has(k) ? ls.get(k) : null),
      setItem: (k, v) => ls.set(k, String(v)),
      removeItem: k => ls.delete(k)
    },
    navigator: { onLine: true },
    setTimeout: fn => fn(),
    clearTimeout: () => {},
    btoa: s => Buffer.from(s, 'binary').toString('base64'),
    document: {
      documentElement: { setAttribute() {}, removeAttribute() {} },
      getElementById: () => ({ id: '', hidden: false, innerHTML: '', textContent: '', checked: true, value: '', style: {}, dataset: {}, classList: { add() {}, remove() {} } }),
      querySelector: () => null,
      querySelectorAll: () => []
    },
    addEventListener: () => {},
    showToast: () => {},
    renderAll: () => {},
    generateSchedule: () => { regenCount++; },
    saveAllToDB: async recs => { sandbox.records = recs; },
    renderMainTable: () => {},
    records: [
      { mnv: '009860', hoTen: 'Nguyễn Thanh Quý', avatar: 'data:image/jpeg;base64,' + 'A'.repeat(25000), trainings: [] }
    ]
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('js/01-core-state.js'), sandbox, { filename: 'js/01-core-state.js' });
  vm.runInContext(`
    state.staff = [
      { id: 1, code: '009860', name: 'Nguyễn Thanh Quý', group: 'LX', team: 4, active: true },
      { id: 2, code: '009871', name: 'Trần Hữu Vịnh', group: 'NV', team: 1, active: true }
    ];
    state.leaves = [];
  `, sandbox);
  vm.runInContext(read('js/17-annual-leave-ot.js'), sandbox, { filename: 'js/17-annual-leave-ot.js' });
  vm.runInContext(read('js/18-universal-intake.js'), sandbox, { filename: 'js/18-universal-intake.js' });
  vm.runInContext(read('js/18b-auto-commit-undo.js'), sandbox, { filename: 'js/18b-auto-commit-undo.js' });

  // 3a. Auto-commit slip A, then slip B, then undo slip A -> slip B MUST survive!
  const resA = await sandbox.tryAutoCommitIntakeItem({
    name: 'don_A.jpg', type: 'leave_slip', confidence: 96, fingerprint: 'fp_A',
    preOcrText: 'ĐƠN XIN NGHỈ PHÉP\nHọ và tên: Nguyễn Thanh Quý (009860)\nNghỉ phép từ ngày 10/07/2026 đến ngày 11/07/2026'
  });
  const resB = await sandbox.tryAutoCommitIntakeItem({
    name: 'don_B.jpg', type: 'leave_slip', confidence: 96, fingerprint: 'fp_B',
    preOcrText: 'ĐƠN XIN NGHỈ PHÉP\nHọ và tên: Trần Hữu Vịnh (009871)\nNghỉ phép từ ngày 15/07/2026 đến ngày 16/07/2026'
  });
  assert.equal(resA.autoCommitted, true);
  assert.equal(resB.autoCommitted, true);
  assert.equal(vm.runInContext('state.leaves.length', sandbox), 2);

  await sandbox.undoAutoIntakeLogEntry(resA.logEntry.id);
  const leavesAfterUndoA = vm.runInContext('state.leaves', sandbox);
  assert.equal(leavesAfterUndoA.length, 1, 'Hoàn tác giấy phép A KHÔNG được xóa mất giấy phép B');
  assert.equal(leavesAfterUndoA[0].pid, 2, 'Giấy phép của Trần Hữu Vịnh (file B) phải còn nguyên');
  assert.ok(regenCount >= 3, 'Hoàn tác phải chạy lại generateSchedule(true) để dựng lại lịch sạch');

  // 3b. Avatar filename with MNV embedded inside longer timestamp digits MUST NOT false-match
  const fakeImg = {
    name: 'IMG_202600986099.jpg', type: 'image/jpeg', size: 100,
    arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer
  };
  const avReject = await sandbox.tryAutoCommitIntakeItem({
    name: fakeImg.name, file: fakeImg, type: 'avatars', confidence: 95, fingerprint: 'fp_av_bad'
  });
  assert.equal(avReject.autoCommitted, false, 'Không được khớp nhầm MNV nằm dính trong chuỗi số timestamp');

  // 3c. Valid avatar filename offloads heavy prevAvatar delta to IndexedDB & restores cleanly on undo
  const goodImg = {
    name: '009860_avatar.jpg', type: 'image/jpeg', size: 100,
    arrayBuffer: async () => new Uint8Array([9, 8, 7]).buffer
  };
  const avOk = await sandbox.tryAutoCommitIntakeItem({
    name: goodImg.name, file: goodImg, type: 'avatars', confidence: 95, fingerprint: 'fp_av_ok'
  });
  assert.equal(avOk.autoCommitted, true);
  const storedLogStr = ls.get('chkn.auto_intake_log.v1') || '';
  assert.ok(storedLogStr.length < 4000, 'Delta ảnh base64 nặng phải đẩy sang IndexedDB thay vì phình localStorage');
  assert.ok(avOk.logEntry.delta._idbRef, 'Log entry phải trỏ _idbRef sang IndexedDB');
  await sandbox.undoAutoIntakeLogEntry(avOk.logEntry.id);
  assert.equal(sandbox.records[0].avatar.length, 'data:image/jpeg;base64,'.length + 25000, 'Hoàn tác từ IDB phải khôi phục nguyên vẹn ảnh cũ');
  console.log('✅ [3/6] Surgical leave_slip Undo, Avatar MNV Boundary & IDB Delta Offload ĐẠT!');
}

// ============================================================================
// 4. KIỂM THỬ DATA DOMAIN REGISTRY (01 + 11 + 17 + 21) & XSS + IDB ROLLBACK
// ============================================================================
{
  const mockIdb = createMockIndexedDB();
  const ls = new Map();
  let syncHealthHtml = '';
  const sandbox = {
    console, Math, Date, JSON, Array, Object, String, Number, Boolean, RegExp, Map, Set, Promise, Error,
    setTimeout: () => {}, clearTimeout: () => {},
    indexedDB: mockIdb,
    localStorage: {
      getItem: k => (ls.has(k) ? ls.get(k) : null),
      setItem: (k, v) => ls.set(k, String(v)),
      removeItem: k => ls.delete(k)
    },
    navigator: { onLine: true, userAgent: 'Chrome' },
    document: {
      documentElement: { setAttribute() {}, removeAttribute() {} },
      getElementById: id => id === 'syncHealthBody' ? { set innerHTML(v) { syncHealthHtml = v; } } : null,
      querySelector: () => null,
      querySelectorAll: () => []
    },
    addEventListener: () => {},
    records: [{ mnv: '009860', hoTen: 'Nguyễn Thanh Quý', avatar: 'data:image/jpeg;base64,' + 'Z'.repeat(30000) }],
    subjectCatalog: [{ stt: 1, name: 'Môn 1', cycle: 3 }],
    lastSheetTitle: 'CHKN',
    saveAllToDB: async list => { sandbox.records = list; },
    extractCleanMnv: s => String(s || '').padStart(6, '0'),
    loadEquipItems: () => {},
    renderEquipTab: () => {},
    renderAnnualTab: () => {},
    renderDashboardTab: () => {},
    renderAll: () => {},
    showToast: () => {}
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('js/01-core-state.js'), sandbox, { filename: 'js/01-core-state.js' });
  vm.runInContext(read('js/11-drive-sync-inbox.js'), sandbox, { filename: 'js/11-drive-sync-inbox.js' });
  vm.runInContext(read('js/17-annual-leave-ot.js'), sandbox, { filename: 'js/17-annual-leave-ot.js' });
  vm.runInContext(read('js/21-sync-backup-guard.js'), sandbox, { filename: 'js/21-sync-backup-guard.js' });

  // 4a. Both Tab 10 & Tab 11 registered in Data Domain Registry without monkey-patching buildCoreSyncPayload
  const domains = sandbox.getRegisteredSyncDomains().map(d => d.payloadKey).sort();
  assert.deepEqual(domains, ['annualLedgerSandbox', 'equipmentVaultSandbox'], 'Cả Tab 10 & Tab 11 phải đăng ký qua Data Domain Registry');
  assert.equal(sandbox.buildCoreSyncPayload.name, 'buildCoreSyncPayload', 'Không được monkey-patch chồng lên buildCoreSyncPayload khi có Registry');

  // 4b. Pre-pull rollback offloads heavy data to IndexedDB and strips avatar from recordsJson
  ls.set('chkn.unified.v1', JSON.stringify({ staff: [{ id: 1, name: 'Gốc' }], leaves: [] }));
  ls.set('chkn.equipment.sandbox.v1', JSON.stringify({ version: 1, updatedAt: '2026-01-01T00:00:00.000Z', items: [{ id: 'e1', name: 'Panther 1' }] }));
  sandbox.capturePrePullLocalRollback('test');
  const rbRaw = ls.get('chkn.pre_pull_rollback.v1') || '';
  assert.ok(rbRaw.length < 1000, 'localStorage chỉ được giữ metadata rollback nhẹ (< 1KB)');
  assert.equal(JSON.parse(rbRaw).storage, 'idb');

  // Overwrite local then rollback -> must restore state & equipment AND keep local avatar
  ls.set('chkn.unified.v1', JSON.stringify({ staff: [{ id: 9, name: 'Bị ghi đè' }], leaves: [] }));
  ls.set('chkn.equipment.sandbox.v1', JSON.stringify({ version: 1, updatedAt: '2026-12-01T00:00:00.000Z', items: [] }));
  const okRb = await sandbox.rollbackLastDrivePull();
  assert.equal(okRb, true);
  assert.equal(JSON.parse(ls.get('chkn.unified.v1')).staff[0].name, 'Gốc');
  assert.equal(JSON.parse(ls.get('chkn.equipment.sandbox.v1')).items.length, 1);
  assert.ok(sandbox.records[0].avatar.startsWith('data:image/jpeg;base64,ZZZ'), 'Rollback vẫn giữ nguyên ảnh thẻ 3x4 cục bộ');

  // 4c. XSS escaping in Sync Health modal
  vm.runInContext(`driveCfg.url = 'https://script.google.com/macros/s/x/exec'; driveCfg.pin = '1234'; syncGuardState.lastError = '<img src=x onerror=alert(1)>'; renderSyncHealthModalContent();`, sandbox);
  assert.ok(!syncHealthHtml.includes('<img src=x'), 'Lỗi đồng bộ phải được escape chống XSS');
  assert.ok(syncHealthHtml.includes('&lt;img src=x'), 'Phải chứa chuỗi HTML đã escape');
  console.log('✅ [4/6] Data Domain Registry, IDB Rollback & Sync Health XSS Guard ĐẠT!');
}

// ============================================================================
// 5. KIỂM THỬ SERVICE WORKER & CDN HARDENING
// ============================================================================
{
  const swText = read('sw.js');
  assert.ok(!swText.includes("resp.type === 'opaque'"), 'sw.js không được cache mù opaque responses');
  assert.ok(swText.includes('APP_SHELL fetch failed'), 'sw.js install phải fail-fast khi thiếu file APP_SHELL');

  const htmlText = read('index.html');
  assert.ok(!htmlText.includes('xlsx/0.18.5/xlsx.full.min.js'), 'index.html không được nạp cứng xlsx@0.18.5 có CVE');

  const dbUiText = read('js/08-training-db-ui.js');
  assert.ok(!dbUiText.includes('0.18.5'), 'LIB_SOURCES không còn dùng xlsx 0.18.5');
  assert.ok(dbUiText.includes('tesseract.js@5.1.1'), 'Tesseract phải ghim phiên bản cụ thể');
  assert.ok(dbUiText.includes("crossOrigin = 'anonymous'"), 'CDN script loader phải bật crossOrigin anonymous');
  console.log('✅ [5/6] Service Worker Fail-Fast & CDN Hardening ĐẠT!');
}

// ============================================================================
// 6. KIỂM THỬ MODULE TÁCH & SHARED PARSER
// ============================================================================
{
  for (const f of ['js/09-ocr-import-export.js', 'js/09b-smart-import.js', 'js/09c-hr-export.js', 'js/09d-cv-canvas.js', 'js/18-universal-intake.js', 'js/18b-auto-commit-undo.js']) {
    const code = read(f);
    assert.ok(code.length > 500, `${f} phải tồn tại và có nội dung`);
    new vm.Script(code, { filename: f });
  }
  const s = {
    console, Math, Date, JSON, Array, Object, String, Number, Boolean, RegExp, Map, Set,
    document: { getElementById: () => ({ addEventListener() {}, style: {}, dataset: {} }), addEventListener() {} },
    window: { addEventListener() {} },
    localStorage: { getItem: () => null, setItem() {} }
  };
  vm.createContext(s);
  vm.runInContext(read('js/09-ocr-import-export.js'), s, { filename: 'js/09-ocr-import-export.js' });
  const hdr = s.parseTrainingDecisionHeader('Số: 123/QĐ-CHK ngày 15 tháng 10 năm 2026\nV/v công nhận kết quả khóa học An toàn sân đỗ\nCăn cứ Luật...');
  assert.equal(hdr.cleanQdCode, '123/QĐ-CHK');
  assert.equal(hdr.signDate, '15/10/2026');
  assert.equal(hdr.signYear, '2026');
  assert.ok(hdr.detectedCourseName.includes('An toàn sân đỗ'));
  console.log('✅ [6/6] Split Modules (09/09b/09c/09d, 18/18b) & Shared Decision Parser ĐẠT!');
}

console.log('\n🎉 ALL WAVES 1–3 REGRESSION TESTS PASSED!');
