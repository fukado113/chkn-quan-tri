# Thiết kế Triển khai Cloudflare Pages & Đăng nhập QR Máy đơn vị (Zalo-Web Style)

- **Ngày:** 2026-12-04
- **Dự án:** Quản trị Đội Cứu hỏa Khẩn nguy (`chkn-quan-tri`)
- **Quy mô:** Dự án (Project) — thêm Cloudflare Pages Function (`functions/api/qr-login.js`), module giao diện & mã hóa đầu-cuối `js/24-qr-work-mode.js`, đăng ký PWA, và hướng dẫn triển khai 1 lần trên Cloudflare Pages (miễn phí 100%).

---

## 1. Mục đích & Lý do (Intent & Why)

Người dùng cần truy cập nhanh ứng dụng `chkn-quan-tri` từ **máy tính dùng chung tại đơn vị** mà không phải tải app, không cài driver, không tốn tiền hosting, không gõ lại link Apps Script dài hay mật khẩu kho lên bàn phím máy lạ, và **khi thoát web là xóa sạch hoàn toàn dấu vết dữ liệu trên máy đơn vị**.

Giải pháp kết hợp:
1. **Cloudflare Pages (100% miễn phí):** Nối trực tiếp repo GitHub `fukado113/chkn-quan-tri` để có địa chỉ web cá nhân ngắn gọn (`https://<ten>.pages.dev`), băng thông không giới hạn, tự động cập nhật sau mỗi lần push.
2. **Đăng nhập bằng quét mã QR từ điện thoại (kiểu Zalo Web, mã hóa đầu-cuối E2EE):** PC hiện mã QR chứa mã phiên + khóa giải mã tạm thời chỉ sống trong RAM; điện thoại quét QR để đẩy gói cấu hình Google Drive đã mã hóa sang PC trong ~1–2 giây; PC tự tải dữ liệu từ Google Drive và đồng bộ 2 chiều bình thường.
3. **Chế độ Máy đơn vị (Zero-Trace Exit):** Tự động cách ly và xóa trắng 100% dữ liệu cục bộ (`localStorage`, `sessionStorage`, `IndexedDB`, `Cache`) khi bấm **Đồng bộ & Thoát sạch** hoặc khi hết thời gian nhàn rỗi.

---

## 2. Mục tiêu, Phi mục tiêu & Điều cấm kỵ (Goals, Non-Goals, Anti-Goals)

### Mục tiêu (Goals)
- 100% miễn phí trên Cloudflare Pages + Cloudflare KV (gói Free: 100.000 lượt đọc/ngày, 1.000 lượt ghi/ngày).
- Đăng nhập trên máy đơn vị hoàn toàn không cần gõ link Bridge hay PIN lên bàn phím PC: mở web → quét QR bằng điện thoại → bấm xác nhận 1 chạm trên điện thoại → PC tự vào thẳng ứng dụng với dữ liệu mới nhất từ Google Drive.
- Mã hóa đầu-cuối (AES-256-GCM): khóa giải mã `K` nằm trong chính mã QR trên màn hình PC, **không bao giờ gửi lên Cloudflare**; gói mã hóa trên Cloudflare KV tự hủy sau **90 giây** hoặc **ngay lập tức sau 1 lần PC đọc (burn-after-read)**.
- Có cơ chế dự phòng khi điện thoại không mở được camera trực tiếp (ví dụ trình duyệt chặn camera): cho phép **chọn/chụp ảnh chứa mã QR** để giải mã, hoặc **dán chuỗi mã phiên đầy đủ** (giữ nguyên độ mạnh 256-bit, không hạ chuẩn bảo mật xuống mã ngắn dễ dò).
- Giữ nguyên 100% trải nghiệm PWA offline trên điện thoại và máy tính cá nhân (chế độ Máy đơn vị chỉ kích hoạt khi đăng nhập qua QR hoặc mở `?work=1` trên máy trống — có **lá chắn tự bảo vệ** từ chối vào chế độ Máy đơn vị nếu phát hiện trình duyệt đang chứa sẵn dữ liệu cá nhân).
- Không cần lưu bất kỳ `BRIDGE_URL` hay `SECRET_PIN` nào trong Cloudflare Environment Variables — sau này người dùng đổi Bridge URL hay PIN trên điện thoại cũng không cần cấu hình lại Cloudflare.

