# Status

Last verified 2026-12-23, in the `tools/docker` container on Linux x86-64. No source revision is recorded for the
first commit; later entries name the commit they were run at.

## Pins

| What | Version |
|---|---|
| Blood | 0.0.19 (`#5e13f0cd`, store vintage `#c0ae8ad1`); binary sha256 `64eca06fd298496edcc7b99600f6f7dbee20939b64cfa46b2c255155e76c573d` |
| bgpu | `2132429858ed1240686f644073edb432190070f1`, submodule at `third_party/bgpu` |
| Container | `ubuntu:24.04` with clang-18, lld-18, libvulkan1, mesa-vulkan-drivers, vulkan-validationlayers, xvfb |
| Vulkan driver | llvmpipe, Mesa 25.2.8-0ubuntu0.24.04.5 (LLVM 20.1.2), API 1.4.318, software |
| Validation layer | `VK_LAYER_KHRONOS_validation` 1.3.275 installed; not yet exercised by Pulse |
| Build flags | `blood build --release`, no others |

The container image is not pinned by digest, so Mesa can change when it is rebuilt.

## Verified

| Check | Command | Result |
|---|---|---|
| Upstream bgpu draws on this driver | in a bgpu checkout: `blood build bgpu_hal_examples.main -o hal-examples --release`, then `./hal-examples triangle triangle.rgba` | pass: 256 × 256 RGBA, clear color (26, 51, 76) at the corners, red, green and blue toward the three vertices, 20,948 distinct colors |
| Pulse builds against bgpu from its own workspace | `tools/bl blood build pulse.cli.main -o build/pulse --release` | pass, 37 s warm |
| Vulkan adapter is found and reported | `tools/bl build/pulse doctor --json` | pass, exit 0, `backend: "vulkan"` |
| No driver is reported, not hidden | `build/pulse doctor --json` on the host, which has no Vulkan | exit 1, `ok: false`, with bgpu's message |
| Unit tests | `tools/bl blood test pkg` | 4 of 4 pass; the adapter test fails in a container without a Vulkan driver, as it should |
| Type check and lint | `tools/bl blood check pkg && tools/bl blood lint pkg` | clean |

## Not done

- Pulse draws nothing yet. M1 (the off-screen triangle, PNG readback, pixel tests, window presentation) has not
  started.
- Upstream `bgpu_examples` (`hello-window`, the bgpu-level API) has not been built or run; only the HAL example has.
- Window presentation is untested. There is no display here; the container has Xvfb for it.
- Validation is requested by `Options { validation: true }` but nothing yet confirms the layer loaded or turns its
  messages into a failure.
- No hardware GPU and no Windows run.

## Known issues

- Blood 0.0.19 cannot fetch bgpu as a `.Git` dependency because of the hyphens in its package names. See
  `docs/architecture.md`.
- A first release build of bgpu takes about two minutes and needs several GiB of memory.

## Next

1. `pulse.gpu`: open a device, make an 800 × 600 `Rgba8Unorm` target, a pipeline from WGSL, clear, draw, submit, read
   back with the 3,328-byte row stride stripped.
2. `pkg/pulse` and `examples/triangle`, then `pulse capture triangle --out triangle.png --json`.
3. A pixel-region test, and proof that it fails when the draw is skipped.
4. `pulse.platform` and `pulse run triangle` under Xvfb.
