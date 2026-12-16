<?php

namespace App\Jobs;

use App\Models\CatalogueImport;
use App\Models\User;
use App\Services\Audit\AuditLogger;
use App\Services\Catalogue\BarcodeGenerator;
use App\Services\Catalogue\CatalogueImportProcessor;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Queue\Middleware\WithoutOverlapping;

class CommitCatalogueImport implements ShouldQueue
{
    use Queueable;

    public int $tries = 1;

    public int $timeout = 3600;

    public function __construct(
        public int $importId,
        public ?int $userId,
        public string $strategy,
        public bool $generateBarcodes = false,
    ) {}

    /**
     * Long-running commits must never run twice concurrently: the database
     * queue re-offers reserved jobs after retry_after (90s), so the overlap
     * lock keeps duplicate cron workers from picking the same import up.
     *
     * @return array<int, object>
     */
    public function middleware(): array
    {
        return [new WithoutOverlapping("catalogue-import-{$this->importId}", 0, 3700)];
    }

    public function handle(CatalogueImportProcessor $processor): void
    {
        $import = CatalogueImport::withoutGlobalScopes()->find($this->importId);
        if ($import === null || ! in_array($import->status, ['ready', 'failed', 'committing'], true)) {
            return;
        }

        $user = $this->userId !== null ? User::find($this->userId) : null;

        $version = $processor->commit($import, $this->strategy, $user);

        if ($this->generateBarcodes) {
            $tenantId = $import->tenant_id;
            $generated = app(BarcodeGenerator::class)->generateForTenant($tenantId);
            app(AuditLogger::class)->log('catalogue.import.barcodes_generated', $import, null, null, [
                'generated' => $generated,
                'source' => $import->original_name,
            ], $tenantId, $this->userId);
        }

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
