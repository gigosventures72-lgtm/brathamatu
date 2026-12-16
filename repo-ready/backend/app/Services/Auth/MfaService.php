<?php

namespace App\Services\Auth;

use App\Models\User;
use App\Support\Totp;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

final class MfaService
{
    private const RECOVERY_CODE_COUNT = 8;

    private const RECOVERY_CODE_LENGTH = 10;

    /**
     * Start (or restart) enrolment: generates a fresh pending secret. The
     * secret only becomes active once `confirm` verifies a valid code.
     *
     * @return array{secret: string, otpauth_url: string}
     */
    public function enroll(User $user): array
    {
        if ($user->mfa_enabled_at !== null) {
            throw ValidationException::withMessages([
                'code' => ['Two-factor authentication is already enabled. Disable it before re-enrolling.'],
            ]);
        }

        $secret = Totp::generateSecret();
        $user->forceFill(['mfa_secret' => Crypt::encryptString($secret)])->save();

        return [
            'secret' => $secret,
            'otpauth_url' => Totp::provisioningUri($secret, (string) $user->email, 'BrathaMatu'),
        ];
    }

    /**
     * Confirm enrolment with a valid TOTP code. Returns one-time recovery
     * codes (shown to the user exactly once; only hashes are stored).
     *
     * @return array<int, string>
     */
    public function confirm(User $user, string $code): array
    {
        if ($user->mfa_enabled_at !== null) {
            throw ValidationException::withMessages([
                'code' => ['Two-factor authentication is already enabled.'],
            ]);
        }

        $secret = $this->decryptSecret($user);
        if ($secret === null) {
            throw ValidationException::withMessages([
                'code' => ['Start two-factor enrolment before confirming.'],
            ]);
        }

        if (! Totp::verify($secret, $code)) {
            throw ValidationException::withMessages([
                'code' => ['The authentication code is invalid or has expired.'],
            ]);
        }

        $recoveryCodes = $this->generateRecoveryCodes();

        $user->forceFill([
            'mfa_enabled_at' => now(),
            'mfa_recovery_codes' => array_map(
                fn (string $plain): string => Hash::make($plain),
                $recoveryCodes,
            ),
        ])->save();

        return $recoveryCodes;
    }

    public function disable(User $user, string $password, string $code): void
    {
        if ($user->mfa_enabled_at === null) {
            throw ValidationException::withMessages([
                'code' => ['Two-factor authentication is not enabled.'],
            ]);
        }

        if (! Hash::check($password, (string) $user->password)) {
            throw ValidationException::withMessages([
                'password' => ['The password is incorrect.'],
            ]);
        }

        if (! $this->verifyCode($user, $code)) {
            throw ValidationException::withMessages([
                'code' => ['The authentication code is invalid or has expired.'],
            ]);
        }

        $user->forceFill([
            'mfa_secret' => null,
            'mfa_enabled_at' => null,
            'mfa_recovery_codes' => null,
        ])->save();
    }

    /**
     * Verify a login challenge: accepts a 6-digit TOTP code or a single-use
     * recovery code.
     */
    public function verifyCode(User $user, string $code): bool
    {
        if ($user->mfa_enabled_at === null) {
            return false;
        }

        $secret = $this->enabledSecret($user);
        if ($secret !== null && Totp::verify($secret, $code)) {
            return true;
        }

        return $this->consumeRecoveryCode($user, $code);
    }

    private function decryptSecret(User $user): ?string
    {
        if ($user->mfa_secret === null) {
            return null;
        }

        try {
            return Crypt::decryptString($user->mfa_secret);
        } catch (\Throwable) {
            return null;
        }
    }

    private function enabledSecret(User $user): ?string
    {
        if ($user->mfa_enabled_at === null) {
            return null;
        }

        return $this->decryptSecret($user);
    }

    private function consumeRecoveryCode(User $user, string $code): bool
    {
        $codes = $user->mfa_recovery_codes;
        if (! is_array($codes)) {
            return false;
        }

        $normalized = strtolower(trim($code));
        foreach ($codes as $index => $hash) {
            // Recovery codes are stored hashed; compare via a deterministic
            // re-hash is impossible, so store an additional lookup: we keep
            // hashes and check each candidate.
            if (Hash::check($normalized, (string) $hash)) {
                unset($codes[$index]);
                $user->forceFill(['mfa_recovery_codes' => array_values($codes)])->save();

                return true;
            }
        }

        return false;
    }

    /**
     * @return array<int, string>
     */
    private function generateRecoveryCodes(): array
    {
        $codes = [];
        for ($i = 0; $i < self::RECOVERY_CODE_COUNT; $i++) {
            $codes[] = Str::lower(Str::random(self::RECOVERY_CODE_LENGTH));
        }

        return $codes;
    }
}
