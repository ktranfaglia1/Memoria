@echo off
rem Test restore: restores a few backed-up photos to a temporary folder,
rem checks them, and has restic re-read part of the backup's data.
cd /d "%~dp0.."
echo Memoria test restore: this takes a few minutes.
echo.
node src\backup-cli.ts --verify
echo.
pause
