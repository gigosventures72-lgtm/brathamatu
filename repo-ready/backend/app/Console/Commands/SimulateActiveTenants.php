<?php

namespace App\Console\Commands;

use App\Models\Role;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

/**
 * Generate simulated active tenants with staff, customers, catalogue and POS
 * sales so the platform can be load-tested and capacity-planned at volume.
 *
 * Intended for staging/local environments — never run against production
 * without a deliberate decision, as it writes large volumes of demo data.
 */
class SimulateActiveTenants extends Command
{
    protected $signature = 'simulate:tenants
        {--tenants=10 : Number of simulated tenants to create}
        {--staff=4 : Staff users per tenant (excludes the owner)}
        {--customers=100 : POS customers per tenant}
        {--products=30 : Products (one variant each) per tenant}
        {--sales=200 : Completed POS sales per tenant}
        {--prefix=SIM : Name prefix for generated records}
        {--chunk=500 : Insert chunk size}';

    protected $description = 'Seed simulated active tenants with staff, customers, products and sales for load testing.';

    private string $passwordHash = '';

    public function handle(): int
    {
        $tenantCount = max(1, (int) $this->option('tenants'));
        $staffPerTenant = max(0, (int) $this->option('staff'));
        $customersPerTenant = max(0, (int) $this->option('customers'));
        $productsPerTenant = max(0, (int) $this->option('products'));
        $salesPerTenant = max(0, (int) $this->option('sales'));
        $prefix = strtoupper((string) $this->option('prefix'));
        $chunk = max(50, (int) $this->option('chunk'));
        $runToken = strtolower(Str::random(6));

        $this->passwordHash = Hash::make('Password1!');

        $ownerRole = Role::where('slug', 'business-owner')->first();
        $cashierRole = Role::where('slug', 'pos-cashier')->first();
        $managerRole = Role::where('slug', 'pos-manager')->first();

        if ($ownerRole === null || $cashierRole === null) {
            $this->error('Required roles are missing — run the RBAC seeder first.');

            return self::FAILURE;
        }

        $bar = $this->output->createProgressBar($tenantCount);
        $bar->start();

        for ($index = 1; $index <= $tenantCount; $index++) {
            $this->simulateTenant(
                $index,
                $prefix,
                $staffPerTenant,
                $customersPerTenant,
                $productsPerTenant,
                $salesPerTenant,
                $chunk,
                $runToken,
                [$ownerRole->id, $cashierRole->id, $managerRole?->id],
            );
            $bar->advance();
        }

        $bar->finish();
        $this->newLine(2);
        $this->info("Simulated {$tenantCount} tenant(s) with staff, customers, products and sales.");

        return self::SUCCESS;
    }

    /**
     * @param  array<int, int|null>  $roleIds
     */
    private function simulateTenant(
        int $index,
        string $prefix,
        int $staffCount,
        int $customerCount,
        int $productCount,
        int $saleCount,
        int $chunk,
        string $runToken,
        array $roleIds,
    ): void {
        DB::transaction(function () use ($index, $prefix, $staffCount, $customerCount, $productCount, $saleCount, $chunk, $runToken, $roleIds): void {
            $this->simulateTenantData($index, $prefix, $staffCount, $customerCount, $productCount, $saleCount, $chunk, $runToken, $roleIds);
        });
    }

