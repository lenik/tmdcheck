#!/usr/bin/env bash
# Build the standalone tmd command-line utility.
# Usage: build-cli.sh <build-root> <source-root> [output-binary] [build-type]
set -euo pipefail

BUILD_ROOT=${1:?build root}
SOURCE_ROOT=${2:?source root}
OUT=${3:-"$BUILD_ROOT/tmd"}
BUILD_TYPE=${4:-"release"}

SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=tauri-build-env.sh
. "$SCRIPT_DIR/tauri-build-env.sh"
tmdcheck_prepare_build_env
tmdcheck_select_target "${5:-}" "${6:-}"

PROFILE="${TMDCHECK_PROFILE:-}"
if [ -z "$PROFILE" ]; then
  if [ "$BUILD_TYPE" = "debug" ] && [ -z "${DEB_BUILD_ARCH:-}" ] && [ -z "${RPM_BUILD_ROOT:-}" ]; then
    PROFILE="quick"
  else
    PROFILE="release"
  fi
fi

CARGO_ARGS=(build --locked --profile "$PROFILE"
  --manifest-path "$SOURCE_ROOT/crates/tmd-cli/Cargo.toml"
  --target-dir "$TMDCHECK_CARGO_TARGET" --bin tmd)
if [ -n "$TMDCHECK_RUST_TARGET" ]; then
  CARGO_ARGS+=(--target "$TMDCHECK_RUST_TARGET")
fi
cargo "${CARGO_ARGS[@]}"

BIN="$TMDCHECK_BIN_DIR/$PROFILE/tmd$TMDCHECK_EXE_SUFFIX"
if [ -z "$TMDCHECK_RUST_TARGET" ] && [ -f "$BIN.exe" ]; then
  BIN="$BIN.exe"
fi
tmdcheck_verify_windows_binary "$BIN"
install -d "$(dirname "$OUT")"
if [ -x "$OUT" ] && cmp -s "$BIN" "$OUT"; then
  exit 0
fi
install -m755 "$BIN" "$OUT.tmp"
mv -f "$OUT.tmp" "$OUT"
