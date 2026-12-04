# Thiết kế Hệ thống Chống lỗi OCR 4 Lớp Khép kín (Zero-API-Key)

- **Ngày:** 2026-12-04
- **Dự án:** Quản trị Đội Cứu hỏa Khẩn nguy (`chkn-quan-tri`)
- **Quy mô:** Dự án (Project) — nâng cấp đồng bộ `CHKN_Drive_Bridge.gs` (`v2.5` → `v2.6`) + thêm lõi OCR dùng chung `js/23-ocr-hardening.js` + UI hậu kiểm Tab 5 & tiền xử lý lọc dấu đỏ cho Tab 6.

---

## 1. Mục đích & Lý do (Intent & Why)

Người dùng thường xuyên chụp ảnh màn hình bảng Excel/Word (danh sách ngày vào ngành hàng không, bảng phép, CCCD/SĐT…), chụp giấy tờ A4 bằng điện thoại, hoặc nạp PDF scan Quyết định đào tạo có con dấu đỏ.

Hiện tại hệ thống dùng **Google Drive OCR** (`CHKN_Drive_Bridge.gs`) và **Tesseract.js offline** (`js/09-ocr-import-export.js`). Cả hai đều chỉ trả về **văn bản phẳng 1 chiều (`text`)**, gây ra 5 nhóm lỗi nghiêm trọng trong thực tế:
1. **Mất cấu trúc bảng 2 chiều:** Bảng nhiều cột bị Google Docs OCR dồn 35–37 dòng thành 1 chuỗi dài, cột ngày bị tách riêng xuống cuối, hoặc vạch kẻ dọc `|` bị nhận nhầm thành số `1` (`48 | 009871` → `481009871`).
2. **Con dấu đỏ & nền xám/bóng đổ:** Dấu mộc đỏ đè lên số Quyết định, ngày ký hoặc tên nhân sự khiến OCR bỏ sót hoặc đọc sai ký tự.
3. **Sai ký tự / dấu tiếng Việt:** Nhầm `0/O`, `1/l/I`, `8/B`, mất hoặc sai 1–2 dấu tiếng Việt trong họ tên khiến sót nhân sự.
4. **Lệch dòng / thiếu dòng khi chụp cắt mép hoặc bảng dài nhiều trang:** Trang 2 không lặp tiêu đề, hoặc mất dòng cuối làm lệch thứ tự giữa danh sách tên và cột dữ liệu.
5. **Thiếu lớp hậu kiểm tại chỗ:** Khi OCR đọc nhầm 1–2 ký tự trên màn hình Xem trước A–Z (Tab 5), người dùng chưa thể bấm sửa trực tiếp ô đó hoặc soi lại ảnh gốc ngay bên cạnh trước khi bấm Ghi.

Mục tiêu của thiết kế này là **xử lý triệt để cả 5 nhóm lỗi trên** trong khi vẫn giữ nguyên nguyên tắc **100% miễn phí, không cần API key AI ngoài**.

---

## 2. Mục tiêu, Phi mục tiêu & Điều cấm kỵ (Goals, Non-Goals, Anti-Goals)

### Mục tiêu (Goals)
- Giữ trọn cấu trúc bảng 2 chiều (`tables`) từ Google Drive OCR (`CHKN_Drive_Bridge.gs` v2.6) và tự động đưa vào bộ phân tích bảng chuẩn (`infoHubExtractMatrixEntries`, đã hỗ trợ tiêu đề gộp 2–4 tầng).
- Thống nhất luồng OCR dùng chung trong `js/23-ocr-hardening.js` để cả **Nạp nhanh 360° (`js/18-universal-intake.js`)** lẫn **nạp trực tiếp ở Tab 5 (`js/14-personal-info-hub.js`)** đều hưởng trọn 4 lớp chống lỗi, đồng thời **luôn lưu trữ bản ảnh màu gốc nguyên vẹn lên Drive** (không lưu ảnh xám đã tiền xử lý vào kho lưu trữ).
- Với ảnh bảng dày mà Google Docs OCR vẫn làm phẳng thành chữ, tự động cắt dải ngang trên trình duyệt (`Canvas`) kèm giữ tiêu đề cột rồi gửi OCR song song 5 luồng để không bao giờ bị dồn 35 dòng thành 1 chuỗi.
- Tự động tiền xử lý ảnh trên `Canvas` (tẩy dấu đỏ tự động, tăng tương phản, khử nền xám) trước khi gửi OCR.
- Khớp mờ thông minh theo danh sách cố định Đội CHKN (37 người) theo cả MNV lẫn Họ tên (chịu được sai 1–2 ký tự/dấu, tự tách MNV bị dính STT) và kiểm tra hợp lệ dữ liệu (ngày tháng, CCCD, SĐT).
- Cho phép **sửa trực tiếp giá trị từng ô** ngay trên bảng Xem trước (Tab 5) kèm tô vàng cảnh báo ô đáng ngờ và nút **👁️ Xem ảnh gốc** để đối chiếu.
- Tương thích ngược hoàn toàn: nếu người dùng chưa kịp deploy `CHKN_Drive_Bridge.gs` v2.6, app vẫn chạy mượt với Bridge v2.5 trở xuống (tự fallback về lớp tiền xử lý + cắt dải + khớp mờ phía trình duyệt).

