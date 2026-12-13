<?php

namespace Tests\Feature;

use App\Models\AuditLog;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class AuditArchiveTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RbacSeeder::class);
    }

    public function test_audit_archive_moves_old_rows_and_keeps_recent_ones(): void
    {
        $old = AuditLog::create([
            'action' => 'old.action',
            'subject_type' => 'App\\Models\\Tenant',
            'subject_id' => '1',
            'reason' => 'aged',
            'created_at' => now()->subDays(400),
        ]);
        $recent = AuditLog::create([
            'action' => 'recent.action',
            'created_at' => now()->subDays(10),
        ]);

        $this->artisan('audit:archive')->assertSuccessful();

        $this->assertDatabaseMissing('audit_logs', ['id' => $old->id]);
        $this->assertDatabaseHas('audit_logs', ['id' => $recent->id]);
        $this->assertDatabaseHas('audit_logs_archive', [
            'uuid' => $old->uuid,
            'action' => 'old.action',
            'reason' => 'aged',
        ]);
        $this->assertNotNull(
            DB::table('audit_logs_archive')->where('uuid', $old->uuid)->value('archived_at'),
        );
    }

    public function test_audit_archive_dry_run_changes_nothing(): void
    {
        AuditLog::create([
            'action' => 'old.action',
            'created_at' => now()->subDays(400),
        ]);

        $this->artisan('audit:archive', ['--dry-run' => true])->assertSuccessful();

        $this->assertSame(1, DB::table('audit_logs')->count());
        $this->assertSame(0, DB::table('audit_logs_archive')->count());
    }

    public function test_audit_archive_respects_custom_days_option(): void
    {
        $row = AuditLog::create([
            'action' => 'borderline.action',
            'created_at' => now()->subDays(100),
        ]);

        $this->artisan('audit:archive', ['--days' => 50])->assertSuccessful();

        $this->assertDatabaseMissing('audit_logs', ['id' => $row->id]);
        $this->assertDatabaseHas('audit_logs_archive', ['uuid' => $row->uuid]);
    }
}
