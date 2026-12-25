# Status

Last verified 2026-12-24 in the `tools/docker` container on Linux x86-64, at the commit that contains this file.

## Milestones

| Milestone | State | Demo |
|---|---|---|
| M1 triangle | done, with the gaps listed below | `just capture triangle`, `just run triangle` |
| M2 rotating cube | done, with the gaps listed below | `just capture cube --tick 60`, `just run cube` |
| M3 glTF scene | done, with the gaps listed below | `just capture scene`, `just run scene`, `just inspect assets/demo.glb` |
| M4 particles | done, with the gaps listed below | `just capture particles --tick 240`, `just run particles`, `just bench` |
| Physics (Rapier) | done, with the gaps listed below | `just capture crates --tick 45`, `just run crates` |
| Web page (WebAssembly, WebGPU) | done, with the gaps listed below | `just web`, `just serve-web`; published at https://michidk.github.io/pulse/ |
| CLI control and agent skills, step 1 | done: registry, discovery, sessions, input, step, state, cursors, waits, batches, retries, roles, two skills | `just test-session`; [docs/agents.md](docs/agents.md) |
| CLI control, steps 2 to 4 | partly: see "Not verified" | |

## Pins

| What | Version |
|---|---|
| Blood | 0.0.23 (`#304e45c1`, store vintage `#ce5d0f30`); binary sha256 `94a976eface5c6d2aa6e47ecc67791e0efbd041c6cc01b56c430428855e3d654` |
| bgpu | `7bcc2f3e5b127e0bac513595fb6d5782a4a56893`, submodule at `third_party/bgpu` |
| Rapier | `rapier3d` 0.36.1 with `enhanced-determinism`, and its dependencies as pinned in `pkg/physics/native/Cargo.lock`; built with Rust 1.100.1 |
| Blood `image` package | from Blood v0.0.23, pinned in `package.lock` |
| Container | `ubuntu:24.04` with clang-18, lld-18, libvulkan1, mesa-vulkan-drivers, libegl1, libgl1-mesa-dri, vulkan-validationlayers, xvfb |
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
| M3: malformed and unsupported input | `just test` (`pkg/gltf/gltf_tests.blood`); `build/pulse inspect scene --asset README.md` | pass: cut-short files, non-GLB bytes, broken JSON, a required extension (named in the message), an accessor past its buffer, references to nothing, a loop in the nodes, glTF 1.0, sparse accessors, external buffers and images, strips, whole-number texture coordinates, a second set of them, blended materials, WebP images and broken JPEG bytes are each refused with the right kind; the CLI exits 1 with the message on stderr |
| M3: validation and window | `scene.validation`, `scene.window` | pass |
| M3: entity parents, scene to world, lens and sun | `just test` (`pkg/pulse/app_tests.blood`) | pass |
| M4: warm and cool light under a dark sky | `just verify`, checks `particles.pixels`, `particles.repeatable`, `particles.negative_control` | pass: at tick 240, with bloom and the ACES curve, 59,692 pixels glow, 22,205 warm and 15,588 cool; the fixed seed gives identical pixels twice; without the instanced draw nothing glows |
| M4: the two layouts give equal results | `particles.layouts`; `just test` (`examples/particles`) | pass: after 120 ticks of 10,000 particles, records and columns have the same checksum, the same instance bytes and the same pixels |
| M4: pointer and presets through public controls | `particles.attractor`, `particles.presets` | pass: at tick 120 the middle of the light is at x = 199, 406 and 592 for the pointer at x = 160, absent and at x = 640 (the attractor is the point of the cloud's level plane under the pointer, found by a ray from the camera); keys 1, 2, 3 draw 1,000, 10,000 and 100,000 instances in one draw each |
| M4: explicit blending | `particles.blending` | pass: one light reads (124, 89, 63) and two in one place (149, 149, 160), both exactly the sRGB encoding of the linear sum |
| M4: depth against the scene | `particles.depth`, `particles.depth_negative_control` | pass: a cube in front of a light keeps exactly its own color (149, 39, 39); with the depth test off the light shines through |
| M4: pause, step, fixed-seed reset, presets | `just test` (`examples/particles/particles_tests.blood`) | pass |
| M4: the benchmark runs and agrees with itself | `particles.bench`; `just bench --counts 1000,10000,100000 --seed 17 --json` | pass: exit 0, `layouts_equal: true`, six runs, raw CSV written |
| M4: validation and window | `particles.validation`, `particles.window` | pass |
| Post processing: HDR, tone mapping and bloom | `just verify`, checks `post.hdr_alone`, `post.tonemapping`, `post.bloom`, `post.bloom_negative_control` | pass: through the HDR picture with nothing else on, no channel moves by more than 1; a light of (3, 1, 0.25) reads (255, 255, 137) cut off, (225, 187, 124) with Reinhard and (250, 232, 164) with ACES, each within 1 of the CPU's value; 40 pixels beside a small light the red is 34 with bloom and 0 without it or with an intensity of 0 |
| Post processing: the plan, its bytes and its shader | `just test` (`pkg/web/wire_tests.blood`, `pkg/render/shaders_tests.blood`) | pass: a 16 × 8 picture gets two bloom pictures and four steps, carried after the draws; `PostPass` lies where `post_plan` writes; the shader compiles under bnaga with `fs_down`, `fs_up` and `fs_finish` |
| Physics: bodies fall, rest and repeat | `just test` (`pkg/physics`) | pass: a crate dropped from 2 m rests at a height of 0.5; the same bodies and steps give bit-equal poses |
| Physics: the Rapier seam refuses what it cannot trust | `just test` (`cargo test` in `pkg/physics/native`) | pass: freed, stale and made-up handles do nothing, closing twice too; a reused slot is not reached by an old handle; NaN, infinite, zero or negative sizes, a zero rotation, negative density and a wrong length are refused, and the bodies after a refused one keep their numbers |
| Shaders compile, and the prelude matches the bytes Pulse writes | `just test` (`pkg/render/shaders_tests.blood`) | pass: every shader of the examples and of harbor compiles with `pulse.SHADER_PRELUDE` under bnaga; `Object` is 256 bytes with fields at 0, 64, 128, 192, 208, 224 and 240, `Sprites` 96 bytes at 0, 64 and 80, as `object_bytes` and `sprite_bytes` write; a shader that declares `Object` again is refused at its line |
| The safety boundary | `tests/boundary.test.js` | pass: only the six trusted packages declare `ffi`, only they and `pulse.render` and `pulse.host` have `allow_ffi`, only the six system packages hold capabilities; giving the cube a capability fails it |
| Physics: Rapier's poses reach the pixels | `crates.poses`, `crates.poses_negative_control` | pass: five crates show their colors where Rapier has them at ticks 0, 20 and 240; the picture at tick 240 fails all 5 checks of the poses at tick 0 |
| Physics: the demo | `crates.pixels`, `crates.validation`, `crates.window` | pass: the ball moves crates by more than 0.3 m, the picture is the same twice, 22 draws for 22 bodies |
| M3: mirrored and two-sided parts, a camera that frames any scene | `just test` (`pkg/pulse`, `pkg/gltf`) | pass |
| M4: the pass is timed by the GPU's clock | `just test` (`pkg/gpu`), with validation on; `just bench` | pass: two timestamps in order, nothing reported by the validation layers |
| Every check on Windows and macOS | the `Windows and macOS` workflow: `pulse verify` on `windows-2025` and `macos-15` | pass: every check but the six `*.validation`, on Direct3D 12 (WARP, "Microsoft Basic Render Driver") and on Metal ("Apple Paravirtual device"), real windows included |
| Every check on OpenGL | `WGPU_BACKEND=gl just verify` (llvmpipe through EGL, Mesa 25.2.8) | pass: every check but the six `*.validation`, which are skipped because they read Vulkan's validation layer; the windows too, under Xvfb |
| Web: every example runs in the page's modules | `just test-web` (Bun, no GPU) | pass: 7 of 7; all five examples on the page (every one but inventory) start, step 30 ticks, make frames that parse and reset; the crates move through the Rapier module the same way twice; a file that is not GLB is refused with the reader's message |
| Web: the page draws what the desktop draws | `just verify-web` (Deno 2.9.10 WebGPU on llvmpipe) | pass: triangle (tick 0), cube (60), scene (0), particles (240, through bloom and tone mapping) and crates (45) each have 0 of 480,000 pixels unlike `pulse capture`; no validation error; the negative control (crates at tick 45 against tick 0) differs in 84,813 pixels |
| Web: the byte layout | `just test` (`pkg/web`) | pass |
| CLI: one registry for help, schemas, parsing and the host's checks | `just test` (`pkg/host/registry_tests.blood`) | pass: every command's example parses as its own command; arguments are typed, defaulted and range checked; the host refuses the same wrong requests |
| CLI: the walkthrough on the cube, and its replay | `just test-session` (`tests/session.test.js`) | pass: observe reports 59 with `camera.orbit` queued; capture and inspect both report 60 with one digest; the camera's yaw is 15 degrees more than in the same run without the action; a second session with the same seed and actions has the same digest |
| CLI: retries, refusals, cursors, waits, batches | `just test-session` | pass: a step and an action retried with their request id run once and give the same reply, another command under the same id is a conflict (exit 3); unknown actions (4), arguments out of range or unknown (2), a missing session (4), a role that may not (4) and a taken name (3) change nothing; reading as an observer never moves time; cursors give changes and events, a stale one or one from before a reset resyncs; a paused wait finds the cube's first turn at tick 419 and times out (5) after 10 more; `wait --until 'state.tick >= 30'` stops at tick 30, one that cannot hold times out (5) with the last value, and a bad or missing condition is refused (2); a batch stops at a failed assert (1); the same batch in the nested `args` form (`ticks`, `params`, `eq`, `gt`, `clock.tick`) completes, and an unknown operation, an argument out of range, an assert without a comparison or an operation that is not an object is refused (2) before any tick runs; errors name the argument (`args.yaw`, `limit`, `[0].count`, `state.tick`), what it should be and what it was |
| CLI: held controls | `just test-session` (`tests/controls.test.js`) | pass: `press Right --ticks 10` turns the camera by exactly 10 × 0.03 rad and ends by itself at tick 10; a key and a stick at once add up; an open hold outside `play`, an unknown control, a value for a key (2) and a control the game does not read (4) are refused; controls held through `pulse play` are let go when its stdin ends and when the client is killed with SIGKILL, and 10 more ticks then leave the camera where it was; release and reset let go |
| CLI: device events | `just test-session` (`tests/controls.test.js`), `just test` (`pkg/pulse/devices_tests.blood`, `pkg/host/window_tests.blood`) | pass: `event key-down Right --ticks 10` and `press Right --ticks 10` give the same digest; a left drag of 200 of 800 pixels turns the camera 45 degrees, 2 wheel lines take the distance to 0.81 of what it was, and a move the cube does not read is reported as ignored; in the particles a move reaches `pointer.move` and typing `1` selects 1000 particles; an unknown key and a move outside the picture are refused (2), an open hold outside `play` is refused, an unbound key does nothing; a key held through `play` is let go by its key-up |
| Queries and change tracking | `just test` (`pkg/host/registry_tests.blood`, `pkg/pulse/app_tests.blood`) | pass: a query filters by tag, by a relationship component and by distance, together or alone, and gives its revision; a bad point, a missing distance, a relationship without a reference and one from another world are refused; a watched field names the system and tick that last changed it, watching it twice watches it once, and a reset starts it again |
| Two local players | `just test-session` (`tests/players.test.js`), `just verify` (`inventory.*`) | pass: in the inventory example each player token moves its own walker, takes only what lies under it (4 otherwise), reads its own inventory but not the other's (`hidden` names the other's), and may not equip from the other's walker (4); an observer reads neither; player 3 of two is refused (4); held arrow keys walk the first walker one cell; a recording keeps who sent each action and replays matched; the first walker is drawn red at its cell and, after a tick of the arrows, at the next cell and not the old one (negative control), with validation layers clean and in a window |
| Simulation-only sessions | `just test-session` (`tests/session.test.js`) | pass: a `--simulation-only` cube reaches the digest of a drawing session after the same 30 ticks, says so in its status, and refuses capture, pick and profile (4); with `--visible` it is refused (2) |
| UI hit tests and focus | `just test` (`pkg/pulse/ui_tests.blood`, `pkg/host/registry_tests.blood`) | pass: the topmost visible node under a point is hit (later over earlier, children over parents, hidden ones and what they hold skipped); a click focuses it and gives its action, a disabled one gives none, text reaches a focused text box with `text` added, Tab and Enter move and choose, a click off the UI drops the focus; a label two nodes share is a conflict naming both, and a covered node names the one over it |
| CLI: visible sessions | `just test-session` (`tests/visible.test.js`, under Xvfb in the dev container); by hand with xdotool | pass: `session start --visible` shows more than 5 frames, a key event and 10 steps turn the camera, capture still draws, and stop ends it; `pulse run cube --attach NAME` answers as a running visible session whose tick moves, and returns 0 when that session is stopped. By hand under Xvfb, a real mouse drag in the window applied `camera.orbit` (yaw -45) and a wheel click `camera.zoom` (5 to 4.5), logged as `input.queued` and `input.applied`. Not tried on a real display |
| Gamepads in a window | `just test` (`pkg/platform/gamepad_tests.blood`, `pkg/host/window_tests.blood`) | pass: the Linux joystick events parse into axes and buttons, and axis 0/1 and buttons 1 to 9 map to `stick.x`, `stick.y` and the number keys. No real gamepad has been tried |
| UI tree for an example | `just test-session` (`tests/controls.test.js`) | pass: the particles report a toolbar with three size buttons, 10000 selected; taking the first button's action selects it; the cube reports no UI (`unavailable`) |
| CLI: entities | `tests/harbor.test.js`; by hand on crates (`pulse query --has mesh --fields transform.position --limit 2 --session S`) | pass: a page of 2 of 22 with `next`; `describe components` counts transform 24, mesh 22, lens 1, sun 1; a reference from before a reset is refused as a conflict (exit 3) |
| CLI: recordings, replay, restore, forks | `just test-session` (`tests/timeline.test.js`) | pass: a recording of the cube (an orbit and a held key at tick 31) and of the crates replays in a new session with all 60 and 50 ticks equal; the same actions one tick later are caught at tick 31 in `frame.camera`, and the kept session waits there; a recorded position of crate `body 1` changed at tick 30 is found as that one entity and field; recordings name the tick rate (60) and the SHA-256 of the scene file the game loaded; format version 2 (2), an action the game no longer has (4, in the cube and in harbor) and a recording of another game (3) are refused; `restore 25` gives the digest the session had at tick 30 after 5 steps and drops the orbit at 31; a fork at tick 20 has the digest of tick 20 and leaves its source at 60; harbor forks from its own project; without `--record` only the start and the end are compared, and `record` says so |
| CLI: edits with preview, revisions and undo | `just test-session` (`tests/edits.test.js`) | pass: harbor lists its two edits and the crates none; a preview changes nothing and its commit gives the previewed digest; an edit on an old revision is refused (3); a list with one edit onto the rocks is refused (4) and changes nothing, bad arguments are refused (2); two undos give back the digests before each edit, a third is refused (4), and an undo after a step is refused (3); a replay of a recording makes the same edits and undos and matches, and one with an edit the game no longer has is refused (4) |
| CLI: visible entities and pixel pick | `just test-session` (`tests/pick.test.js`) | pass: capture names the entity of every crate it lists; the pixel in the middle of crate 1's bounds is an opaque cube drawn by an entity whose bounds cover it, and `inspect entity` gives the same name; a pixel of harbor's boat is the boat until `boat.place` moves it away; in the particles, the opaque cube comes first and the 10,000 additive particles over it second; a background pixel has no hits, and a pixel outside the picture is refused (2) |
| CLI: scenario tests | `just test` (`pkg/host/scenario_tests.blood`), `just test-session` (`tests/scenario.test.js`) | pass: `scenarios/harbor-delivery.pulse` passes in 400 ticks with its goals met at ticks 342 and 360; a lower speed limit fails as `invariant` at tick 30, an order that cannot happen as `event_order` at tick 2, an earlier deadline as `deadline` at tick 300, and a turn of the rudder as `forbidden_event` (`boat.aground`) at tick 195, each with its line, exit 1 and a recording whose `repro` command replays it to that same tick; a kept session stays at the failing tick; an action that cannot be taken at its tick, or does not exist, is `setup` (exit 4), and a line that does not parse is `invalid` (exit 2), as is a scenario that checks nothing; a run over `--timeout-ms` is `timeout` (5) and a game process killed during the run is `crash` (6); in a session of another game the scenario is refused (3) |
| A game outside the engine | `just test` (`consumers/harbor`), `just test-session` (`tests/harbor.test.js`) | pass: harbor is found by its `pulse-game.json` and started by its own binary; its six actions come from the game with their checks (2) and reasons (4); a loaded crate's old reference is stale (3, "now generation 2") and the new one answers; a load retried with its request id runs once (one `cargo.loaded`); its menu is a UI tree whose buttons send `menu.choose`; `pulse ui click --label Resume` goes through the hit test and closes it, a click on the hidden menu (4) or on an empty point (2) is refused, and `ui navigate` moves the focus; `observe` gives the screen, the boat as actor with the crates nearest first, the objective, and the available and unavailable actions; a crate in the hold is found by `--related aboard:REF`, `--tag cargo` and `--near` the boat, a second page at the first page's `--revision` answers and one after the session moved is a conflict (3); `track` names `steer` as the last writer of `boat.x` and `actions` of `delivered` at the tick it changed, refuses an observer (4) and a path outside `state.game` (2); an agent's loop sails to the east pier, waits for `boat.docked` and delivers; its schedule lists reads and writes |
| CLI: the skills | `just test-session` (`tests/skills.test.js`) | pass: every `pulse` command shown in `pulse-explore`, `pulse-play`, `pulse-extend`, `pulse-debug`, `pulse-test` and `pulse-profile` runs and succeeds in order; `pulse skills check` reports a command that does not parse and a wrong name; `pulse skills export` previews, applies, and keeps a file someone edited (exit 3) |
| CLI: profiling | `just test-session` (`tests/profile.test.js`) | pass: 20 ticks of the particles after 3 of warmup report `preset`, `attract` and `move` with p50 ≤ p95, physics, the four render parts, 4 draws and 10,003 instances, and a CSV of 20 rows; a profiled crates session ends with the same digest as the same 12 ticks stepped without profiling; an observer is refused (4), one tick is refused (2), and neither moves the clock |
| CLI: what profiling costs | `pulse bench particles --counts 1000,10000,100000 --seed 17 --profiling`, by hand on 2026-12-24 | pass: timed over untimed, columns, 120 frames: update p50 ×1.025, ×1.041, ×1.001 and frame p50 ×0.994, ×0.986, ×1.019 at 1,000, 10,000 and 100,000 particles; inside the noise of one run (update mean ×0.944, ×0.925, ×1.008); every run of a count ended with the same positions. llvmpipe, so this is CPU time |
| CLI: installation and onboarding | `just test-session` (`tests/external.test.js`, `tests/skills.test.js`), `just test` (`pkg/cli/discover_tests.blood`) | pass: `just dist` gives `bin/pulse` with the skills, shaders and assets (5.1 MB packed); in a project with its own AGENTS.md, `pulse onboard` lists the six skills to create and the block to append and writes nothing, `--apply` writes them and keeps the project's notes, a second run keeps everything, and a block someone edited is a conflict (exit 3) and stays as it was; this repository's AGENTS.md holds the shipped block |
| A game in a project of its own | `just test-session` (`tests/external.test.js`) | pass: harbor copied to `build/external/harbor` with its own workspace and the engine's packages vendored under `third_party/pulse` builds there (54 s); with only the installed `pulse`, `games list --project .` finds it, a session plays and records 60 ticks, the recording replays matched, and the delivery scenario passes with its goals met at ticks 342 and 360 |
| Acceptance: roles, hidden state, a locked gate, an equip rule | `just test-session` (`tests/external.test.js`) | pass: in the external harbor, `boat.equip` before the boat has docked is refused with the same reason through `input` and through `batch` as a player, and taken after; a developer reads `game.voyage` (31 after 31 ticks with a crate aboard) and `game.inspection`; a player gets the state without `game.inspection`, `hidden: ["game.inspection"]`, another digest, a failed assert on that path, and refusals for `record` and `edit` (4); `gate.open` is refused for a player and a developer alike until a crate is delivered |
| Acceptance: a one-tick defect and a visual-only defect | `just test-session` (`tests/external.test.js`) | pass: a build that opens the gate during tick 100 only still passes the delivery scenario, and the replay of a recorded winning run finds it at tick 100 in `game.gate_open` (5 to 9 s from the edit to the replay's answer, rebuild included); a shader without its ambient term replays matched with the same digest and draws another PNG, while the right shader draws the same bytes again |
| Acceptance: forbidden events, a missing action, debugger edits | `just test-session` (`tests/external.test.js`) | pass: the winning scenario with `forbid boat.docked` fails as `forbidden_event`; without its `cargo.unload` it fails as `deadline`; in a session where a developer moved the boat with an edit, `pulse test` starts the world again and still fails as `deadline` |
| Acceptance: fresh agent trials | two, run by hand, reported in [docs/acceptance.md](docs/acceptance.md) | done once each: with only the onboarded external project, the installed `pulse` and a plain-language objective, a Claude Sonnet subagent delivered a crate, recorded the run and replayed it matched (70 calls, 2 refused); another reproduced a menu bug through `pulse ui`, fixed the source, rebuilt and verified the fix, and its recording replayed matched (50 calls, 9 failed on one quoting mistake). Both recordings replay matched here too. Not an isolated evaluator |
| Unit tests | `just test` | 56 of 56 pass (52 in `pkg` and `examples`, 4 in `consumers/harbor`) |
| Acceptance checks | `just verify` | 43 pass, 0 skipped |
| Type check and lint | `just check` | clean |

The frames are in `docs/screenshots`; `just verify` keeps what it looked at in `build/verify`.

## Benchmark

`pulse bench particles --counts 1000,10000,100000 --seed 17 --profiling`, on 2026-12-24: llvmpipe (LLVM 20.1.2, 256
bits), Mesa 25.2.8, in the container on a VM with 8 shared virtual CPUs. 120 frames after 10 of warmup, 800 × 600 off
screen. Update is one whole tick (`preset`, `attract`, `move`); "timed" runs it with every system timed, as
`pulse profile` does. Milliseconds as p50 / p95.

| Particles | Layout | Update | Extract | Upload | Submit | Wait | GPU pass | Frame |
|---|---|---|---|---|---|---|---|---|
| 1,000 | records | 0.007 / 0.018 | 0.018 / 0.045 | 0.025 / 0.050 | 0.070 / 0.139 | 2.426 / 3.224 | 2.246 / 2.934 | 2.554 / 3.419 |
| 1,000 | columns | 0.004 / 0.008 | 0.018 / 0.037 | 0.024 / 0.046 | 0.073 / 0.125 | 2.431 / 3.107 | 2.254 / 2.881 | 2.570 / 3.322 |
| 1,000 | columns, timed | 0.004 / 0.006 | 0.017 / 0.040 | 0.023 / 0.044 | 0.066 / 0.114 | 2.428 / 2.876 | 2.242 / 2.666 | 2.554 / 3.081 |
| 10,000 | records | 0.058 / 0.073 | 0.116 / 0.186 | 0.066 / 0.099 | 0.114 / 0.165 | 8.932 / 11.245 | 8.692 / 10.812 | 9.328 / 11.414 |
| 10,000 | columns | 0.028 / 0.051 | 0.143 / 0.236 | 0.068 / 0.104 | 0.123 / 0.181 | 9.451 / 14.777 | 9.229 / 14.093 | 9.832 / 15.313 |
| 10,000 | columns, timed | 0.030 / 0.042 | 0.124 / 0.201 | 0.067 / 0.090 | 0.117 / 0.157 | 9.297 / 11.087 | 9.058 / 10.595 | 9.690 / 11.461 |
| 100,000 | records | 0.550 / 0.602 | 1.184 / 1.803 | 0.268 / 0.385 | 0.128 / 0.185 | 59.527 / 75.424 | 58.964 / 74.784 | 61.627 / 77.912 |
| 100,000 | columns | 0.252 / 0.325 | 1.268 / 1.620 | 0.267 / 0.354 | 0.130 / 0.180 | 59.379 / 66.506 | 58.786 / 65.915 | 61.329 / 68.403 |
| 100,000 | columns, timed | 0.252 / 0.327 | 1.272 / 2.030 | 0.272 / 0.346 | 0.127 / 0.174 | 60.487 / 72.141 | 59.881 / 71.523 | 62.499 / 74.345 |

What these numbers are, and are not:

- **Not GPU performance.** The adapter is a CPU. `wait` is a software rasterizer adding up to 100,000 blended squares,
  and it is nearly all of the frame. No hardware GPU has run this.
- **One run.** Nothing was repeated, the machine is shared, and the 1,000-particle rows are near the noise of the
  clock (see the p95 of the columns row). Read ratios, not digits.
- **`GPU pass` is the adapter's own clock** (timestamp queries at the start and the end of the pass). Here the
  adapter is a CPU, so it is CPU time too, a little less than `wait`. On a hardware GPU it would be time on the GPU.
- **What holds on this machine:** the update is about twice as fast in columns at 10,000 and 100,000 particles;
  extraction (the instance record of each particle written in place) costs two to five times the update and is about
  the same from either layout; upload and submission are small. Both layouts ended with the same checksum at every
  count, timed or not. Timing the systems costs nothing that one run can tell apart from noise. Writing the records
  in place instead of pushing each float made extraction about 2.7 times as fast.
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
- **glTF files from other tools, by hand only.** 23 models of the Khronos glTF Sample Assets were loaded once with
  `just inspect`, and 12 of them drawn and looked at (Duck, DamagedHelmet, CesiumMilkTruck, Fox, Lantern, Avocado,
  BrainStem, BoxVertexColors, and the Orientation, TextureCoordinate and NegativeScale tests): all were right, without
  their vertex colors, animations and non-color textures. `AlphaBlendModeTest` is refused for its blended materials. The models are not in the repository, so no
  test repeats this. Nothing exported from Blender was tried, and no fuzzing was done.
- **JPEG textures and mirrored nodes in pixels.** Both were seen to be right in the Khronos models. The automated
  tests cover only the flags (`mirrored`, `two_sided`) and the refusal of broken JPEG bytes.
- **Refusals no test runs:** fans, points and lines (strips are tested), data URIs, and an accessor without a
  buffer view.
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
- **The web page in a browser.** No browser with a WebGPU adapter has opened it: the browser here has none, and it
  showed the page's fallback (the desktop screenshot and a message). Chrome compiles WGSL with Tint, not with naga as
  Deno and bgpu do, so a shader Tint refuses would only show there. Keys, dragging and the pointer were not tried.
- **Shader diagnostics** are reported as `file:line:column: message`. bnaga's are tested
  (`pkg/render/shaders_tests.blood`); no test feeds a broken shader to `Gpu.create_pipeline` yet.
- **Local commands outside the checkout.** `pulse bench`, `capture`, `run` and `verify` read the examples' shaders by
  paths from the root of the checkout, so they work only from there; sessions do not have this limit.
- **Recordings over a minute long.** A session started with `--record` keeps the changes of 3600 ticks; after that a
  replay compares only the end. A recording of the crates holds the changes of every pose: 3.3 MB for 50 ticks.
- **Replays across machines.** Every replay ran in the same container as its recording.
- **A wait in a running session** holds the host until it ends, so other clients wait for it too.
- **Agent trials.** Two fresh-agent trials ran once each (`docs/acceptance.md`), with no isolated evaluator: the
  agent had the same shell as everything else.

## Known issues

- Blood 0.0.23 cannot embed files, so `pulse` reads `.wgsl` files at run time and must be started from the root of
  the repository.
- `xvfb-run` hangs as the first process of a container; `tools/bl` passes `--init` for that reason.
- Docker's own storage can be small. `tools/bl` keeps the container's `/tmp` on the mounted disk and drops the build
  cache after building the image.
- Cargo's own cache directory cannot be used from the Rust container, so `tools/cargo` keeps its target directory in
  `../.blood-home/cargo-target`. The Rust image (2.2 GB) is never pulled unless `PULSE_PULL=1` is set.
- A first release build of bgpu takes about two minutes and needs several GiB of memory.

## Next

The four milestones, the physics integration and the web page are done. What would make the claims stronger, most
useful first:

1. Run `just verify` and `just bench` on a hardware Vulkan GPU, and on a real display; open the web page in Chrome,
   Safari and Firefox.
2. Load glTF files exported from Blender, and read vertex colors and sampler settings.
3. Physics: collision events and bodies that come and go, when a demo needs them.
