# Status

Last verified 2026-12-23 in the `tools/docker` container on Linux x86-64, at the commit that contains this file.

## Milestones

| Milestone | State | Demo |
|---|---|---|
| M1 triangle | done, with the gaps listed below | `just capture triangle`, `just run triangle` |
| M2 rotating cube | done, with the gaps listed below | `just capture cube --tick 60`, `just run cube` |
| M3 glTF scene | not started | |
| M4 particles | not started | |

## Pins

| What | Version |
|---|---|
| Blood | 0.0.19 (`#5e13f0cd`, store vintage `#c0ae8ad1`); binary sha256 `64eca06fd298496edcc7b99600f6f7dbee20939b64cfa46b2c255155e76c573d` |
| bgpu | `2132429858ed1240686f644073edb432190070f1`, submodule at `third_party/bgpu` |
| Blood `image` package | from Blood v0.0.19, pinned in `package.lock` |
| Container | `ubuntu:24.04` with clang-18, lld-18, libvulkan1, mesa-vulkan-drivers, vulkan-validationlayers, xvfb |
| Vulkan driver | llvmpipe, Mesa 25.2.8-0ubuntu0.24.04.5 (LLVM 20.1.2), software |
| Validation layer | `VK_LAYER_KHRONOS_validation` 1.3.275 |
| Build flags | `blood build --release`, no others |

The container image is not pinned by digest, so Mesa can change when it is rebuilt.

## Verified

| Check | Command | Result |
|---|---|---|
| Upstream bgpu draws on this driver | in a bgpu checkout: `blood build bgpu_hal_examples.main -o hal-examples --release`, then `./hal-examples triangle triangle.rgba` | pass: 256 × 256, clear color at the corners, red, green and blue toward the vertices |
| Pulse builds against bgpu from its own workspace | `just build` | pass |
| Vulkan adapter is found; a missing driver is reported | `just doctor --json`; `build/pulse doctor --json` on a host without Vulkan | exit 0 with `backend: "vulkan"`; exit 1 with `ok: false` |
| M1: the triangle's pixels | `just verify`, check `triangle.pixels` | pass: 10 regions of an 800 × 600 frame read back from Vulkan, 5 inside the face and 5 outside |
| M1: the check fails without the draw | `just verify`, check `triangle.negative_control` | pass: with the draw left out the 5 inside probes fail |
| M1: Vulkan validation | `just verify`, check `triangle.validation` | pass: the loader's log shows the Khronos layer inserted, and it wrote no warning or error |
| M1: window presentation and resize | `just verify`, check `triangle.window` (Xvfb, X11) | pass: 20 frames presented, window resized from 800 × 600 to 640 × 480, surface reconfigured, orderly close |
| M2: outline and faces at two orientations | `just verify`, checks `cube.tick0`, `cube.tick60` | pass: the outline is within 2 pixels of where the camera projects the corners, and every face toward the camera shows its own color at its middle (this is what proves winding, culling and the Y axis) |
| M2: it turns, and a tick is exact | `cube.turns`, `cube.repeatable` | pass: tick 0 and tick 60 differ; tick 60 drawn twice is identical |
| M2: two aspect ratios | `cube.wide`, `cube.proportions` | pass: 423 × 439 pixels at both 800 × 600 and 1200 × 600 |
| M2: the checks fail without the draw | `cube.negative_control` | pass |
| M2: depth decides, not draw order | `cube.occlusion`, `cube.occlusion_negative_control` | pass: near-first and far-first give identical pictures with the near cube in front; with depth off the far cube covers it |
| M2: validation and window | `cube.validation`, `cube.window` | pass |
| M2: pause, single step, reset, input, system order | `just test` (`pkg/pulse/app_tests.blood`) | pass |
| Unit tests | `just test` | 18 of 18 pass |
| Type check and lint | `just check` | clean |

The frame is in `docs/screenshots/triangle.png`; `just verify` keeps what it looked at in `build/verify`.

## Not verified

- **Minimize and restore.** Xvfb has no window manager, so nothing can minimize the window. The code path exists
  (a surface of size zero skips frames and sleeps), but it has not run.
- **What the window shows.** The window check counts presented frames and reads the surface's size. It does not read
  pixels back from the display.
- **Wayland, a real display, a hardware GPU, Windows.** Only X11 on Xvfb with a software driver has run.
- **Upstream `bgpu_examples`** (`hello-window`) has not been built; only the HAL example was.
- **Keys in the window.** Pause, step, reset and orbit are tested on the simulation, not by pressing keys: nothing
  sends key events under Xvfb.
- **Frame pacing.** `just run` follows the clock with whole ticks; no test measures it.
- **Shader diagnostics** are reported as `file:line:column: message`, but no test feeds a broken shader yet.

## Known issues

- Blood 0.0.19 cannot fetch bgpu as a `.Git` dependency because of the hyphens in its package names, and cannot embed
  files, so `pulse` reads `.wgsl` files at run time and must be started from the root of the repository.
- `xvfb-run` hangs as the first process of a container; `tools/bl` passes `--init` for that reason.
- Docker's own storage can be small. `tools/bl` keeps the container's `/tmp` on the mounted disk and drops the build
  cache after building the image.
- A first release build of bgpu takes about two minutes and needs several GiB of memory.

## Next

1. M3: textures, samplers and material bindings in `pulse.gpu`; a lit shader with one directional light and ambient.
2. A glTF 2.0 GLB reader for the documented static subset, into `pulse` meshes, materials and a scene.
3. A small typed ECS for transforms, mesh instances, cameras and lights; `pulse inspect scene`.
