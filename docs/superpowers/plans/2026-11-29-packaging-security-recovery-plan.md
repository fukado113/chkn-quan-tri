# Kế hoạch Đóng gói Ứng dụng, Bảo mật Chặt chẽ & Khôi phục Dữ liệu Tuyệt đối Đa Thiết Bị

**Dự án:** Hệ thống Quản trị Đội Cứu Hỏa Khẩn Nguy (`chkn-quan-tri`)  
**Phiên bản nền:** `v2.1.3` (Zero-Build PWA + Google Drive Bridge v1.3)  
**Ngày lập kế hoạch:** 2026-11-29  
**Quyết định đã chốt:**
- **Đóng gói:** PWA chuẩn (PC + Android/iPhone tự cập nhật) + Bộ cài Offline 1 tệp (`.html`) tự động build & phát hành trên GitHub Releases.
- **Bảo mật:** Toàn diện 4 lớp — Khóa App (PIN/Mật khẩu + tự khóa nhàn rỗi) + Mã hóa đầu-cuối AES-256-GCM trên Drive + Quản lý/Thu hồi thiết bị từ xa (`deviceToken` + chống brute-force + Audit Log) + Mã Khôi Phục Khẩn Cấp 24 ký tự (Recovery Key).

---

## 1. Đánh giá hiện trạng & Các điểm cần bịt kín trước khi đóng gói

| Hạng mục | Hiện trạng (`v2.1.3`) | Rủi ro / Khoảng trống cần xử lý |
| --- | --- | --- |
| **Truy cập ứng dụng** | Mở App là vào thẳng toàn bộ dữ liệu CCCD, SĐT, hồ sơ ĐT, chấm công | Nếu dùng máy tính cơ quan dùng chung hoặc mất điện thoại đang mở màn hình → lộ toàn bộ dữ liệu nhân sự |
| **Mã hóa dữ liệu (At-Rest)** | `CHKN_Core_Latest.json`, `CHKN_Media_Pack.json`, `Backup_*.json` trên Drive & `localStorage` đang ở dạng JSON thuần | Nếu thư mục Drive bị chia sẻ nhầm hoặc truy cập trái phép → đọc trực tiếp toàn bộ dữ liệu cá nhân |
| **Xác thực Google Bridge** | So sánh trực tiếp `SECRET_PIN` cố định, không giới hạn thử sai, không quản lý danh sách thiết bị | Dễ bị dò PIN nếu lộ link Web App; mất 1 điện thoại không thể khóa riêng thiết bị đó từ xa |
| **Phạm vi khôi phục đa thiết bị** | Đã đồng bộ Core (lịch, công, hồ sơ) + Media (ảnh 3×4), **chưa đồng bộ File Mẫu Excel đơn vị (`.xlsx`)** | Sang máy mới / cài lại điện thoại phải tìm up lại File Mẫu đơn vị & dán lại URL/PIN thủ công |
| **Đóng gói phát hành** | Chạy PWA trên GitHub Pages + nút tải HTML cơ bản | Chưa có gói cài đặt Android `.apk` / Windows `.exe` hoặc bộ cài Offline đóng gói chuẩn có kiểm thử tự động |

---

## 2. Kiến trúc mục tiêu (3 Trụ cột)

### Trụ cột A — Bảo mật 4 lớp (Zero-Knowledge & Khóa thiết bị)

1. **Lớp 1 — Khóa ứng dụng & Phiên làm việc (App Lock + Idle Lock):**
   - Màn hình khóa PIN/Mật khẩu quản trị ngay khi mở App (hỗ trợ **Passkey / Vân tay / FaceID** qua WebAuthn trên điện thoại & Windows Hello trên PC nếu trình duyệt hỗ trợ, dự phòng bằng mật khẩu).
   - Tự động khóa màn hình sau khoảng thời gian không thao tác (mặc định **10 phút**, tùy chỉnh 5/15/30 phút) + nút **🔒 Khóa nhanh** trên thanh trên cùng.
   - Chống dò mật khẩu cục bộ: sai 5 lần khóa tạm 60 giây; sai 10 lần đề xuất xóa dữ liệu cục bộ trên máy bị mất (dữ liệu trên Drive vẫn an toàn).
