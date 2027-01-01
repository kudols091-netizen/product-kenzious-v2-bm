<?php
declare(strict_types=1);

function kz_get_bucket(PDO $pdo, int $userId, string $bucketKey): array
{
    $stmt = $pdo->prepare(
        'SELECT payload_json, revision, updated_at FROM kz_sync_buckets
         WHERE user_id = :uid AND bucket_key = :bk LIMIT 1'
    );
    $stmt->execute([':uid' => $userId, ':bk' => $bucketKey]);
    $row = $stmt->fetch();
    if (!$row) {
        return ['bucket' => $bucketKey, 'data' => null, 'revision' => 0, 'updated_at' => null];
    }
    return [
        'bucket' => $bucketKey,
        'data' => json_decode((string) $row['payload_json'], true),
        'revision' => (int) $row['revision'],
        'updated_at' => $row['updated_at'],
    ];
}

function kz_put_bucket(PDO $pdo, int $userId, string $bucketKey, mixed $data): array
{
    $json = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($json === false) {
        kz_error('Không thể mã hóa dữ liệu đồng bộ.', 400, 'ENCODE_ERROR');
    }

    $existing = kz_get_bucket($pdo, $userId, $bucketKey);
    $now = gmdate('Y-m-d H:i:s');
    if ($existing['revision'] === 0) {
        $stmt = $pdo->prepare(
            'INSERT INTO kz_sync_buckets (user_id, bucket_key, payload_json, revision, updated_at)
             VALUES (:uid, :bk, :payload, 1, :now)'
        );
        $stmt->execute([':uid' => $userId, ':bk' => $bucketKey, ':payload' => $json, ':now' => $now]);
        $rev = 1;
    } else {
        $rev = $existing['revision'] + 1;
        $stmt = $pdo->prepare(
            'UPDATE kz_sync_buckets SET payload_json = :payload, revision = :rev, updated_at = :now
             WHERE user_id = :uid AND bucket_key = :bk'
        );
        $stmt->execute([':payload' => $json, ':rev' => $rev, ':now' => $now, ':uid' => $userId, ':bk' => $bucketKey]);
    }

    return ['bucket' => $bucketKey, 'revision' => $rev, 'updated_at' => $now];
}

function kz_list_pipelines(PDO $pdo, int $userId, ?string $moduleKey = null): array
{
    if ($moduleKey !== null && $moduleKey !== '') {
        $stmt = $pdo->prepare(
            'SELECT id, module_key, name, config_json, steps_json, updated_at
             FROM kz_pipelines WHERE user_id = :uid AND module_key = :mk ORDER BY updated_at DESC'
        );
        $stmt->execute([':uid' => $userId, ':mk' => $moduleKey]);
    } else {
        $stmt = $pdo->prepare(
            'SELECT id, module_key, name, config_json, steps_json, updated_at
             FROM kz_pipelines WHERE user_id = :uid ORDER BY updated_at DESC'
        );
        $stmt->execute([':uid' => $userId]);
    }

    $items = [];
    foreach ($stmt->fetchAll() as $row) {
        $items[] = [
            'id' => $row['id'],
            'module_key' => $row['module_key'],
            'name' => $row['name'],
            'config' => json_decode((string) $row['config_json'], true) ?: [],
            'steps' => json_decode((string) $row['steps_json'], true) ?: [],
            'updated_at' => $row['updated_at'],
        ];
    }
    return $items;
}

function kz_save_pipeline(PDO $pdo, int $userId, array $body): array
{
    $id = trim((string) ($body['id'] ?? ''));
    if ($id === '') {
        $id = 'pl_' . bin2hex(random_bytes(8));
    }
    $moduleKey = preg_replace('/[^a-z0-9_-]/i', '', (string) ($body['module_key'] ?? 'clone'));
    $name = trim((string) ($body['name'] ?? 'Pipeline mới'));
    $configJson = json_encode($body['config'] ?? [], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $stepsJson = json_encode($body['steps'] ?? [], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $now = gmdate('Y-m-d H:i:s');

    $check = $pdo->prepare('SELECT id FROM kz_pipelines WHERE id = :id AND user_id = :uid LIMIT 1');
    $check->execute([':id' => $id, ':uid' => $userId]);
    if ($check->fetch()) {
        $stmt = $pdo->prepare(
            'UPDATE kz_pipelines SET module_key = :mk, name = :name, config_json = :cfg, steps_json = :steps, updated_at = :now
             WHERE id = :id AND user_id = :uid'
        );
        $stmt->execute([
            ':mk' => $moduleKey, ':name' => $name, ':cfg' => $configJson,
            ':steps' => $stepsJson, ':now' => $now, ':id' => $id, ':uid' => $userId,
        ]);
    } else {
        $stmt = $pdo->prepare(
            'INSERT INTO kz_pipelines (id, user_id, module_key, name, config_json, steps_json, created_at, updated_at)
             VALUES (:id, :uid, :mk, :name, :cfg, :steps, :now, :now)'
        );
        $stmt->execute([
            ':id' => $id, ':uid' => $userId, ':mk' => $moduleKey,
            ':name' => $name, ':cfg' => $configJson, ':steps' => $stepsJson, ':now' => $now,
        ]);
    }

    return ['id' => $id, 'module_key' => $moduleKey, 'name' => $name, 'updated_at' => $now];
}

function kz_append_logs(PDO $pdo, int $userId, array $entries): int
{
    $stmt = $pdo->prepare(
        'INSERT INTO kz_run_logs (user_id, run_id, module_key, utility_id, target_id, status, message, meta_json, duration_ms)
         VALUES (:uid, :run_id, :mk, :util, :target, :status, :msg, :meta, :dur)'
    );
    $inserted = 0;
    foreach ($entries as $item) {
        if (!is_array($item)) {
            continue;
        }
        $stmt->execute([
            ':uid' => $userId,
            ':run_id' => substr((string) ($item['run_id'] ?? 'local'), 0, 64),
            ':mk' => substr((string) ($item['module_key'] ?? 'clone'), 0, 32),
            ':util' => substr((string) ($item['utility_id'] ?? ''), 0, 80),
            ':target' => substr((string) ($item['target_id'] ?? ''), 0, 120),
            ':status' => in_array($item['status'] ?? 'success', ['running', 'success', 'warning', 'error', 'skipped'], true)
                ? $item['status'] : 'success',
            ':msg' => (string) ($item['message'] ?? ''),
            ':meta' => isset($item['meta']) ? json_encode($item['meta'], JSON_UNESCAPED_UNICODE) : null,
            ':dur' => max(0, (int) ($item['duration_ms'] ?? 0)),
        ]);
        $inserted++;
    }
    return $inserted;
}
