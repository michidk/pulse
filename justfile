# Pulse tooling. Every recipe but `assets` and `validate-assets` runs in the dev container (tools/bl), so no local
# Clang, Vulkan driver or display is needed.
# BLOOD_HOME names the Blood 0.0.19 toolchain directory (default: ../.blood).

bl := justfile_directory() / "tools/bl"
pulse := "build/pulse"

# List the recipes.
default:
    @just --list

# Build the Rapier shim (Rust) as a static library. Runs in the rust:1.100.1-bookworm image; PULSE_PULL=1 pulls it.
native:
    sh tools/cargo build --release

# Build the `pulse` binary.
build: native
    {{bl}} blood build pulse.cli.main -o {{pulse}} --release

# Unit tests. One needs a Vulkan driver, which the container has.
test: native
    {{bl}} blood test pkg examples

# Type check and lint: both must be clean before a change is done.
check:
    {{bl}} blood check pkg examples
    {{bl}} blood lint pkg examples

# Say whether this machine can draw.
doctor *args: build
    {{bl}} {{pulse}} doctor {{args}}

# Draw one frame of an example off screen: `just capture triangle --out t.png --json`.
capture example *args: build
    {{bl}} {{pulse}} capture {{example}} {{args}}

# Show an example in a window on your display (needs DISPLAY or WAYLAND_DISPLAY and a Vulkan driver the container can reach).
run example *args: build
    {{bl}} {{pulse}} run {{example}} {{args}}

# Show an example for some frames on a virtual display, to test the window path without a screen.
run-headless example frames="30": build
    {{bl}} xvfb-run -a {{pulse}} run {{example}} --frames {{frames}} --json

# The acceptance checks, with a virtual display so that the window checks run too.
verify *args: build
    {{bl}} xvfb-run -a {{pulse}} verify {{args}}

# Say what a GLB file holds once Pulse has read it: `just inspect assets/demo.glb --json`.
inspect asset *args: build
    {{bl}} {{pulse}} inspect scene --asset {{asset}} {{args}}

# Time the particle example in both memory layouts: `just bench --counts 1000,10000,100000 --seed 17 --json`.
bench *args: build
    {{bl}} {{pulse}} bench particles {{args}}

# Write the GLB fixtures again from tools/make_assets.py (on the host: needs python3).
assets:
    python3 -I tools/make_assets.py assets

# Check the GLB fixtures with the Khronos glTF Validator (on the host: needs bun, and the network once).
validate-assets:
    bun tools/validate_assets.js assets/demo.glb assets/second.glb

# Redraw the pictures the README shows.
screenshots: build
    {{bl}} {{pulse}} capture triangle --out docs/screenshots/triangle.png
    {{bl}} {{pulse}} capture cube --tick 60 --out docs/screenshots/cube.png
    {{bl}} {{pulse}} capture scene --out docs/screenshots/scene.png
    {{bl}} {{pulse}} capture particles --tick 240 --out docs/screenshots/particles.png
    {{bl}} {{pulse}} capture crates --tick 45 --out docs/screenshots/crates.png

# Everything a change must pass.
all: check test verify
