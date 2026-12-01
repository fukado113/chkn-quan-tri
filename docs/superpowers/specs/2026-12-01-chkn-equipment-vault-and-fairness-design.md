# Thiết kế tính năng: Kho Thiết bị CHKN (Tự nạp vắn tắt) & Quỹ Phép Năm / Công Bằng Cả Năm

**Ngày lập:** 2026-12-01  
**Trạng thái:** Chờ xác nhận của người dùng trước khi triển khai  
**Phiên bản mục tiêu:** `v2.8.0`

---

## 1. Mục tiêu & Nguyên tắc thiết kế

1. **Vắn tắt — Không tràn lan (Anti-Bloat):** Mọi thông tin thiết bị chỉ hiển thị bản tóm tắt chuẩn hóa gồm các chỉ số cốt lõi (Tên, Nhóm, Số lượng/Dung tích, 2–3 thông số chính, Hạn kiểm định/Trạng thái); chi tiết đầy đủ chỉ mở khi bấm vào từng mục.
2. **Tự động cập nhật từ nhiều nguồn:** Tải lên bất kỳ file Excel (`.xlsx`/`.xls`/`.csv`), Word (`.docx`), PDF hoặc TXT nào liên quan đến thiết bị → tự phân loại, rút gọn thông số, phát hiện trùng lặp, cho xem trước rồi bấm 1 nút cập nhật.
3. **Bảo toàn 100% nghiệp vụ cũ & Đồng bộ trọn vẹn:** Không ảnh hưởng 11 tệp nghiệp vụ lõi; dữ liệu Kho thiết bị & Quỹ phép năm tự động đi theo Két 3 tầng, Google Drive (mã hóa AES-256) và `.chknbackup`.
4. **Vừa khít 100% PC & Điện thoại Android:** Kiểm chứng bằng Chrome Headless (`360×800` & `412×915`) đạt 0px tràn ngang.

---

## 2. Phân hệ 1 — Kho Thiết bị & Hạ tầng PCCC CHKN (`js/16-equipment-vault.js`)

### 2.1. Bố cục hiển thị vắn tắt
- **Vị trí:** Tab mới `#tab-equip` (*Kho thiết bị*) đặt cạnh nhóm Hồ sơ & Đào tạo, truy cập 1 chạm trên cả PC và thanh vuốt tab Android.
- **Tầng 1 — 4 thẻ KPI tổng quan (nhìn 2 giây nắm toàn Đội):**
  1. 🚒 **Xe chữa cháy & Chuyên dùng** (Tổng số chiếc · Sẵn sàng / Bảo dưỡng)
  2. 💧 **Bể nước & Trụ nước khu vực** (Tổng số bể/trụ · Tổng dung tích m³)
  3. 🧯 **Bình chữa cháy & SCBA** (Tổng số bình · Sắp hết hạn kiểm định)
  4. 🧰 **Thiết bị cứu nạn & Bảo hộ** (Tổng số hạng mục · Cảnh báo hạn)
- **Tầng 2 — Thanh tác vụ gọn (1 dòng):**
  - Ô tìm kiếm nhanh + Lọc theo 4 nhóm + Lọc cảnh báo hạn (`Tất cả` / `Hết hạn & Sắp hạn`).
  - Nút **`📥 Nạp file thiết bị (Excel/Word/PDF/TXT)`**, nút **`+ Thêm tay`**, nút **`📋 Copy tóm tắt Zalo`**, nút **`⬇️ Xuất Excel`**.
- **Tầng 3 — Danh sách vắn tắt (mỗi mục chỉ 1 thẻ/dòng gọn):**
  - Hiển thị đúng 5 thông tin cốt lõi: **Tên thiết bị**, **Nhóm**, **Số lượng / Đơn vị**, **Thông số chính (rút gọn ≤ 120 ký tự)**, **Hạn kiểm định / Trạng thái** (badge màu xanh/vàng/đỏ).
  - Bấm vào 1 mục để mở modal xem/sửa đầy đủ (kèm Vị trí bố trí, Ghi chú, Tên file nguồn cập nhật gần nhất).

