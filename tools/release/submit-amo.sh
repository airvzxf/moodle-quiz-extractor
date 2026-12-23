#!/usr/bin/env bash
# Envía a addons.mozilla.org (AMO) los ZIP que ya construyó el CI, sin recompilar.
# Lo usa release.yml. Un tag -rc.N no se publica: sólo sube el ZIP de Firefox para que
# AMO lo valide, sin crear ninguna versión. No envía los metadatos ni el ZIP de fuentes.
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

submit=(
  pnpm exec wxt submit
  --firefox-zip "$base-firefox.zip"
  --firefox-sources-zip "$base-sources.zip"
  --firefox-extension-id quiztractor@rovisoft.net
  --firefox-channel listed
  --firefox-amo-metadata-file "$tmp/amo.json"
)
if [ "$tag" = "v$version" ]; then
  "${submit[@]}"
  echo "ok - la versión $version se envió a AMO y queda pendiente de revisión"
  exit
fi

# Con esta opción wxt submit sale con 0 aunque la validación tenga errores: sólo lo
# dice una línea de su salida.
"${submit[@]}" --firefox-skip-submit-review | tee "$tmp/salida.txt"
grep -qF 'Validation results: 0 errors,' "$tmp/salida.txt" ||
  fail "la salida no dice «Validation results: 0 errors,»: AMO encontró errores en el ZIP o wxt submit cambió su texto"
echo "ok - $tag es un ensayo: AMO aceptó las claves y validó el ZIP; no se creó ninguna versión"
