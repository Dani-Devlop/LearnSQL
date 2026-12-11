#!/usr/bin/env bash
# run.sh — اجرای آکادمی فارسی SQL Server با یک دستور (بدون build)
cd "$(dirname "$0")" || exit 1
PORT=3000
if command -v python3 >/dev/null 2>&1; then
  echo "Serve on http://localhost:${PORT}  (برای توقف: Ctrl+C)"
  exec python3 -m http.server "$PORT"
elif command -v python >/dev/null 2>&1; then
  echo "Serve on http://localhost:${PORT}  (برای توقف: Ctrl+C)"
  exec python -m http.server "$PORT"
elif command -v npx >/dev/null 2>&1; then
  echo "Serve on http://localhost:${PORT}  (برای توقف: Ctrl+C)"
  exec npx --yes serve . -l "$PORT"
else
  echo "python3 یا node نصب نیست؛ یکی را نصب کن:"
  echo "  https://www.python.org/downloads/"
  exit 1
fi
