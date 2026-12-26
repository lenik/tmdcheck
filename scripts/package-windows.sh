#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Build the portable Windows desktop application and command-line utility.
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
SOURCE_ROOT=${TMDCHECK_SRCDIR:-$ROOT}
BUILD_ROOT=${1:?build directory}
STAGE=${2:?staging directory}
OUTDIR=${3:?output directory}
NAME=${4:-tmdcheck}
VERSION=${5:?version}

mkdir -p "$BUILD_ROOT" "$OUTDIR"
BUILD_ROOT=$(cd "$BUILD_ROOT" && pwd)
OUTDIR=$(cd "$OUTDIR" && pwd)

# shellcheck source=tauri-build-env.sh
. "$SOURCE_ROOT/scripts/tauri-build-env.sh"
tmdcheck_prepare_build_env
tmdcheck_select_target windows x86_64

rm -rf "$STAGE"
mkdir -p "$STAGE/bin"

bash "$SOURCE_ROOT/scripts/build-gui.sh" "$BUILD_ROOT" "$SOURCE_ROOT" "$STAGE/bin/$NAME.exe" release windows x86_64
bash "$SOURCE_ROOT/scripts/build-cli.sh" "$BUILD_ROOT" "$SOURCE_ROOT" "$STAGE/bin/tmd.exe" release windows x86_64

BIN_DIR="$TMDCHECK_BIN_DIR/${TMDCHECK_PROFILE:-release}"
if [ -f "$BIN_DIR/WebView2Loader.dll" ]; then
  cp "$BIN_DIR/WebView2Loader.dll" "$STAGE/bin/"
fi

# Bundle any non-system MinGW runtime libraries required by the executables.
OBJDUMP=""
case "$TMDCHECK_RUST_TARGET" in
  x86_64-pc-windows-gnu)
    if command -v x86_64-w64-mingw32-objdump >/dev/null 2>&1; then
      OBJDUMP=x86_64-w64-mingw32-objdump
    elif command -v objdump >/dev/null 2>&1; then
      OBJDUMP=objdump
    fi
    ;;
esac
if [ -n "$OBJDUMP" ]; then
  for exe in "$STAGE/bin/"*.exe; do
    while read -r dll; do
      [ -n "$dll" ] || continue
      case "$(printf '%s' "$dll" | tr '[:upper:]' '[:lower:]')" in
        libgcc_s_*.dll|libstdc++-6.dll|libwinpthread-1.dll)
          found=""
          for compiler in x86_64-w64-mingw32-gcc gcc; do
            if command -v "$compiler" >/dev/null 2>&1; then
              candidate=$("$compiler" "-print-file-name=$dll")
              if [ -f "$candidate" ]; then found=$candidate; break; fi
            fi
          done
          if [ -z "$found" ]; then
            echo "package-windows: cannot find runtime library $dll" >&2
            exit 1
          fi
          cp "$found" "$STAGE/bin/$dll"
          ;;
        webview2loader.dll)
          if [ ! -f "$STAGE/bin/WebView2Loader.dll" ]; then
            found=$(find "$TMDCHECK_CARGO_TARGET/$TMDCHECK_RUST_TARGET" -type f -path '*webview2-com-sys*' -name WebView2Loader.dll -path '*x64*' | head -n1)
            if [ -z "$found" ]; then
              echo "package-windows: cannot find WebView2Loader.dll" >&2
              exit 1
            fi
            cp "$found" "$STAGE/bin/WebView2Loader.dll"
          fi
          ;;
      esac
    done < <("$OBJDUMP" -p "$exe" | sed -n 's/^[[:space:]]*DLL Name:[[:space:]]*//p' | tr -d '\r')
  done
fi

cp "$SOURCE_ROOT/LICENSE" "$STAGE/"
cp "$SOURCE_ROOT/README.md" "$SOURCE_ROOT/README-zh_CN.md" "$STAGE/"
mkdir -p "$STAGE/docs"
cp -a "$SOURCE_ROOT/docs/screenshots" "$STAGE/docs/"
cp -a "$SOURCE_ROOT/demo" "$STAGE/bin/demo"
cp -a "$SOURCE_ROOT/data/gravatar" "$STAGE/bin/gravatar"

cat > "$STAGE/WINDOWS.txt" <<'TXT'
TMDCheck for Windows (64-bit)

Run bin\tmdcheck.exe to start the desktop application.
Run bin\tmd.exe --help to use the command-line utility.
Run bin\tmdcheck.exe --panel to show the desktop panel.

The desktop application requires Microsoft Edge WebView2 Runtime,
which is included with Windows 11.
Configuration is stored in %USERPROFILE%\.config\tmdcheck.
TXT

# Verify the PE signature and machine type before publishing any artifact.
verify_pe() {
  local f=$1
  local magic pe machine
  magic=$(od -An -tx1 -N2 "$f" | tr -d ' \n')
  local offset
  offset=$(od -An -tu4 -j60 -N4 "$f" | tr -d ' \n')
  pe=$(od -An -tx1 -j"$offset" -N4 "$f" | tr -d ' \n')
  machine=$(od -An -tx1 -j"$((offset + 4))" -N2 "$f" | tr -d ' \n')
  local expected=6486
  case "$TMDCHECK_RUST_TARGET" in
    i686-*) expected=4c01 ;;
    aarch64-*) expected=64aa ;;
  esac
  if [ "$magic" != 4d5a ] || [ "$pe" != 50450000 ] || [ "$machine" != "$expected" ]; then
    echo "package-windows: invalid Windows executable: $f" >&2
    exit 1
  fi
}
verify_pe "$STAGE/bin/$NAME.exe"
verify_pe "$STAGE/bin/tmd.exe"

ARTIFACT="$OUTDIR/${NAME}_mingw-${VERSION}.exe"
CLI_ARTIFACT="$OUTDIR/tmd_mingw-${VERSION}.exe"
ZIP_ARTIFACT="$OUTDIR/${NAME}_mingw-${VERSION}-portable.zip"
cp "$STAGE/bin/$NAME.exe" "$ARTIFACT"
cp "$STAGE/bin/tmd.exe" "$CLI_ARTIFACT"
rm -f "$ZIP_ARTIFACT"

if command -v zip >/dev/null 2>&1; then
  (cd "$STAGE" && zip -q -r -9 "$ZIP_ARTIFACT" .)
elif command -v python3 >/dev/null 2>&1 || command -v python >/dev/null 2>&1; then
  PY=$(command -v python3 || command -v python)
  "$PY" - "$STAGE" "$ZIP_ARTIFACT" <<'PY'
import os, sys, zipfile
stage, output = sys.argv[1:]
with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as z:
    for base, dirs, files in os.walk(stage):
        dirs.sort()
        for name in sorted(files):
            path = os.path.join(base, name)
            z.write(path, os.path.relpath(path, stage))
PY
elif command -v 7z >/dev/null 2>&1; then
  (cd "$STAGE" && 7z a -tzip "$ZIP_ARTIFACT" . >/dev/null)
else
  echo "package-windows: zip, python, or 7z is required" >&2
  exit 1
fi

printf '%s\n' "$ARTIFACT" "$CLI_ARTIFACT" "$ZIP_ARTIFACT"
