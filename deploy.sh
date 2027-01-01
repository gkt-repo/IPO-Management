#!/usr/bin/env bash
# ==============================================================================
# One-Click Production Deployment Script for Personal IPO Tracker
# Safe for side-by-side execution on Oracle Cloud VM
# ==============================================================================

set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
NC='\033[0m'

log() { echo -e "${BLUE}[IPO DEPLOY]${NC} $1"; }
success() { echo -e "${GREEN}[SUCCESS]${NC} $1"; }
warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }
error() { echo -e "${RED}[ERROR]${NC} $1" >&2; exit 1; }

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

log "Checking prerequisites..."
command -v docker >/dev/null 2>&1 || error "Docker is not installed."
command -v docker compose >/dev/null 2>&1 || error "Docker Compose plugin is not installed."

if [ ! -f .env ]; then
  if [ -f .env.oracle.example ]; then
    warn ".env not found! Creating from .env.oracle.example template..."
    cp .env.oracle.example .env
    warn "Please edit .env to set your secure passwords and encryption keys before re-running."
    exit 1
  else
    error ".env file is missing! Create one using .env.example"
  fi
fi

log "Building and starting isolated IPO Tracker containers..."
docker compose build --pull
docker compose up -d --remove-orphans

log "Waiting for PostgreSQL to become healthy..."
MAX_RETRIES=20
COUNT=0
until docker compose exec -T ipo_db pg_isready -U "${POSTGRES_USER:-ipo_user}" -d "${POSTGRES_DB:-ipo_db}" >/dev/null 2>&1; do
  COUNT=$((COUNT + 1))
  if [ $COUNT -ge $MAX_RETRIES ]; then
    error "Postgres failed to initialize within timeout."
  fi
  sleep 2
done
success "PostgreSQL is healthy."

log "Waiting for IPO App container to initialize..."
sleep 5

WEB_ROOT="${WEB_ROOT:-/var/www/ipo-web}"
if [ "${SKIP_WEB:-false}" != "true" ] && [ -d "$SCRIPT_DIR/web" ]; then
  if [ ! -d "$WEB_ROOT" ]; then
    warn "Skipping web deploy: $WEB_ROOT does not exist (set WEB_ROOT=... or check Nginx root)."
  else
    log "Building React web frontend..."
    if command -v npm >/dev/null 2>&1; then
      (cd "$SCRIPT_DIR/web" && npm ci && npm run build)
    else
      log "Host npm not found; building with node:20-alpine Docker container..."
      docker run --rm -u "$(id -u):$(id -g)" -e npm_config_cache=/tmp/.npm \
        -v "$SCRIPT_DIR/web":/app -w /app node:20-alpine \
        sh -c "npm ci && npm run build"
    fi
    log "Syncing web/dist to $WEB_ROOT..."
    if [ -w "$WEB_ROOT" ]; then
      SUDO_CMD=""
    else
      SUDO_CMD="sudo"
    fi
    if command -v rsync >/dev/null 2>&1; then
      $SUDO_CMD rsync -a --delete "$SCRIPT_DIR/web/dist/" "$WEB_ROOT/"
    else
      $SUDO_CMD find "$WEB_ROOT" -mindepth 1 -maxdepth 1 -exec rm -rf {} +
      $SUDO_CMD cp -r "$SCRIPT_DIR/web/dist/." "$WEB_ROOT/"
    fi
    success "Web frontend deployed to $WEB_ROOT."
  fi
fi

log "Verifying running containers..."
docker compose ps

success "IPO Tracker successfully deployed on port ${PORT:-5000}!"
echo ""
echo "PEEK Microservice: running on internal ipo_network (isolated)"
echo "IPO Backend API: http://127.0.0.1:${PORT:-5000}"
echo "Swagger Docs: http://127.0.0.1:${PORT:-5000}/api/docs"
echo "Web Frontend Root: $WEB_ROOT"
