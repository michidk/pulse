# Pulse tooling. Every recipe but `assets` and `validate-assets` runs in the dev container (tools/bl), so no local
# Clang, Vulkan driver or display is needed.
# BLOOD_HOME names the Blood 0.0.23 toolchain directory (default: ../.blood).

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

# Build the harbor game, a consumer of Pulse outside the engine that sessions start from its pulse-game.json.
harbor: native
    {{bl}} blood build harbor.host.main -o consumers/harbor/build/harbor --release

# A version-matched installation in build/dist/pulse (and pulse.tar.gz): the binary with the skills, shaders and
# assets it reads, which it finds next to its bin/ directory.
dist: build
    rm -rf build/dist && mkdir -p build/dist/pulse/bin && cp build/pulse build/dist/pulse/bin/
    tar -cf - skills assets examples/*/*.wgsl LICENSE THIRD-PARTY-NOTICES.md | tar -xf - -C build/dist/pulse
    tar -czf build/dist/pulse.tar.gz -C build/dist pulse

# Unit tests: the Rapier shim's (Rust) and Blood's. One needs a Vulkan driver, which the container has.
test: native
    sh tools/cargo test --locked
    {{bl}} blood test pkg examples consumers

# Type check and lint: both must be clean before a change is done.
check:
    {{bl}} blood check pkg examples web consumers
    {{bl}} blood lint pkg examples web consumers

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
    {{bl}} {{pulse}} capture inventory --out docs/screenshots/inventory.png

# Build the web page into build/site: both WebAssembly modules, the page, shaders and assets.
web:
    sh tools/web

# Build the web page and test its modules in Bun (no GPU): every example starts, steps and draws.
test-web: web
    bun test site/

# Draw every demo through the web page's renderer on WebGPU (Deno, lavapipe) and check that each picture is exactly
# the one `pulse capture` draws.
verify-web: build web
    {{bl}} env DENO_DIR={{justfile_directory()}}/build/deno $(sh tools/deno) run --allow-read --allow-write=build --allow-run=build/pulse --unstable-webgpu site/webgpu_check.js

# Serve the web page on http://localhost:8000 (WebGPU needs a browser that has it).
serve-web: web
    python3 -m http.server -d build/site 8000

# Drive real sessions through the pulse command as an agent would, and run every command the skills show (bun on the host).
test-session: dist harbor
    bun test tests/

# Everything a change must pass.
all: check test verify test-web verify-web test-session
