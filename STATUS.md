# Status

Last verified 2026-12-23 in the `tools/docker` container on Linux x86-64, at the commit that contains this file.

## Milestones

| Milestone | State | Demo |
|---|---|---|
| M1 triangle | done, with the gaps listed below | `just capture triangle`, `just run triangle` |
| M2 rotating cube | done, with the gaps listed below | `just capture cube --tick 60`, `just run cube` |
| M3 glTF scene | done, with the gaps listed below | `just capture scene`, `just run scene`, `just inspect assets/demo.glb` |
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
| M3: the fixtures are valid glTF | `just validate-assets` (Khronos glTF Validator 2.0.0-dev.3.10, on the host) | `demo.glb`: 0 errors, 0 warnings, 0 infos. `second.glb`: 0 errors, 0 warnings, 1 info (an unused `TEXCOORD_0`) |
| M3: what was loaded | `just verify`, check `scene.asset`; `just inspect assets/demo.glb --json` | pass: 6 nodes, 5 meshes drawn 6 times, 5 surfaces, 2 textures, 22 triangles; the two crates share one mesh; the marker is at the place its three parents (translation, rotation, scale) give; faces without normals are flat |
| M3: textures the right way up, sRGB in, linear lighting, sRGB out | `scene.pixels`, `scene.orientation_negative_control`, `scene.negative_control` | pass: the four quarters of the sign are within 6 of 255 of `texture × (ambient + light × n·l)` computed on the CPU, at the pixels where the camera projects them; asking for an upside-down texture, or leaving out the draws, fails all four |
| M3: camera and light through public controls | `scene.camera`, `scene.camera_moves`, `scene.light`, `scene.light_moves` | pass: with `Input.orbit` the sign is where the turned camera puts it; with `Input.light` turned by π it shows ambient light only; both pictures fail the checks of the unturned state |
| M3: a second GLB without renderer changes | `scene.second_asset` | pass: `assets/second.glb` (interleaved buffer, 8- and 32-bit indices, no hierarchy) loads and draws |
| M3: malformed and unsupported input | `just test` (`pkg/gltf/gltf_tests.blood`); `build/pulse inspect scene --asset README.md` | pass: cut-short files, non-GLB bytes, broken JSON, a required extension (named in the message), an accessor past its buffer, references to nothing, a loop in the nodes and glTF 1.0 are each refused with the right kind; the CLI exits 1 with the message on stderr |
| M3: validation and window | `scene.validation`, `scene.window` | pass |
| M3: entity parents, scene to world, lens and sun | `just test` (`pkg/pulse/app_tests.blood`) | pass |
| Unit tests | `just test` | 25 of 25 pass |
| Acceptance checks | `just verify` | 26 pass, 0 skipped |
| Type check and lint | `just check` | clean |

The frames are in `docs/screenshots`; `just verify` keeps what it looked at in `build/verify`.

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
- **glTF files from other tools.** Only the two fixtures written by `tools/make_assets.py` have been loaded. No file
  exported from Blender or taken from the Khronos sample assets has been tried, and no fuzzing was done.
- **Each refusal of the glTF reader.** Unit tests cover eight kinds of bad input. Sparse accessors, external buffers,
  non-PNG images, non-opaque materials, strips and integer texture coordinates are refused in code that no test runs.
- **Light keys.** `J`, `L`, `I`, `K` feed the same `Input.light` the checks use, but no key was pressed.
- **Large scenes.** One uniform buffer and bind group per draw; nothing was measured.
- **Shader diagnostics** are reported as `file:line:column: message`, but no test feeds a broken shader yet.

## Known issues

- Blood 0.0.19 cannot fetch bgpu as a `.Git` dependency because of the hyphens in its package names, and cannot embed
  files, so `pulse` reads `.wgsl` files at run time and must be started from the root of the repository.
- `xvfb-run` hangs as the first process of a container; `tools/bl` passes `--init` for that reason.
- Docker's own storage can be small. `tools/bl` keeps the container's `/tmp` on the mounted disk and drops the build
  cache after building the image.
- A first release build of bgpu takes about two minutes and needs several GiB of memory.

## Next

1. M4: instanced camera-facing quads with explicit blending in `pulse.gpu` and `pulse.render`.
2. A particle simulation in Blood in two layouts, array of records and struct of arrays, with equal results.
3. `pulse bench particles` with CPU update, extraction and upload, submission and frame intervals, p50 and p95.
