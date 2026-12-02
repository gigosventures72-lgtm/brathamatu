<?php

namespace Tests\Feature;

use App\Models\Role;
use App\Models\StockTakerProfile;
use App\Models\User;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class WorkforceRegistrationTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RbacSeeder::class);
    }

    public function test_public_signup_creates_only_an_unscoped_applicant_and_allows_profile_onboarding(): void
    {
        $response = $this->postJson('/api/v1/public/workforce/registration', [
            'name' => 'Simulation Stock Taker',
            'email' => 'worker@example.test',
            'password' => 'SecurePass123',
            'password_confirmation' => 'SecurePass123',
            'role' => 'super-admin',
            'tenant_id' => 'attacker-controlled',
            'email_verified_at' => now()->toIso8601String(),
        ])->assertCreated()
            ->assertJsonPath('data.user.name', 'Simulation Stock Taker')
            ->assertJsonPath('data.user.email_verified_at', null)
            ->assertJsonPath('data.user.roles.0.slug', 'applicant')
            ->assertJsonPath('data.user.roles.0.scope', 'workforce')
            ->assertJsonPath('data.user.roles.0.tenant_id', null);

        $user = User::where('email', 'worker@example.test')->firstOrFail();
        $this->assertSame(
            [Role::where('slug', 'applicant')->value('id')],
            $user->roles()->pluck('roles.id')->all(),
        );
        $this->assertSame([], $user->memberships()->pluck('id')->all());

        $token = $response->json('data.token');
        $code = $response->json('data.verification_test_code');
        $this->assertNotEmpty($token);
        $this->assertMatchesRegularExpression('/^\d{6}$/', $code);

        $this->withToken($token)
            ->postJson('/api/v1/auth/verify-email', ['code' => $code])
            ->assertOk()
            ->assertJsonPath('data.email', 'worker@example.test');

        $this->withToken($token)
            ->postJson('/api/v1/workforce/profile', [
                'legal_name' => 'Simulation Stock Taker',
                'phone' => '+254700000001',
                'city' => 'Nairobi',
                'terms_accepted' => true,
                'level' => 'expert',
                'verification_status' => 'verified',
            ])
            ->assertCreated()
            ->assertJsonPath('data.profile.level', 'applicant')
            ->assertJsonPath('data.profile.verification_status', 'unverified');

        $this->assertSame(1, StockTakerProfile::where('user_id', $user->id)->count());
    }

    public function test_public_signup_rejects_duplicate_email_case_insensitively(): void
    {
        User::factory()->create(['email' => 'existing@example.test']);

        $this->postJson('/api/v1/public/workforce/registration', [
            'name' => 'Duplicate Applicant',
            'email' => 'EXISTING@example.test',
            'password' => 'SecurePass123',
            'password_confirmation' => 'SecurePass123',
        ])->assertUnprocessable()
            ->assertJsonStructure(['error' => ['details' => ['email']]]);

        $this->assertDatabaseCount('users', 1);
    }
}
