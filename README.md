<div align="center">

<img src="docs/assets/pulse.svg" alt="" width="320">

<h1>P U L S E</h1>

**The AI-native game engine.**

Built in [Blood](https://github.com/anomalyco/blood).

[Live demo](https://michidk.github.io/pulse/) · [Demos](#demos) · [Try it](#try-it) · [Benchmark](#benchmark) · [Packages](#packages) · [Architecture](docs/architecture.md) · [Status](STATUS.md) · [Development](#development)

[![Blood](https://img.shields.io/badge/Blood-0.0.19-dc1f3a)](https://github.com/anomalyco/blood/releases/tag/v0.0.19)
[![bgpu](https://img.shields.io/badge/bgpu-2132429-dc1f3a)](https://github.com/Joseluk/bgpu/tree/2132429858ed1240686f644073edb432190070f1)
[![Vulkan](https://img.shields.io/badge/GPU-Vulkan-dc1f3a)](docs/architecture.md#decisions)
[![License](https://img.shields.io/badge/license-MIT-dc1f3a)](LICENSE)

</div>

<br>

Pulse is a Vulkan-first 3D game engine written in Blood, drawing through [bgpu](https://github.com/Joseluk/bgpu). It is built for coding agents as much as for people: commands run without a display, print one versioned JSON object with `--json` and exit with a meaningful code, so an agent can run an example, read the result and reproduce a failure with no network and no model in the loop.

- **Headless first.** Software Vulkan (Mesa lavapipe) and the validation layers come in the dev container, so no GPU or display is needed.
- **Checked by pixels.** A render check reads the frame back from Vulkan. A simulated trace or a CPU-drawn image does not count.
- **Vulkan only.** Pulse asks for a Vulkan adapter and refuses any other backend.
- **Small layers.** One package knows bgpu, one binary holds the native rights, and gameplay code can reach neither.

The engine was built example by example: a triangle, a rotating cube, a glTF scene, particles and rigid bodies. Each one is a demo, a set of checks and a lesson in one part of the engine. [STATUS.md](STATUS.md) lists each check and the command that shows it.

## Demos

Each milestone is a demo you can run, and each picture here is a frame Pulse drew on Vulkan and read back. **[Run them in your browser](https://michidk.github.io/pulse/)**: the same examples compiled to WebAssembly and drawn with WebGPU, pixel for pixel the pictures below.

| Triangle | Cube |
|---|---|
| <img src="docs/screenshots/triangle.png" alt="A triangle with a red, a green and a blue corner on a dark background" width="400"> | <img src="docs/screenshots/cube.png" alt="A cube in perspective with a green, a blue and a cyan face on a dark background" width="400"> |
| `just capture triangle` · [source](examples/triangle) | `just capture cube --tick 60` · [source](examples/cube) |
| One draw, corners made in the shader. | A mesh, a camera and a depth test; it turns in fixed steps. |

| Scene | Particles |
|---|---|
| <img src="docs/screenshots/scene.png" alt="Two textured crates stacked with a small pyramid on top, beside a sign in four colors, on a checkered ground" width="400"> | <img src="docs/screenshots/particles.png" alt="A glowing disc of ten thousand particles at night, orange in the middle and blue at the rim, behind two dark pillars" width="400"> |
| `just capture scene` · [source](examples/scene) | `just capture particles --tick 240` · [source](examples/particles) |
| A [GLB file](assets) read from disk: a tree of nodes, shared meshes, textures and one far light. | 10,000 particles simulated on the CPU, drawn in one instanced call and added as light. The pointer pulls them. |

| Crates |
|---|
| <img src="docs/screenshots/crates.png" alt="A white ball breaking through a wall of orange crates, which tumble away over a dark ground" width="400"> |
| `just capture crates --tick 45` · [source](examples/crates) |
| Rigid bodies stepped by [Rapier](https://rapier.rs): a ball thrown at a wall of 20 crates. The example only lists the bodies. |

In a window (`just run particles`): Space pauses, `N` steps one tick, `R` resets, the arrows turn the camera, `J` `L` `I` `K` turn the light, `1` `2` `3` choose 1,000, 10,000 or 100,000 particles, the pointer pulls them, Escape quits. Each example uses the keys it has a use for. `just run scene --asset your.glb` shows another file, if it stays within [what Pulse reads](docs/architecture.md#gltf).

## Try it

You need Docker, [just](https://github.com/casey/just) and a [Blood 0.0.19](https://github.com/anomalyco/blood#get-started) toolchain. Every recipe runs in a container that has Clang, the Vulkan loader, lavapipe, the validation layers and a virtual display. The physics library is Rust and builds in the `rust:1.100.1-bookworm` image: the first `just build` needs `PULSE_PULL=1` to pull it (about 2 GB).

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
pass  particles.layouts: after 120 ticks of 10000 particles, records and columns have the checksum 4324343030687936735 and 4324343030687936735, the same instance bytes and the same pixels
...
ok
```

| Recipe | What it does |
|---|---|
| `just doctor` | Says whether this machine can draw: the Vulkan adapter, its driver and the displays. |
| `just capture EXAMPLE` | Draws one frame off screen and writes a PNG. Takes `--out`, `--width`, `--height`, `--tick`, `--asset`, `--orbit`, `--light`, `--pointer`, `--preset`, `--validation`. |
| `just run EXAMPLE` | Shows the example in a window until it is closed or Escape is pressed. |
| `just run-headless EXAMPLE` | The same for 30 frames on a virtual display, to test the window path without a screen. |
| `just inspect FILE.glb` | Says what a GLB file holds once Pulse has read it, or why it cannot be read. No GPU needed. |
| `just bench` | Times the particle example frame by frame in two memory layouts and writes every frame's numbers to `build/bench`. Takes `--counts`, `--seed`, `--frames`. |
| `just verify` | Runs the acceptance checks and keeps the pictures it looked at in `build/verify`. |
| `just screenshots` | Redraws the pictures in this README. |
| `just web`, `just serve-web` | Builds the [web page](https://michidk.github.io/pulse/) into `build/site`: both WebAssembly modules, the page, shaders and assets; serves it on port 8000. |
| `just test-web`, `just verify-web` | Runs every example in the page's modules in Bun; draws each through the page's WebGPU renderer (Deno, lavapipe) and checks it equals `pulse capture` pixel for pixel. |
| `just assets`, `just validate-assets` | Writes the GLB fixtures again; checks them with the Khronos glTF Validator. Both run on the host. |
| `just test-session` | Drives real sessions through `pulse` as an agent would, and runs every command the skills show. |
| `just test`, `just check`, `just all` | Unit tests; type check and lint; everything a change must pass. |

Every command takes `--json` and then prints one JSON object; `pulse --help` lists the commands, `pulse COMMAND --help` explains one and `pulse COMMAND --schema` gives its arguments as JSON. The tooling commands print `schema_version`, `command` and `ok`; session and discovery commands print a `status` and a `result` ([docs/agents.md](docs/agents.md)). Exit codes: 0 ok, 1 a check failed, 2 a wrong request, 3 conflict, 4 unavailable, 5 timeout, 6 internal. Results go to stdout and diagnostics to stderr.

```console
$ just capture triangle --json
{"schema_version":1,"command":"capture","ok":true,"demo":"triangle","tick":0,"width":800,"height":600,"out":"triangle.png","draws":1,"systems":[],"validation":false,"adapter":{"name":"llvmpipe (LLVM 20.1.2, 256 bits)","backend":"vulkan","device_type":"cpu","driver":"llvmpipe","driver_info":"Mesa 25.2.8-0ubuntu0.24.04.5 (LLVM 20.1.2)","vendor_id":65541,"device_id":0},"error":null}
```

### Drive a game from the command line

`pulse` can also run a game in a named session and drive it with the game's own actions, one JSON result per call:
what a coding agent or a test script needs to play, inspect and verify a game. [docs/agents.md](docs/agents.md) is the
reference, and [`skills/`](skills) has the skills that teach an agent the workflow.

```sh
export PATH="$PWD/tools/bin:$PATH"
pulse session start cube --name orbit --headless --paused --seed 17 --json
pulse describe actions --session orbit --json
pulse step 59 --session orbit --json
pulse input camera.orbit --args '{"yaw":15}' --session orbit --json
pulse step 1 --session orbit --json
pulse capture --session orbit --out cube-60.png --json
pulse inspect state --session orbit --json
pulse session stop orbit --json
```

Or paste this prompt into your coding agent:

```text
Clone https://github.com/michidk/pulse with its submodules, read AGENTS.md and run `just verify`. Then run
`just build`, put tools/bin on PATH, and follow `pulse skills show pulse-explore`.
```

Without `just`, the recipes are one line each in the [justfile](justfile): `tools/bl` runs any command in the container. On Linux x86-64 with Clang 16+ and a Vulkan driver installed, the same `blood` and `build/pulse` commands work without it.

<p align="center"><img src="docs/assets/divider.svg" alt="" width="800"></p>

## Benchmark

`just bench` times the particle example in two layouts with the same arithmetic: an array of records, and the struct of arrays that Blood's `@derive(std.SoA)` makes. Both must end with the same positions, bit for bit, or the run fails.

| Particles | Layout | Update p50 | Extract p50 | Upload p50 | Submit p50 | Wait p50 | GPU pass p50 | Frame p50 / p95 |
|---|---|---|---|---|---|---|---|---|
| 1,000 | records | 0.006 | 0.017 | 0.024 | 0.071 | 2.48 | 2.30 | 2.61 / 3.89 |
| 1,000 | columns | 0.004 | 0.018 | 0.026 | 0.071 | 2.50 | 2.31 | 2.65 / 3.48 |
| 10,000 | records | 0.056 | 0.123 | 0.065 | 0.106 | 9.18 | 8.93 | 9.56 / 12.33 |
| 10,000 | columns | 0.034 | 0.131 | 0.066 | 0.109 | 9.12 | 8.86 | 9.53 / 11.71 |
| 100,000 | records | 0.554 | 1.132 | 0.292 | 0.118 | 60.92 | 60.28 | 62.70 / 75.47 |
| 100,000 | columns | 0.255 | 1.237 | 0.289 | 0.124 | 60.05 | 59.53 | 61.93 / 72.86 |

Milliseconds, 120 frames after 10 of warmup, 800 × 600 off screen, seed 17. **This is a software rasterizer** (llvmpipe, Mesa 25.2.8, on 8 shared virtual CPUs): `wait` is a CPU drawing the particles, `GPU pass` is the same work by the adapter's own clock (timestamp queries), and nothing here says how fast a graphics card would be. It is one run, not repeated. What it does show on this machine: the update is 1.6 to 2.2 times as fast in columns at 10,000 and 100,000 particles, writing the instance records costs two to five times the update, and drawing dwarfs both. [STATUS.md](STATUS.md#benchmark) has the command and the caveats.

<p align="center"><img src="docs/assets/divider.svg" alt="" width="800"></p>

## Packages

| Package | Directory | What it does |
|---|---|---|
| `pulse` | [`pkg/pulse`](pkg/pulse) | What an example is written against: meshes, textures, scenes, a small entity world, cameras, frames as plain data with meshes and instanced squares, and state that advances in fixed steps through named systems. No GPU, no files, no rights. |
| `pulse.gltf` | [`pkg/gltf`](pkg/gltf) | Reads a `.glb` file into a `pulse.Scene`, and says why when it cannot. Written in Blood; knows nothing of the GPU. |
| `pulse.physics` | [`pkg/physics`](pkg/physics) | Rigid bodies with [Rapier](https://rapier.rs), through a small Rust library in `pkg/physics/native`. Takes `pulse.Body` values, gives back a pose per body each tick. |
| `pulse.render` | [`pkg/render`](pkg/render) | Draws a frame with `pulse.gpu`. The same code draws off screen and in a window. |
| `pulse.gpu` | [`pkg/gpu`](pkg/gpu) | The GPU adapter over bgpu: Vulkan adapter, targets, pipelines, passes, readback, window surfaces. No bgpu or Vulkan type in its drawing API. |
| `pulse.platform` | [`pkg/platform`](pkg/platform) | The optional window and its input, on X11 or Wayland. |
| `pulse.web`, `pulse.wasm` | [`pkg/web`](pkg/web), [`web`](web) | The web host: the examples, the glTF reader and the physics stage as a WebAssembly module, and the bytes it hands the page. [`site`](site) is the page, which draws those frames with WebGPU. |
| `pulse.host` | [`pkg/host`](pkg/host) | Runs a game for the `pulse` command: the command registry, session hosts reached over a private Unix socket, the state and digest a session reports, and drawing a frame off screen. |
| `pulse.cli` | [`pkg/cli`](pkg/cli) | The `pulse` command and the native host: the one place that provides the driver to the rest of the program. |
| examples | [`examples`](examples) | One package per demo, depending on `pulse` alone. |

bgpu is a git submodule in `third_party/bgpu`, pinned to one revision. Rapier is a Rust crate, pinned in `pkg/physics/native/Cargo.lock`; `just native` builds it in a Rust container. [docs/architecture.md](docs/architecture.md) explains the layers, the rules the compiler enforces and the decisions behind them.

## Development

```sh
just check      # type check and lint, both must be clean
just test       # unit tests; one needs a Vulkan driver
just verify     # the acceptance checks
```

[CONTRIBUTING.md](CONTRIBUTING.md) has the rules for changes and a few small tasks to start with. [AGENTS.md](AGENTS.md) is the short version for coding agents.
