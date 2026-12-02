# Thiết kế: Cổng Nạp 1 Ô Duy Nhất · Google Drive OCR & Lưu Thư Mục Tự Phân Loại · Sổ Phép/Tăng Cường Đối Soát Liên Tục

- **Ngày:** 2026-12-02
- **Phạm vi:** Hệ thống Quản trị Đội CHKN (`chkn-quan-tri`, Zero-Build PWA, PC + Android)
- **Nguyên tắc cứng:**
  1. **Bảo toàn 100% 11 tệp nghiệp vụ lõi** (`js/02`–`js/10`, `js/13`, `js/14`) — 0 byte thay đổi, giữ nguyên toàn bộ DOM ID & handler cũ.
  2. **Chế độ thử nghiệm tách riêng có kiểm soát** — tập trung nâng cấp trong `js/18-universal-intake.js`, `js/17-annual-leave-ot.js`, `CHKN_Drive_Bridge.gs` (tương thích ngược 100%), và gấp gọn nút phụ trong `index.html`.
  3. **Online tối đa hóa Google Drive OCR · Offline tự dự phòng Tesseract.js** — không bao giờ bị kẹt khi mất mạng.

---

## 1. Mục tiêu & Bài toán thực tế
- **Mục tiêu:**
  1. Toàn ứng dụng hội tụ về **1 ô nạp file duy nhất** (`📥 Nạp file` trên thanh trên cùng) để giảm tối đa thao tác lặp và rối mắt.
  2. Khi có mạng, dùng **Google Drive OCR đọc chữ sạch trước (1 lần duy nhất)** cho PDF scan / ảnh chụp để nhận diện chính xác từ **nội dung thật** (kể cả khi tên file là `IMG_1234.jpg` hay `scan.pdf`), sau đó tự liên kết vào 4 luồng cốt lõi:
     - **📅 Lịch trực** → Tự chấm công (Tab 3) + Đối soát Phép/Ốm/Tăng cường vào Sổ xuyên suốt (Tab 11).
     - **📄 Giấy nghỉ phép** → Tự nhận diện Tổ + Lưu Sổ Năm (Tab 11) + Tự gắn & chia lịch trực (Tab 2).
     - **🎓 Bảng điểm / Quyết định công nhận kết quả** → Trả văn bản sạch vào khung duyệt Hồ sơ đào tạo (Tab 6 → Tab 5 & Cảnh báo hạn Tab 8).
     - **👤 Thông tin cá nhân / Hồ sơ nhân sự** → Gom vào Hồ sơ nhân sự A–Z (Tab 5 Info Hub, tôn trọng `🔒 Khóa DS Đội CHKN`).
  3. **Lưu trữ file gốc ngăn nắp trên Google Drive:** Sau khi quét & xác nhận, file gốc tự động được lưu/di chuyển vào đúng thư mục phân loại:
     - `06_KhoTaiLieu_TuPhanLoai/QuyetDinh_DaoTao`
     - `06_KhoTaiLieu_TuPhanLoai/Giay_NghiPhep`
     - `06_KhoTaiLieu_TuPhanLoai/Lich_Truc`
     - `06_KhoTaiLieu_TuPhanLoai/ThongTin_CaNhan`
     - `06_KhoTaiLieu_TuPhanLoai/ThietBi_PCCC`
  4. **Đối soát lịch trực thay đổi liên tục:** Khi lịch trực bị sửa giữa tuần (VD: Thứ 2 chia lịch, Thứ 6 sửa lại do có người ốm `OM`/nghỉ phép `F` và đổi người tăng cường), Sổ dữ liệu (Tab 11) phải **tự cập nhật chính xác theo khoảng ngày** — gỡ bỏ dòng tăng cường/nghỉ cũ đã hủy của ngày đó, ghi đúng người thực tế mới nhất, không cộng trùng, giữ nguyên 100% các tháng trước, và có nhật ký điều chỉnh ngắn gọn.

- **Phi mục tiêu (Non-goals):**
  - Không xóa các chức năng nạp file cũ (chỉ gấp gọn vào `<details>` / menu `Nạp thủ công ▾`).
  - Không thay đổi cấu trúc mã hóa AES-256-GCM, mật khẩu, PIN hay Recovery Key 24 ký tự.

---

