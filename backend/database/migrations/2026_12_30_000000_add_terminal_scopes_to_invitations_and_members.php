<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('invitation_terminal_scopes', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $table->foreignId('invitation_id')->constrained()->cascadeOnDelete();
            $table->foreignId('pos_terminal_id')->constrained('pos_terminals')->cascadeOnDelete();
            $table->timestamps();
            $table->unique(['invitation_id', 'pos_terminal_id'], 'inv_terminal_scopes_unique');
            $table->index(['tenant_id', 'invitation_id']);
        });

        Schema::create('user_terminal_scopes', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('pos_terminal_id')->constrained('pos_terminals')->cascadeOnDelete();
            $table->timestamps();
            $table->unique(['tenant_id', 'user_id', 'pos_terminal_id'], 'user_terminal_scopes_unique');
            $table->index(['tenant_id', 'user_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('user_terminal_scopes');
        Schema::dropIfExists('invitation_terminal_scopes');
    }
};