### Phi mục tiêu (Non-Goals)
- Không tích hợp AI Vision trả phí / cần API key ngoài (Gemini, OpenAI, Azure Document Intelligence…).
- Không thêm bước build (Vite/Webpack) — giữ kiến trúc Zero-Build chạy thẳng GitHub Pages & PWA Offline.
- Không đọc chữ viết tay tự do phức tạp kiểu đoạn văn dài (chỉ ưu tiên tối đa bảng biểu in, PDF scan, ảnh chụp màn hình, giấy tờ có mẫu rõ).
- Không viết lại bộ phân tích & giao diện duyệt riêng của Tab 6 (`js/09-ocr-import-export.js`, `js/20-ocr-multi-subject.js`, vốn đã có `preprocessVietnamScan` và `#ocrVerifyPageModal` soi ảnh gốc): Tab 6 chỉ nhận thêm bước lọc con dấu đỏ ở Lớp 1 (đề xuất của người thiết kế để giữ rủi ro thấp).

### Điều cấm kỵ (Anti-Goals — Làm hỏng mục đích dù code chạy)
- **Tuyệt đối không ghép lệch dữ liệu sang nhầm người:** Khi số dòng tên và số dòng giá trị ở chế độ cột tách rời không khớp 1–1, bắt buộc để trống các ô ngày đó và hiện cảnh báo vàng để người dùng kiểm tra, tuyệt đối không tự đoán gây lệch dây chuyền.
- **Không lưu ảnh đã biến đổi (ảnh xám/tẩy đỏ) vào kho lưu trữ Google Drive:** Chỉ dùng ảnh đã xử lý để gửi `ocrImageTemp` tạm thời; file gốc nguyên màu luôn là bản được lưu kho.
- **Không làm chậm đáng kể với file Excel/Word gốc (`.xlsx`, `.docx`):** Lớp tiền xử lý ảnh/OCR chỉ kích hoạt cho ảnh (`.png`, `.jpg`, `.webp`, `.bmp`) và PDF scan.
- **Không phá vỡ luồng Tab 6 (`js/09-ocr-import-export.js`, `js/20-ocr-multi-subject.js`) và Safe Sandbox (`js/19-safe-sandbox.js`).**

---

## 3. Ràng buộc kỹ thuật (Constraints)

- **Zero-Build PWA:** Toàn bộ lõi xử lý ảnh, cắt dải bảng, khớp mờ và kiểm tra hợp lệ đặt trong tệp mới `js/23-ocr-hardening.js` nạp tuần tự ở cuối `index.html`, khai báo trong `APP_SHELL` của `sw.js` và cập nhật `FEATURE_MAP.md`.
- **Không API key ngoài:** Chỉ dùng `CHKN_Drive_Bridge.gs` (Google Apps Script của chính người dùng) và các API trình duyệt chuẩn (`Canvas 2D`, `Tesseract.js` đã tích hợp sẵn).
- **Giới hạn Apps Script:** Thời gian thực thi mỗi request Google Apps Script không vượt quá 30–60 giây; luồng gửi OCR song song phía client giữ tối đa 5 luồng như hiện tại.
- **Hiển thị tốt trên cả PC lẫn Android (`<= 768px`)** theo quy ước `css/mobile-fit.css`.

