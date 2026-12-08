<?php

namespace App\Jobs;

use App\Models\CatalogueImport;
use App\Models\User;
use App\Services\Audit\AuditLogger;
use App\Services\Catalogue\CatalogueImportProcessor;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

class CommitCatalogueImport implements ShouldQueue
{
    use Queueable;

    public int $tries = 1;

    public int $timeout = 3600;

    public function __construct(
        public int $importId,
        public ?int $userId,
        public string $strategy,
    ) {}

    public function handle(CatalogueImportProcessor $processor): void
    {
        $import = CatalogueImport::withoutGlobalScopes()->find($this->importId);
        if ($import === null || $import->status === 'committed') {
            return;
        }

        $user = $this->userId !== null ? User::find($this->userId) : null;

        $version = $processor->commit($import, $this->strategy, $user);

        app(AuditLogger::class)->log('catalogue.import.committed', $import, null, null, [
            'version_number' => $version->version_number,
            'product_count' => $version->product_count,
            'source' => $import->original_name,
        ], $import->tenant_id, $this->userId);
    }

    public function failed(?\Throwable $exception): void
    {
        CatalogueImport::withoutGlobalScopes()
            ->whereKey($this->importId)
            ->where('status', 'committing')
            ->update([
                'status' => 'failed',
                'error_message' => $exception?->getMessage() ?? 'The import could not be committed.',
                'updated_at' => now(),
            ]);
    }
}
