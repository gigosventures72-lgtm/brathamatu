<?php

namespace Database\Seeders;

use App\Models\BusinessCapability;
use App\Models\CapabilityEntitlement;
use App\Models\ConfigurationPack;
use App\Models\ConfigurationPackVersion;
use App\Models\ConfigurationRule;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;

class CapabilityConfigurationSeeder extends Seeder
{
    public function run(): void
    {
        $capabilities = [
            'catalogue.core' => ['Product catalogue', 'Core product catalogue management.', 'low'],
            'inventory.core' => ['Inventory control', 'Core stock and inventory operations.', 'low'],
            'pos.sales' => ['Point of sale', 'Point-of-sale sales and checkout workflows.', 'low'],
            'stocktaking.core' => ['Stocktaking', 'Core stocktaking workflows.', 'low'],
            'analytics.advanced' => ['Advanced analytics', 'Advanced reporting and analytics.', 'low'],
            'offline.pos' => ['Offline point of sale', 'Offline POS operation and synchronization.', 'high'],
            'managed-stocktaking' => ['Managed stocktaking', 'Managed stocktaking marketplace workflows.', 'high'],
        ];

        foreach ($capabilities as $slug => [$name, $description, $riskLevel]) {
            $capability = BusinessCapability::query()->updateOrCreate(
                ['slug' => $slug],
                [
                    'name' => $name,
                    'description' => $description,
                    'status' => 'active',
                    'risk_level' => $riskLevel,
                ],
            );

            CapabilityEntitlement::query()->updateOrCreate(
                ['business_capability_id' => $capability->id],
                [
                    'key' => $slug,
                    'value_type' => 'boolean',
                    'description' => $description,
                ],
            );
        }

        $relations = [
            ['offline.pos', 'pos.sales', 'requires'],
            ['managed-stocktaking', 'stocktaking.core', 'requires'],
            ['pos.sales', 'stocktaking.core', 'includes'],
        ];
        foreach ($relations as [$slug, $relatedSlug, $relationship]) {
            $capability = BusinessCapability::query()->where('slug', $slug)->firstOrFail();
            $related = BusinessCapability::query()->where('slug', $relatedSlug)->firstOrFail();
            DB::table('capability_relations')->updateOrInsert(
                [
                    'capability_id' => $capability->id,
                    'related_capability_id' => $related->id,
                    'relationship' => $relationship,
                ],
                ['updated_at' => now(), 'created_at' => now()],
            );
        }

        $rules = [
            [
                'key' => 'ui.dashboard.layout',
                'name' => 'Dashboard layout',
                'value_type' => 'object',
                'allowed_scopes' => ['tenant', 'activity', 'branch'],
                'risk_level' => 'low',
                'auto_apply' => true,
                'validation' => null,
            ],
            [
                'key' => 'pos.catalogue.sort_mode',
                'name' => 'POS product sort order',
                'value_type' => 'string',
                'allowed_scopes' => ['tenant', 'activity', 'branch', 'terminal'],
                'risk_level' => 'low',
                'auto_apply' => true,
                'validation' => ['enum' => ['name_asc', 'price_asc', 'popular']],
            ],
            [
                'key' => 'tax.rate',
                'name' => 'Tax rate',
                'value_type' => 'number',
                'allowed_scopes' => ['tenant', 'activity', 'branch'],
                'risk_level' => 'high',
                'auto_apply' => false,
                'validation' => ['min' => 0, 'max' => 100],
            ],
            [
                'key' => 'inventory.valuation_method',
                'name' => 'Inventory valuation method',
                'value_type' => 'string',
                'allowed_scopes' => ['tenant', 'activity'],
                'risk_level' => 'critical',
                'auto_apply' => false,
                'validation' => ['enum' => ['fifo', 'weighted_average']],
            ],
            [
                'key' => 'payments.settlement.method',
                'name' => 'Payment settlement method',
                'value_type' => 'string',
                'allowed_scopes' => ['tenant'],
                'risk_level' => 'critical',
                'auto_apply' => false,
                'validation' => ['enum' => ['manual', 'provider']],
            ],
        ];

        foreach ($rules as $rule) {
            ConfigurationRule::query()->updateOrCreate(
                ['key' => $rule['key']],
                [
                    ...$rule,
                    'is_system' => true,
                    'is_active' => true,
                ],
            );
        }

        $pack = ConfigurationPack::query()->updateOrCreate(
            ['slug' => 'retail-baseline'],
            [
                'name' => 'Retail baseline',
                'description' => 'Safe baseline defaults for general retail operations.',
                'industry_category_key' => 'retail-grocery',
                'status' => 'active',
            ],
        );

        $version = ConfigurationPackVersion::query()->firstOrCreate(
            ['configuration_pack_id' => $pack->id, 'version' => 1],
            [
                'status' => 'published',
                'configuration' => ['pos.catalogue.sort_mode' => 'name_asc'],
                'changelog' => 'Initial retail baseline.',
                'published_at' => now(),
            ],
        );

        if ($version->status === 'published') {
            $version->capabilities()->sync([
                BusinessCapability::query()->where('slug', 'catalogue.core')->value('id') => ['is_required' => true],
                BusinessCapability::query()->where('slug', 'inventory.core')->value('id') => ['is_required' => true],
                BusinessCapability::query()->where('slug', 'pos.sales')->value('id') => ['is_required' => false],
            ]);
        }
    }
}
