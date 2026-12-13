<?php

namespace App\Services\Imports;

use App\Models\Branch;
use App\Models\DataImport;
use App\Models\DataImportRow;
use App\Models\Invitation;
use App\Models\PosCustomer;
use App\Models\PosSupplier;
use App\Models\Role;
use App\Models\StockLocation;
use App\Models\Tenant;
use App\Models\User;
use App\Services\Catalogue\TabularFileReader;
use App\Support\Csv;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

/**
 * Parses an uploaded CSV/XLSX into data_import_rows: auto-maps headers to the
 * type's canonical fields, validates each row and flags duplicates (within the
 * file and against existing tenant records). Revalidation re-runs the same
 * pipeline with a user-supplied mapping.
 */
final class DataImportProcessor
{
    private const BATCH_SIZE = 500;

    private const LOCATION_TYPES = ['zone', 'shelf', 'aisle', 'floor', 'bin'];

    private const ACTIVE_STATUSES = ['active', 'inactive'];

    public function __construct(
        private readonly TabularFileReader $reader,
        private readonly ImportTypeRegistry $types,
    ) {}

    public function process(DataImport $import): void
    {
        $import->forceFill(['status' => 'processing', 'error_message' => null])->save();

        try {
            $tenant = $import->tenant;
            $definition = $this->definition($import);
            $fields = $definition['fields'];

            $absolutePath = Storage::disk($import->disk)->path($import->path);
            $parsed = in_array($import->extension, ['csv', 'txt'], true)
                ? $this->reader->streamCsv($absolutePath)
                : $this->reader->read($absolutePath, $import->extension);

            $headers = $parsed['headers'];
            $mapping = $this->types->autoMap($headers, $fields);

            $import->forceFill([
                'headers' => $headers,
                'mapping' => $mapping,
                'status' => 'processing',
            ])->save();

            $this->ingestRows($import, $definition, $parsed['rows']);
        } catch (\Throwable $exception) {
            $import->forceFill([
                'status' => 'failed',
                'error_message' => $exception->getMessage(),
            ])->save();

            throw $exception;
        }
    }

    /**
     * @param  array<string, string>  $mapping  canonical field => source header
     */
    public function revalidate(DataImport $import, array $mapping): DataImport
    {
        if (in_array($import->status, ['committed', 'processing', 'committing'], true)) {
            throw new RuntimeException('This import can no longer be re-mapped.');
        }

        $import->rows()->delete();
        $import->forceFill([
            'mapping' => $mapping,
            'status' => 'processing',
            'total_rows' => 0,
            'valid_rows' => 0,
            'error_rows' => 0,
            'duplicate_rows' => 0,
        ])->save();

        $absolutePath = Storage::disk($import->disk)->path($import->path);
        $parsed = in_array($import->extension, ['csv', 'txt'], true)
            ? $this->reader->streamCsv($absolutePath)
            : $this->reader->read($absolutePath, $import->extension);

        $this->ingestRows($import, $this->definition($import), $this->rowGenerator($parsed));

        return $import->fresh();
    }

    /**
     * @return array{mapping: array<string, string>, canonical_fields: list<array{field: string, label: string, required: bool}>, rows: list<array<string, mixed>>}
     */
    public function preview(DataImport $import, int $limit = 20): array
    {
        $definition = $this->definition($import);
        $fields = $definition['fields'];

        $canonicalFields = collect($fields)
            ->map(fn (array $spec, string $field): array => [
                'field' => $field,
                'label' => $spec['label'] ?? $field,
                'required' => (bool) ($spec['required'] ?? false),
            ])
            ->values()
            ->all();

        $rows = $import->rows()
            ->orderBy('row_number')
            ->limit($limit)
            ->get()
            ->map(fn (DataImportRow $row): array => [
                'row_number' => $row->row_number,
                'status' => $row->status,
                'values' => $row->data ?? [],
                'errors' => $row->errors ?? [],
            ])
            ->all();

        return [
            'mapping' => $import->mapping ?? [],
            'canonical_fields' => $canonicalFields,
            'rows' => $rows,
        ];
    }

