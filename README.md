# Quản trị Đội CHKN — PWA Offline & Google Drive Sync (`v3.7.3`)

Ứng dụng web **Zero-Build** (HTML / CSS / JS thuần, không cần Vite/Webpack) quản trị toàn diện **Đội Cứu Hỏa Khẩn Nguy (CHKN)** trên cả **PC** và **điện thoại Android**.

- **Web trực tuyến (tự cập nhật PWA):** https://fukado113.github.io/chkn-quan-tri/
- **Bản Offline 1 tệp (`.html`):** Xem mục **Releases** trên GitHub (`dist/CHKN_QuanTri_v<version>_Offline.html`)
- **Backend đồng bộ & OCR:** Google Apps Script `CHKN_Drive_Bridge.gs` (**v2.7**) chạy trực tiếp trên Google Drive cá nhân (0đ hosting)

> **Lưu ý cho các phiên AI / người mới:** Đọc [`AGENTS.md`](./AGENTS.md) và [`FEATURE_MAP.md`](./FEATURE_MAP.md) trước khi chỉnh sửa mã nguồn.

---

## Kiến trúc & Bố cục thư mục

```text
chkn-quan-tri/
├── index.html                  # Giao diện chính (12 tab gom thành 6 nhóm + Cài đặt)
├── sw.js                       # Service Worker offline-first (APP_SHELL: 4 CSS + 27 JS, fail-fast)
├── version.json                # Phiên bản & build hiện tại (v3.7.3)
├── manifest.webmanifest        # Cấu hình cài đặt PWA lên màn hình chính Android/PC
├── CHKN_Drive_Bridge.gs        # Google Apps Script v2.7 (Sync, E2EE, Folder Boundary, OCR 1 lượt, Email backup)
├── css/
│   ├── core.css                # Biến giao diện, layout, sidebar PC
│   ├── schedule-att.css        # Lịch trực & bảng chấm công Mẫu 1/2/3
│   ├── hr-training-mobile.css  # Hồ sơ, đào tạo, OCR, bảo mật, print A4
│   └── mobile-fit.css          # Tối ưu responsive mobile <= 768px (header 54px, card PT/TB, chống tràn ngang)
├── js/
│   ├── 01-core-state.js ... 09-ocr-import-export.js
│   ├── 09b-smart-import.js, 09c-hr-export.js, 09d-cv-canvas.js
│   ├── 10-batch-radar-backup.js, 11-drive-sync-inbox.js
│   ├── 13-security-crypto.js ... 18-universal-intake.js, 18b-auto-commit-undo.js
│   ├── 19-safe-sandbox.js ... 23-ocr-hardening.js
│   └── 12-dashboard-pwa.js     # Nạp CUỐI CÙNG trong index.html
├── scripts/
│   ├── bump-version.mjs        # Kiểm tra cú pháp, APP_SHELL, handler HTML & đồng bộ phiên bản
│   ├── build-offline-bundle.mjs# Đóng gói 1 tệp HTML ngoại tuyến duy nhất
│   ├── sync-native-assets.mjs  # Đồng bộ assets sang apps/desktop-tauri & apps/mobile-capacitor
│   └── test-*.mjs              # Bộ kiểm thử đơn vị, hồi quy & E2E mobile headless Chrome
├── tests/
│   ├── ocr-*.test.mjs          # Bộ kiểm thử OCR 4 lớp & tách bảng Bridge v2.7
│   ├── auto-intake-commit-undo.test.mjs
│   └── hardening-waves-1-3.test.mjs
└── apps/                       # Vỏ đóng gói native tùy chọn (Tauri Windows / Capacitor Android)
```

*(Các tệp Cloudflare Pages / QR đăng nhập cũ đã được gỡ bỏ tạm thời từ `v3.5.8`.)*

---

## 6 nhóm phân hệ nghiệp vụ (+ Cài đặt)

