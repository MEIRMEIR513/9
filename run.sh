#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
echo "=== Installing FFmpeg (no sudo) ==="
bash ./install-ffmpeg.sh
export PATH="$HOME/.local/bin:$PATH"

mkdir -p "${VIDEO_ROOT:-$HOME/Videos}"
export PORT=8099
echo
echo "=== Starting Cloud Shell Video Viewer on port $PORT ==="
echo "Video folder: ${VIDEO_ROOT:-$HOME/Videos}"
echo "Open Azure Cloud Shell Port Preview and select port 8099."
exec node server.js
