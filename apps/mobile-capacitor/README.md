# App Android (`.apk`) — Quản trị Đội CHKN (Capacitor)

Vỏ ứng dụng Android cài đặt trực tiếp bằng tệp `.apk` (không cần đăng lên CH Play), sử dụng **100% mã nguồn nghiệp vụ** từ thư mục gốc với:
- `androidScheme: "https"` để **mã hóa AES-256-GCM (Web Crypto API)** hoạt động đầy đủ 100% với đúng mật khẩu cũ.
- Lưu dữ liệu & xoay vòng 30 bản sao lưu vào **bộ nhớ nội bộ ứng dụng Android** (không bị trình duyệt Chrome dọn cache).
- Hỗ trợ nút **Back vật lý** (đóng modal / quay về Tab 0 thay vì thoát đột ngột).

## Yêu cầu trên máy Windows (chỉ cài 1 lần)
1. [Node.js LTS (v20/v22)](https://nodejs.org/)
2. [Android Studio](https://developer.android.com/studio) (kèm Android SDK & JDK 17)

## Lệnh khởi tạo & xuất file `.apk`
```powershell
cd apps\mobile-capacitor
npm install
npm run add:android      # Chỉ chạy 1 lần đầu
npm run sync             # Chạy mỗi khi cập nhật mã nguồn web gốc
npm run open:android     # Mở Android Studio -> Build -> Generate Signed APK
```

## Lưu ý về Keystore (`.jks`) — chỉ tạo 1 lần duy nhất
Khi xuất bản Release `.apk` lần đầu trong Android Studio, tạo 1 tệp keystore mới (ví dụ `chkn-release-key.jks`) và **lưu giữ kỹ trong thư mục dự phòng trên ổ D / Google Drive** (tuyệt đối không đưa lên GitHub). Các phiên bản `.apk` sau ký bằng đúng file `.jks` này sẽ cài đè lên nhau mà giữ nguyên 100% dữ liệu trong máy.