2. **Lớp 2 — Mã hóa Đầu-Cuối AES-256-GCM (Web Crypto API có sẵn trên trình duyệt, 0 thư viện ngoài):**
   - Dùng **Mật khẩu Bảo mật (Master Passphrase)** kết hợp **PBKDF2-SHA256 (250.000 vòng)** + `salt` ngẫu nhiên để sinh khóa **AES-256-GCM**.
   - Toàn bộ dữ liệu đẩy lên Google Drive (`CHKN_Core_Latest.enc.json`, `CHKN_Media_Pack.enc.json`, `CHKN_Template_Pack.enc.json`, `Backup_*.enc.json`) đều được **mã hóa ngay trên máy trước khi gửi**. Ngay cả khi ai đó mở thẳng file trên Google Drive cũng chỉ thấy chuỗi mã hóa, không đọc được bất kỳ thông tin CCCD/SĐT/lịch trực nào.
   - Tương thích ngược: App vẫn đọc được file JSON cũ không mã hóa trong giai đoạn chuyển đổi rồi tự nâng cấp sang bản mã hóa.
3. **Lớp 3 — Siết chặt Cầu nối `CHKN_Drive_Bridge.gs` (v2.0):**
   - **Quản lý Thiết bị & Thu hồi từ xa (`Device Token`):** Khi đăng nhập thiết bị mới bằng `SECRET_PIN`, Bridge cấp 1 `deviceToken` riêng lưu trong `PropertiesService` kèm tên thiết bị + thời điểm truy cập gần nhất. Trong Tab 9, quản trị viên thấy danh sách **Tất cả thiết bị đang đăng nhập** (VD: *PC Cơ quan*, *Android cá nhân*) và có nút **Thu hồi quyền truy cập** ngay lập tức nếu mất máy.
   - **Chống dò PIN (Rate Limiting):** Khóa tạm IP/phiên 15 phút trong `CacheService` sau 5 lần nhập sai PIN/Token liên tiếp.
   - **Nhật ký bảo mật (Audit Log):** Ghi lại mọi lần đăng nhập, đẩy dữ liệu, khôi phục, thu hồi thiết bị vào `CHKN_Audit_Log.json` (giữ 200 sự kiện gần nhất).
   - Không lưu `SECRET_PIN` dạng rõ trong `localStorage` sau khi đã đổi sang `deviceToken`.
4. **Lớp 4 — Siết chặt trình duyệt & Mã nguồn:**
   - Thêm `<meta http-equiv="Content-Security-Policy">` chuẩn trong `index.html` chặn script lạ / XSS.
   - Chế độ **Đăng xuất & Xóa sạch dấu vết** cho máy tính công cộng (xóa `localStorage` + `IndexedDB` + `Cache` trong 1 nút bấm sau khi xác nhận đã đồng bộ xong lên Drive).

---

### Trụ cột B — Đảm bảo 100% Khôi phục Dữ liệu từ Mọi Thiết Bị

1. **Đồng bộ trọn bộ 4 Tầng (Không bỏ sót bất kỳ dữ liệu nào):**
   - **Tầng 1 — Core (~100 KB):** Nhân sự 4 tổ, lịch trực, chấm công, ô sửa tay, nghỉ phép, hồ sơ đào tạo, lịch sử cập nhật ĐT.
   - **Tầng 2 — Media:** Ảnh thẻ 3×4 của toàn đội (chỉ đẩy khi đổi `mediaHash`).
   - **Tầng 3 — Biểu mẫu đơn vị (`CHKN_Template_Pack` — MỚI):** Tự động đồng bộ file `.xlsx` Mẫu chấm công đơn vị đang lưu trong IndexedDB lên Google Drive (kèm `templateHash`). Máy mới đăng nhập về là có sẵn luôn biểu mẫu đơn vị để xuất Excel ngay!
   - **Tầng 4 — Chuỗi sao lưu đa tầng bất biến (`02_SaoLuu_DinhKy/`):**
     - Tự giữ **bản liền trước (`CHKN_Core_Prev.json`)** trước mỗi lần ghi đè `CHKN_Core_Latest.json` (chống hỏng file giữa chừng).
     - Sao lưu tự động theo ngày (giữ 30 ngày gần nhất) + sao lưu mốc tháng (giữ 12 tháng gần nhất, không tự xóa).
     - Kèm mã kiểm tra toàn vẹn **SHA-256** cho từng gói; nếu bản `Latest` lỗi giải mã hoặc sai checksum, App tự động đề xuất lùi về `Prev` hoặc bản sao lưu gần nhất.
