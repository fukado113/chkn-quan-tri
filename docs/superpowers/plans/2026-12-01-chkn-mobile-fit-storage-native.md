# CHKN Mobile-Fit, 3-Tier Storage & Native Packaging Implementation Plan

> **For agentic workers:** Execute task-by-task in strict order: Stage 0 (Feature Freeze & Preservation Tests) MUST pass 100% before Stage 1 (3-Tier Storage + Mobile-Fit CSS) begins, and Stage 1 MUST pass 100% before Stage 2 (Windows Tauri + Android Capacitor wrappers).

**Goal:** Guarantee 0% modification to existing business logic via automated contract & golden-snapshot tests, then add 3-tier anti-data-loss storage + 100% mobile-fit Android CSS, and finally scaffold standalone Windows (Tauri v2) and Android (Capacitor) native app wrappers sharing the single web source of truth.

**Architecture:**
- **Stage 0:** Pure Node.js contract & golden-snapshot test suite (`scripts/test-feature-preservation.mjs`) locking all 11 frozen business-logic JS files, DOM landmarks, HTML event handlers, and deterministic schedule/attendance engine outputs.
- **Stage 1 (Chặng A):** Zero-Build compatible additions: `js/15-storage-vault.js` (IndexedDB mirror + `navigator.storage.persist()` + quota alert + Windows File System Access API 30-day rotating folder backup + native bridge hook `window.CHKN_NATIVE`) and `css/mobile-fit.css` (strict `@media (max-width: 768px)` presentation-only rules fixing all horizontal overflow across 10 tabs without touching PC layout or JS logic).
- **Stage 2 (Chặng B):** Isolated native wrappers under `apps/desktop-tauri/` (Windows `.exe`) and `apps/mobile-capacitor/` (Android `.apk`) plus `scripts/sync-native-assets.mjs` so both native apps consume the exact root web app without duplicating business logic.

**Tech Stack:** Vanilla HTML/CSS/JS (Zero-Build PWA), Node.js 22 ESM test/build scripts, IndexedDB, File System Access API, Tauri v2 (Rust/WebView2), Capacitor (Android).

**Spec:** `docs/superpowers/specs/2026-12-01-chkn-mobile-fit-storage-native-design.md`

## Global Constraints

- **ZERO changes** to the 11 frozen business-logic files: `js/02-zip-openxml.js`, `js/03-hr-teams.js`, `js/04-schedule-engine.js`, `js/05-attendance-engine.js`, `js/06-export-excel.js`, `js/07-sched-ui-modals.js`, `js/08-training-db-ui.js`, `js/09-ocr-import-export.js`, `js/10-batch-radar-backup.js`, `js/13-security-crypto.js`, `js/14-personal-info-hub.js`.
- **100% backward compatibility** with existing `localStorage` (`chkn.unified.v1`), `IndexedDB` (`CHKN_Personnel_DB`, `chkn_files_db`), Google Drive sync, `.chknbackup`, and AES-256-GCM passwords/PINs/Recovery Keys.
- **Zero PC layout regressions:** All mobile-fit CSS rules live strictly inside `@media (max-width: 768px)` in `css/mobile-fit.css`.
- Every new CSS/JS file MUST be registered in `index.html`, `sw.js` (`APP_SHELL`), and `FEATURE_MAP.md`.
- `node scripts/bump-version.mjs --check`, `node scripts/test-feature-preservation.mjs`, and `node scripts/test-security-recovery.mjs` MUST exit `0`.

## Review Focus

- `localStorage` throws `QuotaExceededError` → data MUST still persist to `chkn_safety_vault_db` IndexedDB mirror and show a visible warning toast instead of silently failing.
- `localStorage` cleared by browser while IndexedDB mirror exists → `restoreStateFromVaultIfMissing()` MUST recover state cleanly on startup.
- Mobile viewport `360px` / `390px` / `412px` across all 10 tabs → zero page-level horizontal overflow (`scrollWidth <= innerWidth`), while 31-day attendance table scrolls smoothly inside its own container.
- Frozen business-logic files → `scripts/test-feature-preservation.mjs --verify-freeze` MUST fail if any of the 11 frozen JS files has SHA-256 drift from baseline.
- Native wrappers (`apps/desktop-tauri/`, `apps/mobile-capacitor/`) → MUST remain isolated from GitHub Pages root and never duplicate business JS files in git.

---

### Task 1 (Stage 0): Create Feature Preservation & Golden Snapshot Gate

