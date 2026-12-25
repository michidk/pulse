// Two local players in the inventory example: each player token moves, takes and equips with its own walker only,
// reads its own inventory and not the other's, and a recording keeps who sent each action, so a replay matches.
// Run: `just test-session`.
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { examplesBuilt } from "./built.js";

const root = resolve(import.meta.dir, "..");
const pulseBin = join(root, "tools/bin/pulse");
const out = join(root, "build/test-players");
mkdirSync(out, { recursive: true });
const s = `pl${process.pid}`;

function pulse(...args) {
  const r = Bun.spawnSync([pulseBin, ...args, "--json"], { cwd: root, stdout: "pipe", stderr: "pipe" });
  return { code: r.exitCode, json: JSON.parse(r.stdout.toString().trim()) };
}

function ok(...args) {
  const r = pulse(...args);
  if (r.code !== 0) throw new Error(`pulse ${args.join(" ")} exited ${r.code}: ${JSON.stringify(r.json)}`);
  return r.json;
}

const as = (player, ...args) => ok(...args, "--session", s, "--role", "player", "--player", String(player));
const tryAs = (player, ...args) => pulse(...args, "--session", s, "--role", "player", "--player", String(player));
const walkers = () => ok("inspect", "state", "--session", s).result.state.game.walkers;

afterAll(() => {
  for (const name of [s, `${s}-again`]) Bun.spawnSync([pulseBin, "session", "stop", name, "--json"], { cwd: root });
});

describe.skipIf(!examplesBuilt)("two local players", () => {
  test("each player acts with its own walker, sees its own inventory, and may not use the other's", () => {
    ok("session", "start", "inventory", "--name", s, "--headless", "--paused", "--record");
    expect(as(2, "session", "status").result).toMatchObject({ players: 2, player: 2 });
    as(2, "input", "walker.move", "--args", '{"dx":1}');
    as(1, "input", "walker.move", "--args", '{"dx":-1,"dz":1}');
    ok("step", "1", "--session", s);
    as(1, "input", "walker.move", "--args", '{"dz":1}');
    ok("step", "1", "--session", s);
    expect([walkers().w1.x, walkers().w1.z, walkers().w2.x]).toEqual([-2, 0, 2]);
    const nothing = tryAs(2, "input", "item.take");
    expect([nothing.code, nothing.json.error.message]).toEqual([4, expect.stringContaining("nothing lies under walker 2")]);
    as(1, "input", "item.take");
    ok("step", "1", "--session", s);
    const mine = as(1, "inspect", "state").result;
    expect(mine.state.game.walkers.w1.items).toEqual(["lamp"]);
    expect(mine.state.game.walkers.w2.items).toBeUndefined();
    expect(mine.hidden).toEqual(["game.walkers.w2.items"]);
    expect(as(2, "inspect", "state").result.state.game.walkers.w1.items).toBeUndefined();
    expect(ok("inspect", "state", "--session", s, "--role", "observer").result.hidden).toEqual(["game.walkers.w1.items", "game.walkers.w2.items"]);
    const theirs = tryAs(2, "input", "inventory.equip", "--args", '{"slot":0,"walker":1}');
    expect([theirs.code, theirs.json.error.message]).toEqual([4, expect.stringContaining("walker 1 belongs to player 1")]);
    expect(tryAs(2, "input", "inventory.equip", "--args", '{"slot":0}').json.error.message).toContain("walker 2 carries 0");
    as(1, "input", "inventory.equip", "--args", '{"slot":0}');
    ok("step", "1", "--session", s);
    expect(as(2, "inspect", "state").result.state.game.walkers.w1.equipped).toBe("lamp");
    expect(as(1, "observe").result.objectives[0]).toMatchObject({ label: "Walker 1 holds something", done: true });
    expect(tryAs(3, "session", "status").code).toBe(4);
  });

  test("the arrow keys walk the first walker, and a replay keeps who sent each action", () => {
    const x = walkers().w1.x;
    ok("press", "Right", "--ticks", "10", "--session", s);
    ok("step", "11", "--session", s);
    expect(Math.abs(walkers().w1.x - x)).toBe(1);
    const file = join(out, "players.json");
    ok("record", "--session", s, "--out", file);
    const replayed = ok("replay", file, "--keep", `${s}-again`).result;
    expect(replayed.matched).toBe(true);
    expect(ok("inspect", "state", "--session", `${s}-again`).result.state.game.walkers.w2.x).toBe(2);
  });
});
