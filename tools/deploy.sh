#!/bin/sh
set -e
cd "$(dirname "$0")/.."
[ -z "$(git status --porcelain site)" ] || { echo "Commit your changes to site/ first."; exit 1; }
parent=$(git ls-remote origin refs/heads/gh-pages | cut -f1)
[ -z "$parent" ] || git fetch -q origin gh-pages
commit=$(git commit-tree HEAD:site ${parent:+-p "$parent"} -m "Publish $(git rev-parse --short HEAD)")
git push origin "$commit:refs/heads/gh-pages"
