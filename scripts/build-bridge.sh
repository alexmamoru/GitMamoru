#!/usr/bin/env bash
# Builds the program the Orca plugin downloads (crates/bridge) on the oldest
# supported system, so it runs on newer ones too, and describes it in
# orca-plugin/program.json. Needs Docker; the result is in target/bridge.
set -euo pipefail
cd "$(dirname "$0")/.."

version=$(node scripts/version.mjs)
name="gitmamoru-bridge_${version}_linux-x64"
out=target/bridge
mkdir -p "$out/cargo" "$out/gen" src-tauri/gen

# WebKit is asked for by the build of Tauri only: the linker leaves it out.
docker build -q -t gitmamoru-bridge-build - <<'DOCKERFILE'
FROM ubuntu:22.04
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential ca-certificates curl git libwebkit2gtk-4.1-dev perl pkg-config
ENV RUSTUP_HOME=/opt/rustup CARGO_HOME=/opt/cargo PATH=/opt/cargo/bin:$PATH
RUN curl -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal --no-modify-path
DOCKERFILE

# The sources are read-only there, but for the schemas Tauri generates; what
# it builds belongs to the user.
docker run --rm --user "$(id -u):$(id -g)" \
  -v "$PWD:/src:ro" -v "$PWD/$out/gen:/src/src-tauri/gen" -v "$PWD/$out:/out" -w /src \
  -e HOME=/tmp -e CARGO_HOME=/out/cargo -e CARGO_TARGET_DIR=/out/target \
  -e GITMAMORU_COMMIT="$(git rev-parse --short=7 HEAD)" \
  gitmamoru-bridge-build \
  cargo build --release --locked -p gitmamoru-bridge

gzip -9nc "$out/target/release/gitmamoru-bridge" > "$out/$name.gz"
node - "$out/$name.gz" "$version" > orca-plugin/program.json <<'NODE'
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { basename } = require("node:path");
const [file, version] = process.argv.slice(2);
const data = readFileSync(file);
const program = {
  version,
  "linux-x64": {
    url: `https://github.com/alexmamoru/GitMamoru/releases/download/v${version}/${basename(file)}`,
    bytes: data.length,
    sha256: createHash("sha256").update(data).digest("hex"),
  },
};
console.log(JSON.stringify(program, null, 2));
NODE
ls -l "$out/$name.gz"
cat orca-plugin/program.json
