#!/usr/bin/env bash
# Runs the production build as a detached background service so it keeps serving every
# device after the terminal or editor session that started it closes.
#
#   npm run serve           build if needed, then start on 0.0.0.0:${PORT:-3000}
#   npm run serve:restart   rebuild and restart (use after code changes)
#   npm run serve:stop | serve:status | serve:logs
#
# It builds into .next-prod so it never clobbers a running `next dev` (.next).
set -euo pipefail

cd "$(dirname "$0")/.."
PORT="${PORT:-3000}"
RUN_DIR=".run"
PID_FILE="$RUN_DIR/server.pid"
LOG_FILE="$RUN_DIR/server.log"
export NEXT_DIST_DIR=".next-prod"
mkdir -p "$RUN_DIR"

is_running() { [[ -f "$PID_FILE" ]] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null; }
port_in_use() { (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null; }

build() {
  echo "Building (this can take a few minutes)..."
  node_modules/.bin/next build --turbopack
}

start() {
  if is_running; then
    echo "Already running (pid $(cat "$PID_FILE")) on port $PORT."
    return 0
  fi
  if port_in_use; then
    echo "Port $PORT is already in use. Stop the process using it (for example a 'next dev'), or run with PORT=3100." >&2
    return 1
  fi
  [[ -f "$NEXT_DIST_DIR/BUILD_ID" ]] || build
  # setsid detaches the server from this terminal, so closing it cannot take the port down.
  setsid nohup node_modules/.bin/next start -H 0.0.0.0 -p "$PORT" >>"$LOG_FILE" 2>&1 < /dev/null &
  echo $! > "$PID_FILE"
  for _ in $(seq 1 30); do
    if port_in_use; then echo "Serving on http://0.0.0.0:$PORT (pid $(cat "$PID_FILE")). Logs: npm run serve:logs"; return 0; fi
    sleep 1
  done
  echo "The server did not open port $PORT. See $LOG_FILE" >&2
  return 1
}

stop() {
  if is_running; then
    kill -TERM -- "-$(cat "$PID_FILE")" 2>/dev/null || kill -TERM "$(cat "$PID_FILE")" 2>/dev/null || true
    echo "Stopped."
  else
    echo "Not running."
  fi
  rm -f "$PID_FILE"
}

case "${1:-start}" in
  start) start ;;
  stop) stop ;;
  restart) stop; build; start ;;
  status) if is_running; then echo "Running (pid $(cat "$PID_FILE")) on port $PORT."; else echo "Not running."; fi ;;
  logs) tail -n 100 -f "$LOG_FILE" ;;
  *) echo "Usage: $0 {start|stop|restart|status|logs}" >&2; exit 2 ;;
esac
