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

hash_paths() {
  local root=$1
  shift
  (
    cd "$root"
    find "$@" -type f 2>/dev/null | LC_ALL=C sort | while IFS= read -r f; do
      sha256sum "$f"
    done | sha256sum | awk '{print $1}'
  )
}

WEB_STAMP_FILE="$BUILD_ROOT/.web-dist.stamp"
BUILD_STAMP_FILE="$BUILD_ROOT/.tmdcheck-build.stamp"
NPM_STAMP_FILE="$WEB/node_modules/.tmdcheck-npm.stamp"

WEB_HASH=$(hash_paths "$WEB" index.html package.json package-lock.json tsconfig.json vite.config.ts src)
TAURI_HASH=$(hash_paths "$TAURI" Cargo.toml Cargo.lock build.rs tauri.conf.json capabilities icons src)
ALL_HASH="${WEB_HASH}:${TAURI_HASH}"

if [ -x "$OUT" ] && [ -f "$BUILD_STAMP_FILE" ] && [ "$(cat "$BUILD_STAMP_FILE")" = "$ALL_HASH" ]; then
  echo "build-gui: up to date ($OUT)"
  exit 0
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "build-gui: npm not found" >&2
  exit 1
fi
if ! command -v cargo >/dev/null 2>&1; then
  echo "build-gui: cargo not found" >&2
  exit 1
fi

if [ ! -f "$WEB/dist/index.html" ] || [ ! -f "$WEB_STAMP_FILE" ] || [ "$(cat "$WEB_STAMP_FILE")" != "$WEB_HASH" ]; then
  (
    cd "$WEB"
    NPM_HASH=$(hash_paths "$WEB" package.json package-lock.json)
    if [ ! -d node_modules ] || [ ! -f "$NPM_STAMP_FILE" ] || [ "$(cat "$NPM_STAMP_FILE")" != "$NPM_HASH" ]; then
      if [ -f package-lock.json ]; then
        npm ci --no-audit --no-fund
      else
        npm install --no-audit --no-fund
      fi
      if [ -f node_modules/esbuild/install.js ]; then
        node node_modules/esbuild/install.js
      fi
      printf '%s\n' "$NPM_HASH" > "$NPM_STAMP_FILE"
    fi
    npm run build
  )
  mkdir -p "$BUILD_ROOT"
  printf '%s\n' "$WEB_HASH" > "$WEB_STAMP_FILE"
fi

if [ ! -f "$WEB/dist/index.html" ]; then
  echo "build-gui: frontend dist missing" >&2
  exit 1
fi

if [ "$(uname -s)" = "Linux" ] && [[ "${RUSTFLAGS:-}" != *"fuse-ld="* ]]; then
  if command -v mold >/dev/null 2>&1; then
    export RUSTFLAGS="${RUSTFLAGS:+${RUSTFLAGS} }-C link-arg=-fuse-ld=mold"
  elif command -v ld.lld >/dev/null 2>&1; then
    export RUSTFLAGS="${RUSTFLAGS:+${RUSTFLAGS} }-C link-arg=-fuse-ld=lld"
  fi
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
printf '%s\n' "$ALL_HASH" > "$BUILD_STAMP_FILE"
echo "build-gui: wrote $OUT"
