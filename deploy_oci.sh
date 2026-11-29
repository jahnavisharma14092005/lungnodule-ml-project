#!/bin/bash
# ==============================================================================
# Master Autonomous Deployment Script for Oracle Cloud Infrastructure (Always Free)
# Project: AI-Supported Lung Nodule Detection and Classification
# Team: Sehajdeep Sonie & Jahnavi Sharma — Thapar Institute of Engineering & Tech
# ==============================================================================
set -euo pipefail

echo "===================================================================="
echo " Starting Autonomous OCI Always Free Deployment: Lung Nodule AI"
echo "===================================================================="

# 1. Update OS and Install Core Dependencies
echo "[1/6] Updating system and installing Docker & Git..."
export DEBIAN_FRONTEND=noninteractive
sudo apt-get update -y
sudo apt-get install -y --no-install-recommends \
    apt-transport-https \
    ca-certificates \
    curl \
    gnupg \
    lsb-release \
    git \
    iptables-persistent \
    netfilter-persistent

# Install Docker
if ! command -v docker &>/dev/null; then
    echo "Installing Docker..."
    sudo apt-get install -y docker.io
fi

sudo systemctl enable --now docker
sudo usermod -aG docker "$USER" || true

# 2. Configure Local OS Firewall (Ubuntu on OCI has default drop rules)
echo "[2/6] Configuring OS firewall to allow HTTP (80), HTTPS (443), and API (3001)..."
# Insert accept rules before the final REJECT rule in OCI's default iptables
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT 2>/dev/null || sudo iptables -A INPUT -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT 2>/dev/null || sudo iptables -A INPUT -p tcp --dport 443 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 3001 -j ACCEPT 2>/dev/null || sudo iptables -A INPUT -p tcp --dport 3001 -j ACCEPT
sudo netfilter-persistent save || true

# 3. Setup Persistent Storage Directory
echo "[3/6] Setting up persistent storage at /data (uploads & SQLite)..."
sudo mkdir -p /data/uploads /data/data
sudo chmod -R 777 /data

# 4. Clone / Pull Project Repository
echo "[4/6] Fetching latest production code and models from GitHub..."
APP_DIR="/home/$USER/lung-app"
REPO_URL="https://github.com/jahnavisharma14092005/lungnodule-ml-project.git"

if [ -d "$APP_DIR" ]; then
    echo "Updating existing repository..."
    cd "$APP_DIR"
    git fetch origin main
    git reset --hard origin/main
else
    echo "Cloning repository..."
    git clone "$REPO_URL" "$APP_DIR"
    cd "$APP_DIR"
fi

# 5. Build and Launch Containerized Application
echo "[5/6] Building production Docker container (Node 22 + FastAPI + PyTorch CPU)..."
# Stop existing container if running
sudo docker rm -f lung-ai 2>/dev/null || true

# Build image
sudo docker build -t lung-nodule-ai:latest .

# Run container with persistent storage
echo "Launching container with persistent volume at /data..."
sudo docker run -d \
    --name lung-ai \
    --restart always \
    -p 3001:3001 \
    -v /data:/data \
    -e PORT=3001 \
    -e AI_SERVICE_URL=http://127.0.0.1:3002 \
    -e RAILWAY_VOLUME_MOUNT_PATH=/data \
    -e UPLOADS_DIR=/data/uploads \
    -e DATA_DIR=/data/data \
    lung-nodule-ai:latest

# 6. Verify Health
echo "[6/6] Verifying application health..."
for i in {1..40}; do
    if curl -s http://127.0.0.1:3001/health | grep -q "ok"; then
        echo "===================================================================="
        echo " SUCCESS: Lung Nodule AI is ONLINE and HEALTHY!"
        echo "===================================================================="
        echo "Internal health response:"
        curl -s http://127.0.0.1:3001/health
        echo ""
        break
    fi
    echo "Waiting for services to initialize... ($i/40)"
    sleep 3
done

echo ""
echo "Docker container status:"
sudo docker ps --filter name=lung-ai
