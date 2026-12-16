<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('desktop_releases', function (Blueprint $table): void {
            $table->id();
            $table->ulid('uuid')->unique();
            $table->string('version', 64);
            $table->string('channel', 16);
            $table->string('status', 20)->default('draft');
            $table->text('release_notes');
            $table->string('minimum_supported_version', 64)->nullable();
            $table->boolean('mandatory')->default(false);
            $table->unsignedTinyInteger('rollout_percent')->default(100);
            $table->timestamp('released_at')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('published_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->unique(['channel', 'version']);
            $table->index(['channel', 'status', 'released_at']);
        });

        Schema::create('desktop_release_artifacts', function (Blueprint $table): void {
            $table->id();
            $table->ulid('uuid')->unique();
            $table->foreignId('desktop_release_id')->constrained('desktop_releases')->cascadeOnDelete();
            $table->string('platform', 16);
            $table->string('architecture', 16);
            $table->string('format', 16);
            $table->string('download_url', 2048);
            $table->unsignedBigInteger('file_size_bytes');
            $table->char('sha256', 64);
            $table->string('signer', 200);
            $table->string('signature_fingerprint', 255)->nullable();
            $table->string('signature_method', 32);
            $table->timestamp('signature_reviewed_at')->nullable();
            $table->foreignId('signature_reviewed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->text('signature_review_notes')->nullable();
            $table->timestamps();
            $table->unique(
                ['desktop_release_id', 'platform', 'architecture', 'format'],
                'desktop_release_artifacts_variant_unique',
            );
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('desktop_release_artifacts');
        Schema::dropIfExists('desktop_releases');
    }
};
