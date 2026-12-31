@echo off
setlocal
cd /d "%~dp0"
if "%~1"=="" (echo Supply a trusted original Sala TV 2.10.1 ZIP as the build input. & exit /b 1)
set "CSC=%SystemRoot%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if not exist "%CSC%" set "CSC=%SystemRoot%\Microsoft.NET\Framework\v4.0.30319\csc.exe"
if not exist "%CSC%" (echo .NET Framework compiler required. & exit /b 1)
py -3 tools\bundle.py "%~f1" || exit /b 1
set "FLAGS=/nologo /optimize+ /codepage:65001 /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll"
"%CSC%" %FLAGS% /target:winexe /win32manifest:src\app.manifest /resource:dist\SalaTV.zip,SalaTV.zip /resource:dist\Node.zip,Node.zip /out:dist\SalaTV.exe src\*.cs || exit /b 1
if /i not "%~2"=="test" exit /b 0
for %%T in (Tests ArchiveTests BundleTests LaunchTests) do (
 "%CSC%" %FLAGS% /target:exe /main:%%T /out:dist\%%T.exe src\*.cs tests\%%T.cs || exit /b 1
)
dist\Tests.exe || exit /b 1
dist\ArchiveTests.exe "%~f1" || exit /b 1
set "WORK=%TEMP%\SalaTV-Test-%RANDOM%-%RANDOM%"
mkdir "%WORK%" || exit /b 1
dist\BundleTests.exe dist\SalaTV.exe "%WORK%" || exit /b 1
for /d %%D in ("%WORK%\*") do set "NODE=%%~fD\node.exe"
dist\LaunchTests.exe "%NODE%" || exit /b 1
pushd bridge
"%NODE%" --test test.cjs *.test.cjs || (popd & exit /b 1)
popd
rmdir /s /q "%WORK%"
