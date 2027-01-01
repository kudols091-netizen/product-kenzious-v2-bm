-- Kenzious V2 (v2.kenzious.com) - Database Schema (Isolated MariaDB)
-- Database recommended: kenzious_v2 (or host-prefixed separate DB, NEVER pinkagcc_milkmax)
-- Charset: utf8mb4 / utf8mb4_unicode_ci

SET NAMES utf8mb4;
SET time_zone = '+07:00';

CREATE TABLE IF NOT EXISTS kz_users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(64) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  display_name VARCHAR(120) NOT NULL DEFAULT 'Kenzious Owner',
  role ENUM('owner', 'operator') NOT NULL DEFAULT 'owner',
  preferences_json LONGTEXT NULL,
  last_login_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS kz_sessions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  csrf_token CHAR(64) NOT NULL,
  user_agent VARCHAR(255) NOT NULL DEFAULT '',
  ip_address VARCHAR(64) NOT NULL DEFAULT '',
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_kz_sessions_user (user_id),
  INDEX idx_kz_sessions_expires (expires_at),
  CONSTRAINT fk_kz_sessions_user FOREIGN KEY (user_id) REFERENCES kz_users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS kz_sync_buckets (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  bucket_key VARCHAR(64) NOT NULL,
  payload_json LONGTEXT NOT NULL,
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_kz_sync_user_bucket (user_id, bucket_key),
  CONSTRAINT fk_kz_sync_user FOREIGN KEY (user_id) REFERENCES kz_users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS kz_pipelines (
  id VARCHAR(64) PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  module_key VARCHAR(32) NOT NULL,
  name VARCHAR(160) NOT NULL,
  config_json LONGTEXT NOT NULL,
  steps_json LONGTEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_kz_pipelines_user_mod (user_id, module_key),
  CONSTRAINT fk_kz_pipelines_user FOREIGN KEY (user_id) REFERENCES kz_users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS kz_run_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  run_id VARCHAR(64) NOT NULL,
  module_key VARCHAR(32) NOT NULL,
  utility_id VARCHAR(80) NOT NULL,
  target_id VARCHAR(120) NOT NULL DEFAULT '',
  status ENUM('running', 'success', 'warning', 'error', 'skipped') NOT NULL DEFAULT 'running',
  message TEXT NOT NULL,
  meta_json LONGTEXT NULL,
  duration_ms INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_kz_logs_user_run (user_id, run_id),
  INDEX idx_kz_logs_created (created_at),
  CONSTRAINT fk_kz_logs_user FOREIGN KEY (user_id) REFERENCES kz_users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS kz_bm_links (
  id VARCHAR(64) PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  bm_id VARCHAR(64) NOT NULL DEFAULT '',
  bm_name VARCHAR(190) NOT NULL DEFAULT '',
  invite_url TEXT NOT NULL,
  role_type VARCHAR(32) NOT NULL DEFAULT 'ADMIN',
  status ENUM('live', 'used', 'expired', 'error') NOT NULL DEFAULT 'live',
  note VARCHAR(255) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_kz_bmlinks_user_status (user_id, status),
  CONSTRAINT fk_kz_bmlinks_user FOREIGN KEY (user_id) REFERENCES kz_users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS kz_runner_profiles (
  id VARCHAR(64) PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  uid VARCHAR(64) NOT NULL,
  platform ENUM('facebook', 'instagram') NOT NULL DEFAULT 'facebook',
  label VARCHAR(160) NOT NULL,
  proxy_url VARCHAR(255) NOT NULL DEFAULT '',
  exec_mode ENUM('request', 'browser') NOT NULL DEFAULT 'request',
  fingerprint_json LONGTEXT NULL,
  status ENUM('idle', 'running', 'online', 'error') NOT NULL DEFAULT 'idle',
  last_seen_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_kz_profiles_user_uid (user_id, uid),
  CONSTRAINT fk_kz_profiles_user FOREIGN KEY (user_id) REFERENCES kz_users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
