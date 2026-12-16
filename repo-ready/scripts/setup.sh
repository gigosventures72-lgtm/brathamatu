#!/usr/bin/env bash
# One-time setup for the BrathaMatu full-stack repo:
# Laravel API in backend/ + TanStack frontend at the repo root.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "==> Backend: composer install"
if [ ! -d backend/vendor ]; then
  (cd backend && composer install --no-interaction --prefer-dist)
else
  echo "    vendor/ already present, skipping"
fi

if [ ! -f backend/.env ]; then
  echo "==> Backend: creating .env"
  cp backend/.env.example backend/.env
  php backend/artisan key:generate --no-interaction
else
  echo "==> Backend: .env already present, skipping"
fi

echo "==> Frontend: npm install"
if [ ! -d node_modules ]; then
  npm install
else
  echo "    node_modules/ already present, skipping"
fi

echo "==> Database: migrate + seed"
php backend/artisan migrate --seed --no-interaction

echo ""
echo "Setup complete. Start everything with:  ./scripts/dev.sh"
echo "Frontend: http://127.0.0.1:8081 (or next free port)   API: http://127.0.0.1:8000"
