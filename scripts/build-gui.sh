#!/usr/bin/env bash
# Build the Tauri frontend + release binary.
# Usage: build-gui.sh <build-root> <source-root> [output-binary]
set -euo pipefail

BUILD_ROOT=${1:?build root}
SOURCE_ROOT=${2:?source root}
OUT=${3:-"$BUILD_ROOT/tmdcheck"}
BUILD_TYPE=${4:-"release"}

# Use the local development proxy only when it is running. CI runners and
# packaging containers normally connect directly.
default_proxy=""
if [ -z "${http_proxy:-${HTTP_PROXY:-}}" ] || [ -z "${https_proxy:-${HTTPS_PROXY:-}}" ]; then
  if (exec 3<>/dev/tcp/127.0.0.1/8118) 2>/dev/null; then
    default_proxy=http://localhost:8118
  fi
fi
build_http_proxy="${http_proxy:-${HTTP_PROXY:-$default_proxy}}"
build_https_proxy="${https_proxy:-${HTTPS_PROXY:-$default_proxy}}"
if [ -n "$build_http_proxy" ]; then
  export http_proxy="$build_http_proxy" HTTP_PROXY="${HTTP_PROXY:-$build_http_proxy}"
fi
if [ -n "$build_https_proxy" ]; then
  export https_proxy="$build_https_proxy" HTTPS_PROXY="${HTTPS_PROXY:-$build_https_proxy}"
fi

SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=tauri-build-env.sh
. "$SCRIPT_DIR/tauri-build-env.sh"
tmdcheck_prepare_build_env
tmdcheck_select_target "${5:-}" "${6:-}"

WEB="$SOURCE_ROOT/web"
TAURI="$SOURCE_ROOT/src-tauri"
TARGET="$TMDCHECK_CARGO_TARGET"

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

WEB_STAMP_FILE="$WEB/dist/.tmdcheck-web.stamp"
PNPM_STAMP_FILE="$WEB/node_modules/.tmdcheck-pnpm.stamp"
WEB_DIST_CACHE="$TMDCHECK_CACHE_DIR/web-dist"

PROFILE="${TMDCHECK_PROFILE:-}"
if [ -z "$PROFILE" ]; then
  if [ "$BUILD_TYPE" = "debug" ] && [ -z "${DEB_BUILD_ARCH:-}" ] && [ -z "${RPM_BUILD_ROOT:-}" ]; then
    PROFILE="quick"
  else
    PROFILE="release"
  fi
fi
BUILD_STAMP_FILE="$TMDCHECK_CACHE_DIR/.tmdcheck-build.${PROFILE}.stamp"

WEB_HASH=$(hash_paths "$WEB" index.html package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json vite.config.ts src)
WEB_HASH="${WEB_HASH}:$(hash_paths "$SOURCE_ROOT" packages/tmd-core/package.json packages/tmd-core/src)"
TAURI_HASH=$(hash_paths "$TAURI" Cargo.toml Cargo.lock build.rs tauri.conf.json capabilities icons src)
TAURI_HASH="${TAURI_HASH}:$(hash_paths "$SOURCE_ROOT" crates/tmd-core/Cargo.toml crates/tmd-core/src)"
VERSION_HASH=$(hash_paths "$SOURCE_ROOT" VERSION)
FLAGS_HASH=$(tmdcheck_flags_hash)
ALL_HASH="${PROFILE}:${WEB_HASH}:${TAURI_HASH}:${VERSION_HASH}:${FLAGS_HASH}"
if [ -n "$TMDCHECK_RUST_TARGET" ]; then
  ALL_HASH="${ALL_HASH}:${TMDCHECK_RUST_TARGET}"
  BUILD_STAMP_FILE="$TMDCHECK_CACHE_DIR/.tmdcheck-build.${TMDCHECK_RUST_TARGET}.${PROFILE}.stamp"
fi

install_out() {
  local bin=$1
  mkdir -p "$BUILD_ROOT"
  install -d "$(dirname "$OUT")"
  if [ -x "$OUT" ] && cmp -s "$bin" "$OUT"; then
    return 0
  fi
  install -m755 "$bin" "$OUT.tmp"
  mv -f "$OUT.tmp" "$OUT"
}

sync_tree() {
  local src=$1 dest=$2
  mkdir -p "$dest"
  if command -v rsync >/dev/null 2>&1; then
    rsync -a --delete "$src"/ "$dest"/
  else
    rm -rf "$dest"
    mkdir -p "$dest"
    cp -a "$src"/. "$dest"/
  fi
}

