'use strict';
/* ==========================================================================
   1. TIỆN ÍCH CỐT LÕI & CHUẨN HÓA TIẾNG VIỆT CHỐNG NHẦM / TRÙNG TÊN
   ========================================================================== */
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad2 = n => String(n).padStart(2, '0');
const DAY_MS = 864e5;

const toDayNum = s => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '').trim());
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY_MS : null;
};
const fromDayNum = n => {
  const d = new Date(n * DAY_MS);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), wd: d.getUTCDay() };
};
const isoOf = n => { const o = fromDayNum(n); return `${o.y}-${pad2(o.m)}-${pad2(o.d)}`; };
const fmtDM = sOrN => {
  const n = typeof sOrN === 'number' ? sOrN : toDayNum(sOrN);
  if (n == null) return '';
  const o = fromDayNum(n);
  return `${pad2(o.d)}/${pad2(o.m)}`;
};
const fmtDMY = sOrN => {
  const n = typeof sOrN === 'number' ? sOrN : toDayNum(sOrN);
  if (n == null) return '';
  const o = fromDayNum(n);
  return `${pad2(o.d)}/${pad2(o.m)}/${o.y}`;
};
const WD_SHORT = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const GROUP_NAMES = { CB: 'Cán bộ (Đội trưởng/Đội phó)', TT: 'Tổ trưởng', LX: 'Lái xe', NV: 'Nhân viên' };
const GROUP_SHORT = { CB: 'CB', TT: 'TT', LX: 'LX', NV: 'NV' };
const SHIFT_NAMES = ['Ngày', 'Đêm', 'Ra ca', 'Nghỉ'];

/* Bỏ dấu: chỉ dùng để tìm kiếm / phân loại từ khóa chức danh, TUYỆT ĐỐI KHÔNG dùng làm khóa định danh người */
const strip = s => String(s ?? '')
  .replace(/[\u200b-\u200d\ufeff]/g, '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/đ/g, 'd').replace(/Đ/g, 'D')
  .toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

/* Chuẩn hóa tiếng Việt giữ nguyên nguyên âm (ă/â/ê/ô/ơ/ư/đ) và dấu thanh, đồng nhất Hoà === Hòa, Qúy === Quý */
function normWordVN(w){
  let tones = '';
  const base = w.normalize('NFD').replace(/[\u0300\u0301\u0309\u0303\u0323]/g, m => { tones += m; return ''; });
  return base.normalize('NFC') + tones;
}
function normVN(s){
  const clean = String(s ?? '')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/\u00a0/g, ' ')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}'’-]+/gu, ' ')
    .replace(/\s+/g, ' ').trim();
  return clean ? clean.split(' ').map(normWordVN).join(' ') : '';
}

