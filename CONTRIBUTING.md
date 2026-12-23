# Contributing

Read [docs/architecture.md](docs/architecture.md) first: it says which package may know about what.

## Loop

```sh
tools/bl blood test pkg/gpu                  # while editing: the tests that reach your change
tools/bl blood check pkg && tools/bl blood lint pkg     # before you finish: both must be clean
tools/bl blood build pulse.cli.main -o build/pulse --release
tools/bl build/pulse doctor --json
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
- Parse the command line with `std.cli` once a second command exists.
- Add a `--validation` flag to `doctor` that passes `Options { validation: true }` to `pulse.gpu.probe`.
