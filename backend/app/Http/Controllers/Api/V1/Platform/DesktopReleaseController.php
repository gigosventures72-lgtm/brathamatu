<?php

namespace App\Http\Controllers\Api\V1\Platform;

use App\Http\Controllers\Controller;
use App\Models\DesktopRelease;
use App\Models\DesktopReleaseArtifact;
use App\Services\Audit\AuditLogger;
use App\Services\DesktopReleaseFileStore;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

final class DesktopReleaseController extends Controller
{
    private const CHANNELS = ['stable', 'beta', 'internal'];

    private const PLATFORMS = ['windows', 'macos', 'linux'];

    private const ARCHITECTURES = ['x64', 'arm64', 'universal'];

    private const FORMATS = ['exe', 'msi', 'dmg', 'pkg', 'zip', 'appimage', 'deb', 'rpm'];

    public function __construct(private readonly AuditLogger $audit) {}

    public function index(): JsonResponse
    {
        $releases = DesktopRelease::query()
            ->with('artifacts')
            ->orderByDesc('created_at')
            ->get()
            ->map(fn (DesktopRelease $release) => $this->payload($release))
            ->all();

        return ApiResponse::success([
            'releases' => $releases,
            'artifact_storage_configured' => count($this->allowedHosts()) > 0,
            'allowed_hosts' => $this->allowedHosts(),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'version' => [
                'required',
                'string',
                'max:64',
                'regex:/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/',
                Rule::unique('desktop_releases', 'version')->where('channel', $request->input('channel')),
            ],
            'channel' => ['required', Rule::in(self::CHANNELS)],
            'release_notes' => ['required', 'string', 'max:20000'],
            'minimum_supported_version' => ['nullable', 'string', 'max:64', 'regex:/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/'],
            'mandatory' => ['sometimes', 'boolean'],
            'rollout_percent' => ['sometimes', 'integer', 'min:1', 'max:100'],
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        if (($data['mandatory'] ?? false) && ($data['rollout_percent'] ?? 100) < 100) {
            return ApiResponse::error(
                'INVALID_MANDATORY_ROLLOUT',
                'Mandatory updates must be released to 100 percent of the rollout cohort.',
                422,
                ['rollout_percent' => ['Set rollout to 100 before marking a release mandatory.']],
            );
        }

        $release = DB::transaction(function () use ($data, $request): DesktopRelease {
            $release = DesktopRelease::create([
                'version' => $data['version'],
                'channel' => $data['channel'],
                'status' => 'draft',
                'release_notes' => $data['release_notes'],
                'minimum_supported_version' => $data['minimum_supported_version'] ?? null,
                'mandatory' => (bool) ($data['mandatory'] ?? false),
                'rollout_percent' => (int) ($data['rollout_percent'] ?? 100),
                'created_by' => $request->user()->id,
                'updated_by' => $request->user()->id,
            ]);

            $this->audit->log(
                'desktop_release.created',
                $release,
                $data['reason'],
                null,
                ['version' => $release->version, 'channel' => $release->channel],
                useContextTenant: false,
            );

            return $release;
        });

        return ApiResponse::success(['release' => $this->payload($release->load('artifacts'))], 201);
    }

    public function update(DesktopRelease $release, Request $request): JsonResponse
    {
        if ($release->status !== 'draft') {
            return ApiResponse::error('RELEASE_LOCKED', 'Only draft releases can be edited.', 409);
        }

        $data = $request->validate([
            'version' => [
                'sometimes',
                'string',
                'max:64',
                'regex:/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/',
                Rule::unique('desktop_releases', 'version')
                    ->where('channel', $request->input('channel', $release->channel))
                    ->ignore($release->id),
            ],
            'channel' => ['sometimes', Rule::in(self::CHANNELS)],
            'release_notes' => ['sometimes', 'string', 'max:20000'],
            'minimum_supported_version' => ['sometimes', 'nullable', 'string', 'max:64', 'regex:/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/'],
            'mandatory' => ['sometimes', 'boolean'],
            'rollout_percent' => ['sometimes', 'integer', 'min:1', 'max:100'],
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        $before = [
            'version' => $release->version,
            'channel' => $release->channel,
            'minimum_supported_version' => $release->minimum_supported_version,
            'mandatory' => $release->mandatory,
            'rollout_percent' => $release->rollout_percent,
        ];
        $attributes = collect($data)->except('reason')->all();
        $mandatory = (bool) ($attributes['mandatory'] ?? $release->mandatory);
        $rolloutPercent = (int) ($attributes['rollout_percent'] ?? $release->rollout_percent);
        if ($mandatory && $rolloutPercent < 100) {
            return ApiResponse::error(
                'INVALID_MANDATORY_ROLLOUT',
                'Mandatory updates must be released to 100 percent of the rollout cohort.',
                422,
                ['rollout_percent' => ['Set rollout to 100 before marking a release mandatory.']],
            );
        }

        DB::transaction(function () use ($release, $attributes, $request, $data, $before): void {
            $release->update([...$attributes, 'updated_by' => $request->user()->id]);
            $this->audit->log(
                'desktop_release.updated',
                $release,
                $data['reason'],
                $before,
                [
                    'version' => $release->version,
                    'channel' => $release->channel,
                    'minimum_supported_version' => $release->minimum_supported_version,
                    'mandatory' => $release->mandatory,
                    'rollout_percent' => $release->rollout_percent,
                ],
                useContextTenant: false,
            );
        });

        return ApiResponse::success(['release' => $this->payload($release->fresh('artifacts'))]);
    }

    public function storeArtifact(DesktopRelease $release, Request $request): JsonResponse
    {
        if ($release->status !== 'draft') {
            return ApiResponse::error('RELEASE_LOCKED', 'Artifacts can only be added to a draft release.', 409);
        }

        $data = $request->validate([
            'platform' => ['required', Rule::in(self::PLATFORMS)],
            'architecture' => ['required', Rule::in(self::ARCHITECTURES)],
            'format' => ['required', Rule::in(self::FORMATS)],
            'download_url' => ['required', 'url:https', 'max:2048'],
            'file_size_bytes' => ['required', 'integer', 'min:1', 'max:50000000000'],
            'sha256' => ['required', 'regex:/^[a-fA-F0-9]{64}$/'],
            'signer' => ['required', 'string', 'max:200'],
            'signature_fingerprint' => ['nullable', 'string', 'max:255'],
            'signature_method' => ['required', Rule::in(['authenticode', 'codesign', 'gpg', 'manual'])],
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        $urlError = $this->validateArtifactUrl($data['download_url']);
        if ($urlError !== null) {
            return $urlError;
        }

        if (! $this->formatMatchesPlatform($data['platform'], $data['format'])) {
            return ApiResponse::error(
                'INVALID_ARTIFACT_FORMAT',
                'The artifact format is not supported for the selected platform.',
                422,
                ['format' => ['Select a format supported by the selected platform.']],
            );
        }

        $duplicate = $release->artifacts()
            ->where('platform', $data['platform'])
            ->where('architecture', $data['architecture'])
            ->where('format', $data['format'])
            ->exists();
        if ($duplicate) {
            return ApiResponse::error(
                'DUPLICATE_ARTIFACT_VARIANT',
                'An artifact already exists for this release platform, architecture, and format.',
                422,
            );
        }

        $artifact = DB::transaction(function () use ($release, $data): DesktopReleaseArtifact {
            $artifact = $release->artifacts()->create([
                'platform' => $data['platform'],
                'architecture' => $data['architecture'],
                'format' => $data['format'],
                'download_url' => $data['download_url'],
                'file_size_bytes' => (int) $data['file_size_bytes'],
                'sha256' => strtolower($data['sha256']),
                'signer' => $data['signer'],
                'signature_fingerprint' => $data['signature_fingerprint'] ?? null,
                'signature_method' => $data['signature_method'],
            ]);
            $this->audit->log(
                'desktop_release.artifact_registered',
                $artifact,
                $data['reason'],
                null,
                [
                    'platform' => $artifact->platform,
                    'architecture' => $artifact->architecture,
                    'format' => $artifact->format,
                    'sha256' => $artifact->sha256,
                ],
                useContextTenant: false,
            );

            return $artifact;
        });

        return ApiResponse::success(['artifact' => $this->artifactPayload($artifact)], 201);
    }

    public function reviewArtifactSignature(
        DesktopRelease $release,
        DesktopReleaseArtifact $artifact,
        Request $request,
    ): JsonResponse {
        if ($release->status !== 'draft' || $artifact->desktop_release_id !== $release->id) {
            return ApiResponse::error('ARTIFACT_NOT_REVIEWABLE', 'This artifact is not reviewable for the selected draft release.', 409);
        }

        $data = $request->validate([
            'verification_notes' => ['required', 'string', 'min:10', 'max:2000'],
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        DB::transaction(function () use ($artifact, $data, $request): void {
            $artifact->update([
                'signature_reviewed_at' => now(),
                'signature_reviewed_by' => $request->user()->id,
                'signature_review_notes' => $data['verification_notes'],
            ]);
            $this->audit->log(
                'desktop_release.artifact_signature_reviewed',
                $artifact,
                $data['reason'],
                null,
                [
                    'reviewed' => true,
                    'signature_method' => $artifact->signature_method,
                    'verification_notes' => $data['verification_notes'],
                ],
                useContextTenant: false,
            );
        });

        return ApiResponse::success(['artifact' => $this->artifactPayload($artifact->fresh())]);
    }

    public function publish(
        DesktopRelease $release,
        Request $request,
        DesktopReleaseFileStore $files,
    ): JsonResponse
    {
        $data = $request->validate(['reason' => ['required', 'string', 'min:3', 'max:500']]);
        if ($release->status === 'draft') {
            $release->loadMissing('artifacts');
            foreach ($release->artifacts as $artifact) {
                if ($files->isLocalDownloadUrl($artifact->download_url) && ! $files->isAvailable($artifact, verifyChecksum: true)) {
                    return ApiResponse::error(
                        'ARTIFACT_FILE_INVALID',
                        'A locally hosted installer must exist on the server and match its registered size and SHA-256 checksum before publication.',
                        409,
                    );
                }
            }
        }

        $release = DB::transaction(function () use ($release, $request, $data): ?DesktopRelease {
            $release = DesktopRelease::query()->lockForUpdate()->with('artifacts')->findOrFail($release->id);
            if ($release->status !== 'draft') {
                return null;
            }

            if ($release->artifacts->isEmpty()) {
                return null;
            }

            foreach ($release->artifacts as $artifact) {
                if ($artifact->signature_reviewed_at === null || $this->validateArtifactUrl($artifact->download_url) !== null) {
                    return null;
                }
            }

            $release->update([
                'status' => 'published',
                'released_at' => now(),
                'published_by' => $request->user()->id,
                'updated_by' => $request->user()->id,
            ]);
            $this->audit->log(
                'desktop_release.published',
                $release,
                $data['reason'],
                ['status' => 'draft'],
                ['status' => 'published', 'version' => $release->version],
                useContextTenant: false,
            );

            return $release->fresh('artifacts');
        });

        if ($release === null) {
            return ApiResponse::error(
                'RELEASE_NOT_READY',
                'A release can be published only when it is a draft with artifacts hosted on an approved HTTPS host and every artifact signature has been reviewed.',
                409,
            );
        }

        return ApiResponse::success(['release' => $this->payload($release)]);
    }

    public function pause(DesktopRelease $release, Request $request): JsonResponse
    {
        return $this->transition($release, 'published', 'paused', 'desktop_release.paused', $request);
    }

    public function resume(DesktopRelease $release, Request $request): JsonResponse
    {
        return $this->transition($release, 'paused', 'published', 'desktop_release.resumed', $request);
    }

    public function withdraw(DesktopRelease $release, Request $request): JsonResponse
    {
        $data = $request->validate(['reason' => ['required', 'string', 'min:3', 'max:500']]);

        $withdrawn = DB::transaction(function () use ($release, $request, $data): ?DesktopRelease {
            $locked = DesktopRelease::query()->lockForUpdate()->findOrFail($release->id);
            if (! in_array($locked->status, ['published', 'paused'], true)) {
                return null;
            }

            $beforeStatus = $locked->status;
            $locked->update(['status' => 'withdrawn', 'updated_by' => $request->user()->id]);
            $this->audit->log(
                'desktop_release.withdrawn',
                $locked,
                $data['reason'],
                ['status' => $beforeStatus],
                ['status' => 'withdrawn'],
                useContextTenant: false,
            );

            return $locked->fresh('artifacts');
        });

        if ($withdrawn === null) {
            return ApiResponse::error('RELEASE_NOT_WITHDRAWABLE', 'Only a published or paused release can be withdrawn.', 409);
        }

        return ApiResponse::success(['release' => $this->payload($withdrawn)]);
    }

    private function transition(
        DesktopRelease $release,
        string $from,
        string $to,
        string $action,
        Request $request,
    ): JsonResponse {
        $data = $request->validate(['reason' => ['required', 'string', 'min:3', 'max:500']]);
        $transitioned = DB::transaction(function () use ($release, $from, $to, $action, $request, $data): ?DesktopRelease {
            $locked = DesktopRelease::query()->lockForUpdate()->findOrFail($release->id);
            if ($locked->status !== $from) {
                return null;
            }

            $locked->update(['status' => $to, 'updated_by' => $request->user()->id]);
            $this->audit->log(
                $action,
                $locked,
                $data['reason'],
                ['status' => $from],
                ['status' => $to],
                useContextTenant: false,
            );

            return $locked->fresh('artifacts');
        });

        if ($transitioned === null) {
            return ApiResponse::error('INVALID_RELEASE_TRANSITION', "A {$release->status} release cannot be {$to}.", 409);
        }

        return ApiResponse::success(['release' => $this->payload($transitioned)]);
    }

    private function validateArtifactUrl(string $value): ?JsonResponse
    {
        $parts = parse_url($value);
        $host = strtolower((string) ($parts['host'] ?? ''));
        $allowedHosts = $this->allowedHosts();
        if (
            ($parts['scheme'] ?? null) !== 'https'
            || $host === ''
            || array_intersect(['user', 'pass', 'query', 'fragment'], array_keys($parts)) !== []
            || (isset($parts['port']) && $parts['port'] !== 443)
            || ! in_array($host, $allowedHosts, true)
        ) {
            return ApiResponse::error(
                'UNTRUSTED_RELEASE_HOST',
                'The artifact URL must use HTTPS and a host configured in BRATHAMATU_RELEASE_ALLOWED_HOSTS.',
                422,
                ['download_url' => ['This URL is not on the official release host allowlist.']],
            );
        }

        return null;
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

    private function formatMatchesPlatform(string $platform, string $format): bool
    {
        $formats = [
            'windows' => ['exe', 'msi'],
            'macos' => ['dmg', 'pkg', 'zip'],
            'linux' => ['appimage', 'deb', 'rpm'],
        ];

        return in_array($format, $formats[$platform] ?? [], true);
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(DesktopRelease $release): array
    {
        return [
            'id' => $release->uuid,
            'version' => $release->version,
            'channel' => $release->channel,
            'status' => $release->status,
            'release_notes' => $release->release_notes,
            'minimum_supported_version' => $release->minimum_supported_version,
            'mandatory' => $release->mandatory,
            'rollout_percent' => $release->rollout_percent,
            'released_at' => $release->released_at?->toIso8601String(),
            'artifacts' => $release->artifacts->map(fn (DesktopReleaseArtifact $artifact) => $this->artifactPayload($artifact))->all(),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function artifactPayload(DesktopReleaseArtifact $artifact): array
    {
        return [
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
            'signature_reviewed_at' => $artifact->signature_reviewed_at?->toIso8601String(),
            'signature_reviewed_by' => $artifact->signature_reviewed_by,
        ];
    }
}
