#!/usr/bin/env bash
set -e

BOT_API_PORT="${BOT_API_PORT:-8081}"
BOT_API_DATA_DIR="${BOT_API_DATA_DIR:-/opt/tgbotapi/data}"
BOT_API_TEMP_DIR="${BOT_API_TEMP_DIR:-/opt/tgbotapi/temp}"
BOT_API_LOG_FILE="${BOT_API_LOG_FILE:-/opt/tgbotapi/bot-api.log}"

POT_PORT="${POT_PORT:-4416}"
POT_LOG_FILE="${POT_LOG_FILE:-/opt/bgutil/server/pot.log}"

# 1. Start YouTube POT Provider server (bgutil) in background
if [ -d "/opt/bgutil/server" ]; then
  POT_SCRIPT=""
  if [ -f "/opt/bgutil/server/build/main.js" ]; then
    POT_SCRIPT="build/main.js"
  elif [ -f "/opt/bgutil/server/dist/index.js" ]; then
    POT_SCRIPT="dist/index.js"
  elif [ -f "/opt/bgutil/server/package.json" ]; then
    echo "[entrypoint] Building YouTube POT Provider server..."
    (cd /opt/bgutil/server && npm install --no-audit --no-fund && npx tsc) > "$POT_LOG_FILE" 2>&1 || true
    if [ -f "/opt/bgutil/server/build/main.js" ]; then
      POT_SCRIPT="build/main.js"
    fi
  fi

  if [ -n "$POT_SCRIPT" ]; then
    echo "[entrypoint] Starting YouTube POT Provider server on port ${POT_PORT}..."
    cd /opt/bgutil/server
    if [ "$POT_SCRIPT" = "build/main.js" ]; then
      node "$POT_SCRIPT" --port "${POT_PORT}" --host "${POT_HOST:-127.0.0.1}" > "$POT_LOG_FILE" 2>&1 &
    else
      PORT="${POT_PORT}" node "$POT_SCRIPT" > "$POT_LOG_FILE" 2>&1 &
    fi
    POT_PID=$!
    cd /app
    sleep 1
    if kill -0 "$POT_PID" 2>/dev/null; then
      echo "[entrypoint] YouTube POT Provider server started (PID: ${POT_PID})."
    else
      echo "[entrypoint] Warning: YouTube POT Provider server exited early or not built. Log output:"
      cat "$POT_LOG_FILE" || true
    fi
  else
    echo "[entrypoint] Warning: YouTube POT Provider server build/main.js not found."
    cat "$POT_LOG_FILE" 2>/dev/null || true
  fi
fi

# 2. Start local Telegram Bot API server in background
mkdir -p "$BOT_API_DATA_DIR" "$BOT_API_TEMP_DIR" "$(dirname "$BOT_API_LOG_FILE")"

SAVED_API_ID=""
SAVED_API_HASH=""
if [ -f "/app/.bot_api_config.json" ] && command -v node >/dev/null 2>&1; then
  SAVED_API_ID="$(node -e "try{const c=require('/app/.bot_api_config.json');if(c&&c.api_id!=null)process.stdout.write(String(c.api_id).trim())}catch{}" 2>/dev/null || true)"
  SAVED_API_HASH="$(node -e "try{const c=require('/app/.bot_api_config.json');if(c&&typeof c.api_hash==='string')process.stdout.write(c.api_hash.trim())}catch{}" 2>/dev/null || true)"
fi

API_ID="${SAVED_API_ID:-${TELEGRAM_API_ID:-${API_ID:-}}}"
API_HASH="${SAVED_API_HASH:-${TELEGRAM_API_HASH:-${API_HASH:-}}}"

if [ "${BOT_API_ENABLED:-1}" != "0" ] && [ "${BOT_API_ENABLED:-1}" != "false" ]; then
  if [ -n "$API_ID" ] && [ -n "$API_HASH" ]; then
    BOT_API_ARGS=(
      "--api-id=${API_ID}"
      "--api-hash=${API_HASH}"
      "--http-ip-address=${BOT_API_HTTP_IP:-127.0.0.1}"
      "--http-port=${BOT_API_PORT}"
      "--dir=${BOT_API_DATA_DIR}"
      "--temp-dir=${BOT_API_TEMP_DIR}"
    )

    if [ "${BOT_API_LOCAL:-1}" = "1" ] || [ "${BOT_API_LOCAL:-1}" = "true" ]; then
      BOT_API_ARGS+=("--local")
    fi

    if [ -n "${BOT_API_MAX_WEBHOOK_CONNECTIONS:-}" ]; then
      BOT_API_ARGS+=("--max-webhook-connections=${BOT_API_MAX_WEBHOOK_CONNECTIONS}")
    fi

    echo "[entrypoint] Starting local Telegram Bot API server on port ${BOT_API_PORT} (local=${BOT_API_LOCAL:-1})..."
    telegram-bot-api "${BOT_API_ARGS[@]}" >"$BOT_API_LOG_FILE" 2>&1 &
    BOT_API_PID=$!

    sleep 0.5
    if kill -0 "$BOT_API_PID" 2>/dev/null; then
      echo "[entrypoint] Local Telegram Bot API server started (PID: ${BOT_API_PID})."
    else
      echo "[entrypoint] Warning: Local Telegram Bot API server exited early. Log output:"
      cat "$BOT_API_LOG_FILE" || true
    fi
  else
    echo "[entrypoint] TELEGRAM_API_ID / TELEGRAM_API_HASH not set; skipping local Telegram Bot API server startup."
  fi
fi

if [ "$#" -gt 0 ]; then
  exec "$@"
else
  exec npm start
fi
