<?php

namespace App\Jobs;

use App\Models\CatalogueImport;
use App\Services\Catalogue\CatalogueImportProcessor;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Queue\Middleware\WithoutOverlapping;

class ProcessCatalogueImport implements ShouldQueue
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
        return [new WithoutOverlapping("catalogue-import-{$this->importId}", 0, 3700)];
    }

    public function handle(CatalogueImportProcessor $processor): void
    {
        $import = CatalogueImport::withoutGlobalScopes()->find($this->importId);
        if ($import === null || $import->status !== 'queued') {
            return;
        }

        $processor->process($import);
    }

    public function failed(?\Throwable $exception): void
    {
        CatalogueImport::withoutGlobalScopes()
            ->whereKey($this->importId)
            ->update([
                'status' => 'failed',
                'error_message' => $exception?->getMessage() ?? 'The import could not be processed.',
                'updated_at' => now(),
            ]);
    }
}
