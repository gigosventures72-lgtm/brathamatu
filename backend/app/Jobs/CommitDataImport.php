<?php

namespace App\Jobs;

use App\Models\DataImport;
use App\Models\User;
use App\Services\Imports\DataImportCommitter;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Queue\Middleware\WithoutOverlapping;

class CommitDataImport implements ShouldQueue
{
    use Queueable;

    public int $tries = 1;

    public int $timeout = 3600;

    public function __construct(public int $importId, public int $actorId, public string $strategy) {}

    /**
     * @return array<int, object>
     */
    public function middleware(): array
    {
        return [new WithoutOverlapping("data-import-{$this->importId}", 0, 3700)];
    }

    public function handle(DataImportCommitter $committer): void
    {
        $import = DataImport::withoutGlobalScopes()->find($this->importId);
        $actor = User::find($this->actorId);
        if ($import === null || $actor === null || $import->status !== 'committing') {
            return;
        }

        $committer->commit($import, $actor, $this->strategy);
    }

    public function failed(?\Throwable $exception): void
    {
        DataImport::withoutGlobalScopes()->whereKey($this->importId)
            ->where('status', 'committing')
            ->update([
                'status' => 'failed',
                'error_message' => $exception?->getMessage() ?? 'Commit failed.',
            ]);
    }
}
