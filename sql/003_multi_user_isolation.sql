-- Kenzious V2 — Migration 003: Multi-User Isolation, Per-User Mail Mode/Domain & Single-Device Limit
-- Safe additive migration for MariaDB (kenzious_v2). Preserves 100% of existing Owner data (user_id = 1).

ALTER TABLE kz_users
  MODIFY COLUMN role VARCHAR(24) NOT NULL DEFAULT 'customer',
  ADD COLUMN IF NOT EXISTS status VARCHAR(24) NOT NULL DEFAULT 'active' AFTER role,
  ADD COLUMN IF NOT EXISTS expires_at DATETIME NULL AFTER status,
  ADD COLUMN IF NOT EXISTS max_sessions INT NOT NULL DEFAULT 1 AFTER expires_at,
  ADD COLUMN IF NOT EXISTS runner_api_key VARCHAR(96) NULL AFTER max_sessions,
  ADD COLUMN IF NOT EXISTS mail_mode VARCHAR(24) NOT NULL DEFAULT 'cloud' AFTER runner_api_key,
  ADD COLUMN IF NOT EXISTS mail_domain VARCHAR(120) NOT NULL DEFAULT '' AFTER mail_mode,
  ADD COLUMN IF NOT EXISTS mail_prefix VARCHAR(24) NOT NULL DEFAULT '' AFTER mail_domain,
  ADD COLUMN IF NOT EXISTS notes VARCHAR(500) NOT NULL DEFAULT '' AFTER mail_prefix;

ALTER TABLE kz_users
  ADD UNIQUE INDEX IF NOT EXISTS uq_kz_users_runner_key (runner_api_key);

ALTER TABLE kz_bm_vault
  ADD COLUMN IF NOT EXISTS user_id INT NOT NULL DEFAULT 1 AFTER id,
  ADD COLUMN IF NOT EXISTS mail_token TEXT NULL AFTER invite_url;

ALTER TABLE kz_bm_vault
  ADD INDEX IF NOT EXISTS idx_kz_bm_vault_user_status (user_id, status, id);

UPDATE kz_users
SET max_sessions = 10, mail_prefix = 'kzbm'
WHERE role = 'owner' AND (mail_prefix = '' OR max_sessions <= 1);
