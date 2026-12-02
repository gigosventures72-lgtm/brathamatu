<?php

namespace App\Services\Count;

use App\Models\StocktakeCountProfile;
use App\Models\StocktakeCountProfileVersion;
use App\Models\StocktakeJob;
use App\Models\StocktakeJobCountProfile;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

final class AdaptiveCountProfileService
{
    public function assign(
        StocktakeJob $job,
        string $profileKey,
        User $actor,
        ?string $cutoffAt = null,
    ): StocktakeJobCountProfile {
        $profile = StocktakeCountProfile::query()->where('key', $profileKey)->where('status', 'active')->first();
        if ($profile === null) {
            throw ValidationException::withMessages([
                'profile_key' => ['Select an active stocktake count profile.'],
            ]);
        }

        $version = StocktakeCountProfileVersion::query()
            ->where('profile_id', $profile->id)
            ->where('status', 'published')
            ->orderByDesc('version')
            ->first();
        if ($version === null) {
            throw ValidationException::withMessages([
                'profile_key' => ['The stocktake count profile has no published version.'],
            ]);
        }

        $cutoff = $cutoffAt === null ? null : \Illuminate\Support\Carbon::parse($cutoffAt);

        return DB::transaction(function () use ($job, $profile, $version, $actor, $cutoff): StocktakeJobCountProfile {
            $existing = StocktakeJobCountProfile::query()
                ->where('job_id', $job->id)
                ->where('profile_id', $profile->id)
                ->lockForUpdate()
                ->first();

            $snapshot = [
                'profile_key' => $profile->key,
                'profile_name' => $profile->name,
                'profile_version' => $version->version,
                'configuration' => $version->configuration,
                'cutoff_at' => $cutoff?->toIso8601String(),
            ];

            if ($existing !== null) {
                throw ValidationException::withMessages([
                    'profile_key' => ['This count profile is already assigned to the stocktake job. Create a new assignment or version instead.'],
                ]);
            }

            return StocktakeJobCountProfile::query()->create([
                'job_id' => $job->id,
                'profile_id' => $profile->id,
                'profile_version_id' => $version->id,
                'snapshot' => $snapshot,
                'cutoff_at' => $cutoff,
                'created_by' => $actor->id,
            ]);
        });
    }

    public function forJob(StocktakeJob $job): ?StocktakeJobCountProfile
    {
        return StocktakeJobCountProfile::query()
            ->where('job_id', $job->id)
            ->with(['profile', 'version'])
            ->latest('id')
            ->first();
    }

    public function listProfiles(): array
    {
        return StocktakeCountProfile::query()
            ->where('status', 'active')
            ->with(['versions' => fn ($query) => $query
                ->where('status', 'published')
                ->orderByDesc('version')])
            ->orderBy('name')
            ->get()
            ->map(fn (StocktakeCountProfile $profile): array => [
                'id' => $profile->uuid,
                'key' => $profile->key,
                'name' => $profile->name,
                'description' => $profile->description,
                'industry_category_key' => $profile->industry_category_key,
                'latest_version' => $profile->versions->first()?->version,
                'configuration' => $profile->versions->first()?->configuration,
            ])
            ->values()
            ->all();
    }
}
