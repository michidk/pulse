# Pulse

A Vulkan-first 3D game engine in Blood, drawing through bgpu. Read `STATUS.md` for what works today and
`docs/architecture.md` for the package layout and its rules.

## Commands

There is no Clang or Vulkan driver on a bare host, so run everything through `tools/bl`, which uses the
`tools/docker` container (Clang 18, lavapipe, validation layers, Xvfb). `BLOOD_HOME` points at the Blood 0.0.19
toolchain and defaults to `../.blood`.

```sh
tools/bl blood test pkg/gpu                                   # inner loop
tools/bl blood check pkg && tools/bl blood lint pkg           # finish gate, both clean
tools/bl blood build pulse.cli.main -o build/pulse --release
tools/bl build/pulse doctor --json
```

Name `pkg` (or a path under it) in `check`, `lint` and `test`. A bare command also covers `third_party/bgpu`, which is
slow and not ours to fix.

## Rules

- Only `pkg/gpu` may depend on bgpu or name its types. Only `pkg/cli` provides `std.Unsafe` and the GPU services.
- Examples and gameplay code get no `ffi` and no capabilities.
- Never edit `third_party/bgpu`. It is a submodule pinned to one revision.
- A render check must read real pixels back from Vulkan. Do not weaken an acceptance test to get a change through.
- Keep the build output in `build/`. Run one build at a time: a release build of bgpu needs several GiB.
- Update `STATUS.md` when a check starts or stops passing, with the command that shows it.

## Blood

The language guide ships with the compiler: `tools/bl blood guide`, then `blood guide packages|ffi|effects|testing`.
`blood show --sig NAME` and `blood map --sig 'bgpu.*'` print real signatures; use them instead of guessing bgpu's API.
