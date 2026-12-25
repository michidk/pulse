// Edits through the pulse command: a game's own edits are listed, previewed without keeping anything, committed only
// at the revision they were previewed at, all or none of a list, taken back in turn, and made again by a replay.
// Run: `just test-session`.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { examplesBuilt } from "./built.js";

const root = resolve(import.meta.dir, "..");
const pulseBin = join(root, "tools/bin/pulse");
const out = join(root, "build/test-edits");
const project = join(root, "consumers/harbor");
const prefix = `e${process.pid}`;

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

const state = (s) => ok("inspect", "state", "--session", s).result;
let harbor;

beforeAll(() => {
  if (!examplesBuilt) return;
  mkdirSync(out, { recursive: true });
  harbor = start("harbor", "harbor", "--project", project, "--record");
  ok("step", "10", "--session", harbor);
});

afterAll(() => {
  for (const name of started) Bun.spawnSync([pulseBin, "session", "stop", name, "--json"], { cwd: root });
});

describe.skipIf(!examplesBuilt)("edits", () => {
  test("a game lists its edits; one without any says so", () => {
    expect(ok("describe", "edits", "--session", harbor).result.map((e) => e.name)).toEqual(["boat.place", "boat.heading"]);
    const crates = start("crates", "crates");
    expect(ok("describe", "edits", "--session", crates).result).toEqual([]);
    const none = pulse("edit", "crate.move", "--session", crates);
    expect([none.code, none.json.error.message]).toEqual([4, "crates has no edit 'crate.move'; it has: none"]);
  });

  test("a preview shows the changes and keeps nothing; the commit at its revision gives the digest it showed", () => {
    const before = state(harbor);
    const preview = ok("edit", "boat.place", "--args", '{"x":9,"z":0}', "--preview", "--session", harbor).result;
    expect(preview.preview).toBe(true);
    expect(preview.digest_before).toBe(before.digest);
    expect(preview.changes).toContainEqual({ path: "game.boat.x", kind: "modified", from: -10.5, to: 9 });
    expect(state(harbor).digest).toBe(before.digest);
    const made = ok("edit", "boat.place", "--args", '{"x":9,"z":0}', "--expect-revision", String(preview.revision), "--session", harbor);
    expect(made.result.digest).toBe(preview.digest_after);
    expect(state(harbor).state.game.boat.x).toBe(9);
  });

  test("a commit at an old revision is a conflict and changes nothing", () => {
    const before = state(harbor).digest;
    const stale = pulse("edit", "boat.heading", "--args", '{"degrees":90}', "--expect-revision", "1", "--session", harbor);
    expect([stale.code, stale.json.status]).toEqual([3, "conflict"]);
    expect(state(harbor).digest).toBe(before);
  });

  test("a list of edits is made all together or not at all", () => {
    const before = state(harbor).digest;
    const file = join(out, "rocks.json");
    writeFileSync(file, JSON.stringify([{ name: "boat.heading", args: { degrees: 90 } }, { name: "boat.place", args: { x: 0, z: 12 } }]));
    const refused = pulse("edit", "--file", file, "--session", harbor);
    expect([refused.code, refused.json.status]).toEqual([4, "unavailable"]);
    expect(refused.json.error.message).toContain("is on the rocks, which start 8.0 m from the middle; none of the edits was made");
    expect(state(harbor).digest).toBe(before);
    const wrong = pulse("edit", "boat.place", "--args", '{"x":99,"z":0}', "--session", harbor);
    expect(wrong.code).toBe(2);
  });

  test("undo takes back the last edits in turn, and not after time moved", () => {
    const s = start("undo", "cube");
    ok("step", "10", "--session", s);
    const at10 = state(s).digest;
    ok("edit", "cube.angle", "--args", '{"y":90}', "--session", s);
    const turned = state(s);
    expect(turned.state.game.angle_y).toBeCloseTo(Math.PI / 2, 5);
    ok("edit", "cube.angle", "--args", '{"y":180}', "--session", s);
    expect(ok("undo", "--session", s).result.digest).toBe(turned.digest);
    expect(ok("undo", "--session", s).result.digest).toBe(at10);
    expect(pulse("undo", "--session", s).code).toBe(4);
    ok("edit", "cube.angle", "--args", '{"y":45}', "--session", s);
    ok("step", "1", "--session", s);
    const late = pulse("undo", "--session", s);
    expect([late.code, late.json.status]).toEqual([3, "conflict"]);
  });

  test("a replay makes the edits again; a recording of an edit the game lost is refused", () => {
    ok("edit", "boat.heading", "--args", '{"degrees":30}', "--session", harbor);
    ok("undo", "--session", harbor);
    ok("edit", "boat.heading", "--args", '{"degrees":20}', "--session", harbor);
    ok("step", "15", "--session", harbor);
    const file = join(out, "harbor.json");
    ok("record", "--session", harbor, "--out", file);
    const rec = JSON.parse(readFileSync(file, "utf8"));
    expect(rec.inputs.filter((i) => i.edit || i.undo).map((i) => i.edit?.[0].name ?? "undo")).toEqual(["boat.place", "boat.heading", "undo", "boat.heading"]);
    const r = ok("replay", file);
    expect(r.result).toMatchObject({ matched: true, digest: state(harbor).digest });
    for (const i of rec.inputs) if (i.edit) i.edit[0].name = "boat.teleport";
    const lost = join(out, "harbor-lost.json");
    writeFileSync(lost, JSON.stringify(rec));
    const refused = pulse("replay", lost);
    expect([refused.code, refused.json.error.message]).toEqual([4, "the recording makes the edit boat.teleport, which harbor does not have"]);
  });
});
