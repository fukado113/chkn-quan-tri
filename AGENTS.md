# AGENTS.md — Quy tắc làm việc nhanh & tiết kiệm token cho kho `chkn-quan-tri`

1. **Luôn đọc `FEATURE_MAP.md` trước tiên** khi nhận yêu cầu sửa hoặc thêm tính năng.
   - Không quét tìm (`rg`) toàn bộ thư mục hoặc đọc hết `index.html` nếu `FEATURE_MAP.md` đã chỉ rõ tệp đích.
   - Chỉ mở đúng 1–2 tệp `js/*.js` / `css/*.css` thuộc tính năng đang sửa.
2. **Giữ kiến trúc Zero-Build (chạy thẳng GitHub Pages & PWA Offline):**
   - Không thêm bundler (Vite/Webpack) trừ khi người dùng yêu cầu rõ.
   - Các tệp `js/01-...` đến `js/12-...` nạp tuần tự ở cuối `index.html` và chia sẻ ngữ cảnh toàn cục của trình duyệt.
   - Khi thêm tệp CSS/JS mới, bắt buộc thêm vào `APP_SHELL` trong `sw.js` và cập nhật `FEATURE_MAP.md`.
3. **Kiểm chứng & Nâng phiên bản tự động trước khi push:**
   - Chạy kiểm tra không tăng version: `node scripts/bump-version.mjs --check`
   - Tăng phiên bản + kiểm tra toàn diện trước khi commit/push:
     `node scripts/bump-version.mjs <x.y.z> "<Ghi chú ngắn tiếng Việt>"`
   - Luôn đảm bảo script thoát mã `0` trước khi `git push origin main`.
