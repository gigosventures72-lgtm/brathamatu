<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Api\V1\Tenant\Concerns\ChecksTenantAccess;
use App\Http\Controllers\Controller;
use App\Jobs\CommitDataImport;
use App\Jobs\ProcessDataImport;
use App\Models\DataImport;
use App\Models\Tenant;
use App\Services\Audit\AuditLogger;
use App\Services\Catalogue\CatalogueSpreadsheet;
use App\Services\Imports\DataImportProcessor;
use App\Services\Imports\ImportTypeRegistry;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

final class DataImportController extends Controller
{
    use ChecksTenantAccess;

    public function __construct(private readonly ImportTypeRegistry $types) {}

    /**
     * Import types this user is allowed to run, with their field definitions.
     */
    public function types(Request $request, Tenant $tenant): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, $this->allPermissions());

        $allowed = collect($this->types->types())
            ->filter(fn (array $definition): bool => $request->user()->hasPermission($definition['permission'], $tenant->id))
            ->map(fn (array $definition, string $type): array => [
                'type' => $type,
                'label' => $definition['label'],
                'description' => $definition['description'],
                'fields' => collect($definition['fields'])
                    ->map(fn (array $spec, string $field): array => [
                        'field' => $field,
                        'label' => $spec['label'],
                        'required' => (bool) ($spec['required'] ?? false),
                    ])
                    ->values()
                    ->all(),
            ])
            ->values()
            ->all();

        return ApiResponse::success($allowed);
    }

    public function template(
        Request $request,
        Tenant $tenant,
        string $type,
        CatalogueSpreadsheet $spreadsheet,
    ): StreamedResponse {
        $definition = $this->definitionOrFail($type);
        $this->assertCan($request, $tenant, $definition['permission']);

        $path = $spreadsheet->createWorkbook(
            ucfirst(str_replace('_', ' ', $type)).' Import Template',
            array_map(fn (array $spec): string => $spec['label'], $definition['fields']),
            $definition['samples'],
        );

        return $spreadsheet->download($path, "{$type}-import-template.xlsx");
    }

    public function index(Request $request, Tenant $tenant): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, $this->allPermissions());

        $imports = DataImport::query()
            ->where('tenant_id', $tenant->id)
            ->whereIn('type', $this->permittedTypes($request, $tenant))
            ->latest('id')
            ->limit(30)
            ->get();

        return ApiResponse::success($imports->map(fn (DataImport $import) => $this->payload($import))->values());
    }

    public function store(Request $request, Tenant $tenant, AuditLogger $audit): JsonResponse
    {
        $data = $request->validate([
            'type' => ['required', 'string', Rule::in(array_keys($this->types->types()))],
            'file' => ['required', 'file', 'max:204800', 'mimes:csv,txt,xlsx'],
            'partial_policy' => ['nullable', Rule::in(['partial', 'all_or_nothing'])],
        ]);

        $definition = $this->definitionOrFail($data['type']);
        $this->assertCan($request, $tenant, $definition['permission']);

        $file = $request->file('file');
        $extension = strtolower($file->getClientOriginalExtension() ?: 'csv');
        $storedName = (string) Str::ulid().'.'.$extension;
        $path = $file->storeAs("data-imports/{$tenant->id}", $storedName, 'local');

        $import = DataImport::create([
            'tenant_id' => $tenant->id,
            'type' => $data['type'],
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

        ProcessDataImport::dispatch($import->id);

        $audit->log('data_import.uploaded', $import, null, null, [
            'type' => $import->type,
            'file' => $import->original_name,
            'size' => $import->size,
        ], $tenant->id);

        return ApiResponse::success($this->payload($import), 202);
    }

    public function show(Request $request, Tenant $tenant, DataImport $dataImport, DataImportProcessor $processor): JsonResponse
    {
        $this->assertImportAccess($request, $tenant, $dataImport);

        $preview = $processor->preview($dataImport);

        return ApiResponse::success([
            ...$this->payload($dataImport),
            'type_label' => $this->definitionOrFail($dataImport->type)['label'],
            'headers' => $dataImport->headers ?? [],
            'mapping' => $preview['mapping'],
            'canonical_fields' => $preview['canonical_fields'],
            'rows' => $preview['rows'],
        ]);
    }

    public function updateMapping(Request $request, Tenant $tenant, DataImport $dataImport, DataImportProcessor $processor): JsonResponse
    {
        $this->assertImportAccess($request, $tenant, $dataImport, true);

        $data = $request->validate([
            'mapping' => ['required', 'array'],
            'mapping.*' => ['nullable', 'string'],
        ]);

        $definition = $this->definitionOrFail($dataImport->type);
        $mapping = array_filter($data['mapping'], fn ($value) => $value !== null && $value !== '');

        foreach ($this->types->requiredFields($definition['fields']) as $required) {
            if (empty($mapping[$required])) {
                return ApiResponse::error('MAPPING_INCOMPLETE', 'Map all required columns before continuing.', 422, [
                    'mapping' => ["The {$required} column must be mapped."],
                ]);
            }
        }

        $import = $processor->revalidate($dataImport, $mapping);

        return ApiResponse::success($this->payload($import));
    }

    public function commit(Request $request, Tenant $tenant, DataImport $dataImport, AuditLogger $audit): JsonResponse
    {
        $this->assertImportAccess($request, $tenant, $dataImport, true);

        $data = $request->validate([
            'duplicate_strategy' => ['nullable', Rule::in(['skip', 'update'])],
        ]);

        if (! in_array($dataImport->status, ['ready', 'failed'], true)) {
            return ApiResponse::error('IMPORT_NOT_READY', 'This import is not ready to commit.', 422);
        }

        if ($dataImport->partial_policy === 'all_or_nothing' && $dataImport->error_rows > 0) {
            return ApiResponse::error('IMPORT_HAS_ERRORS', 'This import is set to all-or-nothing and still has rows with errors.', 422);
        }

        $strategy = $data['duplicate_strategy'] ?? 'skip';

        $dataImport->forceFill(['status' => 'committing', 'error_message' => null])->save();

        CommitDataImport::dispatch($dataImport->id, $request->user()->id, $strategy);
        $dataImport->forceFill(['duplicate_strategy' => $strategy])->save();

        $audit->log('data_import.commit_queued', $dataImport, null, null, [
            'type' => $dataImport->type,
            'duplicate_strategy' => $strategy,
            'total_rows' => $dataImport->total_rows,
        ], $tenant->id);

        return ApiResponse::success($this->payload($dataImport->fresh()), 202);
    }

    public function errors(Request $request, Tenant $tenant, DataImport $dataImport, DataImportProcessor $processor): Response
    {
        $this->assertImportAccess($request, $tenant, $dataImport);

        return response($processor->errorReport($dataImport), 200, [
            'Content-Type' => 'text/csv; charset=UTF-8',
            'Content-Disposition' => 'attachment; filename="data-import-errors-'.$dataImport->uuid.'.csv"',
        ]);
    }

    /**
     * @return list<string>
     */
    private function allPermissions(): array
    {
        return collect($this->types->types())
            ->map(fn (array $definition): string => $definition['permission'])
            ->unique()
            ->values()
            ->all();
    }

    /**
     * @return list<string>
     */
    private function permittedTypes(Request $request, Tenant $tenant): array
    {
        return collect($this->types->types())
            ->filter(fn (array $definition): bool => $request->user()->hasPermission($definition['permission'], $tenant->id))
            ->keys()
            ->all();
    }

    private function assertImportAccess(Request $request, Tenant $tenant, DataImport $dataImport, bool $write = false): void
    {
        $this->assertBelongsToTenant($tenant, $dataImport);
        $permission = $this->types->permission($dataImport->type);
        abort_if($permission === null, 404);
        $write
            ? $this->assertCan($request, $tenant, $permission)
            : $this->assertAnyCan($request, $tenant, $this->allPermissions());
    }

    /**
     * @return array<string, mixed>
     */
    private function definitionOrFail(string $type): array
    {
        $definition = $this->types->definition($type);
        abort_if($definition === null, 404);

        return $definition;
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(DataImport $import): array
    {
        return [
            'id' => $import->uuid,
            'type' => $import->type,
            'type_label' => $this->types->definition($import->type)['label'] ?? $import->type,
            'original_name' => $import->original_name,
            'extension' => $import->extension,
            'size' => $import->size,
            'status' => $import->status,
            'partial_policy' => $import->partial_policy,
            'duplicate_strategy' => $import->duplicate_strategy,
            'total_rows' => (int) ($import->total_rows ?? 0),
            'valid_rows' => (int) ($import->valid_rows ?? 0),
            'error_rows' => (int) ($import->error_rows ?? 0),
            'duplicate_rows' => (int) ($import->duplicate_rows ?? 0),
            'error_message' => $import->error_message,
            'created_at' => $import->created_at?->toIso8601String(),
        ];
    }
}
