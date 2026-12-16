<?php

namespace App\Services\Imports;

use App\Jobs\CommitDataImport;
use App\Mail\UserInvitationMail;
use App\Models\Branch;
use App\Models\DataImport;
use App\Models\PosCustomer;
use App\Models\PosPurchase;
use App\Models\PosPurchaseItem;
use App\Models\PosSale;
use App\Models\PosSaleItem;
use App\Models\PosSalePayment;
use App\Models\PosSupplier;
use App\Models\ProductVariant;
use App\Models\Role;
use App\Models\StockLocation;
use App\Models\Tenant;
use App\Models\User;
use App\Services\Email\TransactionalEmailService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Throwable;

/**
 * Commits validated import rows into tenant records. Each row is applied in
 * its own transaction; failures are recorded on the row without aborting the
 * rest of the import.
 */
final class DataImportCommitter
{
    private const BATCH_SIZE = 200;

    /**
     * Seconds of work per commit run before the job re-dispatches itself.
     * Production queue workers are invoked once per minute with a ~60s
     * timeout, so large imports must commit incrementally to survive.
     */
    private const TIME_BUDGET_SECONDS = 45;

    /**
     * Per-tenant customer lookup maps (normalized phone digits / lowercase
     * loyalty id / email / name to customer id), built once per commit and
     * kept current by rememberCustomerWrite — tenants can hold tens of
     * thousands of customers.
     *
     * @var array<int, array{phone: array<string, int>, loyalty: array<string, int>, email: array<string, int>, name: array<string, int>}>
     */
    private array $customerLookup = [];

    public function __construct(
        private readonly ImportTypeRegistry $types,
        private readonly TransactionalEmailService $emails,
    ) {}

    public function commit(DataImport $import, User $actor, string $strategy): void
    {
        $tenant = $import->tenant;
        abort_unless(in_array($strategy, ['skip', 'update'], true), 422);
        $this->customerLookup = [];
        $deadline = microtime(true) + self::TIME_BUDGET_SECONDS;

        if ($import->type === 'pos_sales') {
            if (! $this->commitPosSales($import, $tenant, $actor, $strategy, $deadline)) {
                $this->continueLater($import, $actor, $strategy);

                return;
            }
            $import->forceFill(['status' => 'committed', 'error_message' => null])->save();

            return;
        }

        if ($import->type === 'pos_purchases') {
            if (! $this->commitPosPurchases($import, $tenant, $actor, $strategy, $deadline)) {
                $this->continueLater($import, $actor, $strategy);

                return;
            }
            $import->forceFill(['status' => 'committed', 'error_message' => null])->save();

            return;
        }

        $continued = false;
        $import->rows()
            ->where(function ($query) use ($strategy): void {
                $query->where('status', 'valid');
                if ($strategy === 'update') {
                    $query->orWhere('status', 'duplicate');
                }
            })
            ->orderBy('row_number')
            ->chunkById(self::BATCH_SIZE, function ($rows) use ($import, $tenant, $actor, $strategy, $deadline, &$continued): bool {
                foreach ($rows as $row) {
                    if (microtime(true) > $deadline) {
                        $continued = true;

                        return false;
                    }

                    try {
                        $outcome = DB::transaction(
                            fn (): string => $this->applyRow($import->type, $tenant, $actor, $row->data ?? [], $strategy),
                        );
                    } catch (Throwable $exception) {
                        $outcome = 'failed:'.$exception->getMessage();
                    }

                    [$status, $note] = str_contains($outcome, ':')
                        ? explode(':', $outcome, 2)
                        : [$outcome, null];

                    $row->forceFill([
                        'status' => $status,
                        'errors' => $note === null ? $row->errors : array_merge($row->errors ?? [], [$note]),
                    ])->save();
                }

                return true;
            });

        if ($continued) {
            $this->continueLater($import, $actor, $strategy);

            return;
        }

        $import->forceFill(['status' => 'committed', 'error_message' => null])->save();
    }

