// Recordings, replay, restore and fork, through the pulse command. A replay of a session's own recording matches every
// tick; a recording whose actions moved by one tick, or whose recorded value differs, is caught at the first tick that
// differs, with the entity and the field; a recording of another version, of an action the game no longer has, or of
// another game is refused with its own exit code. Run: `just test-session`.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { examplesBuilt } from "./built.js";

const root = resolve(import.meta.dir, "..");
const pulseBin = join(root, "tools/bin/pulse");
const out = join(root, "build/test-timeline");
const project = join(root, "consumers/harbor");
const prefix = `r${process.pid}`;

function pulse(...args) {
  const r = Bun.spawnSync([pulseBin, ...args, "--json"], { cwd: root, stdout: "pipe", stderr: "pipe" });
  const text = r.stdout.toString().trim();
  try {
    return { code: r.exitCode, json: JSON.parse(text) };
  } catch {
    throw new Error(`pulse ${args.join(" ")} printed no JSON (exit ${r.exitCode}): ${text} ${r.stderr}`);
  }
}

function ok(...args) {
  const r = pulse(...args);
  if (r.code !== 0) throw new Error(`pulse ${args.join(" ")} exited ${r.code}: ${JSON.stringify(r.json)}`);
  return r.json;
}

const started = [];
function start(name, game, ...more) {
  const full = `${prefix}-${name}`;
  started.push(full);
  ok("session", "start", game, "--name", full, "--headless", "--paused", "--seed", "17", ...more);
  return full;
}

const digestOf = (session) => ok("inspect", "state", "--session", session).result.digest;
const rewrite = (from, to, change) => {
  const rec = JSON.parse(readFileSync(from, "utf8"));
  change(rec);
  writeFileSync(to, JSON.stringify(rec));
  return to;
};

let cube, cubeFile, crates, cratesFile;
const digests = {};

beforeAll(() => {
  if (!examplesBuilt) return;
  mkdirSync(out, { recursive: true });
  // The cube: 30 ticks, then an orbit and a held key from tick 31, then 30 more; the digest of every tenth tick kept.
  cube = start("cube", "cube", "--record");
  for (let t = 10; t <= 60; t += 10) {
    if (t === 40) {
      ok("input", "camera.orbit", "--args", '{"yaw":15}', "--session", cube);
      ok("press", "Left", "--ticks", "5", "--session", cube);
    }
    ok("step", "10", "--session", cube);
    digests[t] = digestOf(cube);
  }
  cubeFile = join(out, "cube.json");
  ok("record", "--session", cube, "--out", cubeFile);
  crates = start("crates", "crates", "--record");
  ok("step", "50", "--session", crates);
  cratesFile = join(out, "crates.json");
  ok("record", "--session", crates, "--out", cratesFile);
});

afterAll(() => {
  for (const name of started) Bun.spawnSync([pulseBin, "session", "stop", name, "--json"], { cwd: root });
});

