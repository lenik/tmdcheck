#!/usr/bin/env bash
# Build the Tauri frontend + release binary.
# Usage: build-gui.sh <build-root> <source-root> [output-binary]
set -euo pipefail

BUILD_ROOT=${1:?build root}
SOURCE_ROOT=${2:?source root}
OUT=${3:-"$BUILD_ROOT/tmdcheck"}

export http_proxy="${http_proxy:-http://localhost:8118}"
export https_proxy="${https_proxy:-http://localhost:8118}"
export HTTP_PROXY="${HTTP_PROXY:-$http_proxy}"
export HTTPS_PROXY="${HTTPS_PROXY:-$https_proxy}"
unset CARGO_TARGET_DIR
# A compiler cache daemon can inherit the build pipe and leave ninja waiting.
unset RUSTC_WRAPPER
unset CARGO_BUILD_RUSTC_WRAPPER

WEB="$SOURCE_ROOT/web"
TAURI="$SOURCE_ROOT/src-tauri"
TARGET="$BUILD_ROOT/cargo-target"

if ! command -v npm >/dev/null 2>&1; then
  echo "build-gui: npm not found" >&2
  exit 1
fi
if ! command -v cargo >/dev/null 2>&1; then
  echo "build-gui: cargo not found" >&2
  exit 1
fi

(
  cd "$WEB"
  if [ -f package-lock.json ]; then
    npm ci --no-audit --no-fund
  else
    npm install --no-audit --no-fund
  fi
  if [ -f node_modules/esbuild/install.js ]; then
    node node_modules/esbuild/install.js
  fi
  npm run build
)

if [ ! -f "$WEB/dist/index.html" ]; then
  echo "build-gui: frontend dist missing" >&2
  exit 1
fi

(
  cd "$TAURI"
  if [ -f Cargo.lock ]; then
    cargo build --release --locked --target-dir "$TARGET"
  else
    cargo build --release --target-dir "$TARGET"
  fi
)

BIN="$TARGET/release/tmdcheck"
if [ ! -x "$BIN" ]; then
  echo "build-gui: missing $BIN" >&2
  exit 1
fi

install -d "$(dirname "$OUT")"
install -m755 "$BIN" "$OUT.tmp"
mv -f "$OUT.tmp" "$OUT"
echo "build-gui: wrote $OUT"
