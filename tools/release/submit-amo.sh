#!/usr/bin/env bash
# Submits to addons.mozilla.org (AMO) the ZIPs that the CI already built, without rebuilding them.
# release.yml uses it. An -rc.N tag is not published: it only uploads the Firefox ZIP so that
# AMO validates it, without creating any version. It does not send the metadata or the source ZIP.
# The AMO API keys are read from the environment: FIREFOX_JWT_ISSUER and FIREFOX_JWT_SECRET.
# Usage: tools/release/submit-amo.sh vX.Y.Z[-rc.N] <folder with the ZIPs>
set -euo pipefail

fail() {
  echo "ERROR: $*" >&2
  exit 1
}

[ $# -eq 2 ] || fail "missing arguments. Usage: $0 vX.Y.Z[-rc.N] <folder with the ZIPs>"
tag=$1
folder=$2

number='(0|[1-9][0-9]*)'
[[ $tag =~ ^v$number\.$number\.$number(-rc\.[1-9][0-9]*)?$ ]] ||
  fail "\"$tag\" does not have the form vX.Y.Z or vX.Y.Z-rc.N"
version=${tag#v}
version=${version%%-*}

base=$folder/quiztractor-$version
for zip in "$base-firefox.zip" "$base-sources.zip"; do
  [ -f "$zip" ] || fail "$zip is missing"
done
for name in FIREFOX_JWT_ISSUER FIREFOX_JWT_SECRET; do
  [ -n "${!name:-}" ] || fail "the variable $name, with the AMO API key, is missing"
done

# AMO does not copy the reviewer notes from one version to the next: they go in each submission.
# Only "version": anything outside that key changes the listing.
# Each Spanish locale goes separately: AMO shows the English text to readers whose locale is missing.
tmp=$(mktemp -d)
trap 'rm -rf -- "${tmp:?}"' EXIT
jq -n --rawfile approval "$(dirname "$0")/../../store/amo-reviewer-notes.txt" \
  --arg url "https://github.com/airvzxf/quiztractor/releases/tag/$tag" '
  { version: {
      approval_notes: $approval,
      release_notes: (
        { "en-US": "Release notes: \($url)" } +
        (["es-ES", "es-MX", "es-AR", "es-CL"] | map({ (.): "Notas de la versión (en inglés): \($url)" }) | add)) } }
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
  echo "ok - version $version was submitted to AMO and is waiting for review"
  exit
fi

# With this option wxt submit exits with 0 even if the validation has errors: only one
# line of its output says so.
"${submit[@]}" --firefox-skip-submit-review | tee "$tmp/output.txt"
grep -qF 'Validation results: 0 errors,' "$tmp/output.txt" ||
  fail "the output does not say \"Validation results: 0 errors,\": AMO found errors in the ZIP or wxt submit changed its text"
echo "ok - $tag is a rehearsal: AMO accepted the keys and validated the ZIP; no version was created"