    /**
     * Re-queue this import's commit so the next worker run picks up where
     * this one stopped. Rows already applied keep their final status and are
     * skipped by the status filter, so continuation is idempotent.
     */
    private function continueLater(DataImport $import, User $actor, string $strategy): void
    {
        CommitDataImport::dispatch($import->id, $actor->id, $strategy)->delay(15);
    }

    /**
     * @param  array<string, string>  $values
     * @return string created|updated|skipped|failed:<message>
     */
    private function applyRow(string $type, Tenant $tenant, User $actor, array $values, string $strategy): string
    {
        return match ($type) {
            'suppliers' => $this->applySupplier($tenant, $values, $strategy),
            'customers' => $this->applyCustomer($tenant, $values, $strategy),
            'branches' => $this->applyBranch($tenant, $actor, $values, $strategy),
            'stock_locations' => $this->applyStockLocation($tenant, $values, $strategy),
            'staff' => $this->applyStaffInvitation($tenant, $actor, $values, $strategy),
            default => 'failed:Unknown import type.',
        };
    }

    /**
     * @param  array<string, string>  $values
     */
    private function applySupplier(Tenant $tenant, array $values, string $strategy): string
    {
        $existing = PosSupplier::where('tenant_id', $tenant->id)
            ->whereRaw('LOWER(name) = ?', [mb_strtolower($values['name'])])
            ->first();

        if ($existing !== null) {
            if ($strategy === 'skip') {
                return 'skipped';
            }
            $existing->fill($this->supplierAttributes($values));
            $existing->active = true;
            $existing->save();

            return 'updated';
        }

        PosSupplier::create([
            'tenant_id' => $tenant->id,
            ...$this->supplierAttributes($values),
            'active' => true,
        ]);

        return 'created';
    }

    /**
     * @param  array<string, string>  $values
     * @return array<string, string|null>
     */
    private function supplierAttributes(array $values): array
    {
        return [
            'name' => $values['name'],
            'contact_person' => $this->blank($values['contact_person'] ?? null),
            'phone' => $this->blank($values['phone'] ?? null),
            'email' => $this->blank($values['email'] ?? null),
            'address' => $this->blank($values['address'] ?? null),
            'tax_pin' => $this->blank($values['tax_pin'] ?? null),
            'notes' => $this->blank($values['notes'] ?? null),
        ];
    }

    /**
     * @param  array<string, string>  $values
     */
    private function applyCustomer(Tenant $tenant, array $values, string $strategy): string
    {
        $existingId = $this->findCustomer($tenant, $values);

        if ($existingId !== null) {
            if ($strategy === 'skip') {
                return 'skipped';
            }
            $existing = PosCustomer::where('tenant_id', $tenant->id)->whereKey($existingId)->first();
            if ($existing === null) {
                return 'failed:Matched customer no longer exists.';
            }
            $oldKeys = $this->customerKeys($existing);
            $existing->fill($this->customerAttributes($values));
            $existing->active = true;
            $existing->save();
            $this->rememberCustomerWrite($tenant, $existing, $oldKeys);

            return 'updated';
        }

        $customer = PosCustomer::create([
            'tenant_id' => $tenant->id,
            ...$this->customerAttributes($values),
            'active' => true,
        ]);
        $customer->assignTrackingNumber();
        $this->rememberCustomerWrite($tenant, $customer, []);

        return 'created';
    }

    /**
     * Returns the id of the existing customer this row duplicates, or null.
     *
     * Matching priority mirrors the processor's dedupe fields but adds
     * loyalty id and email as strong identifiers. A bare name only counts
     * as a duplicate when the row carries no phone, loyalty id or email —
     * different people routinely share names, and treating a name match as
     * a duplicate silently dropped thousands of distinct customers.
     */
    private function findCustomer(Tenant $tenant, array $values): ?int
    {
        $lookup = $this->customerLookup($tenant);
        $phone = $this->blank($values['phone'] ?? null);
        $loyalty = $this->blank($values['loyalty_id'] ?? null);
        $email = $this->blank($values['email'] ?? null);

        if ($phone !== null) {
            $id = $lookup['phone'][$this->phoneKey($phone)] ?? null;
            if ($id !== null) {
                return $id;
            }
        }

        if ($loyalty !== null) {
            $id = $lookup['loyalty'][mb_strtolower($loyalty)] ?? null;
            if ($id !== null) {
                return $id;
            }
        }

        if ($email !== null) {
            $id = $lookup['email'][mb_strtolower($email)] ?? null;
            if ($id !== null) {
                return $id;
            }
        }

        if ($phone === null && $loyalty === null && $email === null) {
            return $lookup['name'][mb_strtolower((string) $values['name'])] ?? null;
        }

        return null;
    }

