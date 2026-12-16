<?php

namespace App\Services\Tenancy;

use Symfony\Component\Process\Process;

/**
 * Provisions real subdomains ({slug}.{base_domain}) on cPanel shared hosting
 * through the account's UAPI. Web requests cannot shell out (exec functions
 * are disabled in PHP-FPM), so provisioning runs from Artisan commands and
 * the scheduler instead.
 *
 * Each subdomain is pointed at the application docroot so the same frontend
 * shell and /api front controller serve both the apex and tenant hosts.
 */
final class CpanelSubdomainProvisioner
{
    private const UAPI_TIMEOUT = 60;

    public function isAvailable(): bool
    {
        if (! config('tenancy.cpanel_provisioning', true)) {
            return false;
        }

        $process = new Process(['sh', '-lc', 'command -v uapi'], timeout: 10);
        $process->run();

        return $process->isSuccessful();
    }

    /**
     * @return list<string> subdomain labels that already exist on the account
     */
    public function existingSubdomains(): array
    {
        $process = $this->uapi(['SubDomain', 'listsubdomains']);
        if ($process === null || ! $process->isSuccessful()) {
            return [];
        }

        preg_match_all('/^\s+subdomain:\s*(\S+)\s*$/m', $process->getOutput(), $matches);

        return array_values(array_unique($matches[1] ?? []));
    }

    /**
     * Creates {slug}.{base_domain} pointing at the app docroot. Idempotent:
     * returns true when the subdomain already exists or was created.
     */
    public function provision(string $slug): bool
    {
        $slug = strtolower(trim($slug));
        $base = trim((string) config('tenancy.base_domain'), '.');

        if ($slug === '' || $base === '' || in_array($slug, $this->existingSubdomains(), true)) {
            return true;
        }

        $process = $this->uapi([
            'SubDomain',
            'addsubdomain',
            'domain='.$slug,
            'rootdomain='.$base,
            'dir=public_html',
            'disallowdot=1',
        ]);

        return $process !== null
            && $process->isSuccessful()
            && str_contains($process->getOutput(), 'status: 1');
    }

    private function uapi(array $arguments): ?Process
    {
        if (! $this->isAvailable()) {
            return null;
        }

        $process = new Process(array_merge(['uapi'], $arguments), timeout: self::UAPI_TIMEOUT);
        $process->run();

        return $process;
    }
}
