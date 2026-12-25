// Drives real sessions through the `pulse` command, as an agent would: the walkthrough of docs/agents.md on the cube,
// replay, retries with request ids, refusals and their exit codes, cursors, waits and batches.
// Run: `just test-session` (needs build/pulse; uses tools/bin/pulse, so it works where build/pulse cannot run natively).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { examplesBuilt } from "./built.js";

const root = resolve(import.meta.dir, "..");
const pulseBin = join(root, "tools/bin/pulse");
const out = join(root, "build/test-session");
const prefix = `t${process.pid}`;

/** Runs pulse with these arguments; gives the exit code and the parsed JSON reply. */
function pulse(...args) {
  const r = Bun.spawnSync([pulseBin, ...args, "--json"], { cwd: root, stdout: "pipe", stderr: "pipe" });
  const text = r.stdout.toString().trim();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`pulse ${args.join(" ")} printed no JSON (exit ${r.exitCode}): ${text} ${r.stderr}`);
  }
  return { code: r.exitCode, json, text };
}

function ok(...args) {
  const r = pulse(...args);
  if (r.code !== 0) throw new Error(`pulse ${args.join(" ")} exited ${r.code}: ${r.text}`);
  expect(r.json.status).toBe("ok");
  return r.json;
}

const started = [];
function start(name, game = "cube", ...more) {
  const full = `${prefix}-${name}`;
  started.push(full);
  ok("session", "start", game, "--name", full, "--headless", "--paused", "--seed", "17", ...more);
  return full;
}

/** The walkthrough: 59 ticks, an orbit queued, one more tick, then evidence. Gives what it saw. */
function walkthrough(session, withOrbit = true) {
  const actions = ok("describe", "actions", "--session", session).result;
  expect(actions.find((a) => a.name === "camera.orbit")?.available).toBe(true);
  expect(ok("step", "59", "--session", session).tick).toBe(59);
  if (withOrbit) ok("input", "camera.orbit", "--args", '{"yaw":15}', "--session", session);
  const seen = ok("observe", "--session", session);
  expect(seen.tick).toBe(59);
  expect(seen.result.tick).toBe(59);
  ok("step", "1", "--session", session);
  const png = join(out, `${session}.png`);
  const shot = ok("capture", "--session", session, "--out", png);
  const state = ok("inspect", "state", "--session", session, "--out", join(out, `${session}.json`));
  return { seen, shot, state, png };
}

beforeAll(() => {
  if (!examplesBuilt) return;
  mkdirSync(out, { recursive: true });
});

afterAll(() => {
  for (const s of started) Bun.spawnSync([pulseBin, "session", "stop", s, "--json"], { cwd: root });
});

describe.skipIf(!examplesBuilt)("discovery", () => {
  test("describe, games and help say what there is without a session", () => {
    const d = ok("describe").result;
    expect(d.commands.map((c) => c.name)).toContain("session start");
    expect(d.games).toContain("cube");
    expect(d.unsupported.length).toBeGreaterThan(0);
    const games = ok("games", "list").result.games;
    expect(games.find((g) => g.name === "cube").actions).toEqual(["camera.orbit", "camera.zoom"]);
    expect(games.find((g) => g.name === "triangle").actions).toEqual([]);
    const schema = Bun.spawnSync([pulseBin, "step", "--schema"], { cwd: root }).stdout.toString();
    expect(JSON.parse(schema).command.args[0].name).toBe("count");
    expect(ok("describe", "input", "--schema").result.schema.title).toBe("pulse action");
  });
});

