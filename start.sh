#!/usr/bin/env sh
# Start on Mac, Linux and Termux: sh start.sh
# Node is fetched into data/tools when this computer has none, or an old one.
cd "$(dirname "$0")" || exit 1
if [ -n "$TERMUX_VERSION" ]; then
  for p in node:nodejs-lts initdb:postgresql ffmpeg:ffmpeg; do command -v "${p%%:*}" >/dev/null 2>&1 || pkg install -y "${p##*:}" || exit 1; done
  command -v termux-wake-lock >/dev/null 2>&1 && termux-wake-lock
fi
good() { "$1" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=18)?0:1)' >/dev/null 2>&1; }
mine="$PWD/data/tools/node/bin/node"
if good node; then exec node scripts/up.mjs; fi
if ! good "$mine"; then
  case "$(uname -m)" in x86_64|amd64) cpu=x64 ;; aarch64|arm64) cpu=arm64 ;; *) echo "Node has no ready version for this computer. Install Node 22.18 or newer: https://nodejs.org"; exit 1 ;; esac
  case "$(uname -s)" in Darwin) os=darwin ;; *) os=linux ;; esac
  echo "> Getting Node"
  from=https://nodejs.org/dist/latest-v22.x; mkdir -p data/tools/new && cd data/tools/new || exit 1
  curl -fsSLO "$from/SHASUMS256.txt" || exit 1
  line=$(grep "node-v.*-$os-$cpu.tar.gz$" SHASUMS256.txt); file=${line##* }
  curl -fsSLO "$from/$file" || exit 1
  if command -v sha256sum >/dev/null 2>&1; then echo "$line" | sha256sum -c - >/dev/null || { echo "The download was damaged. Try again."; exit 1; }
  else echo "$line" | shasum -a 256 -c - >/dev/null || { echo "The download was damaged. Try again."; exit 1; }; fi
  tar -xzf "$file" && rm -rf ../node && mv "${file%.tar.gz}" ../node && cd ../../.. && rm -rf data/tools/new || exit 1
fi
PATH="$PWD/data/tools/node/bin:$PATH"; export PATH
exec "$mine" scripts/up.mjs