    public function errorReport(DataImport $import): string
    {
        $definition = $this->definition($import);
        $fields = array_keys($definition['fields']);

        $handle = fopen('php://temp', 'r+');
        fputcsv($handle, ['row_number', 'status', 'errors', ...$fields]);

        $import->rows()
            ->whereIn('status', ['error', 'duplicate'])
            ->orderBy('row_number')
            ->chunk(500, function ($rows) use ($handle, $fields): void {
                foreach ($rows as $row) {
                    $data = $row->data ?? [];
                    fputcsv($handle, Csv::row([
                        $row->row_number,
                        $row->status,
                        implode('; ', $row->errors ?? []),
                        ...array_map(fn (string $field): string => (string) ($data[$field] ?? ''), $fields),
                    ]));
                }
            });

        rewind($handle);
        $csv = (string) stream_get_contents($handle);
        fclose($handle);

        return $csv;
    }

    /**
     * @return array<string, mixed>
     */
    private function definition(DataImport $import): array
    {
        $definition = $this->types->definition($import->type);
        if ($definition === null) {
            throw new RuntimeException("Unknown import type [{$import->type}].");
        }

        return $definition;
    }

    /**
     * @param  iterable<int, array<string, string>>  $rows
     */
    private function ingestRows(DataImport $import, array $definition, iterable $rows): void
    {
        $tenant = $import->tenant;
        $fields = $definition['fields'];
        $mapping = $import->mapping ?? [];
        $dedupe = $definition['dedupe'];

        // Branch codes are unique per tenant — flag rows reusing an existing code.
        $branchCodes = $import->type === 'branches'
            ? Branch::where('tenant_id', $tenant->id)->whereNotNull('code')->pluck('code')
                ->map(fn (string $code): string => mb_strtolower(trim($code)))->flip()->all()
            : [];

        $roles = $this->staffRoles();
        $branches = $this->branchNames($tenant);
        $suppliers = $import->type === 'pos_purchases' ? $this->supplierNames($tenant) : [];
        $existingKeys = $this->existingDedupeKeys($tenant, $import->type, $dedupe);
        $seenKeys = [];
        $batch = [];
        $total = $valid = $errors = $duplicates = 0;

        foreach ($rows as $raw) {
            $total++;
            $values = $this->extractValues($raw, $mapping, $fields);
            $rowErrors = $this->validateValues($values, $fields, $roles, $branches, $suppliers, $import->type);
            $key = $this->dedupeKey($values, $dedupe);

            $status = 'valid';
            if ($rowErrors !== []) {
                $status = 'error';
                $errors++;
            } elseif ($key !== null) {
                $codeTaken = $import->type === 'branches'
                    && ($values['code'] ?? '') !== ''
                    && isset($branchCodes[mb_strtolower(trim($values['code']))]);
                if (isset($seenKeys[$key]) || $codeTaken) {
                    $status = 'duplicate';
                    $duplicates++;
                } elseif (isset($existingKeys[$key])) {
                    $status = 'duplicate';
                    $duplicates++;
                } else {
                    $seenKeys[$key] = true;
                }
            }

            if ($status === 'valid') {
                $valid++;
            }

            $batch[] = [
                'tenant_id' => $tenant->id,
                'import_id' => $import->id,
                'row_number' => (int) ($raw['__row_number'] ?? $total + 1),
                'data' => json_encode($values),
                'status' => $status,
                'errors' => $rowErrors === [] ? null : json_encode($rowErrors),
                'created_at' => now(),
                'updated_at' => now(),
            ];

            if (count($batch) >= self::BATCH_SIZE) {
                DataImportRow::insert($batch);
                $batch = [];
            }
        }

        if ($batch !== []) {
            DataImportRow::insert($batch);
        }

        $failed = $errors > 0 && $import->partial_policy === 'all_or_nothing';
        $import->forceFill([
            'status' => $failed ? 'failed' : 'ready',
            'total_rows' => $total,
            'valid_rows' => $valid,
            'error_rows' => $errors,
            'duplicate_rows' => $duplicates,
            'error_message' => $failed
                ? 'This import is set to all-or-nothing and contains rows with errors.'
                : null,
        ])->save();
    }

