#!/bin/sh
# Builds the AppImage in an Ubuntu 22.04 container (see scripts/appimage/Dockerfile),
# from a clean copy of the committed sources. Needs Docker.
#
# Usage: scripts/build-appimage.sh
# Output: target/release/bundle/appimage/GitMamoru_<version>_amd64.AppImage
set -e
ROOT=$(cd "$(dirname "$0")/.." && pwd)
IMAGE=gitmamoru-appimage-build
docker build -q -t "$IMAGE" "$ROOT/scripts/appimage" >/dev/null
# Caches between runs: Cargo downloads, the pnpm store and the Rust build.
CACHE="$ROOT/target/appimage-build"
mkdir -p "$CACHE/cargo" "$CACHE/pnpm" "$CACHE/target" "$ROOT/target/release/bundle/appimage"
SRC=$(mktemp -d)
git -C "$ROOT" archive HEAD | tar -x -C "$SRC"
status=0
docker run --rm \
  -v "$SRC:/src" \
  -v "$CACHE/cargo:/root/.cargo/registry" \
  -v "$CACHE/pnpm:/root/.local/share/pnpm" \
  -v "$CACHE/target:/src/target" \
  -e CARGO_TARGET_DIR=/src/target \
  -e APPIMAGE_EXTRACT_AND_RUN=1 \
  -e GITMAMORU_COMMIT="$(git -C "$ROOT" rev-parse --short=7 HEAD)" \
  "$IMAGE" sh -c 'pnpm install --frozen-lockfile --silent && pnpm tauri build --bundles appimage' || status=$?
# The container ran as root: give the copy and the caches back to the user.
docker run --rm -v "$SRC:/src" -v "$CACHE:/cache" "$IMAGE" \
  chown -R "$(id -u):$(id -g)" /src /cache
[ "$status" -eq 0 ] || exit "$status"
cp "$CACHE"/target/release/bundle/appimage/*.AppImage "$ROOT/target/release/bundle/appimage/"
rm -rf "$SRC"
ls -1 "$ROOT"/target/release/bundle/appimage/*.AppImage
