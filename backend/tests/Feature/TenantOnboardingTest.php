<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\Product;
use App\Models\StockLocation;
use App\Models\StocktakeJob;
use App\Models\Tenant;
use App\Models\TenantActivity;
use App\Models\User;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class TenantOnboardingTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RbacSeeder::class);
    }

    public function test_tenant_owner_can_save_and_resume_optional_onboarding_steps(): void
    {
        $tenant = Tenant::create(['name' => 'Green Valley', 'status' => 'active']);
        $owner = User::factory()->create();
        $tenant->memberships()->create([
            'user_id' => $owner->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        $owner->assignRole('business-owner', $tenant->id);
        $this->withToken($owner->createToken('test')->plainTextToken);

        $this->getJson("/api/v1/tenants/{$tenant->uuid}/onboarding")
            ->assertOk()
            ->assertJsonPath('data.steps.0.status', 'completed')
            ->assertJsonPath('data.steps.1.id', 'business-profile')
            ->assertJsonPath('data.steps.2.status', 'pending')
            ->assertJsonPath('data.steps.2.id', 'activities')
            ->assertJsonPath('data.steps.3.id', 'branches')
            ->assertJsonPath('data.steps.6.required', true)
            ->assertJsonPath('data.steps.6.title', 'First stock-taking request')
            ->assertJsonPath('data.readiness_status', 'in_progress');

        $this->patchJson("/api/v1/tenants/{$tenant->uuid}/onboarding/locations", [
            'action' => 'continue',
        ])->assertOk()
            ->assertJsonPath('data.current_step', 'locations');

        $this->patchJson("/api/v1/tenants/{$tenant->uuid}/onboarding/departments", [
            'action' => 'skip',
        ])->assertOk()
            ->assertJsonPath('data.steps.7.status', 'skipped');

        $this->getJson("/api/v1/tenants/{$tenant->uuid}/onboarding")
            ->assertOk()
            ->assertJsonPath('data.steps.7.status', 'skipped');

        $this->patchJson("/api/v1/tenants/{$tenant->uuid}/onboarding/departments", [
            'action' => 'resume',
        ])->assertOk()
            ->assertJsonPath('data.steps.7.status', 'pending');

        $this->patchJson("/api/v1/tenants/{$tenant->uuid}/onboarding/business-profile", [
            'action' => 'skip',
        ])->assertUnprocessable();
    }

    public function test_tenant_onboarding_is_isolated_and_finish_requires_required_steps(): void
    {
        $tenant = Tenant::create(['name' => 'Green Valley', 'status' => 'active']);
        $otherTenant = Tenant::create(['name' => 'Other Shop', 'status' => 'active']);
        TenantActivity::create([
            'tenant_id' => $tenant->id,
            'name' => 'Primary activity',
            'status' => 'active',
            'is_primary' => true,
        ]);
        $owner = User::factory()->create();
        $tenant->memberships()->create([
            'user_id' => $owner->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        $owner->assignRole('business-owner', $tenant->id);
        $this->withToken($owner->createToken('test')->plainTextToken);

        $this->getJson("/api/v1/tenants/{$otherTenant->uuid}/onboarding")->assertForbidden();

        $this->patchJson("/api/v1/tenants/{$tenant->uuid}/onboarding/final-review", [
            'action' => 'finish',
        ])->assertUnprocessable()
            ->assertJsonPath('error.message', 'Complete the required Branches step before finishing setup.');
    }

    public function test_finish_succeeds_once_all_required_steps_are_complete(): void
    {
        $tenant = Tenant::create([
            'name' => 'Ready Mart',
            'status' => 'active',
            'timezone' => 'Africa/Nairobi',
        ]);
        $owner = User::factory()->create();
        $tenant->memberships()->create([
            'user_id' => $owner->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        $owner->assignRole('business-owner', $tenant->id);

        TenantActivity::create([
            'tenant_id' => $tenant->id,
            'name' => 'Retail',
            'status' => 'active',
            'is_primary' => true,
        ]);
        $branch = Branch::create(['tenant_id' => $tenant->id, 'name' => 'Main', 'status' => 'active']);
        StockLocation::create(['tenant_id' => $tenant->id, 'branch_id' => $branch->id, 'name' => 'Floor']);
        Product::create([
            'tenant_id' => $tenant->id,
            'name' => 'Sugar 1kg',
            'status' => 'active',
            'tracking_mode' => 'quantity',
        ]);
        StocktakeJob::create([
            'tenant_id' => $tenant->id,
            'reference' => 'STJ-FINISH-'.strtoupper(bin2hex(random_bytes(3))),
            'title' => 'First count',
            'status' => 'submitted',
            'submitted_at' => now(),
        ]);

        $this->actingAs($owner)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/onboarding/final-review", [
                'action' => 'finish',
            ])->assertOk()
            ->assertJsonPath('data.finished_at', fn ($value) => filled($value));
    }

    public function test_upgraded_tenants_get_module_aware_required_steps(): void
    {
        // Stocktake-first tenant that upgraded operating mode to BrathaMatu POS:
        // POS steps become required even though 'pos' is absent from requested_modules.
        $upgradedStocktake = Tenant::create([
            'name' => 'Upgraded Mart',
            'status' => 'active',
            'requested_modules' => ['stocktaking'],
            'operating_mode' => 'brathamatu_pos',
        ]);
        // POS-first tenant that added stocktaking.
        $upgradedPos = Tenant::create([
            'name' => 'Upgraded POS',
            'status' => 'active',
            'requested_modules' => ['pos', 'stocktaking'],
            'operating_mode' => 'brathamatu_pos',
        ]);
        foreach ([$upgradedStocktake, $upgradedPos] as $tenant) {
            $owner = User::factory()->create();
            $tenant->memberships()->create([
                'user_id' => $owner->id,
                'status' => 'active',
                'joined_at' => now(),
            ]);
            $owner->assignRole('business-owner', $tenant->id);
        }

        $stocktakeOwner = User::whereHas('memberships', fn ($q) => $q->where('tenant_id', $upgradedStocktake->id))->firstOrFail();
        $posOwner = User::whereHas('memberships', fn ($q) => $q->where('tenant_id', $upgradedPos->id))->firstOrFail();

        $response = $this->actingAs($stocktakeOwner)
            ->getJson("/api/v1/tenants/{$upgradedStocktake->uuid}/onboarding")->assertOk();
        $this->assertTrue($response->json('data.pos_enabled'));
        $this->assertTrue($response->json('data.stocktaking_enabled'));
        $blockers = $response->json('data.readiness_blockers');
        $this->assertContains('operations', $blockers);
        $this->assertContains('stocktake-readiness', $blockers);
        $stepIds = collect($response->json('data.steps'))->pluck('id');
        $this->assertTrue($stepIds->contains('pos-first-sale'));

        $response = $this->actingAs($posOwner)
            ->getJson("/api/v1/tenants/{$upgradedPos->uuid}/onboarding")->assertOk();
        $this->assertTrue($response->json('data.pos_enabled'));
        $this->assertTrue($response->json('data.stocktaking_enabled'));
        $blockers = $response->json('data.readiness_blockers');
        $this->assertContains('operations', $blockers);
        $this->assertContains('stocktake-readiness', $blockers);
    }
}
