<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('invitation_branch_scopes', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $table->foreignId('invitation_id')->constrained()->cascadeOnDelete();
            $table->foreignId('branch_id')->constrained()->cascadeOnDelete();
            $table->timestamps();
            $table->unique(['invitation_id', 'branch_id'], 'inv_branch_scopes_unique');
            $table->index(['tenant_id', 'invitation_id']);
        });

        Schema::create('invitation_activity_scopes', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $table->foreignId('invitation_id')->constrained()->cascadeOnDelete();
            $table->foreignId('tenant_activity_id')->constrained('tenant_activities')->cascadeOnDelete();
            $table->timestamps();
            $table->unique(['invitation_id', 'tenant_activity_id'], 'inv_activity_scopes_unique');
            $table->index(['tenant_id', 'invitation_id']);
        });

        Schema::create('invitation_department_scopes', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $table->foreignId('invitation_id')->constrained()->cascadeOnDelete();
            $table->foreignId('department_id')->constrained()->cascadeOnDelete();
            $table->timestamps();
            $table->unique(['invitation_id', 'department_id'], 'inv_dept_scopes_unique');
            $table->index(['tenant_id', 'invitation_id']);
        });

        Schema::create('user_activity_scopes', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('tenant_activity_id')->constrained('tenant_activities')->cascadeOnDelete();
            $table->timestamps();
            $table->unique(['tenant_id', 'user_id', 'tenant_activity_id'], 'user_activity_scopes_unique');
            $table->index(['tenant_id', 'user_id']);
        });

        Schema::create('user_department_scopes', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('department_id')->constrained()->cascadeOnDelete();
            $table->timestamps();
            $table->unique(['tenant_id', 'user_id', 'department_id'], 'user_dept_scopes_unique');
            $table->index(['tenant_id', 'user_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('user_department_scopes');
        Schema::dropIfExists('user_activity_scopes');
        Schema::dropIfExists('invitation_department_scopes');
        Schema::dropIfExists('invitation_activity_scopes');
        Schema::dropIfExists('invitation_branch_scopes');
    }
};
