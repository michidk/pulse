# Status

Last verified 2026-12-23 in the `tools/docker` container on Linux x86-64, at the commit that contains this file.

## Milestones

| Milestone | State | Demo |
|---|---|---|
| M1 triangle | done, with the gaps listed below | `just capture triangle`, `just run triangle` |
| M2 rotating cube | done, with the gaps listed below | `just capture cube --tick 60`, `just run cube` |
| M3 glTF scene | done, with the gaps listed below | `just capture scene`, `just run scene`, `just inspect assets/demo.glb` |
| M4 particles | done, with the gaps listed below | `just capture particles --tick 240`, `just run particles`, `just bench` |
| Physics (Rapier) | done, with the gaps listed below | `just capture crates --tick 45`, `just run crates` |

## Pins

| What | Version |
|---|---|
| Blood | 0.0.19 (`#5e13f0cd`, store vintage `#c0ae8ad1`); binary sha256 `64eca06fd298496edcc7b99600f6f7dbee20939b64cfa46b2c255155e76c573d` |
| bgpu | `2132429858ed1240686f644073edb432190070f1`, submodule at `third_party/bgpu` |
| Rapier | `rapier3d` 0.36.1 with `enhanced-determinism`, and its dependencies as pinned in `pkg/physics/native/Cargo.lock`; built with Rust 1.100.1 |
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
| M4: warm and cool light under a dark sky | `just verify`, checks `particles.pixels`, `particles.repeatable`, `particles.negative_control` | pass: at tick 240, 64,546 pixels glow, 21,405 warm and 14,618 cool; the fixed seed gives identical pixels twice; without the instanced draw nothing glows |
| M4: the two layouts give equal results | `particles.layouts`; `just test` (`examples/particles`) | pass: after 120 ticks of 10,000 particles, records and columns have the same checksum, the same instance bytes and the same pixels |
| M4: pointer and presets through public controls | `particles.attractor`, `particles.presets` | pass: at tick 120 the middle of the light is at x = 214, 406 and 584 for the pointer on the left, absent and on the right; keys 1, 2, 3 draw 1,000, 10,000 and 100,000 instances in one draw each |
| M4: explicit blending | `particles.blending` | pass: one light reads (124, 89, 63) and two in one place (149, 149, 160), both exactly the sRGB encoding of the linear sum |
| M4: depth against the scene | `particles.depth`, `particles.depth_negative_control` | pass: a cube in front of a light keeps exactly its own color (149, 39, 39); with the depth test off the light shines through |
| M4: pause, step, fixed-seed reset, presets | `just test` (`examples/particles/particles_tests.blood`) | pass |
| M4: the benchmark runs and agrees with itself | `particles.bench`; `just bench --counts 1000,10000,100000 --seed 17 --json` | pass: exit 0, `layouts_equal: true`, six runs, raw CSV written |
| M4: validation and window | `particles.validation`, `particles.window` | pass |
| Physics: bodies fall, rest and repeat | `just test` (`pkg/physics`) | pass: a crate dropped from 2 m rests at a height of 0.5; the same bodies and steps give bit-equal poses |
| Physics: Rapier's poses reach the pixels | `crates.poses`, `crates.poses_negative_control` | pass: five crates show their colors where Rapier has them at ticks 0, 20 and 240; the picture at tick 240 fails all 5 checks of the poses at tick 0 |
| Physics: the demo | `crates.pixels`, `crates.validation`, `crates.window` | pass: the ball moves crates by more than 0.3 m, the picture is the same twice, 22 draws for 22 bodies |
| Unit tests | `just test` | 34 of 34 pass |
| Acceptance checks | `just verify` | 43 pass, 0 skipped |
| Type check and lint | `just check` | clean |

The frames are in `docs/screenshots`; `just verify` keeps what it looked at in `build/verify`.

## Benchmark

`just bench --counts 1000,10000,100000 --seed 17 --json`, on 2026-12-23: llvmpipe (LLVM 20.1.2, 256 bits), Mesa
25.2.8, in the container on a VM with 8 shared virtual CPUs. 120 frames after 10 of warmup, 800 × 600 off screen.
Milliseconds as p50 / p95.

