<?php
declare(strict_types=1);

function kz_db(array $cfg): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }

    $driver = $cfg['db_driver'] ?? 'sqlite';
    if ($driver === 'mysql') {
        $dsn = sprintf(
            'mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4',
            $cfg['db_host'] ?? '127.0.0.1',
            (int) ($cfg['db_port'] ?? 3306),
            $cfg['db_name'] ?? 'kenzious_v2'
        );
        $pdo = new PDO($dsn, (string) ($cfg['db_user'] ?? ''), (string) ($cfg['db_pass'] ?? ''), [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
        return $pdo;
    }

    // Local SQLite fallback for zero-friction local testing
    $path = (string) ($cfg['sqlite_path'] ?? (__DIR__ . '/../data/kenzious_v2.sqlite'));
    $dir = dirname($path);
    if (!is_dir($dir)) {
        mkdir($dir, 0750, true);
    }
    $pdo = new PDO('sqlite:' . $path, null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    $pdo->exec('PRAGMA foreign_keys = ON;');
    kz_ensure_sqlite_schema($pdo);
    return $pdo;
}

function kz_ensure_sqlite_schema(PDO $pdo): void
{
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS kz_users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          display_name TEXT NOT NULL DEFAULT 'Kenzious Owner',
          role TEXT NOT NULL DEFAULT 'owner',
          status TEXT NOT NULL DEFAULT 'active',
          expires_at TEXT NULL,
          max_sessions INTEGER NOT NULL DEFAULT 1,
          runner_api_key TEXT NULL UNIQUE,
          mail_mode TEXT NOT NULL DEFAULT 'cloud',
          mail_domain TEXT NOT NULL DEFAULT '',
          mail_prefix TEXT NOT NULL DEFAULT '',
          notes TEXT NOT NULL DEFAULT '',
          preferences_json TEXT NULL,
          last_login_at TEXT NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS kz_sessions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          token_hash TEXT NOT NULL UNIQUE,
          csrf_token TEXT NOT NULL,
          user_agent TEXT NOT NULL DEFAULT '',
          ip_address TEXT NOT NULL DEFAULT '',
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS kz_sync_buckets (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          bucket_key TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          revision INTEGER NOT NULL DEFAULT 1,
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(user_id, bucket_key)
        );
        CREATE TABLE IF NOT EXISTS kz_pipelines (
          id TEXT PRIMARY KEY,
          user_id INTEGER NOT NULL,
          module_key TEXT NOT NULL,
          name TEXT NOT NULL,
          config_json TEXT NOT NULL,
          steps_json TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS kz_run_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          run_id TEXT NOT NULL,
          module_key TEXT NOT NULL,
          utility_id TEXT NOT NULL,
          target_id TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'running',
          message TEXT NOT NULL,
          meta_json TEXT NULL,
          duration_ms INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS kz_bm_links (
          id TEXT PRIMARY KEY,
          user_id INTEGER NOT NULL,
          bm_id TEXT NOT NULL DEFAULT '',
          bm_name TEXT NOT NULL DEFAULT '',
          invite_url TEXT NOT NULL,
          role_type TEXT NOT NULL DEFAULT 'ADMIN',
          status TEXT NOT NULL DEFAULT 'live',
          note TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS kz_runner_profiles (
          id TEXT PRIMARY KEY,
          user_id INTEGER NOT NULL,
          uid TEXT NOT NULL,
          platform TEXT NOT NULL DEFAULT 'facebook',
          label TEXT NOT NULL,
          proxy_url TEXT NOT NULL DEFAULT '',
          exec_mode TEXT NOT NULL DEFAULT 'request',
          fingerprint_json TEXT NULL,
          status TEXT NOT NULL DEFAULT 'idle',
          last_seen_at TEXT NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS kz_mail_inbox (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          to_address TEXT NOT NULL,
          from_address TEXT NOT NULL DEFAULT '',
          subject TEXT NOT NULL DEFAULT '',
          otp_code TEXT NULL,
          invite_url TEXT NULL,
          text_preview TEXT NOT NULL DEFAULT '',
          received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS kz_bm_vault (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL DEFAULT 1,
          bm_id TEXT NOT NULL,
          bm_name TEXT NOT NULL DEFAULT '',
          creation_limit TEXT NOT NULL DEFAULT '',
          ad_account_id TEXT NOT NULL DEFAULT '',
          source_type TEXT NOT NULL DEFAULT 'ig_reg_bm3',
          source_label TEXT NOT NULL DEFAULT '',
          invite_email TEXT NOT NULL DEFAULT '',
          invite_url TEXT NOT NULL,
          mail_token TEXT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          claimed_by_via TEXT NOT NULL DEFAULT '',
          notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
    ");
}
