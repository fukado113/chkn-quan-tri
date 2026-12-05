# Hướng dẫn đưa `chkn-quan-tri` lên Cloudflare Pages (Miễn phí 100%)

> **Tổng thời gian cài đặt:** ~3 phút (chỉ làm 1 lần duy nhất). Sau đó mỗi lần cập nhật GitHub, web Cloudflare của bạn tự động cập nhật theo và **không tốn bất kỳ chi phí hosting hay băng thông nào**.

---

## Bước 1: Tạo trang Cloudflare Pages nối thẳng GitHub
1. Đăng nhập [dash.cloudflare.com](https://dash.cloudflare.com) (tài khoản miễn phí).
2. Chọn **Workers & Pages** → bấm **Create** → chuyển sang tab **Pages** → chọn **Connect to Git**.
3. Chọn kho **`fukado113/chkn-quan-tri`** → bấm **Begin setup**.
4. Điền cấu hình build (giữ nguyên Zero-Build):
   - **Project name:** tên web bạn muốn (ví dụ `chkn-danang` → link của bạn sẽ là `https://chkn-danang.pages.dev`).
   - **Production branch:** `main`
   - **Framework preset:** `None`
   - **Build command:** *(để trống)*
   - **Build output directory:** `/` *(hoặc để trống)*
5. Bấm **Save and Deploy** và chờ khoảng 30 giây.

---

## Bước 2: Tạo kho KV miễn phí cho tính năng Quét mã QR đăng nhập
1. Ở menu trái Cloudflare Dashboard, vào **Storage & Databases → KV**.
2. Bấm **Create a namespace** → đặt tên **`CHKN_QR_KV`** → bấm **Add**.
   *(Gói Free của Cloudflare KV cho 100.000 lượt đọc & 1.000 lượt ghi mỗi ngày — dư dùng cá nhân trọn đời).*

---

## Bước 3: Gắn `CHKN_QR_KV` vào trang Cloudflare Pages
1. Quay lại **Workers & Pages** → mở dự án Pages vừa tạo ở Bước 1.
2. Vào **Settings → Bindings → Add → KV namespace**:
   - **Variable name:** `CHKN_QR_KV` *(gõ đúng chính tả chữ hoa)*
   - **KV namespace:** chọn `CHKN_QR_KV` vừa tạo ở Bước 2.
   - Bấm **Save**.
3. Vào tab **Deployments** → bấm dấu `⋮` ở bản deploy mới nhất → chọn **Retry deployment** để kích hoạt `/api/qr-login`.

---

## Bước 4: Cách dùng hằng ngày tại đơn vị
1. **Trên máy tính đơn vị:** Mở trình duyệt bất kỳ và truy cập:
   ```
   https://<ten-du-an-cua-ban>.pages.dev/?work=1
   ```
   Màn hình tự hiện **Mã QR đăng nhập (hiệu lực 90 giây)**.
2. **Trên điện thoại của bạn:** Mở app Quản trị Đội CHKN → bấm menu **⋮** (góc trên phải) → **📱 Quét QR mở trên Máy đơn vị** → đưa camera vào màn hình máy tính → bấm **✅ Cho phép đăng nhập PC**.
3. Sau ~2 giây, máy tính đơn vị tự động đăng nhập và tải dữ liệu mới nhất từ Google Drive (không phải gõ bất kỳ mật khẩu hay link nào trên máy lạ).
4. **Khi làm xong:** Bấm nút **`💾 Đồng bộ & Thoát sạch`** trên thanh màu cam-xanh đầu trang → dữ liệu được đẩy lên Google Drive và **xóa trắng 100% dấu vết** trên máy tính đơn vị.
   *(Nếu lỡ quên bấm Thoát mà đóng ngang tab, lần sau mở lại web trên máy đó sẽ tự xóa sạch ngay trước khi hiện giao diện).*