## 2. Phương án kiến trúc đã chọn
- **Các phương án đã cân nhắc:**
  - *Cách A (Đã chọn):* Gấp gọn các nút nạp file cũ trong Tab 1, 5, 6, 10, 11 vào 1 khối thu gọn `Nạp thủ công ▾` (giữ nguyên toàn bộ `<input type="file">` và ID gốc), tập trung toàn bộ luồng thông minh + Google Drive Pre-OCR + phân loại thư mục Drive vào `js/18-universal-intake.js`, và nâng cấp thuật toán đối soát theo khoảng ngày trong `js/17-annual-leave-ot.js`.
  - *Cách B (Loại bỏ):* Xóa bỏ toàn bộ nút nạp file cũ và viết lại mã xử lý trực tiếp trong `js/07`, `js/09`, `js/14` → rủi ro cao, vi phạm quy tắc khóa 11 tệp lõi.

---

## 3. Thiết kế chi tiết 3 trụ cột

### Trụ cột 1 — Cổng Nạp 1 Ô Duy Nhất + Google Drive Pre-OCR (`js/18-universal-intake.js` & `index.html`)
1. **Gấp gọn nút nạp file cũ (Cách A):**
   - Tại Tab 1, Tab 5, Tab 6, Tab 10, Tab 11: giữ nguyên 100% thẻ `<input type="file">` và `id` gốc, chỉ bọc các nút nạp file phụ trong `<details class="smart-fold intake-manual-fold"><summary>📂 Nạp thủ công theo từng loại ▾</summary>...</details>` đóng mặc định.
   - Trên thanh đỉnh luôn nổi bật 1 nút chính **`📥 Nạp file`** (và có thể mở nhanh bằng 1 chạm ở bất kỳ Tab nào).
2. **Pre-OCR 1 lần duy nhất (Online Google OCR / Offline Tesseract):**
   - Khi người dùng thả file vào `📥 Nạp file`:
     - Nếu là `.docx` / `.xlsx` / `.csv` / `.txt` / `.json`: đọc trực tiếp trên máy (<50ms).
     - Nếu là **PDF có lớp chữ tiếng Việt tốt**: đọc ngay lớp chữ trên máy (<150ms).
     - Nếu là **PDF scan (lớp chữ rỗng/ít chữ) hoặc Ảnh chụp** (không khớp tên ảnh thẻ 3×4):
       - **Khi có mạng & đã nối Drive:** Gửi lên `CHKN_Drive_Bridge.gs` (`ocrAndStageFile` / fallback `uploadToInbox`) để **Google Drive OCR (`ocrLanguage: 'vi'`)** trả về **văn bản sạch** ngay bước phân loại!
       - Lưu sẵn `item.preOcrText` + `item.driveFileId` → dùng chính văn bản sạch này để phân loại chính xác 4 loại (`schedule`, `leave_slip`, `training_decision`, `personal_info`).
       - Khi bấm **Xác nhận xử lý**, truyền thẳng `item.preOcrText` sang phân hệ đích:
         - `training_decision` → `analyzeScannedPages([{ page: 1, text: item.preOcrText, source: 'google-drive-ocr' }])` (Tab 6) — **không quét lại lần 2!**
         - `leave_slip` → `parseLeaveSlipText(item.preOcrText, item.name)` → hiện khung duyệt Tab 11 (tự nhận Tổ + chia lịch Tab 2) — **không chạy Tesseract lần 2!**
         - `personal_info` → tạo file `.txt` ảo từ `item.preOcrText` (giữ tên gốc) truyền vào `handleInfoHubFilesSelected` (Tab 5 Info Hub) — đọc sạch CCCD, bằng lái, lý lịch scan!
         - `equipment` → tạo file `.txt` ảo từ `item.preOcrText` truyền vào `handleEquipFilesSelected` (Tab 10).
       - **Khi mất mạng / chưa nối Drive:** Tự động chuyển sang luồng OCR cục bộ (`Tesseract.js`) như cũ.

### Trụ cột 2 — Tự động lưu file gốc vào đúng thư mục trên Google Drive (`CHKN_Drive_Bridge.gs` v2.2)
1. Bổ sung thư mục gốc `06_KhoTaiLieu_TuPhanLoai` và 5 thư mục con tự động khởi tạo:
   - `QuyetDinh_DaoTao` (Quyết định / Bảng điểm đào tạo)
   - `Giay_NghiPhep` (Đơn / Giấy nghỉ phép)
   - `Lich_Truc` (Lịch trực / Phân công ca)
   - `ThongTin_CaNhan` (Hồ sơ / Thông tin cá nhân)
   - `ThietBi_PCCC` (Tài liệu thiết bị / phương tiện)
