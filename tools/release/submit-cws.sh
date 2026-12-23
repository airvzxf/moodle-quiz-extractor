#!/usr/bin/env bash
# Submits to the Chrome Web Store the ZIP that the CI already built, without rebuilding it.
# release.yml uses it. An -rc.N tag uploads nothing: it only asks the API for the status of the
# item, which proves that the token, the publisher id and the extension id work.
# wxt submit reads these two from the environment: CHROME_PUBLISHER_ID and
# CHROME_SERVICE_ACCOUNT_ACCESS_TOKEN (a short-lived token). Never pass them as arguments.
# Usage: tools/release/submit-cws.sh vX.Y.Z[-rc.N] <folder with the ZIPs>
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

zip=$folder/quiztractor-$version-chrome.zip
[ -f "$zip" ] || fail "$zip is missing"
for name in CHROME_PUBLISHER_ID CHROME_SERVICE_ACCOUNT_ACCESS_TOKEN; do
  [ -n "${!name:-}" ] || fail "the variable $name is missing or empty"
done

# DEFAULT_PUBLISH: the version goes public as soon as Google approves it.
# Without --chrome-cancel-pending, which would take the previous version out of the review queue.
submit=(
  pnpm exec wxt submit
  --chrome-api-version v2
  --chrome-zip "$zip"
  --chrome-extension-id fjommcoibagimcmfnbbjloibfabcbhpc
  --chrome-publish-type DEFAULT_PUBLISH
)
if [ "$tag" = "v$version" ]; then
  "${submit[@]}"
  echo "ok - version $version was submitted to the Chrome Web Store and is waiting for review"
  exit
fi

"${submit[@]}" --dry-run
echo "ok - $tag is a rehearsal: the Chrome Web Store accepted the login and found the item; nothing was uploaded"
