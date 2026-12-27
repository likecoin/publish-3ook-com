# indd-wasm

WebAssembly binding of [indd-utils](https://github.com/storytold/indd-utils),
used by the INDD to IDML page (`app/pages/indd-to-idml.vue`).
It exports `convert(bytes, name) -> { idml: Uint8Array, warnings: string[] }`
and throws on files it cannot read.

The build output in `app/wasm/indd/` is committed because CI has no Rust.

## Local use and sync

```sh
node wasm/indd/indd.mjs convert <in.indd> <out.idml>
```

Needs only Node 24: no Rust and no `yarn install`. It loads the committed
`app/wasm/indd/`, so the command and the website run the same module.
Warnings go to stderr, one `warning: …` line each. It exits with 0 when the
IDML was written, 1 when the conversion failed and 2 on wrong arguments.

This repository is the source of truth. Make any change to the conversion here
first (`patches/` or `indd_rev`, then rebuild), and update local tools by
pulling it; do not patch or build a separate copy.

## Rebuild

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version <wasm-bindgen version in Cargo.lock> --locked
wasm/indd/build.sh   # wasm-opt (binaryen) is optional
```

## Patches

`build.sh` checks indd-utils out at the revision it names (`indd_rev`) and
applies `patches/` in order. The crate is never taken from a fork.

| Patch | What it fixes | Source | Remove when |
| --- | --- | --- | --- |
| `0001` | Endnotes with mixed character formatting lost their `EndnoteRange` link | [indd-utils#22](https://github.com/storytold/indd-utils/pull/22) at `6a2063e`, by RealThanhNguyxn, unmerged | the pinned revision includes #22 |
| `0002` | False text direction warning when a frame's matrix is off by floating-point rounding | [indd-utils#14](https://github.com/storytold/indd-utils/pull/14) at `598a40d`, by andeecollard, unmerged draft | the pinned revision includes #14 |
| `0003` | On top of `0001`: leaves out, with a warning, an endnote link that partly overlaps a hyperlink or tracked insertion (it would take in other text) or is empty | ours | upstream handles both cases |
| `0004` | Some files saved by InDesign 22 could not be converted (`list of … is too long`): in them a list has a sort key after it for each entry. Earlier versions are read as before | ours; [indd-utils#21](https://github.com/storytold/indd-utils/pull/21), unmerged, handles one of these lists | upstream reads such files |
| `0005` | On top of `0004`: where something follows such a list, it could be taken for a sort key and skipped. A record that ends just where it should when read without keys now has none | ours | with `0004` |

The patches keep indd-utils' licence (MIT OR Apache-2.0).

## Upgrade indd-utils

Change `indd_rev` in `build.sh`, drop the patches it includes, rebuild,
then run `yarn test` and commit the crate and `app/wasm/indd/` together.
