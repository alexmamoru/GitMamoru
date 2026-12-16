#!/bin/sh
# Starts a GitMamoru AppImage in clean containers of the oldest supported
# systems, with what every desktop has (GTK, Mesa, git) but no WebKit, on a
# virtual display; takes a screenshot (Phase 9). Needs Docker.
#
# Usage: scripts/check-appimage.sh path/to/GitMamoru_x.y.z_amd64.AppImage [image...]
# Screenshots are written next to the AppImage as appimage-<system>.png.
set -e
APP=$(readlink -f "$1"); shift
[ -f "$APP" ] || { echo "usage: $0 file.AppImage [image...]" >&2; exit 2; }
IMAGES=${*:-"ubuntu:22.04 debian:12 linuxmintd/mint21.3-amd64"}
DIR=$(dirname "$APP")
WORK=$(mktemp -d)
cp "$APP" "$WORK/app.AppImage"
cat > "$WORK/inside.sh" <<'INSIDE'
#!/bin/sh
set -e
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq >/dev/null
# A desktop's base: GTK and Mesa (left out of AppImages on purpose), git; no WebKit.
apt-get install -y -qq git xvfb x11-apps dbus-x11 procps libgtk-3-0 libgbm1 libegl1 libgl1 >/dev/null 2>&1
. /etc/os-release
echo "system: $PRETTY_NAME; WebKit packages: $(dpkg -l | grep -c libwebkit2gtk || true)"
useradd -m tester
cp app.AppImage /home/tester/ && chown tester /home/tester/app.AppImage && chmod +x /home/tester/app.AppImage
su tester -c 'cd ~ && (Xvfb :5 -screen 0 1400x900x24 >/dev/null 2>&1 &) && sleep 1 \
  && (DISPLAY=:5 APPIMAGE_EXTRACT_AND_RUN=1 dbus-launch ./app.AppImage > /tmp/run.log 2>&1 &) && sleep 20 \
  && DISPLAY=:5 xwd -root -silent > /tmp/shot.xwd && pgrep -x gitmamoru >/dev/null'
cp /tmp/shot.xwd "/w/$SHOT.xwd"
if grep -qE "panicked|error while loading|not found \(required" /tmp/run.log; then head -5 /tmp/run.log; exit 1; fi
echo "started, running after 20 s: ok"
INSIDE
status=0
for image in $IMAGES; do
  shot=appimage-$(echo "$image" | tr '/:.' '---')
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
