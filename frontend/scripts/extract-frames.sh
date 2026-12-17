#!/usr/bin/env bash
# Splits the raw hero video into numbered WebP frames (quality 95).
# Usage: npm run frames   (optionally INPUT=path/to/video.mp4 FRAMES=90 npm run frames)
set -euo pipefail

cd "$(dirname "$0")/.."

INPUT="${INPUT:-../assets/keycaps.mp4}"
FRAMES="${FRAMES:-90}"
OUT="public/frames"

if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "ffmpeg is required (https://ffmpeg.org/download.html)" >&2
  exit 1
fi
if [ ! -f "$INPUT" ]; then
  echo "Input video not found: $INPUT" >&2
  exit 1
fi

rm -rf "$OUT"
mkdir -p "$OUT"

# Frames are taken from the first $FRAMES of the video, then reversed so the
# keyboard assembles as the user scrolls (last frame = assembled keyboard).
ffmpeg -hide_banner -loglevel error -y -i "$INPUT" \
  -fps_mode passthrough -frames:v "$FRAMES" -vf reverse \
  -c:v libwebp -quality 95 -compression_level 6 \
  "$OUT/frame_%03d.webp"

COUNT=$(find "$OUT" -name 'frame_*.webp' | wc -l)
echo "Wrote $COUNT frames to $OUT ($(du -sh "$OUT" | cut -f1))"
