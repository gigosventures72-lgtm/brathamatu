<?php

namespace App\Services\Tenancy;

use App\Models\Tenant;
use App\Models\TenantDomain;
use App\Services\Tenancy\Contracts\DomainDnsResolver;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

final class TenantDomainVerification
{
    public const STATUS_UNVERIFIED = 'unverified';

    public const STATUS_VERIFIED = 'verified';

    public const STATUS_FAILED = 'failed';

    public function __construct(private readonly DomainDnsResolver $resolver) {}

    public function claim(Tenant $tenant, string $domain): TenantDomain
    {
        $domain = $this->normalize($domain);
        $this->assertNotPlatformDomain($domain);

        $allocated = TenantDomain::query()
            ->where('custom_domain', $domain)
            ->where('tenant_id', '!=', $tenant->id)
            ->exists();

        if ($allocated) {
            throw ValidationException::withMessages([
                'domain' => ['This domain is already connected to another business.'],
            ]);
        }

        $record = TenantDomain::query()->firstOrCreate(
            ['tenant_id' => $tenant->id],
            [
                'slug' => $tenant->slug ?: 'tenant-'.$tenant->id,
                'subdomain' => $tenant->slug ?: 'tenant-'.$tenant->id,
                'status' => 'allocated',
                'allocated_at' => now(),
            ],
        );

        $token = $record->verification_token;

        if ($record->custom_domain !== $domain || blank($token)) {
            $token = 'brathamatu-verify='.Str::random(40);
        }

        $record->forceFill([
            'custom_domain' => $domain,
            'verification_token' => $token,
            'verification_status' => $record->verification_status === self::STATUS_VERIFIED ? self::STATUS_VERIFIED : self::STATUS_UNVERIFIED,
            'verified_at' => $record->verification_status === self::STATUS_VERIFIED ? $record->verified_at : null,
            'last_domain_checked_at' => null,
        ])->save();

        return $record->refresh();
    }

    /**
     * @return array{record: TenantDomain, matched: bool}
     */
    public function verify(Tenant $tenant): array
    {
        $record = TenantDomain::query()
            ->where('tenant_id', $tenant->id)
            ->whereNotNull('custom_domain')
            ->first();

        if ($record === null) {
            throw ValidationException::withMessages([
                'domain' => ['Connect a custom domain before verifying it.'],
            ]);
        }

        $expected = (string) $record->verification_token;
        $matched = $expected !== '' && in_array(
            $expected,
            array_map(fn (string $value): string => trim($value, " \t\n\r\0\x0B\""), $this->resolver->txtRecords($this->recordName($record->custom_domain))),
            true,
        );

        $record->forceFill([
            'verification_status' => $matched ? self::STATUS_VERIFIED : self::STATUS_FAILED,
            'verified_at' => $matched ? now() : null,
            'last_domain_checked_at' => now(),
        ])->save();

        return ['record' => $record->refresh(), 'matched' => $matched];
    }

    public function remove(Tenant $tenant): TenantDomain
    {
        $record = TenantDomain::query()
            ->where('tenant_id', $tenant->id)
            ->whereNotNull('custom_domain')
            ->firstOrFail();

        $record->forceFill([
            'custom_domain' => null,
            'verification_token' => null,
            'verification_status' => self::STATUS_UNVERIFIED,
            'verified_at' => null,
            'last_domain_checked_at' => null,
        ])->save();

        return $record->refresh();
    }

    /**
     * @return array<string, mixed>
     */
    public function payload(TenantDomain $record): array
    {
        return [
            'id' => $record->uuid,
            'slug' => $record->slug,
            'subdomain' => $record->subdomain,
            'custom_domain' => $record->custom_domain,
            'verification_status' => $record->verification_status,
            'verified_at' => $record->verified_at?->toIso8601String(),
            'last_checked_at' => $record->last_domain_checked_at?->toIso8601String(),
            'dns_record' => $record->custom_domain !== null && $record->verification_status !== self::STATUS_VERIFIED
                ? [
                    'type' => 'TXT',
                    'name' => $this->recordName($record->custom_domain),
                    'value' => $record->verification_token,
                ]
                : null,
        ];
    }

    private function normalize(string $domain): string
    {
        $domain = Str::lower(trim($domain));
        $domain = rtrim($domain, '.');

        if (
            $domain === ''
            || strlen($domain) > 253
            || ! preg_match('/^(?=.{4,253}$)(?!-)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/', $domain)
        ) {
            throw ValidationException::withMessages([
                'domain' => ['Enter a valid domain name such as shop.example.com.'],
            ]);
        }

        return $domain;
    }

    private function assertNotPlatformDomain(string $domain): void
    {
        $base = Str::lower((string) config('tenancy.base_domain'));

        if ($base !== '' && ($domain === $base || str_ends_with($domain, '.'.$base))) {
            throw ValidationException::withMessages([
                'domain' => ['Use the workspace address for platform subdomains.'],
            ]);
        }
    }

    private function recordName(?string $domain): string
    {
        return '_brathamatu-verification.'.(string) $domain;
    }
}
