#!/usr/bin/env bash
# Build the Tauri frontend + release binary.
# Usage: build-gui.sh <build-root> <source-root> [output-binary]
set -euo pipefail

BUILD_ROOT=${1:?build root}
SOURCE_ROOT=${2:?source root}
OUT=${3:-"$BUILD_ROOT/tmdcheck"}
BUILD_TYPE=${4:-"release"}

export http_proxy="${http_proxy:-http://localhost:8118}"
export https_proxy="${https_proxy:-http://localhost:8118}"
export HTTP_PROXY="${HTTP_PROXY:-$http_proxy}"
export HTTPS_PROXY="${HTTPS_PROXY:-$https_proxy}"

# Reuse the real user's Cargo registry/target and sccache even when debhelper
# overrides HOME to a temporary directory or debuild strips env vars.
REAL_HOME="${HOME:-}"
if [ -z "$REAL_HOME" ] || [ ! -d "$REAL_HOME/.cargo" ]; then
  PASSWD_HOME="$(getent passwd "$(id -un)" 2>/dev/null | cut -d: -f6 || true)"
  if [ -n "$PASSWD_HOME" ] && [ -d "$PASSWD_HOME/.cargo" ]; then
    REAL_HOME="$PASSWD_HOME"
  fi
fi

if [ -z "${CARGO_HOME:-}" ] && [ -n "$REAL_HOME" ] && [ -d "$REAL_HOME/.cargo" ] && [ -w "$REAL_HOME/.cargo" ]; then
  export CARGO_HOME="$REAL_HOME/.cargo"
fi

for p in "$REAL_HOME/.local/share/pnpm/bin" "$REAL_HOME/.local/bin" "$REAL_HOME/.local/share/pnpm"; do
  if [ -d "$p" ] && [[ ":$PATH:" != *":$p:"* ]]; then
    export PATH="$PATH:$p"
  fi
done

WEB="$SOURCE_ROOT/web"
TAURI="$SOURCE_ROOT/src-tauri"
if [ -n "${CARGO_TARGET_DIR:-}" ] && { [ -w "$CARGO_TARGET_DIR" ] || { [ ! -e "$CARGO_TARGET_DIR" ] && [ -w "$(dirname "$CARGO_TARGET_DIR")" ]; }; }; then
  TARGET="$CARGO_TARGET_DIR"
elif [ -n "$REAL_HOME" ] && [ -d "$REAL_HOME/.cargo/target" ] && [ -w "$REAL_HOME/.cargo/target" ]; then
  TARGET="$REAL_HOME/.cargo/target"
else
  TARGET="$BUILD_ROOT/cargo-target"
fi

if [ -z "${RUSTC_WRAPPER:-}" ] && [ -z "${CARGO_BUILD_RUSTC_WRAPPER:-}" ]; then
  if [ -n "$REAL_HOME" ] && [ -x "$REAL_HOME/.cargo/bin/sccache" ]; then
    export RUSTC_WRAPPER="$REAL_HOME/.cargo/bin/sccache"
  elif command -v sccache >/dev/null 2>&1; then
    export RUSTC_WRAPPER="$(command -v sccache)"
  fi
fi
WRAPPER="${RUSTC_WRAPPER:-${CARGO_BUILD_RUSTC_WRAPPER:-}}"
if [[ "$WRAPPER" == *sccache* ]]; then
  if [ -z "${SCCACHE_DIR:-}" ] && [ -n "$REAL_HOME" ] && [ -d "$REAL_HOME/.cache" ] && [ -w "$REAL_HOME/.cache" ]; then
    export SCCACHE_DIR="$REAL_HOME/.cache/sccache"
  fi
  # Pre-start sccache with all FDs >= 3 closed so it cannot inherit ninja's
  # job/output pipe and leave ninja waiting after cargo exits.
  if command -v python3 >/dev/null 2>&1; then
    python3 -c 'import subprocess, sys; subprocess.run([sys.argv[1], "--start-server"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True)' "$WRAPPER" || true
  else
    (
      for fd in /proc/self/fd/*; do
        fd="${fd##*/}"
        case "$fd" in 0|1|2) ;; *) eval "exec ${fd}>&-" 2>/dev/null || true ;; esac
      done
      exec "$WRAPPER" --start-server </dev/null >/dev/null 2>&1
    ) || true
  fi
fi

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
PNPM_STAMP_FILE="$WEB/node_modules/.tmdcheck-pnpm.stamp"

PROFILE="${TMDCHECK_PROFILE:-}"
if [ -z "$PROFILE" ]; then
  if [ "$BUILD_TYPE" = "debug" ] && [ -z "${DEB_BUILD_ARCH:-}" ] && [ -z "${RPM_BUILD_ROOT:-}" ]; then
    PROFILE="quick"
  else
    PROFILE="release"
  fi
fi

WEB_HASH=$(hash_paths "$WEB" index.html package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json vite.config.ts src)
TAURI_HASH=$(hash_paths "$TAURI" Cargo.toml Cargo.lock build.rs tauri.conf.json capabilities icons src)
ALL_HASH="${PROFILE}:${WEB_HASH}:${TAURI_HASH}"

if [ -x "$OUT" ] && [ -f "$BUILD_STAMP_FILE" ] && [ "$(cat "$BUILD_STAMP_FILE")" = "$ALL_HASH" ]; then
  echo "build-gui: up to date ($OUT)"
  exit 0
fi

if ! command -v pnpm >/dev/null 2>&1; then
  echo "build-gui: pnpm not found" >&2
  exit 1
fi
if ! command -v cargo >/dev/null 2>&1; then
  echo "build-gui: cargo not found" >&2
  exit 1
fi

if [ ! -f "$WEB/dist/index.html" ] || [ ! -f "$WEB_STAMP_FILE" ] || [ "$(cat "$WEB_STAMP_FILE")" != "$WEB_HASH" ]; then
  (
    cd "$WEB"
    PNPM_HASH=$(hash_paths "$WEB" package.json pnpm-lock.yaml pnpm-workspace.yaml)
    if [ ! -d node_modules ] || [ ! -f "$PNPM_STAMP_FILE" ] || [ "$(cat "$PNPM_STAMP_FILE")" != "$PNPM_HASH" ]; then
      if [ -f pnpm-lock.yaml ]; then
        pnpm install --frozen-lockfile --offline 2>/dev/null || pnpm install --frozen-lockfile
      else
        pnpm install
      fi
      if [ -f node_modules/esbuild/install.js ]; then
        node node_modules/esbuild/install.js
      fi
      printf '%s\n' "$PNPM_HASH" > "$PNPM_STAMP_FILE"
    fi
    pnpm run build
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
  CARGO_ARGS=(--profile "$PROFILE" --target-dir "$TARGET")
  if [ -f Cargo.lock ]; then
    CARGO_ARGS=(--locked "${CARGO_ARGS[@]}")
  fi
  cargo build "${CARGO_ARGS[@]}"
)

BIN="$TARGET/$PROFILE/tmdcheck"
if [ ! -x "$BIN" ]; then
  echo "build-gui: missing $BIN" >&2
  exit 1
fi

install -d "$(dirname "$OUT")"
install -m755 "$BIN" "$OUT.tmp"
mv -f "$OUT.tmp" "$OUT"
printf '%s\n' "$ALL_HASH" > "$BUILD_STAMP_FILE"
echo "build-gui: wrote $OUT"
