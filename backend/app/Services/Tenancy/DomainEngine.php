<?php

namespace App\Services\Tenancy;

use App\Models\DomainAllocationLog;
use App\Models\DomainReservation;
use App\Models\Tenant;
use App\Models\TenantDomain;
use App\Support\TenantUrl;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use InvalidArgumentException;

final class DomainEngine
{
    /**
     * @param  list<array{slug: string, subdomain: string, available: bool}>  $suggestions
     */
    public function __construct(private readonly DomainNameNormalizer $normalizer) {}

    public function reservationMinutes(): int
    {
        $stored = DB::table('domain_settings')->where('key', 'reservation_minutes')->value('value');
        $minutes = $stored !== null ? (int) json_decode((string) $stored, true) : null;

        return $minutes !== null && $minutes >= 5 && $minutes <= 1440
            ? $minutes
            : (int) config('tenancy.domain_reservation_minutes', 30);
    }

    public function normalize(string $businessName): string
    {
        return $this->normalizer->normalize($businessName);
    }

    public function suggestions(string $businessName, ?string $location = null): array
    {
        $ranked = [];
        foreach ($this->generatedSlugs($businessName, $location) as $candidate) {
            $ranked[] = [
                'slug' => $candidate,
                'subdomain' => $candidate.'.'.config('tenancy.base_domain', 'communitygroup.co.ke'),
                'available' => $this->isAvailable($candidate),
            ];
        }

        return array_values(array_filter($ranked, fn (array $item) => $item['available']));
    }

    /**
     * Returns the single best available address generated for a business name.
     *
     * @return array{slug: string, subdomain: string, url: string, available: bool}|null
     */
    public function suggestion(string $businessName, ?string $location = null): ?array
    {
        foreach ($this->generatedSlugs($businessName, $location) as $candidate) {
            if (! $this->isAvailable($candidate)) {
                continue;
            }

            $subdomain = $candidate.'.'.config('tenancy.base_domain', 'communitygroup.co.ke');

            return [
                'slug' => $candidate,
                'subdomain' => $subdomain,
                'url' => TenantUrl::for($candidate),
                'available' => true,
            ];
        }

        return null;
    }

    public function isGeneratedSlug(string $slug, string $businessName, ?string $location = null): bool
    {
        $slug = strtolower(trim($slug));

        return ! $this->normalizer->isReserved($slug)
            && in_array($slug, $this->generatedSlugs($businessName, $location), true);
    }

    /**
     * @return list<string>
     */
    private function generatedSlugs(string $businessName, ?string $location = null): array
    {
        $words = preg_split('/[^a-z0-9]+/i', Str::ascii(mb_strtolower(trim($businessName), 'UTF-8'))) ?: [];
        $stopWords = ['the', 'a', 'an', 'of', 'and', 'co', 'company', 'limited', 'ltd', 'inc', 'international'];
        $meaningful = array_values(array_filter($words, fn (string $word) => $word !== '' && ! in_array($word, $stopWords, true)));

        $descriptorWords = ['supermarket', 'shop', 'mart', 'retail', 'market', 'store', 'supplies', 'services', 'company', 'limited', 'ltd'];
        $baseWords = [];
        foreach ($meaningful as $word) {
            if (in_array($word, $descriptorWords, true)) {
                break;
            }
            $baseWords[] = $word;
            if (count($baseWords) >= 3) {
                break;
            }
        }

        $base = $this->safeNormalize(implode('', $baseWords));
        $full = $this->safeNormalize(implode('', $words));

        $locationSlug = $location === null
            ? ''
            : $this->safeNormalize(preg_replace('/[^a-z0-9]+/i', '', $location) ?: '');
        $descriptors = array_values(array_filter(
            (array) config('tenancy.suggestion_descriptors', []),
            fn (mixed $descriptor): bool => is_string($descriptor) && preg_match('/^[a-z0-9]+$/', $descriptor) === 1,
        ));

        $candidates = [$base, $full];
        for ($wordCount = 2; $wordCount <= min(3, count($meaningful)); $wordCount++) {
            $candidates[] = $this->safeNormalize(implode('', array_slice($meaningful, 0, $wordCount)));
        }
        foreach ($descriptors as $descriptor) {
            $candidates[] = $base.$descriptor;
        }
        if ($locationSlug !== '') {
            $candidates[] = $base.$locationSlug;
        }

        $numberLimit = max(2, min((int) config('tenancy.suggestion_number_limit', 10), 100));
        for ($number = 2; $number <= $numberLimit; $number++) {
            $candidates[] = $base.$number;
        }

        $generated = [];
        foreach (array_unique($candidates) as $candidate) {
            $candidate = substr(preg_replace('/[^a-z0-9]/', '', strtolower($candidate)) ?: '', 0, $this->normalizer->maximumLength());
            if (strlen($candidate) < $this->normalizer->minimumLength()) {
                continue;
            }
            $generated[] = $candidate;
        }

        return $generated;
    }

