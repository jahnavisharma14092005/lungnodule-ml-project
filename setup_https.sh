#!/bin/bash
# ==============================================================================
# Automated Zero-Cost HTTPS Setup (Caddy + sslip.io / Custom Domain)
# Automatically acquires and renews free Let's Encrypt SSL certificates.
# ==============================================================================
set -euo pipefail

PUBLIC_IP=$(curl -s -4 ifconfig.me || curl -s -4 icanhazip.com || echo "")

if [ -z "$PUBLIC_IP" ]; then
    echo "Could not auto-detect public IPv4 address. Please specify domain manually."
    exit 1
fi

DOMAIN="${1:-$PUBLIC_IP.sslip.io}"

echo "===================================================================="
echo " Setting up automated free HTTPS for domain: $DOMAIN"
echo " Public IP: $PUBLIC_IP"
echo "===================================================================="

# Install Caddy web server
if ! command -v caddy &>/dev/null; then
    echo "Installing Caddy web server..."
    sudo apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg --yes
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
    sudo apt-get update -y
    sudo apt-get install -y caddy
fi

# Configure Caddy reverse proxy to Docker container (port 3001)
echo "Configuring Caddyfile..."
sudo tee /etc/caddy/Caddyfile > /dev/null <<EOF
$DOMAIN {
    reverse_proxy 127.0.0.1:3001
}
EOF

# Restart Caddy to obtain SSL certificate
echo "Restarting Caddy..."
sudo systemctl restart caddy
sudo systemctl enable caddy

echo "===================================================================="
echo " HTTPS Setup Complete!"
echo " Your application is now live and secured at: https://$DOMAIN"
echo "===================================================================="
