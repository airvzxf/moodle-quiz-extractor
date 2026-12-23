#!/usr/bin/env bash
# Envía a addons.mozilla.org (AMO) los ZIP que ya construyó el CI, sin recompilar.
# Lo usa release.yml. Un tag -rc.N no se publica: sólo comprueba que los ZIP existen y
# que AMO acepta las claves, no el contenido de los ZIP ni los metadatos.
# Las claves de la API de AMO se leen del entorno: FIREFOX_JWT_ISSUER y FIREFOX_JWT_SECRET.
# Uso: tools/release/submit-amo.sh vX.Y.Z[-rc.N] <carpeta con los ZIP>
set -euo pipefail

fail() {
  echo "ERROR: $*" >&2
  exit 1
}

[ $# -eq 2 ] || fail "faltan datos. Uso: $0 vX.Y.Z[-rc.N] <carpeta con los ZIP>"
tag=$1
folder=$2

number='(0|[1-9][0-9]*)'
[[ $tag =~ ^v$number\.$number\.$number(-rc\.[1-9][0-9]*)?$ ]] ||
  fail "«$tag» no tiene la forma vX.Y.Z ni vX.Y.Z-rc.N"
version=${tag#v}
version=${version%%-*}

base=$folder/quiztractor-$version
for zip in "$base-firefox.zip" "$base-sources.zip"; do
  [ -f "$zip" ] || fail "falta $zip"
done
for name in FIREFOX_JWT_ISSUER FIREFOX_JWT_SECRET; do
  [ -n "${!name:-}" ] || fail "falta la variable $name, con la clave de la API de AMO"
done

# AMO no copia las notas para quien revisa de una versión a otra: van en cada envío.
# Sólo «version»: lo que se ponga fuera de esa clave cambia la ficha.
# Cada español va aparte: a quien le falta el suyo, AMO le enseña el inglés.
tmp=$(mktemp -d)
trap 'rm -rf -- "${tmp:?}"' EXIT
jq -n --rawfile approval "$(dirname "$0")/../../store/amo-notas-revisores.txt" \
  --arg url "https://github.com/airvzxf/quiztractor/releases/tag/$tag" '
  { version: {
      approval_notes: $approval,
      release_notes: (
        { "en-US": "Release notes (in Spanish): \($url)" } +
        (["es-ES", "es-MX", "es-AR", "es-CL"] | map({ (.): "Notas de la versión: \($url)" }) | add)) } }
  ' >"$tmp/amo.json"

options=()
[ "$tag" = "v$version" ] || options+=(--dry-run)
pnpm exec wxt submit \
  --firefox-zip "$base-firefox.zip" \
  --firefox-sources-zip "$base-sources.zip" \
  --firefox-extension-id quiztractor@rovisoft.net \
  --firefox-channel listed \
  --firefox-amo-metadata-file "$tmp/amo.json" \
  "${options[@]}"

if [ "$tag" = "v$version" ]; then
  echo "ok - la versión $version se envió a AMO y queda pendiente de revisión"
else
  echo "ok - $tag es un ensayo: los ZIP están y AMO acepta las claves; no se envió nada"
fi
