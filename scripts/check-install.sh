#!/bin/sh
# Installs a GitMamoru DEB in clean containers of the supported systems,
# starts it on a virtual display, takes a screenshot and removes it again
# (Phase 9: Linux Mint, Ubuntu, Debian). Needs Docker.
#
# Usage: scripts/check-install.sh path/to/GitMamoru_x.y.z_amd64.deb [image...]
# Screenshots are written next to the package as install-<system>.png.
set -e
DEB=$(readlink -f "$1"); shift
[ -f "$DEB" ] || { echo "usage: $0 package.deb [image...]" >&2; exit 2; }
IMAGES=${*:-"ubuntu:22.04 ubuntu:24.04 debian:12 linuxmintd/mint21.3-amd64 linuxmintd/mint22.1-amd64"}
DIR=$(dirname "$DEB")
WORK=$(mktemp -d)
cp "$DEB" "$WORK/"
cat > "$WORK/inside.sh" <<'INSIDE'
#!/bin/sh
set -e
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq >/dev/null
apt-get install -y -qq ./*.deb xvfb x11-apps dbus-x11 >/tmp/apt.log 2>&1 || { tail -20 /tmp/apt.log; exit 1; }
. /etc/os-release
echo "system: $PRETTY_NAME; $(git --version); package $(dpkg-query -W -f='${Version}' git-mamoru)"
test -f /usr/share/applications/GitMamoru.desktop || { echo "no desktop entry"; exit 1; }
useradd -m tester
su tester -c 'cd ~ && (Xvfb :5 -screen 0 1400x900x24 >/dev/null 2>&1 &) && sleep 1 \
  && (DISPLAY=:5 dbus-launch gitmamoru > /tmp/run.log 2>&1 &) && sleep 12 \
  && DISPLAY=:5 xwd -root -silent > /tmp/shot.xwd && pgrep -x gitmamoru >/dev/null'
cp /tmp/shot.xwd "/w/$SHOT.xwd"
if grep -q "panicked" /tmp/run.log; then grep "panicked" /tmp/run.log; exit 1; fi
pkill gitmamoru || true
apt-get remove -y -qq git-mamoru >/dev/null 2>&1
test ! -e /usr/bin/gitmamoru
echo "installed, ran 12 s, removed: ok"
INSIDE
status=0
for image in $IMAGES; do
  shot=install-$(echo "$image" | tr '/:.' '---')
  echo "=== $image"
  if docker run --rm -e SHOT="$shot" -v "$WORK:/w" -w /w "$image" sh ./inside.sh > "$WORK/log" 2>&1; then
    grep -v "^Unable to find image" "$WORK/log"
    command -v ffmpeg >/dev/null && ffmpeg -loglevel error -y -f xwd_pipe -i "$WORK/$shot.xwd" "$DIR/$shot.png" || true
  else
    tail -20 "$WORK/log"
    echo "FAILED on $image"
    status=1
  fi
done
rm -rf "$WORK"
exit $status
