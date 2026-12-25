# Shared Cargo/pnpm/sccache environment for local, Debian, and RPM GUI builds.
# Source from bash; do not execute directly.
# Expects SOURCE_ROOT and optionally BUILD_ROOT to be set.

tmdcheck_login() {
  local login cand
  login="$(id -un 2>/dev/null || true)"
  # fakeroot reports uid 0 while USER/LOGNAME stay the real packager.
  if [ "$login" = root ] || [ "$(id -u 2>/dev/null || echo 1)" = 0 ]; then
    for cand in "${SUDO_USER:-}" "${LOGNAME:-}" "${USER:-}"; do
      if [ -n "$cand" ] && [ "$cand" != root ]; then
        printf '%s\n' "$cand"
        return
      fi
    done
  fi
  printf '%s\n' "$login"
}

tmdcheck_passwd_home() {
  getent passwd "$(tmdcheck_login)" 2>/dev/null | cut -d: -f6 || true
}

tmdcheck_real_home() {
  local home="${HOME:-}"
  local passwd_home
  passwd_home="$(tmdcheck_passwd_home)"
  if [ -n "$home" ] && [ -d "$home/.cargo" ]; then
    printf '%s\n' "$home"
    return
  fi
  if [ -n "$passwd_home" ] && [ -d "$passwd_home" ]; then
    printf '%s\n' "$passwd_home"
    return
  fi
  printf '%s\n' "$home"
}

tmdcheck_append_path() {
  local dir=$1
  if [ -d "$dir" ] && [[ ":$PATH:" != *":$dir:"* ]]; then
    PATH="$PATH:$dir"
  fi
}

tmdcheck_start_sccache() {
  local wrapper=$1
  if command -v python3 >/dev/null 2>&1; then
    python3 -c 'import subprocess, sys; subprocess.run([sys.argv[1], "--start-server"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True)' "$wrapper" || true
  else
    "$wrapper" --start-server >/dev/null 2>&1 || true
  fi
}

tmdcheck_stabilize_flags() {
  # Debian package builds inject hardening CFLAGS/LDFLAGS that local ninja
  # builds do not. Native crates such as ring and libsqlite3-sys then miss
  # the Cargo cache and force a multi-minute LTO rebuild. Use one flag set
  # whenever dpkg-buildflags exists so local, deb, and rpm reuse artifacts.
  if command -v dpkg-buildflags >/dev/null 2>&1; then
    local saved_pwd=$PWD
    cd "${SOURCE_ROOT:-.}"
    export DEB_BUILD_MAINT_OPTIONS="${DEB_BUILD_MAINT_OPTIONS:-hardening=+all}"
    eval "$(dpkg-buildflags --export=sh)"
    cd "$saved_pwd"
  fi
  if [ "$(uname -s)" = "Linux" ] && [[ "${RUSTFLAGS:-}" != *"fuse-ld="* ]]; then
    if command -v mold >/dev/null 2>&1; then
      export RUSTFLAGS="${RUSTFLAGS:+${RUSTFLAGS} }-C link-arg=-fuse-ld=mold"
    elif command -v ld.lld >/dev/null 2>&1; then
      export RUSTFLAGS="${RUSTFLAGS:+${RUSTFLAGS} }-C link-arg=-fuse-ld=lld"
    fi
  fi
}