    /**
     * Normalized phone digits, loyalty id, email and lowercase name mapped
     * to customer id, so matching an import row costs hash lookups instead
     * of scanning every customer in the tenant.
     *
     * @return array{phone: array<string, int>, loyalty: array<string, int>, email: array<string, int>, name: array<string, int>}
     */
    private function customerLookup(Tenant $tenant): array
    {
        return $this->customerLookup[$tenant->id] ??= (function () use ($tenant): array {
            $lookup = ['phone' => [], 'loyalty' => [], 'email' => [], 'name' => []];

            PosCustomer::where('tenant_id', $tenant->id)
                ->get(['id', 'name', 'phone', 'loyalty_id', 'email'])
                ->each(function (PosCustomer $customer) use (&$lookup): void {
                    // First match wins, mirroring the previous ->first()
                    // scans over rows ordered by id.
                    foreach ($this->customerKeys($customer) as $field => $key) {
                        if ($key !== '') {
                            $lookup[$field][$key] ??= $customer->id;
                        }
                    }
                });

            return $lookup;
        })();
    }

    /**
     * @return array{phone: string, loyalty: string, email: string, name: string}
     */
    private function customerKeys(PosCustomer $customer): array
    {
        return [
            'phone' => $this->phoneKey((string) ($customer->phone ?? '')),
            'loyalty' => mb_strtolower((string) ($customer->loyalty_id ?? '')),
            'email' => mb_strtolower((string) ($customer->email ?? '')),
            'name' => mb_strtolower((string) $customer->name),
        ];
    }

    /**
     * Keeps the lookup maps consistent after this committer creates or
     * updates a customer, so later rows in the same commit still match.
     *
     * @param  array{phone?: string, loyalty?: string, email?: string, name?: string}  $oldKeys
     */
    private function rememberCustomerWrite(Tenant $tenant, PosCustomer $customer, array $oldKeys): void
    {
        $this->customerLookup($tenant);

        $tenantKey = $tenant->id;
        $newKeys = $this->customerKeys($customer);

        foreach (['phone', 'loyalty', 'email', 'name'] as $field) {
            $old = $oldKeys[$field] ?? null;
            $new = $newKeys[$field];
            if ($old !== null && $old !== '' && $old !== $new
                && ($this->customerLookup[$tenantKey][$field][$old] ?? null) === $customer->id) {
                unset($this->customerLookup[$tenantKey][$field][$old]);
            }
            if ($new !== '') {
                $this->customerLookup[$tenantKey][$field][$new] ??= $customer->id;
            }
        }
    }

    private function phoneKey(string $phone): string
    {
        return preg_replace('/\D+/', '', $phone) ?? '';
    }

    /**
     * @param  array<string, string>  $values
     * @return array<string, string|null>
     */
    private function customerAttributes(array $values): array
    {
        $attributes = [
            'name' => $values['name'],
            'phone' => $this->blank($values['phone'] ?? null),
            'email' => $this->blank($values['email'] ?? null),
            'loyalty_id' => $this->blank($values['loyalty_id'] ?? null),
            'notes' => $this->blank($values['notes'] ?? null),
        ];

        $rewardMember = $this->blank($values['reward_member'] ?? null);
        if ($rewardMember !== null) {
            $attributes['reward_member'] = $this->toBool($rewardMember);
        }

        return $attributes;
    }

