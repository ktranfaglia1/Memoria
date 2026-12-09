@echo off
rem Keeps the Memoria agent connected to the site (live mode) and appends its
rem output to a log file. Task Scheduler starts this at startup and restarts it
rem if it stops (see apps/agent/README.md).
cd /d "%~dp0.."
if not exist "%LOCALAPPDATA%\Memoria" mkdir "%LOCALAPPDATA%\Memoria"
node src\live.ts >> "%LOCALAPPDATA%\Memoria\agent.log" 2>&1
