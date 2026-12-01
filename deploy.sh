#!/usr/bin/env bash
# Runs on the server. GitHub Actions calls it over SSH after the images are
# pushed:  ./deploy.sh <commit sha>   (no argument = latest)
set -euo pipefail

cd "$(dirname "$0")"

if [ ! -f .env ]; then
  echo "deploy: .env is missing. Copy .env.example to .env and fill it in." >&2
  exit 1
fi

export IMAGE_TAG="${1:-${IMAGE_TAG:-latest}}"
SERVICES="user-service subscription-service catalog-service notification-service analytics-service"

echo "deploy: updating config files from Git"
git pull --ff-only

echo "deploy: pulling images tagged ${IMAGE_TAG}"
docker compose pull $SERVICES

echo "deploy: building the frontend on this server"
docker compose build frontend

echo "deploy: starting containers"
docker compose up -d --no-build --remove-orphans

docker image prune -f > /dev/null
docker compose ps
echo "Deployed ${IMAGE_TAG}"
