<div align="center">

<img src="docs/assets/pulse.svg" alt="" width="320">

<h1>P U L S E</h1>

**The AI-native game engine.** A cross-platform 3D engine in [Blood](https://github.com/anomalyco/blood) that people and coding agents drive, inspect and test from the command line.

[![Test](https://github.com/michidk/pulse/actions/workflows/test.yml/badge.svg)](https://github.com/michidk/pulse/actions/workflows/test.yml) [![Live demo](https://github.com/michidk/pulse/actions/workflows/pages.yml/badge.svg)](https://michidk.github.io/pulse/) [![Blood](https://img.shields.io/badge/Blood-0.0.23-dc1f3a)](https://github.com/anomalyco/blood/releases/tag/v0.0.23) [![License](https://img.shields.io/badge/license-MIT-dc1f3a)](LICENSE)

### [▶ Play the live demo](https://michidk.github.io/pulse/examples.html)

[Demos](#demos) · [Quick start](#quick-start) · [Drive it from the command line](#drive-it-from-the-command-line) · [Architecture](docs/architecture.md) · [Contributing](CONTRIBUTING.md)

</div>

<br>

<p align="center"><img src="docs/assets/divider.svg" alt="" width="800"></p>

Pulse runs on Windows, macOS, Linux and the web, drawing through [bgpu](https://github.com/Joseluk/bgpu) with Direct3D 12, Metal, Vulkan or OpenGL, and with WebGPU in the browser. Every command runs without a display, prints one JSON object with `--json` and exits with a meaningful code, so a running game can be driven, inspected and checked by a script or an agent as easily as by a person.

- **Headless first.** Software Vulkan and the validation layers come in the dev container: no GPU or display needed.
- **Checked by pixels.** Every render check reads the frame back from the GPU, on every backend.
- **Small layers.** One package knows bgpu, one binary holds the native rights, gameplay code can reach neither.

## Demos

Frames Pulse drew on Vulkan and read back. **[Run them in your browser](https://michidk.github.io/pulse/examples.html)**: the same examples compiled to WebAssembly and drawn with WebGPU, pixel for pixel these pictures.

| [Triangle](examples/triangle) | [Cube](examples/cube) | [Scene](examples/scene) | [Particles](examples/particles) | [Crates](examples/crates) | [Blocks](examples/blocks) | [Lighting](examples/lighting) |
| :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| <img src="docs/screenshots/triangle.png" alt="A triangle with a red, a green and a blue corner" width="150"> | <img src="docs/screenshots/cube.png" alt="A cube with a green, a blue and a cyan face" width="150"> | <img src="docs/screenshots/scene.png" alt="Textured crates and a four-colored sign on a checkered ground" width="150"> | <img src="docs/screenshots/particles.png" alt="A disc of warm and cool dots of light behind two dark pillars" width="150"> | <img src="docs/screenshots/crates.png" alt="A white ball breaking through a wall of orange crates" width="150"> | <img src="docs/screenshots/blocks.png" alt="Grassy hills of blocks with trees and sandy hollows under a blue sky" width="150"> | <img src="docs/screenshots/lighting.png" alt="Rows of red plastic and gold balls, smooth to rough, and a checkered crate, with long evening shadows and colored lamp light" width="150"> |
| One draw | Mesh, camera, depth | glTF scene | 10k particles, HDR bloom | Rapier physics | Endless voxels, first person | PBR, shadows, point lights |

`just run cube` opens one in a window: the arrows turn the camera, Space pauses, `N` steps a tick, `R` resets, Escape quits. In Blocks, an endless world grown chunk by chunk where pigs wander and grunt, `W` `A` `S` `D` walk, Space jumps (`P` pauses), dragging or the arrows look, `3` flies or lands, a click digs and a right click builds, and `4` to `9` choose the block; agents do the same with `pulse input player.walk`, `block.break` and `block.place`.

Pulse draws no 2D user interface yet: menus, toolbars and inventories exist as data a game reports (`pulse inspect ui`, `pulse ui click`), not on screen. That is why the two-player [Inventory](examples/inventory) example is not on the web page. `just run inventory` walks player 1 with the arrows; player 2 moves from the command line with `pulse input walker.move --args '{"dx":1,"dz":0}' --role player --player 2 --session S`.

<p align="center"><img src="docs/assets/divider.svg" alt="" width="800"></p>

## Quick start

You need Docker, [just](https://github.com/casey/just) and the [Blood 0.0.23](https://github.com/anomalyco/blood#get-started) toolchain. Everything runs in a container with Clang, the Vulkan loader, lavapipe and a virtual display.

```sh
git clone --recurse-submodules https://github.com/michidk/pulse && cd pulse
export BLOOD_HOME=/path/to/blood   # the directory with `blood` and its `std-store`; default ../.blood
PULSE_PULL=1 just build            # the first build pulls the Rust image for the physics library (about 2 GB)
just examples                      # each example is its own binary, in build/examples
just capture triangle --out triangle.png
just verify                        # every example's acceptance checks
```

The `pulse` command holds no game: it finds each example's binary through its `pulse-game.json`, as it finds any other game. `just capture` writes `triangle.png` and prints one JSON object with `"ok":true`; `just verify` prints one `pass` line per check and ends with `ok`. `just --list` shows every recipe. `pulse COMMAND --help` explains a command and `--schema` gives its arguments as JSON. Exit codes: 0 ok, 1 a check failed, 2 a wrong request, 3 conflict, 4 unavailable, 5 timeout, 6 internal.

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

<p align="center"><img src="docs/assets/divider.svg" alt="" width="800"></p>

## Development

```sh
just check   # type check and lint, both must be clean
just test    # unit tests
just all     # everything a change must pass
```

The code is a Blood workspace: engine packages in [`pkg/`](pkg), demos in [`examples/`](examples), the web build in [`web/`](web) and [`site/`](site). [docs/architecture.md](docs/architecture.md) explains the layers, [CONTRIBUTING.md](CONTRIBUTING.md) has starter tasks, and [AGENTS.md](AGENTS.md) is the short version for coding agents.

## Native code, child processes and checksums

Pulse is a development engine, not a sandbox for untrusted games or projects. Its native boundary is limited to
bgpu and the graphics/window drivers (`pulse.gpu`, `pulse.platform`), Rapier (`pulse.physics`), browser imports
(`pulse.wasm`), and each executable's entry point. Those entry points declare `ffi: Ffi {}` only to install native
providers inside `provide { std.Unsafe }`; gameplay and the engine's pure packages receive no such authority.
`allow_ffi` grants are limited to these dependencies and their wrappers, checked by `tests/boundary.test.js`.
The [architecture guide](docs/architecture.md#rules-the-compiler-enforces) describes the checks and remaining trust.
`pulse.platform` also opens ALSA (`libasound.so.2`) at run time to play sound.

The CLI starts the local game binary named in a project's `pulse-game.json` to run a game or serve a session.
Verification starts that same game's executable directly for a validation capture, with `VK_LOADER_DEBUG=layer`
in its child environment and a two-minute timeout. Executable paths and arguments are passed separately, never
interpreted by a shell. Only open projects, manifests and game binaries you trust: a child program runs with your
user's access, not inside Blood's capability boundary.

The `sha256:` values in state, instance buffers, assets and recordings are reproducibility checksums, not signatures,
password hashes or proof that a file or peer is trustworthy. They use Blood's unaudited `std.crypto` and must not
protect secrets or authenticate data. Session access is checked through local socket permissions and peer credentials,
not these digests. Do not treat Pulse's native dependencies or checksum implementation as audited security software.

## License

MIT, see [LICENSE](LICENSE). bgpu, Rapier and the other third-party code keep their own licenses: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
