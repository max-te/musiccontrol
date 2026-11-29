#!/usr/bin/env bash
# Copies dist/ over the installed addon on a LibreELEC/CoreELEC box via ssh. Kodi serves the
# webinterface's static files straight from disk, so a browser reload picks up the new build
# without reinstalling or restarting Kodi. Changes to addon.xml itself need a Kodi restart.
# Target: first argument, else KODI_SSH (from the environment or .env), e.g. root@coreelec.local.
# Uses tar over ssh because LibreELEC/CoreELEC ship without rsync.
set -euo pipefail

die() { echo "deploy: $*" >&2; exit 1; }

if [[ -z "${1:-}" && -z "${KODI_SSH:-}" && -f .env ]]; then
  KODI_SSH=$(sed -n 's/^KODI_SSH=//p' .env | tail -n1 | tr -d "\"'")
fi
target=${1:-${KODI_SSH:-}}
[[ -n "$target" ]] || die "no target: pass user@host or set KODI_SSH (e.g. in .env)"
[[ -f dist/addon.xml && -f dist/index.html ]] || die "dist/ is incomplete; build first"

# Built locally, staged next to the addon, then swapped in so Kodi never serves a half-copied tree.
# The addon must already be installed once (from the zip) so Kodi knows about it.
remote_script='
set -e
d=/storage/.kodi/addons/webinterface.musiccontrol
[ -f "$d/addon.xml" ] || { echo "addon not installed on this box; install the zip once first" >&2; exit 1; }
rm -rf "$d.new" "$d.old"
mkdir "$d.new"
tar -C "$d.new" -xf -
mv "$d" "$d.old"
mv "$d.new" "$d"
rm -rf "$d.old"
'

tar -C dist -cf - . | ssh "$target" "$remote_script"
echo "deploy: dist/ deployed to $target; reload the page in the browser"
