# Pulse

A Vulkan-first 3D game engine written in [Blood](https://github.com/anomalyco/blood), drawing through
[bgpu](https://github.com/Joseluk/bgpu). It is built so that a coding agent can run an example without a display, read
a structured result and reproduce a failure.

Pulse is at the start: the workspace, the dependency on bgpu and the GPU check work. Nothing is drawn by Pulse itself
yet. [STATUS.md](STATUS.md) says exactly what has been verified, and [docs/architecture.md](docs/architecture.md) how
the engine is laid out.

## Try it

You need Docker and a Blood 0.0.19 toolchain (the `blood` binary beside its `std-store`). The container supplies
Clang, the Vulkan loader, Mesa lavapipe (software Vulkan), the validation layers and Xvfb, so no GPU or display is
needed.

```sh
git clone --recurse-submodules <this repository> pulse && cd pulse
export BLOOD_HOME=/path/to/blood-0.0.19      # default: ../.blood
tools/bl blood test pkg                      # 4 tests; one needs a Vulkan driver
tools/bl blood build pulse.cli.main -o build/pulse --release
tools/bl build/pulse doctor --json
```

```json
{"schema_version":1,"command":"doctor","pulse_version":"0.1.0","ok":true,"adapter":{"name":"llvmpipe (LLVM 20.1.2, 256 bits)","backend":"vulkan","device_type":"cpu","driver":"llvmpipe","driver_info":"Mesa 25.2.8-0ubuntu0.24.04.5 (LLVM 20.1.2)","vendor_id":65541,"device_id":0},"error":null,"x11_display":null,"wayland_display":null}
```

`pulse doctor` exits 0 when a Vulkan adapter is found, 1 when none is, and 2 for a wrong command line. Results go to
stdout and diagnostics to stderr.

`tools/bl` runs any command in the container with the repository mounted. On a machine that has Clang 16+ and a
Vulkan driver, the same `blood` commands work without it.

## Platform

Linux x86-64 with Vulkan is the only supported target. Windows, other backends and WebAssembly are untested.

## License

None chosen yet. bgpu is MIT: see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
