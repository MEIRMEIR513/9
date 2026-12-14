#!/usr/bin/env bash
set -euo pipefail

# Install a self-contained FFmpeg + ffprobe build without sudo.
INSTALL_ROOT="${FFMPEG_INSTALL_DIR:-$HOME/.local/opt/ffmpeg}"
BIN_DIR="${FFMPEG_BIN_DIR:-$HOME/.local/bin}"
ARCH="$(uname -m)"

case "$ARCH" in
  x86_64|amd64)
    ARCHIVE_URL="https://www.johnvansickle.com/ffmpeg/old-releases/ffmpeg-7.0.2-amd64-static.tar.xz"
    ;;
  *)
    echo "Unsupported architecture: $ARCH"
    echo "This installer currently provides a prebuilt package for x86_64/amd64."
    echo "No system packages were changed."
    exit 1
    ;;
esac

for cmd in tar; do
  command -v "$cmd" >/dev/null 2>&1 || {
    echo "Missing required command: $cmd"
    exit 1
  }
done

DOWNLOAD_DIR="$(mktemp -d)"
cleanup() { rm -rf "$DOWNLOAD_DIR"; }
trap cleanup EXIT

ARCHIVE="$DOWNLOAD_DIR/ffmpeg.tar.xz"
echo "Downloading FFmpeg for $ARCH..."
if command -v curl >/dev/null 2>&1; then
  curl -fL --retry 3 "$ARCHIVE_URL" -o "$ARCHIVE"
elif command -v wget >/dev/null 2>&1; then
  wget -O "$ARCHIVE" "$ARCHIVE_URL"
else
  echo "Please install curl or wget in your user environment, then retry."
  exit 1
fi

mkdir -p "$DOWNLOAD_DIR/extract" "$INSTALL_ROOT" "$BIN_DIR"
tar -xJf "$ARCHIVE" -C "$DOWNLOAD_DIR/extract"

FFMPEG_BIN="$(find "$DOWNLOAD_DIR/extract" -type f -name ffmpeg -print -quit)"
FFPROBE_BIN="$(find "$DOWNLOAD_DIR/extract" -type f -name ffprobe -print -quit)"
if [[ -z "$FFMPEG_BIN" || -z "$FFPROBE_BIN" ]]; then
  echo "The downloaded archive did not contain ffmpeg and ffprobe."
  exit 1
fi

VERSION_DIR="$INSTALL_ROOT/ffmpeg-7.0.2"
mkdir -p "$VERSION_DIR"
install -m 755 "$FFMPEG_BIN" "$VERSION_DIR/ffmpeg"
install -m 755 "$FFPROBE_BIN" "$VERSION_DIR/ffprobe"
ln -sfn "$VERSION_DIR/ffmpeg" "$BIN_DIR/ffmpeg"
ln -sfn "$VERSION_DIR/ffprobe" "$BIN_DIR/ffprobe"

echo
echo "FFmpeg installed successfully (no sudo used)."
echo "Binaries: $BIN_DIR"
echo "Add this to PATH if needed:"
echo "  export PATH=\"$BIN_DIR:\$PATH\""
echo
"$BIN_DIR/ffmpeg" -version | head -n 1
"$BIN_DIR/ffprobe" -version | head -n 1