### Phi mục tiêu (Non-Goals)
- Không proxy toàn bộ dữ liệu Google Drive qua Cloudflare (vì máy đơn vị đã xác nhận truy cập được `script.google.com` và Google Drive bình thường).
- Không xây dựng hệ thống tài khoản đa người dùng hay cơ sở dữ liệu người dùng trên Cloudflare.
- Không thay đổi kiến trúc Zero-Build của repo (không thêm Vite/Webpack/npm build step; Cloudflare Pages deploy thẳng thư mục gốc `.` và tự nhận diện thư mục `functions/`).

### Điều cấm kỵ (Anti-Goals)
- **Không gửi plaintext `bridgeUrl`, `pin`, `pairingCode` hay khóa Vault lên Cloudflare KV:** Mọi dữ liệu gửi qua `/api/qr-login` bắt buộc phải được mã hóa AES-256-GCM bằng khóa tạm `K` trước khi rời khỏi điện thoại.
- **Không để lại dữ liệu nhân sự trên máy đơn vị sau khi thoát:** Nút **💾 Đồng bộ & Thoát sạch** phải chờ đồng bộ đẩy lên Drive xong (hoặc cảnh báo rõ nếu đang mất mạng) rồi thu hồi thiết bị tạm trên Bridge (nếu có) và xóa sạch `localStorage`, `sessionStorage`, `IndexedDB`, `CacheStorage` rồi chuyển về màn hình trống.
- **Không xóa nhầm dữ liệu trên máy cá nhân của người dùng:** Nếu người dùng lỡ bấm nhầm link `?work=1` trên chính máy tính cá nhân đang có sẵn dữ liệu/cấu hình Drive, hệ thống phải tự động chặn không cho vào Chế độ Máy đơn vị (tránh cơ chế tự xóa làm mất dữ liệu cá nhân).
- **Không làm hỏng bản GitHub Pages:** Khi ứng dụng chạy trên GitHub Pages (không có `/api/qr-login`), nút đăng nhập QR hiển thị thông báo rõ *"Tính năng quét QR đăng nhập hoạt động trên địa chỉ Cloudflare Pages của bạn"*, không gây lỗi JS.

---

## 3. Ràng buộc kỹ thuật (Constraints)

- **Zero-Build PWA:** Toàn bộ mã client đặt trong tệp mới `js/24-qr-work-mode.js` nạp ở cuối `index.html`, khai báo vào `APP_SHELL` trong `sw.js`, cập nhật `FEATURE_MAP.md`.
- **Cloudflare Pages Functions:** Thêm 1 tệp `functions/api/qr-login.js` dùng chuẩn Web Crypto / Pages Functions (`onRequestGet`, `onRequestPost`, `onRequestOptions`), đọc KV qua `env.CHKN_QR_KV`.
- **Thư viện QR Zero-Build:**
  - **Tạo mã QR trên PC:** Dùng bộ sinh QR thuần JS gọn nhẹ (nhúng hàm sinh QR Canvas tự chủ không phụ thuộc mạng ngoài).
  - **Quét mã QR trên điện thoại:** Ưu tiên dùng API chuẩn trình duyệt `BarcodeDetector({ formats: ['qr_code'] })` (có sẵn trên Chrome Android); fallback tự tải lười `jsQR` (CDN) cho iOS Safari / ảnh chụp QR từ thư viện, cộng thêm ô dán chuỗi `CHKNQR1|...` dự phòng.
