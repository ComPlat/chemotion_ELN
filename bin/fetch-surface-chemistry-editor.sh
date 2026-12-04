#!/usr/bin/env bash
# Download the prebuilt Surface Chemistry editor (a GitHub release asset) and install it where
# Chemotion serves it: public/editors/surfaceChemistry/standalone/
#
# Needed because public/editors/* is gitignored, so a fresh docker build has no editor.
#
# Usage:
#   SSC_EDITOR_URL=https://github.com/<owner>/surface-chemistry-editor/releases/download/<tag>/standalone.zip \
#     bin/fetch-surface-chemistry-editor.sh
#
# Environment:
#   SSC_EDITOR_URL      (required) public link to the standalone zip
#   SSC_EDITOR_SHA256   (optional) expected sha256 of the zip; fails on mismatch
#   SSC_EDITOR_DEST     (optional) install dir, default <repo>/public/editors/surfaceChemistry/standalone
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEST="${SSC_EDITOR_DEST:-${REPO_ROOT}/public/editors/surfaceChemistry/standalone}"
URL="${SSC_EDITOR_URL:-}"

fail() { echo "fetch-surface-chemistry-editor: $*" >&2; exit 1; }

[ -n "$URL" ] || fail "SSC_EDITOR_URL is not set (public link to the editor's standalone zip)."
command -v curl >/dev/null 2>&1 || fail "'curl' is required but not installed."
if ! command -v unzip >/dev/null 2>&1 && ! command -v python3 >/dev/null 2>&1; then
  fail "'unzip' (or python3) is required but not installed."
fi

extract_zip() { # <zip> <dir>
  if command -v unzip >/dev/null 2>&1; then unzip -q "$1" -d "$2"; else python3 -m zipfile -e "$1" "$2"; fi
}

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "Fetching Surface Chemistry editor from: $URL"
curl -fsSL --retry 3 --retry-delay 2 -o "$TMP/editor.zip" "$URL" \
  || fail "download failed: $URL"

if [ -n "${SSC_EDITOR_SHA256:-}" ]; then
  ACTUAL="$(sha256sum "$TMP/editor.zip" | cut -d' ' -f1)"
  [ "$ACTUAL" = "$SSC_EDITOR_SHA256" ] \
    || fail "sha256 mismatch (expected $SSC_EDITOR_SHA256, got $ACTUAL)"
fi

mkdir "$TMP/unpacked"
extract_zip "$TMP/editor.zip" "$TMP/unpacked" || fail "not a valid zip: $URL"

# If the zip wraps everything in a single top-level folder, use that folder as the root.
SRC="$TMP/unpacked"
if [ ! -f "$SRC/index.html" ]; then
  entries=("$SRC"/*)
  if [ "${#entries[@]}" -eq 1 ] && [ -d "${entries[0]}" ]; then
    SRC="${entries[0]}"
  fi
fi
[ -f "$SRC/index.html" ] || fail "index.html not found in the zip; refusing to install a broken editor."

# Replace any previous install so reruns are idempotent.
rm -rf "$DEST"
mkdir -p "$(dirname "$DEST")"
mv "$SRC" "$DEST"

echo "Surface Chemistry editor installed at: $DEST"
