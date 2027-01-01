#!/bin/bash
# Builds llama-server for the Mac app into desktop/llama-server/.
#
# Built here instead of downloaded like the Windows one: llama.cpp's own macOS
# binaries for this release are marked as needing macOS 26, so on an older Mac
# they refuse to start and every explanation silently falls back to the slow
# engine. Same release as scripts/fetch-llama-server.mjs, pinned by commit, one
# self-contained file (no dylibs) with the graphics code inside it.
set -euo pipefail
RELEASE=b9842
TARGET=${1:-14.0}
OUT="$(cd "$(dirname "$0")/.." && pwd)/llama-server"
if [ "$(cat "$OUT/RELEASE" 2>/dev/null || true)" = "$RELEASE-mac-$TARGET" ]; then echo "llama-server already built"; exit 0; fi
SRC="$(mktemp -d)/llama.cpp"
git clone -q --depth 1 --branch "$RELEASE" https://github.com/ggml-org/llama.cpp "$SRC"
if [ -n "${LLAMA_COMMIT:-}" ] && [ "$(git -C "$SRC" rev-parse HEAD)" != "$LLAMA_COMMIT" ]; then
  echo "llama.cpp $RELEASE is not the commit it was when this was written" >&2; exit 1
fi
cmake -S "$SRC" -B "$SRC/build" -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_OSX_DEPLOYMENT_TARGET="$TARGET" -DCMAKE_OSX_ARCHITECTURES=arm64 \
  -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF -DGGML_METAL=ON -DGGML_METAL_EMBED_LIBRARY=ON \
  -DLLAMA_CURL=OFF -DLLAMA_OPENSSL=OFF -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF
cmake --build "$SRC/build" --target llama-server -j "$(sysctl -n hw.ncpu)"
rm -rf "$OUT"; mkdir -p "$OUT"
cp "$SRC/build/bin/llama-server" "$OUT/llama-server"
cp "$SRC/LICENSE" "$OUT/LICENSE"
if otool -L "$OUT/llama-server" | tail -n +2 | grep -vE '^\s+(/usr/lib/|/System/)'; then
  echo "llama-server needs a library a student's Mac does not have" >&2; exit 1
fi
echo "$RELEASE-mac-$TARGET" > "$OUT/RELEASE"