describe.skipIf(!examplesBuilt)("recordings and replay", () => {
  test("a recording holds the seed, the actions at their ticks and every tick", () => {
    const rec = JSON.parse(readFileSync(cubeFile, "utf8"));
    expect(rec).toMatchObject({ format: "pulse.recording", version: 1, game: "cube", seed: 17, per_tick: true, tick_rate: 60, asset: null });
    expect(rec.ticks.length).toBe(60);
    expect(rec.end).toEqual({ tick: 60, digest: digests[60] });
    const orbit = rec.inputs.filter((i) => i.action === "camera.orbit");
    // The queued orbit, then the five ticks of the held key.
    expect(orbit.map((i) => [i.tick, !!i.held])).toEqual([[31, true], [31, false], [32, true], [33, true], [34, true], [35, true]]);
  });

  test("a recording of a game that loads a scene names the file and its SHA-256", () => {
    const name = `${prefix}-scene`;
    ok("session", "start", "scene", "--name", name, "--headless", "--paused");
    started.push(name);
    const file = join(out, "scene.json");
    ok("record", "--session", name, "--out", file);
    const { asset } = JSON.parse(readFileSync(file, "utf8"));
    const bytes = readFileSync(join(root, asset.path));
    expect(asset.sha256).toBe(`sha256:${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}`);
  });

  test("a replay in a new session matches every tick and ends at the same digest", () => {
    const r = ok("replay", cubeFile);
    expect(r.result).toMatchObject({ matched: true, tick: 60, digest: digests[60], compared_ticks: 60 });
    const crate = ok("replay", cratesFile);
    expect(crate.result.matched).toBe(true);
  });

  test("an action moved by one tick is caught at that tick, in the camera", () => {
    const file = rewrite(cubeFile, join(out, "cube-late.json"), (rec) => {
      for (const i of rec.inputs) if (!i.held) i.tick += 1;
    });
    const r = pulse("replay", file, "--keep", `${prefix}-late`);
    started.push(`${prefix}-late`);
    expect([r.code, r.json.status]).toEqual([1, "failed"]);
    expect(r.json.result.diverged_at).toBe(31);
    expect(r.json.result.differences.some((d) => d.path.startsWith("frame.camera"))).toBe(true);
    // The kept session stays at the tick where it first differs.
    expect(ok("observe", "--session", `${prefix}-late`).tick).toBe(31);
    expect(r.json.result.repro).toBe(`pulse replay ${file} --until 31 --keep NAME`);
  });

  test("a recorded value that differs names the tick, the entity and the field", () => {
    const file = rewrite(cratesFile, join(out, "crates-off.json"), (rec) => {
      const tick = rec.ticks.find((t) => t.tick === 30);
      const change = tick.changes.find((c) => c.path === "entities.e1.components.transform.position[0]");
      change.to += 0.25;
      tick.digest = "sha256:edited";
    });
    const r = pulse("replay", file);
    expect(r.code).toBe(1);
    expect(r.json.result.diverged_at).toBe(30);
    expect(r.json.result.differences).toHaveLength(1);
    expect(r.json.result.differences[0]).toMatchObject({ entity_name: "body 1", field: "transform.position[0]", path: "entities.e1.components.transform.position[0]" });
    expect(r.json.result.differences[0].entity).toMatch(/^g\d+\.e1\.v1$/);
  });

  test("a recording this pulse cannot play is refused, with the reason", () => {
    const v2 = pulse("replay", rewrite(cubeFile, join(out, "cube-v2.json"), (rec) => (rec.version = 2)));
    expect([v2.code, v2.json.status]).toEqual([2, "invalid"]);
    expect(v2.json.error.message).toContain("no migration");
    const gone = pulse("replay", rewrite(cubeFile, join(out, "cube-gone.json"), (rec) => {
      for (const i of rec.inputs) if (i.action === "camera.orbit") i.action = "camera.fly";
    }));
    expect([gone.code, gone.json.status]).toEqual([4, "unavailable"]);
    expect(gone.json.error.message).toContain("camera.fly at tick 31");
    const other = pulse("replay", cratesFile, "--session", cube);
    expect([other.code, other.json.status]).toEqual([3, "conflict"]);
    expect(other.json.error.message).toContain("the recording is of crates");
  });
});

describe.skipIf(!examplesBuilt)("restore and fork", () => {
  test("restore goes back to a tick: the same digest as then, a new world generation, nothing after it", () => {
    const s = start("restore", "cube", "--record");
    ok("replay", cubeFile, "--session", s);
    const before = ok("observe", "--session", s).world_generation;
    const r = ok("restore", "25", "--session", s);
    expect(r.tick).toBe(25);
    expect(r.world_generation).toBe(before + 1);
    ok("step", "5", "--session", s);
    expect(digestOf(s)).toBe(digests[30]);
    const forward = pulse("restore", "90", "--session", s);
    expect([forward.code, forward.json.status]).toEqual([2, "invalid"]);
    // The orbit at tick 31 was after the tick restored to, so it is gone: tick 40 is now another state.
    ok("step", "10", "--session", s);
    expect(digestOf(s)).not.toBe(digests[40]);
  });

  test("a fork starts where the source was at a tick, and leaves the source alone", () => {
    const s = start("fork-src", "cube", "--record");
    ok("replay", cubeFile, "--session", s);
    const name = `${prefix}-fork`;
    started.push(name);
    const f = ok("session", "fork", s, "--name", name, "--tick", "20");
    expect(f).toMatchObject({ command: "session fork", session: name, tick: 20 });
    expect(digestOf(name)).toBe(digests[20]);
    expect(ok("observe", "--session", s).tick).toBe(60);
    expect(digestOf(s)).toBe(digests[60]);
  });

  test("a game outside the engine forks too, from its own project", () => {
    const s = start("harbor", "harbor", "--project", project, "--record");
    ok("input", "sail.trim", "--args", '{"amount":1}', "--session", s);
    ok("step", "30", "--session", s);
    const name = `${prefix}-harbor2`;
    started.push(name);
    ok("session", "fork", s, "--name", name);
    expect(digestOf(name)).toBe(digestOf(s));
    const file = join(out, "harbor.json");
    ok("record", "--session", s, "--out", file);
    const gone = pulse("replay", rewrite(file, join(out, "harbor-gone.json"), (rec) => {
      for (const i of rec.inputs) if (i.action === "sail.trim") i.action = "sail.reef";
    }));
    expect([gone.code, gone.json.error.message]).toEqual([4, "the recording applies sail.reef at tick 1, which harbor does not have"]);
  });

  test("without --record a replay checks the start and the end only, and says so", () => {
    const s = start("plain", "cube");
    ok("step", "10", "--session", s);
    const file = join(out, "plain.json");
    const r = ok("record", "--session", s, "--out", file);
    expect(r.result.per_tick).toBe(0);
    expect(r.result.note).toContain("cannot say where a difference starts");
    expect(ok("replay", file).result).toMatchObject({ matched: true, compared_ticks: 0 });
  });
});
