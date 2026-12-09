<?php

namespace App\Services\Imports;

use App\Mail\UserInvitationMail;
use App\Models\Branch;
use App\Models\DataImport;
use App\Models\PosCustomer;
use App\Models\PosSupplier;
use App\Models\Role;
use App\Models\StockLocation;
use App\Models\Tenant;
use App\Models\User;
use App\Services\Email\TransactionalEmailService;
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

    public function __construct(
        private readonly ImportTypeRegistry $types,
        private readonly TransactionalEmailService $emails,
    ) {}

    public function commit(DataImport $import, User $actor, string $strategy): void
    {
        $tenant = $import->tenant;
        abort_unless(in_array($strategy, ['skip', 'update'], true), 422);

        $import->rows()
            ->where(function ($query) use ($strategy): void {
                $query->where('status', 'valid');
                if ($strategy === 'update') {
                    $query->orWhere('status', 'duplicate');
                }
            })
            ->orderBy('row_number')
            ->chunkById(self::BATCH_SIZE, function ($rows) use ($import, $tenant, $actor, $strategy): void {
                foreach ($rows as $row) {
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
            });

        $import->forceFill(['status' => 'committed'])->save();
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
        $existing = $this->findCustomer($tenant, $values);

        if ($existing !== null) {
            if ($strategy === 'skip') {
                return 'skipped';
            }
            $existing->fill($this->customerAttributes($values));
            $existing->active = true;
            $existing->save();

            return 'updated';
        }

        PosCustomer::create([
            'tenant_id' => $tenant->id,
            ...$this->customerAttributes($values),
            'active' => true,
        ]);

        return 'created';
    }

    /**
     * @param  array<string, string>  $values
     */
    private function findCustomer(Tenant $tenant, array $values): ?PosCustomer
    {
        $phone = $this->blank($values['phone'] ?? null);
        if ($phone !== null) {
            $digits = preg_replace('/\D+/', '', $phone) ?? '';
            $match = PosCustomer::where('tenant_id', $tenant->id)->get(['id', 'name', 'phone'])
                ->first(fn (PosCustomer $customer): bool => $this->phoneKey((string) ($customer->phone ?? '')) === $this->phoneKey($phone));
            if ($match !== null) {
                return PosCustomer::find($match->id);
            }
        }

        return PosCustomer::where('tenant_id', $tenant->id)
            ->whereRaw('LOWER(name) = ?', [mb_strtolower($values['name'])])
            ->first();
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
        return [
            'name' => $values['name'],
            'phone' => $this->blank($values['phone'] ?? null),
            'email' => $this->blank($values['email'] ?? null),
            'loyalty_id' => $this->blank($values['loyalty_id'] ?? null),
            'notes' => $this->blank($values['notes'] ?? null),
        ];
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

    private function normaliseStatus(string $value): string
    {
        return mb_strtolower(trim($value)) === 'inactive' ? 'inactive' : 'active';
    }

    private function blank(?string $value): ?string
    {
        $value = trim((string) $value);

        return $value === '' ? null : $value;
    }
}
