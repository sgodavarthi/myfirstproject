@echo off
cd /d "%~dp0"
if not exist "database-preview.html" (
  echo Creating database-preview.html ...
  python "%~dp0create_finance_db.py" 2>nul
  if not exist "database-preview.html" (
    echo Run: python create_finance_db.py
    echo Or:  start-server.bat
    pause
    exit /b 1
  )
)
start "" "%~dp0database-preview.html"
