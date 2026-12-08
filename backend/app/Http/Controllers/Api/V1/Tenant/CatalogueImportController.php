<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Api\V1\Tenant\Concerns\ChecksTenantAccess;
use App\Http\Controllers\Controller;
use App\Jobs\CommitCatalogueImport;
use App\Jobs\ProcessCatalogueImport;
use App\Models\CatalogueImport;
use App\Models\Tenant;
use App\Services\Audit\AuditLogger;
use App\Services\Catalogue\CatalogueImportProcessor;
use App\Services\Catalogue\CatalogueSpreadsheet;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

final class CatalogueImportController extends Controller
{
    use ChecksTenantAccess;

    public function index(Request $request, Tenant $tenant): JsonResponse
    {
        $this->assertCan($request, $tenant, 'catalogue.view');

        $imports = CatalogueImport::query()
            ->where('tenant_id', $tenant->id)
            ->latest('id')
            ->limit(30)
            ->get();

        return ApiResponse::success($imports->map(fn (CatalogueImport $import) => $this->payload($import))->values());
    }

    public function template(
        Request $request,
        Tenant $tenant,
        CatalogueSpreadsheet $spreadsheet,
    ): StreamedResponse {
        $this->assertCan($request, $tenant, 'catalogue.import');

        $path = $spreadsheet->createWorkbook(
            'Import Template',
            array_values(CatalogueImportProcessor::CANONICAL_FIELDS),
            $this->sampleRows(),
        );

        return $spreadsheet->download($path, 'catalogue-import-template.xlsx');
    }

    public function store(Request $request, Tenant $tenant, AuditLogger $audit): JsonResponse
    {
        $this->assertCan($request, $tenant, 'catalogue.import');

        $data = $request->validate([
            'file' => ['required', 'file', 'max:204800', 'mimes:csv,txt,xlsx'],
            'partial_policy' => ['nullable', Rule::in(['partial', 'all_or_nothing'])],
        ]);

        $file = $request->file('file');
        $extension = strtolower($file->getClientOriginalExtension() ?: 'csv');
        $storedName = (string) Str::ulid().'.'.$extension;
        $path = $file->storeAs("catalogue-imports/{$tenant->id}", $storedName, 'local');

        $import = CatalogueImport::create([
            'tenant_id' => $tenant->id,
            'uploaded_by' => $request->user()->id,
            'original_name' => $file->getClientOriginalName(),
            'path' => $path,
            'disk' => 'local',
            'extension' => $extension,
            'mime' => $file->getClientMimeType(),
            'size' => $file->getSize(),
            'status' => 'queued',
            'partial_policy' => $data['partial_policy'] ?? 'partial',
        ]);

        ProcessCatalogueImport::dispatch($import->id);

        $audit->log('catalogue.import.uploaded', $import, null, null, [
            'file' => $import->original_name,
            'size' => $import->size,
        ], $tenant->id);

        return ApiResponse::success($this->payload($import), 202);
    }

    public function show(Request $request, Tenant $tenant, CatalogueImport $catalogueImport, CatalogueImportProcessor $processor): JsonResponse
    {
        $this->assertCan($request, $tenant, 'catalogue.view');
        $this->assertBelongsToTenant($tenant, $catalogueImport);

        $preview = $processor->preview($catalogueImport, 20);

        return ApiResponse::success([
            ...$this->payload($catalogueImport),
            'headers' => $catalogueImport->headers ?? [],
            'mapping' => $preview['mapping'],
            'canonical_fields' => collect(CatalogueImportProcessor::CANONICAL_FIELDS)
                ->map(fn ($label, $field) => ['field' => $field, 'label' => $label])
                ->values()
                ->all(),
            'rows' => $preview['rows'],
        ]);
    }

    public function updateMapping(Request $request, Tenant $tenant, CatalogueImport $catalogueImport, CatalogueImportProcessor $processor): JsonResponse
    {
        $this->assertCan($request, $tenant, 'catalogue.import');
        $this->assertBelongsToTenant($tenant, $catalogueImport);

        if (in_array($catalogueImport->status, ['committed', 'processing'], true)) {
            return ApiResponse::error('IMPORT_LOCKED', 'This import can no longer be re-mapped.', 422);
        }

        $data = $request->validate([
            'mapping' => ['required', 'array'],
            'mapping.*' => ['nullable', 'string'],
        ]);

        foreach (['name', 'sku'] as $required) {
            if (empty($data['mapping'][$required])) {
                return ApiResponse::error('MAPPING_INCOMPLETE', 'Map product name and SKU before continuing.', 422, [
                    'mapping' => ["The {$required} column must be mapped."],
                ]);
            }
        }

        $import = $processor->revalidate($catalogueImport, array_filter($data['mapping'], fn ($value) => $value !== null && $value !== ''));

        return ApiResponse::success($this->payload($import));
    }

