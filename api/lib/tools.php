<?php
declare(strict_types=1);

/**
 * Kenzious V2 — Server-Side Auxiliary Tools
 * 1. Real disposable email inbox via Mail.tm public REST API (create mailbox + read live OTP emails).
 * 2. Video metadata / direct download URL resolver (OpenGraph + optional yt-dlp if installed on VPS).
 */

function kz_http_json(string $url, string $method = 'GET', ?array $body = null, array $headers = []): array
{
    $hdrs = array_merge(['Accept: application/json'], $headers);
    $opts = [
        'http' => [
            'method' => $method,
            'timeout' => 15,
            'ignore_errors' => true,
            'header' => implode("\r\n", $hdrs),
        ],
    ];
    if ($body !== null) {
        $opts['http']['header'] .= "\r\nContent-Type: application/json";
        $opts['http']['content'] = json_encode($body, JSON_UNESCAPED_SLASHES);
    }
    $ctx = stream_context_create($opts);
    $raw = @file_get_contents($url, false, $ctx);
    if ($raw === false) {
        throw new RuntimeException('Không kết nối được tới dịch vụ bên ngoài.');
    }
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : ['raw' => $raw];
}

function kz_tool_create_temp_email(): array
{
    $domains = kz_http_json('https://api.mail.tm/domains?page=1');
    $list = $domains['hydra:member'] ?? [];
    if (empty($list) || empty($list[0]['domain'])) {
        throw new RuntimeException('Không lấy được tên miền hộp thư tạm từ Mail.tm.');
    }
    $domain = (string) $list[0]['domain'];
    $local = 'kz' . bin2hex(random_bytes(4));
    $address = $local . '@' . $domain;
    $password = bin2hex(random_bytes(8));

    $acc = kz_http_json('https://api.mail.tm/accounts', 'POST', [
        'address' => $address,
        'password' => $password,
    ]);
    if (empty($acc['id'])) {
        throw new RuntimeException('Không tạo được tài khoản hộp thư tạm.');
    }
    $tok = kz_http_json('https://api.mail.tm/token', 'POST', [
        'address' => $address,
        'password' => $password,
    ]);
    if (empty($tok['token'])) {
        throw new RuntimeException('Không lấy được token đọc hộp thư tạm.');
    }

    return [
        'address' => $address,
        'token' => (string) $tok['token'],
        'provider' => 'mail.tm',
    ];
}

function kz_tool_read_temp_messages(string $token): array
{
    if ($token === '') {
        throw new RuntimeException('Thiếu token hộp thư tạm.');
    }
    $res = kz_http_json('https://api.mail.tm/messages?page=1', 'GET', null, [
        'Authorization: Bearer ' . $token,
    ]);
    $items = [];
    foreach (($res['hydra:member'] ?? []) as $m) {
        $text = (string) ($m['intro'] ?? '');
        $otp = null;
        if (preg_match('/\b(\d{6,8})\b/', $text . ' ' . (string) ($m['subject'] ?? ''), $match)) {
            $otp = $match[1];
        }
        $items[] = [
            'id' => (string) ($m['id'] ?? ''),
            'from' => (string) ($m['from']['address'] ?? ''),
            'subject' => (string) ($m['subject'] ?? ''),
            'intro' => $text,
            'otp' => $otp,
            'created_at' => (string) ($m['createdAt'] ?? ''),
        ];
    }
    return $items;
}

