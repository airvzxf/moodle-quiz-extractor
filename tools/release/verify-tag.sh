#!/usr/bin/env bash
# Checks a version tag before publishing it: signature, origin, version and
# notes. release.yml uses it, and it works the same locally, before pushing the tag.
# The trusted keys are read from origin/main and not from the tag: this way, a key
# removed in main stops being valid for the old commits too.
# It does not touch ~/.gnupg or the git configuration.
# Usage: tools/release/verify-tag.sh vX.Y.Z[-rc.N] [file to write the notes to]
set -euo pipefail

fail() {
  echo "ERROR: $*" >&2
  exit 1
}

[ $# -ge 1 ] || fail "missing tag. Usage: $0 vX.Y.Z[-rc.N] [file for the notes]"
tag=$1
notes_file=${2:-}
ref="refs/tags/$tag"
main=refs/remotes/origin/main

number='(0|[1-9][0-9]*)'
[[ $tag =~ ^v$number\.$number\.$number(-rc\.[1-9][0-9]*)?$ ]] ||
  fail "\"$tag\" does not have the form vX.Y.Z or vX.Y.Z-rc.N"
# An -rc.N rehearses the same version: same package.json and same notes.
version=${tag#v}
version=${version%%-*}

git fetch --quiet --no-tags origin "+refs/heads/main:$main" || fail 'could not read origin/main'

# --- Signature ---------------------------------------------------------------
type=$(git cat-file -t "$ref" 2>/dev/null) || fail "the tag $tag does not exist in this repository"
[ "$type" = tag ] || fail "$tag is not signed: it is a lightweight tag"
# The signature covers the name written inside the tag, not the name of the ref:
# without this, an old signed tag could be published again under another name.
name=$(git cat-file tag "$ref" | sed -n '1,/^$/s/^tag //p')
[ "$name" = "$tag" ] || fail "the signed tag is named \"$name\", not \"$tag\""

tmp=$(mktemp -d)
trap 'rm -rf -- "${tmp:?}"' EXIT
git show "$main:.github/trusted-signers.asc" >"$tmp/keys.asc" 2>/dev/null ||
  fail '.github/trusted-signers.asc is missing in origin/main'
export GNUPGHOME="$tmp/gnupg"
mkdir -m 700 "$GNUPGHOME"
gpg --batch --quiet --import "$tmp/keys.asc" || fail 'could not read .github/trusted-signers.asc'
# The keyring only has the trusted keys, so gpg does not need to give them a trust
# level too. Only PGP is accepted: with "false" as the program, an SSH or X.509
# signature fails whatever the local configuration is.
git -c gpg.program=gpg -c gpg.openpgp.program=gpg -c gpg.minTrustLevel=undefined \
  -c gpg.ssh.program=false -c gpg.x509.program=false verify-tag --raw "$ref" 2>"$tmp/status" || {
  cat "$tmp/status" >&2
  fail "$tag is not signed by a key of .github/trusted-signers.asc in origin/main"
}
signer=$(awk '$1 == "[GNUPG:]" && $2 == "VALIDSIG" { print $NF }' "$tmp/status")
[ -n "$signer" ] || fail "gpg does not confirm the signature of $tag"

# --- Origin, version and notes -------------------------------------------------
commit=$(git rev-parse "$ref^{commit}")
git merge-base --is-ancestor "$commit" "$main" || fail "$tag points to $commit, which is not in main"

found=$(git show "$commit:package.json" | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).version')
[ "$found" = "$version" ] || fail "package.json says $found and the tag $tag asks for $version"

notes=$(git show "$commit:CHANGELOG.md" 2>/dev/null | awk -v heading="## [$version]" '
  index($0, heading) == 1 { inside = 1; next }
  /^## / || /^\[[^]]+\]: / { inside = 0 }
  inside { print }') || fail "could not read CHANGELOG.md in $tag"
[ -n "${notes//[[:space:]]/}" ] || fail "CHANGELOG.md has no notes for version $version"
[ -z "$notes_file" ] || printf '%s\n' "$notes" >"$notes_file"

echo "ok - $tag ($commit) is in main, signed by $signer, with version and notes of $version"
