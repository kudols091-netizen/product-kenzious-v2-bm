# Hướng Dẫn Cấu Hình VPS Cô Lập & Cloudflare cho `v2.kenzious.com`

> **Nguyên tắc cô lập:** Thư mục và Database của `v2.kenzious.com` tách biệt hoàn toàn với mọi hệ thống khác trên VPS.

## 1. Tạo Database MariaDB riêng trên VPS (`<YOUR_VPS_IP>`)
```sql
CREATE DATABASE IF NOT EXISTS kenzious_v2 CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'kenzious_v2_user'@'localhost' IDENTIFIED BY 'THAY_BANG_MAT_KHAU_MANH';
GRANT ALL PRIVILEGES ON kenzious_v2.* TO 'kenzious_v2_user'@'localhost';
FLUSH PRIVILEGES;
```
Sau đó import file [001_init_kenzious_v2.sql](../sql/001_init_kenzious_v2.sql):
```bash
mysql -u kenzious_v2_user -p kenzious_v2 < 001_init_kenzious_v2.sql
```

## 2. Tạo file cấu hình bí mật dùng chung (không bao giờ bị ghi đè khi deploy)
Copy `api/config.example.php` lên `/var/www/v2.kenzious.com/shared/config.php` và điền thông tin DB `kenzious_v2`.

## 3. Cấu hình Nginx / Apache vhost cho `v2.kenzious.com`
Trỏ DocumentRoot tới `/var/www/v2.kenzious.com/current/public`:
```nginx
server {
    listen 80;
    server_name v2.kenzious.com;
    root /var/www/v2.kenzious.com/current/public;
    index index.html index.php;

    location /api/v1/ {
        try_files $uri /api/v1/index.php?$query_string;
    }

    location ~ \.php$ {
        include snippets/fastcgi-php.conf;
        fastcgi_pass unix:/run/php/php8.3-fpm.sock;
    }

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

## 4. Cloudflare DNS & Cache Rules
- **DNS:** Thêm bản ghi `A`: `v2` → `<YOUR_VPS_IP>` (Proxied — mây cam), TLS `Full (Strict)`.
- **Cache Rule:** `URI Path starts with /api/` → **Bypass Cache**.
- **Rollback khẩn cấp (<10 giây):**
  ```bash
  ln -sfn /var/www/v2.kenzious.com/releases/<RELEASE_CU> /var/www/v2.kenzious.com/current
  ```