    /**
     * @param  array{headers: list<string>, rows: mixed}  $parsed
     * @return iterable<int, array<string, string>>
     */
    private function rowGenerator(array $parsed): iterable
    {
        return $parsed['rows'];
    }

    /**
     * @param  array<string, string>  $raw
     * @param  array<string, string>  $mapping
     * @param  array<string, array<string, mixed>>  $fields
     * @return array<string, string>
     */
    private function extractValues(array $raw, array $mapping, array $fields): array
    {
        $values = [];
        foreach ($fields as $field => $spec) {
            $header = $mapping[$field] ?? null;
            $values[$field] = $header !== null ? trim((string) ($raw[$header] ?? '')) : '';
        }

        return $values;
    }

    /**
     * @param  array<string, string>  $values
     * @param  array<string, array<string, mixed>>  $fields
     * @param  array<string, bool>  $roles
     * @param  array<string, bool>  $branches
     * @param  array<string, bool>  $suppliers
     * @return list<string>
     */
    private function validateValues(array $values, array $fields, array $roles, array $branches, array $suppliers, string $type): array
    {
        $errors = [];

        foreach ($fields as $field => $spec) {
            $value = $values[$field];
            $required = (bool) ($spec['required'] ?? false);

            if ($required && $value === '') {
                $errors[] = "{$spec['label']} is required.";

                continue;
            }
            if ($value === '') {
                continue;
            }

            $max = (int) ($spec['max'] ?? 0);
            if ($max > 0 && mb_strlen($value) > $max) {
                $errors[] = "{$spec['label']} is too long (max {$max} characters).";
            }

            if (($spec['format'] ?? null) === 'email' && ! filter_var($value, FILTER_VALIDATE_EMAIL)) {
                $errors[] = "{$spec['label']} is not a valid email address.";
            }

            if (($spec['format'] ?? null) === 'number') {
                if (! is_numeric($value)) {
                    $errors[] = "{$spec['label']} must be a number.";
                } elseif ((float) $value < 0) {
                    $errors[] = "{$spec['label']} cannot be negative.";
                }
            }

            if (($spec['format'] ?? null) === 'datetime' && strtotime($value) === false) {
                $errors[] = "{$spec['label']} must be a valid date/time (e.g. 2025-11-03 09:14).";
            }

            if ($field === 'quantity' && $type === 'pos_sales' && is_numeric($value) && (float) $value <= 0) {
                $errors[] = 'Quantity must be greater than zero.';
            }

            if ($field === 'role' && $type === 'staff'
                && ! isset($roles[$this->types->normalise($this->types->resolveRoleSlug($value))])) {
                $errors[] = "Unknown role [{$value}]. Use a role slug such as pos-cashier, pos-manager or business-admin.";
            }

            if ($field === 'type' && $type === 'stock_locations' && ! in_array($this->types->normalise($value), self::LOCATION_TYPES, true)) {
                $errors[] = 'Type must be one of: '.implode(', ', self::LOCATION_TYPES).'.';
            }

            if ($field === 'status' && $type !== 'staff' && ! in_array($this->types->normalise($value), self::ACTIVE_STATUSES, true)) {
                $errors[] = 'Status must be active or inactive.';
            }

            if ($field === 'branch' && $value !== '' && ! isset($branches[$this->types->normalise($value)])) {
                $errors[] = "Unknown branch [{$value}]. Import the branch first or check the spelling.";
            }

            if ($field === 'supplier' && $type === 'pos_purchases' && $value !== '' && ! isset($suppliers[$this->types->normalise($value)])) {
                $errors[] = "Unknown supplier [{$value}]. Import the supplier first or check the spelling.";
            }
        }

        return $errors;
    }

