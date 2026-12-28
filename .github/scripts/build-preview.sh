#!/usr/bin/env bash
# Copies the site into the folder given as $1, ready to serve as a preview.
set -euo pipefail
out="$1"
mkdir -p "$out"
cp -R ./*.html assets card questionnaire quote questionaire ./*.pdf "$out/"
# CNAME is left out on purpose: it would claim quinnofevents.com, which belongs to the live site.
touch "$out/.nojekyll"
# Keep the preview out of search results
sed -i 's#<head>#<head>\n  <meta name="robots" content="noindex">#' "$out"/*.html "$out"/card/index.html "$out"/questionnaire/index.html
for page in "$out"/*.html "$out"/card/index.html "$out"/questionnaire/index.html; do grep -q 'content="noindex"' "$page"; done
# Make sure browsers fetch the matching CSS and JS
"$(dirname "$0")/stamp-assets.sh" "$out"
