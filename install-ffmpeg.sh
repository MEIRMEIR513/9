#!/usr/bin/env bash
set -euo pipefail

BIN_DIR="${FFMPEG_BIN_DIR:-$HOME/.local/bin}"
INSTALL_ROOT="${FFMPEG_INSTALL_DIR:-$HOME/.local/opt/ffmpeg}"
ARCH="$(uname -m)"

case "$ARCH" in
  x86_64|amd64) ARCHIVE_URL="https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-amd64-static.tar.xz" ;;
  *) echo "Unsupported CPU architecture: $ARCH (only x86_64/amd64 is configured)"; exit 1 ;;
esac

for cmd in tar; do command -v "$cmd" >/dev/null 2>&1 || { echo "Missing command: $cmd"; exit 1; }; done
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
ARCHIVE="$TMP/ffmpeg.tar.xz"

echo "Downloading FFmpeg static build..."
if command -v curl >/dev/null 2>&1; then
  curl -fL --retry 3 "$ARCHIVE_URL" -o "$ARCHIVE"
elif command -v wget >/dev/null 2>&1; then
  wget -O "$ARCHIVE" "$ARCHIVE_URL"
else
  echo "curl or wget is required"; exit 1
fi

mkdir -p "$TMP/unpack" "$INSTALL_ROOT" "$BIN_DIR"
tar -xJf "$ARCHIVE" -C "$TMP/unpack"
FFMPEG="$(find "$TMP/unpack" -type f -name ffmpeg -print -quit)"
FFPROBE="$(find "$TMP/unpack" -type f -name ffprobe -print -quit)"
[[ -n "$FFMPEG" && -n "$FFPROBE" ]] || { echo "FFmpeg binaries not found in archive"; exit 1; }

VERSION_DIR="$INSTALL_ROOT/static"
mkdir -p "$VERSION_DIR"
install -m 755 "$FFMPEG" "$VERSION_DIR/ffmpeg"
install -m 755 "$FFPROBE" "$VERSION_DIR/ffprobe"
ln -sfn "$VERSION_DIR/ffmpeg" "$BIN_DIR/ffmpeg"
ln -sfn "$VERSION_DIR/ffprobe" "$BIN_DIR/ffprobe"
echo "FFmpeg installed in $BIN_DIR"
"$BIN_DIR/ffmpeg" -version | head -n 1
