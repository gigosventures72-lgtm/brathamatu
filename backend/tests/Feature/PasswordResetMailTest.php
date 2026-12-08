<?php

namespace Tests\Feature;

use App\Mail\PasswordResetMail;
use App\Models\EmailDeliveryLog;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Password;
use Tests\TestCase;

class PasswordResetMailTest extends TestCase
{
    use RefreshDatabase;

    public function test_forgot_password_queues_tracked_reset_email_with_frontend_link(): void
    {
        Mail::fake();
        $user = User::factory()->create(['email' => 'member@example.com']);

        $this->postJson('/api/v1/auth/forgot-password', ['email' => 'member@example.com'])
            ->assertOk()
            ->assertJsonPath('data.sent', true);

        $captured = null;
        Mail::assertQueued(PasswordResetMail::class, function (PasswordResetMail $mail) use (&$captured, $user) {
            $captured = $mail;

            return $mail->hasTo($user->email);
        });

        $this->assertNotNull($captured);
        $this->assertStringContainsString('/reset-password?token=', $captured->resetUrl);
        $this->assertStringContainsString('email=member%40example.com', $captured->resetUrl);
        $this->assertStringStartsWith('http', $captured->resetUrl);

        $log = EmailDeliveryLog::query()->where('template', 'auth.password_reset')->firstOrFail();
        $this->assertSame('member@example.com', $log->recipient);
        $this->assertSame('queued', $log->status);
        $this->assertSame($captured->resetUrl, $log->payload['reset_url']);
    }

    public function test_forgot_password_never_reveals_whether_an_account_exists(): void
    {
        Mail::fake();

        $this->postJson('/api/v1/auth/forgot-password', ['email' => 'nobody@example.com'])
            ->assertOk()
            ->assertJsonPath('data.sent', true);

        Mail::assertNothingQueued();
    }

    public function test_reset_password_updates_credentials_and_allows_login(): void
    {
        Mail::fake();
        $user = User::factory()->create(['email' => 'member@example.com']);
        $token = Password::broker()->createToken($user);

        $this->postJson('/api/v1/auth/reset-password', [
            'email' => 'member@example.com',
            'token' => $token,
            'password' => 'N3w!Str0ngPass',
            'password_confirmation' => 'N3w!Str0ngPass',
        ])->assertOk()->assertJsonPath('data.password_reset', true);

        $this->assertTrue(
            Hash::check('N3w!Str0ngPass', $user->fresh()->password)
        );
        $this->assertFalse((bool) $user->fresh()->must_change_password);

        $this->postJson('/api/v1/auth/login', [
            'email' => 'member@example.com',
            'password' => 'N3w!Str0ngPass',
        ])->assertOk();
    }

    public function test_reset_password_rejects_invalid_token(): void
    {
        Mail::fake();
        User::factory()->create(['email' => 'member@example.com']);

        $this->postJson('/api/v1/auth/reset-password', [
            'email' => 'member@example.com',
            'token' => 'not-a-real-token',
            'password' => 'N3w!Str0ngPass',
            'password_confirmation' => 'N3w!Str0ngPass',
        ])->assertUnprocessable();
    }

    public function test_delivery_tracking_header_survives_queue_serialization(): void
    {
        $mailable = new PasswordResetMail('Member', 'https://example.com/reset-password?token=t&email=e', 60);
        $mailable->trackDelivery('delivery-uuid-1');

        $restored = unserialize(serialize($mailable));

        $this->assertSame('delivery-uuid-1', $restored->headers()->text['X-BrathaMatu-Delivery-Id']);
    }

    public function test_reset_password_enforces_password_policy(): void
    {
        Mail::fake();
        $user = User::factory()->create(['email' => 'member@example.com']);
        $token = Password::broker()->createToken($user);

        $this->postJson('/api/v1/auth/reset-password', [
            'email' => 'member@example.com',
            'token' => $token,
            'password' => 'weak',
            'password_confirmation' => 'weak',
        ])->assertUnprocessable();
    }
}
