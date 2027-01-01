-- Kenzious V2 — Cloud Mail Inbox table for Cloudflare Email Routing (*@kenzious.com)
-- Run strictly against database `kenzious_v2` (NEVER pinkagcc_milkmax).

CREATE TABLE IF NOT EXISTS kz_mail_inbox (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  to_address VARCHAR(255) NOT NULL,
  from_address VARCHAR(255) NOT NULL DEFAULT '',
  subject VARCHAR(500) NOT NULL DEFAULT '',
  otp_code VARCHAR(32) NULL,
  invite_url TEXT NULL,
  text_preview TEXT NOT NULL,
  received_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_kz_mail_to (to_address, id),
  INDEX idx_kz_mail_received (received_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