describe.skipIf(!examplesBuilt)("the walkthrough on the cube", () => {
  let a, b, plain;
  beforeAll(() => {
    a = walkthrough(start("orbit"));
    b = walkthrough(start("replay"));
    plain = walkthrough(start("plain"), false);
  });

  test("observe reports tick 59 with the action queued; capture and state report 60 with one digest", () => {
    expect(a.seen.result.queued).toEqual(["camera.orbit"]);
    expect(a.shot.tick).toBe(60);
    expect(a.state.tick).toBe(60);
    expect(a.shot.result.digest).toBe(a.state.result.digest);
    expect(a.shot.evidence).toEqual([a.png]);
    expect(existsSync(a.png)).toBe(true);
    expect(a.state.result.applied).toEqual([{ tick: 60, seq: 1, action: "camera.orbit", args: { yaw: 15, pitch: 0.0 } }]);
  });

  test("the camera really turned: by 15 degrees, compared with the same run without the action", () => {
    const yaw = a.state.result.state.game.orbit.yaw;
    const before = plain.state.result.state.game.orbit.yaw;
    expect(yaw - before).toBeCloseTo((15 * Math.PI) / 180, 5);
    expect(a.state.result.state.frame.camera.eye).not.toEqual(plain.state.result.state.frame.camera.eye);
    expect(a.state.result.digest).not.toBe(plain.state.result.digest);
  });

  test("a replay (same seed, same actions at the same ticks) reproduces the state exactly", () => {
    expect(b.state.result.digest).toBe(a.state.result.digest);
    expect(Bun.file(b.png).size).toBe(Bun.file(a.png).size);
  });

  test("the capture names the cube's mesh with its bounds on the picture", () => {
    const v = a.shot.result.visible;
    expect(v.length).toBe(1);
    expect(v[0].mesh_name).toBe("cube");
    const [l, t, r, bo] = v[0].bounds;
    expect(l).toBeGreaterThan(0);
    expect(r).toBeLessThan(800);
    expect(t).toBeLessThan(bo);
  });
});

