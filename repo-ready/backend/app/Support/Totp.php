<?php

namespace App\Support;

use RuntimeException;

/**
 * RFC 6238 TOTP (SHA-1, 30-second period, 6 digits) — self-contained so the
 * platform does not depend on an external 2FA package.
 */
final class Totp
{
    private const PERIOD = 30;

    private const DIGITS = 6;

    private const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

    public static function generateSecret(int $bytes = 20): string
    {
        return self::base32Encode(random_bytes($bytes));
    }

    public static function code(string $base32Secret, ?int $timestamp = null): string
    {
        $timestamp ??= time();
        $counter = intdiv($timestamp, self::PERIOD);
        $key = self::base32Decode($base32Secret);

        $binaryCounter = pack('N*', 0).pack('N*', $counter);
        $hash = hash_hmac('sha1', $binaryCounter, $key, true);
        $offset = ord($hash[19]) & 0x0F;
        $value = (
            ((ord($hash[$offset]) & 0x7F) << 24)
            | ((ord($hash[$offset + 1]) & 0xFF) << 16)
            | ((ord($hash[$offset + 2]) & 0xFF) << 8)
            | (ord($hash[$offset + 3]) & 0xFF)
        ) % (10 ** self::DIGITS);

        return str_pad((string) $value, self::DIGITS, '0', STR_PAD_LEFT);
    }

    /**
     * Verify a user-supplied code allowing +/- $window periods of clock drift.
     */
    public static function verify(string $base32Secret, string $code, int $window = 1, ?int $timestamp = null): bool
    {
        $code = preg_replace('/\s+/', '', $code) ?? '';
        if (! preg_match('/^\d{6}$/', $code)) {
            return false;
        }

        $timestamp ??= time();
        foreach (range(-$window, $window) as $step) {
            if (hash_equals(self::code($base32Secret, $timestamp + ($step * self::PERIOD)), $code)) {
                return true;
            }
        }

        return false;
    }

    public static function provisioningUri(string $secret, string $account, string $issuer): string
    {
        return 'otpauth://totp/'.rawurlencode($issuer.':'.$account)
            .'?secret='.self::normalizeSecret($secret)
            .'&issuer='.rawurlencode($issuer)
            .'&digits='.self::DIGITS
            .'&period='.self::PERIOD;
    }

    /**
     * Secrets may be stored with or without padding/spacing; normalize to the
     * canonical unpadded base32 form used by authenticator apps.
     */
    public static function normalizeSecret(string $secret): string
    {
        return strtoupper(preg_replace('/[^A-Za-z2-7]/', '', $secret) ?? '');
    }

    private static function base32Encode(string $data): string
    {
        $bits = '';
        foreach (str_split($data) as $char) {
            $bits .= str_pad(decbin(ord($char)), 8, '0', STR_PAD_LEFT);
        }

        $encoded = '';
        foreach (str_split($bits, 5) as $chunk) {
            $encoded .= self::ALPHABET[bindec(str_pad($chunk, 5, '0'))];
        }

        return $encoded;
    }

    private static function base32Decode(string $input): string
    {
        $input = self::normalizeSecret($input);
        if ($input === '' || strlen($input) % 8 === 1) {
            throw new RuntimeException('Invalid base32 secret.');
        }

        $bits = '';
        foreach (str_split($input) as $char) {
            $pos = strpos(self::ALPHABET, $char);
            if ($pos === false) {
                throw new RuntimeException('Invalid base32 secret.');
            }
            $bits .= str_pad(decbin($pos), 5, '0', STR_PAD_LEFT);
        }

        $decoded = '';
        foreach (str_split($bits, 8) as $chunk) {
            if (strlen($chunk) === 8) {
                $decoded .= chr(bindec($chunk));
            }
        }

        return $decoded;
    }
}
