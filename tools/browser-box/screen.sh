#!/usr/bin/env bash
# Arranca la pantalla virtual dentro del contenedor y ejecuta en ella la
# orden recibida. Lo llama run.sh; no se usa fuera del contenedor.
set -euo pipefail

if [[ -z "${DBUS_SESSION_BUS_ADDRESS:-}" ]]; then
  # HOME propio: el contenedor corre con el UID de quien lo lanza.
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

# El navegador publica su árbol de accesibilidad (botones, textos y posiciones).
export GNOME_ACCESSIBILITY=1
exec "$@"
