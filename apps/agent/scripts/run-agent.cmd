@echo off
rem Runs one Memoria sync pass and appends its output to a log file.
rem Task Scheduler runs this at startup, on wake from sleep, and on demand
rem (see apps/agent/README.md).
cd /d "%~dp0.."
if not exist "%LOCALAPPDATA%\Memoria" mkdir "%LOCALAPPDATA%\Memoria"
node src\index.ts >> "%LOCALAPPDATA%\Memoria\agent.log" 2>&1