tmdcheck_prepare_build_env() {
  REAL_HOME="$(tmdcheck_real_home)"
  if [ -n "$REAL_HOME" ]; then
    export HOME="$REAL_HOME"
  fi

  if [ -z "${CARGO_HOME:-}" ] && [ -n "$REAL_HOME" ] && [ -d "$REAL_HOME/.cargo" ] && [ -w "$REAL_HOME/.cargo" ]; then
    export CARGO_HOME="$REAL_HOME/.cargo"
  fi

  tmdcheck_append_path "$REAL_HOME/.cargo/bin"
  tmdcheck_append_path "$REAL_HOME/.local/share/pnpm/bin"
  tmdcheck_append_path "$REAL_HOME/.local/bin"
  tmdcheck_append_path "$REAL_HOME/.local/share/pnpm"
  export PATH

  if [ -n "${CARGO_TARGET_DIR:-}" ] && { [ -w "$CARGO_TARGET_DIR" ] || { [ ! -e "$CARGO_TARGET_DIR" ] && [ -w "$(dirname "$CARGO_TARGET_DIR")" ]; }; }; then
    TMDCHECK_CARGO_TARGET="$CARGO_TARGET_DIR"
  elif [ -n "$REAL_HOME" ] && [ -d "$REAL_HOME/.cargo/target" ] && [ -w "$REAL_HOME/.cargo/target" ]; then
    TMDCHECK_CARGO_TARGET="$REAL_HOME/.cargo/target"
  else
    TMDCHECK_CARGO_TARGET="${BUILD_ROOT:-.}/cargo-target"
  fi
  export CARGO_TARGET_DIR="$TMDCHECK_CARGO_TARGET"
  export TMDCHECK_CARGO_TARGET

  if [ -z "${RUSTC_WRAPPER:-}" ] && [ -z "${CARGO_BUILD_RUSTC_WRAPPER:-}" ]; then
    if [ -n "$REAL_HOME" ] && [ -x "$REAL_HOME/.cargo/bin/sccache" ]; then
      export RUSTC_WRAPPER="$REAL_HOME/.cargo/bin/sccache"
    elif command -v sccache >/dev/null 2>&1; then
      export RUSTC_WRAPPER="$(command -v sccache)"
    fi
  fi
  local wrapper="${RUSTC_WRAPPER:-${CARGO_BUILD_RUSTC_WRAPPER:-}}"
  if [[ "$wrapper" == *sccache* ]]; then
    if [ -z "${SCCACHE_DIR:-}" ] && [ -n "$REAL_HOME" ] && [ -d "$REAL_HOME/.cache" ] && [ -w "$REAL_HOME/.cache" ]; then
      export SCCACHE_DIR="$REAL_HOME/.cache/sccache"
    fi
    tmdcheck_start_sccache "$wrapper"
  fi

  # Pin the native compiler so local clang and Debian gcc do not split the
  # Cargo cache for ring/libsqlite3-sys. Prefer the distro cc used by debuild.
  local cc_bin="" cxx_bin=""
  if command -v gcc >/dev/null 2>&1; then
    cc_bin=gcc
    cxx_bin=g++
  elif command -v cc >/dev/null 2>&1; then
    cc_bin=cc
    cxx_bin=c++
  fi
  if [ -n "$cc_bin" ]; then
    if [[ "${RUSTC_WRAPPER:-}" == *sccache* ]]; then
      export CC="${RUSTC_WRAPPER} $cc_bin"
      export CXX="${RUSTC_WRAPPER} $cxx_bin"
    else
      export CC="$cc_bin"
      export CXX="$cxx_bin"
    fi
  fi

  if [ -n "$REAL_HOME" ] && [ -d "$REAL_HOME/.cache" ] && [ -w "$REAL_HOME/.cache" ]; then
    TMDCHECK_CACHE_DIR="${TMDCHECK_CACHE_DIR:-$REAL_HOME/.cache/tmdcheck}"
  else
    TMDCHECK_CACHE_DIR="${TMDCHECK_CACHE_DIR:-${BUILD_ROOT:-.}/tmdcheck-cache}"
  fi
  mkdir -p "$TMDCHECK_CACHE_DIR"
  export TMDCHECK_CACHE_DIR REAL_HOME

  tmdcheck_stabilize_flags
}

tmdcheck_flags_hash() {
  printf '%s\n' \
    "CFLAGS=${CFLAGS:-}" \
    "CPPFLAGS=${CPPFLAGS:-}" \
    "CXXFLAGS=${CXXFLAGS:-}" \
    "LDFLAGS=${LDFLAGS:-}" \
    "RUSTFLAGS=${RUSTFLAGS:-}" \
    "CC=${CC:-}" \
    "CXX=${CXX:-}" \
    "RUSTC_WRAPPER=${RUSTC_WRAPPER:-${CARGO_BUILD_RUSTC_WRAPPER:-}}" \
    | sha256sum | awk '{print $1}'
}
