# Thiết kế: Tự động đồng bộ 2 chiều liên tục với Google Drive (PC ↔ Điện thoại)

- **Ngày:** 2026-11-28
- **Phạm vi:** Cải tiến nhỏ gọn (tập trung vào luồng đồng bộ Drive trong 6 tệp hiện có + nâng cấp tùy chọn `CHKN_Drive_Bridge.gs`)
- **Kiến trúc:** Zero-Build PWA Offline (`index.html` + `js/01`–`js/12` + `sw.js`), không thêm thư viện hay dịch vụ ngoài Google Drive cá nhân.

---

## 1. Mục tiêu & Chống mục tiêu
- **Mục tiêu:**
  1. Mọi thay đổi dữ liệu trên PC hoặc điện thoại (lịch trực, chấm công, phân tổ, nghỉ phép, hồ sơ đào tạo, ảnh thẻ 3×4, lịch sử cập nhật đào tạo) tự động đồng bộ ngầm lên Google Drive sau khi ngừng thao tác ~3.5 giây.
  2. Ngay khi mở App, chuyển cửa sổ/quay lại App trên điện thoại, có mạng lại, hoặc định kỳ nhẹ (~45 giây khi đang mở), thiết bị tự kiểm tra Google Drive và tự kéo bản mới nhất về nếu máy hiện tại không có thay đổi chưa đẩy.
  3. Không bao giờ mất dữ liệu âm thầm: nếu cả 2 thiết bị cùng có thay đổi chưa đồng bộ, dừng tự đẩy và hiện hộp thoại 2 nút bảo vệ dữ liệu.
  4. Chạy được ngay trên bản `CHKN_Drive_Bridge.gs` (v1.1/v1.2) người dùng đang triển khai, không bắt buộc deploy lại Apps Script ngay.
- **Không làm (Non-goals):** Không chuyển sang Firebase/Supabase; không tự gộp mù từng ô lịch trực khi xung đột.
- **Thất bại nếu (Anti-goals):** Đẩy dữ liệu rỗng đè lên Drive; vòng lặp kéo → lưu → đẩy lại vô hạn; làm mất dữ liệu đang gõ dở trong modal khi tự kéo ngầm; vượt hạn mức Apps Script do gọi liên tục từng ký tự gõ.

---

## 2. Cách tiếp cận đã chọn (Approaches)
- **Hướng 1 (Đã chọn):** *Đồng bộ thông minh phía App + Khóa an toàn 2 lớp*. Theo dõi trạng thái thay đổi cục bộ (`pendingLocalSync`, `localEditSeq`) tại 3 điểm lưu tập trung, gom thay đổi (debounce 3.5s), kiểm tra `getMeta` trước khi đẩy/kéo, và hiển thị hộp thoại xung đột gọn nhẹ khi cả hai bên cùng sửa. Kèm nâng cấp tùy chọn `CHKN_Drive_Bridge.gs` v1.3 (`LockService` + `expectedUpdatedAt`).
- **Hướng 2 (Loại bỏ):** *Gộp từng bản ghi (Record-level Merge) trên Apps Script* — bắt buộc deploy lại Bridge ngay và có rủi ro làm lệch logic phân ca trực 4 tổ / chấm công khi tự gộp 2 máy cùng sửa.

---

## 3. Thiết kế chi tiết

### 3.1. Điểm móc ghi nhận thay đổi cục bộ (Dirty Tracking)
Gọi hàm mới `notifyLocalDataChanged(reason)` trong `js/11-drive-sync-inbox.js` từ đúng 3 điểm lưu dữ liệu gốc:
1. `saveState()` (`js/01-core-state.js`) — sau khi lưu `localStorage[STORAGE_KEY]` thành công.
2. `saveAllToDB()` (`js/08-training-db-ui.js`) — trong `tx.oncomplete`.
3. `saveTrainingUpdateHistory()` (`js/09-ocr-import-export.js`) — khi ghi lịch sử đào tạo (bỏ qua nếu đang chạy `mergeTrainingUpdateHistory` từ remote).