| Nhóm | Tab / ID | Chức năng chính |
| --- | --- | --- |
| **Điều hành** | `dash` (Tab 0) | KPI nhanh, ca trực hôm nay, quickbar Chụp/Nạp trên mobile, 5 pill cảnh báo (*Chứng chỉ, PT/TB, Hộp thư QĐ, Sổ Năm, Nhật ký Tự động*), Donut, So sánh 4 Tổ, Bản đồ nhiệt 37×12 |
| **Lịch & Chấm công** | `hr` (1), `sched` (2), `att` (3), `exp` (4) | Phân tổ & hoán đổi tổ, chia lịch 4 tổ quay vòng & tăng cường thông minh, chấm công Mẫu 1·2·3, nhập lịch file ngoài, xuất Excel biểu mẫu đơn vị |
| **Nghỉ phép & Tăng cường** | `annual` (11) | Sổ phép năm & tăng cường xuyên suốt mọi năm, nạp/chụp trực tiếp giấy phép (Google Drive OCR + lọc dấu đỏ), cảnh báo thiếu quân số ngay trong preview, lọc T1–T12, đồng bộ Drive đa thiết bị |
| **Hồ sơ & Đào tạo** | `search` (5), `ocr` (6), `batch` (7), `radar` (8) | Hồ sơ A–Z + Info Hub đa định dạng + ảnh thẻ 3×4 + xuất CV (Excel/Word/PNG/PDF), quét QĐ nhiều môn/soi trang gốc 1-1, nhập KQ tay, lọc hạn chứng chỉ |
| **Phương tiện & TB** | `equip` (10) | Quản lý xe chữa cháy (`Biển số, Mã TS, Hãng/Model, Dung tích, Năm SX, Hạn ĐK, Hạn BH`), bể/trụ nước, bình/SCBA, bảo hộ; quét Excel/Word/PDF scan/Ảnh qua Drive OCR v2.7 + giữ bảng `preOcrTables`, xem trước sửa trực tiếp, chống trùng Biển số/số xe, cảnh báo hạn lên Tab 0 |
| **Cài đặt** | `sync` (9) | Két lưu trữ 3 tầng, đồng bộ Google Drive 1 người dùng qua Data Domain Registry (Anti-Wipe, rollback IndexedDB 1 chạm, đèn sống Top Bar), sao lưu Email dự phòng, mã hóa AES-256-GCM + Recovery Key 24 ký tự |

---

## Khóa lưu trữ chính (Client)

- `localStorage`: `chkn.unified.v1` (nhân sự/lịch/chấm công), `chkn.equipment.sandbox.v1` (`{ version: 1, updatedAt, items }` — tương thích ngược mảng cũ), `chkn.annual_ledger.v1`, `chkn_training_history_v1`, `chkn_drive_bridge_cfg_v1`, `chkn_security_vault_v1`, `chkn.sync_guard.v1`, `chkn.roster_lock.v1`, `chkn.export_hide_expired.v1`, `chkn.intake_fingerprints.v1`, `chkn.intake_autocommit.v1`, `chkn.auto_intake_log.v1`.
- `IndexedDB`: `chkn_files_db` (mẫu Excel đơn vị), `CHKN_Personnel_DB` (hồ sơ đào tạo & ảnh thẻ 3×4), `chkn_safety_vault_db` (két sao lưu), `chkn_safe_sandbox_db` (snapshot Chế độ Chạy thử An toàn), `chkn_undo_rollback_db` (rollback cục bộ & delta hoàn tác nặng).

---

## Kiểm tra, Test & Phát hành

```bash
# 1. Kiểm tra toàn vẹn cú pháp, sw.js APP_SHELL, handler HTML & phiên bản
node scripts/bump-version.mjs --check

# 2. Chạy toàn bộ 18/18 bộ kiểm thử
for f in scripts/test-*.mjs tests/*.test.mjs; do
  node "$f" || break
done

# 3. Nâng phiên bản & kiểm tra trước khi commit/push
node scripts/bump-version.mjs <x.y.z> "Mô tả ngắn tiếng Việt"

# 4. Đóng gói bản Offline 1 tệp (.html)
node scripts/build-offline-bundle.mjs
```

