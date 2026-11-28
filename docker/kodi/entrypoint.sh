#!/bin/sh
# Seed userdata on first start (the volume is empty), then run Kodi in a virtual X server.
# Xvfb is started explicitly: xvfb-run waits for a SIGUSR1 handshake that hangs when it runs as PID 1.
set -eu
mkdir -p "$HOME/.kodi/userdata"
for f in guisettings.xml sources.xml; do
  if [ ! -f "$HOME/.kodi/userdata/$f" ]; then
    cp "/opt/kodi-seed/$f" "$HOME/.kodi/userdata/$f"
  fi
done

export DISPLAY=:99
Xvfb "$DISPLAY" -screen 0 1280x720x24 -nolisten tcp &
for _ in $(seq 1 50); do
  [ -e /tmp/.X11-unix/X99 ] && break
  sleep 0.1
done
exec kodi --standalone
