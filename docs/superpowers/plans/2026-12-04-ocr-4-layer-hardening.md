# Hệ thống Chống lỗi OCR 4 Lớp Khép kín — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nâng cấp toàn diện luồng OCR không cần API key ngoài qua 4 lớp khép kín (tiền xử lý ảnh & cắt dải bảng Canvas, `CHKN_Drive_Bridge.gs` v2.6 trả cấu trúc `tables`, khớp mờ 37 nhân sự + kiểm tra hợp lệ dữ liệu, và hậu kiểm sửa nhanh `✎` + soi ảnh gốc tại Tab 5).

**Architecture:** Thêm một module lõi dùng chung `js/23-ocr-hardening.js` (Zero-Build) chứa các hàm thuần xử lý ảnh Canvas, cắt dải bảng dày, khớp mờ danh sách Đội CHKN và kiểm tra hợp lệ dữ liệu. Nâng cấp `CHKN_Drive_Bridge.gs` lên `v2.6` để giữ nguyên ma trận bảng `tables` (kể cả ô trống và tài liệu 1 trang) trong phản hồi trực tiếp của `ocrImageTemp` / `uploadToInbox`, sau đó nối thống nhất vào `js/18-universal-intake.js`, `js/14-personal-info-hub.js` và lọc dấu đỏ vào `js/09-ocr-import-export.js`.

**Tech Stack:** Vanilla JavaScript (ES2020, Zero-Build PWA), HTML5 Canvas 2D API, Google Apps Script (`CHKN_Drive_Bridge.gs`), Node.js `vm` / `assert` cho unit test không phụ thuộc bundler.

**Spec:** `docs/superpowers/specs/2026-12-04-ocr-4-layer-hardening-design.md`

## Global Constraints

- **Zero-Build PWA:** Không thêm bundler/dependencies; mọi tệp JS mới phải nạp ở cuối `index.html`, khai báo vào `APP_SHELL` trong `sw.js`, và cập nhật `FEATURE_MAP.md`.
- **100% Zero-API-Key:** Chỉ dùng `CHKN_Drive_Bridge.gs` (Google Drive OCR) và API trình duyệt chuẩn (`Canvas 2D`, `Tesseract.js` sẵn có).
- **Tương thích ngược Bridge:** Phải hoạt động trơn tru khi người dùng vẫn đang chạy `CHKN_Drive_Bridge.gs` v2.5 trở xuống (không có trường `tables` trong JSON trả về).
- **Bảo toàn ảnh màu gốc trên Drive:** Ảnh xám/tẩy dấu đỏ chỉ dùng tạm cho `ocrImageTemp`; `archiveIntakeItemToDrive` luôn lưu file màu gốc nguyên vẹn.
- **Chống ghép lệch người:** Khi số lượng nhân sự khớp khác số lượng ngày ở chế độ văn bản phẳng, tuyệt đối để trống ô ngày và hiện cảnh báo vàng.
- **Kiểm chứng bắt buộc:** `node scripts/bump-version.mjs --check` thoát mã `0` trước khi hoàn tất.

## Review Focus

