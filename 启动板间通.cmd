@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0"
where.exe node.exe >nul 2>&1
if errorlevel 1 (
  echo BoardLink requires Node.js 22 or later. Visit https://nodejs.org/
  pause
  popd
  exit /b 1
)
node.exe bin\desktop.mjs %*
if errorlevel 1 pause
popd
endlocal