- **Tương thích với Bảo mật 4 lớp (`js/13-security-crypto.js`):**
  - Điện thoại chỉ giữ `activeDekBytes` (khóa giải mã 32 byte) trong RAM sau khi mở khóa (không giữ mật khẩu dạng chữ). Khi người dùng giữ tùy chọn *"Mở khóa sẵn phiên tạm này"* trên điện thoại, gói E2EE sẽ gửi kèm `activeDekB64` (base64 của `activeDekBytes`).
  - Trên PC Máy đơn vị, `activeDekB64` chỉ được lưu trong `sessionStorage` (sống qua thao tác `F5`, tự mất ngay khi đóng tab) và **khóa cứng `trustThisDevice = false`** để tuyệt đối không bao giờ ghi DEK xuống `localStorage`.

---

## 4. Phương án đã chọn (Approach)

Đã cân nhắc 3 hướng triển khai trên Cloudflare Pages:
1. **Cloudflare Pages + Pages Function lưu biến môi trường + mã đăng nhập 1 bước** (cần nhập 3 biến bí mật trên Cloudflare, vẫn phải gõ mã trên bàn phím máy lạ).
2. **Cloudflare Pages thuần tĩnh + Cloudflare Zero Trust Access (Email OTP)** (bảo mật cổng tốt nhưng phải qua 2 bước OTP + kết nối lại Bridge).
3. **Cloudflare Pages + Pages Function + KV (Free) làm trạm trung chuyển QR mã hóa đầu-cuối (Zalo-Web Style) + Chế độ Máy đơn vị (Đã chọn):** Người dùng chọn hướng quét QR từ app điện thoại để đẩy toàn bộ cấu hình Drive sang PC — vừa không phải gõ mật khẩu trên máy đơn vị, vừa không phải lưu bí mật cố định trên Cloudflare, miễn phí 100%, tốc độ ~1–2 giây.

---

## 5. Thiết kế chi tiết (Architecture & Design)

### Phần A: Trạm trung chuyển Cloudflare Pages Function (`functions/api/qr-login.js`)
Binding KV: `CHKN_QR_KV` (Cloudflare KV Namespace tạo 1 lần trên dashboard Cloudflare).

1. **`POST /api/qr-login`** (Điện thoại gửi gói đã mã hóa):
   - Body JSON: `{ id: string, iv: string, ciphertext: string }`
   - Kiểm tra `id` hợp lệ (`/^[a-zA-Z0-9_-]{16,64}$/`), kích thước payload `<= 32 KB` (chống spam).
   - Lưu vào `env.CHKN_QR_KV.put('qr:' + id, JSON.stringify({ iv, ciphertext, ts: Date.now() }), { expirationTtl: 90 })`.
   - Trả `{ ok: true, expiresIn: 90 }`.
2. **`GET /api/qr-login?id=<sessionId>`** (PC hỏi mỗi 2 giây):
   - Đọc `env.CHKN_QR_KV.get('qr:' + id)`.
   - Nếu chưa có: trả `{ ok: true, status: 'pending' }`.
   - Nếu có: gọi ngay `env.CHKN_QR_KV.delete('qr:' + id)` (**burn-after-read**) và trả `{ ok: true, status: 'ready', iv, ciphertext }`.
3. **Chống lạm dụng & CORS:** Cho phép same-origin và origin GitHub Pages của chính repo (`https://fukado113.github.io`), phản hồi `Cache-Control: no-store`.

### Phần B: Giao thức Mã hóa Đầu-Cuối (E2EE) & Cấp Token Phiên Riêng (`js/24-qr-work-mode.js`)
1. **PC khởi tạo phiên QR (`startQrWorkLogin()`):**
   - Kiểm tra **Lá chắn Máy cá nhân** trước: nếu trình duyệt đã có sẵn `driveCfg` hoặc danh sách nhân sự mà không có cờ `chkn_work_dirty_marker === '1'`, không vào chế độ Máy đơn vị mà hiện cảnh báo bảo vệ dữ liệu cá nhân.
   - Sinh `sessionId` = 24 ký tự base64url ngẫu nhiên (`crypto.getRandomValues(18 bytes)`).
   - Sinh khóa AES-256-GCM ngẫu nhiên `rawKey` (`crypto.getRandomValues(32 bytes)`), giữ trong RAM (`qrPendingKey`), **tuyệt đối không gửi lên server**.
   - Tạo chuỗi QR: `CHKNQR1|<origin>|<sessionId>|<base64url(rawKey)>`.
   - Vẽ mã QR lên `<canvas>` kèm đồng hồ đếm ngược 90 giây, nút **🔄 Tạo mã QR mới**, và nút copy chuỗi dự phòng.
   - Bắt đầu vòng poll `GET /api/qr-login?id=<sessionId>` mỗi 2 giây (tối đa 90 giây).
