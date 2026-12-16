<?php

namespace App\Jobs;

use App\Models\DataImport;
use App\Services\Imports\DataImportProcessor;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Queue\Middleware\WithoutOverlapping;

class ProcessDataImport implements ShouldQueue
{
    use Queueable;

    public int $tries = 1;

    public int $timeout = 3600;

    public function __construct(public int $importId) {}

    /**
     * @return array<int, object>
     */
    public function middleware(): array
    {
        return [new WithoutOverlapping("data-import-{$this->importId}", 0, 3700)];
    }

    public function handle(DataImportProcessor $processor): void
    {
        $import = DataImport::withoutGlobalScopes()->find($this->importId);
        if ($import === null || $import->status !== 'queued') {
            return;
        }

        $processor->process($import);
    }

    public function failed(?\Throwable $exception): void
    {
        DataImport::withoutGlobalScopes()->whereKey($this->importId)
            ->where('status', 'queued')
            ->update([
                'status' => 'failed',
                'error_message' => $exception?->getMessage() ?? 'Processing failed.',
            ]);
    }
}
