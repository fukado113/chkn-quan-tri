# Continuous 2-Way Google Drive Auto-Sync Implementation Plan

> **For agentic workers:** Implementing natively task-by-task as requested by the user ("duyệt, làm xong tích hợp lên github luôn và chạy ngay để app tự đồng bộ phiên bản mới nhất"). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enable continuous, automatic 2-way synchronization with Google Drive across PC and mobile so local edits auto-push in the background and devices auto-pull the latest data on startup/resume/poll, with conflict detection and zero silent data loss.

**Architecture:** Hook all 3 centralized persistence writers (`saveState`, `saveAllToDB`, `saveTrainingUpdateHistory`) into a single-flight 2-way sync controller in `js/11-drive-sync-inbox.js` backed by `localStorage` dirty/revision metadata, debounced auto-push (3.5s), automatic pull on startup/resume/online/45s visible poll, a conflict resolution modal (`#driveConflictModal`), and a backward-compatible `CHKN_Drive_Bridge.gs` v1.3 upgrade (`LockService` + optimistic `expectedUpdatedAt`).

**Tech Stack:** Zero-build browser JavaScript (`js/01`–`js/12`), HTML5, CSS3, IndexedDB, localStorage, Service Worker PWA, Google Apps Script (`CHKN_Drive_Bridge.gs`), Node.js `vm` test runner & `scripts/bump-version.mjs`.

**Spec:** `docs/superpowers/specs/2026-11-28-continuous-drive-sync-design.md`

## Global Constraints
- Zero-build architecture: no bundler, sequential `<script src="./js/...">` global scope.
- 100% backward-compatible with existing deployed `CHKN_Drive_Bridge.gs` v1.1/v1.2 (`getMeta`, `pullCore`, `pushCore`, `pullMedia`, `pushMedia`).
- Never push empty local data over non-empty Drive data.
- Never cause remote-apply -> local-save -> auto-push echo loops.
- Run `node scripts/bump-version.mjs <x.y.z> "..."` with exit code `0` before pushing to `origin main`.

## Review Focus
1. **Echo loop on delayed `saveState()` timer:** `applyCoreSyncPayload()` triggers `saveState()` which debounces 150ms; if `isApplyingRemoteDriveSync()` already resets before the timer fires, the app would falsely mark `pendingLocalSync = true`. Pin with test verifying `saveState({ silentSync: true, immediate: true })` never marks dirty.
2. **Edit made while push is in flight:** If user edits data during an active `pushCore`, clearing `pendingLocalSync = false` on push completion would lose the second edit. Pin with `localEditSeq` test.
3. **First-time upgrade migration (`lastRemoteCoreUpdatedAt === ''`):** Device with existing local data must compare canonical `coreHash` against Drive before pulling; identical hash adopts remote `updatedAt` silently, differing hash opens conflict modal without overwriting.
4. **Remote update arriving while user is typing in an edit modal:** Background pull must defer applying remote state while `#editModal`, `#modalWrap`, `#staffEditModal`, or `#staffSwapModal` is open, then apply once closed.
5. **Offline edit persisted across reload & tab hide flush:** Editing while `navigator.onLine === false` persists `pendingLocalSync: true` in `localStorage` and flushes immediately on `online` or next startup.

---

### Task 1: Persistence Hooks & Immediate Flush (`js/01`, `js/08`, `js/09`)

**Files:**
- Modify: `js/01-core-state.js:177-200`
- Modify: `js/08-training-db-ui.js:285-323`
- Modify: `js/09-ocr-import-export.js:1211-1215`, `js/09-ocr-import-export.js:1346-1370`

**Interfaces:**
- Consumes: `notifyLocalDataChanged(source)`, `isApplyingRemoteDriveSync()` (safe `typeof ... === 'function'` checks)
- Produces: `saveState(opts = {})`, `flushSaveStateNow()`, `saveAllToDB(list, opts = {})`, `saveTrainingUpdateHistory(list, opts = {})`

