<?php

namespace App\Console\Commands;

use App\Support\DeployStatus;
use Illuminate\Console\Command;

final class SetDeployStatus extends Command
{
    protected $signature = 'deploy:status
        {--state=idle : Target state: deploying or idle}
        {--progress= : Progress percentage 0-100 (deploying only)}
        {--message= : Short status message shown to live users}';

    protected $description = 'Mark a deployment as in progress or complete so live clients show an update overlay.';

    public function handle(): int
    {
        $state = (string) $this->option('state');
        if (! in_array($state, ['deploying', 'idle'], true)) {
            $this->error('State must be "deploying" or "idle".');

            return self::FAILURE;
        }

        $progress = $this->option('progress');
        $progress = $progress === null ? null : max(0, min(100, (int) $progress));

        DeployStatus::write($state, $progress, $this->option('message'));

        $this->info("Deploy status set to \"{$state}\"".($progress !== null ? " ({$progress}%)" : '').'.');

        return self::SUCCESS;
    }
}