### 2.2. Cơ chế tự động đọc & rút gọn thông số từ nhiều nguồn
- **Định dạng hỗ trợ:** `.xlsx`, `.xls`, `.csv` (bảng biểu), `.docx` (bảng & đoạn văn), `.pdf` (văn bản), `.txt` — dùng lại 100% thư viện `XLSX` / `JSZip` / `PDF.js` sẵn có.
- **Tự phân loại 4 nhóm chuẩn:**
  - `vehicle`: xe chữa cháy, xe cứu hỏa, rosenbauer, panther, oshkosh, xe bồn, xe chỉ huy, bơm chữa cháy di động.
  - `water`: bể nước, trụ nước, họng nước, trạm bơm, nguồn nước, dự trữ nước.
  - `extinguisher`: bình chữa cháy, bình bột, bình co2, bình bọt, scba, bình khí thở, mặt nạ phòng độc.
  - `gear`: thiết bị cứu nạn, kìm cắt, banh cắt, kích thủy lực, thang, vòi chữa cháy, lăng phun, quần áo chống cháy, bảo hộ.
- **Tự trích xuất & rút gọn thông số (không lưu văn bản rác):**
  - Tự nhận diện: `Số lượng`, `Đơn vị tính`, `Dung tích (lít / m³)`, `Lưu lượng / Công suất`, `Vị trí / Khu vực`, `Năm SX / Biển số`, `Hạn đăng kiểm / Hạn kiểm định`, `Tình trạng`.
  - Ghép thành chuỗi `specsShort` vắn tắt (VD: `Bồn nước 12.000L · Bọt 1.500L · Bơm 6.000L/p · Trạm 1`).
- **Xem trước & Chống trùng lặp trước khi lưu:**
  - Tự so khớp với thiết bị đã có theo `Tên chuẩn hóa + Vị trí / Biển số`.
  - Hiển thị bảng xem trước phân loại rõ: `🟢 Mới` · `🟡 Cập nhật số lượng/thông số` · `⚪ Trùng (tự bỏ qua)` → người dùng bấm **Xác nhận cập nhật** để ghi vào kho.

### 2.3. Lưu trữ & Đồng bộ
- Lưu trong `localStorage` (`chkn.equipment.v1`) + tự động nhân bản sang Két IndexedDB (`chkn_safety_vault_db`) + tự đi theo **Két 3 tầng Windows**, **Google Drive** và **Gói khôi phục `.chknbackup`**.

---

## 3. Phân hệ 2 — Quỹ Phép Năm (`F`) & Công Bằng Trực Ca Cả Năm (`js/17-leave-fairness.js`)

### 3.1. Quỹ Phép Năm (`F`) — gắn gọn trong Tab 1 (`#tab-hr`)
- Đặt trong 1 khung `<details class="smart-fold">` gọn ngay dưới phần *Đăng ký Nghỉ phép* ở Tab 1 (không làm dài trang khi chưa mở).
- Cho phép chọn năm xem (mặc định năm hiện tại) và chỉnh nhanh số ngày phép tiêu chuẩn từng người (mặc định `12` ngày, lưu trong `state.config.leaveQuotaByPid`).
- Tự cộng dồn số ngày nghỉ mã `F` của từng nhân sự trong năm → hiển thị 3 cột gọn: **Tiêu chuẩn · Đã nghỉ · Còn lại** + cảnh báo đỏ nếu vượt quỹ phép năm.

### 3.2. Bảng Công Bằng Trực Ca Lũy Kế Cả Năm — gắn gọn trong Tab 2 (`#tab-sched`)
- Thêm nút chuyển chế độ ngay trên thẻ *Thống kê công bằng lượt Tăng cường* ở Tab 2: **`Tháng hiện tại` | `Lũy kế cả năm`**.
- Chế độ **Lũy kế cả năm** tự quét toàn bộ `state.schedDays` trong năm đang chọn và tổng hợp cho từng nhân sự: **Ca Ngày · Ca Đêm · Chủ Nhật · Ngày Lễ · Lượt Tăng cường** → sắp xếp để thấy ngay ai đang trực/tăng cường nhiều nhất và ít nhất từ đầu năm.

---

## 4. Kiến trúc tệp mới (Zero-Build)

- Tạo mới `js/16-equipment-vault.js` (Kho thiết bị CHKN + bộ đọc đa nguồn + xuất Excel/Copy Zalo).
- Tạo mới `js/17-leave-fairness.js` (Quỹ phép năm + Công bằng trực ca cả năm).
- Cập nhật `index.html`, `sw.js` (`APP_SHELL`), `css/mobile-fit.css`, `FEATURE_MAP.md`.
- Viết bộ kiểm thử tự động `scripts/test-equipment-fairness.mjs` kiểm chứng: phân loại 4 nhóm thiết bị, rút gọn thông số không trùng lặp, tính quỹ phép năm `F` và cộng dồn công bằng cả năm.
