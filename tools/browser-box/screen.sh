#!/usr/bin/env bash
# Starts the virtual screen inside the container and runs the given command
# in it. run.sh calls it; it is not used outside the container.
set -euo pipefail

if [[ -z "${DBUS_SESSION_BUS_ADDRESS:-}" ]]; then
  # Its own HOME: the container runs with the UID of whoever starts it.
  export HOME=/tmp/home XDG_RUNTIME_DIR=/tmp/run
  mkdir -p "$HOME" "$XDG_RUNTIME_DIR"
  chmod 700 "$XDG_RUNTIME_DIR"
  exec dbus-run-session -- "$0" "$@"
fi

export DISPLAY=:99
Xvfb "$DISPLAY" -screen 0 1280x1000x24 -nolisten tcp >/tmp/xvfb.log 2>&1 &
for _ in $(seq 1 50); do
  xdotool getdisplaygeometry >/dev/null 2>&1 && break
  sleep 0.1
done
xdotool getdisplaygeometry >/dev/null || { cat /tmp/xvfb.log >&2; exit 1; }
openbox >/tmp/openbox.log 2>&1 &

# The browser publishes its accessibility tree (buttons, texts and positions).
export GNOME_ACCESSIBILITY=1
exec "$@"