const colName = n => { let s = ''; while (n > 0){ const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
const colNum = s => s.split('').reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0);
const splitRef = ref => { const m = /^([A-Z]+)(\d+)$/.exec(ref); return m ? { c: colNum(m[1]), r: +m[2] } : { c: 1, r: 1 }; };

function calcStandardMonthHours(y, m){
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  let workdays = 0;
  for (let d = 1; d <= dim; d++){
    const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    if (wd >= 1 && wd <= 5) workdays++;
  }
  return workdays * 8;
}

/* ==========================================================================
   2. TRẠNG THÁI TOÀN CỤC & LƯU TRỮ BỀN VỮNG (LOCALSTORAGE + INDEXEDDB)
   ========================================================================== */
const STORAGE_KEY = 'chkn.unified.v1';
const IDB_NAME = 'chkn_files_db', IDB_STORE = 'templates';

const todayIso = (() => {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
})();

const state = {
  activeTab: 'dash',
  nextUid: 1,
  staff: [],    // { id, code, name, title, group:'CB'|'TT'|'LX'|'NV', team:0..5 (5=HC), station:''|'Trạm 1'|'Trạm 2', atv:bool, active:bool, hist:[{d,ca}] }
  leaves: [],   // { id, pid, code:'F'|'CT'|'OM'|..., from, to, doc }
  config: {
    unitName: 'ĐỘI CỨU HỎA KHẨN NGUY',
    kw: 'CHKN, cứu hỏa, khẩn nguy',
    onlyKw: true,
    rules: { CB: 'đội trưởng, đội phó, pđt, phó đội', TT: 'tổ trưởng', LX: 'lái xe' },
    leaveCodes: 'F, OM, TS, NM, CT, DS, KO, DC, TNLD, LE, NV2, HC',
    schedStart: todayIso.slice(0, 8) + '01',
    schedDays: 30,
    minH: 9,
    phases: [0, 3, 2, 1], // Tổ 1..4 ở ca Ngày(0), Nghỉ(3), Ra ca(2), Đêm(1)
    forceCB: true,
    forceATV: true,
    flexATV: true,
    no24h: true,
    useHist: true,
    showRoster: true,
    showStation: false,
    attMonth: +todayIso.slice(5, 7),
    attYear: +todayIso.slice(0, 4),
    normHours: calcStandardMonthHours(+todayIso.slice(0, 4), +todayIso.slice(5, 7)),
    normHoursTouched: false,
    conflictPolicy: 'leave', // 'leave' | 'hours'
    inferDay1: true,
    holidaysText: ''
  },
  schedDays: {},       // iso -> { iso, locked:bool, teams:[t0,t1,t2,t3], shifts:[dayShift, nightShift] }
                       // shift: { idx:0|1, name:'Ngày'|'Đêm', poolName:'Nghỉ'|'Ra ca', team:0..3, minH:number, manualAbsentIds:[], subs:[{aPid, rPid, why, manual}] }
  cellOverrides: {},   // `${pid}:${y}-${m}:${dom}:m1|m3` -> val (number | string | '')
  attView: 1,
  noteEdited: false,
  noteText: '',
  noteMonthKey: '',
  rawImportCache: null,
  template: {
    name: '',
    buf: null,
    sheets: null,
    layout1: null,
    layout3: null,
    roster1: [],
    roster3: [],
    hiddenCount: 0,
    titleMonth: null,
    noteCell: null,
    oldNote: '',
    error: ''
  }
};

const uiState = {
  hrTeamFilter: '1',
  hrViewMode: 'teams',
  schedFind: '',
  attTeamFilter: 'all',
  attSearch: '',
  attTeamColor: true,
  attGroupByTeam: true
};

function showToast(msg, type = 'ok'){
  const wrap = $('#toastWrap');
  if (!wrap) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  wrap.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .25s'; }, 2400);
  setTimeout(() => el.remove(), 2700);
}

const THEME_KEY = 'chkn.theme.v1';
function applyTheme(mode){
  const root = document.documentElement;
  if (mode === 'dark' || mode === 'light') root.setAttribute('data-theme', mode);
  else root.removeAttribute('data-theme');
  const isDark = mode === 'dark' || (!mode && typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', isDark ? '#0b1117' : '#ffffff');
  const btn = $('#btnThemeToggle');
  if (btn) {
    btn.innerHTML = `<svg class="ico" aria-hidden="true"><use href="#${isDark ? 'i-sun' : 'i-moon'}"/></svg>`;
    const lbl = isDark ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối';
    btn.title = lbl;
    btn.setAttribute('aria-label', lbl);
  }
}

function uid(){ return state.nextUid++; }

let saveTimer = null;
let saveTimerSilent = false;
function writeStateToLocalStorage(silentSync = false){
  const pill = $('#savePill'), lbl = $('#saveLabel');
  const payload = {
    nextUid: state.nextUid,
    staff: state.staff,
    leaves: state.leaves,
    config: state.config,
    schedDays: state.schedDays,
    cellOverrides: state.cellOverrides,
    noteEdited: state.noteEdited,
    noteText: state.noteText,
    noteMonthKey: state.noteMonthKey
  };
  const setSaveUi = (mode, menuText, pcText) => {
    if (pill && pill.classList) {
      if (mode === 'saving') pill.classList.add('saving');
      else pill.classList.remove('saving');
    }
    if (pill && lbl) lbl.textContent = menuText;
    const pcPill = document.getElementById('pcSavePill');
    const pcLbl = document.getElementById('pcSaveLabel');
    if (pcPill && pcPill.classList) {
      if (mode === 'saving') pcPill.classList.add('saving');
      else pcPill.classList.remove('saving');
      if (mode === 'err') pcPill.classList.add('err');
      else pcPill.classList.remove('err');
      pcPill.title = menuText;
    }
    if (pcLbl) pcLbl.textContent = pcText;
  };
  let quotaError = false;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    setSaveUi('ok', 'Đã lưu tự động', 'Đã lưu');
  } catch (e) {
    quotaError = true;
    setSaveUi('err', 'Lưu qua Két IDB (đầy bộ nhớ)', 'Lưu IDB');
    if (typeof mirrorStateToSafetyVault !== 'function' && typeof showToast === 'function') {
      showToast('⚠️ Bộ nhớ trình duyệt đầy — hãy xuất sao lưu JSON ngay!', 'err');
    }
  }
  if (typeof mirrorStateToSafetyVault === 'function') {
    mirrorStateToSafetyVault(payload, { quotaError }).catch(() => {});
  }
  if (!silentSync && typeof notifyLocalDataChanged === 'function') {
    notifyLocalDataChanged('state');
  }
}

function flushSaveStateNow(){
  if (!saveTimer) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  const silent = saveTimerSilent;
  saveTimerSilent = false;
  writeStateToLocalStorage(silent);
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function'){
  window.addEventListener('pagehide', () => flushSaveStateNow());
}
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function'){
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushSaveStateNow();
  });
}