2. Thêm 1 hành động mới `archiveClassifiedFile` (nhận `fileId` nếu đã upload ở bước Pre-OCR để **di chuyển** khỏi Inbox, hoặc nhận `base64` nếu là file Word/Excel chưa upload để **lưu mới** thẳng vào đúng thư mục con).
3. **Tương thích ngược 100%:** Nếu người dùng chưa kịp cập nhật `CHKN_Drive_Bridge.gs` lên v2.2 (server trả về `Lệnh không hợp lệ`), ứng dụng tự động bỏ qua bước phân loại thư mục một cách êm ái và báo nhắc nhẹ, **không bao giờ làm hỏng luồng quét hay mất dữ liệu**.

### Trụ cột 3 — Đối soát Lịch trực thay đổi liên tục trong 1 Sổ dữ liệu (`js/17-annual-leave-ot.js`)
1. **Hàm đối soát thông minh theo khoảng ngày (`reconcileScheduleIntoAnnualLedger(newLeaves, newOts, coveredDates, sourceLabel)`):**
   - `coveredDates`: tập hợp tất cả ngày `YYYY-MM-DD` có trong bản lịch mới (VD: lịch tháng 6 đã chỉnh sửa ngày Thứ 6).
   - **Nguyên tắc đối soát an toàn:**
     - Mọi bản ghi nằm **ngoài** `coveredDates` (các tháng/tuần khác) được **giữ nguyên 100%**.
     - Với các ngày **nằm trong** `coveredDates`:
       - Các bản ghi tăng cường (`otEntries`) có nguồn từ lịch trực (không phải dòng `Ghi trực tiếp Sổ TC` tay) trong `coveredDates` sẽ được **thay thế đồng bộ** bằng danh sách mới nhất từ bản lịch vừa nạp/chốt → nếu Thứ 6 đổi người trực tăng cường từ Anh A sang Anh D, dòng cũ của Anh A tự biến mất, chỉ còn đúng Anh D!
       - Các bản ghi nghỉ phép/ốm (`leaveEntries`) trong `coveredDates`: cập nhật chính xác theo lịch mới (thêm người mới ốm `OM`/phép `F`, gỡ người đã hủy nghỉ trong lịch mới; riêng các bản ghi từ `Giấy phép` chính thức chỉ bị thay khi lịch mới có mã khác hoặc người đó đã đi làm lại).
2. **Nhật ký thay đổi gọn (`annualLedger.revisionLog`, giữ tối đa 30 mốc gần nhất):**
   - Tự ghi 1 dòng mỗi lần đối soát: thời điểm, phạm vi ngày, số mục thêm/gỡ/đổi (VD: `05/06 15:10 · Cập nhật lịch 01/06–30/06: +2 ngày ốm/phép, -1 & +1 lượt tăng cường`).
3. **Đồng bộ tự động khi nhấn `💾 Lưu & Đồng bộ Drive`:**
   - Sau khi đối soát xong, nhãn trạng thái chuyển `🟡 Có thay đổi chưa nhấn Lưu lên Drive` → bấm 1 nút là đẩy cả sổ + nhật ký lên Drive và tự tải về mọi thiết bị đăng nhập.

---

## 4. Kế hoạch kiểm chứng
- `node scripts/test-universal-intake.mjs`: Kiểm thử Pre-OCR Google Drive cho cả 4 loại (Quyết định, Giấy phép, Hồ sơ cá nhân, Thiết bị), phân loại từ nội dung thật với tên file vô nghĩa (`IMG_9999.jpg`), gọi `archiveClassifiedFile` vào đúng thư mục, và fallback offline.
- `node scripts/test-annual-ledger.mjs`: Kiểm thử kịch bản **Thứ 2 chốt lịch → Thứ 6 sửa lịch đổi người tăng cường & phát sinh người ốm OM** → xác nhận không bị cộng trùng người cũ, giữ nguyên tháng khác, ghi đúng `revisionLog`.
- `node scripts/test-feature-preservation.mjs`: 11/11 tệp lõi 0 byte thay đổi, toàn bộ DOM ID & handler cũ hợp lệ 100%.
- `node scripts/test-mobile-fit.mjs`: Android `360×800` & `412×915` — 0px tràn ngang.
- `node scripts/bump-version.mjs`: Nâng phiên bản sạch, thoát mã `0`.
