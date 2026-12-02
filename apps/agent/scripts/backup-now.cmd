@echo off
rem Backs up the photo library to the WD drive (restic), then waits so the
rem window can be read. Make a desktop shortcut to this file.
cd /d "%~dp0.."
echo Memoria backup: keep this window open until it says "backup done".
echo.
node src\backup-cli.ts
echo.
pause