    /**
     * @param  array<string, string>  $values
     */
    private function applyBranch(Tenant $tenant, User $actor, array $values, string $strategy): string
    {
        $existing = Branch::where('tenant_id', $tenant->id)
            ->where(fn ($q) => $q->whereRaw('LOWER(name) = ?', [mb_strtolower($values['name'])])
                ->when(($values['code'] ?? '') !== '', fn ($qq) => $qq->orWhere('code', $values['code'])))
            ->first();

        $attributes = [
            'name' => $values['name'],
            'code' => $this->blank($values['code'] ?? null),
            'address' => $this->blank($values['address'] ?? null),
            'city' => $this->blank($values['city'] ?? null),
            'phone' => $this->blank($values['phone'] ?? null),
            'email' => $this->blank($values['email'] ?? null),
            'status' => $this->normaliseStatus($values['status'] ?? ''),
        ];

        if ($existing !== null) {
            if ($strategy === 'skip') {
                return 'skipped';
            }
            $existing->fill($attributes);
            $existing->save();

            return 'updated';
        }

        Branch::create([
            'tenant_id' => $tenant->id,
            'created_by' => $actor->id,
            'timezone' => $tenant->timezone,
            'is_default' => false,
            ...$attributes,
        ]);

        return 'created';
    }

    /**
     * @param  array<string, string>  $values
     */
    private function applyStockLocation(Tenant $tenant, array $values, string $strategy): string
    {
        $existing = StockLocation::where('tenant_id', $tenant->id)
            ->whereRaw('LOWER(name) = ?', [mb_strtolower($values['name'])])
            ->first();

        $type = $values['type'] !== '' ? mb_strtolower($values['type']) : 'zone';
        $branch = ($values['branch'] ?? '') !== ''
            ? Branch::where('tenant_id', $tenant->id)
                ->whereRaw('LOWER(name) = ?', [mb_strtolower($values['branch'])])
                ->first()
            : null;

        $attributes = [
            'name' => $values['name'],
            'code' => $this->blank($values['code'] ?? null),
            'type' => $type,
            'status' => $this->normaliseStatus($values['status'] ?? ''),
            'branch_id' => $branch?->id ?? $existing?->branch_id,
        ];

        if ($existing !== null) {
            if ($strategy === 'skip') {
                return 'skipped';
            }
            $existing->fill($attributes);
            $existing->save();

            return 'updated';
        }

        StockLocation::create([
            'tenant_id' => $tenant->id,
            'is_default' => false,
            ...$attributes,
        ]);

        return 'created';
    }

