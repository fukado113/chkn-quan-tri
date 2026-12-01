# Thiết kế tổng thể: Bảo toàn 100% tính năng → Giao diện Android vừa khít + Lưu trữ 3 tầng → Đóng gói App Windows & Android

**Ngày lập:** 2026-12-01  
**Trạng thái:** Đang chờ người dùng phê duyệt trước khi lập kế hoạch triển khai chi tiết  
**Phạm vi:** Hệ thống Quản trị Đội CHKN (`chkn-quan-tri`)

---

## 1. Mục đích & Bối cảnh sử dụng

- **Người vận hành:** 1 người dùng duy nhất quản trị toàn bộ hệ thống.
- **Thiết bị sử dụng:** Máy tính **Windows** (xử lý chính, nhập/xuất Excel/Word, OCR, in A4) và điện thoại **Android** (tra cứu nhanh, xem lịch trực, duyệt hộp thư QĐ, cập nhật khi di chuyển).
- **2 vấn đề cốt lõi cần giải quyết triệt để:**
  1. **Hiển thị trên điện thoại không vừa khít màn hình:** Nhiều bảng và thành phần có `min-width` cứng (bảng lịch trực, lịch tháng, chấm công 31 ngày, thanh lọc/tìm kiếm) gây tràn ngang và khó thao tác trên màn hình dọc Android.
  2. **Nỗi lo mất dữ liệu:** Trạng thái lõi (`state`: nhân sự, nghỉ phép, lịch trực, chấm công) đang lưu ở `localStorage` giới hạn ~5 MB với khối `catch` bỏ qua lỗi im lặng (`js/01-core-state.js`), chưa gọi `navigator.storage.persist()`, chưa có bản sao lưu tự động ghi thẳng xuống ổ cứng Windows, và phụ thuộc hoàn toàn vào vòng đời bộ nhớ trình duyệt.

---

## 2. Nguyên tắc bất di bất dịch (Hard Constraints & Anti-Goals)

1. **BẢO TOÀN 100% TÍNH NĂNG (Yêu cầu tiên quyết số 1):**
   - **Không chỉnh sửa bất kỳ 1 tính năng hay nghiệp vụ nào hiện có**, dù là nhỏ nhất, trước và trong quá trình thiết kế lại giao diện.
   - Đóng băng hoàn toàn logic trong các tệp nghiệp vụ lõi:
     - `js/02-zip-openxml.js`, `js/03-hr-teams.js`, `js/04-schedule-engine.js`, `js/05-attendance-engine.js`, `js/06-export-excel.js`, `js/07-sched-ui-modals.js`, `js/08-training-db-ui.js`, `js/09-ocr-import-export.js`, `js/10-batch-radar-backup.js`, `js/13-security-crypto.js`, `js/14-personal-info-hub.js`.
   - Mọi thay đổi giao diện chỉ được thực hiện **SAU KHI** bộ kiểm thử khóa bảo toàn tính năng (Giai đoạn 0) được thiết lập và chạy đạt 100%.
2. **Tương thích ngược 100% với dữ liệu hiện tại:**
   - Không thay đổi cấu trúc JSON đang lưu trong `localStorage`, `IndexedDB`, tệp `.chknbackup` hay trên Google Drive. Dữ liệu đang dùng mở lên là chạy ngay.
3. **Không làm thay đổi giao diện PC đang quen thuộc:**
   - Toàn bộ tinh chỉnh vừa khít màn hình di động chỉ áp dụng trong vùng `@media (max-width: 768px)` (và màn hình nhỏ hơn); giao diện PC (`> 768px`) giữ nguyên 100%.
4. **Một nguồn sự thật duy nhất (Single Source of Truth):**
   - Ở Chặng 1 vẫn giữ kiến trúc Zero-Build (chạy thẳng GitHub Pages & PWA Offline, `node scripts/bump-version.mjs --check` luôn thoát mã `0`).
   - Ở Chặng 2, app Windows và app Android chỉ là lớp vỏ đóng gói bọc nguyên bản web app từ Chặng 1 — **không nhân bản mã nguồn nghiệp vụ**.

---

## 3. Các phương án đã cân nhắc & Quyết định

