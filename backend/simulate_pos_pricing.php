<?php

// Local simulation helper: provisions a tenant with a cashier, a priced
// product, a terminal and an open shift, then prints API credentials so the
// sale-with-price-override flow can be exercised over real HTTP requests.

use App\Models\BusinessCapability;
use App\Models\PosShift;
use App\Models\PosTerminal;
use App\Models\Product;
use App\Models\Tenant;
use App\Models\TenantEntitlement;
use App\Models\User;
use App\Services\Catalogue\UnitService;
use App\Services\Pos\PosService;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\Hash;

require __DIR__.'/vendor/autoload.php';
$app = require __DIR__.'/bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();

$email = 'sim-cashier@brathamatu.local';

$user = User::where('email', $email)->first();
if ($user === null) {
    $user = User::create([
        'name' => 'Sim Cashier',
        'email' => $email,
        'password' => Hash::make('Sim@12345'),
        'email_verified_at' => now(),
    ]);
}

$tenant = Tenant::where('status', 'active')->first()
    ?? Tenant::create(['name' => 'Simulation Shop', 'status' => 'active']);

$tenant->memberships()->firstOrCreate(
    ['user_id' => $user->id],
    ['status' => 'active', 'joined_at' => now()],
);
$user->assignRole('pos-cashier', $tenant->id);

$capability = BusinessCapability::query()->where('slug', 'pos.sales')->first();
if ($capability !== null) {
    TenantEntitlement::query()->firstOrCreate(
        [
            'tenant_id' => $tenant->id,
            'capability_entitlement_id' => $capability->entitlement->id,
        ],
        ['status' => 'active', 'value' => true],
    );
}

$product = Product::where('tenant_id', $tenant->id)->where('name', 'Simulated Cola 500ml')->first();
if ($product === null) {
    $owner = $tenant->memberships()->first()?->user
        ?? User::create([
            'name' => 'Sim Owner',
            'email' => 'sim-owner@brathamatu.local',
            'password' => Hash::make('Sim@12345'),
            'email_verified_at' => now(),
        ]);
    $tenant->memberships()->firstOrCreate(
        ['user_id' => $owner->id],
        ['status' => 'active', 'joined_at' => now()],
    );
    $owner->assignRole('business-owner', $tenant->id);

    $product = Product::create([
        'tenant_id' => $tenant->id,
        'name' => 'Simulated Cola 500ml',
        'status' => 'active',
        'tracking_mode' => 'quantity',
        'created_by' => $owner->id,
    ]);
    $unit = app(UnitService::class)->ensure($tenant->id, 'piece');
    $variant = $product->variants()->create([
        'tenant_id' => $tenant->id,
        'sku' => 'SIM-COLA-500',
        'name' => '500ml',
        'base_unit_id' => $unit->id,
        'attributes' => ['retail_price' => 120.0],
        'status' => 'active',
    ]);
    $variantId = $variant->uuid;
} else {
    $variantId = $product->variants()->value('uuid');
}

if ($variantId === null) {
    $unit = app(UnitService::class)->ensure($tenant->id, 'piece');
    $variant = $product->variants()->create([
        'tenant_id' => $tenant->id,
        'sku' => 'SIM-COLA-500',
        'name' => '500ml',
        'base_unit_id' => $unit->id,
        'attributes' => ['retail_price' => 120.0],
        'status' => 'active',
    ]);
    $variantId = $variant->uuid;
}

$service = $app->make(PosService::class);
$terminal = PosTerminal::where('tenant_id', $tenant->id)->where('name', 'Sim Till')->first();
if ($terminal === null) {
    $payload = $service->createTerminal($tenant, ['name' => 'Sim Till'], $user);
    $terminal = PosTerminal::where('uuid', $payload['id'])->firstOrFail();
}

// Ensure an open shift exists for the cashier on this terminal.
$openShift = PosShift::where('terminal_id', $terminal->id)
    ->whereNull('closed_at')
    ->where('opened_by', $user->id)
    ->first();
if ($openShift === null) {
    $service->openShift($terminal, ['opening_float' => 1000], $user);
    $openShift = PosShift::where('terminal_id', $terminal->id)->latest('id')->first();
}

echo json_encode([
    'tenant_uuid' => $tenant->uuid,
    'tenant_name' => $tenant->name,
    'cashier_token' => $user->createToken('sim')->plainTextToken,
    'terminal_uuid' => $terminal->uuid,
    'variant_uuid' => $variantId,
    'open_shift' => $openShift?->uuid,
], JSON_PRETTY_PRINT).PHP_EOL;