    /**
     * @param  array<int, int|null>  $roleIds
     */
    private function simulateTenantData(
        int $index,
        string $prefix,
        int $staffCount,
        int $customerCount,
        int $productCount,
        int $saleCount,
        int $chunk,
        string $runToken,
        array $roleIds,
    ): void {
        $now = now();
        $slug = str_pad((string) $index, 5, '0', STR_PAD_LEFT).'-'.$runToken;

        $tenantId = DB::table('tenants')->insertGetId([
            'uuid' => (string) Str::ulid(),
            'name' => "{$prefix} Tenant {$slug}",
            'email' => "ops{$slug}@{$prefix}.test",
            'phone' => '+2547'.str_pad((string) random_int(10000000, 99999999), 8, '0', STR_PAD_LEFT),
            'status' => 'active',
            'operating_mode' => 'brathamatu_pos',
            'requested_modules' => json_encode(['pos', 'stocktaking']),
            'timezone' => 'Africa/Nairobi',
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        $branchId = DB::table('branches')->insertGetId([
            'uuid' => (string) Str::ulid(),
            'tenant_id' => $tenantId,
            'name' => "{$prefix} Branch {$slug}",
            'code' => "{$prefix}-B{$slug}",
            'status' => 'active',
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        // Staff: one owner plus cashiers/managers.
        $staffRows = [];
        $membershipRows = [];
        $roleRows = [];
        $staffTotal = 1 + $staffCount;
        for ($s = 0; $s < $staffTotal; $s++) {
            $email = "staff{$slug}-{$s}@{$prefix}.test";
            $userId = DB::table('users')->insertGetId([
                'uuid' => (string) Str::ulid(),
                'name' => "{$prefix} Staff {$slug}-{$s}",
                'email' => $email,
                'password' => $this->passwordHash,
                'email_verified_at' => $now,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
            $staffRows[] = $userId;
            $membershipRows[] = [
                'tenant_id' => $tenantId,
                'user_id' => $userId,
                'status' => 'active',
                'joined_at' => $now,
                'created_at' => $now,
                'updated_at' => $now,
            ];
            $roleId = $s === 0 ? $roleIds[0] : ($s % 3 === 0 ? $roleIds[2] : $roleIds[1]);
            if ($roleId !== null) {
                $roleRows[] = [
                    'user_id' => $userId,
                    'role_id' => $roleId,
                    'tenant_id' => $tenantId,
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
            }
        }
        DB::table('tenant_memberships')->insert($membershipRows);
        DB::table('user_roles')->insert($roleRows);
        $ownerId = $staffRows[0];

        // POS setup: unit, terminal, one open shift.
        $unitId = DB::table('units_of_measure')->insertGetId([
            'uuid' => (string) Str::ulid(),
            'tenant_id' => $tenantId,
            'code' => 'PCS',
            'name' => 'Piece',
            'dimension' => 'count',
            'factor_to_base' => 1,
            'is_base' => true,
            'status' => 'active',
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        $terminalId = DB::table('pos_terminals')->insertGetId([
            'uuid' => (string) Str::ulid(),
            'tenant_id' => $tenantId,
            'branch_id' => $branchId,
            'name' => "Till {$slug}",
            'status' => 'active',
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        $shiftId = DB::table('pos_shifts')->insertGetId([
            'uuid' => (string) Str::ulid(),
            'tenant_id' => $tenantId,
            'terminal_id' => $terminalId,
            'opened_by' => $ownerId,
            'opening_float' => 2000,
            'expected_cash' => 0,
            'status' => 'open',
            'opened_at' => $now->copy()->subDays(2),
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        // Catalogue: products + one variant each.
        $variantIds = [];
        if ($productCount > 0) {
            $productRows = [];
            $variantRows = [];
            for ($p = 0; $p < $productCount; $p++) {
                $productRows[] = [
                    'uuid' => (string) Str::ulid(),
                    'tenant_id' => $tenantId,
                    'name' => "{$prefix} Product {$slug}-{$p}",
                    'status' => 'active',
                    'tracking_mode' => 'quantity',
                    'cost_price' => random_int(50, 2000),
                    'source_system' => 'manual',
                    'created_by' => $ownerId,
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
            }
            foreach (array_chunk($productRows, $chunk) as $productChunk) {
                DB::table('products')->insert($productChunk);
            }
            $productIds = DB::table('products')
                ->where('tenant_id', $tenantId)
                ->where('name', 'like', "{$prefix} Product {$slug}-%")
                ->orderBy('id')
                ->pluck('id');
            foreach ($productIds as $productId) {
                $variantRows[] = [
                    'uuid' => (string) Str::ulid(),
                    'tenant_id' => $tenantId,
                    'product_id' => $productId,
                    'name' => 'Standard',
                    'sku' => "SKU-{$slug}-{$productId}",
                    'base_unit_id' => $unitId,
                    'status' => 'active',
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
            }
            foreach (array_chunk($variantRows, $chunk) as $variantChunk) {
                DB::table('product_variants')->insert($variantChunk);
            }
            $variantIds = DB::table('product_variants')
                ->where('tenant_id', $tenantId)
                ->pluck('id')
                ->all();
        }

        // Customers.
        if ($customerCount > 0) {
            $rows = [];
            for ($c = 0; $c < $customerCount; $c++) {
                $rows[] = [
                    'uuid' => (string) Str::ulid(),
                    'tenant_id' => $tenantId,
                    'customer_number' => 'C-'.str_pad((string) ($c + 1), 5, '0', STR_PAD_LEFT),
                    'name' => "{$prefix} Customer {$slug}-{$c}",
                    'phone' => '+2547'.str_pad((string) random_int(10000000, 99999999), 8, '0', STR_PAD_LEFT),
                    'loyalty_id' => $c % 4 === 0 ? "LOY-{$slug}-{$c}" : null,
                    'reward_member' => $c % 4 === 0,
                    'credit_limit' => $c % 5 === 0 ? 5000 : 0,
                    'active' => true,
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
            }
            foreach (array_chunk($rows, $chunk) as $customerChunk) {
                DB::table('pos_customers')->insert($customerChunk);
            }
        }
        $customerIds = DB::table('pos_customers')->where('tenant_id', $tenantId)->pluck('id')->all();

        // Sales with items and payments.
        if ($saleCount > 0 && $variantIds !== []) {
            $saleRows = [];
            $saleMeta = [];
            for ($sale = 0; $sale < $saleCount; $sale++) {
                $itemCount = random_int(1, 3);
                $picked = $variantIds;
                shuffle($picked);
                $picked = array_slice($picked, 0, $itemCount);
                $subtotal = 0.0;
                $tax = 0.0;
                $items = [];
                foreach ($picked as $variantId) {
                    $qty = random_int(1, 5);
                    $price = random_int(50, 3000);
                    $line = $qty * $price;
                    $lineTax = round($line * 0.16, 2);
                    $subtotal += $line;
                    $tax += $lineTax;
                    $items[] = [
                        'uuid' => (string) Str::ulid(),
                        'variant_id' => $variantId,
                        'product_name' => "Product {$variantId}",
                        'sku' => "SKU-{$slug}-{$variantId}",
                        'quantity' => $qty,
                        'unit' => 'pcs',
                        'unit_price' => $price,
                        'line_total' => $line,
                        'tax_amount' => $lineTax,
                        'discount_amount' => 0,
                        'created_at' => $now,
                        'updated_at' => $now,
                    ];
                }
                $discount = random_int(0, 5) === 0 ? round($subtotal * 0.05, 2) : 0.0;
                $total = round($subtotal + $tax - $discount, 2);
                $method = ['cash', 'mpesa', 'card'][random_int(0, 2)];
                $cashierId = $staffRows[array_rand($staffRows)];
                $createdAt = $now->copy()->subSeconds(random_int(0, 30 * 24 * 3600));
                $reference = "SIM-{$slug}-{$sale}";
                $saleRows[] = [
                    'uuid' => (string) Str::ulid(),
                    'reference' => $reference,
                    'tenant_id' => $tenantId,
                    'branch_id' => $branchId,
                    'terminal_id' => $terminalId,
                    'shift_id' => $shiftId,
                    'user_id' => $cashierId,
                    'customer_id' => $customerIds !== [] && random_int(0, 2) > 0 ? $customerIds[array_rand($customerIds)] : null,
                    'status' => 'completed',
                    'source' => 'pos',
                    'subtotal' => round($subtotal, 2),
                    'tax_amount' => round($tax, 2),
                    'discount_amount' => $discount,
                    'total_amount' => $total,
                    'currency' => 'KES',
                    'payment_method' => $method,
                    'cash_tendered' => $method === 'cash' ? $total + 100 : null,
                    'cash_change' => $method === 'cash' ? 100.0 : null,
                    'receipt_number' => 'RCP-'.$reference,
                    'created_at' => $createdAt,
                    'updated_at' => $createdAt,
                ];
                $saleMeta[] = ['items' => $items, 'total' => $total, 'method' => $method, 'cashier' => $cashierId, 'created_at' => $createdAt];
            }

            foreach (array_chunk($saleRows, $chunk) as $saleChunk) {
                DB::table('pos_sales')->insert($saleChunk);
            }

            // Map references back to sale ids for items/payments.
            $saleIds = DB::table('pos_sales')
                ->where('tenant_id', $tenantId)
                ->where('reference', 'like', "SIM-{$slug}-%")
                ->pluck('id', 'reference');

            $itemRows = [];
            $paymentRows = [];
            foreach ($saleMeta as $metaIndex => $meta) {
                $reference = "SIM-{$slug}-{$metaIndex}";
                $saleId = $saleIds[$reference] ?? null;
                if ($saleId === null) {
                    continue;
                }
                foreach ($meta['items'] as $item) {
                    $item['sale_id'] = $saleId;
                    $itemRows[] = $item;
                }
                $paymentRows[] = [
                    'uuid' => (string) Str::ulid(),
                    'tenant_id' => $tenantId,
                    'sale_id' => $saleId,
                    'method' => $meta['method'],
                    'amount' => $meta['total'],
                    'reference' => $meta['method'] === 'cash' ? null : 'SIM-REF-'.$reference,
                    'created_at' => $meta['created_at'],
                    'updated_at' => $meta['created_at'],
                ];
            }
            foreach (array_chunk($itemRows, $chunk) as $itemChunk) {
                DB::table('pos_sale_items')->insert($itemChunk);
            }
            foreach (array_chunk($paymentRows, $chunk) as $paymentChunk) {
                DB::table('pos_sale_payments')->insert($paymentChunk);
            }
        }
    }
}
