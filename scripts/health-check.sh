#!/bin/bash

set -euo pipefail

ROOT_URL="${1:-http://localhost:3001}"
FILEBROWSER_URL="${ROOT_URL}/proxy/filebrowser/"
API_URL="${ROOT_URL}/api/system/hardware"
CLAWOS_PASSWORD="${CLAWOS_PASSWORD:-}"

if [[ -z "$CLAWOS_PASSWORD" && -f "$HOME/.clawos/.env" ]]; then
  password_line="$(grep -m1 '^CLAWOS_PASSWORD=' "$HOME/.clawos/.env" || true)"
  CLAWOS_PASSWORD="${password_line#CLAWOS_PASSWORD=}"
  CLAWOS_PASSWORD="${CLAWOS_PASSWORD%\"}"
  CLAWOS_PASSWORD="${CLAWOS_PASSWORD#\"}"
  CLAWOS_PASSWORD="${CLAWOS_PASSWORD%\'}"
  CLAWOS_PASSWORD="${CLAWOS_PASSWORD#\'}"
fi

CURL_AUTH_ARGS=()
if [[ -n "$CLAWOS_PASSWORD" ]]; then
  CURL_AUTH_ARGS=(-u "clawos:${CLAWOS_PASSWORD}")
fi

check_http() {
  local name="$1"
  local url="$2"
  local expected="$3"

  local body_file
  body_file="$(mktemp)"

  local status
  status="$(curl -sS -L "${CURL_AUTH_ARGS[@]}" -o "$body_file" -w '%{http_code}' "$url")"

  if [[ "$status" != "200" ]]; then
    echo "[FAIL] ${name}: HTTP ${status} -> ${url}"
    rm -f "$body_file"
    return 1
  fi

  if ! grep -q "$expected" "$body_file"; then
    echo "[FAIL] ${name}: expected marker '${expected}' not found -> ${url}"
    rm -f "$body_file"
    return 1
  fi

  local size
  size="$(wc -c < "$body_file")"
  echo "[OK] ${name}: HTTP 200 (${size} bytes)"
  rm -f "$body_file"
}

echo "ClawOS health check"
echo "Root URL: ${ROOT_URL}"

check_http "FileBrowser HTML" "$FILEBROWSER_URL" "File Browser"
check_http "System API" "$API_URL" '"success":true'

echo "[OK] All core endpoints are healthy"
