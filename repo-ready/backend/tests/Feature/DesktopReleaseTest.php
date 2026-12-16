<?php

namespace Tests\Feature;

use App\Models\DesktopRelease;
use App\Models\DesktopReleaseArtifact;
use App\Models\User;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class DesktopReleaseTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RbacSeeder::class);
    }

    private function platformUser(string $role = 'release-manager'): User
    {
        $user = User::factory()->create();
        $user->assignRole($role);

        return $user;
    }

    private function asPlatform(User $user): static
    {
        $this->app->make('auth')->forgetGuards();

        return $this->withToken($user->createToken('test')->plainTextToken);
    }

    public function test_release_routes_require_a_platform_release_permission(): void
    {
        $user = $this->platformUser('operations-manager');

        $this->asPlatform($user)
            ->getJson('/api/v1/platform/desktop-releases')
            ->assertForbidden();
    }

    public function test_release_publication_requires_approved_host_and_audited_signature_review(): void
    {
        $user = $this->platformUser();
        $this->asPlatform($user);

        $release = $this->postJson('/api/v1/platform/desktop-releases', [
            'version' => '1.4.0',
            'channel' => 'stable',
            'release_notes' => 'Improved offline stocktake recovery.',
            'rollout_percent' => 25,
            'reason' => 'Prepare the staged stable rollout.',
        ])->assertCreated()->json('data.release');

        $artifact = [
            'platform' => 'windows',
            'architecture' => 'x64',
            'format' => 'exe',
            'download_url' => 'https://downloads.communitygroup.co.ke/releases/BrathaMatu-1.4.0-win-x64.exe',
            'file_size_bytes' => 1024,
            'sha256' => str_repeat('a', 64),
            'signer' => 'BrathaMatu Ltd',
            'signature_fingerprint' => 'ABCD1234',
            'signature_method' => 'authenticode',
            'reason' => 'Register the signed Windows artifact.',
        ];

        $this->postJson("/api/v1/platform/desktop-releases/{$release['id']}/artifacts", $artifact)
            ->assertUnprocessable()
            ->assertJsonPath('error.code', 'UNTRUSTED_RELEASE_HOST');

        config(['desktop_releases.allowed_hosts' => ['downloads.communitygroup.co.ke']]);
        $artifactResponse = $this->postJson(
            "/api/v1/platform/desktop-releases/{$release['id']}/artifacts",
            $artifact,
        )->assertCreated();
        $artifactId = $artifactResponse->json('data.artifact.id');

        $this->postJson("/api/v1/platform/desktop-releases/{$release['id']}/publish", [
            'reason' => 'Publish after verification.',
        ])->assertStatus(409)->assertJsonPath('error.code', 'RELEASE_NOT_READY');

        $this->postJson("/api/v1/platform/desktop-releases/{$release['id']}/artifacts/{$artifactId}/review-signature", [
            'verification_notes' => 'Verified Authenticode signer and local digest against release manifest.',
            'reason' => 'Complete the signature review.',
        ])->assertOk()->assertJsonPath('data.artifact.signature_reviewed_by', $user->id);

        $this->postJson("/api/v1/platform/desktop-releases/{$release['id']}/publish", [
            'reason' => 'Publish the verified stable release.',
        ])->assertOk()->assertJsonPath('data.release.status', 'published');

        $this->getJson('/api/v1/public/desktop-releases')
            ->assertOk()
            ->assertJsonPath('data.release.version', '1.4.0')
            ->assertJsonPath('data.release.artifacts.0.sha256', str_repeat('a', 64));

        $this->postJson("/api/v1/platform/desktop-releases/{$release['id']}/pause", [
            'reason' => 'Pause while monitoring rollout health.',
        ])->assertOk()->assertJsonPath('data.release.status', 'paused');

        $this->getJson('/api/v1/public/desktop-releases')
            ->assertOk()
            ->assertJsonPath('data.release', null);

        $this->postJson("/api/v1/platform/desktop-releases/{$release['id']}/resume", [
            'reason' => 'Resume after reviewing rollout health.',
        ])->assertOk()->assertJsonPath('data.release.status', 'published');
    }

    public function test_public_downloads_hide_beta_internal_and_unreviewed_artifacts(): void
    {
        config(['desktop_releases.allowed_hosts' => ['downloads.communitygroup.co.ke']]);
        $stable = DesktopRelease::create([
            'version' => '1.0.0',
            'channel' => 'stable',
            'status' => 'published',
            'release_notes' => 'Stable release.',
            'rollout_percent' => 100,
            'released_at' => now(),
        ]);
        DesktopReleaseArtifact::create([
            'desktop_release_id' => $stable->id,
            'platform' => 'linux',
            'architecture' => 'x64',
            'format' => 'appimage',
            'download_url' => 'https://downloads.communitygroup.co.ke/releases/BrathaMatu-1.0.0.AppImage',
            'file_size_bytes' => 1024,
            'sha256' => str_repeat('b', 64),
            'signer' => 'BrathaMatu Ltd',
            'signature_method' => 'gpg',
            'signature_reviewed_at' => now(),
        ]);
        DesktopRelease::create([
            'version' => '1.1.0-beta.1',
            'channel' => 'beta',
            'status' => 'published',
            'release_notes' => 'Beta release.',
            'rollout_percent' => 100,
            'released_at' => now()->addSecond(),
        ]);

        $this->getJson('/api/v1/public/desktop-releases')
            ->assertOk()
            ->assertJsonPath('data.release.version', '1.0.0')
            ->assertJsonMissing(['version' => '1.1.0-beta.1']);
    }

    public function test_mandatory_release_cannot_start_with_partial_rollout(): void
    {
        $this->asPlatform($this->platformUser())
            ->postJson('/api/v1/platform/desktop-releases', [
                'version' => '1.5.0',
                'channel' => 'stable',
                'release_notes' => 'Mandatory security update.',
                'mandatory' => true,
                'rollout_percent' => 25,
                'reason' => 'This rollout must be complete before enforcement.',
            ])
            ->assertUnprocessable()
            ->assertJsonPath('error.code', 'INVALID_MANDATORY_ROLLOUT');
    }

    public function test_public_download_page_offers_the_web_app_without_a_desktop_release(): void
    {
        config([
            'marketing.app_url' => 'https://communitygroup.co.ke',
            'marketing.indexable' => true,
        ]);

        $this->get('/download')
            ->assertOk()
            ->assertSee('Choose your BrathaMatu app')
            ->assertSee('Web app (PWA)')
            ->assertSee('No approved desktop release is available yet')
            ->assertSee('Open BrathaMatu')
            ->assertSee('href="https://communitygroup.co.ke/app"', false);

        $this->get('/sitemap.xml')
            ->assertOk()
            ->assertSee('<loc>'.\App\Services\Marketing\PublicUrls::path('download').'</loc>', false);
    }

    public function test_company_host_downloads_are_checksum_verified_and_streamed(): void
    {
        config([
            'desktop_releases.allowed_hosts' => ['communitygroup.co.ke'],
            'desktop_releases.download_host' => 'communitygroup.co.ke',
        ]);
        Storage::fake('local');

        $filename = 'BrathaMatu-1.0.0-win-x64.exe';
        $contents = 'verified installer bytes';
        $path = 'desktop-downloads/'.$filename;
        Storage::disk('local')->put($path, $contents);

        $release = DesktopRelease::create([
            'version' => '1.0.0',
            'channel' => 'stable',
            'status' => 'published',
            'release_notes' => 'Stable release.',
            'rollout_percent' => 100,
            'released_at' => now(),
        ]);
        DesktopReleaseArtifact::create([
            'desktop_release_id' => $release->id,
            'platform' => 'windows',
            'architecture' => 'x64',
            'format' => 'exe',
            'download_url' => 'https://communitygroup.co.ke/downloads/'.$filename,
            'file_size_bytes' => strlen($contents),
            'sha256' => hash('sha256', $contents),
            'signer' => 'BrathaMatu Ltd',
            'signature_method' => 'authenticode',
            'signature_reviewed_at' => now(),
        ]);

        $this->get('/download')
            ->assertOk()
            ->assertSee('BrathaMatu 1.0.0')
            ->assertSee('Download EXE for Windows')
            ->assertSee('https://communitygroup.co.ke/downloads/'.$filename);

        $this->get('https://communitygroup.co.ke/downloads/'.$filename)
            ->assertOk()
            ->assertDownload($filename)
            ->assertHeaderContains('Cache-Control', 'max-age=3600')
            ->assertHeader('X-Content-Type-Options', 'nosniff');
    }

    public function test_local_installer_publication_rejects_a_mismatched_checksum(): void
    {
        config([
            'desktop_releases.allowed_hosts' => ['communitygroup.co.ke'],
            'desktop_releases.download_host' => 'communitygroup.co.ke',
        ]);
        Storage::fake('local');

        $user = $this->platformUser();
        $this->asPlatform($user);
        $release = $this->postJson('/api/v1/platform/desktop-releases', [
            'version' => '1.6.0',
            'channel' => 'stable',
            'release_notes' => 'Prepared for public installation.',
            'rollout_percent' => 100,
            'reason' => 'Prepare the release.',
        ])->assertCreated()->json('data.release');
        $filename = 'BrathaMatu-1.6.0-win-x64.exe';
        $contents = 'signed installer bytes';
        Storage::disk('local')->put('desktop-downloads/'.$filename, $contents);

        $artifact = $this->postJson("/api/v1/platform/desktop-releases/{$release['id']}/artifacts", [
            'platform' => 'windows',
            'architecture' => 'x64',
            'format' => 'exe',
            'download_url' => 'https://communitygroup.co.ke/downloads/'.$filename,
            'file_size_bytes' => strlen($contents),
            'sha256' => str_repeat('a', 64),
            'signer' => 'BrathaMatu Ltd',
            'signature_method' => 'authenticode',
            'reason' => 'Register the installer.',
        ])->assertCreated()->json('data.artifact');

        $this->postJson("/api/v1/platform/desktop-releases/{$release['id']}/artifacts/{$artifact['id']}/review-signature", [
            'verification_notes' => 'Verified the operating-system signer and release identity.',
            'reason' => 'Record the signature review.',
        ])->assertOk();

        $this->postJson("/api/v1/platform/desktop-releases/{$release['id']}/publish", [
            'reason' => 'Publish the verified installer.',
        ])->assertStatus(409)->assertJsonPath('error.code', 'ARTIFACT_FILE_INVALID');
    }
}