2. **Đăng nhập & Khôi phục 1 chạm trên thiết bị mới (Zero-Friction Recovery):**
   - **Mã QR / Chuỗi ghép nối mã hóa:** Trên máy đang dùng, bấm *"Thêm thiết bị mới"* → sinh **Mã QR** (hoặc chuỗi ghép nối ngắn) chứa URL Bridge + mã mời 1 lần (hết hạn sau 5 phút).
   - Thiết bị mới quét QR (hoặc nhập URL + PIN + Mật khẩu bảo mật) → tự động kéo đủ **Core + Ảnh 3×4 + Biểu mẫu đơn vị `.xlsx`** về trong 1 lượt (~3–5 giây).
3. **Bộ Khôi phục Khẩn cấp Ngoại tuyến (Disaster Recovery Kit):**
   - Nút **📦 Xuất Gói Khôi phục Toàn phần (`.chknbackup` mã hóa AES-256)** chứa trọn bộ 4 tầng (Core + Ảnh 3×4 + Biểu mẫu đơn vị `.xlsx` + Cấu hình) lưu ra USB / gửi về Email cá nhân định kỳ. Kể cả khi mất tài khoản Google Drive vẫn khôi phục 100% dữ liệu trên bất kỳ máy nào.

---

### Trụ cột C — Đóng gói Ứng dụng Đa Nền Tảng (Packaging)

Tận dụng triệt để kiến trúc Zero-Build hiện tại để đóng gói thành **3 định dạng phát hành tự động qua GitHub Actions**:

| Gói phát hành | Đối tượng sử dụng | Cách đóng gói | Tự cập nhật? |
| --- | --- | --- | --- |
| **1. PWA Chuẩn (Mặc định)** | PC (Chrome/Edge) + Android + iPhone/iPad | Cài trực tiếp từ `https://fukado113.github.io/chkn-quan-tri/` (nâng cấp `manifest.webmanifest` với `id`, `shortcuts`, `display_override`) | ✅ Tự cập nhật 1 chạm (`vX.Y.Z`) |
| **2. File cài Android `.apk`** | Điện thoại Android muốn cài như App độc lập có biểu tượng riêng | **Option 2A (Khuyên dùng):** TWA (Trusted Web Activity via Bubblewrap) ký số bằng keystore riêng — siêu nhẹ (~2 MB), tự cập nhật theo GitHub Pages.<br>**Option 2B:** Capacitor APK nhúng sẵn tài nguyên offline 100% trong file `.apk` (~8 MB). | ✅ 2A tự cập nhật ngay; 2B cập nhật qua file APK mới |
| **3. Bản PC Độc lập (Offline Bundle / Windows App)** | Máy tính đơn vị hạn chế mạng hoặc muốn 1 file chạy ngay | **Option 3A (Nhanh, gọn):** Script `scripts/build-offline-bundle.mjs` đóng gói 1 file duy nhất `CHKN_QuanTri_vX.Y.Z_Offline.html` (nhúng sẵn CSS/JS/icons) + file `.bat`/shortcut mở chế độ App.<br>**Option 3B (Chuyên nghiệp):** Đóng gói Windows `.exe` / Installer bằng **Tauri** hoặc **Electron** qua GitHub Actions Release. | ✅ 3A phát hành trên GitHub Releases; 3B hỗ trợ auto-updater |

---

## 3. Lộ trình triển khai theo 4 Giai đoạn (Phased Delivery)

### Giai đoạn 1 — Khôi phục 100% Đa Thiết Bị (Ưu tiên cao nhất, 1–2 phiên)
- [ ] **T1.1:** Đồng bộ **Tầng 3 — File Mẫu Excel đơn vị (`.xlsx`)** lên/xuống Google Drive (`pushTemplate` / `pullTemplate` + `templateHash` trong `getMeta`).
- [ ] **T1.2:** Cơ chế ghi an toàn 2 bản (`CHKN_Core_Prev.json` + `CHKN_Core_Latest.json`) + kiểm tra toàn vẹn `SHA-256` + tự động giữ 30 bản ngày & 12 bản tháng trong `CHKN_Drive_Bridge.gs`.
- [ ] **T1.3:** Xuất/Nhập **Gói Khôi phục Toàn phần (`.chknbackup`)** chứa Core + Ảnh 3×4 + Biểu mẫu đơn vị + Cấu hình, kiểm thử khôi phục từ máy trắng hoàn toàn.