1. **Bảng 1 trang trong `CHKN_Drive_Bridge.gs` có ô trống ở đầu/giữa hàng:** Bản cũ trả `body.getText()` khi `pages.length < 2` và bỏ ô trống (`if (cellTxt)`) gây dịch cột — test Task 1 bắt buộc kiểm chứng giữ đúng chỉ số cột trên bảng 1 trang có ô `""`.
2. **Ảnh chụp màn hình đen trắng (0% pixel đỏ) đi qua `removeRedStampOnCanvas`:** Không được làm mờ nét chữ đen hoặc tốn CPU biến đổi ảnh khi `redRatio <= 0.003` — test Task 2 kiểm chứng fast-path không đổi pixel.
3. **Khớp mờ họ tên gặp 2 nhân sự gần giống nhau (ví dụ `Trang Trọng Nghĩa` vs `Trang Trọng Quốc`):** Khoảng cách Levenshtein gần nhưng có > 1 ứng viên phải trả `null` thay vì khớp nhầm người — test Task 2 kiểm chứng tính duy nhất.
4. **Học viên/nhân sự bị gắn cờ `suspect` (ngày `32/13/1999`, SĐT 8 số) hoặc `isFuzzyMatch`:** Phải tự động **bỏ tích chọn mặc định** trong `#infoHubPreviewBox`, và chỉ tích lại sau khi người dùng sửa nhanh `✎` thành giá trị hợp lệ — test Task 4 kiểm chứng.
5. **Rò rỉ bộ nhớ Object URL khi nạp nhiều lần ảnh vào Tab 5:** `clearInfoHubPreview()` và `commitInfoHubPreview()` phải gọi `URL.revokeObjectURL` cho toàn bộ ảnh xem trước — test Task 4 kiểm chứng.

---

### Task 1: Nâng cấp `CHKN_Drive_Bridge.gs` lên `v2.6` trả cấu trúc `tables` giữ nguyên ô trống

**Files:**
- Modify: `CHKN_Drive_Bridge.gs:24` (`BRIDGE_VERSION`), `CHKN_Drive_Bridge.gs:290-442` (`extractTextWithDriveOcr`, `extractDocTextWithPageMarkers`), `CHKN_Drive_Bridge.gs:960-1009` (`uploadToInbox`, `ocrImageTemp`)
- Test: `tests/ocr-bridge-tables.test.mjs`

**Interfaces:**
- Consumes: `DocumentApp` mock trong test; Google Docs `ElementType.TABLE` ở Apps Script.
- Produces:
  - `BRIDGE_VERSION = '2.6'`
  - `extractDocTables(docId) -> string[][][]` (mỗi bảng là ma trận 2D `rows × cols`, giữ nguyên `""` cho ô trống)
  - `extractTextWithDriveOcr(file) -> { ok: boolean, method: string, text: string, tables: string[][][], error?: string }`
  - Phản hồi JSON của `ocrImageTemp` và `uploadToInbox` có thêm `tables: string[][][]` (nhưng `CHKN_Inbox_Queue.json` không lưu `tables`).

- [ ] **Step 1: Write the failing test**

