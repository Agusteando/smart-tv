@echo off
setlocal
cd /d "%~dp0"
set "CSC=%SystemRoot%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if not exist "%CSC%" set "CSC=%SystemRoot%\Microsoft.NET\Framework\v4.0.30319\csc.exe"
if not exist "%CSC%" (echo .NET Framework compiler required. & exit /b 1)
if not exist dist mkdir dist
set "FLAGS=/nologo /optimize+ /codepage:65001 /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll /r:System.Management.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll"
"%CSC%" %FLAGS% /target:winexe /win32manifest:src\app.manifest /out:dist\SalaTV-Setup.exe src\*.cs || exit /b 1
if /i not "%~1"=="test" exit /b 0
"%CSC%" %FLAGS% /target:exe /main:Tests /out:dist\Tests.exe src\*.cs tests\Tests.cs || exit /b 1
dist\Tests.exe || exit /b 1
"%CSC%" %FLAGS% /target:exe /main:LaunchTests /out:dist\LaunchTests.exe src\*.cs tests\LaunchTests.cs || exit /b 1
set "NODE="
for /f "delims=" %%i in ('where node.exe 2^>nul') do if not defined NODE set "NODE=%%i"
if not defined NODE (echo Install Node.js to run launch tests. & exit /b 1)
dist\LaunchTests.exe "%NODE%" || exit /b 1
