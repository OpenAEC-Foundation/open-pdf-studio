#!/usr/bin/env bash
# Flatpak checks for CI (.github/workflows/ci.yml and release.yml).
#
#   bash flatpak/ci-check.sh lint    validate the desktop file and metainfo,
#                                    run flatpak-builder-lint on the manifest
#                                    as it would be submitted to Flathub
#   bash flatpak/ci-check.sh build   build the Flatpak offline from the
#                                    declared sources, lint the build
#                                    directory and the repo, export
#                                    ./org.openaec.OpenPdfStudio.flatpak
#
# Needs: node, appstreamcli, desktop-file-validate, flatpak with the flathub
# remote and org.flatpak.Builder installed (see the workflows).
set -euo pipefail

cd "$(dirname "$0")/.."
app_id=org.openaec.OpenPdfStudio
mode=${1:-lint}
# flatpak/lint-exceptions.json: appid-url-not-reachable. The lint fetches
# https://<reversed app-id domain> (openaec.org) and that host does not answer
# with a valid TLS certificate. Flathub verifies the domain at submission, so
# this exception only keeps CI meaningful until the domain (or the app id) is
# settled; it is not a waiver for the submission itself.
lint=(flatpak run --command=flatpak-builder-lint org.flatpak.Builder --exceptions --user-exceptions flatpak/lint-exceptions.json)

# The metainfo checks fetch every screenshot. Try again when the server gave a
# passing error (5xx); any other finding fails at once.
with_screenshots() {
  local attempt out status
  for attempt in 1 2 3 4; do
    status=0
    out=$("$@" 2>&1) || status=$?
    printf '%s\n' "$out"
    if [ "$status" -eq 0 ]; then return 0; fi
    if [ "$attempt" -eq 4 ] || ! grep -qE 'status code: 5[0-9][0-9]' <<<"$out"; then return "$status"; fi
    echo "Screenshot server error, attempt $attempt; trying again in $((attempt * ${RETRY_SECONDS:-20})) s"
    sleep $((attempt * ${RETRY_SECONDS:-20}))
  done
}

node flatpak/generate-sources.mjs

case "$mode" in
  lint)
    desktop-file-validate "flatpak/$app_id.desktop"
    with_screenshots appstreamcli validate --pedantic --explain "flatpak/$app_id.metainfo.xml"

    version=$(node -p "require('./open-pdf-studio/package.json').version")
    commit=$(git rev-parse HEAD)
    rm -rf flathub-out
    node flatpak/flathub-manifest.mjs --tag "v$version" --commit "$commit" --out flathub-out
    with_screenshots "${lint[@]}" appstream "flatpak/$app_id.metainfo.xml"
    "${lint[@]}" manifest "flathub-out/$app_id.yml"
    ;;
  build)
    # flathub-build builds the way the Flathub builders do (sandboxed, sources
    # downloaded first, no network during the build, screenshots mirrored)
    # into ./builddir and ./repo, and installs the result.
    # The checkout must be inside the manifest directory in a sandboxed build.
    # Rebase the local source and dependency includes into a root manifest.
    node flatpak/local-manifest.mjs
    flatpak run --command=flathub-build org.flatpak.Builder --install "$app_id.yml"
    "${lint[@]}" builddir builddir
    "${lint[@]}" repo repo
    flatpak build-bundle repo "$app_id.flatpak" "$app_id"
    ;;
  *)
    echo "usage: $0 lint|build" >&2
    exit 2
    ;;
esac
