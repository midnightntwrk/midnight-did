#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 || $# -gt 2 || ! "$1" =~ ^did-api-test-[a-z0-9][a-z0-9-]*$ ]]; then
  echo "Usage: $0 <did-api-test-project> [compose-file]" >&2
  exit 2
fi

root_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
compose_file="${2:-$root_dir/packages/api/standalone.yml}"
if [[ ! -f "$compose_file" ]]; then
  echo "Compose file does not exist: $compose_file" >&2
  exit 2
fi

exec docker compose -p "$1" -f "$compose_file" down --remove-orphans
