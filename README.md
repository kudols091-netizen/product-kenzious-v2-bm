# Kenzious V2 — IG Auto Studio, BM3 Reg & Multi-User SaaS Platform

Hệ sinh thái tự động hóa quản trị Ads / BM3 / Instagram đầy đủ gồm: **WebApp React + TypeScript**, **Backend PHP 8.3 + MariaDB (Multi-User cách ly 100%)**, **Local CDP Auto-Worker (`v2.9.7`, Node.js stdlib 0 dependencies)**, **Cloudflare Email Routing Worker**, **Chrome Extension MV3 Bridge**, và **Bộ đóng gói Windows All-in-One Installer (`.exe` + Chromium + System Tray)**.

## Cấu trúc dự án

| Thư mục | Vai trò |
| :--- | :--- |
| `webapp/` | Frontend `React 19 + Vite + TypeScript + AG Grid Community + Dexie + RemixIcon`: IG Auto Studio (Reg BM3 / Đẻ TKQC / Auto Share BM Graph API), Kho Link BM3, Cloud Mail / Tempmail.plus, Bảng Quản trị Multi-User (Owner), Pool Proxy & Auto-Xoay IP. |
| `api/` | Backend PHP 8.3 thuần (không Composer): Multi-User Auth (Owner + Customer), giới hạn thiết bị `max_sessions`, hạn dùng `expires_at`, `runner_api_key` riêng từng user, cách ly 100% Kho BM3 & Cloud Mail prefix, Sync Bucket, Admin CRUD API. |
| `sql/` | Schema MariaDB (`001_init_kenzious_v2.sql`, `002_mail_inbox.sql`, `003_multi_user_isolation.sql`). |
| `runner/` | Local CDP Auto-Worker `v2.9.7` (`127.0.0.1:8789`): đa luồng Chrome Headless/Visible (1–5 luồng), SOCKS5/HTTP Proxy Forwarder, tự xoay IP chuẩn `1 IP / 1 IG`, tự dọn sạch Cookie/Cache/Storage 9 origin IG/FB, hỗ trợ Cloud Mail & Mail.tm, Hot-Update SHA-256 trong 2 giây. |
| `email-worker/` | Cloudflare Email Routing Worker bắt catch-all mail mời BM & mã OTP 6 số, đẩy webhook về API. |
| `extension/` | Chrome Extension MV3 Bridge (cài Unpacked qua `chrome://extensions`). |
| `desktop-installer/` | Trình đóng gói Windows `.exe` (`KenziousTray.cs` + Inno Setup `KenziousWorker.iss` + script build `build-worker-installer.ps1`). |
| `deploy/` | Script build & deploy cô lập (`deploy-v2-kenzious.ps1`) và hướng dẫn vhost + Cloudflare. |

## Hướng dẫn cài đặt & chạy nhanh

### 1. Chạy WebApp + Local Worker trên máy local
```powershell
# Cài phụ thuộc & chạy WebApp dev (http://localhost:5178)
cd webapp
npm install
npm run dev

# Mở terminal khác chạy Local CDP Worker (http://127.0.0.1:8789)
node runner/server.mjs
```

### 2. Triển khai Backend PHP 8.3 + MariaDB lên VPS
1. Tạo database `kenzious_v2` và import lần lượt 4 file SQL trong `sql/`:
   - `sql/001_init_kenzious_v2.sql`
   - `sql/002_mail_inbox.sql`
   - `sql/003_bm_vault.sql`
   - `sql/003_multi_user_isolation.sql`
2. Copy `api/config.example.php` thành `/var/www/v2.kenzious.com/shared/config.php` và điền thông tin DB, `mail_domain`, `mail_webhook_secret`, `runner_api_key`.
3. Chạy build & deploy (truyền IP VPS và SSH key của bạn):
   ```powershell
   .\deploy\deploy-v2-kenzious.ps1 -VpsHost "<VPS_IP>" -SshKeyPath "$env:USERPROFILE\.ssh\id_ed25519"
   ```
4. Cấu hình Nginx/Apache và Cloudflare theo hướng dẫn tại `deploy/vhost-nginx-apache-guide.md`.

### 3. Triển khai Cloudflare Email Routing Worker (`email-worker/`)
1. Sửa `WEBHOOK_URL` trong `email-worker/wrangler.jsonc` theo domain của bạn.
2. Đặt secret `WEBHOOK_SECRET` khớp với `mail_webhook_secret` trong `config.php`:
   ```bash
   cd email-worker
   npx wrangler secret put WEBHOOK_SECRET
   npx wrangler deploy
   ```
3. Trong Cloudflare Dashboard → **Email Routing → Catch-all** → trỏ hành động **Send to a Worker** tới `kenzious-mail-inbox`.

### 4. Đóng gói bộ cài Windows trọn gói (`desktop-installer/`)
```powershell
.\desktop-installer\build-worker-installer.ps1
```
*(Yêu cầu Inno Setup 6 trên Windows; tạo ra `Kenzious-Worker-Setup.exe` và manifest hot-update `worker-hotfix.json`.)*
