@echo off
setlocal
cd /d "%~dp0"
if not exist dist\index.html (
  echo Build Fieldscale first. See README.md.
  pause
  exit /b 1
)
set "runtime=node"
if exist .verify\python-dir.txt set /p pythonDir=<.verify\python-dir.txt
if defined pythonDir set "PATH=%pythonDir%;%PATH%"
if exist .verify\node-path.txt set /p runtime=<.verify\node-path.txt
"%runtime%" node_modules\vite\bin\vite.js preview --host 127.0.0.1 --port 48242 --strictPort --open --bypass-lock
if errorlevel 1 pause
