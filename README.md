<div align="center">

<img src="docs/assets/pulse.svg" alt="" width="320">

<h1>P U L S E</h1>

**The AI-native game engine.**

Built in [Blood](https://github.com/anomalyco/blood).

[Try it](#try-it) · [Packages](#packages) · [Architecture](docs/architecture.md) · [Status](STATUS.md) · [Development](#development)

[![Blood](https://img.shields.io/badge/Blood-0.0.19-dc1f3a)](https://github.com/anomalyco/blood/releases/tag/v0.0.19)
[![bgpu](https://img.shields.io/badge/bgpu-2132429-dc1f3a)](https://github.com/Joseluk/bgpu/tree/2132429858ed1240686f644073edb432190070f1)
[![Vulkan](https://img.shields.io/badge/GPU-Vulkan-dc1f3a)](docs/architecture.md#decisions)

</div>

<br>

Pulse is a Vulkan-first 3D game engine written in Blood, drawing through [bgpu](https://github.com/Joseluk/bgpu). It is built for coding agents as much as for people: commands run without a display, print one versioned JSON object with `--json` and exit with a meaningful code, so an agent can run an example, read the result and reproduce a failure with no network and no model in the loop.

- **Headless first.** Software Vulkan (Mesa lavapipe) and the validation layers come in the dev container, so no GPU or display is needed.
- **Checked by pixels.** A render check reads the frame back from Vulkan. A simulated trace or a CPU-drawn image does not count.
- **Vulkan only.** Pulse asks for a Vulkan adapter and refuses any other backend.
- **Small layers.** One package knows bgpu, one binary holds the native rights, and gameplay code can reach neither.

The engine is being built example by example: a triangle, a rotating cube, a glTF scene, then particles. Today the workspace, the GPU boundary and `pulse doctor` work; [STATUS.md](STATUS.md) lists each check and the command that shows it.

## Try it

You need Docker and a [Blood 0.0.19](https://github.com/anomalyco/blood#get-started) toolchain. `tools/bl` runs any command in a container that has Clang, the Vulkan loader, lavapipe, the validation layers and Xvfb.

```sh
git clone --recurse-submodules https://github.com/michidk/pulse && cd pulse
export BLOOD_HOME=/path/to/blood        # the directory with `blood` and its `std-store`; default ../.blood
tools/bl blood build pulse.cli.main -o build/pulse --release
tools/bl build/pulse doctor
```

```console
pulse 0.1.0
vulkan   ok: llvmpipe (LLVM 20.1.2, 256 bits) (cpu), driver llvmpipe Mesa 25.2.8-0ubuntu0.24.04.5 (LLVM 20.1.2)
         software rasterizer: fine for checks, not for performance numbers
x11      no display
wayland  no display
```

`pulse doctor --json` prints the same as one object:

```json
{"schema_version":1,"command":"doctor","pulse_version":"0.1.0","ok":true,"adapter":{"name":"llvmpipe (LLVM 20.1.2, 256 bits)","backend":"vulkan","device_type":"cpu","driver":"llvmpipe","driver_info":"Mesa 25.2.8-0ubuntu0.24.04.5 (LLVM 20.1.2)","vendor_id":65541,"device_id":0},"error":null,"x11_display":null,"wayland_display":null}
```

It exits 0 when a Vulkan adapter is found, 1 when none is, and 2 for a wrong command line. Results go to stdout and diagnostics to stderr.

Or paste this prompt into your coding agent:

```text
Clone https://github.com/michidk/pulse with its submodules, read AGENTS.md and run `pulse doctor --json`.
```

On Linux x86-64 with Clang 16+ and a Vulkan driver installed, the same `blood` commands work without the container.

<p align="center"><img src="docs/assets/divider.svg" alt="" width="800"></p>

## Packages

| Package | Directory | What it does |
|---|---|---|
| `pulse.gpu` | [`pkg/gpu`](pkg/gpu) | The GPU adapter over bgpu. Selects the Vulkan adapter and reports it; no bgpu or Vulkan type appears in its public API. |
| `pulse.cli` | [`pkg/cli`](pkg/cli) | The `pulse` command and the native host: the one place that provides the driver to the rest of the program. |

bgpu is a git submodule in `third_party/bgpu`, pinned to one revision. [docs/architecture.md](docs/architecture.md) explains the layers, the rules the compiler enforces and the decisions behind them.

## Development

```sh
tools/bl blood test pkg                                   # one test needs a Vulkan driver
tools/bl blood check pkg && tools/bl blood lint pkg       # both must be clean
```

[CONTRIBUTING.md](CONTRIBUTING.md) has the rules for changes and a few small tasks to start with. [AGENTS.md](AGENTS.md) is the short version for coding agents.

<p align="center"><img src="docs/assets/divider.svg" alt="" width="800"></p>

## Third-party

bgpu is MIT licensed and builds on wgpu and naga by the gfx-rs developers. See [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