    public function isAvailable(string $slug): bool
    {
        $slug = strtolower(trim($slug));

        if (
            strlen($slug) < $this->normalizer->minimumLength()
            || strlen($slug) > $this->normalizer->maximumLength()
            || $this->normalizer->isReserved($slug)
        ) {
            return false;
        }
        if (! preg_match('/^[a-z0-9]+$/', $slug)) {
            return false;
        }

        if (DB::table('tenants')->where('slug', $slug)->exists()) {
            return false;
        }
        if (DB::table('tenant_domains')->where('slug', $slug)->exists()) {
            return false;
        }

        return ! DomainReservation::query()
            ->where('slug', $slug)
            ->where('status', 'reserved')
            ->where('expires_at', '>', now())
            ->exists();
    }

    private function safeNormalize(string $value): string
    {
        try {
            $slug = $this->normalizer->normalize($value);
        } catch (InvalidArgumentException) {
            $slug = substr(preg_replace('/[^a-z0-9]/', '', strtolower(Str::ascii($value))) ?: 'business', 0, 63);
        }

        return $slug !== '' ? $slug : 'business';
    }

    public function reserve(
        string $slug,
        string $businessName,
        ?string $ownerEmail = null,
        ?string $attemptUuid = null,
        ?string $ipAddress = null,
        int $durationMinutes = 30,
    ): array {
        $slug = strtolower(trim($slug));

        if (! preg_match('/^[a-z0-9]{2,63}$/', $slug)) {
            throw new InvalidArgumentException('Enter a valid domain containing only letters and numbers.');
        }

        if ($this->normalizer->isReserved($slug)) {
            throw new InvalidArgumentException('This domain name is reserved or prohibited.');
        }

        return DB::transaction(function () use ($slug, $businessName, $ownerEmail, $attemptUuid, $ipAddress, $durationMinutes): array {
            $this->expireReservations();

            if ($attemptUuid !== null) {
                $existingReservation = DomainReservation::query()
                    ->where('registration_attempt_uuid', $attemptUuid)
                    ->where('slug', $slug)
                    ->where('status', 'reserved')
                    ->where('expires_at', '>', now())
                    ->lockForUpdate()
                    ->first();

                if ($existingReservation !== null) {
                    return $this->reservationResponse($existingReservation, $businessName);
                }
            }

            $activeReservation = DomainReservation::query()
                ->where('slug', $slug)
                ->where('status', 'reserved')
                ->where('expires_at', '>', now())
                ->lockForUpdate()
                ->first();

            if ($activeReservation !== null) {
                // Only a real registration attempt may claim an unclaimed
                // reservation; anonymous re-checks and other attempts conflict.
                $adoptable = $attemptUuid !== null
                    && $activeReservation->registration_attempt_uuid === null;

                if (! $adoptable) {
                    return $this->conflictResult($businessName, $slug);
                }

                // Unclaimed reservations (for example created through
                // /public/domains/check) are adopted by the registering attempt.
                $activeReservation->update([
                    'business_name' => $businessName,
                    'owner_email' => $ownerEmail,
                    'registration_attempt_uuid' => $attemptUuid,
                    'expires_at' => now()->addMinutes($durationMinutes),
                    'ip_address' => $ipAddress,
                ]);

                DomainAllocationLog::create([
                    'slug' => $slug,
                    'action' => 'reserved',
                    'source' => 'registration',
                    'metadata' => [
                        'reservation_uuid' => $activeReservation->uuid,
                        'registration_attempt_uuid' => $attemptUuid,
                        'adopted' => true,
                    ],
                ]);

                return $this->reservationResponse($activeReservation->refresh(), $businessName);
            }

            if (! $this->isAvailable($slug)) {
                return $this->conflictResult($businessName, $slug);
            }

            try {
                $reservation = DomainReservation::create([
                    'slug' => $slug,
                    'business_name' => $businessName,
                    'owner_email' => $ownerEmail,
                    'registration_attempt_uuid' => $attemptUuid,
                    'status' => 'reserved',
                    'expires_at' => now()->addMinutes($durationMinutes),
                    'ip_address' => $ipAddress,
                ]);
            } catch (UniqueConstraintViolationException) {
                return $this->conflictResult($businessName, $slug);
            }

            DomainAllocationLog::create([
                'slug' => $slug,
                'action' => 'reserved',
                'source' => 'registration',
                'metadata' => [
                    'reservation_uuid' => $reservation->uuid,
                    'registration_attempt_uuid' => $attemptUuid,
                ],
            ]);

            return $this->reservationResponse($reservation, $businessName);
        });
    }