    /**
     * @param  array<string, string>  $values
     */
    private function applyStaffInvitation(Tenant $tenant, User $actor, array $values, string $strategy): string
    {
        $email = mb_strtolower(trim($values['email']));

        $role = Role::where('scope', 'tenant')
            ->where('slug', $this->types->resolveRoleSlug($values['role']))
            ->first();
        if ($role === null) {
            return 'failed:Unknown role ['.$values['role'].'].';
        }

        $isMember = $tenant->memberships()
            ->whereHas('user', fn ($q) => $q->whereRaw('LOWER(email) = ?', [$email]))
            ->exists();
        $hasPending = $tenant->invitations()
            ->whereRaw('LOWER(email) = ?', [$email])
            ->where('status', 'pending')
            ->where('expires_at', '>', now())
            ->exists();

        if ($isMember || $hasPending) {
            return $strategy === 'update' ? 'skipped' : 'skipped';
        }

        $branch = ($values['branch'] ?? '') !== ''
            ? Branch::where('tenant_id', $tenant->id)
                ->whereRaw('LOWER(name) = ?', [mb_strtolower($values['branch'])])
                ->first()
            : null;

        $token = Str::random(48);
        $temporaryPassword = User::whereRaw('LOWER(email) = ?', [$email])->exists()
            ? null
            : Str::password(24);

        $invitation = $tenant->invitations()->create([
            'email' => $email,
            'role_id' => $role->id,
            'branch_id' => $branch?->id,
            'token_hash' => hash('sha256', $token),
            'initial_password_hash' => $temporaryPassword === null ? null : Hash::make($temporaryPassword),
            'invited_by' => $actor->id,
            'status' => 'pending',
            'expires_at' => now()->addDays(7),
        ]);

        if ($branch !== null) {
            DB::table('invitation_branch_scopes')->insertOrIgnore([
                'tenant_id' => $tenant->id,
                'invitation_id' => $invitation->id,
                'branch_id' => $branch->id,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        $acceptUrl = rtrim((string) config('marketing.app_url'), '/').'/invitations/accept?token='.$token;
        $this->emails->queue(
            new UserInvitationMail(
                $invitation->email,
                $tenant->name,
                $role->name,
                $acceptUrl,
                $invitation->expires_at->toIso8601String(),
                $temporaryPassword,
            ),
            $invitation->email,
            'tenant.invitation',
            [
                'recipient_email' => $invitation->email,
                'organisation_name' => $tenant->name,
                'role_name' => $role->name,
                'accept_url' => $acceptUrl,
                'expires_at' => $invitation->expires_at->toIso8601String(),
                'initial_password' => $temporaryPassword,
            ],
            $invitation->expires_at,
        );

        return 'created';
    }

    /**
     * POS sales rows are grouped into sales by their receipt reference: every
     * row sharing a reference becomes one line item on a single PosSale. Rows
     * without a reference each become their own sale. Historical sales never
     * touch stock, shifts or terminals.
     */
    private function commitPosSales(DataImport $import, Tenant $tenant, User $actor, string $strategy, float $deadline): bool
    {
        foreach ($this->posRowGroups($import, $strategy) as $entries) {
            if (microtime(true) > $deadline) {
                return false;
            }

            try {
                $outcome = DB::transaction(
                    fn (): string => $this->applyPosSaleGroup($tenant, $actor, $entries, $import),
                );
            } catch (Throwable $exception) {
                $outcome = 'failed:'.$exception->getMessage();
            }

            $this->markGroupOutcome($entries, $outcome);
        }

        return true;
    }

    private function commitPosPurchases(DataImport $import, Tenant $tenant, User $actor, string $strategy, float $deadline): bool
    {
        foreach ($this->posRowGroups($import, $strategy) as $entries) {
            if (microtime(true) > $deadline) {
                return false;
            }

            try {
                $outcome = DB::transaction(
                    fn (): string => $this->applyPosPurchaseGroup($tenant, $actor, $entries, $import),
                );
            } catch (Throwable $exception) {
                $outcome = 'failed:'.$exception->getMessage();
            }

            $this->markGroupOutcome($entries, $outcome);
        }

        return true;
    }

    /**
     * Groups validated rows into sales/purchases by receipt reference; rows
     * without a reference each form their own group.
     *
     * @return iterable<int, list<array{row: mixed, values: array<string, string>}>>
     */
    private function posRowGroups(DataImport $import, string $strategy): iterable
    {
        $rows = $import->rows()
            ->where(function ($query) use ($strategy): void {
                $query->where('status', 'valid');
                if ($strategy === 'update') {
                    $query->orWhere('status', 'duplicate');
                }
            })
            ->orderBy('row_number')
            ->get(['id', 'row_number', 'data', 'status', 'errors']);

        $groups = [];
        foreach ($rows as $row) {
            $values = $row->data ?? [];
            $reference = trim((string) ($values['reference'] ?? ''));
            $key = $reference !== ''
                ? 'ref:'.mb_strtolower($reference)
                : 'row:'.$row->row_number;
            $groups[$key][] = ['row' => $row, 'values' => $values];
        }

        return array_values($groups);
    }

    /**
     * @param  list<array{row: mixed, values: array<string, string>}>  $entries
     */
    private function markGroupOutcome(array $entries, string $outcome): void
    {
        [$status, $note] = str_contains($outcome, ':')
            ? explode(':', $outcome, 2)
            : [$outcome, null];

        foreach ($entries as $entry) {
            $row = $entry['row'];
            $row->forceFill([
                'status' => $status,
                'errors' => $note === null ? $row->errors : array_merge($row->errors ?? [], [$note]),
            ])->save();
        }
    }

    /**
     * @param  list<array{row: mixed, values: array<string, string>}>  $entries
     */
    private function applyPosSaleGroup(Tenant $tenant, User $actor, array $entries, DataImport $import): string
    {
        $first = $entries[0]['values'];
        $externalReference = trim((string) ($first['reference'] ?? ''));

        if ($externalReference !== ''
            && PosSale::where('tenant_id', $tenant->id)
                ->where('external_reference', $externalReference)
                ->exists()) {
            return 'skipped';
        }

        $branch = $this->resolveImportBranch($tenant, (string) ($first['branch'] ?? ''));
        if ($branch === null) {
            return 'failed:No branch exists for this business.';
        }

        $soldAt = $this->parseSaleDate((string) ($first['sold_at'] ?? '')) ?? $import->created_at ?? now();
        $customer = $this->resolveImportCustomer($tenant, $first);
        $cashier = $this->resolveImportCashier($tenant, (string) ($first['cashier'] ?? ''));

        $lines = [];
        $subtotal = $tax = $discount = 0.0;
        foreach ($entries as $entry) {
            $values = $entry['values'];
            $quantity = (float) $values['quantity'];
            $unitPrice = (float) $values['unit_price'];
            $lineTotal = ($values['line_total'] ?? '') !== ''
                ? (float) $values['line_total']
                : round($quantity * $unitPrice, 2);
            $lineTax = ($values['tax_amount'] ?? '') !== '' ? (float) $values['tax_amount'] : 0.0;
            $lineDiscount = ($values['discount_amount'] ?? '') !== '' ? (float) $values['discount_amount'] : 0.0;

            $subtotal += $lineTotal;
            $tax += $lineTax;
            $discount += $lineDiscount;
            $lines[] = ['values' => $values, 'line_total' => $lineTotal, 'tax' => $lineTax, 'discount' => $lineDiscount];
        }

        $subtotal = round($subtotal, 2);
        $tax = round($tax, 2);
        $discount = round($discount, 2);
        $total = round($subtotal + $tax - $discount, 2);

        $paymentMethod = $this->normalisePaymentMethod((string) ($first['payment_method'] ?? ''));
        $tendered = ($first['amount_tendered'] ?? '') !== '' ? (float) $first['amount_tendered'] : null;

        $sale = new PosSale;
        $sale->forceFill([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'terminal_id' => null,
            'shift_id' => null,
            'user_id' => $cashier?->id,
            'customer_id' => $customer?->id,
            'reference' => $this->uniqueSaleReference(),
            'external_reference' => $externalReference !== '' ? $externalReference : null,
            'source' => 'import',
            'status' => 'completed',
            'subtotal' => $subtotal,
            'tax_amount' => $tax,
            'discount_amount' => $discount,
            'total_amount' => $total,
            'currency' => 'KES',
            'payment_method' => $paymentMethod,
            'cash_tendered' => $tendered,
            'cash_change' => $paymentMethod === 'cash' && $tendered !== null
                ? round(max(0.0, $tendered - $total), 2)
                : null,
            'notes' => $this->blank($first['notes'] ?? null),
            'created_at' => $soldAt,
            'updated_at' => $soldAt,
        ]);
        $sale->save();

        foreach ($lines as $line) {
            $values = $line['values'];
            $variant = $this->matchVariant($tenant, (string) ($values['sku'] ?? ''), (string) ($values['barcode'] ?? ''));

            $item = new PosSaleItem;
            $item->forceFill([
                'sale_id' => $sale->id,
                'variant_id' => $variant?->id,
                'product_name' => $values['product_name'],
                'sku' => $this->blank($values['sku'] ?? null),
                'barcode' => $this->blank($values['barcode'] ?? null),
                'quantity' => (float) $values['quantity'],
                'unit' => 'pcs',
                'unit_price' => (float) $values['unit_price'],
                'price_overridden' => true,
                'line_total' => $line['line_total'],
                'tax_amount' => $line['tax'],
                'discount_amount' => $line['discount'],
                'created_at' => $soldAt,
                'updated_at' => $soldAt,
            ]);
            $item->save();
        }

        PosSalePayment::create([
            'tenant_id' => $tenant->id,
            'sale_id' => $sale->id,
            'method' => $paymentMethod,
            'amount' => $total,
            'reference' => $externalReference !== '' ? $externalReference : null,
            'created_at' => $soldAt,
            'updated_at' => $soldAt,
        ]);

        return 'created';
    }

    /**
     * @param  list<array{row: mixed, values: array<string, string>}>  $entries
     */
    private function applyPosPurchaseGroup(Tenant $tenant, User $actor, array $entries, DataImport $import): string
    {
        $first = $entries[0]['values'];
        $externalReference = trim((string) ($first['reference'] ?? ''));

        if ($externalReference !== ''
            && PosPurchase::where('tenant_id', $tenant->id)
                ->where('external_reference', $externalReference)
                ->exists()) {
            return 'skipped';
        }

        $supplierName = trim((string) ($first['supplier'] ?? ''));
        $supplier = PosSupplier::where('tenant_id', $tenant->id)
            ->whereRaw('LOWER(name) = ?', [mb_strtolower($supplierName)])
            ->first();
        if ($supplier === null) {
            return "failed:Unknown supplier [{$supplierName}]. Import the supplier first.";
        }

        $branch = $this->resolveImportBranch($tenant, (string) ($first['branch'] ?? ''));
        $purchasedAt = $this->parseSaleDate((string) ($first['purchase_date'] ?? '')) ?? $import->created_at ?? now();
        $buyer = $this->resolveImportCashier($tenant, (string) ($first['cashier'] ?? '')) ?? $actor;

        $lines = [];
        $subtotal = $tax = 0.0;
        foreach ($entries as $entry) {
            $values = $entry['values'];
            $quantity = (float) $values['quantity'];
            $unitCost = (float) $values['unit_cost'];
            $lineTotal = ($values['line_total'] ?? '') !== ''
                ? (float) $values['line_total']
                : round($quantity * $unitCost, 2);
            $lineTax = ($values['tax_amount'] ?? '') !== '' ? (float) $values['tax_amount'] : 0.0;

            $subtotal += $lineTotal;
            $tax += $lineTax;
            $lines[] = ['values' => $values, 'line_total' => $lineTotal, 'tax' => $lineTax];
        }

        $subtotal = round($subtotal, 2);
        $tax = round($tax, 2);

        $purchase = new PosPurchase;
        $purchase->forceFill([
            'tenant_id' => $tenant->id,
            'reference' => $this->uniquePurchaseReference(),
            'external_reference' => $externalReference !== '' ? $externalReference : null,
            'branch_id' => $branch?->id,
            'supplier_id' => $supplier->id,
            'user_id' => $buyer->id,
            'source' => 'import',
            'status' => 'imported',
            'subtotal' => $subtotal,
            'tax_amount' => $tax,
            'total_amount' => round($subtotal + $tax, 2),
            'currency' => 'KES',
            'notes' => $this->blank($first['notes'] ?? null),
            'created_at' => $purchasedAt,
            'updated_at' => $purchasedAt,
        ]);
        $purchase->save();

        foreach ($lines as $line) {
            $values = $line['values'];
            $variant = $this->matchVariant($tenant, (string) ($values['sku'] ?? ''), '');

            $item = new PosPurchaseItem;
            $item->forceFill([
                'purchase_id' => $purchase->id,
                'variant_id' => $variant?->id,
                'product_name' => $values['product_name'],
                'sku' => $this->blank($values['sku'] ?? null),
                'quantity' => (float) $values['quantity'],
                'unit' => 'pcs',
                'unit_cost' => (float) $values['unit_cost'],
                'line_total' => $line['line_total'],
                'created_at' => $purchasedAt,
                'updated_at' => $purchasedAt,
            ]);
            $item->save();
        }

        return 'created';
    }

    private function uniquePurchaseReference(): string
    {
        do {
            $reference = 'PUR-IMP-'.Str::upper(Str::random(8));
        } while (PosPurchase::where('reference', $reference)->exists());

        return $reference;
    }

    private function resolveImportBranch(Tenant $tenant, string $name): ?Branch
    {
        if ($name !== '') {
            $branch = Branch::where('tenant_id', $tenant->id)
                ->whereRaw('LOWER(name) = ?', [mb_strtolower(trim($name))])
                ->first();
            if ($branch !== null) {
                return $branch;
            }
        }

        return Branch::where('tenant_id', $tenant->id)->where('is_default', true)->first()
            ?? Branch::where('tenant_id', $tenant->id)->orderBy('id')->first();
    }

    /**
     * @param  array<string, string>  $values
     */
    private function resolveImportCustomer(Tenant $tenant, array $values): ?PosCustomer
    {
        $lookup = $this->customerLookup($tenant);

        $phone = trim((string) ($values['customer_phone'] ?? ''));
        if ($phone !== '') {
            $digits = preg_replace('/\D+/', '', $phone) ?? '';
            $id = $lookup['phone'][$digits] ?? null;
            if ($id !== null) {
                return PosCustomer::find($id);
            }
        }

        $name = trim((string) ($values['customer_name'] ?? ''));
        if ($name !== '') {
            $id = $lookup['name'][mb_strtolower($name)] ?? null;

            return $id !== null
                ? PosCustomer::where('tenant_id', $tenant->id)->whereKey($id)->first()
                : null;
        }

        return null;
    }

    private function resolveImportCashier(Tenant $tenant, string $name): ?User
    {
        $name = trim($name);
        if ($name === '') {
            return null;
        }

        return User::whereHas('memberships', fn ($q) => $q->where('tenant_id', $tenant->id))
            ->where(fn ($q) => $q->whereRaw('LOWER(name) = ?', [mb_strtolower($name)])
                ->orWhereRaw('LOWER(email) = ?', [mb_strtolower($name)]))
            ->first();
    }

    private function matchVariant(Tenant $tenant, string $sku, string $barcode): ?ProductVariant
    {
        $base = ProductVariant::query()
            ->whereHas('product', fn ($q) => $q->where('tenant_id', $tenant->id));

        if ($sku !== '') {
            $variant = (clone $base)->where('sku', $sku)->first();
            if ($variant !== null) {
                return $variant;
            }
        }

        if ($barcode !== '') {
            return (clone $base)->whereHas('barcodes', fn ($q) => $q->where('barcode', $barcode))->first();
        }

        return null;
    }

    private function parseSaleDate(string $value): ?Carbon
    {
        $value = trim($value);
        if ($value === '') {
            return null;
        }

        try {
            return Carbon::parse($value);
        } catch (Throwable) {
            return null;
        }
    }

    private function normalisePaymentMethod(string $value): string
    {
        $method = mb_strtolower(trim($value));
        if ($method === '') {
            return 'other';
        }
        if (str_contains($method, 'mpesa') || str_contains($method, 'm-pesa') || str_contains($method, 'mobile')) {
            return 'mpesa';
        }
        if (str_contains($method, 'card') || str_contains($method, 'credit') || str_contains($method, 'debit')) {
            return 'card';
        }
        if (str_contains($method, 'cash')) {
            return 'cash';
        }
        if (str_contains($method, 'bank') || str_contains($method, 'transfer')) {
            return 'bank';
        }

        return in_array($method, ['cash', 'card', 'mpesa', 'bank', 'credit', 'other'], true) ? $method : 'other';
    }

    private function uniqueSaleReference(): string
    {
        do {
            $reference = 'POS-IMP-'.Str::upper(Str::random(8));
        } while (PosSale::where('reference', $reference)->exists());

        return $reference;
    }

    private function normaliseStatus(string $value): string
    {
        return mb_strtolower(trim($value)) === 'inactive' ? 'inactive' : 'active';
    }

    private function toBool(string $value): bool
    {
        return in_array(mb_strtolower(trim($value)), ['1', 'true', 'yes', 'y', 'member'], true);
    }

    private function blank(?string $value): ?string
    {
        $value = trim((string) $value);

        return $value === '' ? null : $value;
    }
}
