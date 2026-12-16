<?php

namespace App\Console\Commands;

use App\Models\TenantDomain;
use App\Services\Tenancy\CpanelSubdomainProvisioner;
use Illuminate\Console\Attributes\Description;
use Illuminate\Console\Attributes\Signature;
use Illuminate\Console\Command;

#[Signature('tenants:provision-subdomains {--dry-run : List what would be provisioned without creating subdomains}')]
#[Description('Create cPanel subdomains for allocated tenant workspace domains')]
class ProvisionTenantSubdomains extends Command
{
    public function handle(CpanelSubdomainProvisioner $provisioner): int
    {
        if (! $provisioner->isAvailable()) {
            $this->warn('cPanel UAPI is not available on this host; subdomain provisioning is disabled.');

            return Command::SUCCESS;
        }

        $domains = TenantDomain::query()
            ->where('status', 'allocated')
            ->whereHas('tenant', fn ($query) => $query->where('status', 'active'))
            ->orderBy('id')
            ->get();

        $existing = $provisioner->existingSubdomains();
        $created = 0;
        $skipped = 0;
        $failed = 0;

        foreach ($domains as $domain) {
            $slug = $domain->subdomain ?: $domain->slug;

            if (in_array($slug, $existing, true)) {
                $skipped++;

                continue;
            }

            if ($this->option('dry-run')) {
                $this->line("Would provision {$slug}.".config('tenancy.base_domain'));
                $created++;

                continue;
            }

            if ($provisioner->provision($slug)) {
                $created++;
                $this->info("Provisioned {$slug}.".config('tenancy.base_domain'));
                $existing[] = $slug;
            } else {
                $failed++;
                $this->error("Failed to provision {$slug}.");
            }
        }

        $this->info("Done. Provisioned {$created}, already existed {$skipped}, failed {$failed} of {$domains->count()} domains.");

        return $failed > 0 ? Command::FAILURE : Command::SUCCESS;
    }
}
