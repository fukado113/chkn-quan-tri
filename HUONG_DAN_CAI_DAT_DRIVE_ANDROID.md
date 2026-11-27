# Hướng dẫn Cài đặt App CHKN lên Android & Kết nối Google Drive (4 Bước — 3 Phút)

> **An toàn dữ liệu tuyệt đối:** Trang web PWA trên GitHub Pages chỉ chứa **mã giao diện rỗng**, KHÔNG chứa bất kỳ dữ liệu nhân sự, CCCD, ảnh thẻ hay mã PIN nào. Toàn bộ dữ liệu 100% nằm riêng trong **Google Drive cá nhân của bạn** và bộ nhớ điện thoại/máy tính của bạn.

---

## Bước 1 — Cài Cầu nối Google Drive (`CHKN_Drive_Bridge.gs`)
1. Mở https://script.google.com bằng tài khoản Google Drive của bạn → bấm **"Dự án mới" (New project)**, đặt tên `CHKN_Drive_Bridge`.
2. Xóa đoạn mã mặc định, mở file **`CHKN_Drive_Bridge.gs`** → Copy toàn bộ và dán vào.
3. Đổi dòng `const SECRET_PIN = 'CHKN2026';` thành **Mã PIN bí mật riêng** của bạn → bấm Lưu (`Ctrl+S`).
4. *(Khuyên bật để đọc PDF scan / ảnh chụp Quyết định cực chuẩn)*:
   - Nhìn cột bên trái, mục **"Dịch vụ" (Services)** → bấm dấu **`+`** → chọn **`Drive API`** → bấm **"Thêm" (Add)**.
5. Bấm nút **"Triển khai" (Deploy)** góc phải trên → **"Tùy chọn triển khai mới" (New deployment)**:
   - Chọn loại: **Ứng dụng web (Web app)**
   - Thực thi dưới dạng (Execute as): **Tôi (Me)**
   - Người có quyền truy cập (Who has access): **Bất kỳ ai (Anyone)** *(yên tâm vì mọi lệnh đều khóa chặt bằng `SECRET_PIN`)*
   - Bấm **Triển khai** → Cấp quyền truy cập Google Drive → **Copy đường link Web App** (`https://script.google.com/macros/s/.../exec`).

---

## Bước 2 — Bật tự quét ngầm Hộp thư Quyết định (5 phút/lần)
1. Vẫn tại https://script.google.com, nhìn cột trái bấm biểu tượng đồng hồ **"Trình kích hoạt" (Triggers)**.
2. Bấm **"Thêm trình kích hoạt" (Add Trigger)**:
   - Chọn hàm chạy: **`scanInboxTrigger`**
   - Nguồn sự kiện: **Theo thời gian (Time-driven)**
   - Loại bộ định thời: **Bộ định thời theo phút → Mỗi 5 phút (hoặc 10 phút)** → bấm **Lưu**.
3. Từ giờ trở đi, bất cứ khi nào bạn dùng điện thoại hoặc máy tính **thả/chia sẻ file Quyết định đào tạo** (`.pdf`, ảnh chụp, `.docx`, `.xlsx`) vào thư mục **`CHKN_QuanTri_DuLieu / 05_HopThu_QuyetDinh_DaoTao`** trên Google Drive, hệ thống sẽ tự đọc sẵn văn bản tiếng Việt chờ bạn duyệt!

---

## Bước 3 — Cài App CHKN ra màn hình chính Điện thoại Android
1. Mở trình duyệt **Chrome** trên điện thoại Android, truy cập đường link PWA của bạn:
   - **`https://fukado113.github.io/chkn-quan-tri/`**
2. Bấm biểu tượng **`⋮`** góc phải trên của Chrome → chọn **"Cài đặt ứng dụng" / "Thêm vào màn hình chính"** (hoặc bấm nút `📲 Cài App` ngay trong menu `⋮` của App).
3. Biểu tượng **Quản trị CHKN** sẽ xuất hiện ngay trên màn hình chính Android, mở toàn màn hình như ứng dụng gốc và chạy được cả khi mất mạng!

---

## Bước 4 — Kết nối App với Google Drive (1 lần duy nhất mỗi thiết bị)
1. Mở App CHKN trên PC (hoặc Android) → vào **Tab 9 (`☁️ Drive & Sao lưu`)**.
2. Dán **Web App URL** (từ Bước 1) và nhập **Mã PIN** → bấm **"🔗 Lưu & Kiểm tra kết nối Drive"**.
3. Hệ thống tự tạo sẵn 5 thư mục chuẩn trong Google Drive:
   - `01_DongBo_HeThong` — Đồng bộ 2 chiều PC ↔ Android (Core nhẹ + Gói ảnh 3×4).
   - `02_SaoLuu_DinhKy` — Các bản sao lưu theo ngày (khôi phục 1 chạm).
   - `03_Xuat_LichTruc_ChamCong` — File Excel Lịch trực & Chấm công xuất từ điện thoại/PC.
   - `04_Xuat_HoSo_DaoTao` — File Excel 3 Sheet & Word Hồ sơ đào tạo 3×4.
   - `05_HopThu_QuyetDinh_DaoTao` — **Hộp thư Quyết định đào tạo tự động** (sau khi xác nhận xong file tự chuyển sang `Da_Xu_Ly/`).
4. Trên **PC**: nạp danh sách đội & bấm **`☁️ Đẩy dữ liệu lên Drive`**. Sau đó mở **Điện thoại Android**: bấm **`⬇️ Tải bản mới nhất từ Drive`** là đồng bộ tức thì!