    /**
     * @param  array<string, string>  $values
     * @param  list<string>  $dedupe
     */
    private function dedupeKey(array $values, array $dedupe): ?string
    {
        foreach ($dedupe as $field) {
            $value = trim((string) ($values[$field] ?? ''));
            if ($value !== '') {
                return $field.':'.$this->normaliseKey($value);
            }
        }

        return null;
    }

    private function normaliseKey(string $value): string
    {
        if (preg_match('/^\+?[\d\s\-()]+$/', $value) === 1) {
            return 'tel:'.preg_replace('/\D+/', '', $value);
        }

        return mb_strtolower(trim($value));
    }

    /**
     * Precomputed dedupe keys of records that already exist for this tenant,
     * using the same field-priority and normalisation as file rows.
     *
     * @param  list<string>  $dedupe
     * @return array<string, true>
     */
    private function existingDedupeKeys(Tenant $tenant, string $type, array $dedupe): array
    {
        $keys = [];

        $add = function (array $values) use (&$keys, $dedupe): void {
            $key = $this->dedupeKey($values, $dedupe);
            if ($key !== null) {
                $keys[$key] = true;
            }
        };

        match ($type) {
            'suppliers' => PosSupplier::where('tenant_id', $tenant->id)
                ->get(['name'])
                ->each(fn (PosSupplier $record) => $add(['name' => (string) $record->name])),
            'customers' => PosCustomer::where('tenant_id', $tenant->id)
                ->get(['name', 'phone'])
                ->each(fn (PosCustomer $record) => $add([
                    'phone' => (string) ($record->phone ?? ''),
                    'name' => (string) $record->name,
                ])),
            'branches' => Branch::where('tenant_id', $tenant->id)
                ->get(['name'])
                ->each(fn (Branch $record) => $add(['name' => (string) $record->name])),
            'stock_locations' => StockLocation::where('tenant_id', $tenant->id)
                ->get(['name'])
                ->each(fn (StockLocation $record) => $add(['name' => (string) $record->name])),
            'staff' => User::query()
                ->whereHas('memberships', fn ($q) => $q->where('tenant_id', $tenant->id))
                ->get(['email'])
                ->each(fn (User $record) => $add(['email' => (string) $record->email])),
            default => null,
        };

        // Pending invitations for emails without a user account yet.
        if ($type === 'staff') {
            Invitation::where('tenant_id', $tenant->id)
                ->where('status', 'pending')
                ->where('expires_at', '>', now())
                ->pluck('email')
                ->each(fn (string $email) => $add(['email' => $email]));
        }

        return $keys;
    }

    /**
     * @return array<string, bool> normalised role slug => true
     */
    private function staffRoles(): array
    {
        return Role::where('scope', 'tenant')
            ->where('slug', '!=', 'business-owner')
            ->pluck('slug')
            ->mapWithKeys(fn (string $slug): array => [$this->types->normalise($slug) => true])
            ->all();
    }

    /**
     * @return array<string, bool> normalised branch name => true
     */
    private function branchNames(Tenant $tenant): array
    {
        return Branch::where('tenant_id', $tenant->id)
            ->pluck('name')
            ->mapWithKeys(fn (string $name): array => [$this->types->normalise($name) => true])
            ->all();
    }

    /**
     * @return array<string, bool> normalised supplier name => true
     */
    private function supplierNames(Tenant $tenant): array
    {
        return PosSupplier::where('tenant_id', $tenant->id)
            ->pluck('name')
            ->mapWithKeys(fn (string $name): array => [$this->types->normalise($name) => true])
            ->all();
    }
}