Tạo `tests/ocr-bridge-tables.test.mjs` nạp các hàm thuần `extractDocTables` và `extractDocTextWithPageMarkers` từ `CHKN_Drive_Bridge.gs` với mock `DocumentApp` chứa 1 bảng 1 trang có ô trống ở cột 6 dòng 1 (`["Stt","Mã NV","Họ và tên","","Trong ngành hàng không"]`):
- Assert `BRIDGE_VERSION === '2.6'`.
- Assert `extractDocTables('mock-id')` trả về 1 bảng có đúng số cột ở mọi hàng, giữ nguyên `""` tại `[0][3]` (Review Focus #1).
- Assert `extractDocTextWithPageMarkers('mock-id')` không đánh rơi bảng trên tài liệu 1 trang.

- [ ] **Step 2: Run test to verify it fails**

Run: `node tests/ocr-bridge-tables.test.mjs`
Expected: FAIL (`BRIDGE_VERSION` is `'2.5'` / `extractDocTables is not defined`).

- [ ] **Step 3: Implement `v2.6` table extraction in `CHKN_Drive_Bridge.gs`**

1. Đổi `const BRIDGE_VERSION = '2.6';` tại dòng 24.
2. Thêm `function extractDocTables(docId)` duyệt mọi `DocumentApp.ElementType.TABLE` trong `doc.getBody()`, giữ nguyên mọi ô (kể cả `""`) theo đúng chỉ số cột `0..numCells-1`, bỏ qua bảng chỉ có 1 ô đơn thuần không phải bảng dữ liệu (`numRows < 2 && numCols < 2`).
3. Trong `extractDocTextWithPageMarkers(docId)`: giữ `cells.push(cellTxt)` (không lọc bỏ ô trống làm dịch cột khi nối ` | `), và trong `extractTextWithDriveOcr(file)` gọi `extractDocTables(docId)` trước khi trash `tempDoc`, trả thêm `tables` trong kết quả.
4. Trong `ocrImageTemp` (dòng 989-1008) và `uploadToInbox` (dòng 985): gắn `tables: (ocrRes && ocrRes.tables) || []` vào `jsonOut(...)`, **không** ghi `tables` vào `CHKN_Inbox_Queue.json`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node tests/ocr-bridge-tables.test.mjs`
Expected: PASS (`ALL BRIDGE TABLE TESTS PASSED`).

- [ ] **Step 5: Commit**

```bash
git add CHKN_Drive_Bridge.gs tests/ocr-bridge-tables.test.mjs
git commit -m "feat(bridge): nâng CHKN_Drive_Bridge lên v2.6 trả cấu trúc tables giữ nguyên ô trống"
```

---

### Task 2: Tạo module lõi `js/23-ocr-hardening.js` (Lớp 1 tiền xử lý ảnh/cắt dải bảng + Lớp 3 khớp mờ & kiểm tra hợp lệ)

**Files:**
- Create: `js/23-ocr-hardening.js`
- Modify: `index.html` (thêm `<script src="js/23-ocr-hardening.js?v=..."></script>`), `sw.js` (thêm `./js/23-ocr-hardening.js` vào `APP_SHELL`), `FEATURE_MAP.md` (thêm dòng tra cứu `js/23-ocr-hardening.js`)
- Test: `tests/ocr-hardening-core.test.mjs`

**Interfaces:**
- Consumes: `records`, `infoHubNorm`, `normalizeExcelDateStr`, `normalizeCccd` (toàn cục từ `js/01`, `js/08`, `js/14`).
- Produces (toàn cục trong `js/23-ocr-hardening.js`):
  - `removeRedStampOnCanvas(canvas) -> { applied: boolean, redRatio: number }`
  - `enhanceCanvasForOcr(canvas, opts?) -> HTMLCanvasElement`
  - `detectHorizontalTableBands(canvas) -> { isDenseTable: boolean, headerYEnd: number, rowLines: number[] }`
  - `sliceDenseTableToStrips(canvas, maxRowsPerStrip = 9) -> HTMLCanvasElement[]`
  - `ocrLevenshtein(a, b) -> number`
  - `fuzzyMatchChknStaff({ mnv, cccd, hoTen }, recList?) -> { record, via, isFuzzyMatch } | null`
  - `sanitizeOcrFieldValue(rawVal, fieldKey, fieldLabel) -> { value: string, suspect: boolean, reason: string }`
  - `mergeMultiPageTables(tables) -> string[][][]`
  - `runHardenedOcrForFile(file, opts?) -> Promise<{ ok: boolean, text: string, tables: string[][][], method: string, usedSlicing: boolean, warning?: string }>`

- [ ] **Step 1: Write the failing test**

Tạo `tests/ocr-hardening-core.test.mjs` kiểm thử:
1. `removeRedStampOnCanvas` trên mock `ImageData` đen-trắng (0% pixel đỏ) → `applied === false`, pixel chữ đen không đổi (Review Focus #2); và trên mock có 5% pixel đỏ `(210, 35, 35)` → `applied === true`, pixel đỏ đổi thành trắng `(255, 255, 255)` trong khi pixel chữ đen `(20, 20, 20)` giữ nguyên.
2. `fuzzyMatchChknStaff`:
   - `mnv: "481009871"` → khớp chính xác MNV `009871` (`isFuzzyMatch: false`).
   - `hoTen: "Nguyen Thanh Quv"` (lệch 1 ký tự) → khớp mờ `Nguyễn Thanh Quý` (`isFuzzyMatch: true`).
   - `hoTen: "Trang Trong Ngh"` khi có cả `Trang Trọng Nghĩa` và `Trang Trọng Quốc` → kiểm tra trường hợp nhập nhằng 2 ứng viên cùng khoảng cách trả `null` (Review Focus #3).
3. `sanitizeOcrFieldValue`:
   - Ngày `"2O/l2/l985"` với nhãn `"Ngày vào ngành hàng không"` → `{ value: "20/12/1985", suspect: false }`.
   - Ngày `"32/13/1999"` → `{ suspect: true, reason: ... }`.
   - SĐT `"09054844"` (8 số) → `{ suspect: true }`.
4. `mergeMultiPageTables`: 2 bảng cùng 6 cột mà bảng 2 không có dòng tiêu đề → gộp nối liền dữ liệu dưới tiêu đề bảng 1.

- [ ] **Step 2: Run test to verify it fails**

Run: `node tests/ocr-hardening-core.test.mjs`
Expected: FAIL (`ENOENT: js/23-ocr-hardening.js`).

- [ ] **Step 3: Implement `js/23-ocr-hardening.js` and register in `index.html`, `sw.js`, `FEATURE_MAP.md`**

1. Viết `js/23-ocr-hardening.js` với đúng 9 hàm trong khối Interfaces:
   - `removeRedStampOnCanvas`: quét 1 lượt đếm `redCount` (`R > 130 && R - G > 45 && R - B > 45`); nếu `redRatio <= 0.003` trả `{ applied: false, redRatio }` ngay lập tức; ngược lại đặt pixel đỏ về `(255, 255, 255)`.
   - `enhanceCanvasForOcr`: nếu `canvas.width < 1400`, phóng tỉ lệ lên tối đa `2000px` (trần `2400px`); chạy `removeRedStampOnCanvas`; kéo tương phản nhẹ cho ảnh nền xám/bóng đổ.
   - `detectHorizontalTableBands` & `sliceDenseTableToStrips`: chiếu mật độ pixel tối theo từng hàng ngang để tìm các vạch kẻ ngang liên tục (`>= 55%` chiều rộng vùng bảng); nếu tìm thấy `>= 12` dòng kẻ đều nhau, cắt vùng tiêu đề (`0..headerYEnd`) ghép với từng nhóm `8–10` dòng dữ liệu thành mảng canvas con.
   - `fuzzyMatchChknStaff`, `sanitizeOcrFieldValue`, `mergeMultiPageTables`.
   - `runHardenedOcrForFile(file, opts)`: với file ảnh, vẽ lên `Canvas` → `enhanceCanvasForOcr` → nếu có Google Drive Bridge thì gọi `ocrImageTemp` (gửi bản JPEG chất lượng 0.9 của canvas đã tiền xử lý); nếu kết quả không có `tables` (hoặc bảng rỗng) và `detectHorizontalTableBands(canvas).isDenseTable` thì chạy `sliceDenseTableToStrips` gửi song song tối đa 5 luồng `ocrImageTemp` rồi ghép `tables` / `text`; nếu không có Bridge thì fallback `recognizeCanvasSmart` / `Tesseract`.
2. Khai báo `<script src="js/23-ocr-hardening.js?v=..."></script>` ở cuối `index.html` (sau `js/22-training-valid-filter.js`), thêm `./js/23-ocr-hardening.js` vào `APP_SHELL` trong `sw.js`, và thêm dòng tài liệu vào `FEATURE_MAP.md`.

- [ ] **Step 4: Run test & check script to verify**

Run: `node tests/ocr-hardening-core.test.mjs && node scripts/bump-version.mjs --check`
Expected: PASS (`ALL OCR HARDENING CORE TESTS PASSED` và exit code `0`).

- [ ] **Step 5: Commit**

```bash
git add js/23-ocr-hardening.js index.html sw.js FEATURE_MAP.md tests/ocr-hardening-core.test.mjs
git commit -m "feat(ocr): thêm module lõi js/23-ocr-hardening.js (lọc dấu đỏ, cắt dải bảng, khớp mờ 37 nhân sự)"
```

---

### Task 3: Nối thống nhất `runHardenedOcrForFile` vào Nạp nhanh 360° (`js/18`), Tab 5 (`js/14`) & Lọc dấu đỏ vào Tab 6 (`js/09`)

**Files:**
- Modify: `js/18-universal-intake.js:632-690`, `js/18-universal-intake.js:895-920`
- Modify: `js/14-personal-info-hub.js:480-660` (`infoHubParseSingleFile`, `handleInfoHubFilesSelected`)
- Modify: `js/09-ocr-import-export.js:168-190` (`preprocessVietnamScan`)
- Test: `tests/ocr-pipeline-wiring.test.mjs`

**Interfaces:**
- Consumes: `runHardenedOcrForFile`, `removeRedStampOnCanvas`, `fuzzyMatchChknStaff`, `sanitizeOcrFieldValue`, `mergeMultiPageTables` từ Task 2.
- Produces:
  - `infoHubParseFromOcrResult(ocrRes, sourceName, origFile?) -> Array<InfoHubRawEntry>` (ưu tiên `tables` → `infoHubExtractMatrixEntries`, fallback `text` → `infoHubExtractFromPlainText`)
  - `handleInfoHubFilesSelected(fileList, preParsedMap?)` hỗ trợ nhận kết quả `tables` + `text` + tham chiếu ảnh gốc từ `js/18-universal-intake.js` mà không ép thành `.txt` phẳng.

- [ ] **Step 1: Write the failing test**

Tạo `tests/ocr-pipeline-wiring.test.mjs` kiểm thử:
1. `infoHubParseFromOcrResult({ ok: true, tables: [[...3-row merged header...]], text: "flattened..." }, "anh.png")` → phải ưu tiên đi qua `infoHubExtractMatrixEntries` từ `tables` và bóc được `Trong ngành hàng không - Ngày: "20/2/1985"` (không đi qua `plainText`).
2. `infoHubParseFromOcrResult` khi Bridge cũ trả `{ ok: true, text: "...", tables: [] }` → fallback êm ái về `infoHubExtractFromPlainText`.
3. `infoHubFindStaffMatch` gọi `fuzzyMatchChknStaff` khi không khớp chính xác, trả về `{ record, via, isFuzzyMatch: true }`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node tests/ocr-pipeline-wiring.test.mjs`
Expected: FAIL (`infoHubParseFromOcrResult is not defined`).

- [ ] **Step 3: Wire `js/14-personal-info-hub.js`, `js/18-universal-intake.js`, and `js/09-ocr-import-export.js`**

1. Trong `js/14-personal-info-hub.js`:
   - Thêm `infoHubParseFromOcrResult(ocrRes, sourceName)`: nếu `ocrRes.tables?.length`, gọi `mergeMultiPageTables(ocrRes.tables)` rồi chạy `infoHubExtractMatrixEntries` cho từng bảng; nếu không trích được dòng nào thì fallback `infoHubExtractFromPlainText(ocrRes.text, sourceName)`.
   - Trong `infoHubParseSingleFile(file)` nhánh ảnh (`.png/.jpg/.webp/.bmp`) và PDF scan: gọi `runHardenedOcrForFile(file)` khi có sẵn thay vì chỉ gọi Tesseract thô.
   - Trong `infoHubFindStaffMatch`: sau khớp chính xác, fallback sang `fuzzyMatchChknStaff` nếu có, giữ cờ `isFuzzyMatch`.
   - Áp dụng `sanitizeOcrFieldValue` cho mọi trường trích ra từ OCR (lưu metadata `fieldMeta[fieldId] = { suspect, reason }`).
2. Trong `js/18-universal-intake.js`:
   - `runGoogleDriveOcrForFile(file)`: với ảnh, dùng `runHardenedOcrForFile(file)` (gọi `ocrImageTemp` trên bản tiền xử lý) để lấy `{ text, tables }`, **không** thay thế `it.file` gốc (đảm bảo `archiveIntakeItemToDrive` luôn tải bản màu gốc lên Drive!).
   - Khi chuyển nhóm `personal_info` sang Tab 5 (`executeUniversalIntakeQueue`), truyền kèm map `{ tables, text, origFile }` thay vì chỉ tạo virtual `.txt` phẳng.
3. Trong `js/09-ocr-import-export.js`:
   - Ở đầu `preprocessVietnamScan(canvas, opts)`: gọi `if (typeof removeRedStampOnCanvas === 'function') removeRedStampOnCanvas(canvas);` trước khi chuyển xám để cứu chữ/số bị con dấu đỏ đè lên.

- [ ] **Step 4: Run test & check script to verify**

Run: `node tests/ocr-pipeline-wiring.test.mjs && node scripts/bump-version.mjs --check`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add js/14-personal-info-hub.js js/18-universal-intake.js js/09-ocr-import-export.js tests/ocr-pipeline-wiring.test.mjs
git commit -m "feat(ocr): nối lõi OCR 4 lớp vào Tab 5, Nạp nhanh 360 và lọc dấu đỏ cho Tab 6"
```

---

### Task 4: Lớp 4 — Hậu kiểm tại chỗ trên Tab 5 (Sửa nhanh `✎`, cờ `suspect`/`fuzzy` bỏ chọn mặc định, cảnh báo lệch dòng & `👁️ Xem ảnh gốc`)

**Files:**
- Modify: `js/14-personal-info-hub.js:650-1040` (`renderInfoHubPreview`, `clearInfoHubPreview`, `commitInfoHubPreview`, thêm `editInfoHubItemField`, `openInfoHubSourceImageModal`)
- Test: `tests/ocr-preview-review.test.mjs`

**Interfaces:**
- Consumes: `fieldMeta` (`{ suspect, reason }`), `isFuzzyMatch`, `sanitizeOcrFieldValue` từ Task 2 & Task 3.
- Produces:
  - `editInfoHubItemField(idx, fIdx)` (mở prompt/inline input sửa giá trị, tự chạy lại `sanitizeOcrFieldValue`, tự gỡ `suspect` & tích lại nếu hợp lệ)
  - `openInfoHubSourceImageModal(imgIdx = 0)` (mở modal phóng to ảnh gốc đối chiếu)
  - `infoHubPreviewImageUrls` (được giải phóng bằng `URL.revokeObjectURL` trong `clearInfoHubPreview()` và sau `commitInfoHubPreview()`).

- [ ] **Step 1: Write the failing test**

Tạo `tests/ocr-preview-review.test.mjs` kiểm thử:
1. Item có trường `suspect: true` (VD ngày `"32/13/1999"`) hoặc `isFuzzyMatch: true` → sau khi khởi tạo `handleInfoHubFilesSelected` / `renderInfoHubPreview`, trường `suspect` không nằm trong `it.selectedFields` và dòng `isFuzzyMatch` có `it.checked === false` (Review Focus #4).
2. Gọi `applyInfoHubInlineFieldEdit(0, fIdx, "20/02/1985")` → cập nhật giá trị mới, `suspect` chuyển thành `false`, tự động thêm lại `fieldId` vào `it.selectedFields` và bật `it.checked = true`.
3. Gọi `clearInfoHubPreview()` → gọi `URL.revokeObjectURL` cho toàn bộ URL đã lưu trong `infoHubPreviewImageUrls` và làm rỗng mảng (Review Focus #5).

- [ ] **Step 2: Run test to verify it fails**

Run: `node tests/ocr-preview-review.test.mjs`
Expected: FAIL (`applyInfoHubInlineFieldEdit is not defined`).

- [ ] **Step 3: Implement Layer 4 review UI in `js/14-personal-info-hub.js`**

1. Lưu Object URL ảnh gốc trong `infoHubPreviewImageUrls = []` khi nạp file ảnh vào Tab 5; giải phóng sạch bằng `URL.revokeObjectURL` trong `clearInfoHubPreview()`.
2. Khi khởi tạo `it.selectedFields`: loại trừ các trường có `suspect === true`; nếu `it.isFuzzyMatch === true`, đặt `it.checked = false` và hiển thị huy hiệu `⚠️ Khớp gần đúng (cần kiểm)` dưới tên nhân sự.
3. Trên mỗi thẻ trường trong `renderInfoHubPreview`:
   - Thêm nút nhỏ `✎` tách biệt (dùng `event.stopPropagation()`) gọi `editInfoHubItemField(idx, fIdx)` → cho phép sửa giá trị và gọi `applyInfoHubInlineFieldEdit(idx, fIdx, newVal)`.
   - Thẻ `suspect` có viền cam/vàng kèm biểu tượng `⚠️` và `title` giải thích lý do.
4. Trên thanh tiêu đề `#infoHubPreviewBox`: nếu `infoHubPreviewImageUrls.length > 0`, hiển thị nút `👁️ Xem ảnh gốc` gọi `openInfoHubSourceImageModal()`.
5. Khi `infoHubExtractFromPlainText` phát hiện lệch số người / số mốc ngày ở chế độ cột tách rời, đẩy cảnh báo cụ thể vào `infoHubPreviewErrors` để hiển thị banner vàng trên `#infoHubPreviewBox`.

- [ ] **Step 4: Run test & check script to verify**

Run: `node tests/ocr-preview-review.test.mjs && node scripts/bump-version.mjs --check`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add js/14-personal-info-hub.js tests/ocr-preview-review.test.mjs
git commit -m "feat(tab5): thêm sửa nhanh ô OCR, cảnh báo suspect/khớp mờ và soi ảnh gốc đối chiếu"
```

---

### Task 5: Kiểm thử hồi quy toàn diện, nâng phiên bản phát hành & đẩy lên `origin/main`

**Files:**
- Modify: `version.json`, `sw.js`, `index.html`, `js/12-dashboard-pwa.js` (tự động qua `scripts/bump-version.mjs`)

**Interfaces:**
- Consumes: Toàn bộ 4 bộ test từ Task 1–4 và `scripts/bump-version.mjs`.
- Produces: Bản phát hành `v3.4.0` đồng bộ PWA + hướng dẫn ngắn cho người dùng cập nhật `CHKN_Drive_Bridge.gs` v2.6.

- [ ] **Step 1: Chạy toàn bộ bộ test mới**

Run: `node tests/ocr-bridge-tables.test.mjs && node tests/ocr-hardening-core.test.mjs && node tests/ocr-pipeline-wiring.test.mjs && node tests/ocr-preview-review.test.mjs`
Expected: Cả 4 suite đều PASS (exit code `0`).

- [ ] **Step 2: Chạy `scripts/bump-version.mjs` nâng lên `3.4.0`**

Run: `node scripts/bump-version.mjs 3.4.0 "Hệ thống chống lỗi OCR 4 lớp (Bridge v2.6 giữ cấu trúc bảng, lọc dấu đỏ, cắt dải bảng dày, khớp mờ 37 nhân sự, sửa nhanh ô và soi ảnh gốc)"`
Expected: Thoát mã `0`, đồng bộ 23 JS + 4 CSS + `sw.js` `APP_SHELL` + toàn bộ HTML handlers hợp lệ.

- [ ] **Step 3: Commit & push**

```bash
git add -A
git commit -m "v3.4.0: Hệ thống chống lỗi OCR 4 lớp khép kín (Bridge v2.6 + js/23-ocr-hardening.js)"
git push origin main
```
