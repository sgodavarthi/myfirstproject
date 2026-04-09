@echo off
setlocal EnableDelayedExpansion
cd /d "%~dp0"

REM The app only works at http://127.0.0.1:5000 while THIS window stays open.
REM Restarting the browser does not start the server — you must run this script first.

set "KIND="
set "PYEXE="

for %%V in (313 312 311 310) do (
  if not defined PYEXE if exist "%LocalAppData%\Programs\Python\Python%%V\python.exe" (
    set "PYEXE=%LocalAppData%\Programs\Python\Python%%V\python.exe"
    set "KIND=exe"
  )
)

if not defined PYEXE (
  py -3 -c "import sys" 2>nul
  if not errorlevel 1 (
    set "KIND=launcher"
  )
)

if not defined KIND (
  for /f "delims=" %%A in ('python -c "import sys; print(sys.executable)" 2^>nul') do set "PEX=%%A"
  if defined PEX (
    echo !PEX! | findstr /i "WindowsApps" >nul
    if errorlevel 1 set "KIND=pythonpath"
  )
)

if not defined KIND (
  echo.
  echo ============================================================
  echo   CONNECTION REFUSED FIX: Python is not installed correctly.
  echo.
  echo   Restarting the browser does NOT start the server.
  echo   You need a running server in a separate window.
  echo.
  echo   Do this:
  echo   1. Install Python 3 from https://www.python.org/downloads/
  echo   2. In the installer, CHECK "Add python.exe to PATH"
  echo   3. Finish install, then CLOSE this window
  echo   4. Double-click start-server.bat again
  echo   5. Leave the black window OPEN — then open the browser
  echo ============================================================
  echo.
  pause
  exit /b 1
)

echo.
echo Using Python: %KIND%
echo Installing Flask if needed...
if "%KIND%"=="exe" (
  "%PYEXE%" -m pip install -r requirements.txt
  if errorlevel 1 goto :pipfail
  echo.
  echo Creating finance.db in this folder (if missing^)...
  "%PYEXE%" "%~dp0create_finance_db.py"
  if errorlevel 1 goto :pipfail
  echo.
  echo Starting server — keep this window open!
  echo Open: http://127.0.0.1:5000
  echo.
  "%PYEXE%" server.py
  goto :end
)
if "%KIND%"=="launcher" (
  py -3 -m pip install -r requirements.txt
  if errorlevel 1 goto :pipfail
  echo.
  echo Creating finance.db in this folder (if missing^)...
  py -3 "%~dp0create_finance_db.py"
  if errorlevel 1 goto :pipfail
  echo.
  echo Starting server — keep this window open!
  echo Open: http://127.0.0.1:5000
  echo.
  py -3 server.py
  goto :end
)
python -m pip install -r requirements.txt
if errorlevel 1 goto :pipfail
echo.
echo Creating finance.db in this folder (if missing^)...
python "%~dp0create_finance_db.py"
if errorlevel 1 goto :pipfail
echo.
echo Starting server — keep this window open!
echo Open: http://127.0.0.1:5000
echo.
python server.py
goto :end

:pipfail
echo.
echo pip install failed. Check your internet connection or run as Administrator once.
pause
exit /b 1

:end
echo.
echo Server stopped.
pause
endlocal