    public function commit(Request $request, Tenant $tenant, CatalogueImport $catalogueImport, AuditLogger $audit): JsonResponse
    {
        $this->assertCan($request, $tenant, 'catalogue.import');
        $this->assertBelongsToTenant($tenant, $catalogueImport);

        $data = $request->validate([
            'duplicate_strategy' => ['nullable', Rule::in(['skip', 'update'])],
        ]);

        if (! in_array($catalogueImport->status, ['ready', 'failed'], true)) {
            return ApiResponse::error('IMPORT_NOT_READY', 'This import is not ready to commit.', 422);
        }

        if ($catalogueImport->partial_policy === 'all_or_nothing' && $catalogueImport->error_rows > 0) {
            return ApiResponse::error('IMPORT_HAS_ERRORS', 'This import is set to all-or-nothing and still has rows with errors.', 422);
        }

        $strategy = $data['duplicate_strategy'] ?? 'skip';

        $catalogueImport->forceFill(['status' => 'committing'])->save();

        CommitCatalogueImport::dispatch($catalogueImport->id, $request->user()->id, $strategy);

        $audit->log('catalogue.import.commit_queued', $catalogueImport, null, null, [
            'duplicate_strategy' => $strategy,
            'total_rows' => $catalogueImport->total_rows,
        ], $tenant->id);

        return ApiResponse::success($this->payload($catalogueImport->fresh()), 202);
    }

    public function errors(Request $request, Tenant $tenant, CatalogueImport $catalogueImport, CatalogueImportProcessor $processor): Response
    {
        $this->assertCan($request, $tenant, 'catalogue.view');
        $this->assertBelongsToTenant($tenant, $catalogueImport);

        $csv = $processor->errorReport($catalogueImport);

        return response($csv, 200, [
            'Content-Type' => 'text/csv; charset=UTF-8',
            'Content-Disposition' => 'attachment; filename="catalogue-import-errors-'.$catalogueImport->uuid.'.csv"',
        ]);
    }

    /**
     * Example rows demonstrating every useful column, including descriptions.
     * Ordered to match CatalogueImportProcessor::CANONICAL_FIELDS.
     *
     * @return array<int, array<int, string>>
     */
    private function sampleRows(): array
    {
        return [
            [
                'Coca-Cola 500ml', '500ml bottle', 'SKU-1001', '5449000001008', 'ean13', 'Coca-Cola',
                'Beverages', 'Soft drinks',
                'Classic sparkling soft drink in a 500ml PET bottle. Refreshing cola flavour, individually wrapped for retail display.',
                'piece', 'carton', '24', 'quantity', 'active', 'SUP-001', '45.00', '60.00', '240',
            ],
            [
                'Soda Water 500ml', '500ml bottle', 'SKU-1002', '5449000001015', 'ean13', 'Generic',
                'Beverages', 'Soft drinks',
                'Plain carbonated water in a 500ml bottle. Unsweetened and unflavoured, suitable for mixing or direct consumption.',
                'piece', 'carton', '24', 'quantity', 'active', 'SUP-001', '38.00', '50.00', '180',
            ],
            [
                'White Sugar 1kg', '1kg pack', 'SKU-2001', '', '', 'Generic',
                'Groceries', 'Baking',
                'Refined white granulated sugar in a 1kg food-grade pack. Suitable for baking, beverages and general cooking.',
                'pack', 'carton', '12', 'quantity', 'active', 'SUP-002', '120.00', '150.00', '60',
            ],
            [
                'Bath Soap 175g', '', 'SKU-3001', '6001107012345', 'ean13', 'FreshCo',
                'Personal care', 'Soaps',
                'Moisturising bath soap bar, 175g. Gentle formula for daily bathing.',
                'piece', '', '', 'quantity', 'active', 'SUP-003', '85.00', '110.00', '48',
            ],
        ];
    }

    private function payload(CatalogueImport $import): array
    {
        return [
            'id' => $import->uuid,
            'original_name' => $import->original_name,
            'extension' => $import->extension,
            'size' => $import->size,
            'status' => $import->status,
            'partial_policy' => $import->partial_policy,
            'total_rows' => (int) ($import->total_rows ?? 0),
            'valid_rows' => (int) ($import->valid_rows ?? 0),
            'error_rows' => (int) ($import->error_rows ?? 0),
            'duplicate_rows' => (int) ($import->duplicate_rows ?? 0),
            'error_message' => $import->error_message,
            'committed_version_id' => $import->committedVersion?->uuid,
            'created_at' => $import->created_at?->toIso8601String(),
        ];
    }
}
