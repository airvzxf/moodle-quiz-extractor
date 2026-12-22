#!/usr/bin/env bash
# Ejecuta un script de Node dentro de una pantalla virtual con un navegador
# (ver Containerfile). La pantalla, el ratón y el teclado son del
# contenedor: no toca el escritorio de quien lo lanza.
#
# Uso: tools/browser-box/run.sh <firefox|chrome> <script.mjs> [argumentos]
#
# El repositorio se monta de sólo lectura; el script sólo puede escribir en
# MQX_OUT (.output-smoke/<navegador>-box), donde deja las capturas.
# Variable opcional: MQX_LAB_DIR (por defecto ~/.cache/mqx-moodle-lab).
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "${HERE}/../.." && pwd -P)"
LAB_DIR="${MQX_LAB_DIR:-$HOME/.cache/mqx-moodle-lab}"

[[ $# -ge 2 && "$1" =~ ^(firefox|chrome)$ ]] || { sed -n '2,10p' "${BASH_SOURCE[0]}"; exit 2; }
BROWSER="$1"
shift
OUT="${REPO}/.output-smoke/${BROWSER}-box"
IMAGE="localhost/mqx-${BROWSER}-box"

[[ -f "${LAB_DIR}/seed.json" ]] || { echo "Falta ${LAB_DIR}/seed.json: ejecuta tools/moodle-lab/lab.sh up" >&2; exit 1; }
port="$(sed -nE 's#.*"wwwroot": "http://127\.0\.0\.1:([0-9]+)".*#\1#p' "${LAB_DIR}/seed.json")"
[[ -n "$port" ]] || { echo "No se pudo leer el puerto del laboratorio en seed.json" >&2; exit 1; }

podman build -q -t "$IMAGE" --target "$BROWSER" "$HERE" >/dev/null
mkdir -p "$OUT"
# Del 127.0.0.1 del equipo sólo ve el puerto del laboratorio.
exec podman run --rm --init --userns keep-id --shm-size 1g \
  --network "pasta:-T,${port}" \
  -v "${REPO}:/repo:ro" -v "${OUT}:/out" -v "${LAB_DIR}/seed.json:/lab/seed.json:ro" \
  -e MQX_OUT=/out -e MQX_LAB_DIR=/lab \
  "$IMAGE" node "$@"
