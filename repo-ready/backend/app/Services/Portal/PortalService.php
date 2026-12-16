<?php

namespace App\Services\Portal;

use App\Models\PosCustomer;
use App\Models\PosPurchase;
use App\Models\PosSale;
use App\Models\PosSupplier;
use App\Models\ProductVariant;
use App\Models\Role;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Services\Notifications\NotificationService;
use App\Services\Pos\PosService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

final class PortalService
{
    public function __construct(
        private readonly PosService $pos,
        private readonly NotificationService $notifications,
    ) {}

    /**
     * Grant (or re-grant) portal access for a customer or supplier record.
     * Creates the login account when needed with a one-time temporary
     * password that must be changed on first sign-in.
     *
     * @return array{email: string, temporary_password: ?string, user_name: string, portal_user_id: string, created: bool}
     */
    public function grantAccess(Tenant $tenant, PosCustomer|PosSupplier $subject, string $type, ?string $email, User $actor): array
    {
        $loginEmail = Str::lower(trim((string) ($email ?? $subject->email)));
        if ($loginEmail === '' || ! filter_var($loginEmail, FILTER_VALIDATE_EMAIL)) {
            throw ValidationException::withMessages([
                'email' => ['A valid login email is required for portal access.'],
            ]);
        }

        $roleSlug = $type === 'supplier' ? 'supplier-portal' : 'customer-portal';
        $role = Role::where('slug', $roleSlug)->where('scope', 'tenant')->first();
        if ($role === null) {
            throw ValidationException::withMessages([
                'portal' => ['Portal access is not available yet — run the latest migrations.'],
            ]);
        }

        return DB::transaction(function () use ($tenant, $subject, $type, $loginEmail, $role): array {
            $user = User::whereRaw('LOWER(email) = ?', [$loginEmail])->first();
            $temporaryPassword = null;
            $created = false;

            if ($user === null) {
                $temporaryPassword = Str::password(24);
                $user = new User;
                $user->forceFill([
                    'name' => $subject->name,
                    'email' => $loginEmail,
                    'password' => Hash::make($temporaryPassword),
                    'email_verified_at' => now(),
                    'must_change_password' => true,
                ]);
                $user->save();
                $created = true;
            }

            TenantMembership::query()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'user_id' => $user->id],
                ['status' => 'active', 'joined_at' => now()],
            );

            $user->roles()->syncWithoutDetaching([$role->id => ['tenant_id' => $tenant->id]]);

            $conflict = $type === 'supplier'
                ? PosSupplier::where('tenant_id', $tenant->id)->where('portal_user_id', $user->id)->whereKeyNot($subject->id)->exists()
                : PosCustomer::where('tenant_id', $tenant->id)->where('portal_user_id', $user->id)->whereKeyNot($subject->id)->exists();
            if ($conflict) {
                throw ValidationException::withMessages([
                    'email' => ['This login is already linked to another '.($type === 'supplier' ? 'supplier' : 'customer').' portal account.'],
                ]);
            }

            if ($type === 'supplier') {
                /** @var PosSupplier $subject */
                $subject->forceFill(['portal_user_id' => $user->id])->save();
            } else {
                /** @var PosCustomer $subject */
                $subject->forceFill(['portal_user_id' => $user->id])->save();
            }

            return [
                'email' => $loginEmail,
                'temporary_password' => $temporaryPassword,
                'user_name' => $user->name,
                'portal_user_id' => $user->uuid,
                'created' => $created,
            ];
        });
    }

    /**
     * Revoke portal access: removes the portal role and unlinks the record.
     * The user account itself is kept — they may hold other roles.
     */
    public function revokeAccess(Tenant $tenant, PosCustomer|PosSupplier $subject, string $type): void
    {
        $roleSlug = $type === 'supplier' ? 'supplier-portal' : 'customer-portal';
        $role = Role::where('slug', $roleSlug)->where('scope', 'tenant')->first();

        DB::transaction(function () use ($tenant, $subject, $role): void {
            $userId = $subject->portal_user_id;
            if ($userId !== null) {
                $user = User::find($userId);
                if ($user !== null && $role !== null) {
                    $user->roles()->newPivotStatement()
                        ->where('user_id', $user->id)
                        ->where('role_id', $role->id)
                        ->where('tenant_id', $tenant->id)
                        ->delete();
                }
                $subject->forceFill(['portal_user_id' => null])->save();
            }
        });
    }

    /**
     * Resolve which portal subject (customer or supplier) a user is linked
     * to inside a tenant.
     *
     * @return array{type: string, subject: PosCustomer|PosSupplier}|null
     */
    public function subjectFor(User $user, Tenant $tenant): ?array
    {
        $customer = PosCustomer::where('tenant_id', $tenant->id)
            ->where('portal_user_id', $user->id)
            ->first();
        if ($customer !== null) {
            return ['type' => 'customer', 'subject' => $customer];
        }

        $supplier = PosSupplier::where('tenant_id', $tenant->id)
            ->where('portal_user_id', $user->id)
            ->first();
        if ($supplier !== null) {
            return ['type' => 'supplier', 'subject' => $supplier];
        }

        return null;
    }

    /**
     * Dashboard payload for the resolved portal subject.
     *
     * @return array<string, mixed>
     */
    public function overview(Tenant $tenant, User $user): array
    {
        $link = $this->subjectFor($user, $tenant);
        if ($link === null) {
            throw ValidationException::withMessages(['portal' => ['No portal account is linked to your login.']]);
        }

        if ($link['type'] === 'customer') {
            /** @var PosCustomer $customer */
            $customer = $link['subject'];
            // Portal customers must never see cost price or profit — strip it.
            $profile = $this->pos->customerProfile($tenant, $customer, false);

            return [
                'type' => 'customer',
                'tenant' => ['id' => $tenant->uuid, 'name' => $tenant->name],
                'customer' => $profile['customer'],
                'stats' => $profile['stats'],
                'sales' => $profile['sales'],
                'payments' => $profile['payments'],
            ];
        }

        /** @var PosSupplier $supplier */
        $supplier = $link['subject'];
        $purchases = PosPurchase::where('tenant_id', $tenant->id)
            ->where('supplier_id', $supplier->id)
            ->with(['items.variant', 'branch'])
            ->orderByDesc('created_at')
            ->limit(100)
            ->get();

        $active = $purchases->whereIn('status', ['pending', 'ordered', 'partial']);

        return [
            'type' => 'supplier',
            'tenant' => ['id' => $tenant->uuid, 'name' => $tenant->name],
            'supplier' => [
                'id' => $supplier->uuid,
                'name' => $supplier->name,
                'contact_person' => $supplier->contact_person,
                'phone' => $supplier->phone,
                'email' => $supplier->email,
                'address' => $supplier->address,
                'tax_pin' => $supplier->tax_pin,
            ],
            'stats' => [
                'total_purchases' => $purchases->count(),
                'open_orders' => $active->count(),
                'lifetime_total' => round((float) $purchases->sum('total_amount'), 2),
                'last_order_at' => $purchases->first()?->created_at?->toIso8601String(),
            ],
            'purchases' => $purchases->map(fn (PosPurchase $purchase) => [
                'id' => $purchase->uuid,
                'reference' => $purchase->reference,
                'status' => $purchase->status,
                'branch' => $purchase->branch?->name,
                'subtotal' => (float) $purchase->subtotal,
                'tax_amount' => (float) $purchase->tax_amount,
                'total_amount' => (float) $purchase->total_amount,
                'currency' => $purchase->currency,
                'notes' => $purchase->notes,
                'created_at' => $purchase->created_at?->toIso8601String(),
                'items' => $purchase->items->map(fn ($item) => [
                    'product_name' => $item->product_name,
                    'sku' => $item->sku,
                    'quantity' => (float) $item->quantity,
                    'unit' => $item->unit,
                    'unit_cost' => (float) $item->unit_cost,
                    'line_total' => (float) $item->line_total,
                ])->all(),
            ])->all(),
        ];
    }

    /**
     * Products exactly as they appear on the tenant's POS — cost data stripped.
     *
     * @param  array<string, mixed>  $filters
     * @return array<string, mixed>
     */
    public function products(Tenant $tenant, array $filters): array
    {
        $result = $this->pos->searchProducts($tenant, $filters);

        $result['products'] = collect($result['products'])->map(fn (array $product) => [
            'id' => $product['id'],
            'name' => $product['name'],
            'image_url' => $product['image_url'] ?? null,
            'brand' => $product['brand'] ?? null,
            'category' => $product['category'] ?? null,
            'description' => $product['description'] ?? null,
            'base_unit' => $product['base_unit'] ?? null,
            'variants' => collect($product['variants'] ?? [])->map(function (array $variant) use ($product): array {
                $sellingPrice = $variant['selling_price'] ?? null;
                $attributes = $variant['attributes'] ?? [];
                $attributeCost = is_array($attributes)
                    ? ($attributes['cost_price'] ?? null)
                    : ($attributes->cost_price ?? null);
                $costPrice = $attributeCost ?? $product['cost_price'] ?? null;
                $belowCost = is_numeric($sellingPrice) && is_numeric($costPrice)
                    && (float) $sellingPrice <= (float) $costPrice;

                return [
                    'id' => $variant['id'],
                    'name' => $variant['name'],
                    'sku' => $variant['sku'],
                    'base_unit' => $variant['base_unit'] ?? null,
                    'selling_price' => $sellingPrice,
                    'below_cost' => $belowCost,
                ];
            })->values()->all(),
        ])->values()->all();

        return $result;
    }

    /**
     * Customer statement for the portal-linked customer.
     *
     * @return array<string, mixed>
     */
    public function statement(Tenant $tenant, User $user): array
    {
        $link = $this->subjectFor($user, $tenant);
        abort_unless($link !== null && $link['type'] === 'customer', 403, 'No customer portal account is linked to your login.');

        return $this->pos->customerStatement($tenant, $link['subject']);
    }

    /**
     * Receipts and records for the portal-linked customer or supplier.
     *
     * @return array<string, mixed>
     */
    public function receipts(Tenant $tenant, User $user): array
    {
        $link = $this->subjectFor($user, $tenant);
        abort_unless($link !== null, 403, 'No portal account is linked to your login.');

        if ($link['type'] === 'customer') {
            /** @var PosCustomer $customer */
            $customer = $link['subject'];

            $sales = PosSale::query()
                ->where('tenant_id', $tenant->id)
                ->where('customer_id', $customer->id)
                ->whereIn('status', ['completed', 'partially_returned', 'returned'])
                ->with(['items', 'payments', 'returns'])
                ->orderByDesc('created_at')
                ->limit(100)
                ->get();

            $records = $sales->map(fn (PosSale $sale) => [
                'kind' => 'sale',
                'id' => $sale->uuid,
                'reference' => $sale->receipt_number ?: $sale->reference,
                'order_reference' => $sale->reference,
                'date' => $sale->created_at?->toIso8601String(),
                'status' => $sale->status,
                'description' => 'Sale receipt',
                'total' => round((float) $sale->total_amount, 2),
                'currency' => $sale->currency,
                'items' => $sale->items->map(fn ($item) => [
                    'name' => $item->product_name,
                    'sku' => $item->sku,
                    'quantity' => (float) $item->quantity,
                    'unit' => $item->unit,
                    'unit_price' => (float) $item->unit_price,
                    'line_total' => (float) $item->line_total,
                ])->all(),
                'payments' => $sale->payments->map(fn ($payment) => [
                    'method' => $payment->method,
                    'amount' => (float) $payment->amount,
                    'reference' => $payment->reference,
                    'date' => $payment->created_at?->toIso8601String(),
                ])->all(),
                'returns' => $sale->returns->where('status', 'completed')->map(fn ($return) => [
                    'reference' => $return->reference,
                    'total' => round((float) $return->total_amount, 2),
                    'date' => ($return->returned_at ?? $return->created_at)?->toIso8601String(),
                ])->values()->all(),
            ])->all();

            return [
                'type' => 'customer',
                'tenant' => ['id' => $tenant->uuid, 'name' => $tenant->name],
                'subject' => ['id' => $customer->uuid, 'name' => $customer->name],
                'receipts' => $records,
            ];
        }

        /** @var PosSupplier $supplier */
        $supplier = $link['subject'];

        $purchases = PosPurchase::where('tenant_id', $tenant->id)
            ->where('supplier_id', $supplier->id)
            ->with(['items', 'branch'])
            ->orderByDesc('created_at')
            ->limit(100)
            ->get();

        return [
            'type' => 'supplier',
            'tenant' => ['id' => $tenant->uuid, 'name' => $tenant->name],
            'subject' => ['id' => $supplier->uuid, 'name' => $supplier->name],
            'receipts' => $purchases->map(fn (PosPurchase $purchase) => [
                'kind' => 'purchase_order',
                'id' => $purchase->uuid,
                'reference' => $purchase->reference,
                'date' => $purchase->created_at?->toIso8601String(),
                'status' => $purchase->status,
                'description' => 'Purchase order '.$purchase->reference.($purchase->branch ? ' · '.$purchase->branch->name : ''),
                'total' => round((float) $purchase->total_amount, 2),
                'subtotal' => round((float) $purchase->subtotal, 2),
                'tax' => round((float) $purchase->tax_amount, 2),
                'currency' => $purchase->currency,
                'notes' => $purchase->notes,
                'items' => $purchase->items->map(fn ($item) => [
                    'name' => $item->product_name,
                    'sku' => $item->sku,
                    'quantity' => (float) $item->quantity,
                    'unit' => $item->unit,
                    'unit_price' => (float) $item->unit_cost,
                    'line_total' => (float) $item->line_total,
                ])->all(),
            ])->all(),
        ];
    }

    /**
     * Record an order request from a portal customer and alert tenant admins.
     *
     * @param  array<int, array{variant_id: string, quantity: float}>  $items
     */
    public function orderRequest(Tenant $tenant, User $user, array $items, ?string $note): array
    {
        $link = $this->subjectFor($user, $tenant);
        abort_unless($link !== null && $link['type'] === 'customer', 403, 'No customer portal account is linked to your login.');

        /** @var PosCustomer $customer */
        $customer = $link['subject'];

        $lines = [];
        foreach ($items as $item) {
            $variant = ProductVariant::query()
                ->where('tenant_id', $tenant->id)
                ->where('uuid', (string) $item['variant_id'])
                ->where('status', 'active')
                ->with('product:id,name')
                ->first();
            if ($variant === null) {
                throw ValidationException::withMessages([
                    'items' => ['One of the requested products is no longer available.'],
                ]);
            }
            $lines[] = [
                'variant_id' => $variant->uuid,
                'product_name' => $variant->product?->name ?? $variant->sku,
                'sku' => $variant->sku,
                'quantity' => (float) $item['quantity'],
            ];
        }

        $admins = User::query()
            ->whereHas('memberships', fn ($query) => $query
                ->where('tenant_id', $tenant->id)
                ->where('status', 'active'))
            ->whereHas('roles', fn ($query) => $query
                ->where('user_roles.tenant_id', $tenant->id)
                ->whereIn('roles.slug', ['business-owner', 'business-admin', 'pos-manager']))
            ->get();

        $summary = collect($lines)
            ->map(fn (array $line) => "{$line['quantity']} × {$line['product_name']}")
            ->implode(', ');

        $this->notifications->notify(
            $admins,
            'portal_order_request',
            "Portal order request — {$customer->name}",
            trim(($note ? $note.' — ' : '').$summary),
            [
                'customer_id' => $customer->uuid,
                'items' => $lines,
                'note' => $note,
            ],
            $tenant->id,
        );

        return ['received' => true, 'items' => count($lines)];
    }
}
