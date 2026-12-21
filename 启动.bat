@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title 废弃船坞 · 一键启动

set "PORT=5174"
set "URL=http://localhost:%PORT%/"

where node >nul 2>nul
if errorlevel 1 (
    echo.
    echo   [错误] 没有找到 Node.js。
    echo   请先安装 Node.js ^(https://nodejs.org/^) 后再运行本脚本。
    echo.
    pause
    exit /b 1
)

if not exist "node_modules\three\package.json" (
    echo   首次运行，正在安装依赖 ^(npm install^) ...
    call npm install
    if errorlevel 1 (
        echo.
        echo   [错误] 依赖安装失败，请检查网络后重试。
        echo.
        pause
        exit /b 1
    )
)

netstat -ano | findstr /r /c:":%PORT% .*LISTENING" >nul
if not errorlevel 1 (
    echo   服务已在运行，直接打开页面。
) else (
    echo   正在启动本地服务 ^(端口 %PORT%^) ...
    start "废弃船坞 · 本地服务" cmd /k node serve.mjs
    ping -n 3 127.0.0.1 >nul
)

start "" "%URL%"
exit /b 0