describe.skipIf(!examplesBuilt)("retries, refusals and cursors", () => {
  let s;
  beforeAll(() => {
    s = start("rules");
  });

  test("a step retried with its request id (the reply was lost) runs once and gives the same reply", () => {
    const first = pulse("step", "5", "--session", s, "--request-id", "lost-step-1");
    const again = pulse("step", "5", "--session", s, "--request-id", "lost-step-1");
    expect(again.text).toBe(first.text);
    expect(ok("session", "status", "--session", s).tick).toBe(5);
    const reused = pulse("step", "6", "--session", s, "--request-id", "lost-step-1");
    expect(reused.code).toBe(3);
    expect(reused.json.status).toBe("conflict");
  });

  test("an input retried with its request id is queued once", () => {
    pulse("input", "camera.orbit", "--args", '{"yaw":1}', "--session", s, "--request-id", "lost-input-1");
    pulse("input", "camera.orbit", "--args", '{"yaw":1}', "--session", s, "--request-id", "lost-input-1");
    expect(ok("session", "status", "--session", s).result.queued).toEqual(["camera.orbit"]);
  });

  test("wrong requests are refused with their status and exit code, and nothing changes", () => {
    const before = ok("observe", "--session", s).result;
    const cases = [
      [["input", "light.turn", "--session", s], 4, "unavailable"],
      [["input", "camera.orbit", "--args", '{"yaw":500}', "--session", s], 2, "invalid"],
      [["input", "camera.orbit", "--args", '{"degrees":15}', "--session", s], 2, "invalid"],
      [["step", "--session", `${prefix}-nobody`], 4, "unavailable"],
      [["step", "--session", s, "--role", "observer"], 4, "unavailable"],
      [["input", "camera.orbit", "--session", s, "--role", "observer"], 4, "unavailable"],
      [["session", "start", "cube", "--name", s], 3, "conflict"],
      [["observe", "--since", "yesterday", "--session", s], 2, "invalid"],
    ];
    for (const [args, code, status] of cases) {
      const r = pulse(...args);
      expect([args.join(" "), r.code, r.json.status]).toEqual([args.join(" "), code, status]);
      expect(r.json.error.message.length).toBeGreaterThan(0);
    }
    expect(pulse("input", "light.turn", "--session", s).json.error.message).toContain("camera.orbit");
    // The error names the argument, what it should be and what it was.
    const big = pulse("input", "camera.orbit", "--args", '{"yaw":500}', "--session", s).json.error;
    expect([big.field, big.expected, big.actual]).toEqual(["args.yaw", expect.stringMatching(/^<= /), 500]);
    expect(pulse("input", "camera.orbit", "--args", '{"degrees":15}', "--session", s).json.error.field).toBe("args.degrees");
    const limit = pulse("events", "--limit", "5000", "--session", s).json.error;
    expect([limit.field, limit.expected, limit.actual]).toEqual(["limit", "<= 1000", 5000]);
    const after = ok("observe", "--session", s).result;
    expect([after.tick, after.digest]).toEqual([before.tick, before.digest]);
  });

  test("reading never moves time: status, attach, observe, events, inspect and capture as an observer", () => {
    const t = ok("session", "status", "--session", s).tick;
    ok("session", "attach", s, "--role", "observer");
    ok("observe", "--session", s, "--role", "observer");
    ok("events", "--session", s, "--role", "observer");
    ok("inspect", "state", "--session", s, "--role", "observer");
    ok("capture", "--session", s, "--out", join(out, "rules.png"), "--role", "observer");
    expect(ok("session", "status", "--session", s).tick).toBe(t);
  });

  test("a cursor gives the changes and events since it; one the session no longer has asks for a resync", () => {
    const c = ok("observe", "--session", s).result.cursor;
    ok("step", "2", "--session", s);
    const since = ok("observe", "--since", c, "--session", s).result;
    expect(since.resync).toBe(false);
    expect(since.changes.map((x) => x.path)).toContain("tick");
    expect(since.events.map((e) => e.name)).toContain("input.applied");
    const stale = ok("observe", "--since", "g1.r3.e0", "--session", s).result;
    expect(stale.resync).toBe(true);
    const ev = ok("events", "--since", "g1.r0.e0", "--limit", "1", "--session", s).result;
    expect(ev.events.length).toBe(1);
    expect(ev.more).toBe(true);
  });

  test("reset starts again at tick 0 in a new world generation, and old cursors resync", () => {
    const c = ok("observe", "--session", s).result.cursor;
    const r = ok("reset", "--session", s);
    expect([r.tick, r.world_generation]).toEqual([0, 2]);
    expect(ok("observe", "--since", c, "--session", s).result.resync).toBe(true);
  });
});

