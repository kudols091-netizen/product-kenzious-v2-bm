<?php
declare(strict_types=1);

function kz_load_config(): array
{
    static $cfg = null;
    if ($cfg !== null) {
        return $cfg;
    }

    $base = require __DIR__ . '/../config.example.php';
    $localFile = __DIR__ . '/../config.php';
    if (is_file($localFile)) {
        $override = require $localFile;
        if (is_array($override)) {
            $base = array_merge($base, $override);
        }
    } else {
        // Local dev fallback when config.php hasn't been created yet
        $base['app_env'] = 'local';
        $base['db_driver'] = 'sqlite';
        $base['cookie_secure'] = false;
    }

    $cfg = $base;
    return $cfg;
}

function kz_send_cors_and_headers(array $cfg): void
{
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('Referrer-Policy: strict-origin-when-cross-origin');
    header('Cache-Control: no-store, no-cache, must-revalidate');

    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($origin !== '' && in_array($origin, $cfg['allowed_origins'] ?? [], true)) {
        header('Access-Control-Allow-Origin: ' . $origin);
        header('Vary: Origin');
        header('Access-Control-Allow-Credentials: true');
        header('Access-Control-Allow-Headers: Content-Type, X-KZ-CSRF, X-KZ-Runner-Key, Authorization');
        header('Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS');
    }

    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
        http_response_code(204);
        exit;
    }
}

function kz_json(array $payload, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function kz_error(string $message, int $status = 400, string $code = 'BAD_REQUEST'): never
{
    kz_json([
        'ok' => false,
        'error' => [
            'code' => $code,
            'message' => $message,
        ],
    ], $status);
}

function kz_read_json_body(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        return [];
    }
    $decoded = json_decode($raw, true);
    if (!is_array($decoded)) {
        kz_error('Payload JSON không hợp lệ.', 400, 'INVALID_JSON');
    }
    return $decoded;
}

function kz_client_ip(): string
{
    if (!empty($_SERVER['HTTP_CF_CONNECTING_IP'])) {
        return substr((string) $_SERVER['HTTP_CF_CONNECTING_IP'], 0, 64);
    }
    return substr((string) ($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1'), 0, 64);
}
