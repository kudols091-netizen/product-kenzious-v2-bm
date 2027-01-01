-- Kenzious V2 — BM3 Vault table (stores Reg BM3 & Graph API Share BM invite links separated from Via acceptance)
-- Run strictly against database `kenzious_v2` (NEVER pinkagcc_milkmax).

CREATE TABLE IF NOT EXISTS kz_bm_vault (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  bm_id VARCHAR(64) NOT NULL,
  bm_name VARCHAR(255) NOT NULL DEFAULT '',
  creation_limit VARCHAR(32) NOT NULL DEFAULT '',
  ad_account_id VARCHAR(64) NOT NULL DEFAULT '',
  source_type VARCHAR(32) NOT NULL DEFAULT 'ig_reg_bm3',
  source_label VARCHAR(255) NOT NULL DEFAULT '',
  invite_email VARCHAR(255) NOT NULL DEFAULT '',
  invite_url TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'pending',
  claimed_by_via VARCHAR(128) NOT NULL DEFAULT '',
  notes VARCHAR(500) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_kz_bmv_status (status, id),
  INDEX idx_kz_bmv_bmid (bm_id),
  INDEX idx_kz_bmv_limit (creation_limit, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
