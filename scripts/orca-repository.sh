#!/usr/bin/env bash
# Puts the built Orca plugin and its sources into a clone of the repository
# Orca's catalog reads: scripts/orca-repository.sh <folder>. Everything there
# except .git is replaced; committing, tagging and pushing stay with the user.
set -euo pipefail
target=$(realpath -e "${1:?usage: scripts/orca-repository.sh <folder>}")
cd "$(dirname "$0")/.."
[ -d "$target/.git" ] || { echo "not a Git repository: $target" >&2; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "commit the changes here first" >&2; exit 1; }

url=$(node -p 'JSON.parse(fs.readFileSync("orca-plugin/program.json"))["linux-x64"].url')
sum=$(node -p 'JSON.parse(fs.readFileSync("orca-plugin/program.json"))["linux-x64"].sha256')
curl -fsSL "$url" | sha256sum | grep -q "^$sum " || { echo "the published program is another one: $url" >&2; exit 1; }

build=$(mktemp -d)
trap 'rm -rf "$build"' EXIT
npx vite build -c vite.orca.config.mjs --outDir "$build" --emptyOutDir --logLevel error
mkdir "$build/source"
# What the files of the plugin are built from. The catalog holds large versions
# back for a review by hand, so the program's sources stay in the main repository.
git archive HEAD index.html LICENSE README.md package.json pnpm-lock.yaml tsconfig.json vite.orca.config.mjs \
  orca-plugin src src-tauri/icons/256x256.png |
  tar x -C "$build/source" --exclude='*.test.ts' --exclude='*.test.tsx' --exclude='*.test.mjs'
# The catalog refuses a version with any other binary file.
binary=$(find "$build" -type f -size +0 ! -name '*.png' ! -name '*.woff2' -exec grep -LI '' {} +) || true
[ -z "$binary" ] || { echo "binary files: $binary" >&2; exit 1; }
rsync -a --delete --exclude=.git "$build/" "$target/"
echo "$(find "$target" -path "$target/.git" -prune -o -type f -print | wc -l) files, $(du -sh --exclude=.git "$target" | cut -f1)"
