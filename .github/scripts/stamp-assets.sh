#!/usr/bin/env bash
# Adds a fingerprint of each file's contents to the CSS and JS links in the pages in folder $1,
# e.g. style.css?v=1a2b3c4d. When a file changes, so does its link, so browsers can't
# show a new page with an old saved stylesheet.
set -euo pipefail
cd "$1"
stamp() { # stamp <file on disk> <link as written in the page> <pages...>
  local hash; hash=$(sha256sum "$1" | cut -c1-8); local link="$2"; shift 2
  sed -i -E "s#\"${link//./\\.}(\?v=[0-9a-f]+)?\"#\"${link}?v=${hash}\"#g" "$@"
  for page in "$@"; do grep -qF "\"${link}?v=${hash}\"" "$page"; done
}
for file in assets/css/style.css assets/js/site.js; do
  stamp "$file" "$file" ./*.html
  stamp "$file" "../$file" card/index.html questionnaire/index.html
done
stamp card/card.css card.css card/index.html
stamp card/card.js card.js card/index.html
stamp questionnaire/questionnaire.css questionnaire.css questionnaire/index.html
stamp questionnaire/questionnaire.js questionnaire.js questionnaire/index.html
