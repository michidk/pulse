// The harbor game in consumers/harbor: a game outside the engine, known to the pulse command only from its
// pulse-game.json and driven only through its own actions. Its actions, refusals and menu come from the game; its crates
// are entities whose references go stale when they move; a retried action that spawns runs once.
// Run: `just test-session` (needs build/pulse and consumers/harbor/build/harbor).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const pulseBin = join(root, "tools/bin/pulse");
const project = join(root, "consumers/harbor");
const s = `h${process.pid}`;

function pulse(...args) {
  const r = Bun.spawnSync([pulseBin, ...args, "--json"], { cwd: root, stdout: "pipe", stderr: "pipe" });
  return { code: r.exitCode, json: JSON.parse(r.stdout.toString().trim()) };
}

function ok(...args) {
  const r = pulse(...args);
  if (r.code !== 0) throw new Error(`pulse ${args.join(" ")} exited ${r.code}: ${JSON.stringify(r.json)}`);
  return r.json;
}

const at = (...args) => ok(...args, "--session", s);
const game = () => at("inspect", "state").result.state.game;

beforeAll(() => {
  ok("session", "start", "harbor", "--project", project, "--name", s, "--headless", "--paused");
});

afterAll(() => {
  Bun.spawnSync([pulseBin, "session", "stop", s, "--json"], { cwd: root });
});

describe("harbor, a game outside the engine", () => {
  test("it is found by its manifest, and its own actions come from the game", () => {
    const games = ok("games", "list", "--project", project).result.games;
    expect(games.find((g) => g.name === "harbor").source).toBe(`${project}/pulse-game.json`);
    const actions = at("describe", "actions").result;
    expect(actions.map((a) => a.name)).toEqual(["camera.orbit", "boat.steer", "sail.trim", "cargo.load", "cargo.unload", "boat.equip", "gate.open", "menu.open", "menu.choose"]);
    expect(actions.find((a) => a.name === "sail.trim")).toMatchObject({ source: "game", available: true });
    expect(actions.find((a) => a.name === "cargo.unload")).toMatchObject({ available: false, reason: "the boat is not docked at the east pier" });
    const schedule = at("describe", "state").result.schedule;
    expect(schedule.find((x) => x.system === "sail")).toEqual({ system: "sail", reads: ["boat.trim", "boat.anchored", "boat.aground", "cargo"], writes: ["boat.speed", "voyage"] });
  });

  test("its checks are the game's: a trim out of range is invalid, unloading at home is unavailable", () => {
    const bad = pulse("input", "sail.trim", "--args", '{"amount":2}', "--session", s);
    expect([bad.code, bad.json.status]).toEqual([2, "invalid"]);
    const early = pulse("input", "cargo.unload", "--session", s);
    expect([early.code, early.json.error.message]).toEqual([4, "cargo.unload cannot be taken now: the boat is not docked at the east pier"]);
  });

  test("a crate's reference goes stale when it is loaded, and a retried load runs once", () => {
    at("step", "1");
    expect(game().docked).toBe("home");
    const crates = at("query", "--has", "cargo", "--fields", "cargo.place").result;
    expect(crates.total).toBe(3);
    const first = crates.entities[0];
    expect(first).toMatchObject({ ref: "g1.e1.v1", components: { "cargo.place": "dock" } });
    // The reply to the first try is lost; the retry with the same id gives the same reply and queues nothing more.
    const a = at("input", "cargo.load", "--request-id", "load-1");
    const b = at("input", "cargo.load", "--request-id", "load-1");
    expect(b).toEqual(a);
    at("step", "1");
    expect(game().in_hold).toBe(1);
    expect(at("events", "--limit", "1000").result.events.filter((e) => e.name === "cargo.loaded").length).toBe(1);
    const stale = pulse("inspect", "entity", first.ref, "--session", s);
    expect([stale.code, stale.json.status]).toEqual([3, "conflict"]);
    expect(stale.json.error.message).toContain("now generation 2");
    expect(at("inspect", "entity", "g1.e1.v2", "--fields", "cargo.place").result.components).toEqual({ "cargo.place": "hold" });
  });

  test("the menu is a UI tree whose buttons name the action they send, and it holds the boat while open", () => {
    at("input", "menu.open");
    at("step", "1");
    const ui = at("inspect", "ui").result.ui;
    expect(ui).toMatchObject({ role: "menu", open: true });
    expect(ui.children.map((c) => [c.label, c.action, c.args])).toEqual([
      ["Resume", "menu.choose", { item: 1 }],
      ["Drop anchor", "menu.choose", { item: 2 }],
    ]);
    expect(pulse("input", "sail.trim", "--args", '{"amount":1}', "--session", s).json.error.message).toContain("the menu is open");
    const resume = ui.children[0];
    at("input", resume.action, "--args", JSON.stringify(resume.args));
    at("step", "1");
    expect(game().menu_open).toBe(false);
  });

  test("an agent's loop sails to the east pier and delivers the crate", () => {
    at("input", "sail.trim", "--args", '{"amount":1}');
    while (game().boat.x < 9) at("step", "30");
    at("input", "sail.trim", "--args", '{"amount":0}');
    const cursor = at("observe").result.cursor;
    const docked = at("wait", "--event", "boat.docked", "--since", cursor, "--max-ticks", "600").result;
    expect(docked.event.data).toEqual({ pier: "east" });
    at("input", "cargo.unload");
    at("step", "1");
    expect(game()).toMatchObject({ docked: "east", delivered: 1, in_hold: 0 });
    const shot = at("capture", "--out", join(root, "build/test-session", `${s}.png`)).result;
    expect(shot.visible.length).toBeGreaterThan(5);
  }, 60000);
});
