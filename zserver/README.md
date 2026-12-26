# Z-Server Pro — Máy chủ Web Đa Nền Tảng (PC · Android · iOS 18)

Hợp nhất và nâng cấp toàn diện từ **KSWEB PRO** và **AWebServer**: không quảng cáo, giao diện Dark / OLED / Light hiện đại, **QR Code LAN offline**, **WebDAV** thay thế FTP (gắn thẳng vào app **Tệp/Files** trên iOS 18), **File Manager & Code Editor**, **SQLite / JSON-SQL Studio**, **Web Terminal & HTTP Tester**, **Cron Scheduler**, **Live Logs SSE** và **Backup ZIP**.

## Cách sử dụng theo từng nền tảng

### 1. Windows PC (hoặc macOS / Linux)
- **Windows**: Nhấn đúp `start-zserver.bat` (hoặc chạy `node zserver-agent.js`).
- **macOS / Linux**: Chạy `sh start-zserver.sh`.
- Trình duyệt mở tự động tại `http://127.0.0.1:9090/` và màn hình console in sẵn địa chỉ **Wi-Fi LAN** (`http://192.168.x.x:9090/`) để điện thoại kết nối.

### 2. Android
- **Cách 1 (Điều khiển từ xa)**: Quét mã QR trên màn hình PC hoặc mở `http://<IP-PC>:9090` trên Chrome → Thêm vào màn hình chính.
- **Cách 2 (Chạy server thật trên Android)**: Cài Termux → chạy `pkg install nodejs` → copy thư mục `zserver/` vào máy → chạy `sh start-zserver.sh`.

### 3. iOS 18 (iPhone / iPad)
- **Mở như App**: Mở URL bằng **Safari** → nút **Chia sẻ** → **Thêm vào Màn hình chính**.
- **Chế độ Độc lập (Offline)**: Khi không kết nối PC, app vẫn chạy 100% offline để soạn thảo HTML/CSS/JS (IndexedDB), **Xem trước Live Preview** (Desktop / 390px), quản lý DB cục bộ, test HTTP và xuất **Backup ZIP**.
- **Truyền file không cần FTP (WebDAV)**: Bật **WebDAV** trên bảng điều khiển → mở app **Tệp (Files)** trên iOS 18 → `⋯` → **Kết nối với máy chủ** → dán `http://<IP-PC>:2121/`.

## Ghi chú kỹ thuật
- Zero-dependency: không cần `npm install`.
- Lưu trữ tự động trong `zserver-data/` (`config.json`, `htdocs/`, `databases/`, `backups/`, `logs/`).
- Mã hóa tệp: `.html` lưu UTF-8 BOM, `.js/.json/.css` lưu UTF-8 không BOM, xuất CSV luôn có `\uFEFF`.