**Chống vòng lặp:** Dùng biến đếm `driveApplyingRemoteDepth` + cờ `appDataReady` (chỉ bật sau khi `loadFromDB()` khởi động xong). Mọi lần ghi phát sinh khi đang áp dữ liệu từ Drive đều bỏ qua `notifyLocalDataChanged`.

### 3.2. Trạng thái đồng bộ lưu bền vững trong `driveCfg` (`localStorage`)
Bổ sung vào `driveCfg`:
- `autoSync`: `true` (mặc định bật khi đã cấu hình Drive)
- `deviceId`: mã định danh cố định của thiết bị (ví dụ `PC-...` / `Mobile-...`)
- `deviceLabel`: tên gọn (ví dụ `PC · Chrome`, `Điện thoại · Android`)
- `lastRemoteCoreUpdatedAt`: chuỗi ISO `updatedAt` của gói `CHKN_Core_Latest.json` lần gần nhất máy này đẩy hoặc kéo thành công
- `lastSyncedCoreHash`: mã băm nội dung Core (không tính trường `updatedAt`) để phát hiện 2 bản thực chất giống nhau khi lần đầu nâng cấp
- `pendingLocalSync`: `boolean` (giữ bền qua tắt/mở App khi mất mạng)
- `pendingLocalEditedAt`: chuỗi ISO thời điểm sửa cục bộ gần nhất

### 3.3. Máy trạng thái đồng bộ 2 chiều (`syncWithDriveAuto`)
Đảm bảo tuần tự đơn luồng (`driveSyncInFlight` + `driveResyncRequested`):
1. **Kiểm tra điều kiện:** Đã cấu hình Bridge, đang `navigator.onLine !== false`, và chưa có xung đột đang chờ người dùng chọn.
2. **Bước 1 — Đọc metadata (`getMeta`):** Lấy `remoteUpdatedAt` và `remoteMediaHash`.
3. **Bước 2 — Phân nhánh an toàn:**
   - **Máy trống hoàn toàn (`isLocalDataEmpty()`):** Nếu Drive có `remoteUpdatedAt` → tự kéo ngay (không bao giờ đẩy rỗng đè Drive).
   - **Lần đồng bộ đầu tiên sau nâng cấp (`!lastRemoteCoreUpdatedAt` & máy đã có dữ liệu):** Nếu Drive có dữ liệu, kéo tạm `pullCore` để so sánh `coreHash` chuẩn hóa:
     - Nếu nội dung giống nhau → âm thầm ghi nhận `lastRemoteCoreUpdatedAt` và kết thúc.
     - Nếu khác nhau → mở hộp thoại xung đột 1 lần duy nhất để người dùng chọn bản chuẩn.
   - **Drive mới hơn (`remoteUpdatedAt !== lastRemoteCoreUpdatedAt`):**
     - Nếu `!pendingLocalSync` → **Tự động kéo `pullCore` (+ `pullMedia` nếu `mediaHash` đổi)** và cập nhật UI ngay (nếu người dùng đang mở modal chỉnh sửa thì hoãn áp dụng cho đến khi đóng modal để không mất chữ đang gõ).
     - Nếu `pendingLocalSync` → **Xung đột 2 phía**: dừng tự đẩy, chuyển trạng thái `conflict` và hiện hộp thoại giải quyết xung đột.
   - **Drive không đổi (hoặc Drive chưa có file):**
     - Nếu `pendingLocalSync` → **Tự động đẩy `pushCore` (không tạo backup thừa mỗi lần sửa, chỉ giữ `alsoBackup: false`, riêng lần đẩy đầu trong ngày có thể bật `alsoBackup` 1 lần/ngày)** + `pushMedia` nếu ảnh thẻ đổi. Chỉ xóa `pendingLocalSync = false` khi `localEditSeq` không tăng thêm trong lúc đang đẩy.
     - Nếu `!pendingLocalSync` nhưng `remoteMediaHash !== lastMediaHash` → tự kéo `pullMedia` bổ sung ảnh thẻ mới.