- [ ] **Step 1:** Update `saveState(opts = {})` in `js/01-core-state.js` to support `{ silentSync, immediate }`, capture `fromRemote` synchronously before `setTimeout`, write immediately when `immediate: true`, expose `flushSaveStateNow()`, and invoke `notifyLocalDataChanged('state')` only for genuine local changes.
- [ ] **Step 2:** Update `saveAllToDB(list, opts = {})` in `js/08-training-db-ui.js` to capture `fromRemote = !!(opts && opts.silentSync) || (typeof isApplyingRemoteDriveSync === 'function' && isApplyingRemoteDriveSync())` before the IndexedDB transaction, and call `notifyLocalDataChanged('records')` in `tx.oncomplete` when `!fromRemote`. Pass `{ silentSync: true }` during startup deduplication in `loadFromDB()`.
- [ ] **Step 3:** Update `saveTrainingUpdateHistory(list, opts = {})` in `js/09-ocr-import-export.js` to call `notifyLocalDataChanged('training-history')` when `!fromRemote`, and pass `{ silentSync: true }` when `mergeTrainingUpdateHistory` is called with `{ silentSync: true }` or during remote apply.

---

### Task 2: Continuous 2-Way Sync Engine & Conflict Modal Logic (`js/11-drive-sync-inbox.js`)

**Files:**
- Modify: `js/11-drive-sync-inbox.js`

**Interfaces:**
- Consumes: `saveState`, `flushSaveStateNow`, `saveAllToDB`, `buildCoreSyncPayload`, `buildMediaSyncPayload`, `callDriveBridge`, `records`, `state`, `subjectCatalog`
- Produces: `isApplyingRemoteDriveSync()`, `setDriveAppDataReady(ready)`, `notifyLocalDataChanged(source)`, `syncWithDriveAuto(trigger, opts)`, `startDriveContinuousSync()`, `resolveDriveConflict(choice)`, `openDriveConflictModal()`, `closeDriveConflictModal()`, `toggleDriveAutoSyncSetting()`, `computeCanonicalCoreHash(corePayload)`

- [ ] **Step 1:** Extend `driveCfg` with `autoSync: true`, `deviceId`, `deviceLabel`, `lastRemoteCoreUpdatedAt`, `lastSyncedCoreHash`, `lastAutoBackupDate`, `pendingLocalSync`, `pendingLocalEditedAt`, plus helper `ensureDriveDeviceIdentity()` and `computeCanonicalCoreHash(payload)`.
- [ ] **Step 2:** Implement `withRemoteDriveApply(fn)` (`driveApplyingRemoteDepth`), `isApplyingRemoteDriveSync()`, `hasOpenEditModal()`, `notifyLocalDataChanged(source)` with 3.5s debounce (`DRIVE_AUTO_PUSH_DEBOUNCE_MS = 3500`) and monotonic `localEditSeq`.
- [ ] **Step 3:** Implement single-flight `syncWithDriveAuto(trigger, opts)` covering:
  - Offline queueing & UI state updates (`idle`, `syncing`, `pending`, `offline`, `conflict`, `error`, `unconfigured`).
  - `getMeta` check -> empty-local auto-pull -> first-upgrade canonical hash comparison -> remote-newer auto-pull (deferred if edit modal open) -> local-dirty auto-push (`alsoBackup` once per day, `expectedUpdatedAt` + `deviceId`/`deviceLabel`, `pushMedia` when `mediaHash` changed) -> conflict detection (both client-side `getMeta` mismatch and server-side `CONFLICT` response).
- [ ] **Step 4:** Update `pushAllToDrive`, `pullAllFromDrive`, `applyCoreSyncPayload`, `applyMediaSyncPayload`, `quickDriveSyncAction`, `saveAndTestDriveConfig`, `commitInboxDecisionObject`, and `updateDriveBadgesUi` to stay synchronized with `lastRemoteCoreUpdatedAt`, `lastSyncedCoreHash`, `pendingLocalSync`, and live topbar/Tab 9 status indicators.
- [ ] **Step 5:** Implement `openDriveConflictModal`, `closeDriveConflictModal`, `resolveDriveConflict('pull' | 'push')`, and `startDriveContinuousSync()` wiring `visibilitychange`, `focus`, `pagehide`, `online`, `offline`, and 45s visible polling interval.

