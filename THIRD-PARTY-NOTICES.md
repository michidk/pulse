# Third-party notices

## bgpu

`third_party/bgpu` is a git submodule of <https://github.com/Joseluk/bgpu>, pinned to revision
`2132429858ed1240686f644073edb432190070f1` and unmodified. It is under the MIT license; its `LICENSE` and its own
`THIRD-PARTY-NOTICES.md` (wgpu and naga, by the gfx-rs developers) are in that directory.

## Rapier

`pkg/physics/native` links [Rapier](https://github.com/dimforge/rapier) (`rapier3d` 0.36.1, Apache-2.0, by Dimforge)
and the Rust crates it depends on into the `pulse` binary. `pkg/physics/native/Cargo.lock` names each one and its
version. Their licenses, as their manifests state them: Apache-2.0 (Rapier, Parry, nalgebra, simba), MIT, MIT or
Apache-2.0, Zlib (`foldhash`), and Unicode-3.0 for the data in `unicode-ident`, which only runs at build time. The
Rust standard library is under MIT or Apache-2.0.

The web page carries the same crates, compiled to WebAssembly, in `physics.wasm`.
