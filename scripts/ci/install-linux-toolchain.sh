#!/usr/bin/env bash
# Install Rust, Node.js, and pnpm inside a Linux packaging container.
set -euo pipefail

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

download() {
  local url=$1 dest=$2
  if command -v curl >/dev/null 2>&1; then
    curl -fL --retry 3 --connect-timeout 30 -o "$dest" "$url"
  else
    wget -q --tries=3 -O "$dest" "$url"
  fi
}

version_at_least() {
  # version_at_least ACTUAL REQUIRED
  local a b
  a=$(printf '%s\n' "$1" | grep -oE '[0-9]+\.[0-9]+(\.[0-9]+)?' | head -n1 || true)
  b=$2
  [ -n "$a" ] || return 1
  [ "$(printf '%s\n%s\n' "$b" "$a" | sort -V | head -n1)" = "$b" ]
}

export CARGO_HOME="${CARGO_HOME:-$HOME/.cargo}"
export RUSTUP_HOME="${RUSTUP_HOME:-$HOME/.rustup}"
export PATH="$CARGO_HOME/bin:$PATH"

rust_ok=false
if command -v cargo >/dev/null 2>&1 && command -v rustc >/dev/null 2>&1; then
  if version_at_least "$(rustc --version)" 1.85.0; then
    rust_ok=true
  fi
fi

if [ "$rust_ok" = false ]; then
  download https://sh.rustup.rs "$tmp/rustup.sh"
  sh "$tmp/rustup.sh" -y --profile minimal --default-toolchain 1.85.0 --no-modify-path
fi

# rpmbuild and debhelper may run with a restricted PATH.
mkdir -p /usr/local/bin
for tool in cargo rustc rustdoc rustup; do
  if [ -x "$CARGO_HOME/bin/$tool" ]; then
    ln -sfn "$CARGO_HOME/bin/$tool" "/usr/local/bin/$tool"
  fi
done

node_ok=false
if command -v node >/dev/null 2>&1 && command -v npm >/dev/null 2>&1; then
  if version_at_least "$(node --version)" 20.19.0; then
    node_ok=true
  fi
fi

if [ "$node_ok" = false ]; then
  node_version=v22.22.2
  case "$(uname -m)" in
    x86_64|amd64) node_arch=x64 ;;
    aarch64|arm64) node_arch=arm64 ;;
    armv7l|armv7*) node_arch=armv7l ;;
    armv6l|armv6*) node_arch=armv6l ;;
    ppc64le) node_arch=ppc64le ;;
    s390x) node_arch=s390x ;;
    riscv64) node_arch=riscv64 ;;
    loongarch64) node_arch=loong64 ;;
    i386|i686) node_arch=x86 ;;
    *) echo "unsupported Node.js architecture: $(uname -m)" >&2; exit 1 ;;
  esac

  case "$node_arch" in
    x64|arm64|armv7l|ppc64le|s390x)
      base="https://nodejs.org/dist/$node_version" ;;
    *)
      base="https://unofficial-builds.nodejs.org/download/release/$node_version" ;;
  esac
  archive="node-$node_version-linux-$node_arch.tar.gz"
  if ! download "$base/$archive" "$tmp/$archive"; then
    # Older 32-bit ARM and x86 systems may only have Node.js 20 builds.
    node_version=v20.19.5
    base="https://unofficial-builds.nodejs.org/download/release/$node_version"
    archive="node-$node_version-linux-$node_arch.tar.gz"
    download "$base/$archive" "$tmp/$archive"
  fi
  download "$base/SHASUMS256.txt" "$tmp/SHASUMS256.txt"
  (cd "$tmp" && awk -v f="$archive" '$2 == f' SHASUMS256.txt > selected.sha256 && test -s selected.sha256 && sha256sum -c selected.sha256)
  mkdir -p /opt/node
  tar -xzf "$tmp/$archive" -C /opt/node --strip-components=1
  for tool in node npm npx corepack; do
    ln -sfn "/opt/node/bin/$tool" "/usr/local/bin/$tool"
  done
  hash -r
fi

export PATH="/usr/local/bin:$PATH"
if ! command -v pnpm >/dev/null 2>&1; then
  npm install -g --prefix /usr/local pnpm@10
fi

rustc --version
cargo --version
node --version
pnpm --version
