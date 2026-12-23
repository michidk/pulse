# Architecture

Pulse is a stack of small Blood packages. Each layer knows only the one below it, and only the bottom one knows bgpu.
The table lists every package; those marked *planned* do not exist yet and are added by the milestone that first needs
them.

| Package | Directory | Owns | May depend on |
|---|---|---|---|
| `pulse` | `pkg/pulse` | What an application is written against: the data that describes a frame. From M2 also transforms, cameras, named systems and fixed-step ticks; the ECS from M3 | nothing |
| `pulse.gpu` | `pkg/gpu` | Adapter selection, opaque handles, targets, pipelines, command recording, submission, readback, window surfaces and presentation | bgpu |
| `pulse.platform` | `pkg/platform` | The optional window and its input; hands a surface source to `pulse.gpu` | `pulse.gpu`, bgpu-window |
| `pulse.render` | `pkg/render` | Turns a `pulse.Frame` into `pulse.gpu` calls and keeps what frames share, such as pipelines | `pulse`, `pulse.gpu` |
| `pulse.cli` | `pkg/cli` | The `pulse` command and the native host | everything above, the examples |
| examples | `examples/<name>` | One runnable scene each | `pulse` |

```
examples/*  ──►  pulse (frame data)  ◄──  pulse.render  ──►  pulse.gpu  ──►  bgpu  ──►  Vulkan
                                                                 ▲
                                          pulse.platform  ───────┘
pulse.cli (native host) links all of it and runs the examples
```

An example never calls the renderer. It returns a `pulse.Frame` for a tick, and the host hands that to `pulse.render`.
So an example cannot reach the GPU, and a frame can be inspected, compared or stripped of its draws (the negative
control in `pulse verify`) without touching the example.

## Rules the compiler enforces

- **bgpu stays private.** Only `pulse.gpu` and `pulse.platform` depend on bgpu packages. The one bgpu type in a public
  signature is the window handle that `pulse.gpu.SurfaceSource.of` takes from `pulse.platform`; nothing else names one. Moving the bgpu pin, or replacing bgpu, changes `pkg/gpu` and nothing else.
- **One native host.** Calling the GPU needs the service bundle `pulse.gpu.Host`. Providing its driver half,
  `pulse.gpu.Driver` (and `pulse.platform.System` for windows), takes `provide { std.Unsafe }`, which Blood allows only at the root of a package that declares
  `ffi`. `pulse.cli` is that package, and its `main` is the only place that does it, without naming bgpu. Engine and example functions state `needs { pulse.gpu.Host }`
  and cannot call C themselves.
- **Examples hold no rights.** An example package has no `ffi` field and `caps: []`. It cannot open files, read the
  environment or reach the driver, only describe frames. `pulse run` and `pulse capture` run it.
- **Capabilities are listed.** Every `package.blood` states its `caps`. `pulse.gpu` has `.Env` only because bgpu's
  types read the `WGPU_*` variables.

## Decisions

- **Vulkan only.** `pulse.gpu` asks bgpu for Vulkan adapters alone, ignoring `WGPU_BACKEND`, then checks that the
  adapter it got reports Vulkan and refuses it otherwise. bgpu's HAL also contains Direct3D 12 code; it is compiled
  as a dependency of bgpu and never selected.
- **bgpu is a pinned submodule.** Blood 0.0.19 will not fetch a package whose name has a hyphen (`a fetched package
  cannot be called 'bgpu-core'`), so a `.Git` dependency fails. `third_party/bgpu` is the upstream repository at one
  revision, and `workspace.blood` lists the eight packages Pulse links as members. Nothing in it is edited.
- **One draw path, two targets.** Off-screen and window rendering differ only in where the color target comes from
  and whether the frame ends in a readback or a present. The window is optional: everything that is tested must run
  without one.
- **One binary, one CLI.** Examples are libraries that the `pulse` command links, so `pulse run triangle` and
  `pulse capture triangle` share a host, and there is one place that produces JSON.
- **Simulation is separate from drawing.** Systems advance state in fixed steps and never touch GPU handles.
  Rendering reads a compact description extracted from that state, so a tick can be rendered exactly, without
  waiting for the clock.
- **Shaders are files.** WGSL lives in `.wgsl` files beside the example, and a frame names them by path from the root of
  the repository. Blood 0.0.19 has no way to embed a file, so `pulse` reads them at run time and must be started from
  the root. Diagnostics name the file, line and column.
- **Colors are linear.** Shaders and `pulse.Color` are in linear light. Targets are sRGB encoded, off screen
  (`Rgba8UnormSrgb`) and in a window (the surface's format seen as sRGB), so both show the same picture.
- **Acceptance checks live in the host.** The probes of `pulse verify` are in `pkg/cli/verify.blood`, not in the
  examples, and each has a negative control that must fail.
- **Validation is watched from outside.** The Vulkan layers write to the standard error from inside the driver, where
  no Blood service can catch them. `pulse verify` runs a capture as a child with the loader's log on, confirms the
  layer was inserted and fails on any warning or error it wrote.
- **Nothing ahead of need.** No render graph, no second hardware abstraction, no per-entity dynamic dispatch. Each
  milestone adds the interface its example needs: target, pipeline, clear, draw, submit, readback and present in M1;
  buffers, indexed draws and depth in M2; textures and material bindings in M3; instance data in M4.

## Coordinates

Right-handed world, Y up; a camera looks along its own -Z. Clip-space depth goes from 0 (near) to 1 (far), and the depth
test is "less". Front faces are counter-clockwise. Matrices are column-major and act on column vectors, as in Blood's
`math` package, which Pulse uses as it is. `pulse verify` checks all of this on rendered pixels: each face of the cube
that looks at the camera must show its own color where the CPU projects its middle.

## Simulation

An application implements `pulse.App`: its state at tick 0, its meshes, the names of its update systems in order, one
function that runs a system for a step, and one that describes the frame. `pulse.Sim` owns the tick count, pause, single
step and reset. A tick is 1/60 s and never reads the clock, so `pulse capture cube --tick 60` is the same picture on
every run. In a window the host computes as many whole ticks as the clock is owed, at most five a frame.

## Command output

Every `--json` result is one object on stdout with `schema_version`, `command` and `ok`. Diagnostics go to stderr.
Exit codes: 0 done, 1 the check or run failed, 2 the command line was wrong. A field is never removed or redefined
without raising `schema_version`.
