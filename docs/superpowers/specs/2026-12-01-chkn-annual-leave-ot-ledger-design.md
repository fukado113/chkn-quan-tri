# Kế hoạch: Gỡ Đồ họa 2D ở Tab 10 & Xây dựng Phân hệ tách riêng `11. Tổng kết Phép & Tăng cường Năm`

**Ngày lập:** 2026-12-01  
**Trạng thái:** Chờ người dùng chốt trước khi triển khai

---

## Phần 1 — Gỡ bỏ hoàn toàn Đồ họa 2D ở Tab 10
- Xóa khối `#sim2dCard` trong `index.html`, xóa tệp `js/17-equip-sim2d.js`, xóa đoạn CSS `.sim2d-*` trong `css/mobile-fit.css`, cập nhật `sw.js` & `FEATURE_MAP.md`.
- Giữ nguyên Tab `10. Kho thiết bị` siêu gọn với 4 thẻ KPI + 22 hạng mục thiết bị thực tế từ Google Drive + nạp file tự động.

---

## Phần 2 — Tạo phân hệ tách riêng `11. Tổng kết Phép & Tăng cường Năm (Thử nghiệm)`

### 1. Mục tiêu & Kiến trúc lưu trữ riêng biệt
- **Tại sao cần kho lưu riêng:** Dữ liệu `state.leaves` và `state.schedDays` hiện tại là dữ liệu làm việc theo kỳ/tháng (khi sang tháng mới hoặc bấm dọn phép ngoài kỳ, số liệu tháng cũ có thể bị xóa).
- **Kho lưu trữ Sổ Năm độc lập (`chkn.annual_ledger.v1`):**
  - Lưu trữ vĩnh viễn theo từng năm gồm 3 phần:
    1. `leaveEntries`: danh sách từng ngày/đợt nghỉ (`year`, `date` / `from`–`to`, `pid`, `mnv`, `name`, `team`, `code`, `days`, `doc`, `source`)
    2. `otEntries`: danh sách từng lượt trực tăng cường (`year`, `date`, `shift`: `'Ngày'|'Đêm'`, `rName`, `rTeam`, `aName` (trực thay cho ai), `why`, `source`)
    3. `quotaByPerson`: số ngày phép năm tiêu chuẩn theo từng người (mặc định `12` ngày, cho chỉnh riêng `14`/`16` ngày theo thâm niên).
  - Tự động **chống ghi trùng** theo khóa duy nhất khi bấm chốt/nạp nhiều lần.

### 2. Hai nguồn nạp dữ liệu linh hoạt
1. **Lấy trực tiếp từ Lịch trực & Nghỉ phép đang có trên App (Tab 1, 2, 3):** 1 nút bấm **`📌 Chốt dữ liệu từ Lịch hiện tại vào Sổ Năm`** → tự gom toàn bộ phép (`state.leaves`) và lượt tăng cường (`state.schedDays` → `sh.subs`) của các ngày đang có vào Sổ Năm.
2. **Nạp từ File Lịch trực tải lên (`.xlsx`/`.xls`/`.docx`/`.csv`):** Tái sử dụng bộ đọc lịch `parseExternalScheduleDoc` sẵn có để quét trực tiếp ngày nghỉ phép & người trực tăng cường từ file lịch trực cũ các tháng trước rồi ghi vào Sổ Năm mà không cần làm xáo trộn lịch tháng hiện tại.

### 3. Bố cục gọn 3 mục con trong Tab 11 (`#tab-annual`)
- **Mục 1 — 🏖️ Tổng kết Phép năm:**
  - Chọn năm + tìm nhân sự/Tổ.
  - Hiện từng nhân sự: `Họ tên · Tổ · Tiêu chuẩn (chỉnh được) · Đã nghỉ F · Còn lại · Chi tiết đầy đủ các ngày tháng đã nghỉ` + tổng hợp `OM / CT / TS / khác`.
  - Cảnh báo màu vàng/đỏ khi sắp hết hoặc vượt quỹ phép năm.
- **Mục 2 — ⚡ Sổ Trực Tăng cường cả năm:**
  - Bảng tổng hợp công bằng theo người: `Họ tên · Tổ · Tổng lượt TC · TC Ngày · TC Đêm · Các ngày đã trực TC`.
  - Danh sách chi tiết từng lượt tăng cường theo ngày (ai trực thay ai, ca nào, ngày nào) có nút lọc & xóa từng dòng nếu nhầm.
- **Mục 3 — 💾 Sao lưu & Xuất Sổ Năm riêng:**
  - **Xuất Excel Tổng kết Năm (`.xlsx` — 3 Sheet):** (1) Quỹ phép năm & chi tiết ngày nghỉ · (2) Tổng hợp tăng cường cả năm · (3) Nhật ký chi tiết ngày phép & tăng cường.
  - **Sao lưu / Khôi phục file JSON riêng (`CHKN_SoNam_<Năm>.json`)** để lưu trữ lâu dài độc lập từng năm.
  - Nút **`📋 Copy tóm tắt Zalo`** & nút **`🗑️ Xóa dữ liệu thử nghiệm năm này`**.
