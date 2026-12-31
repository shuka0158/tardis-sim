#!/usr/bin/env bash
# Serves the simulator locally and opens it in the default browser.
# ES modules need http://, so opening index.html directly from disk will not work.
cd "$(dirname "$0")"
PORT="${1:-8080}"
URL="http://127.0.0.1:${PORT}/index.html"
( sleep 1; xdg-open "$URL" >/dev/null 2>&1 || open "$URL" >/dev/null 2>&1 || echo "Open $URL in your browser" ) &
echo "Serving on $URL  (Ctrl+C to stop)"
exec python3 -m http.server "$PORT" --bind 127.0.0.1
