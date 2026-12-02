#!/usr/bin/env bash
set -euo pipefail

usage() {
    cat <<'EOF'
Usage: scripts/cpanel-ssh.sh [remote-command ...]

Connects to the community-production cPanel SSH service using the dedicated
local PuTTY PPK key. With no command, opens an interactive SSH session.

Environment overrides:
  CPANEL_HOST                  default: 174.136.57.185
  CPANEL_PORT                  default: 6543
  CPANEL_USER                  default: communi6
  CPANEL_PPK                   default: ~/.ssh/communi6_deploy_2026.ppk
  CPANEL_PASSPHRASE_FILE       default: ~/.ssh/communi6_deploy_2026.passphrase
EOF
}

if [[ "${1:-}" == "--help" || "${1:-}" == "-h" ]]; then
    usage
    exit 0
fi

host="${CPANEL_HOST:-174.136.57.185}"
port="${CPANEL_PORT:-6543}"
user="${CPANEL_USER:-communi6}"
ppk="${CPANEL_PPK:-$HOME/.ssh/communi6_deploy_2026.ppk}"
passphrase_file="${CPANEL_PASSPHRASE_FILE:-$HOME/.ssh/communi6_deploy_2026.passphrase}"

for executable in ssh puttygen mktemp; do
    if ! command -v "$executable" >/dev/null 2>&1; then
        printf 'Error: %s is required.\n' "$executable" >&2
        exit 127
    fi
done

if [[ ! -r "$ppk" ]]; then
    printf 'Error: PuTTY private key is not readable: %s\n' "$ppk" >&2
    exit 2
fi

if [[ ! -r "$passphrase_file" ]]; then
    printf 'Error: set CPANEL_KEY_PASSPHRASE_FILE to the protected local passphrase file.\n' >&2
    exit 2
fi

if [[ "$(stat -c '%a' "$passphrase_file")" != "600" ]]; then
    printf 'Error: passphrase file permissions must be 600: %s\n' "$passphrase_file" >&2
    exit 2
fi

umask 077
keyfile="$(mktemp "${TMPDIR:-/tmp}/community-cpanel-key.XXXXXX")"
trap 'rm -f -- "$keyfile"' EXIT

puttygen "$ppk" \
    --old-passphrase "$passphrase_file" \
    --new-passphrase /dev/null \
    -O private-openssh \
    -o "$keyfile"

ssh \
    -p "$port" \
    -i "$keyfile" \
    -o IdentitiesOnly=yes \
    -o BatchMode=no \
    -o ConnectTimeout=15 \
    -o ServerAliveInterval=30 \
    -o ServerAliveCountMax=3 \
    "$user@$host" "$@"
