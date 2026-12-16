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
use Illuminate\Support\Facades\Storage;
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

    /**
     * Begin a chunked catalogue upload for files too large for a single request.
     */
    public function initChunkedUpload(Request $request, Tenant $tenant): JsonResponse
    {
        $this->assertCan($request, $tenant, 'catalogue.import');

        $data = $request->validate([
            'filename' => ['required', 'string', 'max:255'],
            'size' => ['required', 'integer', 'min:1', 'max:2147483648'],
            'partial_policy' => ['nullable', Rule::in(['partial', 'all_or_nothing'])],
            'chunk_size' => ['required', 'integer', 'min:1024', 'max:20971520'],
        ]);

        $extension = strtolower(pathinfo($data['filename'], PATHINFO_EXTENSION) ?: 'csv');
        if (! in_array($extension, ['csv', 'txt', 'xlsx'], true)) {
            return ApiResponse::error('UNSUPPORTED_FILE', 'Upload a CSV or XLSX file.', 422);
        }

        $uploadId = (string) Str::ulid();
        $directory = $this->chunkUploadDirectory($tenant, $uploadId);

        Storage::disk('local')->makeDirectory($directory);
        Storage::disk('local')->put("{$directory}/state.json", (string) json_encode([
            'original_name' => $data['filename'],
            'size' => (int) $data['size'],
            'chunk_size' => (int) $data['chunk_size'],
            'extension' => $extension,
            'partial_policy' => $data['partial_policy'] ?? 'partial',
            'tenant_id' => $tenant->id,
        ]));

        return ApiResponse::success([
            'upload_id' => $uploadId,
            'chunk_size' => (int) $data['chunk_size'],
        ], 201);
    }

    /**
     * Accept one chunk of a chunked upload.
     */
    public function storeChunk(Request $request, Tenant $tenant, string $uploadId): JsonResponse
    {
        $this->assertCan($request, $tenant, 'catalogue.import');

        $data = $request->validate([
            'index' => ['required', 'integer', 'min:0'],
            'chunk' => ['required', 'file', 'max:20480'],
        ]);

        $directory = $this->chunkUploadDirectory($tenant, $uploadId);
        $disk = Storage::disk('local');
        abort_unless($disk->exists("{$directory}/state.json"), 404);

        /** @var array{size: int, chunk_size: int, tenant_id: int}|null $state */
        $state = json_decode((string) $disk->get("{$directory}/state.json"), true);
        abort_if($state === null || (int) ($state['tenant_id'] ?? 0) !== $tenant->id, 404);

        // Bound the chunk index to the declared file size — otherwise a
        // caller could write unlimited part-* files and fill the disk.
        $totalChunks = (int) ceil(((int) $state['size']) / max(1, (int) $state['chunk_size']));
        abort_if((int) $data['index'] >= $totalChunks, 422, 'Chunk index exceeds the declared upload size.');

        $data['chunk']->storeAs("{$directory}/parts", 'part-'.(int) $data['index'], 'local');

        return ApiResponse::success(['received' => (int) $data['index']], 201);
    }

    /**
     * Assemble chunks into the import file and queue processing.
     */
    public function completeChunkedUpload(Request $request, Tenant $tenant, string $uploadId, AuditLogger $audit): JsonResponse
    {
        $this->assertCan($request, $tenant, 'catalogue.import');

        $directory = $this->chunkUploadDirectory($tenant, $uploadId);
        $disk = Storage::disk('local');
        abort_unless($disk->exists("{$directory}/state.json"), 404);

        /** @var array{original_name: string, size: int, chunk_size: int, extension: string, partial_policy: string, tenant_id: int}|null $state */
        $state = json_decode((string) $disk->get("{$directory}/state.json"), true);
        abort_if($state === null || (int) ($state['tenant_id'] ?? 0) !== $tenant->id, 404);

        $size = (int) $state['size'];
        $chunkSize = (int) $state['chunk_size'];
        $totalChunks = (int) ceil($size / $chunkSize);

        $parts = [];
        $receivedBytes = 0;
        for ($index = 0; $index < $totalChunks; $index++) {
            $path = "{$directory}/parts/part-{$index}";
            abort_unless($disk->exists($path), 422, "Chunk {$index} is missing — restart the upload.");
            $parts[] = $path;
            $receivedBytes += $disk->size($path);
        }

        if ($receivedBytes !== $size) {
            return ApiResponse::error(
                'UPLOAD_INCOMPLETE',
                'The uploaded chunks do not add up to the declared file size — restart the upload.',
                422,
            );
        }

        $storedName = (string) Str::ulid().'.'.$state['extension'];
        $finalPath = "catalogue-imports/{$tenant->id}/{$storedName}";

        $output = fopen($disk->path($finalPath), 'wb');
        abort_if($output === false, 500, 'The assembled file could not be written.');
        foreach ($parts as $part) {
            $input = fopen($disk->path($part), 'rb');
            if ($input !== false) {
                stream_copy_to_stream($input, $output);
                fclose($input);
            }
        }
        fclose($output);

        $disk->deleteDirectory($directory);

        $import = CatalogueImport::create([
            'tenant_id' => $tenant->id,
            'uploaded_by' => $request->user()->id,
            'original_name' => $state['original_name'],
            'path' => $finalPath,
            'disk' => 'local',
            'extension' => $state['extension'],
            'mime' => null,
            'size' => $size,
            'status' => 'queued',
            'partial_policy' => $state['partial_policy'],
        ]);

        ProcessCatalogueImport::dispatch($import->id);

        $audit->log('catalogue.import.uploaded', $import, null, null, [
            'file' => $import->original_name,
            'size' => $import->size,
            'chunked' => true,
        ], $tenant->id);

        return ApiResponse::success($this->payload($import), 202);
    }

    private function chunkUploadDirectory(Tenant $tenant, string $uploadId): string
    {
        return "catalogue-imports/{$tenant->id}/uploads/{$uploadId}";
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
            'generate_barcodes' => ['nullable', 'boolean'],
        ]);

        if (! in_array($catalogueImport->status, ['ready', 'failed'], true)) {
            return ApiResponse::error('IMPORT_NOT_READY', 'This import is not ready to commit.', 422);
        }

        if ($catalogueImport->partial_policy === 'all_or_nothing' && $catalogueImport->error_rows > 0) {
            return ApiResponse::error('IMPORT_HAS_ERRORS', 'This import is set to all-or-nothing and still has rows with errors.', 422);
        }

        $strategy = $data['duplicate_strategy'] ?? 'skip';
        $generateBarcodes = $data['generate_barcodes'] ?? false;

        $catalogueImport->forceFill(['status' => 'committing'])->save();

        CommitCatalogueImport::dispatch($catalogueImport->id, $request->user()->id, $strategy, $generateBarcodes);

        $audit->log('catalogue.import.commit_queued', $catalogueImport, null, null, [
            'duplicate_strategy' => $strategy,
            'generate_barcodes' => $generateBarcodes,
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
