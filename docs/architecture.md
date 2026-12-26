# Architecture

Pulse is a stack of small Blood packages. Each layer knows only the one below it, and only the bottom one knows bgpu.
The table lists every package; those marked *planned* do not exist yet and are added by the milestone that first needs
them.

| Package | Directory | Owns | May depend on |
|---|---|---|---|
| `pulse` | `pkg/pulse` | What an application is written against: the data that describes a frame, meshes, textures, scenes, cameras, the entity world, named systems and fixed-step ticks | nothing |
| `pulse.gltf` | `pkg/gltf` | Reads a `.glb` file into a `pulse.Scene` | `pulse` |
| `pulse.physics` | `pkg/physics` | Rigid bodies: a Rapier world behind five C functions (`native/`, Rust), from `pulse.Body` values to one pose per body | `pulse` |
| `pulse.gpu` | `pkg/gpu` | Adapter selection, opaque handles, targets, pipelines, command recording, submission, readback, window surfaces and presentation | bgpu |
| `pulse.platform` | `pkg/platform` | The optional window and its input; hands a surface source to `pulse.gpu` | `pulse.gpu`, bgpu-window |
| `pulse.render` | `pkg/render` | Turns a `pulse.Frame` into `pulse.gpu` calls and keeps what frames share, such as pipelines | `pulse`, `pulse.gpu` |
| `pulse.host` | `pkg/host` | Everything a game's own binary needs: the command registry; session hosts (one game, one clock, a private Unix socket); the state, digest and changes a session reports; capture at a tick, a run in a window and acceptance-check helpers (`game_main`) | `pulse`, `pulse.gpu`, `pulse.render`, `pulse.physics`, `pulse.gltf` |
| `pulse.cli` | `pkg/cli` | The `pulse` command: tooling that finds each game's binary through its `pulse-game.json`, starts it for a session or hands it a command | everything above, no game |
| `pulse.web` | `pkg/web` | The bytes the web page reads: a frame's draws with their uniforms, and an example's meshes and textures | `pulse` |
| `pulse.wasm` | `web` | The WebAssembly module of the web page: opens, steps and draws the examples behind `pulse_web_*` exports | `pulse`, `pulse.gltf`, `pulse.physics`, `pulse.web`, the examples |
| examples | `examples/<name>/game`, `examples/<name>/host` | One runnable scene each, started from its `pulse-game.json`; the host package is its binary (`build/examples/<name>`) and holds its acceptance checks | `pulse`; the host also `pulse.host`, `pulse.gpu`, `pulse.physics` |
| harbor | `consumers/harbor/game`, `consumers/harbor/host` | A game outside the engine, started from its `pulse-game.json`; the host package is its binary | `pulse`; the host also `pulse.host`, `pulse.gpu`, `pulse.physics` |

```
examples/*  ──►  pulse (frame data)  ◄──  pulse.render  ──►  pulse.gpu  ──►  bgpu  ──►  Vulkan
                                                                 ▲
                                          pulse.platform  ───────┘
pulse.gltf  ──►  pulse (scene data)
pulse.physics  ──►  pulse (bodies)  ──►  Rapier (Rust static library)
each game's host package (examples/*/host, consumers/harbor/host) links all of it and runs its game
pulse.cli links no game: it finds a game's binary through its pulse-game.json and runs it
pulse.wasm (web host) links the examples, pulse.gltf and pulse.physics; site/ draws its frames with WebGPU
```

An example never calls the renderer. It returns a `pulse.Frame` for a tick, and the host hands that to `pulse.render`.
So an example cannot reach the GPU, and a frame can be inspected, compared or stripped of its draws (the negative
control in `pulse verify`) without touching the example.

## Rules the compiler enforces

- **bgpu stays private.** Only `pulse.gpu` and `pulse.platform` depend on bgpu packages. The one bgpu type in a public
  signature is the window handle that `pulse.gpu.SurfaceSource.of` takes from `pulse.platform`; nothing else names one. Moving the bgpu pin, or replacing bgpu, changes `pkg/gpu` and nothing else.