| Particles | Layout | Update | Extract | Upload | Submit | Wait | Frame |
|---|---|---|---|---|---|---|---|
| 1,000 | records | 0.007 / 0.020 | 0.020 / 0.052 | 0.036 / 0.056 | 0.094 / 0.142 | 2.678 / 3.915 | 2.844 / 4.117 |
| 1,000 | columns | 0.004 / 0.011 | 0.020 / 0.039 | 0.026 / 0.043 | 0.074 / 0.120 | 2.358 / 2.816 | 2.501 / 2.940 |
| 10,000 | records | 0.061 / 0.101 | 0.150 / 0.216 | 0.088 / 0.124 | 0.132 / 0.179 | 12.512 / 19.296 | 12.989 / 19.783 |
| 10,000 | columns | 0.035 / 0.067 | 0.146 / 0.229 | 0.073 / 0.110 | 0.119 / 0.161 | 10.434 / 14.155 | 10.822 / 14.543 |
| 100,000 | records | 0.570 / 0.642 | 1.275 / 1.846 | 0.320 / 0.462 | 0.132 / 0.176 | 79.138 / 99.167 | 81.232 / 102.331 |
| 100,000 | columns | 0.286 / 0.411 | 1.339 / 2.448 | 0.318 / 0.514 | 0.134 / 0.195 | 75.721 / 108.603 | 78.089 / 112.209 |

What these numbers are, and are not:

- **Not GPU performance.** The adapter is a CPU. `wait` is a software rasterizer adding up to 100,000 blended squares,
  and it is nearly all of the frame. No hardware GPU has run this.
- **One run.** Nothing was repeated, the machine is shared, and the 1,000-particle rows are near the noise of the
  clock (see the p95 of the columns row). Read ratios, not digits.
- **Time on the GPU is not measured.** `gpu_ms` is `null`: no timestamp queries.
- **What holds on this machine:** the update is 1.7 to 2.0 times as fast in columns at 10,000 and 100,000 particles;
  extraction (the instance record of each particle written in place) costs two to five times the update and is about
  the same from either layout; upload and submission are small. Both layouts ended with the same checksum at every
  count. Writing the records in place instead of pushing each float made extraction about 2.7 times as fast.
- The raw numbers of every frame are in `build/bench/particles-seed17.csv` after a run; they are not in the repository.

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
- **Particles in a window.** The window check shows 20 frames; nobody moved a pointer or pressed 1, 2, 3. The same
  input reaches the simulation in the checks, through `pulse.Input`.
- **Frame intervals on a display.** The benchmark draws off screen; presentation and vertical sync were not timed.
- **Light keys.** `J`, `L`, `I`, `K` feed the same `Input.light` the checks use, but no key was pressed.
- **Large scenes.** One uniform buffer and bind group per draw; nothing was measured.
- **Physics beyond boxes and balls.** Only fixed and dynamic boxes and balls exist: no joints, meshes, queries,
  collision events, sleeping control, or bodies added or removed after tick 0.
- **Physics across machines.** Poses are bit-equal between runs in this container. Rapier's `enhanced-determinism`
  promises the same across platforms; that was not tried.
- **Physics speed.** Nothing was timed.
- **Shader diagnostics** are reported as `file:line:column: message`, but no test feeds a broken shader yet.

## Known issues

- Blood 0.0.19 cannot fetch bgpu as a `.Git` dependency because of the hyphens in its package names, and cannot embed
  files, so `pulse` reads `.wgsl` files at run time and must be started from the root of the repository.
- `xvfb-run` hangs as the first process of a container; `tools/bl` passes `--init` for that reason.
- Docker's own storage can be small. `tools/bl` keeps the container's `/tmp` on the mounted disk and drops the build
  cache after building the image.
- Cargo's own cache directory cannot be used from the Rust container, so `tools/cargo` keeps its target directory in
  `../.blood-home/cargo-target`. The Rust image (2.2 GB) is never pulled unless `PULSE_PULL=1` is set.
- A first release build of bgpu takes about two minutes and needs several GiB of memory.

## Next

The four milestones and the physics integration are done. What would make the claims stronger, most useful first:

1. Run `just verify` and `just bench` on a hardware Vulkan GPU, and on a real display.
2. Load glTF files from other tools (Blender, the Khronos sample assets) and add tests for the refusals no test runs.
3. Wire timestamp queries so that the benchmark reports time on the GPU.
4. Physics: collision events and bodies that come and go, when a demo needs them.