---

### Task 3: UI, Startup Boot Wiring & CSS (`index.html`, `css/hr-training-mobile.css`, `js/12-dashboard-pwa.js`)

**Files:**
- Modify: `index.html` (Tab 9 `#tab-sync` auto-sync toggle + live sync banner; `#driveConflictModal`)
- Modify: `css/hr-training-mobile.css` (sync state button styles & conflict comparison card styles)
- Modify: `js/12-dashboard-pwa.js:848-861` (startup boot sequence calling `setDriveAppDataReady(true)` and `startDriveContinuousSync()`)

- [ ] **Step 1:** Add `#chkDriveAutoSync` toggle, `#driveAutoSyncStatusText` live status line, and `#driveConflictBanner` shortcut inside `#tab-sync` in `index.html`.
- [ ] **Step 2:** Add `#driveConflictModal` in `index.html` with side-by-side Drive vs Local summary and 2 clear action buttons (`resolveDriveConflict('pull')`, `resolveDriveConflict('push')`) plus "Để sau".
- [ ] **Step 3:** Add compact, HIG-consistent styling in `css/hr-training-mobile.css` for `#btnTopDriveSync` states (`.sync-busy`, `.sync-pending`, `.sync-conflict`) and `.drive-conflict-grid`.
- [ ] **Step 4:** Wire `js/12-dashboard-pwa.js` startup sequence after `loadFromDB()` to call `setDriveAppDataReady(true)` and `startDriveContinuousSync()` (replacing the old empty-only `pullAllFromDrive` timeout so every device automatically syncs on startup).

---

### Task 4: Optional `CHKN_Drive_Bridge.gs` v1.3 Upgrade & `FEATURE_MAP.md`

**Files:**
- Modify: `CHKN_Drive_Bridge.gs`
- Modify: `FEATURE_MAP.md`

- [ ] **Step 1:** Upgrade `CHKN_Drive_Bridge.gs` to v1.3: add `LockService.getScriptLock()` in `pushCore`/`pushMedia`, optional `expectedUpdatedAt` conflict guard returning `{ ok: false, code: 'CONFLICT', remoteUpdatedAt, remoteDeviceLabel }` when `!req.force`, and `coreDeviceLabel`/`coreHash` fields in `getMeta` — keeping 100% compatibility with older clients.
- [ ] **Step 2:** Update `FEATURE_MAP.md` row for Tab 9 with the new continuous auto-sync functions and `#driveConflictModal`.

---

### Task 5: Automated Tests, Version Bump & Push to GitHub

**Files:**
- Test: `scripts/test-drive-auto-sync.mjs` (temporary or kept lightweight Node test verifying all 5 Review Focus cases + full state machine)
- Bump: `version.json`, `sw.js`, `js/12-dashboard-pwa.js`, `index.html` (via `node scripts/bump-version.mjs 2.1.0 "..."`)

- [ ] **Step 1:** Run automated Node test suite exercising the real `js/01-core-state.js` + `js/11-drive-sync-inbox.js` sync state machine across all scenarios (startup auto-pull, debounced auto-push, echo-loop prevention, concurrent edit during in-flight push, offline queue & reconnect flush, first-upgrade identical hash vs differing hash, deferred pull during open edit modal, conflict resolution pull & force-push with backup).
- [ ] **Step 2:** Run `node scripts/bump-version.mjs 2.1.0 "Tự động đồng bộ 2 chiều Google Drive liên tục PC & điện thoại + chống xung đột"` and verify exit code `0`.
- [ ] **Step 3:** Commit all changes cleanly and `git push origin main`.
