<?php
declare(strict_types=1);

require_once __DIR__ . '/../../../lib/bootstrap.php';
require_once __DIR__ . '/../../../lib/db.php';
require_once __DIR__ . '/../../../lib/auth.php';
require_once __DIR__ . '/../../../lib/storage.php';
require_once __DIR__ . '/../../../lib/tools.php';

$cfg = kz_load_config();
kz_send_cors_and_headers($cfg);

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$uriPath = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$prefix = '/api/v1';
$route = str_starts_with($uriPath, $prefix) ? substr($uriPath, strlen($prefix)) : $uriPath;
$route = '/' . trim($route, '/');

function kz_format_public_user(PDO $pdo, array $cfg, array $row): array
{
    $ms = kz_user_mail_settings($pdo, $cfg, $row);
    return [
        'id' => (int) ($row['user_id'] ?? $row['id'] ?? 0),
        'username' => (string) ($row['username'] ?? ''),
        'display_name' => (string) ($row['display_name'] ?? ''),
        'role' => (string) ($row['role'] ?? 'customer'),
        'status' => (string) ($row['status'] ?? 'active'),
        'expires_at' => $row['expires_at'] ?? null,
        'max_sessions' => (int) ($row['max_sessions'] ?? 1),
        'mail_mode' => $ms['mail_mode'],
        'mail_domain' => $ms['mail_domain'],
        'mail_prefix' => $ms['mail_prefix'],
    ];
}

