<?php
declare(strict_types=1);

/**
 * Kenzious V2 — Backend Configuration Template
 * Copy this file to `api/config.php` on VPS (NEVER overwrite real config.php on deploy).
 */
return [
    'app_env' => 'production', // 'production' | 'local'
    'app_origin' => 'https://v2.kenzious.com',
    'allowed_origins' => [
        'https://v2.kenzious.com',
        'http://localhost:5178',
        'http://127.0.0.1:5178',
    ],
    // 'mysql' for VPS MariaDB (separate DB from pinkagc!), or 'sqlite' for local testing
    'db_driver' => 'mysql',
    'db_host' => '127.0.0.1',
    'db_port' => 3306,
    'db_name' => 'kenzious_v2',
    'db_user' => 'kenzious_v2_user',
    'db_pass' => 'CHANGE_ME_STRONG_PASSWORD',
    'sqlite_path' => __DIR__ . '/data/kenzious_v2.sqlite',

    // Session cookie config
    'session_cookie' => 'kz_v2_sid',
    'session_ttl_seconds' => 60 * 60 * 24 * 14, // 14 days
    'cookie_secure' => true,
    'cookie_domain' => '',

    // Optional initial owner credentials (used only if kz_users is empty & auto_seed=true)
    'auto_seed_owner' => false,
    'default_owner_user' => 'admin',
    'default_owner_pass' => '',

    // Cloudflare Email Routing Catch-All (*@kenzious.com) webhook & Local CDP Worker key
    'mail_domain' => 'kenzious.com',
    'mail_webhook_secret' => '',
    'runner_api_key' => '',
];