function kz_tool_read_tempmail_plus(string $rawInput, string $epin = '', int $limit = 12): array
{
    $rawInput = trim($rawInput);
    $email = $rawInput;
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        if (preg_match('/[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}/i', $rawInput, $emMatch)) {
            $email = strtolower($emMatch[0]);
        }
    } else {
        $email = strtolower($email);
    }
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        throw new RuntimeException('Vui lòng dán địa chỉ email Tempmail.plus hợp lệ (ví dụ: 1186eqvqn7yq@mailto.plus hoặc nguyên dòng acc IG).');
    }

    $limit = max(1, min(20, $limit));
    $listUrl = 'https://tempmail.plus/api/mails?email=' . rawurlencode($email) . '&limit=' . $limit . '&epin=' . rawurlencode($epin);
    $list = kz_http_json($listUrl, 'GET', null, [
        'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0',
    ]);
    if (empty($list['result'])) {
        throw new RuntimeException('Tempmail.plus từ chối đọc hộp thư này (có thể sai mã PIN epin hoặc tên miền không thuộc hệ tempmail.plus).');
    }

    $messages = [];
    $rawList = is_array($list['mail_list'] ?? null) ? array_slice($list['mail_list'], 0, 10) : [];
    foreach ($rawList as $m) {
        $mailId = (string) ($m['mail_id'] ?? '');
        $subject = (string) ($m['subject'] ?? '');
        $from = (string) ($m['from_mail'] ?? '');
        $time = (string) ($m['time'] ?? '');
        $body = '';
        if ($mailId !== '') {
            try {
                $detailUrl = 'https://tempmail.plus/api/mails/' . rawurlencode($mailId) . '?email=' . rawurlencode($email) . '&epin=' . rawurlencode($epin);
                $detail = kz_http_json($detailUrl, 'GET', null, [
                    'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0',
                ]);
                $body = (string) ($detail['text'] ?? $detail['html'] ?? '');
                if (!empty($detail['subject'])) {
                    $subject = (string) $detail['subject'];
                }
            } catch (Throwable $e) {
                $body = '';
            }
        }

        $parsed = kz_mail_extract_otp_and_invite($subject, $body);
        $otp = $parsed['otp_code'];
        // Avoid misidentifying 6-digit IG username suffix in "You're back on Instagram, user.927817" as an OTP
        if (preg_match('/you.?re back on instagram|two-factor authentication is on|welcome to instagram/iu', $subject)) {
            $otp = null;
        }

        $messages[] = [
            'id' => $mailId,
            'from' => $from,
            'subject' => $subject,
            'otp_code' => $otp,
            'invite_url' => $parsed['invite_url'],
            'text_preview' => $parsed['text_preview'],
            'received_at' => $time,
        ];
    }

    return [
        'email' => $email,
        'count' => (int) ($list['count'] ?? count($messages)),
        'messages' => $messages,
    ];
}

function kz_tool_resolve_video_url(string $url): array
{
    if (!preg_match('#^https?://#i', $url)) {
        throw new RuntimeException('URL video phải bắt đầu bằng http:// hoặc https://.');
    }

    // Attempt OpenGraph metadata extraction safely
    $ctx = stream_context_create([
        'http' => [
            'method' => 'GET',
            'timeout' => 12,
            'header' => "User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0\r\nAccept-Language: en-US,en;q=0.9\r\n",
        ],
    ]);
    $html = @file_get_contents($url, false, $ctx);
    $title = 'video';
    $directUrl = null;
    if (is_string($html)) {
        if (preg_match('/<title[^>]*>(.*?)<\/title>/is', $html, $m)) {
            $title = html_entity_decode(trim($m[1]), ENT_QUOTES | ENT_HTML5, 'UTF-8');
        }
        if (preg_match('/property=["\']og:video(?::url)?["\'][^>]*content=["\']([^"\']+)["\']/i', $html, $m)) {
            $directUrl = html_entity_decode($m[1], ENT_QUOTES | ENT_HTML5, 'UTF-8');
        } elseif (preg_match('/"playable_url_quality_hd":"([^"]+)"/', $html, $m)) {
            $directUrl = str_replace('\/', '/', $m[1]);
        }
    }

    return [
        'source_url' => $url,
        'title' => $title,
        'direct_url' => $directUrl,
        'found' => $directUrl !== null,
    ];
}

function kz_mail_extract_otp_and_invite(string $subject, string $body): array
{
    $decoded = html_entity_decode($body, ENT_QUOTES | ENT_HTML5, 'UTF-8');
    $inviteUrl = null;
    if (preg_match_all('#https?://(?:business\.facebook\.com|www\.facebook\.com|fb\.me)/[^\s"\'<>)\]]+#i', $decoded, $matches)) {
        foreach ($matches[0] as $u) {
            $clean = rtrim(str_replace('&amp;', '&', $u), '.,;');
            if (preg_match('#/invitation/|fb\.me/|business_invitation|invite_token|token=#i', $clean)) {
                $inviteUrl = $clean;
                break;
            }
        }
    }

    $otp = null;
    $plain = trim(preg_replace('/\s+/', ' ', strip_tags($decoded)) ?? '');
    $hay = $subject . ' ' . $plain;
    if (preg_match('/(?:code|mã|xác minh|confirmation|security|otp)[^0-9]{0,40}\b(\d{6,8})\b/iu', $hay, $m)) {
        $otp = $m[1];
    } elseif (preg_match('/\b(\d{6})\b/', $hay, $m)) {
        $otp = $m[1];
    }

    return [
        'invite_url' => $inviteUrl,
        'otp_code' => $otp,
        'text_preview' => mb_substr($plain, 0, 1200),
    ];
}