| Phương án | Mô tả tóm tắt | Đánh đổi | Quyết định |
| --- | --- | --- | --- |
| **A — Nâng cấp Web/PWA hiện tại** | Mobile-Fit CSS + IndexedDB + File System Access API trên Windows | Nhanh, 0 chi phí build; nhưng trên Android vẫn là PWA chạy qua trình duyệt | Là **Chặng 1** bắt buộc |
| **B — Lộ trình 2 chặng (A → Đóng gói Windows `.exe` + Android `.apk`)** | Làm triệt để A trước, sau đó bọc thành app Windows (Tauri) + app Android (Capacitor) dùng chung 1 lõi | Thêm bước build đóng gói ở Chặng 2, nhưng giải quyết triệt để cảm giác app riêng & file dữ liệu thật trên ổ đĩa | **ĐÃ CHỌN** |
| **C — Viết lại Native + Cloud DB** | Viết lại 14 module lên Supabase + Flutter/React Native | Chi phí viết lại quá lớn, rủi ro sai lệch nghiệp vụ cao cho 1 người dùng | Loại bỏ |

---

## 4. Kiến trúc chi tiết theo 3 giai đoạn

### Giai đoạn 0 — Khóa bảo toàn 100% tính năng (Feature Freeze & Regression Gate)

> **Mục tiêu:** Chứng minh bằng kiểm thử tự động rằng **không một tính năng, nút bấm, thuật toán hay cấu trúc dữ liệu nào bị thay đổi** trước khi đụng vào 1 dòng CSS giao diện nào.

1. **Tạo bộ kiểm thử hợp đồng tự động (`scripts/test-feature-preservation.mjs`):**
   - **Kiểm tra hợp đồng DOM:** Quét toàn bộ `index.html` xác nhận đầy đủ các tab (`#tab-dash`, `#tab-hr`, `#tab-sched`, `#tab-att`, `#tab-exp`, `#tab-search`, `#tab-ocr`, `#tab-batch`, `#tab-radar`, `#tab-sync`), toàn bộ modal và toàn bộ `id` / `onclick` mà 14 tệp JS đang gọi đều tồn tại nguyên vẹn.
   - **Kiểm tra hợp đồng hàm toàn cục:** Xác nhận toàn bộ hàm nghiệp vụ công khai trong 14 tệp JS tồn tại và đúng chữ ký.
   - **Kiểm tra ảnh chụp đầu ra nghiệp vụ (Golden Snapshot):** Chạy các hàm lõi (`loadSampleCHKN` → `autoDivideTeams` → `generateSchedule` → `computeMonthAttendance`) trong môi trường Node `vm` với tập dữ liệu đầu vào cố định và lưu kết quả chuẩn (số ca, phân bổ tăng cường, tổng giờ công Mẫu 1/2/3). Mọi thay đổi sau này phải cho ra kết quả **khớp tuyệt đối 100%**.
   - **Kiểm tra đóng băng tệp nghiệp vụ (Freeze Guard):** Chế độ kiểm tra git diff cảnh báo ngay nếu bất kỳ tệp nào trong danh sách 11 tệp nghiệp vụ đóng băng bị chỉnh sửa ngoài ý muốn.
2. **Tích hợp chạy cùng bộ kiểm thử hiện có:**
   - `node scripts/bump-version.mjs --check`
   - `node scripts/test-drive-auto-sync.mjs`
   - `node scripts/test-security-recovery.mjs`
   - `node scripts/test-feature-preservation.mjs`

---

### Giai đoạn 1 (Chặng A) — An toàn dữ liệu 3 tầng + Giao diện Android vừa khít 100%

#### Phần 1A — Lớp lưu trữ an toàn 3 tầng (không đổi định dạng dữ liệu)
Tạo tệp mới `js/15-storage-vault.js` (cập nhật vào `index.html`, `sw.js`, `FEATURE_MAP.md`) và chỉ bổ sung điểm gọi rất gọn trong `js/01-core-state.js`:

1. **Tầng 1 — Bền vững trên trình duyệt (IndexedDB Mirror + Persistent Storage):**
   - Chủ động gọi `navigator.storage.persist()` khi khởi động để giảm tối đa nguy cơ trình duyệt tự dọn dữ liệu.
   - Mỗi lần `writeStateToLocalStorage()` chạy:
     - Vẫn ghi vào `localStorage` như cũ để giữ tương thích 100%.
     - Đồng thời ghi bản sao đầy đủ vào `IndexedDB` (`chkn_files_db`, store riêng `state_snapshots`, không bị giới hạn 5 MB).
     - **Bỏ việc nuốt lỗi im lặng:** Nếu `localStorage` báo `QuotaExceededError`, hệ thống vẫn lưu an toàn vào IndexedDB và hiện thông báo rõ cho người dùng biết thay vì im lặng mất dữ liệu.
   - Khi khởi động (`loadState`), nếu `localStorage` trống hoặc bị lỗi JSON, tự động phục hồi từ bản mới nhất trong IndexedDB.
