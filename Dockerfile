# ==========================================
# Stage 1: Build the React frontend
# ==========================================
FROM node:22-bookworm-slim AS frontend-builder
WORKDIR /app/UI

COPY UI/package*.json ./
RUN npm ci

COPY UI/ ./
RUN npm run build

# ==========================================
# Stage 2: Production Container
# ==========================================
FROM python:3.10-slim-bookworm

ENV DEBIAN_FRONTEND=noninteractive
ENV PYTHONUNBUFFERED=1
ENV PYTHONDONTWRITEBYTECODE=1

# Install required system packages
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    ca-certificates \
    libgl1 \
    libglib2.0-0 \
    && curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# 1. Install CPU PyTorch (supports both x86_64 and ARM64 aarch64)
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir torch --extra-index-url https://download.pytorch.org/whl/cpu

# 2. Install Python requirements
COPY backend/ai_service/requirements.txt ./ai_service_req.txt
COPY backend/requirements.txt ./backend_req.txt

RUN pip install --no-cache-dir -r ai_service_req.txt && \
    pip install --no-cache-dir \
      monai>=1.3.0 \
      opencv-python-headless \
      matplotlib \
      transformers \
      accelerate \
      psutil

# 3. Install Node backend dependencies
COPY backend/package*.json ./backend/
RUN cd backend && npm install --omit=dev

# 4. Copy application source and trained weights
COPY ai/ ./ai/
COPY backend/ ./backend/
COPY --from=frontend-builder /app/UI/dist ./UI/dist

# 5. Prepare directories
RUN mkdir -p /app/backend/uploads /app/backend/data

# 6. Copy start script & configure execution
COPY start.sh ./start.sh
RUN sed -i 's/\r$//' ./start.sh && chmod +x ./start.sh

# Environment defaults
ENV PORT=3001
ENV AI_SERVICE_URL=http://127.0.0.1:3002
ENV RAILWAY_VOLUME_MOUNT_PATH=/data
ENV UPLOADS_DIR=/data/uploads
ENV DATA_DIR=/data/data
ENV PYTHON_EXECUTABLE=python

EXPOSE 3001

CMD ["./start.sh"]
