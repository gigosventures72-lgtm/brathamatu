# Deployment runbook

## Topology

- Nginx/TLS → PHP-FPM 8.4 (8–16 workers per node) → Laravel `backend/`.
- MySQL 8 primary (private network, automated snapshots) + Redis 7 (cache, queue, sessions).
- Premium public homepage and staff SPA are served as static frontend files from
  `public_html`; the Laravel front controller remains `index.php`, with the API at `/api/v1`.
- Queue workers under Supervisor/systemd; scheduler via cron `* * * * * php artisan schedule:run`.

## Required environment

```
APP_ENV=production
APP_DEBUG=false
APP_URL=https://api.example.com
FRONTEND_URL=https://app.example.com
DB_CONNECTION=mysql DB_HOST=<private> DB_PORT=3306 DB_DATABASE=brathamatu DB_USERNAME=... DB_PASSWORD=...
CACHE_STORE=redis QUEUE_CONNECTION=redis REDIS_HOST=<private>
SANCTUM_TOKEN_EXPIRATION=1440
PAYMENTS_SANDBOX=false
MPESA_* / CARD_* / BANK_* = live provider values
MAIL_* = production SMTP
RETENTION_* = agreed privacy windows
```

Server hardening: `expose_php=Off`, `display_errors=Off`, opcache enabled, TLS 1.2+, HSTS at the edge,
database/Redis reachable only from the app subnet.

## cPanel SSH access

Use `scripts/cpanel-ssh.sh` for an interactive cPanel SSH session or to run a
remote command. The production cPanel SSH endpoint uses `174.136.57.185:6543`
with user `communi6`; port 22 is not available. The script uses a dedicated
Ed25519 PuTTY PPK identity under `~/.ssh/`, converts it to a temporary
OpenSSH-format key for the SSH client, and removes that temporary file when the
connection exits. It reads the key passphrase from an owner-only local file.
The private key and passphrase file remain outside the repository. Never put
the passphrase value in a script, environment file, command line, or chat.

The public key must first be imported and authorized in cPanel's SSH Access
interface. The default local key path is `~/.ssh/communi6_deploy_2026.ppk`; if
the key or passphrase path is different, override it:

```bash
CPANEL_PPK="$HOME/.ssh/alternate_cpanel_key.ppk" \
CPANEL_PASSPHRASE_FILE="$HOME/.ssh/alternate_cpanel_key.passphrase" \
scripts/cpanel-ssh.sh 'printf "ssh-ok user=%s home=%s\n" "$(id -un)" "$HOME"'
```

The host, port, and account can also be explicitly overridden with
`CPANEL_HOST`, `CPANEL_PORT`, and `CPANEL_USER`. Verify the server's host key
through the account owner's approved process before trusting a new host.

## Communitygroup frontend routing

On `communitygroup.co.ke`, `public_html/index.html` is the premium public
homepage and `public_html/staff/index.html` is the premium SPA shell used for
staff, registration, and tenant routes. Versioned frontend assets live under
`public_html/_premium-assets-v*/assets/`. The root rewrite serves `index.html`;
`index.php` and `/api/v1/*` remain Laravel-managed. Deploy the static bundle
without replacing `index.php` or changing the API rewrite behavior. Keep the
previous root HTML and `.htaccess` in `.deploy-backups/` for rollback.

Build both the public and staff shells with `npm run build:cpanel` in the
premium frontend repository. It emits `dist/client/index.html`,
`dist/client/staff/index.html`, and the versioned assets directory.

## Release steps

1. CI must be green (`.github/workflows/ci.yml`): backend tests, `composer audit`, frontend tests/build,
   `npm audit`.
2. Build artifacts with Composer running under the same PHP version as the app so optimized classmaps
   include newly added classes and Composer's platform checks use the correct runtime. On this cPanel
   host, use `/opt/cpanel/ea-php84/root/usr/bin/php /usr/local/bin/composer install --no-dev
   --optimize-autoloader`; do not use the unqualified `composer` command, which may run under the
   server's older default CLI PHP. Then run `npm ci && npm run build`.
3. Put the app in maintenance mode if the migration is not backward compatible:
   `php artisan down --retry=60`.
4. Deploy the new release directory and point the `current` symlink to it.
5. Run `php artisan migrate --force`.
6. Warm caches: `php artisan config:cache && php artisan route:cache && php artisan view:cache`.
7. Restart workers: `php artisan queue:restart`.
8. `php artisan health:check` must exit 0; then `php artisan up`.
9. Smoke test: login, tenant dashboard, POS sale, report export, support ticket (see Phase 21 checklist).

## Rollback

- Point `current` back to the previous release and `php artisan queue:restart`.
- Migrations are forward-only in production; roll back only with a reviewed down-migration and a fresh
  backup (`php artisan db:backup`) taken before the release.
- Verify `/api/v1/health` and the smoke-test list after rollback.

## Queue and database tuning

- Workers: `php artisan queue:work redis --sleep=1 --tries=3 --timeout=90 --max-time=3600`.
  Run at least two workers; use `--queue=default,imports` if imports are split later.
- Redis: `maxmemory-policy noeviction` for queue keys; separate logical DBs for cache and queue.
- MySQL: InnoDB, `innodb_buffer_pool_size` ≈ 60–70% of RAM, `max_connections` ≥ FPM workers + workers,
  slow-query log on, daily backups plus binlogs for point-in-time recovery.
- Health probe `/api/v1/health` from the load balancer every 30s; alert if non-200 for 2 minutes.

## Scheduler (cron)

```
* * * * * cd /var/www/brathamatu/current/backend && php artisan schedule:run >> /dev/null 2>&1
```

Scheduled jobs: `integrations:sync` hourly, `retention:purge` daily 02:30.
