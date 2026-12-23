<div align="center">

<img src="docs/assets/pulse.svg" alt="" width="320">

<h1>P U L S E</h1>

**The AI-native game engine.**

Built in [Blood](https://github.com/anomalyco/blood).

[Demos](#demos) · [Try it](#try-it) · [Packages](#packages) · [Architecture](docs/architecture.md) · [Status](STATUS.md) · [Development](#development)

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

The engine is being built example by example: a triangle, a rotating cube and a glTF scene so far, then particles. [STATUS.md](STATUS.md) lists each check and the command that shows it.

## Demos

Each milestone is a demo you can run, and each picture here is a frame Pulse drew on Vulkan and read back.

| Triangle | Cube |
|---|---|
| <img src="docs/screenshots/triangle.png" alt="A triangle with a red, a green and a blue corner on a dark background" width="400"> | <img src="docs/screenshots/cube.png" alt="A cube in perspective with a green, a blue and a cyan face on a dark background" width="400"> |
| `just capture triangle` · [source](examples/triangle) | `just capture cube --tick 60` · [source](examples/cube) |
| One draw, corners made in the shader. | A mesh, a camera and a depth test; it turns in fixed steps. |

| Scene | Particles |
|---|---|
| <img src="docs/screenshots/scene.png" alt="Two textured crates stacked with a small pyramid on top, beside a sign in four colors, on a checkered ground" width="400"> | |
| `just capture scene` · [source](examples/scene) | Next. |
| A [GLB file](assets) read from disk: a tree of nodes, shared meshes, textures and one far light. | |

In a window (`just run scene`): Space pauses, `N` steps one tick, `R` resets, the arrows turn the camera, `J` `L` `I` `K` turn the light, Escape quits. `just run scene --asset your.glb` shows another file, if it stays within [what Pulse reads](docs/architecture.md#gltf).

## Try it

You need Docker, [just](https://github.com/casey/just) and a [Blood 0.0.19](https://github.com/anomalyco/blood#get-started) toolchain. Every recipe runs in a container that has Clang, the Vulkan loader, lavapipe, the validation layers and a virtual display.

```sh
git clone --recurse-submodules https://github.com/michidk/pulse && cd pulse
export BLOOD_HOME=/path/to/blood        # the directory with `blood` and its `std-store`; default ../.blood
just doctor                             # is there a Vulkan adapter?
just capture triangle --out triangle.png
just verify                             # the acceptance checks
```

```console
$ just verify
pass  triangle.pixels: 10 regions of an 800 x 600 frame have the expected colors, 1 draw
pass  triangle.negative_control: with the draw left out, the 5 probes inside the face fail and the 5 outside still hold
pass  cube.tick60: tick 60 at 800 x 600: the outline is where the camera puts it, and each face toward the camera shows its color
pass  cube.occlusion: near first and far first give the same picture, with the near cube in front
pass  scene.pixels: the four quarters of the sign show red, green, blue and yellow where the camera puts them, lit as computed
pass  scene.light: with the light turned to shine from behind, the sign shows only the ambient light
...
ok
```

| Recipe | What it does |
|---|---|
| `just doctor` | Says whether this machine can draw: the Vulkan adapter, its driver and the displays. |
| `just capture EXAMPLE` | Draws one frame off screen and writes a PNG. Takes `--out`, `--width`, `--height`, `--tick`, `--asset`, `--orbit`, `--light`, `--validation`. |
| `just run EXAMPLE` | Shows the example in a window until it is closed or Escape is pressed. |
| `just run-headless EXAMPLE` | The same for 30 frames on a virtual display, to test the window path without a screen. |
| `just inspect FILE.glb` | Says what a GLB file holds once Pulse has read it, or why it cannot be read. No GPU needed. |
| `just verify` | Runs the acceptance checks and keeps the pictures it looked at in `build/verify`. |
| `just screenshots` | Redraws the pictures in this README. |
| `just assets`, `just validate-assets` | Writes the GLB fixtures again; checks them with the Khronos glTF Validator. Both run on the host. |
| `just test`, `just check`, `just all` | Unit tests; type check and lint; everything a change must pass. |

Every command takes `--json` and then prints one object with `schema_version`, `command` and `ok`. It exits 0 when it worked, 1 when the check or run failed, and 2 for a wrong command line. Results go to stdout and diagnostics to stderr.

```console
$ just capture triangle --json
{"schema_version":1,"command":"capture","ok":true,"demo":"triangle","tick":0,"width":800,"height":600,"out":"triangle.png","draws":1,"systems":[],"validation":false,"adapter":{"name":"llvmpipe (LLVM 20.1.2, 256 bits)","backend":"vulkan","device_type":"cpu","driver":"llvmpipe","driver_info":"Mesa 25.2.8-0ubuntu0.24.04.5 (LLVM 20.1.2)","vendor_id":65541,"device_id":0},"error":null}
```

Or paste this prompt into your coding agent:

```text
Clone https://github.com/michidk/pulse with its submodules, read AGENTS.md and run `just verify`.
```

Without `just`, the recipes are one line each in the [justfile](justfile): `tools/bl` runs any command in the container. On Linux x86-64 with Clang 16+ and a Vulkan driver installed, the same `blood` and `build/pulse` commands work without it.

<p align="center"><img src="docs/assets/divider.svg" alt="" width="800"></p>

## Packages

| Package | Directory | What it does |
|---|---|---|
| `pulse` | [`pkg/pulse`](pkg/pulse) | What an example is written against: meshes, textures, scenes, a small entity world, cameras, frames as plain data, and state that advances in fixed steps through named systems. No GPU, no files, no rights. |
| `pulse.gltf` | [`pkg/gltf`](pkg/gltf) | Reads a `.glb` file into a `pulse.Scene`, and says why when it cannot. Written in Blood; knows nothing of the GPU. |
| `pulse.render` | [`pkg/render`](pkg/render) | Draws a frame with `pulse.gpu`. The same code draws off screen and in a window. |
| `pulse.gpu` | [`pkg/gpu`](pkg/gpu) | The GPU adapter over bgpu: Vulkan adapter, targets, pipelines, passes, readback, window surfaces. No bgpu or Vulkan type in its drawing API. |
| `pulse.platform` | [`pkg/platform`](pkg/platform) | The optional window and its input, on X11 or Wayland. |
| `pulse.cli` | [`pkg/cli`](pkg/cli) | The `pulse` command and the native host: the one place that provides the driver to the rest of the program. |
| examples | [`examples`](examples) | One package per demo, depending on `pulse` alone. |

bgpu is a git submodule in `third_party/bgpu`, pinned to one revision. [docs/architecture.md](docs/architecture.md) explains the layers, the rules the compiler enforces and the decisions behind them.

## Development

```sh
just check      # type check and lint, both must be clean
just test       # unit tests; one needs a Vulkan driver
just verify     # the acceptance checks
```

[CONTRIBUTING.md](CONTRIBUTING.md) has the rules for changes and a few small tasks to start with. [AGENTS.md](AGENTS.md) is the short version for coding agents.

<p align="center"><img src="docs/assets/divider.svg" alt="" width="800"></p>

## Third-party

bgpu is MIT licensed and builds on wgpu and naga by the gfx-rs developers. See [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
