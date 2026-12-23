#!/usr/bin/env bash
# Runs a Node script inside a virtual screen with a browser (see
# Containerfile). The screen, the mouse and the keyboard are those of the
# container: it does not touch the desktop of whoever runs it.
#
# Usage: tools/browser-box/run.sh <firefox|chrome> <script.mjs> [arguments]
#
# The repository is mounted read-only; the script can only write to MQX_OUT
# (.output-smoke/<browser>-box/<en|es>), where it leaves the captures. Each
# language of the lab has its own folder: a run does not delete those of the other.
# Optional variable: MQX_LAB_DIR (default ~/.cache/mqx-moodle-lab).
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "${HERE}/../.." && pwd -P)"
LAB_DIR="${MQX_LAB_DIR:-$HOME/.cache/mqx-moodle-lab}"

[[ $# -ge 2 && "$1" =~ ^(firefox|chrome)$ ]] || { sed -n '2,11p' "${BASH_SOURCE[0]}"; exit 2; }
BROWSER="$1"
shift
IMAGE="localhost/mqx-${BROWSER}-box"

[[ -f "${LAB_DIR}/seed.json" ]] || { echo "${LAB_DIR}/seed.json is missing: run tools/moodle-lab/lab.sh up" >&2; exit 1; }
port="$(sed -nE 's#.*"wwwroot": "http://127\.0\.0\.1:([0-9]+)".*#\1#p' "${LAB_DIR}/seed.json")"
[[ -n "$port" ]] || { echo "Could not read the port of the lab in seed.json" >&2; exit 1; }
# es_mx is the Spanish of the lab.
lang="$(sed -nE 's#.*"lang": "(en|es)(_mx)?".*#\1#p' "${LAB_DIR}/seed.json")"
[[ -n "$lang" ]] || { echo "Could not read the language of the lab in seed.json" >&2; exit 1; }
OUT="${REPO}/.output-smoke/${BROWSER}-box/${lang}"

podman build -q -t "$IMAGE" --target "$BROWSER" "$HERE" >/dev/null
mkdir -p "$OUT"
# Of the 127.0.0.1 of the computer it only sees the port of the lab.
exec podman run --rm --init --userns keep-id --shm-size 1g \
  --network "pasta:-T,${port}" \
  -v "${REPO}:/repo:ro" -v "${OUT}:/out" -v "${LAB_DIR}/seed.json:/lab/seed.json:ro" \
  -e MQX_OUT=/out -e MQX_LAB_DIR=/lab \
  "$IMAGE" node "$@"
