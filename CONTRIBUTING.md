# Contributing

Read [docs/architecture.md](docs/architecture.md) first: it says which package may know about what.

## Loop

```sh
just test       # while editing; tools/bl blood test pkg/gpu runs only what reaches your change
just check      # before you finish: type check and lint, both clean
just verify     # the acceptance checks: pixels read back from Vulkan, validation, the window
just test-session  # sessions driven through the pulse command, and the commands the skills show
```

Blood's own guide ships with the compiler: `tools/bl blood guide`, and `blood guide packages|ffi|effects|testing`.

## Rules

- Put tests in `foo_tests.blood` beside `foo.blood`. A test that needs a Vulkan driver says so in its doc comment.
- A render check reads pixels back from the GPU. A simulated trace or a CPU-drawn image does not count.
- Do not loosen an acceptance test to make a change pass. If the test is wrong, change it in its own commit and say why.
- Do not edit `third_party/bgpu`. To move the pin, update the submodule, rerun everything in STATUS.md and record the
  new revision there and in `THIRD-PARTY-NOTICES.md`.
- Commit messages follow Conventional Commits.

## Commands, skills and games

- A `pulse` command is one `CommandSpec` in `pkg/host/registry.blood`: help, `--schema`, parsing and the host's checks
  all come from it, and its `example` must parse (`just test`). A session command is handled in `Session.run`
  (`pkg/host/session.blood`). Give it a test in `tests/*.test.js` that runs it through `tools/bin/pulse`, and update
  [docs/agents.md](docs/agents.md) and the skill that shows it.
- A skill is `skills/NAME/SKILL.md`. Every `pulse` line in its code blocks runs, in order, in `tests/skills.test.js`;
  add the name there. `pulse skills check` checks the front matter.
- A new game action needs no change to the CLI, the skills or the test runner: declare it in `pulse.App.actions`.
  `consumers/harbor` and the `pulse-extend` skill show how.
- When a change is about speed, measure it with the `pulse-profile` skill and put the numbers, with the machine, in
  STATUS.md. Change STATUS.md whenever a check is added or changes.

## Regression tasks to start with

Each is one test, or one test and a small fix, and says how to check it. The behavior is there today unless the task
says otherwise; the test makes sure it stays.

- **A drag with the right button does not orbit.** In `tests/controls.test.js`, send `button-down --button right`,
  two moves and `button-up` to the cube and assert that the effects hold no `camera.orbit` and the yaw is unchanged.
  `bun test tests/controls.test.js`.
- **A goal met at its deadline passes; a tick later it fails.** In `tests/scenario.test.js`, write a cube scenario
  whose `goal tick == 30 by 30` passes and whose `goal tick == 31 by 30` fails as `deadline` at tick 30.
  `bun test tests/scenario.test.js`.
- **A profiled session still replays.** In `tests/profile.test.js`, start with `--record`, queue an action, profile
  20 ticks, `record` and `replay`: `matched` must be true. `bun test tests/profile.test.js`.
- **The extreme gamepad value.** In `pkg/platform/gamepad_tests.blood`, an axis of -32768 must read as exactly -1.0
  and 32767 as 1.0. `tools/bl blood test pkg/platform`.
- **Onboarding with a broken block.** In `tests/external.test.js`, an AGENTS.md with `<!-- pulse:begin -->` and no
  end must give `conflict` (exit 3) and stay as it was. `bun test tests/external.test.js`.
- **Shader diagnostics.** Feed `Gpu.create_pipeline` a WGSL file with an error on a known line and assert the
  `file:line:column` in the error (`pkg/gpu`; it needs the Vulkan driver the container has). `tools/bl blood test pkg/gpu`.
- **New: read the window's pixels.** Read the pixels of the window back in `triangle.window` (an X11 screenshot under
  Xvfb) and run the triangle probes on them. `just verify`.
- **New: a pushable crate.** Give `crates` a `crates.push` action (an impulse on the ball) and report its bodies through
  `pulse.App.state`; the test is that `describe actions` lists it without any change outside `examples/crates`.
