# Kenzious V2 (`v2.kenzious.com`) — Kiến Trúc & Đặc Tả Hệ Thống Đầy Đủ

- **Thương hiệu:** `Kenzious V2` (sử dụng cá nhân, mở 100% tính năng, không khóa gói/credit).
- **Cô lập tuyệt đối:** Toàn bộ source tách biệt thành hệ sinh thái độc lập (WebApp + PHP 8.3 API + MariaDB + Local CDP Worker + Cloudflare Email Routing Worker).

## 1. Kiến trúc 4 trụ cột
1. **WebApp (`webapp/`):** React 19 + Vite + TypeScript + AG Grid Community + Dexie (IndexedDB) + RemixIcon. Giao diện 1:1 theo hệ màu EZTOOL:
   - Dark mode (mặc định): canvas `#151d2a`, surface `#19212d`, surface raised `#1e2836`, header `#253142`, hover `#2a394b`, border `#354355`, primary `#3b82f6` (`#2563eb` CTA).
   - Light mode: outer gradient `linear-gradient(135deg, #2563eb, #7c3aed)` ôm khung nội dung `#ffffff` / `#f8fbff`, text `#0f172a`, border `#dbe4ef`.
2. **Chrome Extension MV3 (`extension/`):** `Kenzious V2 Bridge` cài trực tiếp dạng Unpacked. Cầu nối JSON-RPC giữa `v2.kenzious.com` / `localhost` và phiên đăng nhập Facebook/Instagram trong trình duyệt; trực tiếp thực thi 95 tiện ích và 23 ứng dụng bằng cookie & TLS thật của Chrome.
3. **Backend PHP 8.3 + MariaDB (`api/`, `sql/`):** PHP 8.3 thuần (không Composer) trên VPS riêng, docroot tách biệt (`/var/www/v2.kenzious.com/current/public`) và DB MariaDB riêng (`kenzious_v2`). Đảm nhiệm Multi-User Auth, đồng bộ preset Pipeline, danh sách Clone/BM/Link/Proxy, Cloud Mail, Kho Link BM3 và lịch sử chạy.
4. **Local Profile Runner (`runner/`):** Companion Node.js stdlib chạy cục bộ trên Windows để tạo & mở Chrome profile độc lập theo từng UID (`1 UID = 1 Profile + Proxy riêng`, chế độ `Request` và `Browser`) kết nối với màn hình `Runner & Hub` trên WebApp.

## 2. Phạm vi tính năng (100% đối chiếu catalog EZTOOL v1.3.7)
- **7 màn hình lưới dữ liệu (AG Grid + chuột phải + che thông tin nhạy cảm + Export CSV/Excel + Google Sheets):**
  - `CLONE` (10 tiện ích + 2 app: Xử lý Instagram `Load Ads`/`Check Ads`/`Convert New`, `Tạo vô hạn tài khoản`, Tạo BM, Tạo TKQC BM, Tạo Page, Nhận link BM, Backup BM, Add dòng 2, Share TKQC về Via, Thoát BM)
  - `ADS` (23 tiện ích) & `CAMP` (Quản lý Chiến dịch / Nhóm QC / Quảng cáo đa TKQC)
  - `PIXEL` (7 tiện ích)
  - `BM` (31 tiện ích + 3 app `Check BM`, `Đồng bộ BM`, `Quản lý link BM`)
  - `PAGE` (21 tiện ích + 3 app `Quản lý tin nhắn`, `Quét UID tương tác`, `Tự động theo dõi`)
  - `GROUP` (3 tiện ích + 3 app `Quét nhóm người dùng`, `Quét thành viên nhóm`, `Tìm & Tham gia nhóm`)
- **Hệ thống Nội dung & Tương tác (12 công cụ):** Khung soạn nội dung, Kho ảnh & video, Danh sách & quản lý bài viết + 9 ứng dụng đăng/quản lý/tự động tương tác.
- **Tiện ích phụ trợ (4 công cụ):** Email tạm thời, Tra cứu UID, Video Downloader, Xử lý Text.
- **Pipeline Engine (Sidebar phải):** Kéo-thả kết hợp nhiều tiện ích theo thứ tự, cấu hình tham số riêng từng bước, cấu hình `Luồng`, `Delay (s)`, `Retry`, `Timeout (s)`, `Dừng khi lỗi`, Tạm dừng / Tiếp tục / Dừng hẳn và nhật ký chi tiết theo từng dòng.

## 3. Bảo mật & Rollback
- Owner Auth bằng mật khẩu băm `password_hash(PASSWORD_DEFAULT)` + cookie `HttpOnly; Secure; SameSite=Lax` + CSRF header cho mọi request ghi.
- `api/config.php` không nằm trong gói ghi đè deploy; script `deploy/deploy-v2-kenzious.ps1` hỗ trợ `-DryRun` và giữ release cũ để rollback trong <10s.
- Cloudflare: DNS `A` cho subdomain triển khai → `<YOUR_VPS_IP>`, TLS `Full (Strict)`, Bypass Cache cho `/api/*`.
