// A visible session: a window shows the game as it runs while the session answers every command. Needs an X display:
// in the dev container the test starts its own Xvfb; on a machine that runs build/pulse directly it uses $DISPLAY and
// is skipped without one. Run: `just test-session`.
import { afterAll, describe, expect, test } from "bun:test";
import { join, resolve } from "node:path";
import { examplesBuilt } from "./built.js";

const root = resolve(import.meta.dir, "..");
const pulseBin = join(root, "tools/bin/pulse");
// As tools/bin/pulse decides: the binary itself where it runs, unless PULSE_CONTAINER asks for the dev container.
const native = !process.env.PULSE_CONTAINER && Bun.spawnSync([join(root, "build/pulse"), "--version"]).exitCode === 0;
const container = `pulse-dev-${process.getuid()}`;
const display = native ? process.env.DISPLAY : ":94";
if (!native && display) {
  // tools/bin/pulse has started the container by now if it can; the first call below makes sure.
  Bun.spawnSync([pulseBin, "session", "list", "--json"], { cwd: root });
  Bun.spawnSync(["docker", "exec", "-d", container, "Xvfb", display, "-screen", "0", "1024x768x24", "-nolisten", "tcp"]);
  Bun.sleepSync(1000);
}
const env = { ...process.env, DISPLAY: display ?? "" };
const name = `vis-${process.pid}`;

function pulse(...args) {
  const r = Bun.spawnSync([pulseBin, ...args, "--json"], { cwd: root, stdout: "pipe", stderr: "pipe", env });
  return { code: r.exitCode, json: JSON.parse(r.stdout.toString().trim()) };
}

afterAll(() => {
  pulse("session", "stop", name);
  pulse("session", "stop", `${name}-run`);
  if (!native) Bun.spawnSync(["docker", "exec", container, "pkill", "-f", `Xvfb ${display}`]);
});

describe.skipIf(!display || !examplesBuilt)("a visible session", () => {
  test("draws frames while it answers commands, takes the same input, and stops with its window", async () => {
    const started = pulse("session", "start", "cube", "--name", name, "--visible", "--paused", "--seed", "17");
    expect([started.code, started.json.status]).toEqual([0, "ok"]);
    await Bun.sleep(500);
    const first = pulse("session", "status", "--session", name).json.result;
    expect(first.visible).toBe(true);
    expect(first.frames_shown).toBeGreaterThan(5);
    expect(pulse("event", "key-down", "--key", "Right", "--ticks", "10", "--session", name).json.result.effects).toEqual(["pressed Right"]);
    pulse("step", "10", "--session", name);
    const state = pulse("inspect", "state", "--session", name).json.result;
    expect(state.state.game.orbit.yaw).toBeCloseTo(0.6 + 10 * 0.03, 4);
    expect(pulse("capture", "--session", name, "--out", join(root, "build/test-visible.png")).json.result.draws).toBe(1);
    expect(pulse("session", "status", "--session", name).json.result.frames_shown).toBeGreaterThan(first.frames_shown);
    expect(pulse("session", "stop", name).code).toBe(0);
    await Bun.sleep(300);
    expect(pulse("session", "status", "--session", name).code).toBe(4);
  });

  test("pulse run --attach is a normal run that pulse commands attach to, and ends when its session ends", async () => {
    const run = Bun.spawn([pulseBin, "run", "cube", "--attach", `${name}-run`, "--json"], { cwd: root, stdout: "pipe", stderr: "pipe", env });
    let status;
    for (let i = 0; i < 40 && status?.code !== 0; i++) {
      await Bun.sleep(250);
      status = pulse("session", "status", "--session", `${name}-run`);
    }
    expect(status.json.result).toMatchObject({ visible: true, paused: false });
    const before = pulse("inspect", "state", "--session", `${name}-run`).json.tick;
    await Bun.sleep(300);
    expect(pulse("inspect", "state", "--session", `${name}-run`).json.tick).toBeGreaterThan(before);
    expect(pulse("session", "stop", `${name}-run`).code).toBe(0);
    expect(await run.exited).toBe(0);
    expect(JSON.parse((await new Response(run.stdout).text()).trim()).command).toBe("session start");
  }, 30000);
});
