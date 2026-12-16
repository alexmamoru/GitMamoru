#!/usr/bin/env node
// Keeps the application version in one place for every file that needs it.
//
//   node scripts/version.mjs            prints the current version
//   node scripts/version.mjs set 0.5.0  sets a version
//   node scripts/version.mjs bump       next build of the current phase: 0.5.3 -> 0.5.4
//   node scripts/version.mjs phase 6    first build of a phase: -> 0.6.0
//   node scripts/version.mjs minor      first build of the next minor: 1.0.4 -> 1.1.0
//
// Scheme (DEVELOPMENT.md, "Versioning"): 0.<phase>.<build> until the 1.0.0
// release, then <major>.<minor>.<build>. The build number only grows, so
// Debian sees every new package as an upgrade; a pre-release suffix such as
// -dev would sort above the release.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const file = (path) => join(root, path);
const SEMVER = /^\d+\.\d+\.\d+$/;

function current() {
  return JSON.parse(readFileSync(file("package.json"), "utf8")).version;
}

function replaceIn(path, pattern, replacement) {
  const text = readFileSync(file(path), "utf8");
  if (!pattern.test(text)) throw new Error(`no version found in ${path}`);
  writeFileSync(file(path), text.replace(pattern, replacement));
}

function write(version) {
  if (!SEMVER.test(version)) throw new Error(`not a version: ${version}`);
  replaceIn("package.json", /("version":\s*")[^"]+(")/, `$1${version}$2`);
  replaceIn("src-tauri/tauri.conf.json", /("version":\s*")[^"]+(")/, `$1${version}$2`);
  replaceIn("Cargo.toml", /(\[workspace\.package\][^[]*?\nversion = ")[^"]+(")/, `$1${version}$2`);
  // Refresh the workspace members in Cargo.lock without touching dependencies.
  execFileSync("cargo", ["update", "--workspace", "--offline", "--quiet"], { cwd: root, stdio: "inherit" });
  console.log(version);
}

const [command, argument] = process.argv.slice(2);
const [major, minor, patch] = current().split(".").map(Number);
switch (command) {
  case undefined:
    console.log(current());
    break;
  case "set":
    write(argument ?? "");
    break;
  case "bump":
    write(`${major}.${minor}.${patch + 1}`);
    break;
  case "minor":
    write(`${major}.${minor + 1}.0`);
    break;
  case "phase": {
    const phase = Number(argument);
    if (!Number.isInteger(phase) || phase < 0) throw new Error("usage: version.mjs phase <number>");
    write(`0.${phase}.0`);
    break;
  }
  default:
    throw new Error(`unknown command: ${command}`);
}
