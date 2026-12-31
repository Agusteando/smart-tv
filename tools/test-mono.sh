#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
mkdir -p dist
compile_sala() {
    mcs -sdk:4.7.2 -warnaserror -nowarn:1702 -langversion:5 -optimize+ \
      -r:System.IO.Compression -r:System.IO.Compression.FileSystem \
      -r:System.Management -r:System.Windows.Forms -r:System.Drawing "$@" src/*.cs
}
compile_sala -main:Tests -out:"$out/tests.exe" tests/Tests.cs
mono "$out/tests.exe"
compile_sala -main:LaunchTests -out:"$out/launch.exe" tests/LaunchTests.cs
mono "$out/launch.exe" "$(command -v node)"
python3 tools/manifest.py "$out/sala.res"
compile_sala -target:winexe -win32res:"$out/sala.res" -out:dist/SalaTV-Setup.exe
