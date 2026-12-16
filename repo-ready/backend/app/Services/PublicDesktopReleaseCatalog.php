<?php

namespace App\Services;

use App\Models\DesktopRelease;
use App\Models\DesktopReleaseArtifact;

final class PublicDesktopReleaseCatalog
{
    public function __construct(private readonly DesktopReleaseFileStore $files) {}

    /**
     * @return array<string, mixed>|null
     */
    public function latestStable(): ?array
    {
        $release = DesktopRelease::query()
            ->where('channel', 'stable')
            ->where('status', 'published')
            ->whereNotNull('released_at')
            ->orderByDesc('released_at')
            ->with('artifacts')
            ->first();

        if ($release === null) {
            return null;
        }

        $allowedHosts = $this->allowedHosts();
        $artifacts = $release->artifacts
            ->filter(fn (DesktopReleaseArtifact $artifact): bool => $artifact->signature_reviewed_at !== null
                && in_array(strtolower((string) parse_url($artifact->download_url, PHP_URL_HOST)), $allowedHosts, true)
                && $this->files->isAvailable($artifact))
            ->values();

        if ($artifacts->isEmpty()) {
            return null;
        }

        return [
            'id' => $release->uuid,
            'version' => $release->version,
            'release_notes' => $release->release_notes,
            'minimum_supported_version' => $release->minimum_supported_version,
            'mandatory' => $release->mandatory,
            'released_at' => $release->released_at?->toIso8601String(),
            'artifacts' => $artifacts->map(fn (DesktopReleaseArtifact $artifact): array => [
                'id' => $artifact->uuid,
                'platform' => $artifact->platform,
                'architecture' => $artifact->architecture,
                'format' => $artifact->format,
                'download_url' => $artifact->download_url,
                'file_size_bytes' => $artifact->file_size_bytes,
                'sha256' => $artifact->sha256,
                'signer' => $artifact->signer,
                'signature_fingerprint' => $artifact->signature_fingerprint,
                'signature_method' => $artifact->signature_method,
            ])->all(),
        ];
    }

    /**
     * @return list<string>
     */
    private function allowedHosts(): array
    {
        return array_values(array_unique(array_filter(array_map(
            static fn (mixed $host): string => strtolower(trim((string) $host)),
            config('desktop_releases.allowed_hosts', []),
        ))));
    }
}
