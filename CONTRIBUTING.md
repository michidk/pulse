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

## Small tasks to start with

- `pulse doctor`: report the Vulkan instance version and whether `VK_LAYER_KHRONOS_validation` is installed.
- A test that feeds `Gpu.create_pipeline` a broken shader and checks the `file:line:column` in the error.
- `pulse capture --list` to print the examples.
- Give `crates` a `crates.push` action (a ball pushed by an impulse) and report its bodies through `pulse.App.state`.
- `pulse describe actions --game NAME` for a game with a manifest, by asking its binary rather than starting a session.
- Read the pixels of the window back in `triangle.window` (an X11 screenshot under Xvfb) and run the triangle probes on them.
