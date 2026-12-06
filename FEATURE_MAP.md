# FEATURE_MAP — Bản đồ tính năng Hệ thống Quản trị Đội CHKN

> **Mục đích:** Giúp trợ lý AI và người phát triển đi **thẳng vào đúng tệp cần sửa** theo tên tính năng mà không phải quét toàn bộ kho mã nguồn.

---

## 1. Tra cứu nhanh theo tính năng

| Tính năng / Màn hình | Tệp JS chính | Tệp CSS | Vùng HTML (`index.html`) | Hàm / Biểu tượng chính |
| --- | --- | --- | --- | --- |
| **Tab 0 — Tổng quan nhanh (Dashboard), Biểu đồ Donut, So sánh 4 Tổ, Bản đồ nhiệt 37×12 & Sidebar SaaS PC** | `js/12-dashboard-pwa.js` | `css/hr-training-mobile.css`, `css/core.css` | `#tab-dash`, `#dashAnalyticsRow`, `#dashHeatmapCard`, `#btnToggleSidebar` | `renderDashboardTab`, `renderDashboardDonutChart`, `renderDashboardTeamCompare`, `renderDashboardHeatmap`, `toggleDesktopSidebar`, `updateSidebarStepperState` |
| **Tìm nhanh 360° (`Ctrl+K`)** | `js/12-dashboard-pwa.js` | `css/hr-training-mobile.css` | `#quickSearchModal` | `openQuickSearchModal`, `runQuickSearch` |
| **Tab 1 — Quản lý nhân sự từng Tổ (Thêm / Sửa / Xóa / Chuyển tổ / Đổi chéo)** | `js/07-sched-ui-modals.js`, `js/03-hr-teams.js` | `css/hr-training-mobile.css` (Team Board), `css/core.css` | `#tab-hr`, `#staffEditModal`, `#staffSwapModal` | `renderHrTab`, `renderTeamBoard`, `openStaffEditModal`, `saveStaffEditModal`, `openStaffSwapModal`, `confirmStaffSwap`, `syncStaffListToHrRecords` |
| **Tab 1 — Nạp danh sách Excel, phân loại CB/TT/LX/NV, chia đều 4 Tổ & Đăng ký nghỉ phép** | `js/03-hr-teams.js`, `js/07-sched-ui-modals.js` | `css/core.css` | `#tab-hr`, `#boxLeaves` | `applyRosterImport`, `classifyRole`, `autoDivideTeams`, `loadSampleCHKN`, `#btnAddLeave` |
| **Tab 2 — Thuật toán chia lịch 4 Tổ, tăng cường thông minh, ghi chú vắng** | `js/04-schedule-engine.js` | — | `#tab-sched` | `generateSchedule`, `getEffectiveShiftRoster`, `getRestTeamRoster`, `sortStaffByRank`, `getDayLeaveNotes`, `collectScheduleStatsAndWarnings` |
| **Tab 2 — Hiển thị bảng Lịch trực, Lịch Tháng (Calendar View), In A4 ngang & Modal tùy biến ca trực** | `js/07-sched-ui-modals.js` | `css/schedule-att.css`, `css/hr-training-mobile.css` (`@media print`) | `#tab-sched`, `#tblSched`, `#schedCalendarWrap`, `#modalWrap` | `renderScheduleTab`, `setSchedViewMode`, `renderScheduleCalendarView`, `openDayQuickDetailModal`, `openShiftModal`, `printScheduleA4` |
| **Tab 2 & Tab 3 — Up/Nhập lịch trực thủ công (.xlsx/.xls/.docx/.csv) → Tự chấm công** | `js/06-export-excel.js`, `js/07-sched-ui-modals.js`, `js/05-attendance-engine.js` | `css/schedule-att.css` | `#tab-att`, `#btnUploadManualSchedAtt`, `#modalWrap` | `parseExternalScheduleDoc`, `downloadManualScheduleTemplateXlsx`, `openImportScheduleModal`, `parseShiftCellEntries`, `parseLeaveNoteEntries` |
| **Tab 3 — Bảng chấm công Mẫu 1 · Mẫu 2 · Mẫu 3 & quy đổi giờ** | `js/05-attendance-engine.js`, `js/07-sched-ui-modals.js` | `css/schedule-att.css` | `#tab-att`, `#tblAtt` | `computeMonthAttendance`, `renderAttendanceTab`, `openCellModal` |
| **Tab 4 — Xuất Excel Lịch trực (3 sheet) & Xuất Chấm công (Độc lập / Mẫu đơn vị)** | `js/06-export-excel.js`, `js/02-zip-openxml.js` | `css/schedule-att.css` | `#tab-exp` | `buildScheduleSheetsForExport`, `exportStandaloneAttendanceXlsx`, `exportIntoUnitTemplateXlsx` |
| **Tab 5 — Hồ sơ nhân sự & Đào tạo (Phân tầng / Bảng phẳng / Thẻ hồ sơ 3×4, tìm kiếm, xóa loạt)** | `js/08-training-db-ui.js` | `css/hr-training-mobile.css` | `#tab-search`, `#hrCardsGrid` | `loadFromDB`, `saveAllToDB`, `evaluateExpiry`, `setHrTableView`, `filterHrByStatus`, `renderHrCardItem`, `renderMainTable`, `renderHrStaffRow`, `deleteSelectedHrRecords` |
| **Tab 6 — Quét Scan OCR tiếng Việt (PDF/Ảnh), duyệt nhập & Lịch sử cập nhật ĐT (Xóa/Hoàn tác nhanh trên Mobile & PC)** | `js/09-ocr-import-export.js`, `js/11-drive-sync-inbox.js` | `css/hr-training-mobile.css` | `#tab-ocr`, `#ocrConfirmBar`, `#ocrHistoryCard`, `#trainingHistoryModal`, `#inboxTrainingHistorySection`, `#ocrRawModal` | `recognizeCanvasSmart`, `analyzeScannedPages`, `renderOcrMatchesTable`, `updateOcrSelectedCount`, `commitOcrResultsToDb`, `recordTrainingUpdateHistory`, `mergeTrainingUpdateHistory`, `renderTrainingUpdateHistory`, `openTrainingHistoryModal`, `closeTrainingHistoryModal`, `undoTrainingHistoryPerson`, `undoTrainingHistoryBatch` |
| **Nhập Word/Excel Hồ sơ thông minh & Xuất Hồ sơ CV chuyên nghiệp (Times New Roman · A4 · Excel 4 Sheet · Word CV .docx · CV Canvas PNG/ZIP/In PDF)** | `js/09-ocr-import-export.js`, `js/06-export-excel.js`, `js/08-training-db-ui.js`, `js/10-batch-radar-backup.js` | `css/hr-training-mobile.css` | `#tab-search`, `#hrBulkBar`, `#editModal`, `#modalWrap` | `smartImportFiles`, `openHrExportCenterModal`, `exportFullXlsx`, `exportTrainingDocx`, `renderPersonCvToCanvas`, `openCvCanvasPreviewModal`, `exportCvCanvasZip`, `printCvCanvasesA4`, `openSelectedHrCvCanvas`, `openSingleRecordCvCanvas`, `exportSingleRecordXlsx` |
| **Tab 7 — Cập nhật đào tạo hàng loạt & Lịch sử cập nhật ĐT** | `js/10-batch-radar-backup.js`, `js/09-ocr-import-export.js` | `css/hr-training-mobile.css` | `#tab-batch`, `#batchHistoryCard` | `initBatchSubjects`, `renderBatchTable`, `applyBatchCourseUpdate`, `renderTrainingUpdateHistory` |
| **Tab 8 — Radar hết hạn & Lệnh tra cứu nhanh & Modal sửa hồ sơ ĐT** | `js/10-batch-radar-backup.js` | `css/hr-training-mobile.css` | `#tab-radar`, `#editModal` | `renderRadar`, `executeCommand`, `openEditModal`, `saveModalRecord` |
| **Sao lưu / Khôi phục JSON, Đồng bộ Tab 1↔5 & Tải bản HTML độc lập** | `js/10-batch-radar-backup.js` | — | `#tab-sync`, `#moreMenuPop` | `exportJsonBackup`, `importUniversalJsonFile`, `syncRecordsToScheduleStaff`, `syncScheduleStaffToRecords`, `downloadSelfHtml` |
| **Tab 9 — Đồng bộ Google Drive 2 chiều, Quét Drive ngay & Cài giờ quét tự động** | `js/11-drive-sync-inbox.js`, `CHKN_Drive_Bridge.gs` | `css/hr-training-mobile.css` | `#tab-sync`, `#driveScanScheduleBox`, `#inboxModal` | `loadDriveConfig`, `pushAllToDrive`, `pullAllFromDrive`, `checkDriveInbox`, `scanDriveInboxNow`, `saveDriveScanSchedule`, `startDriveAutoScanScheduler`, `openInboxModal` |
| **Tự động đồng bộ liên tục PC ↔ Điện thoại (đẩy khi có thay đổi, kéo khi mở/quay lại App, gộp theo `_mtime` từng hồ sơ)** | `js/11-drive-sync-inbox.js` (hook ở `saveState` — `js/01`, `saveAllToDB` — `js/08`, `saveTrainingUpdateHistory` — `js/09`, khởi động ở `js/12`) | `css/hr-training-mobile.css` | `#chkDriveAutoSync`, `#driveAutoSyncStatus`, `#btnTopDriveSync` | `startDriveAutoSync`, `runDriveSmartSync`, `notifyDriveLocalChange`, `mergeCoreSyncPayloads`, `stampRecordMtimes`, `markDriveSyncBaseline`, `applyRemoteCorePayload`, `onDriveAutoSyncToggle` |
| **Xuất / Chia sẻ file thông minh trên Android (`navigator.share` / Drive / Tải)** | `js/12-dashboard-pwa.js` | `css/hr-training-mobile.css` | `#smartExportModal` | `openSmartExportModal`, `runSmartExportAction` |
| **PWA Offline, Thanh đáy Android & Nút tự động cập nhật phiên bản** | `js/12-dashboard-pwa.js`, `sw.js`, `version.json` | `css/hr-training-mobile.css` | `#pwaUpdateBanner`, `#btnTopUpdate`, `#mobileBottomNav` | `checkForAppUpdate`, `applyAppUpdate`, `markUpdateAvailable`, `wireServiceWorkerLifecycle` |
| **Lõi trạng thái, lưu `localStorage`/IDB & chuẩn hóa tiếng Việt** | `js/01-core-state.js` | `css/core.css` | — | `state`, `uiState`, `saveState`, `loadState`, `strip`, `normVN`, `showToast` |

---

## 2. Lưu ý phụ thuộc chéo khi chỉnh sửa

- **Sửa hiển thị Lịch trực:** Kiểm tra đủ 3 nơi nếu cần đồng nhất — `renderScheduleTab` (`js/07-sched-ui-modals.js`), `buildScheduleSheetsForExport` (`js/06-export-excel.js`), và `renderDashboardTab` (`js/12-dashboard-pwa.js`).
- **Thêm/xóa tệp CSS hoặc JS mới:** Nhớ thêm vào `index.html`, `APP_SHELL` trong `sw.js` và cập nhật bảng trong `FEATURE_MAP.md`.
- **Phát hành phiên bản mới (để điện thoại tự hiện nút Cập nhật):** Chạy duy nhất 1 lệnh:
  ```bash
  node scripts/bump-version.mjs 1.4.1 "Mô tả ngắn tính năng vừa cập nhật"
  ```
  Script sẽ tự kiểm tra cú pháp toàn bộ file JS, kiểm tra `sw.js`, và cập nhật đồng bộ `version.json`, `sw.js`, `js/12-dashboard-pwa.js`, `index.html`.