**Files:**
- Create: `scripts/test-feature-preservation.mjs`
- Create: `scripts/feature-baseline.json`

**Interfaces:**
- Produces: CLI `node scripts/test-feature-preservation.mjs` (verifies frozen file hashes, DOM landmark IDs, HTML `onclick`/`onchange` handlers, global function symbols, and deterministic golden outputs of `loadSampleCHKN` → `generateSchedule` → `computeMonthAttendance`).

- [ ] **Step 1:** Implement `scripts/test-feature-preservation.mjs` with `--update-baseline` and default verify mode covering:
  1. SHA-256 checksum lock for all 11 frozen business-logic JS files.
  2. Verification that all 10 tab panes (`#tab-dash`..`#tab-sync`), key modals, and all HTML inline event handler targets exist.
  3. Execution of `js/01-core-state.js` + `js/03-hr-teams.js` + `js/04-schedule-engine.js` + `js/05-attendance-engine.js` in an isolated `vm` context with fixed deterministic inputs (`schedStart: '2026-05-01'`, `schedDays: 30`, `attMonth: 5`, `attYear: 2026`, sample CHKN roster + 2 sample leaves) and asserting exact equality against golden snapshot (staff count, 4-team assignment, 30 days of day/night shifts & substitutions, and attendance hours/codes for Mẫu 1/2/3).
- [ ] **Step 2:** Generate `scripts/feature-baseline.json` from untouched `v2.6.6` codebase.
- [ ] **Step 3:** Run `node scripts/test-feature-preservation.mjs` and verify exit code `0`.
- [ ] **Step 4:** Commit Stage 0 spec, plan, and preservation test suite.

---

### Task 2 (Stage 1A): Add 3-Tier Anti-Data-Loss Storage Vault (`js/15-storage-vault.js`)

**Files:**
- Create: `js/15-storage-vault.js`
- Create: `scripts/test-storage-vault.mjs`
- Modify: `js/01-core-state.js` (minimal hook in `writeStateToLocalStorage` + `loadState` fallback + visible error handling on `QuotaExceededError`)
- Modify: `index.html` (add compact 3-tier status & Windows folder auto-backup card inside `#tab-sync`, plus `<script src="./js/15-storage-vault.js"></script>`)
- Modify: `sw.js` (add `./js/15-storage-vault.js` to `APP_SHELL`)
- Modify: `FEATURE_MAP.md`

**Interfaces:**
- Consumes: `state`, `STORAGE_KEY`, `showToast`, `saveState`, `loadState`, `exportJsonBackup` / `records`, `window.CHKN_NATIVE` (optional native adapter from Stage 2).
- Produces:
  - `initStorageVault(): Promise<void>` (requests `navigator.storage.persist()`, restores missing `localStorage` from IndexedDB mirror if needed, initializes UI indicators)
  - `mirrorStateToSafetyVault(payload: object, meta?: { quotaError?: boolean }): Promise<void>`
  - `pickWindowsBackupFolder(): Promise<void>` (File System Access API folder picker + saves handle to `chkn_safety_vault_db`)
  - `syncWindowsFolderBackupNow(manual?: boolean): Promise<boolean>` (writes `CHKN_AutoBackup_Latest.json` + rotating 30-day `CHKN_Backup_YYYY-MM-DD.json`, or delegates to `window.CHKN_NATIVE.writeBackup` when running inside Tauri/Capacitor)
  - `restoreFromWindowsBackupFolder(): Promise<void>`
  - `renderStorageVaultStatusUi(): void`

- [ ] **Step 1:** Write `js/15-storage-vault.js` with separate IDB `chkn_safety_vault_db`, persistent storage request, 30-day rotating folder backup (File System Access API + `window.CHKN_NATIVE` adapter), and status UI renderer.
- [ ] **Step 2:** Wire minimal hooks in `js/01-core-state.js` (`writeStateToLocalStorage` notifies `mirrorStateToSafetyVault` and surfaces visible toast on `QuotaExceededError` instead of swallowing it).
- [ ] **Step 3:** Add the 3-tier Storage Safety Card into `#tab-sync` in `index.html`, load `./js/15-storage-vault.js`, and update `sw.js` + `FEATURE_MAP.md`.
- [ ] **Step 4:** Write and run `scripts/test-storage-vault.mjs` testing IndexedDB mirroring, `QuotaExceededError` fallback & recovery, and 30-day backup rotation cap.
- [ ] **Step 5:** Run `node scripts/test-feature-preservation.mjs` and `node scripts/bump-version.mjs --check` → verify exit code `0`.

