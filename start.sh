#!/bin/bash
set -e

echo "=========================================================="
echo "AI-Supported Lung Nodule Detection & Classification System"
echo "=========================================================="

# 1. Setup Persistent Storage Directories
VOLUME_DIR="${RAILWAY_VOLUME_MOUNT_PATH:-/data}"
UPLOADS_DIR="${UPLOADS_DIR:-$VOLUME_DIR/uploads}"
DATA_DIR="${DATA_DIR:-$VOLUME_DIR/data}"

mkdir -p "$UPLOADS_DIR"
mkdir -p "$DATA_DIR"

# Seed default sample DICOM CT study if persistent storage is empty
if [ -d "/app/seed_uploads" ] && [ -z "$(ls -A "$UPLOADS_DIR" 2>/dev/null)" ]; then
    echo "[STORAGE] Initializing persistent storage with demonstration CT scans..."
    cp -r /app/seed_uploads/* "$UPLOADS_DIR/" 2>/dev/null || true
    echo "[STORAGE] Demonstration scans seeded successfully."
fi

# 2. Start Pulmo AI Service (FastAPI) on port 3002
echo "[AI SERVICE] Starting Pulmo AI FastAPI service on port 3002..."
cd /app/backend/ai_service
python -u main.py &
AI_PID=$!

# 3. Wait for Pulmo AI service readiness
echo "[AI SERVICE] Verifying FastAPI readiness..."
for i in {1..30}; do
    if curl -s http://127.0.0.1:3002/status >/dev/null 2>&1; then
        echo "[AI SERVICE] Pulmo service is online and healthy!"
        break
    fi
    echo "[AI SERVICE] Waiting for AI service to initialize... ($i/30)"
    sleep 1
done

# 4. Start Node.js Backend Server
echo "[BACKEND] Starting Node.js backend server on port ${PORT:-3001}..."
cd /app/backend
export PORT="${PORT:-3001}"
export AI_SERVICE_URL="http://127.0.0.1:3002"
export UPLOADS_DIR="$UPLOADS_DIR"
export DATA_DIR="$DATA_DIR"
export DB_PATH="$DATA_DIR/lung_nodule.db"

node server.js &
NODE_PID=$!

# Handle graceful shutdown
shutdown() {
    echo "[SYSTEM] Received termination signal. Shutting down gracefully..."
    kill -TERM "$NODE_PID" 2>/dev/null || true
    kill -TERM "$AI_PID" 2>/dev/null || true
    wait "$NODE_PID" 2>/dev/null || true
    wait "$AI_PID" 2>/dev/null || true
    echo "[SYSTEM] Services stopped cleanly."
    exit 0
}

trap shutdown SIGTERM SIGINT

wait -n "$AI_PID" "$NODE_PID"
