# Pulse

A cross-platform 3D game engine in Blood, drawing through bgpu. Read `docs/architecture.md` for the package layout
and its rules.

## Commands

There is no Clang or Vulkan driver on a bare host, so run everything through `tools/bl`, which uses the
`tools/docker` container (Clang 18, lavapipe, validation layers, Xvfb). `BLOOD_HOME` points at the Blood 0.0.23
toolchain and defaults to `../.blood`.

```sh
just test                 # unit tests (inner loop: tools/bl blood test pkg/gpu)
just check                # finish gate: type check and lint, both clean
just capture scene --json
just inspect assets/demo.glb --json
just bench --counts 1000,10000 --json
just examples             # each example's own binary, in build/examples
just verify --json        # every example's acceptance checks, on a virtual display
just verify-example cube  # one example's checks with its own binary, without pulse
just test-web             # the web page's modules in Bun: every example starts, steps and draws
just verify-web           # the web renderer's pictures equal pulse capture's, pixel for pixel
just test-session         # sessions through the pulse command (examples and consumers/harbor), and every command the skills show
just all                  # check, test, verify, test-web, verify-web and test-session
```

`just` is one line per recipe over `tools/bl`; read the `justfile` if it is not installed. Run `build/pulse` from the
root of the repository: it reads shader files by path.

Name `pkg` and `examples` (or a path under them) in `check`, `lint` and `test`. A bare command also covers `third_party/bgpu`, which is
slow and not ours to fix.

To drive a game rather than change the engine, put `tools/bin` on PATH and read `pulse skills show pulse-explore`;
[docs/agents.md](docs/agents.md) is the reference. `pulse onboard` keeps the block below in a game's AGENTS.md.

<!-- pulse:begin -->
## Pulse

The games in this project run on Pulse. Drive, inspect and test them from the command line with `pulse`: one JSON
result per call with `--json`, no network and no model.

- `pulse describe --json` says what pulse can do; `pulse games list --json` finds the games here.
- Learn a game from the running build, not from memory: `pulse describe actions|controls|state|events --session S`.
  Names, bindings, entity references and fields belong to each game and can change.
- Workflows are in `skills/`: `pulse-explore` (find and start a game), `pulse-play` (act, step, wait, capture),
  `pulse-extend` (add actions, state and events), `pulse-debug` (record, replay, pick a pixel), `pulse-test`
  (scenarios), `pulse-profile` (measure).
- `pulse onboard` shows what a newer pulse would change in these skills and this block; `--apply` writes it.
<!-- pulse:end -->

## Rules

- Only `pkg/gpu` and `pkg/platform` may depend on bgpu packages. Only `pkg/cli` and a game's own host package
  (`examples/*/host`, `consumers/harbor/host`) provide `std.Unsafe`, the GPU services and `pulse.physics.Engine`.
- The engine holds no game. Nothing under `pkg/` depends on an example, so the `pulse` command links none: it is
  tooling, and finds each game's own binary through the game's `pulse-game.json`. What a game binary needs to answer
  `pulse` goes in `pulse.host` for every game (`pulse.host.game_main`), never in `pkg/cli` for one.
- An example is `examples/NAME/game`, a package that implements `pulse.App` and depends on `pulse` and `math` alone,
  and `examples/NAME/host`, its binary: a `main` that calls `pulse.host.game_main` and runs its acceptance checks
  (`checks.blood`, each with a negative control) for `pulse verify NAME`. To add one, add both to `workspace.blood`,
  write `examples/NAME/pulse-game.json` (its actions and events, which `tests/examples.test.js` compares with the
  binary), add its name to `examples` in the `justfile`, `EXAMPLES` in `tests/` and the `game` matrices of the test and
  platforms workflows, and its
  picture to `just screenshots` and the README.
- An example with rigid bodies returns them from `App.bodies` and reads `step.poses`; it never depends on
  `pulse.physics`. The Rust side is `pkg/physics/native`: build it with `just native` (`tools/cargo`), never with a
  bare `cargo`, and commit `Cargo.lock`.
- The web page (`web/`, `pkg/web`, `site/`) runs every example in `DEMOS` but `inventory`, which needs a second player
  the page cannot give. A new example also goes into `Running` and
  the `match`es in `web/main.blood`, `DEMOS` and `INFO` in `site/`, and `TICKS` in `site/webgpu_check.js`. A change
  to the byte layout of `pkg/web/wire.blood` changes `site/engine.js` in the same commit. The page draws what Blood
  hands it: put new drawing logic in Blood, not in JavaScript.
- A shader uses the uniform structs `Object` and `Sprites` from `pulse.SHADER_PRELUDE` and never declares them. A
  change to `object_bytes`, `sprite_bytes` or the uniform `post_plan` writes changes the prelude and
  `pkg/render/shaders_tests.blood` with it. Post processing is planned in Blood (`pulse.post_plan`); the desktop
  renderer and `site/render.js` only run the plan.
- The files in `assets/` are written by `tools/make_assets.py`. Change the script and run `just assets`, then
  `just validate-assets`; never edit a `.glb` by hand or add a model from elsewhere without its license.
- Never state a benchmark number without the adapter it ran on. `llvmpipe` is a CPU: its numbers are not GPU
  performance. If you change the particle arithmetic, change it in both `move_records` and `move_columns`.
- `pulse.gltf` refuses what it does not read, with a message that says what to do. Do not make it guess.
- Every `pulse` command is an entry of `pkg/host/registry.blood`, with an example that the tests parse. Do not parse
  arguments anywhere else. A game's actions are not commands: they come from `pulse.App.actions` and go through
  `pulse input`, so a new action needs no change to the CLI, the skills or the tests.
- A session never moves time except by its clock, `step`, a bounded `wait` or `reset`; reading must not. A change to a
  session command updates `docs/agents.md` and, if an agent would use it, the skill that shows it (`pulse skills check`
  parses every command a skill shows).
- Write `pub` or `priv` on every item. A method that another file of the same package calls stays bare.
- Examples and gameplay code (`consumers/*/game` too) get no `ffi` and no capabilities; `tests/boundary.test.js` lists
  the packages that may, and widening that list is a decision for review. The thread pool is not system access: a
  test may get it through `test_caps: [.Scheduler]`, and a program root provides `std.tasks.PoolTasks`.
- `consumers/harbor` is a game outside the engine: it may use only what `pulse` and `pulse.host` export. If it needs
  something more, that is a gap in the public API: add it there, not a special case for harbor.
- Never edit `third_party/bgpu`. It is a submodule pinned to one revision.
- A render check must read real pixels back from Vulkan. Do not weaken an acceptance test to get a change through.
- Docker's storage here is small: do not pull extra images, and keep build output in `build/`. Run one build at a time: a release build of bgpu needs several GiB.

## Blood

The language guide ships with the compiler: `tools/bl blood guide`, then `blood guide packages|ffi|effects|testing`.
`blood show --sig NAME` and `blood map --sig 'bgpu.*'` print real signatures; use them instead of guessing bgpu's API.
