<?php
declare(strict_types=1);

require_once __DIR__ . '/../lib/bootstrap.php';
require_once __DIR__ . '/../lib/db.php';
require_once __DIR__ . '/../lib/auth.php';
require_once __DIR__ . '/../lib/storage.php';

$tmpDb = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'kz_v2_smoke_' . bin2hex(random_bytes(4)) . '.sqlite';
$cfg = [
    'db_driver' => 'sqlite',
    'sqlite_path' => $tmpDb,
    'cookie_secure' => false,
];

try {
    $pdo = kz_db($cfg);
    if (kz_has_any_owner($pdo) !== false) {
        throw new RuntimeException('Expected empty owner table initially.');
    }

    $pdo->prepare('INSERT INTO kz_users (username, password_hash, display_name, role) VALUES (:u, :p, :d, :r)')
        ->execute([
            ':u' => 'owner',
            ':p' => password_hash('secret123', PASSWORD_DEFAULT),
            ':d' => 'Kenzious Owner',
            ':r' => 'owner',
        ]);
    $uid = (int) $pdo->lastInsertId();
    if (!kz_has_any_owner($pdo)) {
        throw new RuntimeException('Expected owner to exist after insert.');
    }

    $put1 = kz_put_bucket($pdo, $uid, 'clones', [['id' => 'ig_1', 'platform' => 'instagram']]);
    if ($put1['revision'] !== 1) {
        throw new RuntimeException('Expected revision 1.');
    }
    $put2 = kz_put_bucket($pdo, $uid, 'clones', [['id' => 'ig_1'], ['id' => 'ig_2']]);
    if ($put2['revision'] !== 2) {
        throw new RuntimeException('Expected revision 2.');
    }
    $got = kz_get_bucket($pdo, $uid, 'clones');
    if (count($got['data']) !== 2) {
        throw new RuntimeException('Expected 2 synced clone records.');
    }

    kz_save_pipeline($pdo, $uid, [
        'module_key' => 'clone',
        'name' => 'IG Infinite Loop',
        'config' => ['concurrency' => 2, 'delaySec' => 5],
        'steps' => [['utilityId' => 'clone_ig_infinite_ads', 'enabled' => true]],
    ]);
    $pipelines = kz_list_pipelines($pdo, $uid, 'clone');
    if (count($pipelines) !== 1 || $pipelines[0]['name'] !== 'IG Infinite Loop') {
        throw new RuntimeException('Pipeline persistence check failed.');
    }

    $inserted = kz_append_logs($pdo, $uid, [
        [
            'run_id' => 'run_smoke',
            'module_key' => 'clone',
            'utility_id' => 'clone_ig_process',
            'target_id' => 'ig_1',
            'status' => 'success',
            'message' => 'Load Ads OK',
            'duration_ms' => 145,
        ],
    ]);
    if ($inserted !== 1) {
        throw new RuntimeException('Expected 1 inserted log.');
    }

    echo "PHP_BACKEND_SMOKE_OK (users/sync/pipelines/logs verified)\n";
} finally {
    $pdo = null;
    if (is_file($tmpDb)) {
        @unlink($tmpDb);
    }
}
