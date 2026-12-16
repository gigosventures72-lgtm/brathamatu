#!/usr/bin/env bash
# Start the BrathaMatu stack: Laravel API (:8000) + Vite frontend (:8080+).
# Requires MySQL/MariaDB and Redis running locally (setup.sh assumes they are).
set -euo pipefail
cd "$(dirname "$0")/.."

if ! redis-cli ping >/dev/null 2>&1; then
  echo "==> Starting Redis"
  redis-server --daemonize yes >/dev/null 2>&1 || true
fi

echo "==> Starting Laravel API on http://127.0.0.1:8000"
php backend/artisan serve --host=127.0.0.1 --port=8000 &
BACKEND_PID=$!
trap 'kill "$BACKEND_PID" 2>/dev/null || true' EXIT

sleep 1
echo "==> Starting frontend dev server"
exec npm run dev