---

## 4. Các phương án đã cân nhắc (Approaches)

| Phương án | Mô tả | Đánh đổi | Kết luận |
| --- | --- | --- | --- |
| **Phương án 1: Hệ thống 4 lớp khép kín (Bridge `tables` + Tiền xử lý Canvas + Cắt dải bảng/Khớp mờ + Hậu kiểm tại chỗ)** | Kết hợp nâng cấp `CHKN_Drive_Bridge.gs` v2.6 trả cấu trúc `tables`, tiền xử lý ảnh lọc dấu đỏ/tăng tương phản, tự cắt dải ngang cho ảnh bảng dày khi cần, khớp mờ theo danh sách 37 người, và cho sửa trực tiếp ô + soi ảnh gốc trên bảng Xem trước. | Cần deploy lại `CHKN_Drive_Bridge.gs` 1 lần và thêm `js/23-ocr-hardening.js` + cập nhật 3 tệp JS liên quan. Đổi lại xử lý triệt để cả bảng dày, PDF dấu đỏ lẫn ảnh chụp điện thoại. | **Đã chọn** |
| **Phương án 2: Cắt lưới ô (Cell/Row Slicer) thuần trình duyệt** | Dùng chiếu ngang/dọc cắt ảnh bảng thành từng ô/hàng nhỏ rồi gửi OCR song song. | Rất tốn lượt OCR (chậm), không giúp ích cho giấy tờ không kẻ khung bảng (Quyết định đào tạo, đơn nghỉ phép, ảnh chụp nghiêng). | Loại |
| **Phương án 3: Gọn nhẹ — Chỉ sửa Bridge trả `tables` + Khớp mờ + Sửa tay** | Không làm tiền xử lý ảnh Canvas hay cắt dải ảnh bảng. | Nhanh nhưng vẫn bó tay khi Google Docs OCR tự làm phẳng bảng dày hoặc khi con dấu đỏ che mất số ngày/số QĐ. | Loại |

---

## 5. Thiết kế chi tiết 4 lớp (Architecture & Design)

### Lớp 1: Tiền xử lý ảnh & Cắt dải bảng trên trình duyệt (`js/23-ocr-hardening.js`)
Chạy hoàn toàn tự động (headless, không thêm nút bật/tắt rườm rà trên UI — *quyết định thiết kế*):
1. **Tự động lọc con dấu đỏ (`removeRedStampOnCanvas`):**
   - Đo nhanh tỷ lệ pixel đỏ nổi trội (`R > 130 && R - G > 45 && R - B > 45`). Chỉ kích hoạt tẩy đỏ khi tỷ lệ pixel đỏ `> 0.3%` (tránh tốn CPU vô ích trên ảnh chụp màn hình đen trắng).
   - Thay pixel dấu đỏ bằng nền trắng cục bộ, giữ nguyên chữ đen/xanh đậm.
   - Tích hợp phối hợp trước bước `preprocessVietnamScan` ở Tab 6 (`js/09-ocr-import-export.js`) để cứu số Quyết định / ngày ký bị đóng mộc đỏ đè lên.
2. **Chuẩn hóa độ tương phản & nền (`enhanceCanvasForOcr`):**
   - Chuyển ảnh xám nhẹ, kéo dãn tương phản (loại nền xám bóng đổ), phóng to nhẹ nếu chiều ngang `< 1400px` (tối đa `2400px`) giúp nét chữ nhỏ và dấu tiếng Việt sắc hơn cho Google OCR.
3. **Phát hiện ảnh bảng dày & Cắt dải ngang giữ tiêu đề (`sliceDenseTableImage`):**
   - Kích hoạt **có điều kiện** (fallback thông minh, không làm chậm ảnh bình thường):
     - Sau lượt `ocrImageTemp` đầu tiên, nếu phản hồi **không có `tables`** (hoặc `tables` chỉ có 1 cột/1 dòng) **VÀ** ảnh được phát hiện có cấu trúc bảng dày (nhiều đường kẻ ngang đều nhau phát hiện bằng Horizontal Projection trên `Canvas`, `rowCount >= 12`):
     - Hệ thống tự cắt phần **Header (tiêu đề bảng)** ở đầu ảnh, rồi ghép kèm lần lượt từng **dải ngang ~8–10 dòng dữ liệu** thành 3–5 ảnh con gọn gàng.
     - Gửi song song tối đa 5 luồng qua `ocrImageTemp` → ghép kết quả theo đúng thứ tự dải (khử trùng lặp dòng ranh giới). Nhờ mỗi ảnh con chỉ có 8–10 dòng thưa, Google Docs OCR đọc chính xác từng dòng/cột và không bao giờ dồn 35 người thành 1 chuỗi dài.