- **Native hosts only at executable roots.** Calling the GPU needs the service bundle `pulse.gpu.Host`. Providing its driver half,
  `pulse.gpu.Driver` (and `pulse.platform.System` for windows), takes `provide { std.Unsafe }`, which Blood allows only at the root of a package that declares
  `ffi`. The roots are `pulse.cli`, each `examples/*/host`, and `consumers/harbor/host`; their `main` installs the
  providers without naming bgpu. These empty `ffi: Ffi {}` declarations authorize provider installation, not extra
  C symbols. Engine and example functions state `needs { pulse.gpu.Host }`
  and cannot call C themselves.
- **Examples hold no rights.** An example package has no `ffi` field and `caps: []`. It cannot open files, read the
  environment or reach the driver, only describe frames. `pulse run` and `pulse capture` run it.
- **Physics belongs to the host.** An example lists its bodies as data (`App.bodies`). The host builds the Rapier
  world, steps it before the systems of each tick and passes the poses in `Step.poses`, in the order of the bodies. So
  an example needs no right to call Rapier, and a reset builds the world again from the same list. Rapier's types stay
  inside `pkg/physics/native`; the Blood side sees a handle and arrays of `f32`.
- **Capabilities are listed.** Every `package.blood` states its `caps`. `pulse.gpu` has `.Env` only because bgpu's
  types read the `WGPU_*` variables.