describe.skipIf(!examplesBuilt)("waits and batches", () => {
  test("in a paused session, wait is a bounded advance: the cube's first whole turn comes at tick 419", () => {
    const s = start("wait");
    const w = ok("wait", "--event", "cube.turned", "--max-ticks", "600", "--session", s);
    expect(w.result.found).toBe(true);
    expect(w.result.event.tick).toBe(419);
    expect(w.tick).toBe(419);
    const late = pulse("wait", "--event", "cube.turned", "--max-ticks", "10", "--session", s);
    expect([late.code, late.json.status, late.json.tick]).toEqual([5, "timeout", 429]);
  });

  test("wait --until advances until a condition on the state holds, and gives the last value it saw when it does not", () => {
    const s = start("until");
    const w = ok("wait", "--until", "state.tick >= 30", "--max-ticks", "100", "--session", s);
    expect([w.result.found, w.result.value, w.result.ticks, w.tick]).toEqual([true, 30, 30, 30]);
    const late = pulse("wait", "--until", "state.tick > 1000", "--max-ticks", "5", "--session", s);
    expect([late.code, late.json.status, late.json.result.value, late.json.tick]).toEqual([5, "timeout", 35, 35]);
    expect([late.json.error.field, late.json.error.actual]).toEqual(["state.tick", 35]);
    expect(pulse("wait", "--until", "state.tick is 3", "--session", s).code).toBe(2);
    expect(pulse("wait", "--session", s).code).toBe(2);
    expect(pulse("wait", "--event", "cube.turned", "--until", "tick > 1", "--session", s).code).toBe(2);
  });

  test("a batch runs in order and stops at the first operation that fails", () => {
    const s = start("batch");
    const good = join(out, "good.json");
    writeFileSync(good, JSON.stringify([
      { op: "step", count: 59 },
      { op: "input", action: "camera.orbit", args: { yaw: 15 } },
      { op: "step" },
      { op: "assert", path: "tick", equals: 60 },
      { op: "assert", path: "state.game.orbit.yaw", above: 0.86 },
      { op: "capture", out: join(out, "batch.png") },
    ]));
    const r = ok("batch", "--file", good, "--session", s);
    expect(r.result.completed).toBe(6);
    expect(r.evidence).toEqual([join(out, "batch.png")]);
    const bad = join(out, "bad.json");
    writeFileSync(bad, JSON.stringify([{ op: "step" }, { op: "assert", path: "tick", equals: 99 }, { op: "step" }]));
    const f = pulse("batch", "--file", bad, "--session", s);
    expect([f.code, f.json.status, f.json.result.failed_at, f.json.tick]).toEqual([1, "failed", 1, 61]);
  });

  test("a batch takes the nested args form too, and a malformed one is refused before anything runs", () => {
    const s = start("nested");
    const nested = join(out, "nested.json");
    writeFileSync(nested, JSON.stringify([
      { op: "step", args: { ticks: 59 } },
      { op: "input", args: { action: "camera.orbit", params: { yaw: 15 } } },
      { op: "assert", args: { path: "clock.tick", eq: 59 } },
      { op: "step", args: { ticks: 1 } },
      { op: "assert", args: { path: "clock.tick", eq: 60 } },
      { op: "assert", args: { path: "state.game.orbit.yaw", gt: 0.86 } },
    ]));
    expect(ok("batch", "--file", nested, "--session", s).result.completed).toBe(6);
    for (const ops of [
      [{ op: "step" }, { op: "jump" }],
      [{ op: "step" }, { op: "step", args: { ticks: 0 } }],
      [{ op: "step" }, { op: "assert", args: { path: "tick" } }],
      [{ op: "step" }, "step"],
    ]) {
      const file = join(out, "malformed.json");
      writeFileSync(file, JSON.stringify(ops));
      const r = pulse("batch", "--file", file, "--session", s);
      expect([r.code, r.json.status, r.json.tick]).toEqual([2, "invalid", 60]);
    }
    const file = join(out, "malformed.json");
    writeFileSync(file, JSON.stringify([{ op: "step", args: { ticks: 0 } }]));
    expect(pulse("batch", "--file", file, "--session", s).json.error).toMatchObject({ field: "[0].count", expected: ">= 1", actual: 0 });
  });
});

describe.skipIf(!examplesBuilt)("simulation-only sessions", () => {
  test("run the same systems without a GPU, and refuse what would draw", () => {
    const sim = start("sim", "cube", "--simulation-only");
    const drawn = start("drawn");
    ok("step", "30", "--session", sim);
    ok("step", "30", "--session", drawn);
    expect(ok("session", "status", "--session", sim).result.simulation_only).toBe(true);
    expect(ok("inspect", "state", "--session", sim).result.digest).toBe(ok("inspect", "state", "--session", drawn).result.digest);
    for (const args of [["capture"], ["pick", "10", "10"], ["profile", "--ticks", "2"]]) {
      const r = pulse(...args, "--session", sim);
      expect([args[0], r.code, r.json.error.message]).toEqual([args[0], 4, expect.stringContaining("simulation-only")]);
    }
    expect(pulse("session", "start", "cube", "--name", `${prefix}-both`, "--visible", "--simulation-only").code).toBe(2);
  });
});