2. **Điện thoại quét QR & đẩy cấu hình (`openPhoneQrScannerModal()`):**
   - Mở camera sau (`getUserMedia({ video: { facingMode: 'environment' } })`), quét liên tục bằng `BarcodeDetector` (fallback `jsQR`); có thêm nút **🖼️ Chọn ảnh chụp QR** và ô dán chuỗi `CHKNQR1|...`.
   - Khi đọc được chuỗi `CHKNQR1|<origin>|<sessionId>|<keyB64>`: dừng camera ngay, hiện hộp thoại xác nhận 1 chạm:
     - Hiển thị rõ: *"Cho phép máy tính tại đơn vị truy cập dữ liệu Đội CHKN (phiên tạm, tự xóa khi thoát)?"*
     - Tùy chọn mặc định BẬT: *"Đồng bộ bản mới nhất từ điện thoại lên Drive trước khi mở máy tính"*.
     - Tùy chọn mặc định BẬT (nếu Vault đang mở): *"Mở khóa sẵn kho bảo mật cho phiên tạm này"*.
   - Khi bấm **✅ Cho phép đăng nhập PC**:
     1. Nếu đang có thay đổi cục bộ chưa đẩy Drive, đẩy lên Drive trước.
     2. **Cấp token thiết bị riêng cho phiên PC (*quyết định thiết kế*):** Điện thoại gọi `createPairingCode` trên Bridge (v2.0+) để tạo mã ghép nối dùng 1 lần `{ url, pairingCode }` → nhờ đó PC có `deviceId`/`deviceToken` riêng, **có thể bị thu hồi từ xa trên điện thoại (Tab 9)** mà không ảnh hưởng điện thoại! Nếu Bridge là bản cũ (< v2.0), tự fallback gửi `{ url, pin }`.
     3. Đóng gói payload: `{ v: 1, url, pairingCode, pinFallback?, activeDekB64?, ts: Date.now() }`.
     4. Mã hóa payload bằng `AES-256-GCM` với khóa `rawKey` (từ mã QR) và `iv` ngẫu nhiên 12 bytes.
     5. Gửi `POST <origin>/api/qr-login` với `{ id: sessionId, iv, ciphertext }`.
3. **PC nhận gói, giải mã & vào Chế độ Máy đơn vị:**
   - Nhận `{ status: 'ready', iv, ciphertext }` → giải mã AES-256-GCM bằng `qrPendingKey` trong RAM → hủy `qrPendingKey = null`.
   - Ghi `sessionStorage.setItem('chkn_work_mode', '1')` và đặt cờ `localStorage.setItem('chkn_work_dirty_marker', '1')`.
   - Nếu có `pairingCode`, gọi `redeemPairingCode` lấy `deviceToken` riêng cho PC (`deviceLabel: 'Máy đơn vị (Phiên tạm)'`); nếu không thì dùng `pinFallback`.
   - Nếu có `activeDekB64`, lưu tạm vào `sessionStorage` để mở khóa Vault (`js/13-security-crypto.js` đọc khôi phục khi F5 và khóa cứng `trustThisDevice = false`).
   - Tự động gọi `pullAllFromDrive` kéo toàn bộ dữ liệu mới nhất về, đóng màn hình QR và hiển thị thanh trạng thái **Chế độ Máy đơn vị**.

### Phần C: Chế độ Máy đơn vị & Tự xóa sạch khi thoát (`js/24-qr-work-mode.js`)
1. **Thanh điều khiển nổi trên cùng (chỉ hiện khi `isWorkModeActive()`):**
   - `🏢 Chế độ Máy đơn vị (Phiên tạm)` · trạng thái đồng bộ · nút nổi bật **`💾 Đồng bộ & Thoát sạch`**.