- **The safety boundary is in the manifests.** Only `pulse.gpu` and `pulse.platform` (bgpu, Vulkan, the window),
  `pulse.physics` (Rapier), `pulse.wasm` (the page's imports) and the program roots `pulse.cli`, `harbor.host` and
  `examples/*/host`
  declare `ffi`; `pulse.render` and `pulse.host` only wrap them. Everything else, `pulse`, `pulse.gltf`, `pulse.web`,
  the examples and harbor's gameplay, is pure Blood with `caps: []`. `tests/boundary.test.js` reads every manifest and
  fails when a package outside these lists gains `ffi`, `allow_ffi` or a capability.
- **The Rapier seam trusts nothing it is given.** `pulse.physics.Native` is private, so no other package can call the
  C functions. The Rust shim keeps its worlds in a table: a world is a handle with a generation, and a closed, stale or
  made-up one (a copy of a closed `World`, too) is refused instead of dereferenced, so closing twice does nothing. It
  checks every number before Rapier sees it: a gravity or step that is not finite opens no world, and a body that is
  not finite, has a size that is not positive, a zero rotation or a negative restitution, friction or density keeps its
  number but stays out of the simulation, at the origin. The only `unsafe` left reads the `(pointer, length)` slices
  Blood's ABI hands over. Its tests (`cargo test`, part of `just test`) feed it freed, stale and invented handles and
  each kind of bad number. What this cannot cover: bugs inside Rapier, bgpu or the Vulkan driver.
- **The GPU calls are checked by bgpu.** bgpu is a Blood port of wgpu and checks every call as wgpu does, with or
  without `Options.validation` (which only adds the Vulkan layers): a write past the end of a buffer and a draw that
  reads past its vertices, instances or indices are refused, shaders read buffers with bounds checks, and the device
  asks for `robustBufferAccess`. `pulse.gpu` keeps every bgpu object private behind linear Pulse types. The one raw
  value it takes, the window handle in `SurfaceSource.of`, needs a dependency with `allow_ffi` to name.
- **The page's exports take handles, not pointers.** `pulse.wasm` keeps each example in a `std.hot` box, which refuses a
  closed or made-up handle, and checks the numbers the page passes (a non-positive aspect becomes 1).

## Decisions

- **One backend per run.** `pulse.gpu` asks bgpu for the backends `WGPU_BACKEND` names (`vulkan`, `dx12`, `metal`,
  `gl`), else for the system's own: Direct3D 12 on Windows, Metal on macOS, Vulkan elsewhere. It then checks that the
  adapter it got is for one of those and refuses it otherwise, so a report always names the backend that drew.
- **bgpu is a pinned submodule.** `third_party/bgpu` is the upstream repository at one revision, and `workspace.blood`
  lists the ten packages Pulse links as members. Nothing in it is edited.
- **One draw path, two targets.** Off-screen and window rendering differ only in where the color target comes from
  and whether the frame ends in a readback or a present. The window is optional: everything that is tested must run
  without one.
- **One binary per game, one command registry.** The `pulse` command links no game. Each game's own host uses
  `pulse.host` to answer the same commands and produce JSON.
- **Simulation is separate from drawing.** Systems advance state in fixed steps and never touch GPU handles.
  Rendering reads a compact description extracted from that state, so a tick can be rendered exactly, without
  waiting for the clock.
- **Shaders are files.** WGSL lives in `.wgsl` files beside the example, and a frame names them by path from the root of
  the repository. Blood 0.0.23 has no way to embed a file, so `pulse` reads them at run time and must be started from
  the root. Diagnostics name the file, line and column.
- **Pulse declares the uniforms it writes.** `pulse.SHADER_PRELUDE` holds the structs `Object` and `Sprites`, which
  `pulse.object_bytes` and `pulse.sprite_bytes` fill, and goes after the text of every shader, on the desktop and on
  the page; a shader uses them and must not declare them again. After, because WGSL lets a declaration follow its use
  and the line numbers of a shader's errors stay those of its file. It is plain WGSL, so it can become an imported
  module once a WESL linker exists. `pkg/render/shaders_tests.blood` compiles every shader with bnaga and checks that
  the structs lie where the Blood code writes them.
- **Colors are linear.** Shaders and `pulse.Color` are in linear light. Targets are sRGB encoded, off screen
  (`Rgba8UnormSrgb`) and in a window (the surface's format seen as sRGB), so both show the same picture.
- **The engine holds no game.** No package under `pkg/` depends on an example (`tests/boundary.test.js`), so the
  `pulse` command links none. `pulse capture GAME`, `run GAME`, `verify GAME`, `bench GAME` and
  `describe actions --game GAME` run the game's own binary with the same words.
- **Acceptance checks live in the example's host.** The probes of `pulse verify NAME` are in
  `examples/NAME/host/checks.blood`, apart from the game package, and each has a negative control that must fail.
- **Validation is watched from outside.** The Vulkan layers write to the standard error from inside the driver, where
  no Blood service can catch them. `pulse verify GAME` runs the game's binary for a capture as a child with the loader's log on, confirms the
  layer was inserted and fails on any warning or error it wrote. It resolves its own executable through
  `std.sys.Process.self_path`, passes arguments directly and sets `VK_LOADER_DEBUG` in the child's environment,
  without a shell or Linux-specific `/proc` path.
- **Nothing ahead of need.** No render graph, no second hardware abstraction, no per-entity dynamic dispatch. Each
  milestone adds the interface its example needs: target, pipeline, clear, draw, submit, readback and present in M1;
  buffers, indexed draws and depth in M2; textures and material bindings in M3; instance buffers and blending in M4.

## Coordinates

Right-handed world, Y up; a camera looks along its own -Z. Clip-space depth goes from 0 (near) to 1 (far), and the depth
test is "less". Front faces are counter-clockwise. Matrices are column-major and act on column vectors, as in Blood's
`math` package, which Pulse uses as it is. `pulse verify` checks all of this on rendered pixels: each face of the cube
that looks at the camera must show its own color where the CPU projects its middle.

## Scenes and the world

A file becomes a picture in four steps, and each step is plain data that can be inspected on its own:

1. **`pulse.gltf.load`** turns the bytes of a `.glb` into a `pulse.Scene`: meshes, textures, surfaces and a tree of
   nodes. A scene knows no file format and no GPU. `pulse inspect scene` prints this step.
2. **`pulse.World.add_scene`** spawns an entity for each node. The world is a small entity component system: an entity
   is a number, and each kind of component is its own table. Every entity has a name, a parent and a transform; mesh
   instances, lenses (cameras) and suns (far lights) are tables of the few entities that have one. An application
   changes the world only in its systems, by writing a transform.
3. **`pulse.World.frame`** extracts a `pulse.Frame`: one draw for each mesh instance with its world transform, the
   camera of the first lens and the light of the first sun. This is all the renderer ever sees.
4. **`pulse.render`** uploads the application's meshes and textures once, and each frame writes one uniform per draw.

A second file needs no change in steps 2 to 4: `pulse capture scene --asset assets/second.glb`.

### glTF

Pulse reads binary glTF 2.0 (`.glb`) with everything inside the file.

| | |
|---|---|
| Read | The selected scene, or the first. The node tree, with a matrix or translation, rotation and scale. Triangle lists with or without indices (8, 16 or 32 bit). `POSITION`, `NORMAL`, `TEXCOORD_0` as floats, at any stride. The base color factor and `doubleSided`. Base color textures that are PNG or JPEG files in the GLB. A node that mirrors its mesh (a negative scale) is drawn with its triangles wound the other way. |
| Made up | Without `NORMAL`, each triangle gets its own flat normal, as glTF asks. Without a texture, a white pixel. |
| Refused, with the reason | Any `extensionsRequired`. External buffers and images, and data URIs. Sparse accessors. Points, lines, strips and fans. Texture coordinates stored as whole numbers, or a second set. `alphaMode` other than `OPAQUE`. Images that are neither PNG nor JPEG. |
| Ignored | Animations, skins, morph targets, cameras and lights of the file, vertex colors, samplers, and every texture but the base color. |

Every reference is checked before it is followed: accessor, buffer view, mesh, material, texture, image, node and
scene numbers must exist; every byte an accessor or image names must lie inside the binary chunk; every index must
name a vertex; the nodes of a scene must form a tree. A file that breaks one of these is `invalid`, a file that is
not GLB or whose JSON cannot be read is `malformed`, and a correct file outside the table is `unsupported`. The
message names the object and, where there is one, the way out.

The reader is written in Blood on `std.json` and the `image` package. cgltf was considered and left out: it would add
C, FFI rights and a build step to a package that needs none of them for this subset.

### Shading

`examples/scene/scene.wgsl` is simple on purpose: the base color (texture times factor) times the ambient light plus
the far light scaled by how squarely it hits the surface. There are no highlights, no metal or roughness and no
shadows, and no tone mapping unless the frame asks for it (see "Post processing"). Base color textures are sRGB encoded and sampled into linear light; lighting is computed in
linear light; the target encodes the result again. Every texture repeats and is smoothed between pixels, without
mipmaps. Normals go to the world by the inverse transpose, so uneven scale keeps them square to the surface.
`pulse verify` computes the same sum on the CPU for four points of a textured sign and compares it to the pixels.

A material whose shader is `pulse:pbr` is drawn by the engine's lit shader (`pulse.PBR_SHADER`), as Bevy's standard
material is: `metallic` and `roughness` on the material, its texture (if any) times the base color, highlights after
Cook and Torrance (GGX, the height-correlated Smith term, Schlick's Fresnel), up to four `Frame.point_lights` that fade
out at their `range`, and light from everywhere that is the ambient color from above and lit ground from below,
reflected by Karis's fit. A white surface facing a light of color 1 gives back 1, as in the simple shaders. When
`Light.shadow` is set, the renderer first draws a 2048 x 2048 shadow map of the opaque meshes seen from the far light,
over the box it names (`pulse.SHADOW_SHADER`); a point light with `shadows` gets six 512 x 512 faces, one tile each
in a map of 6 x 4 tiles (`pulse.POINT_SHADOW_SHADER`): each caster is drawn once with 24 instances, and each instance
keeps to its tile. Both maps pack depth into two channels of the same RGBA16F canvas post processing draws on, and
the lit shader reads them with 3 x 3 samples for soft edges. A material with `cast_shadows` off, such as a lamp's
bulb, casts none. Normal, emissive and occlusion maps, spot lights and reflections of an environment map are not
there yet. `examples/lighting` shows it all; its checks measure the pillar's shadow, the highlight of smooth gold,
the color of each lamp, a lamp's shadow and the crate's texture, each beside a picture without it.

## Instances and blending

A draw may carry `pulse.Instances`: 32 bytes for each square (middle, size, color). The renderer copies them into one
buffer and draws them in one call; the shader makes six vertices for each instance and turns the square to the camera
with the two directions the `Sprites` uniform gives. Nothing is sorted and nothing is drawn one by one.

Blending is part of the material and always stated: `Opaque`, `Alpha` or `Additive`. A draw that is not opaque is
tested against depth when the material says so but never writes it, so it must come after the opaque draws that should
hide it. The particle example adds light, for which the order among the particles does not matter. `pulse verify`
checks both on pixels: two lights in one place read back as their sum in linear light, and a cube in front of a light
keeps exactly its own color until the depth test is turned off.

## Gizmos

A frame may carry `pulse.Gizmos`, lines in the manner of Bevy's gizmos: `line` and `cuboid` in the world, and
`line_2d` and `circle_2d` on the screen, in pixels from the middle of the picture with y up, all `Gizmos.width` pixels
wide and unlit. `Frame.gizmo_draws` lowers them after the frame's draws into at most two instanced draws, one with
depth for the world and one over everything for the screen: each line is one instance of 32 bytes, its ends in device
coordinates (cut at the near plane on the CPU), half its width and its color, and `pulse.GIZMO_SHADER` makes a quad
of it, square to the line in pixels by the aspect in `Sprites.camera_right.w`. A frame names that shader
`pulse:gizmo`; the desktop renderer and the page compile the embedded source for it instead of reading a file.

## Sound

Sound follows the ticks, as Bevy's `AudioPlayer` follows its entities. A game gives its clips once (`App.clips`, mono
samples at `pulse.SAMPLE_RATE`), like its meshes, and keeps the `pulse.Sound`s a tick starts (a clip, a volume, a
speed, and a place in the world or none) in its state; `Sim.step` takes them after every tick (`App.take_sounds`)
into `Sim.sounds`, so a run without a speaker never piles them up. A replay starts the same sounds at the same ticks.

`pulse.Mixer` is plain Blood and the same on the desktop and the page. The host gives it each tick's sounds and the
view of the camera it last drew, and takes stereo samples as fast as the output plays them. A sound in the world is
at full volume within `HEARD_AT` units, falls off as one over the distance beyond, and is shared between the ears by
the side it is on, with equal power. At most `MAX_VOICES` play at once.

`pulse run` plays through ALSA (`pulse.platform.Speaker`), which PulseAudio and PipeWire take too. `libasound.so.2` is
opened at run time, as bgpu opens X11, so a program without it or without a device starts silent; so does the dev
container, and Windows and macOS for now. The page asks `pulse_web_audio` for samples each frame and queues them about
0.1 s ahead in WebAudio, once the person has pressed a key or clicked, as browsers require.

## Post processing

A frame may finish its picture with `pulse.Post`, in the order Bevy uses: the draws go to an HDR picture
(`Rgba16Float`, so light can be brighter than 1), bloom spreads its brightest light, and tone mapping brings it into
the range a screen shows. The default `Post {}` does none of it, and the draws go straight to the target as before.

- **Blood plans every step.** `pulse.post_plan` turns the settings and the size of the picture into the bloom
  pictures (each half the size of the one before, at most six) and the steps: down through them with Call of Duty's
  13-tap filter (the first step also leaves out light below the threshold), up again adding each, blurred by a 3 × 3
  tent, to the next larger, and the finish, which mixes the largest in, tone maps and writes the target. Each step's
  uniform is `PostPass` in the prelude. The desktop renderer and the page run the same plan, so the page holds no
  post processing logic of its own: `pulse.web.frame_bytes` carries the plan, and `pulse_web_post_shader` the shader.
- **Bloom keeps the light it spreads.** The largest bloom picture holds every level added up, so the finish divides
  it by their number and mixes it in by the intensity, as Bevy's energy-conserving mode does.
- **Tone mapping** is `Clamp` (cut off at 1), `Reinhard` (x / (1 + x)) or `AcesFitted` (Narkowicz's fit).
- **Where it runs.** `Renderer.prepare` draws the frame on the HDR picture and runs the bloom; `Renderer.record` then
  draws only the finish, in the caller's pass on the target. The pictures are made again when the size changes, so a
  resized window keeps working.
- **What `pulse verify` checks.** Through the HDR picture with nothing else on, no channel moves by more than 1;
  a light of (3, 1, 0.25) reads as the clamped, Reinhard and ACES values computed on the CPU; and with bloom, light
  reaches a pixel outside the dot that stays black without it, or with a bloom of intensity 0.

The particle example uses bloom and the ACES curve, so where the particles crowd their light goes to white instead of
being cut off per channel.

## Benchmark

`pulse bench particles` runs the real path, not a copy of it: the example's `move` system, its `frame`, the renderer's
`prepare`, and a pass on an 800 × 600 off-screen target, with a wait for the GPU after each frame so that frames
cannot pile up. Each part is timed with the monotonic clock and reported as p50, p95 and mean; every frame's numbers
go to a CSV file. Where the adapter has timestamp queries, `pulse.gpu` asks for them and the pass is also timed by the GPU's own clock (`gpu` in each run, `gpu_ms` over all of them); without them both are `null`. On a software adapter that clock still measures a CPU.

The two layouts are `Vec<Particle>` and `Particle.SoA` from `@derive(std.SoA)`, updated by two functions with the
same arithmetic in the same order. The run fails unless both end with the same checksum over the bits of every
position, so a speed difference is never bought with a different result. The report carries the adapter and a
`software` flag; on a CPU rasterizer the numbers say nothing about graphics hardware.

## A game's own data

A game adds what the world does not know, in three pieces. The [inventory example](../examples/inventory) uses all
three.

- **Components.** `pulse.Components<T>` gives entities a component of any type: `insert`, `remove`, `get`, `update`,
  `each`. `pulse.query(a, b, f)` visits the entities that have both, and `pulse.query_mut` may change the second. A
  component kept beside the world needs no registration: it is a field of the game's state. `add_to_rows` puts a
  component into the rows `pulse query` and `pulse inspect entity` print.
- **Events.** `pulse.Events<T>` is a bus of one type. A system sends with `send(step.tick, event)`; each reader keeps a
  `pulse.Cursor` and sees every event once. An event lives for its tick and the next, so the bus never grows.
  `drain_named` gives the events `pulse` has not yet shown, which is all `App.take_events` needs. An observer, which
  acts the moment something happens, is a plain function the system calls from a list:
  `for f in observers { f(mut state, event) }`.
- **Reflection.** `pulse.reflect(value)` turns any value whose type derives `std.Json` into a tree of fields.
  `reflect_fields` lists their paths and kinds, `reflect_get` reads one, and `reflect_set` writes one and refuses a
  path that is not there or a value of the wrong kind. A game builds what `pulse inspect state` prints with it.

## Systems on many cores

Systems run in the order `App.systems` gives. One whose work falls into independent parts can spread across cores:
`App.split` takes the parts out of the state, each a state of its own, `pulse.run_system` runs the system on all of them
at once with `std.tasks.par_for_chunks_mut`, and `App.join` puts them back in order. The particles example moves its
cloud this way in parts of 2048, and the blocks example grows new chunks one part each. A part must not depend on
another, so the result is the same on one core or eight; a test checks it against the serial layout bit for bit.

Blood 0.0.23 keeps traits pure: a trait method cannot use the thread pool, and a stored function cannot carry one. So
the engine holds the pool (`Sim.step` needs `std.tasks.Tasks`; `pulse`, the web page and the tests provide
`std.tasks.PoolTasks`, which runs inline on WebAssembly) and calls into the game, rather than a system spawning work
itself. Two different systems do not yet run at the same time: they would have to share the one state.

## Simulation

An application implements `pulse.App`: the GLB file it wants loaded (the host reads it; an example has no right to
open files), its state at tick 0, its meshes and textures, the names of its update systems in order, one
function that runs a system for a step, and one that describes the frame. `pulse.Sim` owns the tick count, pause, single
step and reset. A tick is 1/60 s and never reads the clock, so `pulse capture cube --tick 60` is the same picture on
every run. In a window the host computes as many whole ticks as the clock is owed, at most five a frame.

## Command output

Every command is an entry of the registry in `pkg/host/registry.blood`; `--help`, `--schema`, parsing and the checks
a session host makes come from it. Every `--json` result is one object on stdout. The tooling commands (`doctor`,
`capture` of an example, `run`, `inspect scene`, `bench`, `verify`) print `schema_version`, `command` and `ok`;
session and discovery commands print the result shape of [agents.md](agents.md). Diagnostics go to stderr. Exit
codes: 0 ok, 1 failed, 2 invalid, 3 conflict, 4 unavailable, 5 timeout, 6 internal. A field is never removed or
redefined without raising `schema_version`.

## Sessions

`pulse session start GAME --name N` runs `pulse session host` in the background (a game outside this repository runs
its own binary, named in its `pulse-game.json`). The host links `pulse.host.serve<A>`: it owns one
`pulse.physics.Stage<A>`, listens on `$XDG_RUNTIME_DIR/pulse/N.sock` in a directory only its user may enter, and
refuses a peer with another uid. Each later `pulse` call is one connection: one JSON request, one JSON reply.

- **One path for every action.** `pulse input` checks the arguments against the game's `pulse.ActionSpec` and queues
  them; the next tick folds engine actions into `pulse.Input` and passes a game's own as `Step.actions`, in the order
  they were queued, before the systems run. Nothing parses or encodes JSON on the frame path of a run without a
  session.
- **The clock is the host's.** Paused, it blocks on the socket; running, it ticks at 60 Hz between requests and
  catches up at most five ticks. `step`, `wait` in a paused session and `reset` are the only other ways time moves.
- **State is engine-derived plus adapters.** The engine reports the clock, the frame (camera, light, every draw)
  and the bodies of any game; `pulse.App.state` adds what the game keeps. The digest is SHA-256 over the canonical
  JSON. Cursors name a world generation, a revision and an event, so `observe --since` can return changes or ask for a
  resync.
- **Roles are bound by the host** with tokens it writes to its private session file; `pulse.host.Options.privileged`
  decides whether the developer role exists at all.

## The web page

The web page runs the same examples, with the same fixed ticks, as the desktop build. Only the host differs.

- **Two WebAssembly modules.** `web/` (`pulse.wasm`) is the engine side: `pulse`, the examples, `pulse.gltf` and
  `pulse.physics.Stage`, built with `blood build --target wasm32-unknown-unknown --emit cdylib`. The Rapier shim of
  `pkg/physics/native` is a second module, built by `tools/cargo wasm`. Pulse imports the shim's five functions from
  the page, which passes them across and copies float arrays between the two memories. Linking the Rust static
  library into Pulse's module would put two allocators in one memory.
- **Blood makes every byte the GPU reads.** `pulse.web` turns a `pulse.Frame` into one byte run: per draw the shader
  path, depth, culling and blend flags, mesh and texture numbers, and the uniform that `pulse.object_bytes` or
  `pulse.sprite_bytes` write, which are the functions `pulse.render` uses on the desktop. `site/engine.js` reads that
  layout, and `site/render.js` hands it to WebGPU with the same vertex layouts, blend factors and depth rules as
  `pulse.gpu`. The WGSL files are the examples' own.
- **The pictures are the same.** `just verify-web` draws each example through `site/render.js` on WebGPU without a
  browser (Deno's WebGPU on lavapipe) and compares it with `pulse capture`: every pixel must be equal. A browser
  compiles WGSL with its own compiler (Tint in Chrome), which this check does not cover.
- **Why not bgpu on the web.** bgpu has Vulkan and Direct3D 12 back ends and no WebGPU one. The browser already has
  WebGPU, so the page uses it directly instead of a port of bgpu.
- **Clang 20 for WebAssembly.** Blood's WebAssembly back end writes LLVM IR that Clang 18 cannot read. `tools/llvm`
  unpacks Ubuntu's Clang 20 onto the mounted disk for `tools/web`, so the dev image stays as it is.

`.github/workflows/test.yml` runs on every push to `main` and every pull request, in jobs side by side: `just check`
and `just test`; `just test-session` with pulse and harbor (sessions, skills, harbor and the game built in a project
of its own); and `sh tools/web` and `bun test site/`. The examples get no native build in CI, because each binary
takes minutes: `just verify`, `just verify-web` and the session tests that drive an example (they skip when
`build/examples` is empty) run locally, with `just all`. `.github/workflows/pages.yml` publishes the page that run
built to GitHub Pages once it passes on `main`. `.github/workflows/platforms.yml` builds pulse and harbor on Windows
and macOS and has pulse capture a frame of harbor there.
