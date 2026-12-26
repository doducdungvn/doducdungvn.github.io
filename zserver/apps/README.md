# Z-Server Pro — 3 Phiên Bản Cài Đặt Native (PC · Android · iOS 18)

Thư mục này chứa trọn bộ 3 dự án cài đặt riêng biệt, dùng chung lõi giao diện **Z-Server Pro** (`../index.html`, `../app.js`, `../styles.css`) và cùng chuẩn API `/api/*`.

## 1. Windows PC (`ZServerPro.exe`) — **ĐÃ BUILD SẴN**
- **Gói portable chạy ngay**: `../dist/pc-windows/ZServerPro.exe` (đặt cùng thư mục `zserver-agent.js` và giao diện web).
- **Tính năng Native**:
  - Không mở cửa sổ CMD đen; tự quản lý tiến trình `zserver-agent.js` ẩn.
  - Biểu tượng **System Tray Windows** với menu chuột phải tiếng Việt: *Mở App*, *Mở trên Trình duyệt*, *Mở thư mục dữ liệu*, *Tự khởi động cùng Windows* (Registry), *Khởi động lại Engine*, *Thoát*.
  - Khóa đơn phiên (single-instance) — mở lại `.exe` tự hiện cửa sổ app đang chạy.
- **Tự build lại**: chạy `pc-windows/build-pc.bat` (cần Rust `cargo`).

## 2. Android (`.apk` — Kotlin + Foreground Service + SQLite gốc)
- **Mã nguồn**: `android/` (Gradle + AGP 8.7 + Kotlin 2.0 + `minSdk 24`, `targetSdk 35`).
- **Tính năng Native**: Không cần Termux, không cần Root. Chạy `ZServerCore` nền qua `ForegroundService` (thông báo hiện IP LAN + nút `Dừng`), `SQLiteDatabase` gốc, Multi-Host `ServerSocket`, WebDAV, Backup ZIP, Cron Scheduler, upload/download trực tiếp từ `WebView`.
- **Cách build `.apk`**:
  - Trên máy có JDK 17 + Android Studio / Gradle: mở thư mục `android/` → *Build APK*.
  - Hoặc miễn phí qua GitHub Actions (xem mục 4 bên dưới).

## 3. iOS 18 (`.ipa` — SwiftUI + `NWListener` + `SQLite3` gốc)
- **Mã nguồn**: `ios/` (XcodeGen `project.yml`, deployment target **iOS 18.0**, Swift 5.9, ZERO thư viện ngoài).
- **Tính năng Native**: Chạy HTTP Server & WebDAV trực tiếp bằng Apple `Network.framework` (`NWListener`), `SQLite3` gốc, mở thẳng thư mục `zserver-data` trong app **Tệp (Files)** của iOS 18 (`UIFileSharingEnabled`), giữ màn hình sáng khi có Host đang chạy.
- **Cách cài `.ipa` lên iPhone/iPad (iOS 18)**:
  - Lấy file `ZServerPro-iOS18-unsigned.ipa` từ GitHub Actions (hoặc build trên macOS bằng `xcodegen generate`).
  - Ký & cài đặt qua **AltStore**, **SideStore**, **Sideloadly**, hoặc **Xcode** (Personal Team miễn phí).

## 4. Tự động build cả 3 file cài đặt bằng GitHub Actions
1. Copy tệp `build-all.yml` vào `.github/workflows/build-all.yml` của repository GitHub của bạn.
2. Push code lên nhánh `main` (hoặc bấm **Run workflow** trong tab **Actions**).
3. Tải 3 gói cài đặt tại mục **Artifacts**:
   - `ZServerPro-Windows` (`.zip` chứa `ZServerPro.exe`)
   - `ZServerPro-Android-APK` (`app-debug.apk`)
   - `ZServerPro-iOS18-IPA` (`ZServerPro-iOS18-unsigned.ipa`)

## Đồng bộ giao diện web dùng chung
Mỗi khi sửa `index.html`, `styles.css` hoặc `app.js`, chạy:
```powershell
.\sync-web-assets.ps1
```
