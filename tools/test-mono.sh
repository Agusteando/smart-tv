#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ "$#" -lt 1 ]; then echo "Supply the trusted original 2.10.1 ZIP" >&2; exit 1; fi
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
compile_sala() {
    mcs -sdk:4.7.2 -warnaserror -nowarn:1702 -langversion:5 -optimize+ \
      -r:System.IO.Compression -r:System.IO.Compression.FileSystem \
      -r:System.Windows.Forms -r:System.Drawing "$@" src/*.cs
}
python3 tools/bundle.py "$@"
python3 tools/manifest.py "$out/sala.res"
compile_sala -target:winexe -win32res:"$out/sala.res" -out:dist/SalaTV.exe \
    -resource:dist/SalaTV.zip,SalaTV.zip -resource:dist/Node.zip,Node.zip
for test in Tests ArchiveTests LaunchTests BundleTests; do
    compile_sala -main:"$test" -out:"$out/$test.exe" "tests/$test.cs"
done
mono "$out/Tests.exe"
mono "$out/ArchiveTests.exe" "$1"
mono "$out/LaunchTests.exe" "$(command -v node)"
mono "$out/BundleTests.exe" dist/SalaTV.exe "$out/install" > "$out/result"
cat "$out/result"
node tests/smoke.cjs "$(sed -n 's/^INSTALL=//p' "$out/result")"
(cd bridge && node --test test.cjs *.test.cjs)