function saveState(opts = {}){
  const silentSync = !!(opts && opts.silentSync) || (typeof isApplyingRemoteDriveSync === 'function' && isApplyingRemoteDriveSync());
  const immediate = !!(opts && opts.immediate);
  const pill = $('#savePill'), lbl = $('#saveLabel');
  if (immediate){
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    saveTimerSilent = false;
    writeStateToLocalStorage(silentSync);
    return;
  }
  if (pill){ pill.classList.add('saving'); if (lbl) lbl.textContent = 'Đang lưu...'; }
  const pcPill = document.getElementById('pcSavePill');
  const pcLbl = document.getElementById('pcSaveLabel');
  if (pcPill) { pcPill.classList.add('saving'); pcPill.classList.remove('err'); }
  if (pcLbl) pcLbl.textContent = 'Đang lưu...';
  // Nếu có ít nhất 1 lần gọi cục bộ chưa lưu thì không được xóa cờ đồng bộ bởi lần gọi silent
  saveTimerSilent = saveTimer ? (saveTimerSilent && silentSync) : silentSync;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const isSilent = saveTimerSilent;
    saveTimerSilent = false;
    writeStateToLocalStorage(isSilent);
  }, 150);
}

const DEFAULT_ROLE_RULES = { CB: 'đội trưởng, đội phó, pđt, phó đội', TT: 'tổ trưởng', LX: 'lái xe' };
const DEFAULT_PHASES = [0, 3, 2, 1];
function isValidPhasesArr(ph){
  return Array.isArray(ph) && ph.length === 4 && ph.every(v => Number.isInteger(v) && v >= 0 && v <= 3) && new Set(ph).size === 4;
}

