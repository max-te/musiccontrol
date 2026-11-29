#!/usr/bin/env bash
# Runs the Playwright E2E suite inside the official Playwright container (for hosts where WebKit
# cannot run natively). The host's docker CLI + compose plugin and its docker socket are mounted
# so connection.spec.ts can stop/start the Kodi container.
# NOTE: mounting docker.sock is root-equivalent on the host. Acceptable for this dev-only script.
set -euo pipefail

die() { echo "e2e-docker: $*" >&2; exit 1; }

case "$PWD" in *:*) die "working directory '$PWD' contains ':', which breaks docker -v mounts" ;; esac

version=$(node -p "require('@playwright/test/package.json').version")
socket=$(docker context inspect --format '{{.Endpoints.docker.Host}}')
case "$socket" in unix://*) ;; *) die "docker context host '$socket' is not a unix:// socket" ;; esac
socket=${socket#unix://}
[ -S "$socket" ] || die "docker socket '$socket' is not a socket"
docker_bin=$(readlink -f "$(command -v docker)")
compose_plugin=$(docker info --format '{{range .ClientInfo.Plugins}}{{if eq .Name "compose"}}{{.Path}}{{end}}{{end}}')
[ -n "$compose_plugin" ] && [ -x "$compose_plugin" ] || die "docker compose plugin not found or not executable ('$compose_plugin')"

args=(--rm --network host -v "$PWD":/work -w /work
  -v "$socket":/var/run/docker.sock
  -v "$docker_bin":/usr/local/bin/docker:ro
  -v "$compose_plugin":/usr/local/lib/docker/cli-plugins/docker-compose:ro
  -e COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-$(basename "$PWD")}")

if docker info --format '{{.SecurityOptions}}' | grep -q rootless; then
  # Rootless Docker maps container root to the host user, so files in the repo stay owned by
  # the host user without --user (and the socket is already accessible).
  :
else
  args+=(--user "$(id -u):$(id -g)" --group-add "$(stat -c %g "$socket")" -e HOME=/tmp)
fi

exec docker run "${args[@]}" "mcr.microsoft.com/playwright:v${version}-noble" npx playwright test "$@"
