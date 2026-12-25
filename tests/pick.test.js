// Visual diagnostics through the pulse command: capture lists each visible draw with its projected bounds and entity,
// and pick names the draws that make one pixel, found by drawing the frame again with the real renderer.
// Run: `just test-session`.
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { examplesBuilt } from "./built.js";

const root = resolve(import.meta.dir, "..");
const pulseBin = join(root, "tools/bin/pulse");
const out = join(root, "build/test-pick");
const project = join(root, "consumers/harbor");
const prefix = `p${process.pid}`;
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
function start(name, game, ...more) {
  const full = `${prefix}-${name}`;
  started.push(full);
  ok("session", "start", game, "--name", full, "--headless", "--paused", "--seed", "17", ...more);
  return full;
}

afterAll(() => {
  for (const name of started) Bun.spawnSync([pulseBin, "session", "stop", name, "--json"], { cwd: root });
});

const visible = (s) => ok("capture", "--session", s, "--out", join(out, `${s}.png`)).result.visible;
const middle = (b) => [Math.round((b[0] + b[2]) / 2), Math.round((b[1] + b[3]) / 2)];
const pick = (s, [x, y]) => ok("pick", String(x), String(y), "--session", s).result;

describe.skipIf(!examplesBuilt)("pick", () => {
  test("each crate in the picture names its entity, and the pixel in its middle is a draw that covers it", () => {
    const s = start("crates", "crates");
    ok("step", "150", "--session", s);
    const seen = visible(s);
    expect(seen.length).toBeGreaterThan(10);
    for (const v of seen) expect(v.entity_name).toMatch(/^body \d+$/);
    const crate = seen.find((v) => v.draw === 1);
    const at = middle(crate.bounds);
    const r = pick(s, at);
    expect(r.background).toBe(false);
    const front = r.hits[0];
    expect(front.blend).toBe("opaque");
    expect(front.mesh_name).toBe("cube");
    expect(front.shader).toBe("examples/scene/scene.wgsl");
    // The draw in front covers the pixel, and its entity is the one capture gives for that draw.
    const b = seen.find((v) => v.draw === front.draw);
    expect(at[0] >= b.bounds[0] && at[0] <= b.bounds[2] && at[1] >= b.bounds[1] && at[1] <= b.bounds[3]).toBe(true);
    expect(front.entity).toBe(b.entity);
    expect(ok("inspect", "entity", front.entity, "--session", s).result.name).toBe(front.entity_name);
  });

  test("a pixel of the boat is the boat until an edit moves it away", () => {
    const s = start("harbor", "harbor", "--project", project);
    const boat = visible(s).find((v) => v.entity_name === "boat");
    const at = middle(boat.bounds);
    expect(pick(s, at).hits[0].entity_name).toBe("boat");
    ok("edit", "boat.place", "--args", '{"x":15,"z":0}', "--session", s);
    expect(pick(s, at).hits.map((h) => h.entity_name)).not.toContain("boat");
  });

  test("particles blend over the cube: the opaque draw comes first, then the additive one", () => {
    const s = start("particles", "particles");
    ok("step", "60", "--session", s);
    const r = pick(s, [400, 300]);
    expect(r.hits.map((h) => h.blend)).toEqual(["opaque", "additive"]);
    expect(r.hits[1].instances).toBe(10000);
  });

  test("the background has no hits, and a pixel outside the picture is refused", () => {
    const s = start("plain", "crates");
    const r = pick(s, [5, 5]);
    expect([r.background, r.hits]).toEqual([true, []]);
    const outside = pulse("pick", "800", "5", "--session", s);
    expect([outside.code, outside.json.status]).toEqual([2, "invalid"]);
  });
});
