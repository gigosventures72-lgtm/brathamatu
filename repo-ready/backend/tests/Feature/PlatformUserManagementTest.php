<?php

namespace Tests\Feature;

use App\Mail\PasswordResetMail;
use App\Models\Role;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class PlatformUserManagementTest extends TestCase
{
    use RefreshDatabase;

    private function superAdmin(): User
    {
        $this->seed(RbacSeeder::class);
        $admin = User::factory()->create();
        $admin->assignRole('super-admin');

        return $admin;
    }

    private function token(User $user): string
    {
        return $user->createToken('test')->plainTextToken;
    }

    public function test_platform_users_index_lists_only_platform_role_holders(): void
    {
        $admin = $this->superAdmin();
        $staff = User::factory()->create(['email' => 'ops@brathamatu.test']);
        $staff->assignRole('operations-manager');
        $tenantUser = User::factory()->create();
        $tenant = Tenant::create(['name' => 'Green Valley', 'status' => 'active']);
        $tenantUser->assignRole('business-owner', $tenant->id);

        $this->withToken($this->token($admin))
            ->getJson('/api/v1/platform/users')
            ->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonFragment(['email' => 'ops@brathamatu.test'])
            ->assertJsonMissing(['email' => $tenantUser->email]);
    }

    public function test_platform_roles_endpoint_returns_platform_scoped_roles(): void
    {
        $admin = $this->superAdmin();
        Role::create(['slug' => 'tenant-only', 'name' => 'Tenant Only', 'scope' => 'tenant']);

        $this->withToken($this->token($admin))
            ->getJson('/api/v1/platform/roles')
            ->assertOk()
            ->assertJsonFragment(['slug' => 'super-admin'])
            ->assertJsonMissing(['slug' => 'tenant-only']);
    }

    public function test_inviting_a_platform_user_creates_account_and_sends_password_reset(): void
    {
        Mail::fake();
        $admin = $this->superAdmin();

        $this->withToken($this->token($admin))
            ->postJson('/api/v1/platform/users', [
                'name' => 'Ops Manager',
                'email' => 'Ops@BrathaMatu.test',
                'role_slug' => 'operations-manager',
            ])
            ->assertCreated()
            ->assertJsonPath('data.email', 'ops@brathamatu.test')
            ->assertJsonPath('data.must_change_password', true)
            ->assertJsonPath('data.roles.0.slug', 'operations-manager');

        $user = User::where('email', 'ops@brathamatu.test')->firstOrFail();
        $this->assertTrue($user->hasPlatformRole('operations-manager'));
        Mail::assertQueued(PasswordResetMail::class);
    }

    public function test_inviting_with_a_duplicate_email_is_rejected(): void
    {
        $admin = $this->superAdmin();
        User::factory()->create(['email' => 'taken@test.dev']);

        $this->withToken($this->token($admin))
            ->postJson('/api/v1/platform/users', [
                'name' => 'Duplicate',
                'email' => 'taken@test.dev',
                'role_slug' => 'operations-manager',
            ])
            ->assertUnprocessable()
            ->assertJsonPath('error.details.email.0', 'A user with this email already exists — open their profile to assign a platform role instead.');
    }

    public function test_assign_and_revoke_platform_roles(): void
    {
        $admin = $this->superAdmin();
        $target = User::factory()->create();
        $target->assignRole('operations-manager');

        $token = $this->token($admin);

        $this->withToken($token)
            ->postJson("/api/v1/platform/users/{$target->uuid}/roles", ['role_slug' => 'job-reviewer'])
            ->assertOk()
            ->assertJsonFragment(['slug' => 'job-reviewer']);

        $this->assertTrue($target->fresh()->hasPlatformRole('job-reviewer'));

        // Re-assigning the same role does not create duplicate pivot rows.
        $this->withToken($token)
            ->postJson("/api/v1/platform/users/{$target->uuid}/roles", ['role_slug' => 'job-reviewer'])
            ->assertOk();
        $this->assertSame(1, $target->roles()->where('roles.slug', 'job-reviewer')->count());

        $this->withToken($token)
            ->deleteJson("/api/v1/platform/users/{$target->uuid}/roles/operations-manager")
            ->assertOk();

        $this->assertFalse($target->fresh()->hasPlatformRole('operations-manager'));
        $this->assertTrue($target->fresh()->hasPlatformRole('job-reviewer'));
    }

    public function test_non_super_admin_cannot_grant_or_revoke_super_admin(): void
    {
        $this->seed(RbacSeeder::class);
        $owner = User::factory()->create();
        $owner->assignRole('platform-owner');
        $target = User::factory()->create();
        $token = $this->token($owner);

        $this->withToken($token)
            ->postJson('/api/v1/platform/users', [
                'name' => 'New Admin',
                'email' => 'newadmin@test.dev',
                'role_slug' => 'super-admin',
            ])
            ->assertForbidden();

        $superAdmin = User::factory()->create();
        $superAdmin->assignRole('super-admin');

        $this->withToken($token)
            ->deleteJson("/api/v1/platform/users/{$superAdmin->uuid}/roles/super-admin")
            ->assertForbidden();

        // A platform-owner CAN grant non-super-admin roles.
        $this->withToken($token)
            ->postJson('/api/v1/platform/users', [
                'name' => 'Reviewer',
                'email' => 'reviewer@test.dev',
                'role_slug' => 'job-reviewer',
            ])
            ->assertCreated();
    }

    public function test_last_super_admin_cannot_be_revoked(): void
    {
        $admin = $this->superAdmin();
        $second = User::factory()->create();
        $second->assignRole('super-admin');

        $token = $this->token($admin);

        $this->withToken($token)
            ->deleteJson("/api/v1/platform/users/{$second->uuid}/roles/super-admin")
            ->assertOk();

        $this->withToken($token)
            ->deleteJson("/api/v1/platform/users/{$admin->uuid}/roles/super-admin")
            ->assertUnprocessable();
    }

    public function test_users_without_platform_permission_are_forbidden(): void
    {
        $this->seed(RbacSeeder::class);
        $tenantUser = User::factory()->create();
        $tenant = Tenant::create(['name' => 'Shop', 'status' => 'active']);
        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $tenantUser->id,
            'status' => 'active',
        ]);
        $tenantUser->assignRole('business-owner', $tenant->id);

        $this->withToken($this->token($tenantUser))
            ->getJson('/api/v1/platform/users')
            ->assertForbidden();
    }
}
