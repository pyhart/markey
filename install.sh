#!/usr/bin/env sh
# Installs everything and starts the platform, on a VPS, a Raspberry Pi, a Mac or a phone with Termux.
#   curl -fsSL https://raw.githubusercontent.com/pyhart/markey/main/install.sh | sh
# On a server with your own domain, as root. It also sets up https:
#   curl -fsSL https://raw.githubusercontent.com/pyhart/markey/main/install.sh | sh -s -- marketing.example.com
# Run it again at any time to update.
# Everything is in one function, so a download that stops halfway does nothing.
main() {
set -e
domain=$1; repo=${MARKEY_REPO:-https://github.com/pyhart/markey.git}; me=$(id -u); has() { command -v "$1" >/dev/null 2>&1; }
case "$domain" in *[!A-Za-z0-9.-]*) echo "This is not a domain: $domain"; exit 1 ;; esac
root() { if [ "$me" = 0 ]; then "$@"; elif has sudo; then sudo "$@"; else echo "Please install these first: git curl xz"; exit 1; fi; }

echo "> Installing the basic tools"
if [ -n "$TERMUX_VERSION" ]; then pkg install -y git curl
elif [ "$(uname -s)" = Darwin ]; then has git || { xcode-select --install; echo "Finish the installation in the window, then run this again."; exit 1; }
elif has apt-get; then if ! has git || ! has curl || ! has xz || [ ! -d /usr/share/fonts/truetype/dejavu ]; then root apt-get update -qq; root env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq git curl ca-certificates xz-utils fonts-dejavu-core >/dev/null; fi
elif has dnf; then root dnf install -y -q git curl ca-certificates xz tar dejavu-sans-fonts
elif ! has git || ! has curl || ! has xz; then echo "Please install these first: git curl xz"; exit 1; fi

# A server is usually opened as root. The platform then gets its own user, because it must not run as root.
if [ "$me" = 0 ] && [ -z "$TERMUX_VERSION" ]; then
  at=${MARKEY_DIR:-/opt/markey}; id markey >/dev/null 2>&1 || useradd --system --create-home --home-dir /var/lib/markey --shell /usr/sbin/nologin markey
  mkdir -p "$at"; chown markey: "$at"; as() { (cd "$at" && setpriv --reuid markey --regid markey --init-groups env HOME=/var/lib/markey MARKEY_URL="$url" "$@"); }
else at=${MARKEY_DIR:-$HOME/markey}; mkdir -p "$at"; as() { (cd "$at" && env MARKEY_URL="$url" "$@"); }; fi
url=; [ -n "$domain" ] && url="https://$domain"
if [ -d "$at/.git" ]; then echo "> Getting the newest version"; as git pull -q --ff-only; else echo "> Getting Markey"; as git clone -q "$repo" .; fi

service=; if [ "$me" = 0 ] && [ -d /run/systemd/system ]; then service=1; fi
if [ -z "$service" ]; then [ -z "$domain" ] || echo "Point $domain to this computer yourself. See docs/HOSTING.md"; as sh start.sh; exit; fi

# ---- A service, so it starts with the server and again after a crash
cat > /etc/systemd/system/markey.service <<EOF
[Unit]
Description=Markey
After=network-online.target
Wants=network-online.target
[Service]
User=markey
WorkingDirectory=$at
Environment=HOME=/var/lib/markey MARKEY_URL=$url
ExecStart=/bin/sh start.sh
Restart=always
RestartSec=10
KillMode=mixed
TimeoutStopSec=60
[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload; systemctl enable -q markey; systemctl restart markey

# ---- https for your domain
if [ -n "$domain" ]; then
  if has nginx || has apache2 || has httpd; then echo "Another web server is already here, so its settings were not touched. Send $domain to the port in $at/.env. See docs/HOSTING.md"
  else
    has caddy || { echo "> Installing Caddy, which makes https"; if has apt-get; then DEBIAN_FRONTEND=noninteractive apt-get install -y -qq caddy >/dev/null; else dnf install -y -q caddy; fi; }
    for i in $(seq 60); do [ -f "$at/.env" ] && break; sleep 5; done; port=$(sed -n 's/^PORT=//p' "$at/.env")
    if ! grep -q "^$domain {" /etc/caddy/Caddyfile 2>/dev/null; then
      # The sample page of a new Caddy is replaced. Your own settings stay.
      if grep -q "root \* /usr/share/caddy" /etc/caddy/Caddyfile 2>/dev/null && ! grep -qv -e "^#" -e "^:80 {" -e "^}" -e "^[[:space:]]*#" -e "^[[:space:]]*$" -e "root \*" -e file_server /etc/caddy/Caddyfile; then : > /etc/caddy/Caddyfile; fi
      printf '%s {\n\treverse_proxy 127.0.0.1:%s\n}\n' "$domain" "$port" >> /etc/caddy/Caddyfile
    fi
    systemctl enable -q caddy; systemctl reload-or-restart caddy
  fi
fi
echo "> Starting. The first time takes a few minutes."
for i in $(seq 180); do port=$(sed -n 's/^PORT=//p' "$at/.env" 2>/dev/null); if [ -n "$port" ] && curl -fs "http://127.0.0.1:$port/health" >/dev/null 2>&1; then
  echo; echo "Ready. Open $(sed -n 's/^APP_URL=//p' "$at/.env") and create your account."; echo "Then open $(sed -n 's/^APP_URL=//p' "$at/.env")/platform"; echo "Setup code: $(sed -n 's/^SETUP_CODE=//p' "$at/.env")"; echo "What it says: journalctl -u markey -f"; exit 0; fi; sleep 5; done
echo "It did not answer yet. Look here: journalctl -u markey -n 100"; exit 1
}
main "$@"
