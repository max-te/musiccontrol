#!/usr/bin/env bash
# Runs the Playwright E2E suite inside the official Playwright container (for hosts where WebKit
# cannot run natively). The host's docker CLI + compose plugin and its docker socket are mounted
# so connection.spec.ts can stop/start the Kodi container.
# NOTE: mounting docker.sock is root-equivalent on the host. Acceptable for this dev-only script.
set -euo pipefail

die() { echo "e2e-docker: $*" >&2; exit 1; }

case "$PWD" in *:*) die "working directory '$PWD' contains ':', which breaks docker -v mounts" ;; esac

version=$(node -p "require('@playwright/test/package.json').version")

if docker --version 2>/dev/null | grep -q podman; then
  # Podman's "docker" is a shell wrapper around podman, so it cannot run in the container.
  # The container gets a shim instead, because the tests only call "docker compose".
  podman=1
  socket=$(podman info --format '{{.Host.RemoteSocket.Path}}')
  socket=${socket#unix://}
  for dir in "${DOCKER_CONFIG:-$HOME/.docker}/cli-plugins" /usr/local/lib/docker/cli-plugins /usr/lib/docker/cli-plugins; do
    [ -x "$dir/docker-compose" ] && { compose_plugin=$dir/docker-compose; break; }
  done
  docker_bin=$(mktemp)
  trap 'rm -f "$docker_bin"' EXIT
  printf '#!/bin/sh\n[ "$1" = compose ] || { echo "docker shim: only compose is supported" >&2; exit 1; }\nshift; exec docker-compose "$@"\n' >"$docker_bin"
  chmod +x "$docker_bin"
  compose_target=/usr/local/bin/docker-compose
else
  podman=
  socket=$(docker context inspect --format '{{.Endpoints.docker.Host}}')
  case "$socket" in unix://*) ;; *) die "docker context host '$socket' is not a unix:// socket" ;; esac
  socket=${socket#unix://}
  docker_bin=$(readlink -f "$(command -v docker)")
  compose_plugin=$(docker info --format '{{range .ClientInfo.Plugins}}{{if eq .Name "compose"}}{{.Path}}{{end}}{{end}}')
  compose_target=/usr/local/lib/docker/cli-plugins/docker-compose
fi
[ -S "$socket" ] || die "docker socket '$socket' is not a socket"
[ -n "${compose_plugin:-}" ] && [ -x "$compose_plugin" ] || die "docker compose plugin not found or not executable ('${compose_plugin:-}')"

args=(--rm --network host -v "$PWD":/work -w /work
  -v "$socket":/var/run/docker.sock
  -v "$docker_bin":/usr/local/bin/docker:ro
  -v "$compose_plugin":"$compose_target":ro
  -e COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-$(basename "$PWD")}")

if [ -n "$podman" ]; then
  # Rootless Podman also maps container root to the host user.
  [ "$(podman info --format '{{.Host.Security.Rootless}}')" = true ] || args+=(--user "$(id -u):$(id -g)" -e HOME=/tmp)
elif docker info --format '{{.SecurityOptions}}' | grep -q rootless; then
  # Rootless Docker maps container root to the host user, so files in the repo stay owned by
  # the host user without --user (and the socket is already accessible).
  :
else
  args+=(--user "$(id -u):$(id -g)" --group-add "$(stat -c %g "$socket")" -e HOME=/tmp)
fi

pnpm run build
docker run "${args[@]}" "mcr.microsoft.com/playwright:v${version}-noble" npx playwright test "$@"