### Giai đoạn 2 — Bảo mật Chặt chẽ 4 Lớp (2 phiên)
- [ ] **T2.1:** Mô-đun `js/13-security-crypto.js` (cập nhật `index.html`, `sw.js`, `FEATURE_MAP.md`):
  - Mã hóa/Giải mã **AES-256-GCM + PBKDF2-SHA256** (Web Crypto API) cho toàn bộ gói sync & backup.
  - Màn hình khóa App (PIN/Mật khẩu + hỗ trợ sinh trắc học WebAuthn tùy chọn) + tự khóa khi nhàn rỗi + nút **🔒 Khóa nhanh** & **Đăng xuất xóa sạch máy công cộng**.
- [ ] **T2.2:** Nâng cấp `CHKN_Drive_Bridge.gs` v2.0:
  - Cấp `deviceToken` riêng từng thiết bị, chống brute-force (`CacheService` rate-limit), danh sách thiết bị đang đăng nhập + nút **Thu hồi quyền truy cập từ xa**, và nhật ký `CHKN_Audit_Log.json`.
- [ ] **T2.3:** Tính năng **Ghép nối thiết bị mới bằng Mã QR / Mã mời 5 phút** để đăng nhập PC/điện thoại mới an toàn và tự khôi phục ngay trong 1 chạm.
- [ ] **T2.4:** Bổ sung `Content-Security-Policy` chuẩn trong `index.html` và bộ kiểm thử tự động `scripts/test-security-recovery.mjs`.

### Giai đoạn 3 — Đóng gói Ứng dụng & Tự động phát hành (1–2 phiên)
- [ ] **T3.1:** Nâng cấp `manifest.webmanifest` + tạo script `scripts/build-offline-bundle.mjs` xuất bản HTML Offline độc lập (1 file duy nhất) đính kèm mỗi lần release.
- [ ] **T3.2:** Thiết lập quy trình đóng gói Android `.apk` (TWA hoặc Capacitor) và/hoặc Windows `.exe` (theo lựa chọn của người dùng) + workflow `.github/workflows/release.yml` tự động build & gắn file cài đặt vào **GitHub Releases** mỗi khi đẩy tag phiên bản `vX.Y.Z`.

### Giai đoạn 4 — Diễn tập Khôi phục & Kiểm định Toàn diện (1 phiên)
- [ ] **T4.1:** Diễn tập thực tế 4 kịch bản thảm họa:
  1. Mất điện thoại → thu hồi quyền từ PC → điện thoại mất bị chặn đồng bộ ngay.
  2. Máy tính cài lại Windows trắng → đăng nhập lại → tự khôi phục 100% Core + Ảnh 3×4 + Biểu mẫu đơn vị `.xlsx`.
  3. Mất mạng / hỏng bản `Latest` trên Drive → tự lùi về `Prev` / bản sao lưu ngày.
  4. Khôi phục ngoại tuyến từ file `.chknbackup` mã hóa khi không có Internet.

---

## 4. Rủi ro & Biện pháp phòng ngừa
- **Quên Mật khẩu Mã hóa (Master Passphrase):** Vì mã hóa AES-256 đầu-cuối không có cửa sau, nếu quên mật khẩu sẽ không giải mã được bản trên Drive.  
  → *Giải pháp:* Khi bật mã hóa lần đầu, App bắt buộc sinh **Mã Khôi Phục Khẩn Cấp (Recovery Key 24 ký tự)** và nhắc người dùng in/lưu vào chỗ an toàn; hỗ trợ dùng Recovery Key để đặt lại mật khẩu mà không mất dữ liệu.
- **Tương thích ngược khi nâng cấp `CHKN_Drive_Bridge.gs` v2.0:**  
  → *Giải pháp:* Giữ tương thích với v1.3 trong giai đoạn chuyển tiếp; hiển thị hướng dẫn 3 bước cập nhật Apps Script rõ ràng ngay trong Tab 9.
