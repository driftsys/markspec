#!/usr/bin/env bash
# Install the pinned upskill release (lints the skills in skills/).
# Used by ./bootstrap and CI. Verifies the SHA-256 published with the release.
set -euo pipefail

# Exact pin. When changing this version, run `scripts/check_skills.sh` and
# confirm that it still passes.
UPSKILL_VERSION="0.9.9"
INSTALL_DIR="${UPSKILL_INSTALL_DIR:-$HOME/.local/bin}"

die() { printf 'error: %s\n' "$1" >&2; exit 1; }

if command -v upskill >/dev/null 2>&1 \
  && [ "$(upskill --version | grep -oE '[0-9]+\.[0-9]+\.[0-9]+')" = "$UPSKILL_VERSION" ]; then
  exit 0
fi

case "$(uname -s)/$(uname -m)" in
  Linux/x86_64)  target="x86_64-unknown-linux-musl" ;;
  Linux/aarch64) target="aarch64-unknown-linux-musl" ;;
  Darwin/x86_64) target="x86_64-apple-darwin" ;;
  Darwin/arm64)  target="aarch64-apple-darwin" ;;
  *) die "unsupported platform: $(uname -s)/$(uname -m)" ;;
esac

base="upskill-$target"
url="https://github.com/driftsys/upskill/releases/download/v$UPSKILL_VERSION/$base.tar.gz"
tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

curl -sSfL "$url" -o "$tmp_dir/$base.tar.gz" || die "download failed: $url"
curl -sSfL "$url.sha256" -o "$tmp_dir/$base.tar.gz.sha256" \
  || die "checksum download failed"
(
  cd "$tmp_dir"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum -c "$base.tar.gz.sha256"
  else
    shasum -a 256 -c "$base.tar.gz.sha256"
  fi
) || die "checksum verification failed"

tar -xzf "$tmp_dir/$base.tar.gz" -C "$tmp_dir"
mkdir -p "$INSTALL_DIR"
mv "$tmp_dir/upskill" "$INSTALL_DIR/upskill"
chmod +x "$INSTALL_DIR/upskill"
printf 'installed upskill %s to %s/upskill\n' "$UPSKILL_VERSION" "$INSTALL_DIR"
if [ "$(command -v upskill || true)" != "$INSTALL_DIR/upskill" ]; then
  printf 'warning: %s/upskill is not the first upskill on PATH; put %s first\n' \
    "$INSTALL_DIR" "$INSTALL_DIR" >&2
fi
