# AGENTS.md — Quy tắc làm việc nhanh & tiết kiệm token cho kho `chkn-quan-tri`

1. **Luôn đọc `FEATURE_MAP.md` (và `README.md` nếu cần tổng quan) trước tiên** khi nhận yêu cầu sửa hoặc thêm tính năng.
   - Không quét tìm (`rg`) toàn bộ thư mục hoặc đọc hết `index.html` nếu `FEATURE_MAP.md` đã chỉ rõ tệp đích.
   - Chỉ mở đúng 1–2 tệp `js/*.js` / `css/*.css` thuộc tính năng đang sửa.
2. **Giữ kiến trúc Zero-Build (chạy thẳng GitHub Pages & PWA Offline):**
   - Không thêm bundler (Vite/Webpack) trừ khi người dùng yêu cầu rõ.
   - Hiện có **4 tệp CSS** (`core.css`, `schedule-att.css`, `hr-training-mobile.css`, `mobile-fit.css`) và **27 tệp JS** (`js/01-...` đến `js/23-...`, gồm các mô-đun tách `js/09b-smart-import.js`, `js/09c-hr-export.js`, `js/09d-cv-canvas.js`, `js/18b-auto-commit-undo.js`, trong đó `js/12-dashboard-pwa.js` nạp **cuối cùng**) dùng chung ngữ cảnh toàn cục của trình duyệt.
   - Cloudflare Pages / QR đăng nhập (`js/24-qr-work-mode.js`, `functions/api/qr-login.js`, `wrangler.jsonc`, `CLOUDFLARE_DEPLOY.md`) đã được **gỡ bỏ tạm thời từ `v3.5.8`**. Không tự thêm lại nếu người dùng chưa yêu cầu.
   - Khi thêm/xóa tệp CSS/JS mới, bắt buộc cập nhật đồng bộ `index.html`, `APP_SHELL` trong `sw.js`, và bảng trong `FEATURE_MAP.md`.
   - **Thư viện ngoài (`XLSX`, `JSZip`, `pdfjsLib`, `Tesseract`):** nạp từ CDN qua `ensureLib()` trong `js/08-training-db-ui.js` (SheetJS `0.20.3`, Tesseract `5.1.1`, bật `crossOrigin="anonymous"`, không nạp cứng bản cũ trong `index.html`).
3. **Lưu ý về dữ liệu & kiểm thử hồi quy:**
   - **Khóa DOM Tab 1 vs Tab 5:** Tab 1 dùng `#hrTableWrap`, Tab 5 dùng `#hrTrainingTableWrap` — tuyệt đối không đặt trùng ID.
   - **Kho Phương tiện & Thiết bị (Tab 10):** lưu tại `chkn.equipment.sandbox.v1` dạng `{ version: 1, updatedAt, items: [...] }` (`loadEquipItems()` tương thích ngược cả mảng cũ `[...]`).
   - **Sổ đăng ký Miền dữ liệu & Kho IDB Hoàn tác:** `js/01-core-state.js` cung cấp `registerSyncDomain()` (Tab 10 & Tab 11 đăng ký thẳng vào luồng đồng bộ lõi thay vì monkey-patch chồng lớp) và kho IndexedDB `chkn_undo_rollback_db` (`putUndoBlob`/`getUndoBlob`) cho rollback & undo delta nặng.
   - **Đồng bộ Drive 1 người dùng:** `js/11-drive-sync-inbox.js` chạy chế độ `force: true` có lá chắn Anti-Wipe; `js/21-sync-backup-guard.js` đồng bộ cả 6 nhóm dữ liệu (gồm Tab 10 & Tab 11) qua `CHKN_Drive_Bridge.gs v2.7`.
   - **Baseline hồi quy:** `scripts/test-feature-preservation.mjs` đã được làm mới baseline ở `v3.7.0` (`scripts/feature-baseline.json`) và chạy xanh cùng toàn bộ bộ kiểm thử.
4. **Kiểm chứng & Nâng phiên bản tự động trước khi push:**
   - Kiểm tra không tăng version: `node scripts/bump-version.mjs --check`
   - Chạy bộ test liên quan (`scripts/test-*.mjs`, `tests/*.test.mjs`; chạy `scripts/test-mobile-fit.mjs` khi sửa HTML/CSS).
   - Tăng phiên bản + kiểm tra toàn diện trước khi commit/push:
     `node scripts/bump-version.mjs <x.y.z> "<Ghi chú ngắn tiếng Việt>"`
   - Luôn đảm bảo script thoát mã `0` trước khi `git push origin main`.
   - Kho đang **`PUBLIC`** để **GitHub Pages** tự build & deploy tại `https://fukado113.github.io/chkn-quan-tri/` (~1 phút sau push); đồng thời GitHub Actions `Verify & Package Offline Release` tự đóng gói file `.html` offline lên Releases.
