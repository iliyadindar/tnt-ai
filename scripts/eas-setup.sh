#!/usr/bin/env bash
# EAS machines have no Rust, and pods need the engine to exist before they install.
set -euo pipefail

curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal
source "$HOME/.cargo/env"

case "$EAS_BUILD_PLATFORM" in
  android) rustup target add aarch64-linux-android x86_64-linux-android ;;
  ios) rustup target add aarch64-apple-ios aarch64-apple-ios-sim ;;
esac

npm run engine -- "$EAS_BUILD_PLATFORM"
