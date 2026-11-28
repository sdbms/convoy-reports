@echo off
title Convoy Report Arabic PWA Server
cd /d "C:\Users\sarah\.gemini\antigravity\scratch\convoy-report-app"

echo ==============================================================
echo   Starting Convoy Report App (Arabic PWA) on http://localhost:8080
echo ==============================================================
echo.
start "" "http://localhost:8080"
python -m http.server 8080
pause
