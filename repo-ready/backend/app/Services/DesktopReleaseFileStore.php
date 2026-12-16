<?php

namespace App\Services;

use App\Models\DesktopReleaseArtifact;
use Illuminate\Support\Facades\Storage;

final class DesktopReleaseFileStore
{
    public function isLocalDownloadUrl(string $url): bool
    {
        return strtolower((string) parse_url($url, PHP_URL_HOST))
            === strtolower((string) config('desktop_releases.download_host'));
    }

    public function pathForUrl(string $url): ?string
    {
        if (! $this->isLocalDownloadUrl($url)) {
            return null;
        }

        $path = (string) parse_url($url, PHP_URL_PATH);
        if (! preg_match('~\A/downloads/([A-Za-z0-9][A-Za-z0-9._-]{0,255})\z~D', $path, $matches)) {
            return null;
        }

        return 'desktop-downloads/'.$matches[1];
    }

    public function isAvailable(DesktopReleaseArtifact $artifact, bool $verifyChecksum = false): bool
    {
        if (! $this->isLocalDownloadUrl($artifact->download_url)) {
            return true;
        }

        $path = $this->pathForUrl($artifact->download_url);
        $disk = Storage::disk('local');
        if ($path === null || ! $disk->exists($path) || $disk->size($path) !== $artifact->file_size_bytes) {
            return false;
        }

        if (! $verifyChecksum) {
            return true;
        }

        $actualChecksum = hash_file('sha256', $disk->path($path));

        return is_string($actualChecksum) && hash_equals($artifact->sha256, $actualChecksum);
    }
}
