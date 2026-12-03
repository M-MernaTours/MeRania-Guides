#!/usr/bin/env bash
# Builds the GitHub Pages deployment artifact (_site/) from tracked repository files.
#
# Only explicitly approved public website file types are copied, byte-for-byte, keeping
# their paths. Internal development files are excluded but stay in the repository.
# The build fails if a tracked file is neither approved nor explicitly excluded, so any
# new kind of file must be reviewed before it can be published.
#
# Usage: .github/scripts/build-pages-artifact.sh [output-dir]   (default: _site)
set -euo pipefail

OUT="${1:-_site}"
cd "$(git rev-parse --show-toplevel)"

# Internal / unnecessary files: never published (kept in the repository).
#   *.md                 internal documentation (CLAUDE.md, AI_HANDOFF.md, ...)
#   _redirects           Cloudflare Pages format; ignored by GitHub Pages (the same
#                        redirect is served by the HTML stubs for /memphis-saqqara-nmec)
#   .nojekyll, .github/  repository / CI configuration
is_excluded() {
  case "$1" in
    *.md|_redirects|.nojekyll|.github/*|.*) return 0 ;;
    */.*) return 0 ;;
  esac
  return 1
}

# Approved public website files.
is_public() {
  case "$1" in
    CNAME) return 0 ;;
  esac
  case "${1,,}" in
    *.html|*.css|*.js|*.webp|*.jpg|*.jpeg|*.png|*.gif|*.svg|*.ico|*.woff2|*.xml|*.txt) return 0 ;;
  esac
  return 1
}

if [ -e "$OUT" ]; then
  echo "Output directory '$OUT' already exists; choose a new path." >&2
  exit 1
fi
mkdir -p "$OUT"

copied=0; excluded=0; unknown=()
while IFS= read -r -d '' f; do
  if is_excluded "$f"; then
    excluded=$((excluded + 1))
  elif is_public "$f"; then
    mkdir -p "$OUT/$(dirname "$f")"
    cp -p -- "$f" "$OUT/$f"
    copied=$((copied + 1))
  else
    unknown+=("$f")
  fi
done < <(git ls-files -z)

if [ "${#unknown[@]}" -gt 0 ]; then
  printf 'Unreviewed tracked file (add it to the approved or excluded list): %s\n' "${unknown[@]}" >&2
  exit 1
fi

echo "Artifact '$OUT': $copied public files copied, $excluded internal files excluded."