2. **Tầng 2 — Tự động sao lưu ra thư mục thật trên ổ đĩa Windows (File System Access API):**
   - Trên Chrome/Edge Windows, cho phép người dùng bấm 1 lần chọn thư mục thật (ví dụ `D:\CHKN_Backup` hoặc thư mục OneDrive/Google Drive trên máy).
   - Lưu `FileSystemDirectoryHandle` vào IndexedDB để lần mở sau chỉ cần 1 cú bấm xác nhận quyền.
   - Tự động ghi tệp `CHKN_AutoBackup_Latest.json` và xoay vòng tối đa **30 bản theo ngày** (`CHKN_Backup_YYYY-MM-DD.json`) sau mỗi thay đổi dữ liệu (debounce hợp lý, không làm chậm thao tác).
   - Kèm nút "Khôi phục từ thư mục ổ đĩa" để lấy lại bất kỳ ngày nào trong 30 ngày gần nhất.
3. **Tầng 3 — Đồng bộ Google Drive & Đèn trạng thái 3 tầng:**
   - Giữ nguyên 100% logic đồng bộ Drive trong `js/11-drive-sync-inbox.js`.
   - Hiển thị gọn chỉ báo 3 tầng (Bộ nhớ máy · Thư mục Windows · Google Drive) tại Tab 9 để người dùng luôn thấy rõ bản sao mới nhất đang nằm ở đâu và lúc mấy giờ.

#### Phần 1B — Giao diện Android vừa khít 100% màn hình (chỉ tầng trình bày CSS)
Tạo tệp CSS chuyên biệt `css/mobile-fit.css` nạp **cuối cùng** trong `index.html` (và đăng ký vào `APP_SHELL` trong `sw.js`), chỉ tác động trong `@media (max-width: 768px)`:

1. **Khóa chống tràn ngang toàn cục:**
   - Thiết lập `overflow-x: clip` cho `html, body, .app-shell, main`, `min-width: 0` cho các container flex/grid, và `max-width: 100%` cho mọi card, input, select, nút bấm.
   - Loại bỏ toàn bộ các giá trị `min-width` cứng gây tràn ngang trên mobile (`215px`, `170px`, `240px`, `210px`, `600px`...).
2. **Chuyển đổi bố cục từng màn hình trọng yếu sang dạng dọc vừa khít (thuần CSS, không sửa HTML/JS nghiệp vụ):**
   - **Thanh tiêu đề & Thanh điều hướng:** Thu gọn nút trên topbar vừa đúng 1 hàng không rớt chữ; thanh điều hướng đáy Android căn đều, đủ vùng chạm tối thiểu `44×44px`, tôn trọng vùng an toàn (`env(safe-area-inset-bottom)`).
   - **Tab 0 (Tổng quan):** KPI xếp lưới 2 cột đều, biểu đồ/thẻ trực hôm nay xếp dọc 1 cột vừa khít 100%.
   - **Tab 1 (Tổ trực & Nghỉ phép):** Danh sách 4 tổ xếp 1 cột dọc; thanh lọc/nút thao tác tự xuống dòng gọn gàng.
   - **Tab 2 (Lịch trực 4 Tổ):** Biến mỗi hàng ngày (`tr`) của bảng lịch trực thành **thẻ ngày dọc** (`display: block` trên `tr/td` với nhãn ca rõ ràng) vừa khít 100% chiều rộng điện thoại — không cần cuộn ngang để đọc lịch trực hàng ngày; chế độ lịch tháng co gọn vừa màn hình.
   - **Tab 3 (Chấm công 31 ngày):** Bảng 31 ngày là bảng ma trận đặc thù nên giữ cuộn ngang **cô lập bên trong riêng khung bảng** (không kéo vỡ toàn trang), thu gọn cột tên cố định (sticky) vừa phải để nhìn được nhiều ngày cùng lúc, kèm bóng mờ gợi ý cuộn.
   - **Tab 5, 6, 7, 8, 9 (Hồ sơ, OCR, Hàng loạt, Hạn chứng chỉ, Lưu trữ):** Mọi form, thanh tìm kiếm, nút xuất file, thẻ hồ sơ và modal tự co về 1 cột `width: 100%`, không bao giờ cắt chữ hay tràn mép phải.
3. **Kiểm chứng trực quan trên 3 kích thước màn hình Android chuẩn:**
   - Kiểm tra tự động không có phần tử nào tràn ngang (`document.documentElement.scrollWidth <= window.innerWidth`) tại `360×800`, `390×844` và `412×915` trên đủ cả 10 tab.

---

### Giai đoạn 2 (Chặng B) — Đóng gói 2 App riêng biệt (Windows `.exe` + Android `.apk`)

> **Mục tiêu:** Dùng đúng bộ web app đã hoàn thiện ở Chặng 1, không sao chép hay sửa logic nghiệp vụ, chỉ thêm 1 lớp cầu nối mỏng (`window.CHKN_NATIVE`) để khai thác ưu thế hệ điều hành.