2. **Quy trình Thoát sạch (`exitWorkModeAndWipe()`):**
   - Bước 1: Đẩy toàn bộ dữ liệu đã cập nhật lên Google Drive (`pushAllToDrive` / `runSyncGuardNow`). Nếu đẩy Drive thất bại (mất mạng), hiện cảnh báo hỏi người dùng có muốn thử lại hay vẫn thoát xóa cục bộ.
   - Bước 2: Nếu PC dùng `deviceId` tạm cấp qua `pairingCode`, gọi `revokeDevice` để tự thu hồi quyền truy cập trên Bridge.
   - Bước 3: Gọi `wipeLocalDeviceSafely` (hoặc dọn trực tiếp `localStorage.clear()`, `sessionStorage.clear()`, xóa mọi `IndexedDB` của app và `caches.keys()`).
   - Bước 4: Điều hướng về `/?work=1` (màn hình QR đăng nhập trống sạch sẽ).
3. **Lưới an toàn khi quên bấm Thoát:**
   - Lắng nghe `beforeunload`: nếu đang ở Chế độ Máy đơn vị, hiện cảnh báo trình duyệt nhắc bấm **Đồng bộ & Thoát sạch** trước khi đóng tab.
   - **Tự khóa & xóa sạch sau 30 phút không thao tác** (cảnh báo đếm ngược 60 giây trước khi tự đồng bộ & xóa).
   - **Chống quên tắt tab:** Nếu người dùng đóng ngang tab mà không bấm Thoát, lần sau bất kỳ ai mở lại web trên máy đơn vị đó (khi `sessionStorage` không còn `chkn_work_mode` nhưng `localStorage` vẫn còn dấu `chkn_work_dirty_marker === '1'`), app **tự động xóa sạch toàn bộ dữ liệu cục bộ ngay trước khi render giao diện** và mở màn hình QR trống!
4. **Điểm vào giao diện (UI Entry Points):**
   - Trong menu `⋮` (và Tab 9): nút **`📱 Quét QR mở trên PC`** (dùng trên điện thoại để quét mã QR trên màn hình máy đơn vị).
   - Khi mở `https://<ten>.pages.dev/?work=1` (trên máy trống): hiện ngay màn hình **🏢 Đăng nhập nhanh Máy đơn vị bằng QR từ điện thoại**.

### Phần D: Hướng dẫn cấu hình 1 lần trên Cloudflare Pages (miễn phí 100%)
Tạo tệp hướng dẫn ngắn gọn `CLOUDFLARE_DEPLOY.md` gồm 4 bước (tổng ~3 phút):
1. Vào Cloudflare Dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git** → chọn repo `fukado113/chkn-quan-tri` (Build command để trống, Build output directory là `/`).
2. Vào **Storage & Databases → KV** → tạo 1 Namespace tên `CHKN_QR_KV`.
3. Vào trang dự án Pages vừa tạo → **Settings → Bindings → Add → KV Namespace** → Variable name `CHKN_QR_KV`, chọn Namespace vừa tạo → **Save & Redeploy**.
4. Truy cập `https://<ten-du-an>.pages.dev/?work=1` tại đơn vị để quét QR và dùng ngay.

---

## 6. Phần để người triển khai quyết định (Left to Builder)

- Chọn bộ sinh QR thuần JS gọn nhẹ nhất không cần build (nhúng 1 hàm QR encoder nhỏ chuẩn ISO/IEC 18004 hoặc dùng thư viện nhỏ cache offline).
- Ngưỡng thời gian tự thoát nhàn rỗi mặc định (đề xuất 30 phút, có thể đổi dễ bằng hằng số `WORK_MODE_IDLE_MS`).
- Bộ unit test Node.js cho `functions/api/qr-login.js` (mock KV: POST → GET burn-after-read → GET lần 2 trả `pending`, kiểm tra TTL 90s và từ chối payload > 32KB) và E2EE roundtrip AES-256-GCM trong `js/24-qr-work-mode.js` + cơ chế tự xóa khi `chkn_work_dirty_marker === '1'`.
