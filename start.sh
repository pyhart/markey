#!/usr/bin/env sh
# Start on Mac, Linux and Termux: sh start.sh
cd "$(dirname "$0")" || exit 1
if [ -n "$TERMUX_VERSION" ]; then
  for p in node:nodejs-lts initdb:postgresql ffmpeg:ffmpeg; do command -v "${p%%:*}" >/dev/null 2>&1 || pkg install -y "${p##*:}" || exit 1; done
  command -v termux-wake-lock >/dev/null 2>&1 && termux-wake-lock
fi
command -v node >/dev/null 2>&1 || { echo "Install Node 22.18 or newer first: https://nodejs.org"; exit 1; }
exec node scripts/up.mjs