Khi push lên `main`:
- **GitHub Pages** tự động build & deploy web trực tuyến (~1 phút; yêu cầu kho giữ chế độ **`PUBLIC`**).
- **GitHub Actions (`Verify & Package Offline Release`)** tự chạy `bump-version.mjs --check`, toàn bộ bộ kiểm thử tự động, đóng gói và đăng Release kèm file Offline `.html`.

---

## Lịch sử phiên bản gần đây

- **`v3.7.3` (2026-12-30):** Rà soát toàn diện theo `open-code-review` + code review độc lập 2 vòng — Vá toàn bộ lỗi bảo mật/E2EE (Hộp thư QĐ, sao lưu xung đột, `withScriptLock` GAS, khóa biên `inbox/inboxDone`, `validateKdfIter`, WebAuthn `clientDataJSON`, `wipeLocalDeviceSafely` 5 IDB + Cache API + SW + RAM, XSS), đồng bộ Drive (`strictConflict`, tự backup trước ghi đè, mutex, Anti-Wipe Tab 10/11, `chkn-cdn-v1`), nghiệp vụ & OCR (`openShiftCustomModal` mobile, `getTodayDutyInfoForPerson`, Nhật ký hoạt động Tab 0, `parseHolidayDays`, Excel `Mau 2` trừ `LE`, `ensureLib('XLSX')`, `recognizeCanvasSimple`, `repairOcrPlateNo`, `parseLeaveSlipText`, hoàn tác phẫu thuật an toàn, `#editModal` Esc/Back, App Shortcuts hash routing), và dọn dead code.
- **`v3.7.2` (2026-12-29):** Nâng cấp UX PC (Sidebar 1–11, Hướng dẫn 3 bước, Nhật ký hoạt động) & vá Esc/phím tắt/ghi đúp.
- **`v3.6.1` (2026-12-21):** Tự động hóa Đợt 1 — Phân loại bằng nội dung OCR thật cho ảnh/PDF tên ngẫu nhiên (`IMG_xxx.jpg`, ảnh Zalo), tiền xử lý ảnh chống bóng đổ 8×8 + tự chỉnh nghiêng ±6° + tăng nét + sửa lỗi OCR Biển số xe, chống trùng nội dung, tự động ghi thẳng khi tin cậy `≥ 90%` & khớp `100%` (tự điền trường trống, ưu tiên ngày mới hơn, dừng báo xung đột), kèm Nhật ký Tự động & Hoàn tác phẫu thuật 1 chạm theo từng file.
- **`v3.6.0` (2026-12-21):** Nâng cấp chính thức Tab 10 (OCR ảnh/PDF scan + bảo toàn bảng + 7 trường xe + chống trùng Biển số/số xe + cảnh báo Tab 0 + thẻ mobile), Tab 11 (OCR lọc dấu đỏ + cảnh báo thiếu quân số trong preview + gọn sub-tab), sửa lỗi đồng bộ Drive Tab 10/11 trong `js/21`, gom 6 nhóm menu + Cài đặt, xóa 4 lỗi `404` nạp thư viện cục bộ.
- **`v3.5.9` (2026-12-21):** Tinh gọn mobile Tab 1 (`2×2+1`), Tab 3 (bỏ lọc Tổ trùng, sửa cột `1 CN` đều `34px`), Tab 5 (sửa trùng ID `#hrTableWrap` → `#hrTrainingTableWrap`), Tab 9 (sub-tab gọn không cắt `...`).
- **`v3.5.8` (2026-12-21):** Gỡ tạm thời Cloudflare Pages & QR đăng nhập, cập nhật test đồng bộ Drive 1 người dùng để CI xanh, khôi phục GitHub Pages.
- **`v3.5.7` (2026-12-21):** Header mobile 1 hàng `54px`, sửa menu `⋮` lệch mép trái, phân nhóm Sheet "Thêm", quickbar Chụp/Nạp Tab 0, sửa vỡ chữ dọc `.lv-chip` Tab 2, sửa lỗi đếm CC quá hạn ở Tab 0, tự thu gọn bản đồ nhiệt 37×12 trên mobile.
