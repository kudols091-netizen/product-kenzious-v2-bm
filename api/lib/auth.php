<?php
declare(strict_types=1);

function kz_has_any_owner(PDO $pdo): bool
{
    $count = (int) $pdo->query('SELECT COUNT(*) FROM kz_users')->fetchColumn();
    return $count > 0;
}

function kz_generate_runner_key(): string
{
    return 'kzr_' . bin2hex(random_bytes(24));
}

function kz_is_user_expired(array $user): bool
{
    $exp = trim((string) ($user['expires_at'] ?? ''));
    if ($exp === '') {
        return false;
    }
    $ts = strtotime($exp . ' UTC');
    return $ts !== false && $ts < time();
}

function kz_assert_user_active(array $user): void
{
    if (($user['role'] ?? '') === 'owner') {
        return;
    }
    $status = strtolower(trim((string) ($user['status'] ?? 'active')));
    if ($status !== 'active') {
        kz_error('Tài khoản đã bị khóa bởi quản trị viên.', 403, 'ACCOUNT_DISABLED');
    }
    if (kz_is_user_expired($user)) {
        kz_error('Tài khoản đã hết hạn sử dụng. Vui lòng liên hệ quản trị viên để gia hạn.', 403, 'ACCOUNT_EXPIRED');
    }
}

function kz_get_admin_settings(PDO $pdo, array $cfg): array
{
    static $cache = null;
    if (is_array($cache)) {
        return $cache;
    }
    $defaults = [
        'customer_mail_domain' => trim((string) ($cfg['customer_mail_domain'] ?? $cfg['mail_domain'] ?? 'kenzious.com')),
    ];
    try {
        $stmt = $pdo->query(
            "SELECT b.payload_json FROM kz_sync_buckets b
             INNER JOIN kz_users u ON u.id = b.user_id
             WHERE u.role = 'owner' AND b.bucket_key = 'admin_settings'
             ORDER BY u.id ASC LIMIT 1"
        );
        $raw = $stmt ? $stmt->fetchColumn() : false;
        if (is_string($raw) && $raw !== '') {
            $parsed = json_decode($raw, true);
            if (is_array($parsed)) {
                $dom = strtolower(trim((string) ($parsed['customer_mail_domain'] ?? '')));
                if ($dom !== '' && preg_match('/^[a-z0-9.-]+\.[a-z]{2,}$/', $dom)) {
                    $defaults['customer_mail_domain'] = $dom;
                }
            }
        }
    } catch (Throwable) {
        // ignore if bucket not created yet
    }
    $cache = $defaults;
    return $cache;
}

function kz_user_mail_settings(PDO $pdo, array $cfg, array $user): array
{
    $isOwner = ($user['role'] ?? '') === 'owner';
    $uid = (int) ($user['user_id'] ?? $user['id'] ?? 1);
    $adminCfg = kz_get_admin_settings($pdo, $cfg);
    $ownerDomain = strtolower(trim((string) ($cfg['mail_domain'] ?? 'kenzious.com')));
    $defaultCustDomain = strtolower(trim((string) ($adminCfg['customer_mail_domain'] ?: $ownerDomain)));

    $userDomain = strtolower(trim((string) ($user['mail_domain'] ?? '')));
    if ($userDomain !== '' && !preg_match('/^[a-z0-9.-]+\.[a-z]{2,}$/', $userDomain)) {
        $userDomain = '';
    }

    $rawMode = strtolower(trim((string) ($user['mail_mode'] ?? 'cloud')));
    $mailMode = in_array($rawMode, ['cloud', 'mail_tm'], true) ? $rawMode : 'cloud';

    $rawPrefix = preg_replace('/[^a-z0-9]/', '', strtolower((string) ($user['mail_prefix'] ?? ''))) ?: '';
    if ($isOwner) {
        $prefix = $rawPrefix !== '' ? $rawPrefix : 'kzbm';
        $domain = $userDomain !== '' ? $userDomain : $ownerDomain;
    } else {
        $prefix = $rawPrefix !== '' ? $rawPrefix : ('u' . $uid . 'k');
        $domain = $userDomain !== '' ? $userDomain : $defaultCustDomain;
    }

    return [
        'is_owner' => $isOwner,
        'user_id' => $uid,
        'mail_mode' => $mailMode,
        'mail_domain' => $domain,
        'mail_prefix' => $prefix,
        'customer_mail_domain' => $defaultCustDomain,
    ];
}

