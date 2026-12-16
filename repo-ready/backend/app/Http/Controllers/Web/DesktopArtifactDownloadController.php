<?php

namespace App\Http\Controllers\Web;

use App\Http\Controllers\Controller;
use App\Models\DesktopReleaseArtifact;
use App\Services\DesktopReleaseFileStore;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;

final class DesktopArtifactDownloadController extends Controller
{
    public function __invoke(
        Request $request,
        string $filename,
        DesktopReleaseFileStore $files,
    ) {
        $host = strtolower($request->getHost());
        $allowedHosts = array_map(
            static fn (mixed $allowedHost): string => strtolower(trim((string) $allowedHost)),
            config('desktop_releases.allowed_hosts', []),
        );
        abort_unless(in_array($host, $allowedHosts, true), 404);

        $downloadUrl = 'https://'.$host.'/downloads/'.$filename;
        $artifact = DesktopReleaseArtifact::query()
            ->where('download_url', $downloadUrl)
            ->whereNotNull('signature_reviewed_at')
            ->whereHas('release', fn ($query) => $query
                ->where('channel', 'stable')
                ->where('status', 'published')
                ->whereNotNull('released_at'))
            ->first();
        abort_unless($artifact !== null && $files->isAvailable($artifact), 404);

        $path = $files->pathForUrl($downloadUrl);
        $disk = Storage::disk('local');
        abort_unless($path !== null && $disk->exists($path), 404);

        return $disk->download($path, $filename, [
            'Cache-Control' => 'public, max-age=3600',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }
}