---

### Task 3 (Stage 1B): Add Presentation-Only Mobile-Fit CSS (`css/mobile-fit.css`)

**Files:**
- Create: `css/mobile-fit.css`
- Modify: `index.html` (load `./css/mobile-fit.css` last in `<head>`)
- Modify: `sw.js` (add `./css/mobile-fit.css` to `APP_SHELL`)
- Modify: `FEATURE_MAP.md`

**Interfaces:**
- Pure CSS strictly scoped to `@media (max-width: 768px)` and `@media (max-width: 480px)`. Zero JS changes, zero PC (`> 768px`) changes.

- [ ] **Step 1:** Write `css/mobile-fit.css` fixing every verified overflow source:
  - Global anti-overflow (`html, body, .wrap, .tab-pane, .card { max-width: 100%; overflow-x: clip; }`, `min-width: 0` on flex/grid children).
  - Topbar & mobile bottom nav (`env(safe-area-inset-bottom)`, compact single-row header, 44px touch targets).
  - Tab 0 Dashboard (2-col KPI grid, 1-col cards/charts, contained heatmap scroll).
  - Tab 1 HR & Teams (1-col team board, wrapping filter/action bars, full-width inputs).
  - Tab 2 Schedule (`#tblSched` transformed via pure CSS into vertical day cards with `min-width: 0` on `.date-cell`, `.shift-box`, `.rest-box`, `.note-cell`; `.sched-cal-grid` contained scroll).
  - Tab 3 Attendance (`#attGridWrap` isolated horizontal scroll inside `.sc`, compact sticky name column `min-width: 112px; max-width: 132px`).
  - Tabs 4–9 (1-col forms/buttons, `min-width: 0` on `.cmd-input` and dropdown triggers, responsive modals `max-width: calc(100vw - 16px)`).
- [ ] **Step 2:** Register `./css/mobile-fit.css` in `index.html`, `sw.js`, and `FEATURE_MAP.md`.
- [ ] **Step 3:** Run `node scripts/test-feature-preservation.mjs`, `node scripts/bump-version.mjs --check`, and `node scripts/test-security-recovery.mjs` → verify exit code `0`.

---

### Task 4 (Stage 2): Scaffold Isolated Windows (Tauri v2) & Android (Capacitor) Wrappers + Asset Sync Script

**Files:**
- Create: `scripts/sync-native-assets.mjs`
- Create: `apps/desktop-tauri/` (`package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src-tauri/src/main.rs`, `src-tauri/src/lib.rs`, `src-tauri/capabilities/default.json`, `README.md`)
- Create: `apps/mobile-capacitor/` (`package.json`, `capacitor.config.json`, `native-bridge.js`, `README.md`)
- Modify: `.gitignore` (ignore `apps/*/node_modules/`, `apps/desktop-tauri/dist-web/`, `apps/desktop-tauri/src-tauri/target/`, `apps/mobile-capacitor/www/`, `apps/mobile-capacitor/android/app/build/`, `*.jks`, `*.keystore`)

**Interfaces:**
- Produces:
  - `node scripts/sync-native-assets.mjs` (copies root `index.html`, `css/`, `js/`, `icons/` into both native shells without duplicating source in git).
  - `window.CHKN_NATIVE` bridge contract consumed automatically by `js/15-storage-vault.js` (Windows Tauri Rust commands `write_backup`, `read_latest_backup`, `list_backups`, `save_export_file`; Android Capacitor `Filesystem` + `Share` + hardware Back button).

- [ ] **Step 1:** Implement `scripts/sync-native-assets.mjs` and test it runs cleanly and copies all `APP_SHELL` assets.
- [ ] **Step 2:** Scaffold `apps/desktop-tauri/` (Tauri v2 config + Rust commands for persistent Windows folder backup & native save dialog + step-by-step Windows build README).
- [ ] **Step 3:** Scaffold `apps/mobile-capacitor/` (Capacitor config + Android `Filesystem`/`Share`/Back-button bridge + step-by-step `.apk` & keystore build README).
- [ ] **Step 4:** Update `.gitignore`, run full verification (`bump-version.mjs --check`, `test-feature-preservation.mjs`, `test-storage-vault.mjs`, `test-security-recovery.mjs`, `sync-native-assets.mjs`).
