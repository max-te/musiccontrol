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
# A stop/start keeps the container filesystem: drop X and Pulse state left by the previous run.
rm -f /tmp/.X99-lock /tmp/.X11-unix/X99
Xvfb "$DISPLAY" -screen 0 1280x720x24 -nolisten tcp &
for _ in $(seq 1 50); do
  [ -e /tmp/.X11-unix/X99 ] && break
  sleep 0.1
done
[ -e /tmp/.X11-unix/X99 ] || { echo "Xvfb failed to start" >&2; exit 1; }

# Silent audio sink: a PulseAudio null sink is paced in real time, so playback time advances.
# (Kodi without any sink never progresses; an ALSA null device would not be paced.)
export XDG_RUNTIME_DIR=/tmp/runtime-kodi
mkdir -p "$XDG_RUNTIME_DIR" && chmod 700 "$XDG_RUNTIME_DIR"
rm -f "$XDG_RUNTIME_DIR/pulse/pid" "$XDG_RUNTIME_DIR/pulse/native"
pulseaudio --daemonize=yes --exit-idle-time=-1 --disallow-exit --log-target=stderr \
  -n -L module-native-protocol-unix -L module-always-sink \
  -L "module-null-sink sink_name=silent"
exec kodi --standalone