function loadState(){
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (!raw || typeof raw !== 'object') return false;
    if (Array.isArray(raw.staff)) state.staff = raw.staff;
    if (Array.isArray(raw.leaves)) state.leaves = raw.leaves;
    if (raw.config && typeof raw.config === 'object') Object.assign(state.config, raw.config);
    if (!state.config.rules || typeof state.config.rules !== 'object' || Array.isArray(state.config.rules)) {
      state.config.rules = { ...DEFAULT_ROLE_RULES };
    }
    if (!isValidPhasesArr(state.config.phases)) {
      state.config.phases = DEFAULT_PHASES.slice();
    }
    if (state.config.showRoster === undefined) state.config.showRoster = true;
    if (raw.schedDays && typeof raw.schedDays === 'object') state.schedDays = raw.schedDays;
    if (raw.cellOverrides && typeof raw.cellOverrides === 'object') state.cellOverrides = raw.cellOverrides;
    state.nextUid = Math.max(raw.nextUid || 1, ...state.staff.map(s => (+s.id || 0) + 1), ...state.leaves.map(l => (+l.id || 0) + 1), 1);
    state.noteEdited = !!raw.noteEdited;
    state.noteText = raw.noteText || '';
    state.noteMonthKey = raw.noteMonthKey || '';
    return true;
  } catch (e) { return false; }
}

/* IndexedDB cho file Excel Mẫu gốc */
function openTplDb(){
  return new Promise(resolve => {
    if (!window.indexedDB) return resolve(null);
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(IDB_STORE); };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { try { db.close(); } catch (_) {} };
      resolve(db);
    };
    req.onerror = () => resolve(null);
  });
}
async function saveTemplateToIdb(name, buf){
  const db = await openTplDb(); if (!db) return;
  return new Promise(res => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put({ name, buf }, 'unit_template');
      tx.oncomplete = () => { try { db.close(); } catch (_) {} res(); };
      tx.onerror = () => { try { db.close(); } catch (_) {} res(); };
    } catch (_) {
      try { db.close(); } catch (__) {}
      res();
    }
  });
}
async function loadTemplateFromIdb(){
  const db = await openTplDb(); if (!db) return null;
  return new Promise(res => {
    let val = null;
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const r = tx.objectStore(IDB_STORE).get('unit_template');
      r.onsuccess = () => { val = r.result || null; };
      tx.oncomplete = () => { try { db.close(); } catch (_) {} res(val); };
      tx.onerror = () => { try { db.close(); } catch (_) {} res(null); };
    } catch (_) {
      try { db.close(); } catch (__) {}
      res(null);
    }
  });
}
async function clearTemplateFromIdb(){
  const db = await openTplDb(); if (!db) return;
  return new Promise(res => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete('unit_template');
      tx.oncomplete = () => { try { db.close(); } catch (_) {} res(); };
      tx.onerror = () => { try { db.close(); } catch (_) {} res(); };
    } catch (_) {
      try { db.close(); } catch (__) {}
      res();
    }
  });
}

/* ==========================================================================
   3. TIỆN ÍCH BĂM CHUẨN, SỔ ĐĂNG KÝ MIỀN DỮ LIỆU & KHO IDB HOÀN TÁC (v3.7)
   ========================================================================== */
