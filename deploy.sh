#!/bin/bash
# Pulls the latest code, rebuilds the image and swaps the running container.
# Run it on the server from anywhere (it works from APP_DIR, the git checkout).
# First time: see "Deploying with deploy.sh" in README.md.
set -e

APP_DIR="${APP_DIR:-/mnt/cache/appdata/xmaslights}"
HOST_PORT="${HOST_PORT:-8094}"   # point your reverse proxy at this port
NAME=xmaslights-app-1
IMAGE=xmaslights:local

cd "$APP_DIR"
export GIT_DIR="$APP_DIR/.git"
export GIT_WORK_TREE="$APP_DIR"
# The repository is public, so pulling needs no stored credentials.

echo "==> Pulling latest from GitHub..."
git pull

# Settings for the container (TRUST_PROXY and friends). Made once from the
# example; edit .env afterwards, it is never committed.
if [ ! -f .env ]; then
  echo "==> No .env yet: creating it from .env.example"
  cp .env.example .env
fi

# The database (lights.db) and photos live here, outside the image, so they
# survive every rebuild. The container runs as the image's "node" user
# (uid 1000), which needs to be able to write to it.
mkdir -p data
if [ "$(id -u)" = 0 ]; then chown -R 1000:1000 data; fi

# Build first, while the old container keeps serving - the site is only down
# for the swap, not the whole build. No --no-cache: with the cache a code-only
# deploy reuses the npm install layer instead of leaving another copy of it
# on the docker vdisk.
echo "==> Building new image..."
# The commit is shown at the bottom of the More page ("Version f92197a").
GIT_SHA=$(git rev-parse --short HEAD 2>/dev/null || echo dev)
DOCKER_BUILDKIT=1 docker build --network=host --build-arg GIT_SHA="$GIT_SHA" --tag "$IMAGE" .

echo "==> Replacing container..."
docker stop "$NAME" 2>/dev/null || true
docker rm "$NAME" 2>/dev/null || true
docker run -d \
  --name "$NAME" \
  --env-file .env \
  -p "$HOST_PORT":3000 \
  -v "$APP_DIR/data":/data \
  --restart unless-stopped \
  --log-opt max-size=20m \
  --log-opt max-file=3 \
  "$IMAGE"

# Every build re-tags xmaslights:local and leaves the previous image behind
# untagged ("dangling"), plus build cache. Dangling images only: never
# volumes, never a tagged image.
echo "==> Cleaning up old images and build cache..."
docker image prune -f
docker builder prune -f --reserved-space 2GB

echo "==> Done. Logs:"
sleep 3
docker logs "$NAME" --tail 20
