<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * Moves audit log rows older than the retention window into the cold
 * audit_logs_archive table. Audit logs are never deleted — archiving
 * keeps the hot table small for fast admin queries while preserving the
 * full trail for compliance.
 */
final class AuditArchiveCommand extends Command
{
    protected $signature = 'audit:archive
        {--days= : Rows older than this many days are archived (default: config privacy.audit_archive_days)}
        {--chunk=1000 : Rows moved per transaction}
        {--dry-run : Report how many rows would be archived without moving them}';

    protected $description = 'Archive old audit log entries into audit_logs_archive (never deletes them).';

    public function handle(): int
    {
        $days = (int) ($this->option('days') ?: config('privacy.audit_archive_days', 365));
        $chunk = max(100, (int) $this->option('chunk'));
        $dryRun = (bool) $this->option('dry-run');
        $cutoff = now()->subDays($days);

        if ($dryRun) {
            $eligible = DB::table('audit_logs')->where('created_at', '<', $cutoff)->count();
            $this->info("{$eligible} audit log row(s) older than {$days} day(s) would be archived.");

            return self::SUCCESS;
        }

        $total = 0;
        do {
            $moved = DB::transaction(function () use ($cutoff, $chunk): int {
                $rows = DB::table('audit_logs')
                    ->where('created_at', '<', $cutoff)
                    ->orderBy('id')
                    ->limit($chunk)
                    ->get();

                if ($rows->isEmpty()) {
                    return 0;
                }

                $archivedAt = now();
                DB::table('audit_logs_archive')->insert(
                    $rows->map(fn (object $row): array => [
                        'uuid' => $row->uuid,
                        'tenant_id' => $row->tenant_id,
                        'user_id' => $row->user_id,
                        'action' => $row->action,
                        'subject_type' => $row->subject_type,
                        'subject_id' => $row->subject_id,
                        'reason' => $row->reason,
                        'before' => $row->before,
                        'after' => $row->after,
                        'request_id' => $row->request_id,
                        'ip' => $row->ip,
                        'created_at' => $row->created_at,
                        'archived_at' => $archivedAt,
                    ])->all(),
                );

                DB::table('audit_logs')->whereIn('id', $rows->pluck('id'))->delete();

                return $rows->count();
            });

            $total += $moved;
        } while ($moved === $chunk);

        $this->info("Archived {$total} audit log row(s) older than {$days} day(s) into audit_logs_archive.");

        return self::SUCCESS;
    }
}
