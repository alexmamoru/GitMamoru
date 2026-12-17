#!/bin/bash
# Starts the application bundle on a Mac with a made-up repository and takes
# screenshots, for a look at it without a Mac at hand (Phase 10). Used by
# .github/workflows/macos.yml: scripts/macos-screenshots.sh <app> <folder>
set -eu
app=$1 out=$2
mkdir -p "$out"
data="$HOME/Library/Application Support/io.github.alexmamoru.GitMamoru"
repo="$HOME/demo/website"

start() {
  open "$app"
  for _ in $(seq 30); do pgrep -x gitmamoru >/dev/null && break; sleep 1; done
  sleep "${1:-8}"
}
stop() { pkill -x gitmamoru || true; sleep 2; }
shot() { screencapture -x "$out/$1.png"; }
setting() { sqlite3 "$data/gitmamoru.db" "insert or replace into settings values('$1','$2')"; }

rm -rf "$repo"; mkdir -p "$repo/src"; cd "$repo"
git init -q -b main
for i in 1 2 3 4 5 6; do
  printf 'export const step%s = %s;\n' "$i" "$i" >> src/steps.ts
  git add .; git commit -qm "Add step $i"
done
git checkout -qb feature/search HEAD~3
echo 'export const find = (text: string) => text;' > src/find.ts
git add .; git commit -qm "Search in the list"
git checkout -q main; git merge -q --no-ff -m "Merge branch 'feature/search'" feature/search
git tag v1.0.0
printf 'export const step7 = 7;\n// changed\n' >> src/steps.ts
echo 'notes' > notes.md

start 10
shot first-start
stop
ls -la "$data"
sqlite3 "$data/gitmamoru.db" "
  insert into repositories(id, path, added_at) values (1, '$repo', 0);
  insert into profile_repositories values (1, 1, 0, null, strftime('%s','now'));
  insert into profile_tabs values (1, 0, 1, 1);"
start
shot repository-dark
stop
setting theme '"light"'
setting language '"ru"'
start
shot repository-light-ru
# Keys through System Events, which the hosted Macs allow.
press() { osascript -e "tell application \"System Events\" to $1" || echo "no key access"; sleep 2; }
osascript -e 'tell application "GitMamoru" to activate' || true
press 'keystroke "," using command down'
shot settings
press 'key code 53'
press 'keystroke "p" using command down'
shot palette
press 'key code 53'
# The changed file in the panel on the right, then what it shows is searched.
press 'click at {754, 240}'
shot diff
press 'keystroke "f" using command down'
press 'keystroke "step7"'
shot diff-search
press 'key code 53'
press 'key code 53'
press 'keystroke "h" using {command down, shift down}'
shot repositories
# Back to the repository's tab.
press 'keystroke tab using control down'
press 'keystroke "`" using control down'
sleep 2
press 'keystroke "echo $PATH; locale; git --version"'
press 'key code 36'
shot terminal
osascript -e 'tell application "System Events" to tell process "gitmamoru" to get name of every menu bar item of menu bar 1' || true
osascript -e 'tell application "System Events" to tell process "gitmamoru" to click menu bar item 2 of menu bar 1' || true
sleep 1
shot menu
stop
