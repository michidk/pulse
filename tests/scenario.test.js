// Scenario tests through the pulse command: a scenario that holds passes; each kind of failure is reported with its
// line and tick, and its recording plays again to that tick; a scenario that cannot run is told apart from one that
// fails. Run: `just test-session`.
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { examplesBuilt } from "./built.js";

const root = resolve(import.meta.dir, "..");
const pulseBin = join(root, "tools/bin/pulse");
const dir = join(root, "build/test-scenarios");
const delivery = readFileSync(join(root, "scenarios/harbor-delivery.pulse"), "utf8").replace("project ../consumers/harbor", `project ${join(root, "consumers/harbor")}`);
mkdirSync(dir, { recursive: true });

function pulse(...args) {
  const r = Bun.spawnSync([pulseBin, ...args, "--json"], { cwd: root, stdout: "pipe", stderr: "pipe" });
  return { code: r.exitCode, json: JSON.parse(r.stdout.toString().trim()) };
}

const started = [];
afterAll(() => {
  for (const name of started) Bun.spawnSync([pulseBin, "session", "stop", name, "--json"], { cwd: root });
});

// The delivery with one line changed, as a file of its own.
function variant(name, from, to) {
  expect(delivery).toContain(from);
  const file = join(dir, `${name}.pulse`);
  writeFileSync(file, delivery.replace(from, to));
  return file;
}

const lineOf = (text, start) => text.split("\n").findIndex((l) => l.startsWith(start)) + 1;

describe("pulse test", () => {
  test("the delivery scenario passes, with the tick each goal was met at", () => {
    const r = pulse("test", "scenarios/harbor-delivery.pulse");
    expect([r.code, r.json.status]).toEqual([0, "ok"]);
    expect(r.json.result).toMatchObject({ passed: true, ticks: 400, failure: null, recording: null, rerun: "pulse test scenarios/harbor-delivery.pulse" });
    expect(r.json.result.goals.map((g) => g.met_at)).toEqual([342, 360]);
  });

  test("each kind of failure names its line and tick, and its recording plays again to that tick", () => {
    const cases = [
      ["invariant", variant("invariant", "speed <= 4.5", "speed <= 3"), "always", 30],
      ["event_order", variant("order", "order boat.docked cargo.loaded boat.docked cargo.delivered", "order cargo.delivered cargo.loaded"), "order", 2],
      ["deadline", variant("deadline", "by 350", "by 300"), 'goal state.game.docked', 300],
      ["forbidden_event", variant("aground", 'at 3 sail.trim {"amount": 1}', 'at 3 sail.trim {"amount": 1}\nat 3 boat.steer {"rudder": 0.4}'), "forbid", 195],
    ];
    for (const [kind, file, start, tick] of cases) {
      const r = pulse("test", file);
      expect([kind, r.code, r.json.status]).toEqual([kind, 1, "failed"]);
      const f = r.json.result.failure;
      expect([f.kind, f.line, f.tick]).toEqual([kind, lineOf(readFileSync(file, "utf8"), start), tick]);
      expect(r.json.error.message.startsWith(`${file}:${f.line}: ${kind}: `)).toBe(true);
      expect(r.json.evidence).toEqual([r.json.result.recording]);
      const keep = `repro-${process.pid}-${kind.replace("_", "-")}`;
      started.push(keep);
      const repro = r.json.result.repro.replace("--keep repro", `--keep ${keep}`).split(" ").slice(1);
      const played = pulse(...repro);
      expect([played.code, played.json.result.matched, played.json.tick]).toEqual([0, true, tick]);
    }
  }, 30000);

  test("the failing tick's state is there to inspect when the session is kept", () => {
    const name = `kept-${process.pid}`;
    started.push(name);
    const r = pulse("test", join(dir, "invariant.pulse"), "--keep", name);
    expect(r.code).toBe(1);
    const state = pulse("inspect", "state", "--session", name).json;
    expect(state.tick).toBe(30);
    expect(state.result.state.game.boat.speed).toBeGreaterThan(3);
  });

  test("a scenario that cannot run is not a failure of the game", () => {
    const early = pulse("test", variant("early", "at 360 cargo.unload", "at 100 cargo.unload"));
    expect([early.code, early.json.status, early.json.result.failure.kind]).toEqual([4, "unavailable", "setup"]);
    expect(early.json.error.message).toContain("cargo.unload cannot be taken now: the boat is not docked at the east pier");
    const unknown = pulse("test", variant("unknown", "at 360 cargo.unload", "at 360 cargo.throw"));
    expect([unknown.code, unknown.json.result.failure.kind]).toEqual([4, "setup"]);
    const file = join(dir, "broken.pulse");
    writeFileSync(file, "game harbor\nwait 3\n");
    const broken = pulse("test", file);
    expect([broken.code, broken.json.status]).toEqual([2, "invalid"]);
    expect(broken.json.error.message).toBe(`${file}:2: 'wait' does not start a scenario line; one starts with game, project, seed, ticks, at, always, goal, forbid and order`);
  });

  test.skipIf(!examplesBuilt)("in a running session, a scenario of another game is refused", () => {
    const name = `cube-${process.pid}`;
    started.push(name);
    pulse("session", "start", "cube", "--name", name, "--headless", "--paused");
    const r = pulse("test", "scenarios/harbor-delivery.pulse", "--session", name);
    expect([r.code, r.json.status]).toEqual([3, "conflict"]);
  });

  test("a scenario that checks nothing is refused: it would pass whatever the game did", () => {
    const file = join(dir, "empty.pulse");
    writeFileSync(file, "game cube\nticks 10\nat 1 camera.orbit {\"yaw\": 5}\n");
    const r = pulse("test", file);
    expect([r.code, r.json.status]).toEqual([2, "invalid"]);
    expect(r.json.error.message).toContain("checks nothing");
  });

  test.skipIf(!examplesBuilt)("a scenario out of time is a timeout, and a game that dies during it is a crash", async () => {
    const file = join(dir, "long.pulse");
    writeFileSync(file, "game cube\nticks 1000000\nalways tick >= 0\n");
    const late = pulse("test", file, "--timeout-ms", "200");
    expect([late.code, late.json.status, late.json.result.failure.kind]).toEqual([5, "timeout", "timeout"]);
    const name = `crash-${process.pid}`;
    started.push(name);
    const run = Bun.spawn([pulseBin, "test", file, "--keep", name, "--json"], { cwd: root, stdout: "pipe", stderr: "pipe" });
    await Bun.sleep(1500);
    const host = ["pkill", "-9", "-f", `session host --game cube --name ${name}`];
    const container = `pulse-dev-${process.getuid()}`;
    const inside = Bun.spawnSync(["docker", "container", "inspect", container], { stdout: "ignore", stderr: "ignore" }).exitCode === 0;
    Bun.spawnSync(inside ? ["docker", "exec", container, ...host] : host);
    const code = await run.exited;
    const r = JSON.parse((await new Response(run.stdout).text()).trim());
    expect([code, r.status, r.result.failure.kind]).toEqual([6, "internal", "crash"]);
    // The dead host's socket is left behind: stop removes it, and list no longer shows it.
    const stop = pulse("session", "stop", name);
    expect([stop.code, stop.json.result.stopped]).toEqual([0, false]);
    expect(pulse("session", "list").json.result.sessions.map((s) => s.name)).not.toContain(name);
  }, 30000);
});
