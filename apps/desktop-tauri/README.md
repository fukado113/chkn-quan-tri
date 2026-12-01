# App Windows (`.exe`) — Quản trị Đội CHKN (Tauri v2)

Vỏ phần mềm Windows cài đặt độc lập (bộ cài NSIS nhẹ ~12 MB dùng WebView2 sẵn có trên Windows 10/11), dùng chung **100% mã nguồn nghiệp vụ** từ thư mục gốc và tự động ghi 30 bản sao lưu xoay vòng thẳng vào `%APPDATA%\vn.chkn.quantri\backups\`.

## Yêu cầu trên máy Windows (chỉ cài 1 lần)
1. [Node.js LTS (v20/v22)](https://nodejs.org/)
2. [Rustup (MSVC)](https://rustup.rs/) + Visual Studio C++ Build Tools

## Lệnh đóng gói ra file cài đặt `.exe`
```powershell
cd apps\desktop-tauri
npm install
npm run build
```

File cài đặt xuất ra tại:
`apps\desktop-tauri\src-tauri\target\release\bundle\nsis\Quan Tri Doi CHKN_2.6.6_x64-setup.exe`
