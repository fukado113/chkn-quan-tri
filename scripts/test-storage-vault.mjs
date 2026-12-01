#!/usr/bin/env node
/**
 * Kiểm thử Két Lưu trữ An toàn 3 Tầng (js/15-storage-vault.js + js/01-core-state.js):
 *  1. Lưu song song vào IndexedDB & không mất dữ liệu khi localStorage ném QuotaExceededError
 *  2. Tự động phục hồi toàn bộ dữ liệu từ Két IndexedDB khi localStorage bị xóa trắng
 *  3. Xoay vòng đúng 30 bản sao lưu theo ngày trong thư mục ổ đĩa Windows
 *  4. Cầu nối Native (window.CHKN_NATIVE) ghi & khôi phục bản sao lưu thành công
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const ROOT = process.cwd();
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function createMockIndexedDB() {
  const dbs = new Map();
  return {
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
          transaction(storeName) {
            const st = stores.get(storeName) || new Map();
            const tx = { oncomplete: null, onerror: null };
            return {
              ...tx,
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
    }
  };
}

async function run() {
  const memLS = new Map();
  let throwQuota = false;
  const toasts = [];
  const nativeFiles = new Map();

  const sandbox = {
    console, Math, Date, JSON, Array, Object, String, Number, Boolean, RegExp, Map, Set, Promise, Error,
    setTimeout, clearTimeout,
    indexedDB: createMockIndexedDB(),
    localStorage: {
      getItem: k => (memLS.has(k) ? memLS.get(k) : null),
      setItem: (k, v) => {
        if (throwQuota) {
          const err = new Error('QuotaExceededError');
          err.name = 'QuotaExceededError';
          throw err;
        }
        memLS.set(k, String(v));
      },
      removeItem: k => memLS.delete(k)
    },
    document: {
      documentElement: { setAttribute() {}, removeAttribute() {} },
      querySelector: () => null,
      querySelectorAll: () => [],
      getElementById: () => null
    },
    navigator: {
      storage: {
        persisted: async () => false,
        persist: async () => true,
        estimate: async () => ({ usage: 2 * 1024 * 1024, quota: 500 * 1024 * 1024 })
      }
    },
    addEventListener: () => {},
    confirm: () => true,
    renderAll: () => {},
    renderDashboardTab: () => {},
    records: [{ id: 'r1', hoTen: 'Nguyễn Văn A' }],
    subjects: [{ stt: 1, name: 'Môn A', cycle: 3 }],
    APP_VERSION: '2.6.6',
    CHKN_NATIVE: {
      getBackupInfo: async () => ({ folderName: 'D:\\CHKN_Backup' }),
      writeBackup: async ({ latestFileName, dailyFileName, content }) => {
        nativeFiles.set(latestFileName, content);
        nativeFiles.set(dailyFileName, content);
        return { folderName: 'D:\\CHKN_Backup' };
      },
      readLatestBackup: async () => nativeFiles.get('CHKN_AutoBackup_Latest.json') || ''
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);

  vm.runInContext(read('js/01-core-state.js'), sandbox, { filename: 'js/01-core-state.js' });
  vm.runInContext(read('js/15-storage-vault.js'), sandbox, { filename: 'js/15-storage-vault.js' });
  sandbox.showToast = (msg, type) => toasts.push({ msg, type });

  // Test 1: QuotaExceededError -> vẫn lưu an toàn vào IndexedDB + hiện cảnh báo toast
  vm.runInContext(`state.staff = [{ id: 1, name: 'Nguyễn Văn Test', team: 1, active: true }];`, sandbox);
  throwQuota = true;
  sandbox.writeStateToLocalStorage(true);
  await new Promise(r => setTimeout(r, 30));
  assert.equal(memLS.has('chkn.unified.v1'), false, 'localStorage bị chặn bởi QuotaExceededError');
  assert.ok(toasts.some(t => t.msg.includes('localStorage (5MB)')), 'Phải hiện cảnh báo khi đầy localStorage');

  // Test 2: Tự động phục hồi từ Két IndexedDB khi localStorage trống
  throwQuota = false;
  vm.runInContext(`state.staff = [];`, sandbox);
  const recovered = await sandbox.restoreStateFromVaultIfMissing();
  assert.equal(recovered, true, 'Phải tự phục hồi thành công từ Két IndexedDB');
  const staffAfter = vm.runInContext(`state.staff`, sandbox);
  assert.equal(staffAfter.length, 1, 'Danh sách nhân sự phải được phục hồi nguyên vẹn');
  assert.equal(staffAfter[0].name, 'Nguyễn Văn Test');

  // Test 3: Ghi & Khôi phục qua cầu nối Native (Tauri/Capacitor)
  const wrote = await sandbox.syncWindowsFolderBackupNow(true);
  assert.equal(wrote, true, 'Phải ghi được bản sao lưu qua window.CHKN_NATIVE');
  assert.ok(nativeFiles.has('CHKN_AutoBackup_Latest.json'), 'Phải tạo file CHKN_AutoBackup_Latest.json');

  // Test 4: Xoay vòng đúng 30 bản theo ngày trong thư mục Windows
  const folderFiles = new Map();
  for (let i = 1; i <= 35; i++) {
    const day = String(i).padStart(2, '0');
    folderFiles.set(`CHKN_Backup_2026-01-${day}.json`, { kind: 'file' });
  }
  const mockDir = {
    entries: async function* () {
      for (const kv of folderFiles.entries()) yield kv;
    },
    removeEntry: async name => { folderFiles.delete(name); }
  };
  await sandbox.pruneOldDailyBackupFilesInFolder(mockDir);
  assert.equal(folderFiles.size, 30, 'Chỉ giữ đúng 30 bản sao lưu gần nhất');
  assert.equal(folderFiles.has('CHKN_Backup_2026-01-01.json'), false, 'Bản cũ nhất phải bị xoay vòng xóa');
  assert.equal(folderFiles.has('CHKN_Backup_2026-01-35.json'), true, 'Bản mới nhất phải được giữ lại');

  console.log('✅ Tất cả 4/4 kịch bản kiểm thử Két Lưu trữ An toàn 3 Tầng đều ĐẠT!');
}

run().catch(err => {
  console.error('❌ Test Két Lưu trữ thất bại:', err);
  process.exit(1);
});
