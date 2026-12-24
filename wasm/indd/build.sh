#!/bin/sh
# Builds the INDD to IDML WebAssembly module into app/wasm/indd/.
# CI has no Rust, so commit the output after running this.
set -eu
indd_repo=https://github.com/storytold/indd-utils
indd_rev=368a72e486749bf9689857d6fdc85292ebe017aa

here=$(cd "$(dirname "$0")" && pwd)
out=$here/../../app/wasm/indd
src=$here/vendor/indd-utils

# A fresh checkout every time, so no patch is applied twice or left behind.
rm -rf "$src"
mkdir -p "$src"
git -C "$src" init -q
git -C "$src" fetch -q --depth 1 "$indd_repo" "$indd_rev"
git -C "$src" checkout -q FETCH_HEAD
for patch in "$here"/patches/*.patch; do
  git -C "$src" apply "$patch"
done

cd "$here"
# Panic messages hold source paths: keep the builder's own folders out of them.
RUSTFLAGS="--remap-path-prefix=$here=indd-wasm --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=cargo" \
  cargo build --release --locked --target wasm32-unknown-unknown

want=$(grep -A1 '^name = "wasm-bindgen"$' Cargo.lock | sed -n 's/^version = "\(.*\)"$/\1/p')
have=$(wasm-bindgen --version | cut -d' ' -f2)
if [ "$want" != "$have" ]; then
  echo "wasm-bindgen-cli $have does not match the crate's $want:" >&2
  echo "  cargo install wasm-bindgen-cli --version $want --locked" >&2
  exit 1
fi

wasm-bindgen --target web --out-dir "$out" --out-name indd_wasm \
  target/wasm32-unknown-unknown/release/indd_wasm.wasm
if command -v wasm-opt >/dev/null 2>&1; then
  wasm-opt -Os --enable-bulk-memory --enable-nontrapping-float-to-int \
    -o "$out/indd_wasm_bg.wasm" "$out/indd_wasm_bg.wasm"
fi
rm -f "$out/indd_wasm_bg.wasm.d.ts"
