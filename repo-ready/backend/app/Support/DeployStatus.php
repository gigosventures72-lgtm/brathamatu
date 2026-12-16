<?php

namespace App\Support;

/**
 * Shared deploy-status flag. The deploy pipeline writes it via the
 * `deploy:status` artisan command; live clients poll the public
 * `/v1/deploy-status` endpoint and show a blocking "update in progress"
 * overlay until the flag returns to idle.
 */
final class DeployStatus
{
    private const FILE = 'deploy-status.json';

    private const DEFAULTS = [
        'state' => 'idle',
        'progress' => null,
        'message' => null,
        'started_at' => null,
        'updated_at' => null,
        'finished_at' => null,
    ];

    public static function path(): string
    {
        return storage_path('app/'.self::FILE);
    }

    /**
     * @return array{active: bool, state: string, progress: int|null, message: string|null, started_at: string|null, updated_at: string|null, finished_at: string|null}
     */
    public static function read(): array
    {
        $payload = self::DEFAULTS;

        if (is_file(self::path())) {
            $decoded = json_decode((string) file_get_contents(self::path()), true);
            if (is_array($decoded)) {
                $payload = array_merge($payload, array_intersect_key($decoded, self::DEFAULTS));
            }
        }

        return [
            'active' => $payload['state'] === 'deploying',
            ...$payload,
        ];
    }

    public static function write(string $state, ?int $progress, ?string $message): void
    {
        $now = now()->toIso8601String();
        $existing = self::read();

        $payload = [
            'state' => $state,
            'progress' => $progress,
            'message' => $message,
            'started_at' => $state === 'deploying'
                ? ($existing['started_at'] ?? $now)
                : $existing['started_at'],
            'updated_at' => $now,
            'finished_at' => $state === 'idle' ? $now : null,
        ];

        $tmp = self::path().'.tmp';
        file_put_contents($tmp, json_encode($payload, JSON_UNESCAPED_SLASHES));
        rename($tmp, self::path());
    }
}
