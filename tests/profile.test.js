// Profiling through the pulse command: the next ticks run with every system timed and each one drawn, and timing
// changes nothing the game computes. Run: `just test-session`.
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { examplesBuilt } from "./built.js";

const root = resolve(import.meta.dir, "..");
const pulseBin = join(root, "tools/bin/pulse");
const out = join(root, "build/test-profile");
const prefix = `f${process.pid}`;
mkdirSync(out, { recursive: true });

function pulse(...args) {
  const r = Bun.spawnSync([pulseBin, ...args, "--json"], { cwd: root, stdout: "pipe", stderr: "pipe" });
  return { code: r.exitCode, json: JSON.parse(r.stdout.toString().trim()) };
}

function ok(...args) {
  const r = pulse(...args);
  if (r.code !== 0) throw new Error(`pulse ${args.join(" ")} exited ${r.code}: ${JSON.stringify(r.json)}`);
  return r.json;
}

const started = [];
function start(name, game) {
  const full = `${prefix}-${name}`;
  started.push(full);
  ok("session", "start", game, "--name", full, "--headless", "--paused", "--seed", "17");
  return full;
}

afterAll(() => {
  for (const name of started) Bun.spawnSync([pulseBin, "session", "stop", name, "--json"], { cwd: root });
});

describe.skipIf(!examplesBuilt)("profile", () => {
  test("the particles' systems, physics, draws and frame parts are measured, with every tick in the CSV", () => {
    const s = start("particles", "particles");
    const csv = join(out, "particles.csv");
    const r = ok("profile", "--ticks", "20", "--warmup", "3", "--out", csv, "--session", s).result;
    expect([r.from, r.to, r.ticks, r.warmup]).toEqual([0, 23, 20, 3]);
    expect(r.cpu.systems.map((x) => x.name)).toEqual(["preset", "attract", "move"]);
    for (const t of [r.cpu.tick, r.cpu.physics, r.render.extract, r.render.upload, r.render.submit, r.render.wait, r.frame]) {
      expect(t.p50_ms).toBeGreaterThanOrEqual(0);
      expect(t.p95_ms).toBeGreaterThanOrEqual(t.p50_ms);
    }
    // The move system is the only one with work to do in a paused cloud with no pointer.
    const move = r.cpu.systems[2];
    expect(move.mean_ms).toBeGreaterThan(r.cpu.systems[0].mean_ms);
    expect([r.render.draws, r.render.instances]).toEqual([4, 10003]);
    expect(typeof r.software).toBe("boolean");
    if (r.software) expect(r.note).toContain("software rasterizer");
    const lines = readFileSync(csv, "utf8").trim().split("\n");
    expect(lines[0]).toBe("tick,tick_ns,tick_allocs,physics_ns,preset_ns,preset_allocs,attract_ns,attract_allocs,move_ns,move_allocs,extract_ns,upload_ns,submit_ns,wait_ns,gpu_ns");
    expect(lines.length).toBe(21);
    expect(lines[1].split(",")[0]).toBe("4");
  });

  test("a profiled run ends with the same state as the same ticks without profiling", () => {
    const [profiled, plain] = [start("same", "crates"), start("same-plain", "crates")];
    const r = ok("profile", "--ticks", "10", "--warmup", "2", "--out", join(out, "crates.csv"), "--session", profiled).result;
    ok("step", "12", "--session", plain);
    expect(r.digest).toBe(ok("inspect", "state", "--session", plain).result.digest);
    expect(r.cpu.physics.mean_ms).toBeGreaterThan(0);
  });

  test("refusals: an observer may not profile, and a profile needs two ticks", () => {
    const s = start("refused", "cube");
    expect(pulse("profile", "--role", "observer", "--session", s).code).toBe(4);
    expect(pulse("profile", "--ticks", "1", "--session", s).code).toBe(2);
    expect(ok("inspect", "state", "--session", s).result.state.tick).toBe(0);
  });
});