1. **Cấu trúc thư mục tách biệt (không ảnh hưởng GitHub Pages ở thư mục gốc):**
   ```
   chkn-quan-tri/
   ├── index.html, css/, js/, sw.js, icons/   ← Nguồn sự thật duy nhất (GitHub Pages + PWA)
   ├── scripts/                               ← Kiểm thử & đồng bộ nguồn sang native
   └── apps/
       ├── desktop-tauri/                     ← Vỏ App Windows (.exe / bộ cài NSIS)
       └── mobile-capacitor/                  ← Vỏ App Android (.apk)
   ```
2. **App Windows riêng biệt (`apps/desktop-tauri/` — Tauri v2):**
   - Dùng WebView2 sẵn có của Windows 10/11 → bộ cài nhẹ (~10–15 MB).
   - Cung cấp `window.CHKN_NATIVE` với 2 năng lực vượt trội trình duyệt:
     - **Lưu tự động thẳng ra ổ đĩa Windows** (mặc định tại `%APPDATA%\CHKN_QuanTri\data\` hoặc thư mục người dùng chọn như `D:\CHKN_Data\`, kèm xoay vòng 30 bản backup) **không cần bấm cấp quyền lại** mỗi khi mở app.
     - **Hộp thoại Lưu file Windows thật** khi xuất Excel/Word (chọn đúng nơi lưu, không tạo hàng loạt file trùng trong `Downloads`).
3. **App Android riêng biệt (`apps/mobile-capacitor/` — Capacitor):**
   - Đóng gói ra tệp `.apk` cài thẳng lên điện thoại Android (không cần qua CH Play).
   - Lưu dữ liệu vào bộ nhớ nội bộ ứng dụng Android (`Filesystem` plugin) → **không bao giờ bị Chrome dọn cache**.
   - Đóng gói kèm các thư viện hay dùng (`xlsx.full.min.js`, `jszip.min.js`, `pdf.min.js`) bên trong `.apk` để chạy ngoại tuyến ổn định hơn.
   - Hỗ trợ nút Back vật lý của Android (đóng modal / quay về Tab 0 thay vì thoát đột ngột) và chia sẻ file native sang Zalo/Drive qua Capacitor `Share` plugin.
4. **Quy trình đồng bộ & đóng gói 1 lệnh:**
   - Một script `scripts/sync-native-assets.mjs` tự động copy `index.html`, `css/`, `js/`, `icons/` từ thư mục gốc vào `apps/desktop-tauri/dist-web/` và `apps/mobile-capacitor/www/` trước khi build, đảm bảo 3 bản (Web/PWA, Windows `.exe`, Android `.apk`) luôn khớp 100% tính năng.

---

## 5. Phạm vi & Trình tự thực hiện đề xuất

Vì công việc gồm 3 giai đoạn độc lập rõ ràng, đề xuất triển khai tuần tự và nghiệm thu từng giai đoạn:
1. **Giai đoạn 0 (Khóa bảo toàn tính năng):** Xây `scripts/test-feature-preservation.mjs` và xác nhận 100% xanh.
2. **Giai đoạn 1 (Chặng A):** Triển khai Lưu trữ 3 tầng (`js/15-storage-vault.js`) + Giao diện Android vừa khít (`css/mobile-fit.css`), chạy kiểm chứng bảo toàn tính năng + kiểm chứng không tràn ngang trên 10 tab.
3. **Giai đoạn 2 (Chặng B):** Khởi tạo `apps/desktop-tauri/` (Windows `.exe`) và `apps/mobile-capacitor/` (Android `.apk`) kèm script đồng bộ nguồn và hướng dẫn build ra file cài đặt trên Windows.

---

## 6. Quyết định mặc định tôi đã chọn (để bạn kiểm tra nhanh)

- **Công cụ đóng gói Windows:** Chọn **Tauri v2** thay vì Electron vì nhẹ hơn ~10 lần (~12 MB so với ~120 MB) và tận dụng sẵn WebView2 trên Windows 10/11.
- **Công cụ đóng gói Android:** Chọn **Capacitor** vì bọc nguyên bản web app hiện tại mượt nhất và có sẵn plugin Filesystem/Share chính chủ.
- **Đồng bộ PC ↔ Android:** Giữ nguyên cầu nối **Google Drive** bạn đang cấu hình sẵn (không buộc bạn phải tạo thêm tài khoản Supabase/máy chủ mới), chỉ bổ sung thêm tầng lưu bền vững trên máy & ổ cứng Windows để an toàn tuyệt đối.
