@echo off
rem run.bat — اجرای آکادمی فارسی SQL Server با یک دستور (بدون build)
cd /d "%~dp0"
where python >nul 2>nul
if %errorlevel%==0 (
  echo Serve on http://localhost:3000  (Ctrl+C for stop)
  python -m http.server 3000
  goto :eof
)
where python3 >nul 2>nul
if %errorlevel%==0 (
  echo Serve on http://localhost:3000  (Ctrl+C for stop)
  python3 -m http.server 3000
  goto :eof
)
where npx >nul 2>nul
if %errorlevel%==0 (
  echo Serve on http://localhost:3000  (Ctrl+C for stop)
  npx --yes serve . -l 3000
  goto :eof
)
echo Python ya Node nist! yekish ra nasb kon:
echo   https://www.python.org/downloads/
pause
