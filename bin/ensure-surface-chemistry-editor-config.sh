#!/usr/bin/env bash
# Make sure config/structure_editors.yml lists the Surface Chemistry editor, so it shows up in the
# structure-editor dropdown. Idempotent: existing entries are kept, nothing is added twice.
#
# Usage: bin/ensure-surface-chemistry-editor-config.sh [path/to/structure_editors.yml]
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FILE="${1:-${REPO_ROOT}/config/structure_editors.yml}"

ENTRY='    :surfaceChemistry:
      :label: '"'Surface Chemistry'"'
      :extSrc: '"'/editors/surfaceChemistry/standalone/index.html'"

mkdir -p "$(dirname "$FILE")"

if [ ! -s "$FILE" ]; then
  # No config yet: create one with Ketcher + Surface Chemistry.
  cat > "$FILE" <<EOF
shared:
  :editors:
    :ketcher:
      :label: 'Ketcher'
      :extSrc: '/editors/ketcher/standalone/index.html'
${ENTRY}
EOF
  echo "Created $FILE with Ketcher and Surface Chemistry."
elif grep -q ':surfaceChemistry:' "$FILE"; then
  echo "$FILE already lists Surface Chemistry."
elif grep -q '^  :editors:' "$FILE"; then
  # Append the entry at the END of the `:editors:` block (after Ketcher etc., so the existing
  # default editor stays first), keeping every other entry and key.
  TMP="$(mktemp)"
  awk -v entry="$ENTRY" '
    function flush() { if (inblock && !done) { print entry; done=1 } inblock=0 }
    /^  :editors:/ { inblock=1; print; next }
    inblock && /^[^ ]/ { flush() }          # next top-level key
    inblock && /^  [^ ]/ { flush() }        # next sibling of :editors:
    { print }
    END { flush() }
  ' "$FILE" > "$TMP"
  cat "$TMP" > "$FILE"
  rm -f "$TMP"
  echo "Added Surface Chemistry to $FILE."
else
  echo "ensure-surface-chemistry-editor-config: '$FILE' has no '  :editors:' section; add the entry by hand." >&2
  exit 1
fi
