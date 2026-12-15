#!/usr/bin/env bash
# Deploy backend files + frontend build to production while live users see a
# blocking "update in progress" overlay with live progress.
#
# Usage (from the repo root, Git Bash):
#   ./scripts/deploy-live.sh backend/app/Some/File.php backend/routes/api.php
#   ./scripts/deploy-live.sh --migrate backend/app/... backend/database/migrations/...
#   ./scripts/deploy-live.sh --frontend-only        # rebuild + publish UI only
#   ./scripts/deploy-live.sh --backend-only         # push PHP files + caches only
#
# Requires: ssh alias `brathamatu-cpanel` (override with DEPLOY_SSH), tar, scp.
set -euo pipefail

SSH="${DEPLOY_SSH:-brathamatu-cpanel}"
REMOTE_BASE="/home/communi6/communitygroup-stocktake"
REMOTE_BACKEND="$REMOTE_BASE/backend"
PHP="/opt/cpanel/ea-php84/root/usr/bin/php"
DOCROOT="/home/communi6/public_html"
SITE="https://communitygroup.co.ke"

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

MIGRATE=0
FRONTEND=1
BACKEND=1
FILES=()

for arg in "$@"; do
    case "$arg" in
        --migrate) MIGRATE=1 ;;
        --frontend-only) BACKEND=0 ;;
        --backend-only) FRONTEND=0 ;;
        --help|-h)
            sed -n '2,12p' "$0"
            exit 0
            ;;
        backend/*) FILES+=("$arg") ;;
        *) echo "Error: unexpected argument '$arg' (expected backend/... paths or flags)" >&2; exit 2 ;;
    esac
done

for f in ${FILES[@]+"${FILES[@]}"}; do
    [[ -f "$f" ]] || { echo "Error: file not found: $f" >&2; exit 2; }
done

# Auto-run migrations when a migration file is included.
if (( MIGRATE == 0 )); then
    for f in ${FILES[@]+"${FILES[@]}"}; do
        [[ "$f" == *database/migrations/* ]] && MIGRATE=1
    done
fi

status() {
    local quoted=()
    local arg
    for arg in "$@"; do quoted+=("$(printf '%q' "$arg")"); done
    ssh "$SSH" "cd '$REMOTE_BACKEND' && '$PHP' artisan deploy:status ${quoted[*]}"
}
DONE=0
finish() {
    if (( DONE == 0 )); then
        status --state=idle --progress=100 --message="Update finished" || true
    fi
}
trap finish EXIT

echo "==> Marking deployment in progress"
status --state=deploying --progress=5 --message="Preparing deployment…"

if (( BACKEND == 1 )); then
    if ((${#FILES[@]})); then
        echo "==> Uploading ${#FILES[@]} backend file(s)"
        status --state=deploying --progress=25 --message="Uploading backend changes…"
        declare -A dirs=()
        for f in "${FILES[@]}"; do
            rel="${f#backend/}"
            dir="$(dirname "$rel")"
            dirs["$dir"]=1
        done
        for dir in "${!dirs[@]}"; do
            ssh "$SSH" "mkdir -p '$REMOTE_BACKEND/$dir'"
        done
        for f in "${FILES[@]}"; do
            rel="${f#backend/}"
            scp -q "$f" "$SSH:$REMOTE_BACKEND/$rel"
            case "$rel" in
                *.php) ssh "$SSH" "'$PHP' -l '$REMOTE_BACKEND/$rel' >/dev/null" ;;
            esac
        done
        echo "    ${#FILES[@]} file(s) uploaded and lint-checked"
    fi

    if (( MIGRATE == 1 )); then
        echo "==> Running database migrations"
        status --state=deploying --progress=45 --message="Updating the database…"
        ssh "$SSH" "cd '$REMOTE_BACKEND' && '$PHP' artisan migrate --force"
    fi

    echo "==> Rebuilding caches"
    status --state=deploying --progress=60 --message="Refreshing server caches…"
    ssh "$SSH" "cd '$REMOTE_BACKEND' && '$PHP' artisan config:cache && '$PHP' artisan route:cache && '$PHP' artisan view:cache"
fi

if (( FRONTEND == 1 )); then
    echo "==> Building frontend"
    status --state=deploying --progress=72 --message="Building the new interface…"
    (cd frontend && npm run build)

    echo "==> Publishing frontend to live site"
    status --state=deploying --progress=88 --message="Publishing the update…"
    tar -C frontend/.output/public -czf - . | ssh "$SSH" "cd '$DOCROOT' && tar xzf -"
    tar -C frontend/.output/public -czf - . | ssh "$SSH" "cd '$DOCROOT/staff' && tar xzf -"
    ssh "$SSH" "cp '$DOCROOT/_shell.html' '$DOCROOT/index.html' && cp '$DOCROOT/staff/_shell.html' '$DOCROOT/staff/index.html'"

    echo "==> Verifying site"
    status --state=deploying --progress=96 --message="Verifying the deployment…"
    curl -fsS -o /dev/null "$SITE/" || { echo "Error: site check failed" >&2; exit 1; }
fi

status --state=idle --progress=100 --message="Update complete — reloading…"
DONE=1
echo "==> Deploy complete — live users will auto-reload onto the new version"