    /**
     * Allocates a workspace domain (/{slug}) for an existing tenant that does
     * not have one yet — for example tenants created through POST /tenants
     * rather than the public registration flow. Idempotent and concurrency
     * safe: the unique constraints on tenant_domains.slug/subdomain decide
     * races, and losing candidates are skipped.
     *
     * Must be called inside a database transaction when the caller needs the
     * allocation to roll back with other writes.
     */
    public function allocateForTenant(Tenant $tenant): ?string
    {
        $allocated = TenantDomain::query()
            ->where('tenant_id', $tenant->id)
            ->where('status', 'allocated')
            ->first();

        if ($allocated !== null) {
            if ($tenant->slug !== $allocated->slug) {
                $tenant->forceFill(['slug' => $allocated->slug])->save();
            }

            return $allocated->slug;
        }

        $candidates = [];
        if (is_string($tenant->slug) && $tenant->slug !== '') {
            $candidates[] = strtolower($tenant->slug);
        }
        foreach ($this->suggestions((string) ($tenant->legal_name ?: $tenant->name)) as $suggestion) {
            $candidates[] = $suggestion['slug'];
        }

        foreach (array_unique($candidates) as $slug) {
            if (
                ! preg_match('/^[a-z0-9]{2,63}$/', $slug)
                || $this->normalizer->isReserved($slug)
            ) {
                continue;
            }

            try {
                TenantDomain::create([
                    'tenant_id' => $tenant->id,
                    'slug' => $slug,
                    'subdomain' => $slug,
                    'status' => 'allocated',
                    'allocated_at' => now(),
                ]);
            } catch (UniqueConstraintViolationException) {
                continue;
            }

            $isNewTenant = $tenant->wasRecentlyCreated;
            $tenant->forceFill(['slug' => $slug])->save();

            DomainAllocationLog::create([
                'tenant_id' => $tenant->id,
                'slug' => $slug,
                'action' => 'allocated',
                'source' => 'tenant_provisioning',
                'metadata' => ['backfilled' => ! $isNewTenant],
            ]);

            return $slug;
        }

        return null;
    }

    public function expireReservations(): int
    {
        return DB::transaction(function (): int {
            $expiredReservations = DomainReservation::query()
                ->where('status', 'reserved')
                ->where('expires_at', '<=', now())
                ->lockForUpdate()
                ->get();

            foreach ($expiredReservations as $reservation) {
                $reservation->update(['status' => 'expired']);

                DomainAllocationLog::create([
                    'slug' => $reservation->slug,
                    'action' => 'reservation_expired',
                    'source' => 'system',
                    'metadata' => [
                        'reservation_uuid' => $reservation->uuid,
                        'registration_attempt_uuid' => $reservation->registration_attempt_uuid,
                    ],
                ]);
            }

            return $expiredReservations->count();
        });
    }

    /**
     * @return array{reserved: bool, conflict: bool, requested_slug: string, suggestions: list<array{slug: string, subdomain: string, available: bool}>}
     */
    private function conflictResult(string $businessName, string $requestedSlug): array
    {
        return [
            'reserved' => false,
            'conflict' => true,
            'requested_slug' => $requestedSlug,
            'suggestions' => $this->conflictSuggestions($businessName, $requestedSlug),
        ];
    }

    private function conflictSuggestions(string $businessName, string $requestedSlug): array
    {
        $suggestions = $this->suggestions($businessName);
        $preferredSlug = substr($requestedSlug, 0, max(0, $this->normalizer->maximumLength() - 1)).'2';

        foreach ($suggestions as $index => $suggestion) {
            if ($suggestion['slug'] === $preferredSlug) {
                array_unshift($suggestions, ...array_splice($suggestions, $index, 1));
                break;
            }
        }

        return $suggestions;
    }

    private function reservationResponse(DomainReservation $reservation, string $businessName): array
    {
        return [
            'reserved' => true,
            'conflict' => false,
            'slug' => $reservation->slug,
            'subdomain' => $reservation->slug.'.'.config('tenancy.base_domain', 'communitygroup.co.ke'),
            'url' => TenantUrl::for($reservation->slug),
            'expires_at' => $reservation->expires_at->toIso8601String(),
            'suggestions' => $this->suggestions($businessName),
        ];
    }
}
