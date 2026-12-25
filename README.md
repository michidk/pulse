<div align="center">

<img src="docs/assets/pulse.svg" alt="" width="320">

<h1>P U L S E</h1>

**The AI-native game engine.** Built in [Blood](https://github.com/anomalyco/blood).

### [▶ Play the live demo](https://michidk.github.io/pulse/)

[Demos](#demos) · [Quick start](#quick-start) · [Drive it from the command line](#drive-it-from-the-command-line) · [Architecture](docs/architecture.md) · [Status](STATUS.md) · [Contributing](CONTRIBUTING.md)

[![Test](https://github.com/michidk/pulse/actions/workflows/test.yml/badge.svg)](https://github.com/michidk/pulse/actions/workflows/test.yml) [![Live demo](https://github.com/michidk/pulse/actions/workflows/pages.yml/badge.svg)](https://michidk.github.io/pulse/) [![Blood](https://img.shields.io/badge/Blood-0.0.19-dc1f3a)](https://github.com/anomalyco/blood/releases/tag/v0.0.19) [![bgpu](https://img.shields.io/badge/bgpu-2132429-dc1f3a)](https://github.com/Joseluk/bgpu/tree/2132429858ed1240686f644073edb432190070f1) [![Vulkan](https://img.shields.io/badge/GPU-Vulkan-dc1f3a)](docs/architecture.md#decisions) [![License](https://img.shields.io/badge/license-MIT-dc1f3a)](LICENSE)

</div>

Pulse is a Vulkan-first 3D game engine written in Blood, drawing through [bgpu](https://github.com/Joseluk/bgpu). It is built for coding agents as much as for people: every command runs without a display, prints one JSON object with `--json` and exits with a meaningful code, and a running game can be driven, inspected and checked from the command line.

- **Headless first.** Software Vulkan and the validation layers come in the dev container: no GPU or display needed.
- **Checked by pixels.** Every render check reads the frame back from Vulkan.
- **Small layers.** One package knows bgpu, one binary holds the native rights, gameplay code can reach neither.

## Demos

Frames Pulse drew on Vulkan and read back. **[Run them in your browser](https://michidk.github.io/pulse/)**: the same examples compiled to WebAssembly and drawn with WebGPU, pixel for pixel these pictures.

| [Triangle](examples/triangle) | [Cube](examples/cube) | [Scene](examples/scene) | [Particles](examples/particles) | [Crates](examples/crates) | [Inventory](examples/inventory) |
|:-:|:-:|:-:|:-:|:-:|:-:|
| <img src="docs/screenshots/triangle.png" alt="A triangle with a red, a green and a blue corner" width="150"> | <img src="docs/screenshots/cube.png" alt="A cube with a green, a blue and a cyan face" width="150"> | <img src="docs/screenshots/scene.png" alt="Textured crates and a four-colored sign on a checkered ground" width="150"> | <img src="docs/screenshots/particles.png" alt="A glowing disc of particles behind two dark pillars" width="150"> | <img src="docs/screenshots/crates.png" alt="A white ball breaking through a wall of orange crates" width="150"> | <img src="docs/screenshots/inventory.png" alt="A red and a blue walker and three yellow things on a gray grid" width="150"> |
| One draw | Mesh, camera, depth | glTF scene | 10k instanced particles | Rapier physics | Two local players |

`just run cube` opens one in a window: the arrows turn the camera, Space pauses, `N` steps a tick, `R` resets, Escape quits.

Pulse does not draw a 2D user interface yet. Menus, toolbars and what a walker carries exist as data a game reports (`pulse inspect ui`, `pulse ui click`, `pulse inspect state`), not on screen. So in the Inventory the keyboard walks only the red walker; the blue one belongs to player 2 and is driven from the command line: `pulse input walker.move --args '{"dx":1,"dz":0}' --role player --player 2 --session S`.

## Quick start

You need Docker, [just](https://github.com/casey/just) and the [Blood 0.0.19](https://github.com/anomalyco/blood#get-started) toolchain. Everything runs in a container with Clang, the Vulkan loader, lavapipe and a virtual display.

```sh
git clone --recurse-submodules https://github.com/michidk/pulse && cd pulse
export BLOOD_HOME=/path/to/blood   # the directory with `blood` and its `std-store`; default ../.blood
PULSE_PULL=1 just build            # the first build pulls the Rust image for the physics library (about 2 GB)
just capture triangle --out triangle.png
just verify                        # the acceptance checks
```

`just --list` shows every recipe. `pulse COMMAND --help` explains a command and `--schema` gives its arguments as JSON. Exit codes: 0 ok, 1 a check failed, 2 a wrong request, 3 conflict, 4 unavailable, 5 timeout, 6 internal.

## Drive it from the command line

A game runs in a named session and is driven by its own actions, one JSON result per call, with no network and no model in the loop. [docs/agents.md](docs/agents.md) is the reference; [`skills/`](skills) teaches an agent the workflow; [`consumers/harbor`](consumers/harbor) is a game outside the engine driven the same way.

```sh
export PATH="$PWD/tools/bin:$PATH"
pulse session start cube --name orbit --headless --paused --json
pulse step 59 --session orbit --json
pulse input camera.orbit --args '{"yaw":15}' --session orbit --json
pulse step 1 --session orbit --json
pulse capture --session orbit --out cube-60.png --json
pulse session stop orbit --json
```

Or give your coding agent this prompt:

```text
Clone https://github.com/michidk/pulse with its submodules, read AGENTS.md and run `just verify`. Then run
`just build`, put tools/bin on PATH, and follow `pulse skills show pulse-explore`. In a game's own project,
`pulse onboard --apply` adds the skills and an AGENTS.md block.
```

## Development

```sh
just check   # type check and lint, both must be clean
just test    # unit tests
just all     # everything a change must pass
```

The code is a Blood workspace: engine packages in [`pkg/`](pkg), demos in [`examples/`](examples), the web build in [`web/`](web) and [`site/`](site). [docs/architecture.md](docs/architecture.md) explains the layers, [STATUS.md](STATUS.md) lists every check with its command (and the [benchmark](STATUS.md#benchmark)), [docs/acceptance.md](docs/acceptance.md) reports the final acceptance, [CONTRIBUTING.md](CONTRIBUTING.md) has starter tasks, and [AGENTS.md](AGENTS.md) is the short version for coding agents.