### Lớp 2: Nâng cấp `CHKN_Drive_Bridge.gs` từ `v2.5` lên `v2.6` (Giữ nguyên cấu trúc bảng)
1. **Hợp đồng API (`BRIDGE_VERSION = '2.6'`):**
   - Cập nhật [`extractDocTextWithPageMarkers`](file:///home/antigravity/fukado113/chkn-quan-tri/CHKN_Drive_Bridge.gs#L354-L442) (hoặc tách thêm hàm `extractDocTables(docId)`) để trả thêm `tables: string[][][]` trong phản hồi trực tiếp của **`ocrImageTemp`** và **`uploadToInbox`** (không phình dung lượng `CHKN_Inbox_Queue.json` vì hộp thư QĐ chỉ cần `text` trang).
   - Cấu trúc phản hồi:
     ```json
     {
       "ok": true,
       "method": "drive_ocr",
       "text": "...",
       "tables": [
         [ ["Stt", "Mã NV", "Họ và tên", "", "Trong ngành hàng không"], ... ]
       ],
       "bridgeVersion": "2.6"
     }
     ```
2. **Sửa 2 lỗi cấu trúc bảng trong Bridge:**
   - Khi duyệt `DocumentApp.ElementType.TABLE`: **giữ nguyên toàn bộ ô kể cả ô trống (`""`)** để bảo toàn chỉ số cột (sửa lỗi cũ `if (cellTxt) cells.push(cellTxt)` vốn làm dịch cột sang trái).
   - Duyệt `TABLE` cho **cả tài liệu 1 trang lẫn nhiều trang** (sửa lỗi cũ `if (pages.length < 2) return body.getText()` vốn bỏ qua hoàn toàn bảng ở ảnh 1 trang).
3. **Tách bạch luồng OCR và lưu kho Drive (quyết định thiết kế):**
   - Cả **Nạp nhanh 360° (`js/18-universal-intake.js`)** lẫn **Tab 5 (`js/14-personal-info-hub.js`)** gọi chung bộ điều phối `runHardenedOcrForFile(file)` trong `js/23-ocr-hardening.js` (chạy tiền xử lý Canvas → `ocrImageTemp` lấy `tables` + `text` → cắt dải nếu cần; fallback Tesseract nếu mất mạng/chưa nối Drive).
   - `archiveIntakeItemToDrive` luôn tải và lưu **file ảnh/PDF màu gốc nguyên vẹn** vào thư mục phân loại trên Drive (không lưu bản ảnh xám đã tiền xử lý).
   - Khi kết quả có `tables.length > 0`, truyền thẳng `tables` vào [`infoHubExtractMatrixEntries`](file:///home/antigravity/fukado113/chkn-quan-tri/js/14-personal-info-hub.js#L167-L328) thay vì ép thành file `.txt` phẳng.

### Lớp 3: Chuẩn hóa dữ liệu OCR & Khớp mờ theo danh sách Đội CHKN (`js/23-ocr-hardening.js`)
1. **Khớp mờ nhân sự (`fuzzyMatchChknStaff`):**
   - Ưu tiên 1: Khớp chính xác **MNV** (6 số, kể cả khi bị dính STT như `481009871` → tìm chuỗi con khớp với MNV thực trong `records`).
   - Ưu tiên 2: Khớp chính xác **CCCD** (12 số) hoặc **Họ tên chuẩn hóa**.
   - Ưu tiên 3 (mới): **Khớp mờ Họ tên** (khoảng cách Levenshtein `<= 2` trên chuỗi không dấu, yêu cầu khớp `>= 85%` và chỉ có duy nhất 1 ứng viên trong 37 người). Dòng khớp mờ được gắn cờ `isFuzzyMatch: true` và **bỏ tích chọn mặc định** (*quyết định thiết kế*) kèm nhãn `⚠️ Khớp gần đúng (cần kiểm)` để người dùng tự duyệt trước khi ghi.
2. **Sửa lỗi ký tự theo ngữ cảnh cột (`sanitizeOcrFieldValue`):**
   - Cột **Ngày** (`ngaySinh`, `ngayCap`, hoặc tên cột chứa `ngày`/`date`): đổi `O/o` → `0`, `l/I/|` → `1`, chuẩn hóa `.` / `-` → `/`, kiểm tra phạm vi hợp lệ (`1950 <= năm <= 2035`, `1 <= tháng <= 12`, `1 <= ngày <= 31`). Nếu bất hợp lý → gắn cờ `suspect: true` và **bỏ tích chọn mặc định** cho ô đó.
   - Cột **MNV / CCCD / SĐT**: chỉ giữ chữ số sau khi đổi `O→0`, `l/I→1`, kiểm tra độ dài chuẩn (CCCD 12 số, SĐT 10 số bắt đầu bằng `0`); sai định dạng → gắn cờ `suspect: true` và bỏ tích chọn mặc định.
3. **Nối tiêu đề cho PDF/ảnh nhiều trang:**
   - Khi một file PDF nhiều trang (hoặc các dải cắt bảng) trả về nhiều bảng (`tables`) liên tiếp mà bảng trang 2+ không có dòng tiêu đề (`Họ và tên`/`MNV`), tự động kế thừa `headers` của bảng trang trước nếu số cột trùng khớp.

### Lớp 4: Hậu kiểm & Sửa trực tiếp trên giao diện Xem trước Tab 5 (`js/14-personal-info-hub.js`)
1. **Sửa nhanh tại chỗ (Inline Edit):**
   - Mỗi thẻ trường trong `#infoHubPreviewBox` có nút bút nhỏ `✎` cho phép sửa nhanh giá trị ngay tại chỗ nếu OCR sai 1–2 chữ số, sau đó tự chạy lại `sanitizeOcrFieldValue` — nếu hợp lệ sẽ tự gỡ cờ `suspect` và tích chọn lại thẻ đó.
2. **Cảnh báo trực quan ô đáng ngờ & lệch dòng:**
   - Ô bị gắn cờ `suspect` (ngày vô lý, SĐT thiếu số) hoặc dòng `isFuzzyMatch` được viền cam/vàng kèm lý do cụ thể.
   - Khi ảnh OCR ở chế độ văn bản phẳng có dấu hiệu lệch dòng (số nhân sự khớp khác số mốc ngày), **để trống các ô ngày** (không tự đoán gây lệch người) và hiện thanh cảnh báo vàng nêu rõ số lượng khớp cùng gợi ý chụp lại trọn bảng hoặc nạp file gốc.
3. **Soi ảnh gốc đối chiếu (`👁️ Xem ảnh gốc`):**
   - Giữ tham chiếu Object URL của ảnh gốc trong phiên xem trước Tab 5; thêm nút **👁️ Xem ảnh gốc** trên thanh tiêu đề của `#infoHubPreviewBox` để mở modal phóng to ảnh chụp gốc đối chiếu trực tiếp trước khi bấm **Ghi vào Hồ sơ**. Tự động `URL.revokeObjectURL` khi bấm Hủy hoặc Ghi xong.

---

## 6. Phần để người triển khai quyết định (Left to Builder)

- Ngưỡng chính xác cho bộ dò đường kẻ ngang (`Horizontal Projection` density threshold, chiều cao dải tối ưu 8 vs 10 dòng, vùng đệm chồng lấn 1–2% giữa các dải).
- Chi tiết CSS responsive cho nút `✎` sửa nhanh trên màn hình hẹp Android (`<= 768px`) sao cho không bị bấm nhầm với thao tác bật/tắt chọn thẻ.
- Bộ unit test Node.js mô phỏng cho cả 4 lớp (lọc đỏ pixel, tách bảng `tables` có ô trống, khớp mờ Levenshtein 37 người, sửa ngày `O/l`, và nối bảng nhiều trang).