function chknQuickHash(str){
  let h = 2166136261;
  const s = String(str ?? '');
  for (let i = 0; i < s.length; i++){
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const CHKN_DATA_DOMAINS = new Map();
const CHKN_EXTRA_LS_KEYS = new Set([
  STORAGE_KEY,
  'chkn_drive_bridge_cfg_v1',
  'chkn_training_history_v1',
  'chkn.intake_fingerprints.v1',
  'chkn.auto_intake_log.v1',
  'chkn.intake_autocommit.v1',
  'chkn.roster_lock.v1',
  'chkn.export_hide_expired.v1',
  'chkn.sync_guard.v1',
  'chkn.pre_pull_rollback.v1',
  'chkn_sb_collapsed',
  'chkn_hide_pc_qs_v1'
]);
const CHKN_EXTRA_IDB_NAMES = new Set([
  IDB_NAME,
  'CHKN_Personnel_DB',
  'chkn_safety_vault_db',
  'chkn_safe_sandbox_db',
  'chkn_undo_rollback_db'
]);

/**
 * Đăng ký 1 miền dữ liệu mở rộng (Tab 10, Tab 11...) vào luồng đồng bộ lõi,
 * Safe Sandbox, Rollback và Xóa thiết bị công cộng thay vì monkey-patch chồng lớp.
 */
function registerSyncDomain(spec){
  if (!spec || !spec.payloadKey) return false;
  CHKN_DATA_DOMAINS.set(String(spec.payloadKey), spec);
  if (spec.lsKey) CHKN_EXTRA_LS_KEYS.add(String(spec.lsKey));
  if (Array.isArray(spec.lsKeys)) spec.lsKeys.forEach(k => k && CHKN_EXTRA_LS_KEYS.add(String(k)));
  if (spec.idbName) CHKN_EXTRA_IDB_NAMES.add(String(spec.idbName));
  return true;
}
function getRegisteredSyncDomains(){
  return Array.from(CHKN_DATA_DOMAINS.values());
}
function getRegisteredLocalStorageKeys(){
  return Array.from(CHKN_EXTRA_LS_KEYS);
}
function getRegisteredIdbNames(){
  return Array.from(CHKN_EXTRA_IDB_NAMES);
}

/* Kho IndexedDB nhẹ cho payload Rollback & Undo nặng (tránh đụng trần 5MB localStorage) */
const CHKN_UNDO_IDB_NAME = 'chkn_undo_rollback_db';
const CHKN_UNDO_IDB_STORE = 'blobs';
const chknUndoMemFallback = new Map();

function openUndoRollbackDb(){
  return new Promise(resolve => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    try {
      const req = indexedDB.open(CHKN_UNDO_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(CHKN_UNDO_IDB_STORE)) {
          db.createObjectStore(CHKN_UNDO_IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch (_) {
      resolve(null);
    }
  });
}

async function putUndoBlob(key, value){
  const k = String(key || '');
  if (!k) return false;
  chknUndoMemFallback.set(k, value);
  const db = await openUndoRollbackDb();
  if (!db) return true;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(CHKN_UNDO_IDB_STORE, 'readwrite');
      tx.objectStore(CHKN_UNDO_IDB_STORE).put(value, k);
      tx.oncomplete = () => { try { db.close(); } catch (_) {} resolve(true); };
      tx.onerror = () => { try { db.close(); } catch (_) {} resolve(false); };
    } catch (_) {
      try { db.close(); } catch (__) {}
      resolve(false);
    }
  });
}

async function getUndoBlob(key){
  const k = String(key || '');
  if (!k) return null;
  const db = await openUndoRollbackDb();
  if (db) {
    const val = await new Promise(resolve => {
      try {
        const tx = db.transaction(CHKN_UNDO_IDB_STORE, 'readonly');
        const req = tx.objectStore(CHKN_UNDO_IDB_STORE).get(k);
        req.onsuccess = () => { try { db.close(); } catch (_) {} resolve(req.result ?? null); };
        req.onerror = () => { try { db.close(); } catch (_) {} resolve(null); };
      } catch (_) {
        try { db.close(); } catch (__) {}
        resolve(null);
      }
    });
    if (val !== null && val !== undefined) return val;
  }
  return chknUndoMemFallback.has(k) ? chknUndoMemFallback.get(k) : null;
}

async function deleteUndoBlob(key){
  const k = String(key || '');
  if (!k) return;
  chknUndoMemFallback.delete(k);
  const db = await openUndoRollbackDb();
  if (!db) return;
  await new Promise(resolve => {
    try {
      const tx = db.transaction(CHKN_UNDO_IDB_STORE, 'readwrite');
      tx.objectStore(CHKN_UNDO_IDB_STORE).delete(k);
      tx.oncomplete = () => { try { db.close(); } catch (_) {} resolve(); };
      tx.onerror = () => { try { db.close(); } catch (_) {} resolve(); };
    } catch (_) {
      try { db.close(); } catch (__) {}
      resolve();
    }
  });
}