function kz_mail_store_incoming(PDO $pdo, array $payload): array
{
    $to = strtolower(trim((string) ($payload['to'] ?? '')));
    $from = trim((string) ($payload['from'] ?? ''));
    $subject = mb_substr(trim((string) ($payload['subject'] ?? '')), 0, 500);
    $rawText = (string) ($payload['text'] ?? $payload['body'] ?? '');
    if ($to === '' || !str_contains($to, '@')) {
        throw new RuntimeException('Thiếu địa chỉ người nhận hợp lệ.');
    }

    $extracted = kz_mail_extract_otp_and_invite($subject, $rawText);
    $otp = !empty($payload['otp_code']) ? substr(trim((string) $payload['otp_code']), 0, 32) : $extracted['otp_code'];
    $invite = !empty($payload['invite_url']) ? trim((string) $payload['invite_url']) : $extracted['invite_url'];
    $preview = !empty($payload['text_preview'])
        ? mb_substr(trim((string) $payload['text_preview']), 0, 1200)
        : $extracted['text_preview'];

    $stmt = $pdo->prepare(
        'INSERT INTO kz_mail_inbox (to_address, from_address, subject, otp_code, invite_url, text_preview, received_at)
         VALUES (:to, :from, :subj, :otp, :inv, :prev, :now)'
    );
    $now = gmdate('Y-m-d H:i:s');
    $stmt->execute([
        ':to' => $to,
        ':from' => mb_substr($from, 0, 255),
        ':subj' => $subject,
        ':otp' => $otp,
        ':inv' => $invite,
        ':prev' => $preview,
        ':now' => $now,
    ]);
    $id = (int) $pdo->lastInsertId();

    // Keep table lean (delete entries older than 7 days)
    try {
        $cutoff = gmdate('Y-m-d H:i:s', time() - 7 * 86400);
        $pdo->prepare('DELETE FROM kz_mail_inbox WHERE received_at < :cutoff')->execute([':cutoff' => $cutoff]);
    } catch (Throwable) {
        // non-fatal cleanup
    }

    return [
        'id' => $id,
        'to_address' => $to,
        'from_address' => $from,
        'subject' => $subject,
        'otp_code' => $otp,
        'invite_url' => $invite,
        'received_at' => $now,
    ];
}

function kz_mail_list_inbox(PDO $pdo, string $address = '', int $limit = 30, string $requiredPrefix = ''): array
{
    $limit = max(1, min(100, $limit));
    $addr = strtolower(trim($address));
    $reqPrefix = strtolower(trim($requiredPrefix));

    if ($reqPrefix !== '') {
        if ($addr !== '') {
            if (!str_starts_with($addr, $reqPrefix)) {
                return [];
            }
            $stmt = $pdo->prepare(
                "SELECT id, to_address, from_address, subject, otp_code, invite_url, text_preview, received_at
                 FROM kz_mail_inbox WHERE to_address = :to ORDER BY id DESC LIMIT {$limit}"
            );
            $stmt->execute([':to' => $addr]);
            return $stmt->fetchAll();
        }
        $stmt = $pdo->prepare(
            "SELECT id, to_address, from_address, subject, otp_code, invite_url, text_preview, received_at
             FROM kz_mail_inbox WHERE to_address LIKE :pref ORDER BY id DESC LIMIT {$limit}"
        );
        $stmt->execute([':pref' => $reqPrefix . '%']);
        return $stmt->fetchAll();
    }

    if ($addr !== '') {
        $stmt = $pdo->prepare(
            "SELECT id, to_address, from_address, subject, otp_code, invite_url, text_preview, received_at
             FROM kz_mail_inbox WHERE to_address = :to ORDER BY id DESC LIMIT {$limit}"
        );
        $stmt->execute([':to' => $addr]);
        return $stmt->fetchAll();
    }

    $stmt = $pdo->query(
        "SELECT id, to_address, from_address, subject, otp_code, invite_url, text_preview, received_at
         FROM kz_mail_inbox ORDER BY id DESC LIMIT {$limit}"
    );
    return $stmt ? $stmt->fetchAll() : [];
}

