<?php

namespace Tests\Feature;

use App\Support\DeployStatus;
use Tests\TestCase;

class DeployStatusTest extends TestCase
{
    protected function tearDown(): void
    {
        @unlink(DeployStatus::path());
        @unlink(DeployStatus::path().'.tmp');
        parent::tearDown();
    }

    public function test_deploy_status_defaults_to_idle_when_no_flag_exists(): void
    {
        $this->getJson('/api/v1/deploy-status')
            ->assertOk()
            ->assertJsonPath('data.active', false)
            ->assertJsonPath('data.state', 'idle');
    }

    public function test_deploy_status_endpoint_reports_deploying_progress(): void
    {
        DeployStatus::write('deploying', 42, 'Uploading backend changes…');

        $this->getJson('/api/v1/deploy-status')
            ->assertOk()
            ->assertJsonPath('data.active', true)
            ->assertJsonPath('data.state', 'deploying')
            ->assertJsonPath('data.progress', 42)
            ->assertJsonPath('data.message', 'Uploading backend changes…')
            ->assertJsonStructure(['data' => ['started_at', 'updated_at']]);
    }

    public function test_deploy_status_command_marks_deploying_then_idle_with_finished_at(): void
    {
        $this->artisan('deploy:status', [
            '--state' => 'deploying',
            '--progress' => '25',
            '--message' => 'Building the new interface…',
        ])->assertSuccessful();

        $this->assertTrue(DeployStatus::read()['active']);

        $this->artisan('deploy:status', ['--state' => 'idle'])->assertSuccessful();

        $status = DeployStatus::read();
        $this->assertFalse($status['active']);
        $this->assertSame('idle', $status['state']);
        $this->assertNotNull($status['finished_at']);
    }

    public function test_deploy_status_command_rejects_unknown_state(): void
    {
        $this->artisan('deploy:status', ['--state' => 'bogus'])->assertFailed();
    }
}
