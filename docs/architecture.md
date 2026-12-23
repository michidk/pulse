# Architecture

Pulse is a stack of small Blood packages. Each layer knows only the one below it, and only the bottom one knows bgpu.
The table lists every package; those marked *planned* do not exist yet and are added by the milestone that first needs
them.

| Package | Directory | Owns | May depend on | State |
|---|---|---|---|---|
| `pulse.gpu` | `pkg/gpu` | Adapter selection, opaque handles, targets, pipelines, uploads, command recording, submission, readback, presentation | bgpu | adapter probe only |
| `pulse.platform` | `pkg/platform` | The optional window and its input; hands a surface to `pulse.gpu` | `pulse.gpu`, bgpu-window | planned, M1 |
| `pulse.render` | `pkg/render` | What a frame shows: camera, meshes, materials. Turns a frame description into `pulse.gpu` calls | `pulse.gpu` | planned, M2 |
| `pulse` | `pkg/pulse` | The application API: scene setup, named systems in ordered phases, fixed-step ticks; the ECS from M3 | `pulse.render`, `pulse.platform` | planned, M1 |
| `pulse.cli` | `pkg/cli` | The `pulse` command and the native host | everything above, the examples | `doctor` only |
| examples | `examples/<name>` | One runnable scene each, written against `pulse` alone | `pulse` | planned, M1 |

```
examples/*  ──►  pulse  ──►  pulse.render  ──►  pulse.gpu  ──►  bgpu  ──►  Vulkan
                   │                               ▲
                   └──►  pulse.platform  ──────────┘
pulse.cli (native host) builds and runs all of it
```

## Rules the compiler enforces

- **bgpu stays private.** No public signature of `pulse.gpu` names a bgpu or Vulkan type, and no package above it
  lists bgpu as a dependency. Moving the bgpu pin, or replacing bgpu, changes `pkg/gpu` and nothing else.
- **One native host.** Calling the GPU needs the service bundle `pulse.gpu.Host`. Providing its driver half,
  `pulse.gpu.Driver`, takes `provide { std.Unsafe }`, which Blood allows only at the root of a package that declares
  `ffi`. `pulse.cli` is that package, and its `main` is the only place that does it, without naming bgpu. Engine and example functions state `needs { pulse.gpu.Host }`
  and cannot call C themselves.
- **Examples hold no rights.** An example package has no `ffi` field and `caps: []`. It cannot open files, read the
  environment or reach the driver, only describe a scene and its systems. `pulse run` and `pulse capture` run it.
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
- **Nothing ahead of need.** No render graph, no second hardware abstraction, no per-entity dynamic dispatch. Each
  milestone adds the interface its example needs: target, pipeline, clear, draw, submit, readback and present in M1;
  buffers, indexed draws and depth in M2; textures and material bindings in M3; instance data in M4.

## Coordinates

Fixed now so that M2 does not have to choose: right-handed world, Y up, clip-space depth from 0 to 1,
counter-clockwise front faces. M2 verifies winding and Y orientation with a rendered test before relying on them.

## Command output

Every `--json` result is one object on stdout with `schema_version`, `command` and `ok`. Diagnostics go to stderr.
Exit codes: 0 done, 1 the check or run failed, 2 the command line was wrong. A field is never removed or redefined
without raising `schema_version`.
