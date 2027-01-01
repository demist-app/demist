#!/bin/bash
# An App Store signature only runs when installed by Apple, so CI cannot open
# that build. This copies it and signs the copy for this machine with the SAME
# sandbox permissions, read back out of the real signature, so the sandbox is
# tested for real.   test/mac-resign-adhoc.sh Store.app Copy.app
set -euo pipefail
SRC="$1"; APP="$2"; HERE="$(cd "$(dirname "$0")" && pwd)"; T="$(mktemp -d)"
rm -rf "$APP"; cp -R "$SRC" "$APP"
codesign -d --entitlements "$T/main.plist" --xml "$SRC" 2>/dev/null
# These two are only valid with Apple's own profile.
for k in com.apple.application-identifier com.apple.developer.team-identifier; do
  /usr/libexec/PlistBuddy -c "Delete :$k" "$T/main.plist" 2>/dev/null || true
done
echo "app permissions:"; plutil -p "$T/main.plist"
SERVER="Contents/Resources/app.asar.unpacked/llama-server/llama-server"
codesign -d --entitlements "$T/child.plist" --xml "$SRC/$SERVER" 2>/dev/null
echo "helper permissions:"; plutil -p "$T/child.plist"
rm -f "$APP/Contents/embedded.provisionprofile"
cp "$HERE/fixtures/speech.wav" "$APP/Contents/Resources/speech.wav"
find "$APP/Contents" -type f -size +3k -print0 | while IFS= read -r -d '' f; do
  case "$(file -b "$f")" in
    *Mach-O*executable*) codesign -f -s - --entitlements "$T/child.plist" "$f" 2>/dev/null ;;
    *Mach-O*) codesign -f -s - "$f" 2>/dev/null ;;
  esac
done
find "$APP/Contents/Frameworks" -depth \( -name '*.framework' -o -name '*.app' \) -print0 | while IFS= read -r -d '' b; do
  if [[ "$b" == *.app ]]; then codesign -f -s - --entitlements "$T/child.plist" "$b"; else codesign -f -s - "$b"; fi
done
codesign -f -s - --entitlements "$T/main.plist" "$APP"
codesign --verify --deep --strict "$APP" && echo "re-signed for testing"
