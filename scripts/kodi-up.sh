#!/usr/bin/env bash
# Starts dockerized Kodi 21 with the given compose profile (sample or personal).
# Defaults to sample so the sample library is ready for dev and tests.
set -euo pipefail

profile=${1:-sample}
case "$profile" in
  sample|personal) ;;
  *) echo "kodi-up: unknown profile '$profile' (expected 'sample' or 'personal')" >&2; exit 1 ;;
esac

mkdir -p dist tools/sample-library/out
exec docker compose --profile "$profile" up -d --build --wait
