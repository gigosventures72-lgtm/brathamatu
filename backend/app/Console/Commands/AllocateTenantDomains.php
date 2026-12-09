<?php

namespace App\Console\Commands;

use App\Models\Tenant;
use App\Services\Tenancy\DomainEngine;
use Illuminate\Console\Attributes\Description;
use Illuminate\Console\Attributes\Signature;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

#[Signature('tenants:allocate-domains {--tenant= : Only process the tenant with this UUID}')]
#[Description('Allocate workspace domain slugs for tenants that do not have one yet')]
class AllocateTenantDomains extends Command
{
    public function handle(DomainEngine $domains): int
    {
        $query = Tenant::query()
            ->whereDoesntHave('domains', fn ($q) => $q->where('status', 'allocated'))
            ->orderBy('id');

        if ($uuid = $this->option('tenant')) {
            $query->where('uuid', $uuid);
        }

        $tenants = $query->get();
        $allocated = 0;
        $skipped = 0;

        foreach ($tenants as $tenant) {
            $slug = DB::transaction(fn () => $domains->allocateForTenant($tenant));

            if ($slug === null) {
                $skipped++;
                $this->warn("Tenant {$tenant->uuid} ({$tenant->name}): no available slug.");
            } else {
                $allocated++;
                $this->info("Tenant {$tenant->uuid} ({$tenant->name}): allocated /{$slug}");
            }
        }

        $this->info("Done. Allocated {$allocated}, skipped {$skipped} of {$tenants->count()} tenants.");

        return Command::SUCCESS;
    }
}