function kz_bm_vault_save(PDO $pdo, int $userId, array $payload): array
{
    $bmId = trim((string) ($payload['bm_id'] ?? ''));
    $inviteUrl = trim((string) ($payload['invite_url'] ?? ''));
    if ($bmId === '' || $inviteUrl === '') {
        throw new RuntimeException('Thiếu bm_id hoặc invite_url để lưu vào Kho BM3.');
    }
    $bmName = mb_substr(trim((string) ($payload['bm_name'] ?? $bmId)), 0, 255);
    $creationLimit = mb_substr(trim((string) ($payload['creation_limit'] ?? '')), 0, 32);
    $adAccountId = mb_substr(trim((string) ($payload['ad_account_id'] ?? '')), 0, 64);
    $sourceType = mb_substr(trim((string) ($payload['source_type'] ?? 'ig_reg_bm3')), 0, 32);
    $sourceLabel = mb_substr(trim((string) ($payload['source_label'] ?? '')), 0, 255);
    $inviteEmail = strtolower(mb_substr(trim((string) ($payload['invite_email'] ?? '')), 0, 255));
    $mailToken = isset($payload['mail_token']) ? trim((string) $payload['mail_token']) : null;
    if ($mailToken === '') {
        $mailToken = null;
    }
    $rawStatus = (string) ($payload['status'] ?? 'pending');
    $status = in_array($rawStatus, ['pending', 'claimed', 'expired'], true) ? $rawStatus : 'pending';
    $claimedByVia = mb_substr(trim((string) ($payload['claimed_by_via'] ?? '')), 0, 128);
    $notes = mb_substr(trim((string) ($payload['notes'] ?? '')), 0, 500);
    $now = gmdate('Y-m-d H:i:s');

    // Upsert strictly within the owning user's vault
    if ($inviteEmail !== '') {
        $chk = $pdo->prepare('SELECT id FROM kz_bm_vault WHERE user_id = :uid AND bm_id = :bm AND invite_email = :em LIMIT 1');
        $chk->execute([':uid' => $userId, ':bm' => $bmId, ':em' => $inviteEmail]);
        $existing = $chk->fetch();
        if ($existing && !empty($existing['id'])) {
            $upd = $pdo->prepare(
                'UPDATE kz_bm_vault
                 SET bm_name = :name, creation_limit = :lim, ad_account_id = :act, invite_url = :url,
                     mail_token = COALESCE(:mtok, mail_token),
                     status = :st, claimed_by_via = :via, notes = :notes, updated_at = :now
                 WHERE id = :id AND user_id = :uid'
            );
            $upd->execute([
                ':name' => $bmName,
                ':lim' => $creationLimit,
                ':act' => $adAccountId,
                ':url' => $inviteUrl,
                ':mtok' => $mailToken,
                ':st' => $status,
                ':via' => $claimedByVia,
                ':notes' => $notes,
                ':now' => $now,
                ':id' => (int) $existing['id'],
                ':uid' => $userId,
            ]);
            return [
                'id' => (int) $existing['id'],
                'user_id' => $userId,
                'bm_id' => $bmId,
                'bm_name' => $bmName,
                'creation_limit' => $creationLimit,
                'ad_account_id' => $adAccountId,
                'invite_email' => $inviteEmail,
                'invite_url' => $inviteUrl,
                'status' => $status,
                'claimed_by_via' => $claimedByVia,
                'updated' => true,
            ];
        }
    }

    $stmt = $pdo->prepare(
        'INSERT INTO kz_bm_vault
         (user_id, bm_id, bm_name, creation_limit, ad_account_id, source_type, source_label, invite_email, invite_url, mail_token, status, claimed_by_via, notes, created_at, updated_at)
         VALUES (:uid, :bm, :name, :lim, :act, :stype, :slabel, :em, :url, :mtok, :st, :via, :notes, :now, :now2)'
    );
    $stmt->execute([
        ':uid' => $userId,
        ':bm' => $bmId,
        ':name' => $bmName,
        ':lim' => $creationLimit,
        ':act' => $adAccountId,
        ':stype' => $sourceType,
        ':slabel' => $sourceLabel,
        ':em' => $inviteEmail,
        ':url' => $inviteUrl,
        ':mtok' => $mailToken,
        ':st' => $status,
        ':via' => $claimedByVia,
        ':notes' => $notes,
        ':now' => $now,
        ':now2' => $now,
    ]);

    return [
        'id' => (int) $pdo->lastInsertId(),
        'user_id' => $userId,
        'bm_id' => $bmId,
        'bm_name' => $bmName,
        'creation_limit' => $creationLimit,
        'ad_account_id' => $adAccountId,
        'source_type' => $sourceType,
        'source_label' => $sourceLabel,
        'invite_email' => $inviteEmail,
        'invite_url' => $inviteUrl,
        'status' => $status,
        'claimed_by_via' => $claimedByVia,
        'created_at' => $now,
    ];
}

