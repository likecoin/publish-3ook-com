# indd-wasm

WebAssembly binding of [indd-utils](https://github.com/storytold/indd-utils),
used by the INDD to IDML page (`app/pages/indd-to-idml.vue`).
It exports `convert(bytes, name) -> { idml: Uint8Array, warnings: string[] }`
and throws on files it cannot read.

The build output in `app/wasm/indd/` is committed because CI has no Rust.

## Rebuild

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version <wasm-bindgen version in Cargo.lock> --locked
wasm/indd/build.sh   # wasm-opt (binaryen) is optional
```

## Upgrade indd-utils

Change `rev` in `Cargo.toml`, run `cargo update -p indd`, rebuild,
then run `yarn test` and commit the crate and `app/wasm/indd/` together.