function kz_ensure_user_runner_key(PDO $pdo, array $cfg, array $user): string
{
    $uid = (int) ($user['user_id'] ?? $user['id'] ?? 0);
    $existing = trim((string) ($user['runner_api_key'] ?? ''));
    if ($existing !== '') {
        return $existing;
    }
    if (($user['role'] ?? '') === 'owner') {
        $globalKey = trim((string) ($cfg['runner_api_key'] ?? ''));
        if ($globalKey !== '') {
            return $globalKey;
        }
    }
    $newKey = kz_generate_runner_key();
    $pdo->prepare('UPDATE kz_users SET runner_api_key = :k, updated_at = :now WHERE id = :id')
        ->execute([':k' => $newKey, ':now' => gmdate('Y-m-d H:i:s'), ':id' => $uid]);
    return $newKey;
}

function kz_create_session(PDO $pdo, array $cfg, int $userId, int $maxSessions = 1): array
{
    // Enforce single-device / max concurrent sessions limit per user
    $maxAllowed = max(1, min(20, $maxSessions));
    if ($maxAllowed <= 1) {
        $pdo->prepare('DELETE FROM kz_sessions WHERE user_id = :uid')->execute([':uid' => $userId]);
    } else {
        $keep = $maxAllowed - 1;
        $stmtOld = $pdo->prepare(
            "SELECT id FROM kz_sessions WHERE user_id = :uid ORDER BY id DESC LIMIT 100 OFFSET {$keep}"
        );
        $stmtOld->execute([':uid' => $userId]);
        $oldIds = $stmtOld->fetchAll(PDO::FETCH_COLUMN);
        if (!empty($oldIds)) {
            $placeholders = implode(',', array_fill(0, count($oldIds), '?'));
            $pdo->prepare("DELETE FROM kz_sessions WHERE id IN ({$placeholders})")->execute($oldIds);
        }
    }

    $rawToken = bin2hex(random_bytes(32));
    $tokenHash = hash('sha256', $rawToken);
    $csrf = bin2hex(random_bytes(32));
    $ttl = (int) ($cfg['session_ttl_seconds'] ?? 1209600);
    $expiresAt = gmdate('Y-m-d H:i:s', time() + $ttl);

    $stmt = $pdo->prepare(
        'INSERT INTO kz_sessions (user_id, token_hash, csrf_token, user_agent, ip_address, expires_at)
         VALUES (:uid, :hash, :csrf, :ua, :ip, :exp)'
    );
    $stmt->execute([
        ':uid' => $userId,
        ':hash' => $tokenHash,
        ':csrf' => $csrf,
        ':ua' => substr((string) ($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 250),
        ':ip' => kz_client_ip(),
        ':exp' => $expiresAt,
    ]);

    $cookieName = (string) ($cfg['session_cookie'] ?? 'kz_v2_sid');
    setcookie($cookieName, $rawToken, [
        'expires' => time() + $ttl,
        'path' => '/',
        'domain' => (string) ($cfg['cookie_domain'] ?? ''),
        'secure' => (bool) ($cfg['cookie_secure'] ?? true),
        'httponly' => true,
        'samesite' => 'Lax',
    ]);

    return [
        'token' => $rawToken,
        'csrf_token' => $csrf,
        'expires_at' => $expiresAt,
    ];
}

function kz_current_session(PDO $pdo, array $cfg): ?array
{
    $cookieName = (string) ($cfg['session_cookie'] ?? 'kz_v2_sid');
    $rawToken = $_COOKIE[$cookieName] ?? '';

    if ($rawToken === '' && !empty($_SERVER['HTTP_AUTHORIZATION'])) {
        if (preg_match('/^Bearer\s+([a-f0-9]{64})$/i', (string) $_SERVER['HTTP_AUTHORIZATION'], $m)) {
            $rawToken = $m[1];
        }
    }

    if ($rawToken === '' || !preg_match('/^[a-f0-9]{64}$/i', $rawToken)) {
        return null;
    }

    $hash = hash('sha256', $rawToken);
    $stmt = $pdo->prepare(
        'SELECT s.id AS session_id, s.user_id, s.csrf_token, s.expires_at AS session_expires_at,
                u.id, u.username, u.display_name, u.role, u.status, u.expires_at,
                u.max_sessions, u.runner_api_key, u.mail_mode, u.mail_domain, u.mail_prefix, u.preferences_json
         FROM kz_sessions s
         INNER JOIN kz_users u ON u.id = s.user_id
         WHERE s.token_hash = :hash
         LIMIT 1'
    );
    $stmt->execute([':hash' => $hash]);
    $row = $stmt->fetch();
    if (!$row) {
        return null;
    }

    if (strtotime((string) $row['session_expires_at'] . ' UTC') < time()) {
        $pdo->prepare('DELETE FROM kz_sessions WHERE id = :id')->execute([':id' => $row['session_id']]);
        return null;
    }

    if (($row['role'] ?? '') !== 'owner') {
        $st = strtolower(trim((string) ($row['status'] ?? 'active')));
        if ($st !== 'active' || kz_is_user_expired($row)) {
            $pdo->prepare('DELETE FROM kz_sessions WHERE id = :id')->execute([':id' => $row['session_id']]);
            return null;
        }
    }

    return $row;
}

function kz_require_auth(PDO $pdo, array $cfg, bool $checkCsrf = false): array
{
    $sess = kz_current_session($pdo, $cfg);
    if (!$sess) {
        kz_error('Phiên đăng nhập không hợp lệ, đã hết hạn hoặc bị đăng nhập ở thiết bị khác.', 401, 'UNAUTHORIZED');
    }
    kz_assert_user_active($sess);
    if ($checkCsrf) {
        $headerCsrf = (string) ($_SERVER['HTTP_X_KZ_CSRF'] ?? '');
        if ($headerCsrf === '' || !hash_equals((string) $sess['csrf_token'], $headerCsrf)) {
            kz_error('Thiếu hoặc sai mã bảo mật CSRF.', 403, 'INVALID_CSRF');
        }
    }
    return $sess;
}

function kz_require_owner(PDO $pdo, array $cfg, bool $checkCsrf = false): array
{
    $sess = kz_require_auth($pdo, $cfg, $checkCsrf);
    if (($sess['role'] ?? '') !== 'owner') {
        kz_error('Chỉ tài khoản Quản trị viên (Owner) mới có quyền truy cập mục này.', 403, 'OWNER_ONLY');
    }
    return $sess;
}

function kz_resolve_runner_user(PDO $pdo, array $cfg): ?array
{
    $provided = trim((string) ($_SERVER['HTTP_X_KZ_RUNNER_KEY'] ?? ''));
    if ($provided === '') {
        return null;
    }

    // 1. Per-user personal runner_api_key lookup (customers & owners with personal key)
    $stmt = $pdo->prepare(
        'SELECT id AS user_id, id, username, display_name, role, status, expires_at,
                max_sessions, runner_api_key, mail_mode, mail_domain, mail_prefix
         FROM kz_users WHERE runner_api_key = :k LIMIT 1'
    );
    $stmt->execute([':k' => $provided]);
    $row = $stmt->fetch();
    if ($row && hash_equals((string) $row['runner_api_key'], $provided)) {
        kz_assert_user_active($row);
        return $row;
    }

    // 2. Backward-compatible fallback: global config runner_api_key maps strictly to primary Owner
    $globalKey = trim((string) ($cfg['runner_api_key'] ?? ''));
    if ($globalKey !== '' && hash_equals($globalKey, $provided)) {
        $ownerStmt = $pdo->query(
            "SELECT id AS user_id, id, username, display_name, role, status, expires_at,
                    max_sessions, runner_api_key, mail_mode, mail_domain, mail_prefix
             FROM kz_users WHERE role = 'owner' ORDER BY id ASC LIMIT 1"
        );
        $owner = $ownerStmt ? $ownerStmt->fetch() : false;
        if ($owner) {
            return $owner;
        }
    }

    kz_error('Runner API Key không hợp lệ hoặc đã bị thu hồi.', 401, 'INVALID_RUNNER_KEY');
}

function kz_clear_session(PDO $pdo, array $cfg): void
{
    $sess = kz_current_session($pdo, $cfg);
    if ($sess) {
        $pdo->prepare('DELETE FROM kz_sessions WHERE id = :id')->execute([':id' => $sess['session_id']]);
    }
    $cookieName = (string) ($cfg['session_cookie'] ?? 'kz_v2_sid');
    setcookie($cookieName, '', [
        'expires' => time() - 3600,
        'path' => '/',
        'domain' => (string) ($cfg['cookie_domain'] ?? ''),
        'secure' => (bool) ($cfg['cookie_secure'] ?? true),
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}
