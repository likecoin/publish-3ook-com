#!/bin/sh
# Builds the INDD to IDML WebAssembly module into app/wasm/indd/.
# CI has no Rust, so commit the output after running this.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out=$here/../../app/wasm/indd

cd "$here"
cargo build --release --target wasm32-unknown-unknown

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