web_dist_current() {
  [ -f "$WEB/dist/index.html" ] && [ -f "$WEB_STAMP_FILE" ] && [ "$(cat "$WEB_STAMP_FILE")" = "$WEB_HASH" ]
}

restore_web_dist() {
  local cache_stamp="$WEB_DIST_CACHE/.tmdcheck-web.stamp"
  if [ -f "$WEB_DIST_CACHE/index.html" ] && [ -f "$cache_stamp" ] && [ "$(cat "$cache_stamp")" = "$WEB_HASH" ]; then
    sync_tree "$WEB_DIST_CACHE" "$WEB/dist"
    printf '%s\n' "$WEB_HASH" > "$WEB_STAMP_FILE"
    return 0
  fi
  return 1
}

save_web_dist() {
  if [ -f "$WEB/dist/index.html" ]; then
    sync_tree "$WEB/dist" "$WEB_DIST_CACHE"
    printf '%s\n' "$WEB_HASH" > "$WEB_DIST_CACHE/.tmdcheck-web.stamp"
  fi
}

if ! web_dist_current; then
  if restore_web_dist; then
    echo "build-gui: restored frontend dist from cache"
  else
    if ! command -v pnpm >/dev/null 2>&1; then
      echo "build-gui: pnpm not found" >&2
      exit 1
    fi
    (
      cd "$WEB"
      PNPM_HASH=$(hash_paths "$WEB" package.json pnpm-lock.yaml pnpm-workspace.yaml)
      if [ ! -d node_modules ] || [ ! -f "$PNPM_STAMP_FILE" ] || [ "$(cat "$PNPM_STAMP_FILE")" != "$PNPM_HASH" ]; then
        if [ -f pnpm-lock.yaml ]; then
          pnpm install --frozen-lockfile --offline 2>/dev/null ||
            pnpm install --frozen-lockfile --registry=https://registry.npmmirror.com ||
            pnpm install --frozen-lockfile
        else
          pnpm install --registry=https://registry.npmmirror.com || pnpm install
        fi
        if [ -f node_modules/esbuild/install.js ]; then
          node node_modules/esbuild/install.js
        fi
        printf '%s\n' "$PNPM_HASH" > "$PNPM_STAMP_FILE"
      fi
      pnpm run build
    )
    mkdir -p "$WEB/dist"
    printf '%s\n' "$WEB_HASH" > "$WEB_STAMP_FILE"
    save_web_dist
  fi
elif [ ! -f "$WEB_DIST_CACHE/index.html" ] || [ ! -f "$WEB_DIST_CACHE/.tmdcheck-web.stamp" ] || [ "$(cat "$WEB_DIST_CACHE/.tmdcheck-web.stamp")" != "$WEB_HASH" ]; then
  save_web_dist
fi

if [ ! -f "$WEB/dist/index.html" ]; then
  echo "build-gui: frontend dist missing" >&2
  exit 1
fi

BIN="$TMDCHECK_BIN_DIR/$PROFILE/tmdcheck$TMDCHECK_EXE_SUFFIX"
if [ -x "$BIN" ] && [ -f "$BUILD_STAMP_FILE" ] && [ "$(cat "$BUILD_STAMP_FILE")" = "$ALL_HASH" ]; then
  tmdcheck_verify_windows_binary "$BIN"
  install_out "$BIN"
  echo "build-gui: up to date ($OUT)"
  exit 0
fi

if ! command -v cargo >/dev/null 2>&1; then
  echo "build-gui: cargo not found" >&2
  exit 1
fi

(
  cd "$TAURI"
  CARGO_ARGS=(--profile "$PROFILE" --target-dir "$TARGET")
  if [ -f Cargo.lock ]; then
    CARGO_ARGS=(--locked "${CARGO_ARGS[@]}")
  fi
  if [ -n "$TMDCHECK_RUST_TARGET" ]; then
    CARGO_ARGS+=(--target "$TMDCHECK_RUST_TARGET" --bin tmdcheck)
  fi
  cargo build "${CARGO_ARGS[@]}"
)

if [ ! -x "$BIN" ]; then
  echo "build-gui: missing $BIN" >&2
  exit 1
fi
tmdcheck_verify_windows_binary "$BIN"

install_out "$BIN"
printf '%s\n' "$ALL_HASH" > "$BUILD_STAMP_FILE"
echo "build-gui: wrote $OUT"
