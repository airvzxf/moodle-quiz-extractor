#!/usr/bin/env bash
# Comprueba un tag de versión antes de publicarlo: firma, origen, versión y
# notas. Lo usa release.yml y sirve igual en local, antes de empujar el tag.
# Las claves de confianza se leen de origin/main y no del tag: así, una clave
# retirada en main deja de valer también para los commits antiguos.
# No toca ~/.gnupg ni la configuración de git.
# Uso: tools/release/verify-tag.sh vX.Y.Z[-rc.N] [archivo donde dejar las notas]
set -euo pipefail

fail() {
  echo "ERROR: $*" >&2
  exit 1
}

[ $# -ge 1 ] || fail "falta el tag. Uso: $0 vX.Y.Z[-rc.N] [archivo para las notas]"
tag=$1
notes_file=${2:-}
ref="refs/tags/$tag"
main=refs/remotes/origin/main

number='(0|[1-9][0-9]*)'
[[ $tag =~ ^v$number\.$number\.$number(-rc\.[1-9][0-9]*)?$ ]] ||
  fail "«$tag» no tiene la forma vX.Y.Z ni vX.Y.Z-rc.N"
# Un -rc.N ensaya la misma versión: mismo package.json y mismas notas.
version=${tag#v}
version=${version%%-*}

git fetch --quiet --no-tags origin "+refs/heads/main:$main" || fail 'no se pudo leer origin/main'

# --- Firma -------------------------------------------------------------------
type=$(git cat-file -t "$ref" 2>/dev/null) || fail "el tag $tag no existe en este repositorio"
[ "$type" = tag ] || fail "$tag no está firmado: es un tag ligero"
# La firma cubre el nombre que lleva dentro el tag, no el de la referencia: sin
# esto, un tag firmado antiguo se podría volver a publicar con otro nombre.
name=$(git cat-file tag "$ref" | sed -n '1,/^$/s/^tag //p')
[ "$name" = "$tag" ] || fail "el tag firmado se llama «$name», no «$tag»"

tmp=$(mktemp -d)
trap 'rm -rf -- "${tmp:?}"' EXIT
git show "$main:.github/trusted-signers.asc" >"$tmp/keys.asc" 2>/dev/null ||
  fail 'falta .github/trusted-signers.asc en origin/main'
export GNUPGHOME="$tmp/gnupg"
mkdir -m 700 "$GNUPGHOME"
gpg --batch --quiet --import "$tmp/keys.asc" || fail 'no se pudo leer .github/trusted-signers.asc'
# El llavero sólo tiene las claves de confianza, así que no hace falta que gpg les
# asigne además un nivel. Sólo se acepta PGP: con «false» como programa, una firma
# SSH o X.509 falla sea cual sea la configuración local.
git -c gpg.program=gpg -c gpg.openpgp.program=gpg -c gpg.minTrustLevel=undefined \
  -c gpg.ssh.program=false -c gpg.x509.program=false verify-tag --raw "$ref" 2>"$tmp/status" || {
  cat "$tmp/status" >&2
  fail "$tag no está firmado por una clave de .github/trusted-signers.asc de origin/main"
}
signer=$(awk '$1 == "[GNUPG:]" && $2 == "VALIDSIG" { print $NF }' "$tmp/status")
[ -n "$signer" ] || fail "gpg no confirma la firma de $tag"

# --- Origen, versión y notas ---------------------------------------------------
commit=$(git rev-parse "$ref^{commit}")
git merge-base --is-ancestor "$commit" "$main" || fail "$tag apunta a $commit, que no está en main"

found=$(git show "$commit:package.json" | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).version')
[ "$found" = "$version" ] || fail "package.json dice $found y el tag $tag pide $version"

notes=$(git show "$commit:CHANGELOG.md" 2>/dev/null | awk -v heading="## [$version]" '
  index($0, heading) == 1 { inside = 1; next }
  /^## / || /^\[[^]]+\]: / { inside = 0 }
  inside { print }') || fail "no se pudo leer CHANGELOG.md en $tag"
[ -n "${notes//[[:space:]]/}" ] || fail "CHANGELOG.md no tiene notas para la versión $version"
[ -z "$notes_file" ] || printf '%s\n' "$notes" >"$notes_file"

echo "ok - $tag ($commit) está en main, firmado por $signer, con versión y notas de $version"