try {
    $pdo = kz_db($cfg);

    // Health check (public)
    if ($route === '/health' && $method === 'GET') {
        kz_json([
            'ok' => true,
            'service' => 'kenzious-v2-api',
            'version' => '2.1.0',
            'driver' => $cfg['db_driver'] ?? 'sqlite',
            'has_owner' => kz_has_any_owner($pdo),
            'time' => gmdate('c'),
        ]);
    }

    // First-time Owner Setup (only allowed if no user exists yet)
    if ($route === '/auth/setup' && $method === 'POST') {
        if (kz_has_any_owner($pdo)) {
            kz_error('Tài khoản chủ sở hữu đã được khởi tạo.', 409, 'OWNER_EXISTS');
        }
        $body = kz_read_json_body();
        $username = strtolower(trim((string) ($body['username'] ?? 'admin')));
        $password = (string) ($body['password'] ?? '');
        $displayName = trim((string) ($body['display_name'] ?? 'Kenzious Owner'));
        if (!preg_match('/^[a-z0-9._-]{3,32}$/', $username)) {
            kz_error('Tên đăng nhập phải từ 3–32 ký tự (a-z, 0-9, ., _, -).', 422);
        }
        if (strlen($password) < 6) {
            kz_error('Mật khẩu cần tối thiểu 6 ký tự.', 422);
        }
        $hash = password_hash($password, PASSWORD_DEFAULT);
        $runnerKey = kz_generate_runner_key();
        $stmt = $pdo->prepare(
            "INSERT INTO kz_users (username, password_hash, display_name, role, status, max_sessions, runner_api_key, mail_mode, mail_prefix)
             VALUES (:u, :p, :d, 'owner', 'active', 10, :rk, 'cloud', 'kzbm')"
        );
        $stmt->execute([':u' => $username, ':p' => $hash, ':d' => $displayName, ':rk' => $runnerKey]);
        $userId = (int) $pdo->lastInsertId();
        $session = kz_create_session($pdo, $cfg, $userId, 10);
        $userRow = [
            'id' => $userId, 'username' => $username, 'display_name' => $displayName, 'role' => 'owner',
            'status' => 'active', 'expires_at' => null, 'max_sessions' => 10, 'mail_mode' => 'cloud', 'mail_domain' => '', 'mail_prefix' => 'kzbm',
        ];
        kz_json([
            'ok' => true,
            'user' => kz_format_public_user($pdo, $cfg, $userRow),
            'csrf_token' => $session['csrf_token'],
        ], 201);
    }

    // Login (enforces active status, expiry date & single-device max_sessions)
    if ($route === '/auth/login' && $method === 'POST') {
        $body = kz_read_json_body();
        $username = strtolower(trim((string) ($body['username'] ?? '')));
        $password = (string) ($body['password'] ?? '');
        $stmt = $pdo->prepare(
            'SELECT id, username, password_hash, display_name, role, status, expires_at,
                    max_sessions, runner_api_key, mail_mode, mail_domain, mail_prefix
             FROM kz_users WHERE username = :u LIMIT 1'
        );
        $stmt->execute([':u' => $username]);
        $user = $stmt->fetch();
        if (!$user || !password_verify($password, (string) $user['password_hash'])) {
            kz_error('Sai tên đăng nhập hoặc mật khẩu.', 401, 'INVALID_CREDENTIALS');
        }
        kz_assert_user_active($user);
        $pdo->prepare('UPDATE kz_users SET last_login_at = :now WHERE id = :id')
            ->execute([':now' => gmdate('Y-m-d H:i:s'), ':id' => $user['id']]);
        $maxSessions = ($user['role'] ?? '') === 'owner' ? max(10, (int) ($user['max_sessions'] ?? 10)) : max(1, (int) ($user['max_sessions'] ?? 1));
        $session = kz_create_session($pdo, $cfg, (int) $user['id'], $maxSessions);
        kz_json([
            'ok' => true,
            'user' => kz_format_public_user($pdo, $cfg, $user),
            'csrf_token' => $session['csrf_token'],
        ]);
    }

    if ($route === '/auth/me' && $method === 'GET') {
        $sess = kz_current_session($pdo, $cfg);
        if (!$sess) {
            kz_json(['ok' => true, 'authenticated' => false, 'has_owner' => kz_has_any_owner($pdo)]);
        }
        kz_json([
            'ok' => true,
            'authenticated' => true,
            'has_owner' => true,
            'user' => kz_format_public_user($pdo, $cfg, $sess),
            'csrf_token' => $sess['csrf_token'],
        ]);
    }

    if ($route === '/auth/logout' && $method === 'POST') {
        kz_clear_session($pdo, $cfg);
        kz_json(['ok' => true]);
    }

    // Cloudflare Email Worker inbound webhook (authenticated via shared secret header)
    if ($route === '/tools/mail-webhook' && $method === 'POST') {
        $expected = (string) ($cfg['mail_webhook_secret'] ?? '');
        $provided = (string) ($_SERVER['HTTP_X_KZ_MAIL_SECRET'] ?? '');
        if ($expected === '' || !hash_equals($expected, $provided)) {
            kz_error('Webhook secret không hợp lệ.', 401, 'INVALID_WEBHOOK_SECRET');
        }
        $body = kz_read_json_body();
        $saved = kz_mail_store_incoming($pdo, $body);
        kz_json(['ok' => true, 'item' => $saved], 201);
    }

    // Cloud Mail Inbox — strictly isolated per user (Owner sees all; Customer ONLY sees own prefix u{id}k*@domain)
    if (($route === '/tools/mail-inbox' && $method === 'GET') || ($route === '/tools/mail-generate' && $method === 'POST')) {
        $actor = kz_resolve_runner_user($pdo, $cfg);
        if (!$actor) {
            $actor = kz_require_auth($pdo, $cfg, $method === 'POST');
        }
        $ms = kz_user_mail_settings($pdo, $cfg, $actor);
        $domain = $ms['mail_domain'];

        if ($route === '/tools/mail-generate') {
            $body = kz_read_json_body();
            if ($ms['is_owner']) {
                $reqPrefix = preg_replace('/[^a-z0-9]/', '', strtolower((string) ($body['prefix'] ?? $ms['mail_prefix']))) ?: $ms['mail_prefix'];
                $prefixOut = substr($reqPrefix, 0, 12);
            } else {
                // Customers CANNOT spoof another user's prefix
                $prefixOut = $ms['mail_prefix'];
            }
            $address = $prefixOut . bin2hex(random_bytes(4)) . '@' . $domain;
            kz_json([
                'ok' => true,
                'address' => $address,
                'domain' => $domain,
                'prefix' => $prefixOut,
                'provider' => 'cloudflare-email-routing',
            ]);
        }

        $addr = trim((string) ($_GET['address'] ?? ''));
        $limit = (int) ($_GET['limit'] ?? 30);
        $requiredPrefix = $ms['is_owner'] ? '' : $ms['mail_prefix'];
        kz_json([
            'ok' => true,
            'domain' => $domain,
            'prefix' => $ms['mail_prefix'],
            'address' => $addr,
            'messages' => kz_mail_list_inbox($pdo, $addr, $limit, $requiredPrefix),
        ]);
    }

    // BM3 Vault — 100% isolated per user_id (accessed via per-user X-KZ-Runner-Key OR logged-in session)
    if (
        ($route === '/tools/bm-vault' && ($method === 'GET' || $method === 'POST')) ||
        ($route === '/tools/bm-vault/status' && $method === 'POST')
    ) {
        $actor = kz_resolve_runner_user($pdo, $cfg);
        if (!$actor) {
            $actor = kz_require_auth($pdo, $cfg, $method === 'POST');
        }
        $actorUid = (int) ($actor['user_id'] ?? $actor['id'] ?? 0);
        if ($actorUid <= 0) {
            kz_error('Không xác định được tài khoản sở hữu Kho BM.', 401, 'UNAUTHORIZED');
        }
        if ($route === '/tools/bm-vault' && $method === 'GET') {
            $status = trim((string) ($_GET['status'] ?? ''));
            $limitFilter = trim((string) ($_GET['limit_filter'] ?? ''));
            $limit = (int) ($_GET['limit'] ?? 200);
            kz_json(['ok' => true] + kz_bm_vault_list($pdo, $actorUid, $status, $limitFilter, $limit));
        }
        $body = kz_read_json_body();
        if ($route === '/tools/bm-vault/status') {
            $id = (int) ($body['id'] ?? 0);
            kz_json(['ok' => true, 'item' => kz_bm_vault_update($pdo, $actorUid, $id, $body)]);
        }
        kz_json(['ok' => true, 'item' => kz_bm_vault_save($pdo, $actorUid, $body)], 201);
    }

    // All routes below require authenticated active session
    $isMutating = in_array($method, ['POST', 'PUT', 'PATCH', 'DELETE'], true);
    $sess = kz_require_auth($pdo, $cfg, $isMutating);
    $userId = (int) $sess['user_id'];

    // ==================== OWNER-ONLY MULTI-USER ADMIN ROUTES ====================
    if ($route === '/admin/users' && $method === 'GET') {
        kz_require_owner($pdo, $cfg, false);
        $adminCfg = kz_get_admin_settings($pdo, $cfg);
        $rows = $pdo->query(
            'SELECT u.id, u.username, u.display_name, u.role, u.status, u.expires_at, u.max_sessions,
                    u.mail_mode, u.mail_domain, u.mail_prefix, u.notes, u.last_login_at, u.created_at,
                    (SELECT COUNT(*) FROM kz_bm_vault v WHERE v.user_id = u.id) AS vault_total,
                    (SELECT COUNT(*) FROM kz_bm_vault v WHERE v.user_id = u.id AND v.status = \'pending\' AND (v.creation_limit = \'3\' OR v.creation_limit LIKE \'3%\')) AS vault_bm3,
                    (SELECT COUNT(*) FROM kz_sessions s WHERE s.user_id = u.id AND s.expires_at > CURRENT_TIMESTAMP) AS active_sessions
             FROM kz_users u
             ORDER BY u.id ASC'
        )->fetchAll();
        $users = [];
        foreach ($rows as $r) {
            $ms = kz_user_mail_settings($pdo, $cfg, $r);
            $users[] = [
                'id' => (int) $r['id'],
                'username' => (string) $r['username'],
                'display_name' => (string) $r['display_name'],
                'role' => (string) $r['role'],
                'status' => (string) $r['status'],
                'is_expired' => kz_is_user_expired($r),
                'expires_at' => $r['expires_at'] ?: null,
                'max_sessions' => (int) $r['max_sessions'],
                'mail_mode' => $ms['mail_mode'],
                'mail_domain' => (string) $r['mail_domain'],
                'effective_mail_domain' => $ms['mail_domain'],
                'mail_prefix' => $ms['mail_prefix'],
                'notes' => (string) ($r['notes'] ?? ''),
                'last_login_at' => $r['last_login_at'] ?: null,
                'created_at' => (string) $r['created_at'],
                'vault_total' => (int) $r['vault_total'],
                'vault_bm3' => (int) $r['vault_bm3'],
                'active_sessions' => (int) $r['active_sessions'],
            ];
        }
        kz_json([
            'ok' => true,
            'users' => $users,
            'settings' => [
                'owner_mail_domain' => (string) ($cfg['mail_domain'] ?? 'kenzious.com'),
                'customer_mail_domain' => $adminCfg['customer_mail_domain'],
            ],
        ]);
    }

    if ($route === '/admin/users' && $method === 'POST') {
        kz_require_owner($pdo, $cfg, true);
        $body = kz_read_json_body();
        $username = strtolower(trim((string) ($body['username'] ?? '')));
        $password = (string) ($body['password'] ?? '');
        $displayName = mb_substr(trim((string) ($body['display_name'] ?? $username)), 0, 120);
        $mailMode = in_array((string) ($body['mail_mode'] ?? 'cloud'), ['cloud', 'mail_tm'], true) ? (string) $body['mail_mode'] : 'cloud';
        $mailDomain = strtolower(trim((string) ($body['mail_domain'] ?? '')));
        if ($mailDomain !== '' && !preg_match('/^[a-z0-9.-]+\.[a-z]{2,}$/', $mailDomain)) {
            kz_error('Domain mail riêng không hợp lệ (ví dụ: m.kenzious.com hoặc bmmail.xyz).', 422);
        }
        $maxSessions = max(1, min(10, (int) ($body['max_sessions'] ?? 1)));
        $days = isset($body['days']) ? (int) $body['days'] : 30;
        $expiresAt = null;
        if (!empty($body['expires_at'])) {
            $ts = strtotime((string) $body['expires_at']);
            if ($ts !== false) {
                $expiresAt = gmdate('Y-m-d H:i:s', $ts);
            }
        } elseif ($days > 0) {
            $expiresAt = gmdate('Y-m-d H:i:s', time() + $days * 86400);
        }
        $notes = mb_substr(trim((string) ($body['notes'] ?? '')), 0, 500);

        if (!preg_match('/^[a-z0-9._-]{3,32}$/', $username)) {
            kz_error('Tên đăng nhập phải từ 3–32 ký tự (a-z, 0-9, ., _, -).', 422);
        }
        if (strlen($password) < 6) {
            kz_error('Mật khẩu cần tối thiểu 6 ký tự.', 422);
        }
        $dup = $pdo->prepare('SELECT id FROM kz_users WHERE username = :u LIMIT 1');
        $dup->execute([':u' => $username]);
        if ($dup->fetch()) {
            kz_error('Tên đăng nhập đã tồn tại.', 409, 'USERNAME_EXISTS');
        }

        $hash = password_hash($password, PASSWORD_DEFAULT);
        $runnerKey = kz_generate_runner_key();
        $now = gmdate('Y-m-d H:i:s');
        $stmt = $pdo->prepare(
            "INSERT INTO kz_users
             (username, password_hash, display_name, role, status, expires_at, max_sessions, runner_api_key, mail_mode, mail_domain, mail_prefix, notes, created_at, updated_at)
             VALUES (:u, :p, :d, 'customer', 'active', :exp, :ms, :rk, :mm, :md, '', :notes, :now, :now2)"
        );
        $stmt->execute([
            ':u' => $username, ':p' => $hash, ':d' => $displayName,
            ':exp' => $expiresAt, ':ms' => $maxSessions, ':rk' => $runnerKey,
            ':mm' => $mailMode, ':md' => $mailDomain, ':notes' => $notes,
            ':now' => $now, ':now2' => $now,
        ]);
        $newId = (int) $pdo->lastInsertId();
        $prefixAssigned = 'u' . $newId . 'k';
        $pdo->prepare('UPDATE kz_users SET mail_prefix = :pref WHERE id = :id')
            ->execute([':pref' => $prefixAssigned, ':id' => $newId]);

        kz_json([
            'ok' => true,
            'user' => [
                'id' => $newId,
                'username' => $username,
                'display_name' => $displayName,
                'role' => 'customer',
                'status' => 'active',
                'expires_at' => $expiresAt,
                'max_sessions' => $maxSessions,
                'mail_mode' => $mailMode,
                'mail_domain' => $mailDomain,
                'mail_prefix' => $prefixAssigned,
            ],
        ], 201);
    }

    if ($route === '/admin/users/update' && $method === 'POST') {
        $ownerSess = kz_require_owner($pdo, $cfg, true);
        $body = kz_read_json_body();
        $targetId = (int) ($body['id'] ?? 0);
        $action = strtolower(trim((string) ($body['action'] ?? 'update')));
        if ($targetId <= 0) {
            kz_error('Thiếu ID tài khoản cần cập nhật.', 422);
        }
        $chk = $pdo->prepare('SELECT id, username, role, status, expires_at FROM kz_users WHERE id = :id LIMIT 1');
        $chk->execute([':id' => $targetId]);
        $target = $chk->fetch();
        if (!$target) {
            kz_error('Không tìm thấy tài khoản.', 404);
        }
        $now = gmdate('Y-m-d H:i:s');

        if ($action === 'delete') {
            if (($target['role'] ?? '') === 'owner' || $targetId === (int) $ownerSess['user_id']) {
                kz_error('Không thể xóa tài khoản Owner.', 400);
            }
            $pdo->prepare('DELETE FROM kz_sessions WHERE user_id = :id')->execute([':id' => $targetId]);
            $pdo->prepare('DELETE FROM kz_users WHERE id = :id')->execute([':id' => $targetId]);
            kz_json(['ok' => true, 'deleted' => $targetId]);
        }

        if ($action === 'rotate_key') {
            $newKey = kz_generate_runner_key();
            $pdo->prepare('UPDATE kz_users SET runner_api_key = :k, updated_at = :now WHERE id = :id')
                ->execute([':k' => $newKey, ':now' => $now, ':id' => $targetId]);
            if (($target['role'] ?? '') !== 'owner') {
                $pdo->prepare('DELETE FROM kz_sessions WHERE user_id = :id')->execute([':id' => $targetId]);
            }
            kz_json(['ok' => true, 'id' => $targetId, 'rotated' => true]);
        }

        $sets = ['updated_at = :now'];
        $params = [':now' => $now, ':id' => $targetId];
        $kickSessions = false;

        if (isset($body['display_name'])) {
            $sets[] = 'display_name = :dn';
            $params[':dn'] = mb_substr(trim((string) $body['display_name']), 0, 120);
        }
        if (isset($body['status']) && ($target['role'] ?? '') !== 'owner') {
            $st = in_array((string) $body['status'], ['active', 'disabled'], true) ? (string) $body['status'] : 'active';
            $sets[] = 'status = :st';
            $params[':st'] = $st;
            if ($st === 'disabled') {
                $kickSessions = true;
            }
        }
        if (isset($body['max_sessions'])) {
            $sets[] = 'max_sessions = :ms';
            $params[':ms'] = max(1, min(20, (int) $body['max_sessions']));
        }
        if (isset($body['mail_mode']) && in_array((string) $body['mail_mode'], ['cloud', 'mail_tm'], true)) {
            $sets[] = 'mail_mode = :mm';
            $params[':mm'] = (string) $body['mail_mode'];
        }
        if (array_key_exists('mail_domain', $body)) {
            $md = strtolower(trim((string) ($body['mail_domain'] ?? '')));
            if ($md !== '' && !preg_match('/^[a-z0-9.-]+\.[a-z]{2,}$/', $md)) {
                kz_error('Domain mail không hợp lệ.', 422);
            }
            $sets[] = 'mail_domain = :md';
            $params[':md'] = $md;
        }
        if (array_key_exists('notes', $body)) {
            $sets[] = 'notes = :notes';
            $params[':notes'] = mb_substr(trim((string) ($body['notes'] ?? '')), 0, 500);
        }
        if (isset($body['add_days']) && is_numeric($body['add_days'])) {
            $addDays = (int) $body['add_days'];
            if ($addDays === 0) {
                $sets[] = 'expires_at = NULL';
            } else {
                $baseTs = time();
                $curExp = trim((string) ($target['expires_at'] ?? ''));
                if ($curExp !== '') {
                    $curTs = strtotime($curExp . ' UTC');
                    if ($curTs !== false && $curTs > $baseTs) {
                        $baseTs = $curTs;
                    }
                }
                $sets[] = 'expires_at = :exp';
                $params[':exp'] = gmdate('Y-m-d H:i:s', $baseTs + $addDays * 86400);
            }
        } elseif (array_key_exists('expires_at', $body)) {
            $rawExp = trim((string) ($body['expires_at'] ?? ''));
            if ($rawExp === '') {
                $sets[] = 'expires_at = NULL';
            } else {
                $ts = strtotime($rawExp);
                if ($ts === false) {
                    kz_error('Định dạng ngày hết hạn không hợp lệ.', 422);
                }
                $sets[] = 'expires_at = :exp';
                $params[':exp'] = gmdate('Y-m-d H:i:s', $ts);
            }
        }
        if (!empty($body['new_password'])) {
            $newPass = (string) $body['new_password'];
            if (strlen($newPass) < 6) {
                kz_error('Mật khẩu mới cần tối thiểu 6 ký tự.', 422);
            }
            $sets[] = 'password_hash = :ph';
            $params[':ph'] = password_hash($newPass, PASSWORD_DEFAULT);
            $kickSessions = true;
        }

        $sql = 'UPDATE kz_users SET ' . implode(', ', $sets) . ' WHERE id = :id';
        $pdo->prepare($sql)->execute($params);
        if ($kickSessions && ($target['role'] ?? '') !== 'owner') {
            $pdo->prepare('DELETE FROM kz_sessions WHERE user_id = :id')->execute([':id' => $targetId]);
        }
        kz_json(['ok' => true, 'id' => $targetId, 'updated' => true]);
    }

    if ($route === '/admin/settings' && $method === 'POST') {
        $ownerSess = kz_require_owner($pdo, $cfg, true);
        $body = kz_read_json_body();
        $custDomain = strtolower(trim((string) ($body['customer_mail_domain'] ?? '')));
        if ($custDomain !== '' && !preg_match('/^[a-z0-9.-]+\.[a-z]{2,}$/', $custDomain)) {
            kz_error('Domain mail khách hàng không hợp lệ (ví dụ: m.kenzious.com hoặc bmmail.xyz).', 422);
        }
        $effective = $custDomain !== '' ? $custDomain : (string) ($cfg['mail_domain'] ?? 'kenzious.com');
        kz_put_bucket($pdo, (int) $ownerSess['user_id'], 'admin_settings', [
            'customer_mail_domain' => $effective,
            'updated_at' => gmdate('c'),
        ]);
        kz_json(['ok' => true, 'customer_mail_domain' => $effective]);
    }
    // ============================================================================

    // Sync buckets: /sync/{bucket} (already strictly scoped by $userId)
    if (preg_match('#^/sync/([a-z0-9_-]{1,48})$#i', $route, $m)) {
        $bucket = strtolower($m[1]);
        if ($method === 'GET') {
            kz_json(['ok' => true] + kz_get_bucket($pdo, $userId, $bucket));
        }
        if ($method === 'PUT' || $method === 'POST') {
            $body = kz_read_json_body();
            $res = kz_put_bucket($pdo, $userId, $bucket, $body['data'] ?? $body);
            kz_json(['ok' => true] + $res);
        }
    }

    // Pipelines CRUD
    if ($route === '/pipelines' && $method === 'GET') {
        $mod = isset($_GET['module']) ? (string) $_GET['module'] : null;
        kz_json(['ok' => true, 'items' => kz_list_pipelines($pdo, $userId, $mod)]);
    }
    if ($route === '/pipelines' && $method === 'POST') {
        $body = kz_read_json_body();
        kz_json(['ok' => true, 'item' => kz_save_pipeline($pdo, $userId, $body)], 201);
    }
    if (preg_match('#^/pipelines/([a-z0-9_-]{1,64})$#i', $route, $m) && $method === 'DELETE') {
        $pdo->prepare('DELETE FROM kz_pipelines WHERE id = :id AND user_id = :uid')
            ->execute([':id' => $m[1], ':uid' => $userId]);
        kz_json(['ok' => true, 'deleted' => $m[1]]);
    }

    // Run logs
    if ($route === '/logs' && $method === 'GET') {
        $limit = min(500, max(10, (int) ($_GET['limit'] ?? 100)));
        $stmt = $pdo->prepare(
            "SELECT id, run_id, module_key, utility_id, target_id, status, message, meta_json, duration_ms, created_at
             FROM kz_run_logs WHERE user_id = :uid ORDER BY id DESC LIMIT {$limit}"
        );
        $stmt->execute([':uid' => $userId]);
        kz_json(['ok' => true, 'items' => $stmt->fetchAll()]);
    }
    if ($route === '/logs/batch' && $method === 'POST') {
        $body = kz_read_json_body();
        $count = kz_append_logs($pdo, $userId, is_array($body['entries'] ?? null) ? $body['entries'] : []);
        kz_json(['ok' => true, 'inserted' => $count], 201);
    }

    // Auto-Pair config for authenticated WebApp -> Local CDP Worker (returns THIS user's personal isolated key & mail mode!)
    if ($route === '/tools/runner-config' && $method === 'GET') {
        $runnerKey = kz_ensure_user_runner_key($pdo, $cfg, $sess);
        $ms = kz_user_mail_settings($pdo, $cfg, $sess);
        $scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
        $host = (string) ($_SERVER['HTTP_HOST'] ?? 'v2.kenzious.com');
        kz_json([
            'ok' => true,
            'apiBase' => $scheme . '://' . $host . '/api/v1',
            'runnerApiKey' => $runnerKey,
            'mailMode' => $ms['mail_mode'],
            'mailDomain' => $ms['mail_domain'],
            'mailPrefix' => $ms['mail_prefix'],
            'username' => (string) $sess['username'],
            'role' => (string) $sess['role'],
            'expiresAt' => $sess['expires_at'] ?: null,
        ]);
    }

    // Utility helper: resolve numeric UID from FB URL
    if ($route === '/tools/resolve-uid' && $method === 'POST') {
        $body = kz_read_json_body();
        $input = trim((string) ($body['input'] ?? ''));
        if ($input === '') {
            kz_error('Vui lòng nhập đường dẫn hoặc username Facebook.', 422);
        }
        $uid = null;
        if (preg_match('/^\d{6,20}$/', $input)) {
            $uid = $input;
        } elseif (preg_match('/[?&]id=(\d{6,20})/', $input, $m)) {
            $uid = $m[1];
        } elseif (preg_match('#/(?:groups|pages|people/[^/]+)/(\d{6,20})#', $input, $m)) {
            $uid = $m[1];
        }
        kz_json([
            'ok' => true,
            'input' => $input,
            'uid' => $uid,
            'needs_extension_lookup' => $uid === null,
        ]);
    }

    // Real Disposable Temp Email (Mail.tm OTP inbox)
    if ($route === '/tools/temp-email' && $method === 'POST') {
        kz_json(['ok' => true] + kz_tool_create_temp_email());
    }
    if ($route === '/tools/temp-email/messages' && $method === 'POST') {
        $body = kz_read_json_body();
        $items = kz_tool_read_temp_messages(trim((string) ($body['token'] ?? '')));
        kz_json(['ok' => true, 'messages' => $items]);
    }
    if ($route === '/tools/tempmail-plus' && $method === 'POST') {
        $body = kz_read_json_body();
        $res = kz_tool_read_tempmail_plus(
            trim((string) ($body['email'] ?? '')),
            trim((string) ($body['epin'] ?? '')),
            (int) ($body['limit'] ?? 12)
        );
        kz_json(['ok' => true] + $res);
    }

    // Video Downloader metadata & direct stream extractor
    if ($route === '/tools/video-info' && $method === 'POST') {
        $body = kz_read_json_body();
        $info = kz_tool_resolve_video_url(trim((string) ($body['url'] ?? '')));
        kz_json(['ok' => true] + $info);
    }

    kz_error('Endpoint không tồn tại: ' . $route, 404, 'NOT_FOUND');
} catch (Throwable $e) {
    kz_error(
        ($cfg['app_env'] ?? 'production') === 'local' ? $e->getMessage() : 'Lỗi hệ thống nội bộ.',
        500,
        'INTERNAL_ERROR'
    );
}