function kz_bm_vault_list(PDO $pdo, int $userId, string $status = '', string $limitFilter = '', int $limit = 200): array
{
    $limit = max(1, min(500, $limit));
    $where = ['user_id = :uid'];
    $params = [':uid' => $userId];
    if (in_array($status, ['pending', 'claimed', 'expired'], true)) {
        $where[] = 'status = :st';
        $params[':st'] = $status;
    }
    if ($limitFilter === 'bm3') {
        $where[] = "(creation_limit = '3' OR creation_limit LIKE '3%' OR creation_limit IN ('4','5','6','7','8','9','10','20','50','80','100','250','350'))";
    } elseif ($limitFilter === 'bm1') {
        $where[] = "creation_limit = '1'";
    }
    $sql = 'SELECT id, bm_id, bm_name, creation_limit, ad_account_id, source_type, source_label, invite_email, invite_url, mail_token, status, claimed_by_via, notes, created_at, updated_at FROM kz_bm_vault WHERE ' . implode(' AND ', $where) . " ORDER BY id DESC LIMIT {$limit}";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $items = $stmt->fetchAll();

    // Compute live summary stats strictly scoped to this user
    $stats = ['total' => 0, 'pending' => 0, 'claimed' => 0, 'bm3_pending' => 0];
    $statStmt = $pdo->prepare('SELECT status, creation_limit FROM kz_bm_vault WHERE user_id = :uid');
    $statStmt->execute([':uid' => $userId]);
    foreach ($statStmt->fetchAll() as $r) {
        $stats['total']++;
        $st = (string) ($r['status'] ?? '');
        $lim = trim((string) ($r['creation_limit'] ?? ''));
        if ($st === 'pending') {
            $stats['pending']++;
            if (is_numeric($lim) && (int) $lim >= 3) {
                $stats['bm3_pending']++;
            }
        } elseif ($st === 'claimed') {
            $stats['claimed']++;
        }
    }

    return ['items' => $items, 'stats' => $stats];
}

function kz_bm_vault_update(PDO $pdo, int $userId, int $id, array $payload): array
{
    if ($id <= 0) {
        throw new RuntimeException('ID bản ghi Kho BM3 không hợp lệ.');
    }
    $action = strtolower(trim((string) ($payload['action'] ?? 'update')));
    if ($action === 'delete') {
        $pdo->prepare('DELETE FROM kz_bm_vault WHERE id = :id AND user_id = :uid')->execute([':id' => $id, ':uid' => $userId]);
        return ['id' => $id, 'deleted' => true];
    }
    $rawStatus = (string) ($payload['status'] ?? 'claimed');
    $status = in_array($rawStatus, ['pending', 'claimed', 'expired'], true) ? $rawStatus : 'claimed';
    $claimedByVia = mb_substr(trim((string) ($payload['claimed_by_via'] ?? '')), 0, 128);
    $notes = isset($payload['notes']) ? mb_substr(trim((string) $payload['notes']), 0, 500) : null;
    $now = gmdate('Y-m-d H:i:s');

    if ($notes !== null) {
        $stmt = $pdo->prepare(
            'UPDATE kz_bm_vault SET status = :st, claimed_by_via = :via, notes = :notes, updated_at = :now WHERE id = :id AND user_id = :uid'
        );
        $stmt->execute([':st' => $status, ':via' => $claimedByVia, ':notes' => $notes, ':now' => $now, ':id' => $id, ':uid' => $userId]);
    } else {
        $stmt = $pdo->prepare(
            'UPDATE kz_bm_vault SET status = :st, claimed_by_via = :via, updated_at = :now WHERE id = :id AND user_id = :uid'
        );
        $stmt->execute([':st' => $status, ':via' => $claimedByVia, ':now' => $now, ':id' => $id, ':uid' => $userId]);
    }
    return ['id' => $id, 'status' => $status, 'claimed_by_via' => $claimedByVia, 'updated_at' => $now];
}