### 3.4. Thời điểm kích hoạt tự động
- **Ngay khi mở App** (`js/12-dashboard-pwa.js`, ngay sau `loadFromDB()`): gọi `syncWithDriveAuto('startup')`.
- **Sau mỗi thay đổi cục bộ:** debounce **3.5 giây** rồi gọi `syncWithDriveAuto('local-change')`.
- **Khi chuyển cửa sổ / quay lại App (`visibilitychange === 'visible'`, `focus`):** throttle tối thiểu 10 giây, gọi `syncWithDriveAuto('resume')`.
- **Khi rời App / đóng tab (`visibilitychange === 'hidden'`, `pagehide`):** xả ngay `saveState()` đang chờ và nếu có `pendingLocalSync` thì đẩy ngay lập tức.
- **Khi có mạng trở lại (`online`):** gọi `syncWithDriveAuto('online')`.
- **Định kỳ nhẹ khi đang mở App:** mỗi **45 giây** (chỉ chạy khi tab đang hiển thị `visibilityState === 'visible'`) kiểm tra `getMeta` để nhận thay đổi từ thiết bị kia gần như tức thời.

### 3.5. Giao diện & Giải quyết xung đột
- **Thanh trên cùng (`#btnTopDriveSync`):** Hiển thị trạng thái trực quan (*Tự đồng bộ / Đang đồng bộ… / Chờ mạng / Xung đột!*). Khi bấm nút: nếu đang xung đột thì mở modal xử lý; nếu bình thường thì chạy `syncWithDriveAuto('manual', { showFeedback: true })` (tự biết nên kéo hay đẩy thay vì đẩy mù như trước).
- **Tab 9 (`#tab-sync`):** Thêm tùy chọn bật/tắt **Tự động đồng bộ 2 chiều liên tục** (mặc định bật), hiển thị trạng thái đồng bộ thời gian thực & tên thiết bị.
- **Modal xung đột (`#driveConflictModal`):** So sánh ngắn gọn thời điểm & số lượng bản ghi của Drive vs Máy này, với 2 nút hành động rõ ràng:
  1. `⬇️ Tải bản mới từ Drive về máy này`
  2. `⬆️ Giữ bản máy này & đẩy lên Drive (tự lưu bản dự phòng)`
  (cùng nút `Để sau` tạm giữ trạng thái dừng đẩy).

### 3.6. Nâng cấp tùy chọn `CHKN_Drive_Bridge.gs` (v1.3 — tương thích ngược 100%)
- Dùng `LockService.getScriptLock()` trong `pushCore`/`pushMedia` để tránh 2 máy ghi đè nhau cùng thời điểm.
- Hỗ trợ tham số tùy chọn `expectedUpdatedAt` và `force` trong `pushCore`: nếu Drive đã có `updatedAt` khác `expectedUpdatedAt` và không có `force: true`, trả `{ ok: false, code: 'CONFLICT', remoteUpdatedAt, remoteDeviceLabel }`.
- `getMeta` trả thêm `deviceLabel` và `coreHash` (nếu có trong `CHKN_Core_Latest.json`).

---

## 4. Tệp dự kiến chỉnh sửa & Kiểm chứng
- `js/01-core-state.js`, `js/08-training-db-ui.js`, `js/09-ocr-import-export.js`, `js/11-drive-sync-inbox.js`, `js/12-dashboard-pwa.js`, `index.html`, `css/hr-training-mobile.css`, `CHKN_Drive_Bridge.gs`, `FEATURE_MAP.md`.
- Kiểm chứng: `node scripts/bump-version.mjs --check`, kiểm thử logic máy trạng thái đồng bộ (startup pull, debounced push, offline queue, conflict detection & resolution, echo-loop prevention, first-upgrade hash match), sau đó nâng phiên bản bằng `node scripts/bump-version.mjs <x.y.z> "..."`.
